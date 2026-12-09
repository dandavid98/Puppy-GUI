import { EventEmitter } from 'node:events'
import { mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ClientContext, ContentBlock, McpServer, NewSessionResponse, PromptResponse, SessionConfigOption, SessionInfo, SessionNotification, StopReason } from '@agentclientprotocol/sdk'
import type { Attachment, HistoryEdit, ModelSwitch, OpenedSession, SessionSummary, TurnResult, WorkspaceKind } from '@shared/api'
import { DEFAULT_CONTEXT_LENGTH } from '@shared/limits'
import type { PermissionLevel } from '@shared/permissions'
import { cleanTitle, titleFrom, titlePrompt, titleSource } from '@shared/titles'
import { estimateContext, readTurnUsage } from './context'
import { missingFiles, missingMessage } from './attachedFiles'
import { editSavedHistory, isHistoryEdit } from './history'
import type { AgentPool } from './acp/agentPool'
import { ChatModels, type SetOption } from './chatModels'
import { confirmedLevel, PermissionLevels } from './acp/permissionLevels'
import { deletePersistedSession } from './acp/sessionStore'
import { RETRY_NOTE, type ModelFallback } from './modelFallback'
import { promptBlocks } from './promptBlocks'
import type { SessionIndex, SessionMeta } from './sessionIndex'
import type { SettingsStore } from './settings'

/** What a conversation needs from packs: a pack's rules folder and its servers, ready before the chat starts. */
export interface PackHost {
  /** The pack's chat folder (its AGENTS.md brought up to date) and the MCP servers its chats get; null when the pack is gone. */
  open(packId: string): Promise<{ folder: string; servers: string[] } | null>
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Merge what ACP knows (id, cwd) with what we know (kind, title, recency, pin, folder). */
export function summarize(info: SessionInfo, meta: SessionMeta): SessionSummary {
  return {
    sessionId: info.sessionId,
    cwd: info.cwd,
    kind: meta.kind,
    title: meta.title,
    updatedAt: meta.updatedAt,
    contextTokens: meta.contextTokens ?? null,
    pinned: meta.pinned ?? false,
    folderId: meta.folderId ?? null,
    packId: meta.packId ?? null,
    agent: meta.agent ?? null,
  }
}

export function newestFirst(a: SessionSummary, b: SessionSummary): number {
  return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
}

/** Setting a session's config option (its model, say) over one particular connection. */
function setOptionOn(context: ClientContext): SetOption {
  return (sessionId, configId, value) => context.request('session/set_config_option', { sessionId, configId, value })
}

/**
 * The app's view of conversations. "Chat" and "Code" are both plain ACP
 * sessions; the only difference is the folder: chats run in a private
 * scratch directory, code sessions in the project folder the user picked.
 *
 * Each session is served by the Code Puppy process started in its folder
 * (see AgentPool); chats and throwaway sessions use the home process.
 *
 * Emits `changed` when the session list changes behind the UI's back (e.g. a
 * smart title arrived), and `turn` whenever a model turn finished (the
 * user's quota has moved).
 */
/** How many times in one request Puppy moves to another model because the last one ran out; a spent quota cannot loop forever. */
const MAX_SWITCHES = 4

export class Workspace extends EventEmitter<{ changed: []; turn: []; finished: [{ sessionId: string; stopReason?: StopReason }]; modelSwitched: [ModelSwitch] }> {
  /** Folders this app has worked in this run: the only places previews may read from. */
  readonly roots = new Set<string>()

  constructor(
    private readonly agents: AgentPool,
    private readonly index: SessionIndex,
    private readonly settings: SettingsStore,
    private readonly chatDir: string,
    private readonly contextLengths: () => Record<string, number>,
    /** The user's MCP servers, for conversations (not for throwaway sessions such as titles). */
    private readonly mcpServers: (include?: readonly string[]) => Promise<McpServer[]> = async () => [],
    /** Each chat's permission level (the same one the agents consult when Code Puppy asks). */
    private readonly levels: PermissionLevels = new PermissionLevels(),
    /** What to do when a turn runs into the main model's usage limit; without it, such a turn simply fails. */
    private readonly fallback?: ModelFallback,
    /** Where a pack's chats run, and with which servers. Without it, packs are unknown. */
    private readonly packs?: PackHost,
  ) {
    super()
    this.models = new ChatModels(
      async (sessionId, configId, value) => setOptionOn(await this.contextFor(sessionId))(sessionId, configId, value),
      (use) => this.inEveryProcess(use),
      index,
    )
  }

  /** The default model, and each chat's own. */
  private readonly models: ChatModels

  /** The models Code Puppy offers. */
  modelNames(): readonly string[] {
    return this.models.names
  }

  /** The model a chat runs on: its own if it chose one, else the default. */
  modelOf(sessionId: string): string | null {
    return this.models.of(sessionId)
  }
  /**
   * Each open session's folder (so which process serves it) and the connection it was opened on.
   * A restarted or crashed Code Puppy is a new connection that has never heard of the session.
   */
  private readonly openSessions = new Map<string, { folder: string; context: ClientContext }>()
  /** Sessions being loaded again into a restarted Code Puppy, one load each however many requests wait on it. */
  private readonly reopenings = new Map<string, Promise<unknown>>()

  private contextIn(folder: string) {
    return this.agents.forFolder(folder).context()
  }

  /** Unknown sessions fall back to the home process, which will answer "no such session" itself. */
  private async contextFor(sessionId: string): Promise<ClientContext> {
    const open = this.openSessions.get(sessionId)
    if (!open) return this.contextIn(this.chatDir)
    const context = await this.contextIn(open.folder)
    if (context !== open.context) await this.reopen(sessionId, open.folder)
    return context
  }

  /** Load a session into the Code Puppy that replaced the one it was opened in: history, model and permission level. */
  private reopen(sessionId: string, folder: string): Promise<unknown> {
    let reopening = this.reopenings.get(sessionId)
    if (!reopening) {
      reopening = this.load(sessionId, folder).finally(() => this.reopenings.delete(sessionId))
      this.reopenings.set(sessionId, reopening)
    }
    return reopening
  }

  /** True while a session is quietly reopened: the history it replays is already on screen, so keep it from the window. */
  isReopening(sessionId: string): boolean {
    return this.reopenings.has(sessionId)
  }

  /** Start Code Puppy for a folder now, so the first message does not wait for it to boot. */
  prepare(folder: string): void {
    if (isDirectory(folder)) void this.contextIn(folder).catch(() => undefined)
  }

  /**
   * Only sessions this app created. Code Puppy stores every ACP session in one
   * shared place, so editors, scripts and test runs would otherwise leak in.
   */
  async list(): Promise<SessionSummary[]> {
    const context = await this.agents.home.context() // the store is shared, so any process can list it
    const { sessions } = await context.request('session/list', {})
    return sessions
      .flatMap((info) => {
        const meta = this.index.get(info.sessionId)
        return meta ? [summarize(info, meta)] : []
      })
      .sort(newestFirst)
  }

  async create(kind: WorkspaceKind, folder?: string, packId?: string, agent?: string): Promise<OpenedSession> {
    const pack = packId ? await this.openPack(packId) : null
    const cwd = pack?.folder ?? (kind === 'chat' ? this.chatDir : folder)
    if (!cwd) throw new Error('Pick a project folder before starting a code session.')
    if (kind === 'code' && !isDirectory(cwd)) throw new Error(`That folder no longer exists: ${cwd}`)
    const response = await this.newSession(cwd, await this.mcpServers(pack?.servers))
    this.roots.add(cwd)
    this.index.create(response.sessionId, kind, packId, agent)
    // A new chat starts on the default: Code Puppy's model, which no chat's own choice ever moves.
    return { sessionId: response.sessionId, cwd, kind, permission: 'standard', model: null, configOptions: response.configOptions ?? [], packId: packId ?? null, agent: agent ?? null }
  }

  /** A pack's chat folder and servers, or an error that says what is wrong (packs only exist for chats). */
  private async openPack(packId: string) {
    const pack = await this.packs?.open(packId)
    if (!pack) throw new Error('That pack is no longer on this Mac.')
    return pack
  }

  /** Re-opens a saved session; Code Puppy replays its history as session/update notifications. */
  async load(sessionId: string, cwd: string): Promise<OpenedSession> {
    if (!isDirectory(cwd)) throw new Error(`That folder no longer exists: ${cwd}`)
    // A pack's chat reopens in the pack's folder (its rules may have changed since) and with the pack's servers.
    const packId = this.index.get(sessionId)?.packId ?? null
    const agent = this.index.get(sessionId)?.agent ?? null
    const pack = packId ? await this.packs?.open(packId) : null
    const where = pack?.folder ?? cwd
    const context = await this.contextIn(where)
    const response = await context.request('session/load', { sessionId, cwd: where, mcpServers: await this.mcpServers(pack?.servers) })
    this.openSessions.set(sessionId, { folder: where, context })
    this.roots.add(where)
    const kind = this.index.get(sessionId)?.kind ?? 'code'
    // Restored on THIS connection, never through contextFor: should Code Puppy restart again meanwhile,
    // contextFor would start a reopen that waits on this very load, and the chat would hang for good.
    const permission = await this.restorePermission(sessionId, context)
    return { sessionId, cwd: where, kind, permission, model: await this.models.restore(sessionId, setOptionOn(context)), configOptions: response.configOptions ?? [], packId, agent }
  }

  /**
   * Changes how much Code Puppy may do in a chat without asking. Takes effect at once, even in a
   * turn that is running. Anything but standard needs Code Puppy to say it applied the level (a
   * Code Puppy that silently ignored it would make "ask every time" a promise nobody keeps), so
   * if it cannot, this throws and the chat stays as it was.
   */
  async setPermissionLevel(sessionId: string, level: PermissionLevel): Promise<PermissionLevel> {
    return this.applyPermissionLevel(await this.contextFor(sessionId), sessionId, level)
  }

  private async applyPermissionLevel(context: ClientContext, sessionId: string, level: PermissionLevel): Promise<PermissionLevel> {
    const response = await context.request('session/set_mode', { sessionId, modeId: level })
    if (level !== 'standard' && confirmedLevel(response) !== level) {
      throw new Error("This version of Code Puppy can't change permission levels, so the chat stays on Standard.")
    }
    this.levels.set(sessionId, level)
    this.index.update(sessionId, { permission: level })
    return level
  }

  /** A reopened chat gets its level back. If Code Puppy cannot, it is standard, and says so. */
  private async restorePermission(sessionId: string, context: ClientContext): Promise<PermissionLevel> {
    const saved = this.index.get(sessionId)?.permission
    if (!saved || saved === 'standard') return 'standard'
    try {
      return await this.applyPermissionLevel(context, sessionId, saved)
    } catch {
      this.levels.set(sessionId, 'standard')
      this.index.update(sessionId, { permission: 'standard' })
      return 'standard'
    }
  }

  rename(sessionId: string, title: string): void {
    const clean = title.trim()
    if (clean) this.index.update(sessionId, { title: clean, customTitle: true })
  }

  async remove(sessionId: string): Promise<void> {
    await this.close(sessionId)
    this.levels.forget(sessionId)
    this.models.forget(sessionId)
    this.fallback?.forget(sessionId)
    this.index.remove(sessionId)
  }

  /**
   * One message and its reply. `finished` is said once when it is over, however it ended: unlike `turn` it does not come once per
   * request (a switch to another model is another request, and so is asking for the title), and it comes with no stop reason if
   * the request failed. A message turned away before anything was sent is not a reply that finished.
   */
  async prompt(sessionId: string, text: string, attachments: Attachment[] = []): Promise<TurnResult> {
    const gone = missingFiles(attachments)
    if (gone.length) throw new Error(missingMessage(gone))
    let stopReason: StopReason | undefined
    try {
      const result = await this.answer(sessionId, text, attachments)
      stopReason = result.stopReason
      return result
    } finally {
      this.emit('finished', { sessionId, stopReason })
    }
  }

  private async answer(sessionId: string, text: string, attachments: Attachment[]): Promise<TurnResult> {
    const meta = this.index.get(sessionId)
    const firstTurn = meta !== undefined && meta.title === null
    const source = titleSource(text, attachments)
    this.index.update(sessionId, { updatedAt: new Date().toISOString(), title: meta?.title ?? titleFrom(source) })

    const { response, toolCalls } = await this.runWithFallback(sessionId, promptBlocks(text, attachments))
    if (firstTurn && response.stopReason === 'end_turn') void this.smartTitle(sessionId, source)

    const previous = meta?.contextTokens ?? null
    const usage = readTurnUsage(response)
    const contextTokens = usage
      ? estimateContext({ previous, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, toolCalls, contextLength: this.contextLength(sessionId) })
      : previous
    if (contextTokens !== null) this.index.update(sessionId, { contextTokens })
    return { stopReason: response.stopReason, contextTokens }
  }

  /** Window size of the chat's model, from code-puppy's model files. */
  private contextLength(sessionId: string): number {
    const model = this.modelOf(sessionId)
    return (model ? this.contextLengths()[model] : undefined) ?? DEFAULT_CONTEXT_LENGTH
  }

  /**
   * One turn. A chat on a model known to be out of usage is moved on before anything is sent. If a turn stops on a
   * usage limit anyway and another model can carry on (see ModelFallback), it is the same turn again on that one,
   * and on yet another if that one is spent too (a few times at most), so the work goes on. If no switch can be made
   * the user gets the error as usual.
   */
  private async runWithFallback(sessionId: string, blocks: ContentBlock[]): Promise<{ response: PromptResponse; toolCalls: number }> {
    this.fallback?.forget(sessionId) // a notice from some earlier request is not this one's to carry out
    const ahead = this.fallback?.preempt(sessionId)
    if (ahead) await this.switchModel(sessionId, ahead) // if it cannot be done, the turn runs where the chat is, and falls back as usual
    let result = await this.runPrompt(sessionId, blocks)
    const tried: string[] = []
    let worked = result.toolCalls > 0
    for (let switches = 0; switches < MAX_SWITCHES; switches++) {
      const handover = this.fallback?.take(sessionId, tried)
      if (!handover) return result
      const { plan, giveBack } = handover
      tried.push(plan.from)
      if (!(await this.switchModel(sessionId, plan))) {
        giveBack()
        return result
      }
      // The model it hands over to never saw the edits already made on disk (a failed turn is not kept in its history).
      const again = await this.runPrompt(sessionId, worked ? [...blocks, { type: 'text', text: RETRY_NOTE }] : blocks)
      worked ||= again.toolCalls > 0
      result = { response: again.response, toolCalls: result.toolCalls + again.toolCalls }
    }
    this.fallback?.take(sessionId, tried)?.giveBack() // out of switches: a notice held from the last try is the error to show
    return result
  }

  /** Put the chat on the model the plan names (for this chat only, and not kept), and say so. Whether it really changed is what counts. */
  private async switchModel(sessionId: string, plan: { from: string; to: string }): Promise<boolean> {
    try {
      await this.models.choose(sessionId, plan.to, { keep: false })
    } catch {
      /* what matters is whether the model really changed */
    }
    if (this.modelOf(sessionId) !== plan.to) return false
    this.emit('modelSwitched', { sessionId, from: plan.from, to: plan.to })
    return true
  }

  /** Sessions with a turn running: until it ends, their saved history is Code Puppy's to write. */
  private readonly running = new Set<string>()

  /**
   * Reword a reply, or forget a message of the user's and what followed. Chats only: in a code session,
   * forgetting would not undo what was done to its files. Load the session again to see the result.
   */
  editHistory(sessionId: string, edit: unknown): void {
    if (!isHistoryEdit(edit)) throw new Error('That is not an edit Puppy knows how to make.')
    if (this.index.get(sessionId)?.kind !== 'chat') throw new Error('Only chats can be edited.')
    if (this.running.has(sessionId)) throw new Error('Wait for Code Puppy to finish replying first.')
    editSavedHistory(sessionId, edit satisfies HistoryEdit)
  }

  /** One prompt turn, with its tool calls counted (each one costs a model request). */
  private async runPrompt(sessionId: string, prompt: ContentBlock[]): Promise<{ response: PromptResponse; toolCalls: number }> {
    const toolCallIds = new Set<string>()
    const count = ({ sessionId: from, update }: SessionNotification) => {
      if (from === sessionId && update.sessionUpdate === 'tool_call') toolCallIds.add(update.toolCallId)
    }
    this.agents.on('sessionUpdate', count)
    this.running.add(sessionId)
    try {
      const context = await this.contextFor(sessionId)
      const response = await context.request('session/prompt', { sessionId, prompt })
      return { response, toolCalls: toolCallIds.size }
    } finally {
      this.running.delete(sessionId)
      this.agents.off('sessionUpdate', count)
      this.emit('turn')
    }
  }

  async cancel(sessionId: string): Promise<void> {
    this.agents.cancelPermissions(sessionId)
    const context = await this.contextFor(sessionId)
    await context.notify('session/cancel', { sessionId })
  }

  /** The model list, even before any conversation exists. */
  async configOptions(): Promise<SessionConfigOption[]> {
    return this.withScratchSession(async (_sessionId, response) => {
      this.models.remember(response.configOptions)
      return response.configOptions ?? []
    })
  }

  /** With a chat: that chat's own model, nothing else moves. Without: the default, for new chats and chats that never chose. */
  async setModel(value: string, sessionId?: string): Promise<SessionConfigOption[]> {
    return sessionId ? this.models.choose(sessionId, value) : this.models.setDefault(value)
  }

  /**
   * Once in every running Code Puppy (the home one first, and it must work); a project's that fails is left
   * as it is, since the one thing done here, setting the default model, is read again when it restarts.
   */
  private async inEveryProcess<T>(use: (scratchId: string) => Promise<T>): Promise<T[]> {
    const results = [await this.withScratchSession(use)]
    for (const folder of this.agents.folders().filter((folder) => resolve(folder) !== resolve(this.chatDir))) {
      try {
        results.push(await this.withScratchSession(use, folder))
      } catch {
        /* see above */
      }
    }
    return results
  }

  /** A throwaway session (in the chat folder unless told otherwise), always closed (and so deleted) afterwards. */
  private async withScratchSession<T>(use: (sessionId: string, response: NewSessionResponse) => Promise<T>, folder = this.chatDir): Promise<T> {
    const response = await this.newSession(folder)
    try {
      return await use(response.sessionId, response)
    } finally {
      await this.close(response.sessionId)
    }
  }

  /**
   * Delete a session and its saved history. Prefers code-puppy's own
   * session/close; falls back to removing its files (see sessionStore.ts).
   */
  private async close(sessionId: string): Promise<void> {
    try {
      const context = await this.contextFor(sessionId)
      await context.request('session/close', { sessionId })
    } catch {
      deletePersistedSession(sessionId)
    }
    this.openSessions.delete(sessionId)
  }

  private async newSession(cwd: string, mcpServers: McpServer[] = []): Promise<NewSessionResponse> {
    mkdirSync(cwd, { recursive: true })
    const context = await this.contextIn(cwd)
    const response = await context.request('session/new', { cwd, mcpServers })
    this.openSessions.set(response.sessionId, { folder: cwd, context })
    return response
  }

  /** Best effort: on any failure the first-message title simply stays. */
  private async smartTitle(sessionId: string, firstMessage: string): Promise<void> {
    if (!this.settings.get().smartTitles) return
    try {
      const reply = await this.withScratchSession(async (scratchId) => {
        let text = ''
        const collect = ({ sessionId: from, update }: SessionNotification) => {
          if (from === scratchId && update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
            text += update.content.text
          }
        }
        this.agents.on('sessionUpdate', collect)
        try {
          const { response } = await this.runPrompt(scratchId, [{ type: 'text', text: titlePrompt(firstMessage) }])
          // A turn that ran into the usage limit (or any failure) streams its error as if it were the answer: not a title.
          if (response.stopReason !== 'end_turn') return ''
        } finally {
          this.agents.off('sessionUpdate', collect)
        }
        return text
      })
      const title = cleanTitle(reply)
      if (title && !this.index.get(sessionId)?.customTitle && this.index.update(sessionId, { title })) this.emit('changed')
    } catch {
      // Keep the fallback title.
    }
  }
}
