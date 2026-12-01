import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ContentBlock, PromptResponse, SessionNotification } from '@agentclientprotocol/sdk'
import { describe, expect, it } from 'vitest'
import type { ModelFallbackSettings, ModelSwitch } from '@shared/api'
import type { ModelCosts } from '@shared/fallbackChoice'
import { RUN_FAILED } from '@shared/usageLimit'
import type { AgentPool } from './acp/agentPool'
import { ModelFallback, RETRY_NOTE } from './modelFallback'
import { SessionIndex } from './sessionIndex'
import type { SettingsStore } from './settings'
import { Workspace } from './workspace'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'
const ON: ModelFallbackSettings = { automatic: false, enabled: true, main: OPUS, secondary: SONNET }

/** What Code Puppy streams when the gateway says Opus is spent (word for word from its error log). */
const OPUS_SPENT = `${RUN_FAILED}: status_code: 402, model_name: ${OPUS}, body: {'error': {'message': "Large-model token quota exceeded for job family 'DATA ANALYTICS'. Used 25218996/25000000 large-model tokens this period. Try again in 173 minutes.", 'type': 'rate_limit_error'}}`
const SONNET_SPENT = `${RUN_FAILED}: status_code: 402, model_name: ${SONNET}, body: {'error': {'message': "Token quota exceeded for job family 'DATA ANALYTICS'. Used 1/1 tokens this period.", 'type': 'rate_limit_error'}}`

type Turn = { says?: string; usesTool?: boolean; stopReason: PromptResponse['stopReason'] }

/**
 * A Code Puppy that works through `turns` in order, one per prompt: it streams what the turn says
 * (and starts a tool, if the turn uses one), then answers with the turn's stop reason.
 *
 * Its models work like the real one's: `model` is the process's (the default), and with Puppy's
 * bootstrap a chat can have its own, which it confirms. Without the bootstrap it ignores that option.
 */
function setup({ settings = ON, model = OPUS, turns, switchFails = false, bootstrap = true, costs }: { settings?: ModelFallbackSettings; model?: string; turns: Turn[]; switchFails?: boolean; bootstrap?: boolean; costs?: ModelCosts }) {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-fallback-'))
  const pool = new EventEmitter()
  const toWindow: SessionNotification[] = []
  const prompts: ContentBlock[][] = []
  const switches: ModelSwitch[] = []
  let processModel = model
  const own = new Map<string, string>()
  let created = 0
  const modelOptions = () => [{ id: 'model', name: 'Model', type: 'select' as const, currentValue: processModel, options: [] }]
  const say = (sessionId: string, text: string) => pool.emit('sessionUpdate', { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } })

  const context = {
    request: async (method: string, params: Record<string, unknown>) => {
      if (method === 'session/new') return { sessionId: `s${++created}`, configOptions: modelOptions() }
      if (method === 'session/set_config_option') {
        if (switchFails) throw new Error('no such model')
        const { sessionId, configId, value } = params as { sessionId: string; configId: string; value: string }
        if (configId === 'puppy_session_model' && bootstrap) {
          own.set(sessionId, value)
          return { configOptions: modelOptions(), _meta: { puppy: { model: value } } }
        }
        if (configId === 'model') processModel = value
        return { configOptions: modelOptions() }
      }
      if (method === 'session/prompt') {
        const sessionId = params.sessionId as string
        prompts.push(params.prompt as ContentBlock[])
        const turn = turns[prompts.length - 1]
        if (turn.usesTool) pool.emit('sessionUpdate', { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: `t${prompts.length}`, title: 'Edit a.txt' } })
        if (turn.says) say(sessionId, turn.says)
        return { stopReason: turn.stopReason }
      }
      return {}
    },
    notify: async () => undefined,
  }
  Object.assign(pool, { forFolder: () => ({ context: async () => context }), folders: () => [], cancelPermissions: () => undefined })

  const fallback = new ModelFallback(() => settings, (sessionId) => workspace.modelOf(sessionId), (notification) => toWindow.push(notification), costs && (() => costs))
  pool.on('sessionUpdate', (notification: SessionNotification) => fallback.route(notification))
  const workspace: Workspace = new Workspace(
    pool as unknown as AgentPool,
    new SessionIndex(join(dir, 'sessions.json')),
    { get: () => ({ smartTitles: false }) } as unknown as SettingsStore,
    join(dir, 'chats'),
    () => ({}),
    async () => [],
    undefined,
    fallback,
  )
  workspace.on('modelSwitched', (change) => switches.push(change))
  /** The model Code Puppy would really run a chat on. */
  const runsOn = (sessionId: string) => own.get(sessionId) ?? processModel
  return { workspace, toWindow, prompts, switches, runsOn, defaultModel: () => processModel, text: (n: number) => (prompts[n].at(-1) as { text: string }).text }
}

/** A chat that has already told the app which model it is on (the way the model list does at startup). */
async function startChat(env: ReturnType<typeof setup>): Promise<string> {
  await env.workspace.configOptions()
  return (await env.workspace.create('chat')).sessionId
}

const heard = (env: ReturnType<typeof setup>) => env.toWindow.flatMap(({ update }) => (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text' ? [update.content.text] : []))

describe('a turn that runs into the main model\'s usage limit', () => {
  it('carries on with the secondary model, and the window never sees the error', async () => {
    const env = setup({ turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: 'Done.', stopReason: 'end_turn' }] })
    const sessionId = await startChat(env)

    const result = await env.workspace.prompt(sessionId, 'Please tidy the readme.')

    expect(result.stopReason).toBe('end_turn')
    expect(env.runsOn(sessionId)).toBe(SONNET)
    expect(env.workspace.modelOf(sessionId)).toBe(SONNET)
    expect(env.switches).toEqual([{ sessionId, from: OPUS, to: SONNET }])
    expect(heard(env)).toEqual(['Done.'])
    expect(env.prompts).toHaveLength(2)
    expect(env.text(1)).toBe('Please tidy the readme.') // the same request, asked again
  })

  it('tells the new model that some of the work may already be done, when the first try had used tools', async () => {
    const env = setup({ turns: [{ usesTool: true, says: OPUS_SPENT, stopReason: 'refusal' }, { stopReason: 'end_turn' }] })
    await env.workspace.prompt(await startChat(env), 'Rename the helper everywhere.')
    expect(env.prompts[1]).toHaveLength(env.prompts[0].length + 1)
    expect(env.text(1)).toBe(RETRY_NOTE)
    expect(env.prompts[1][0]).toEqual(env.prompts[0][0]) // the user's own words, untouched
  })

  it('gives the user the error as usual when the secondary model cannot be switched to', async () => {
    const env = setup({ switchFails: true, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }] })
    const sessionId = await startChat(env)
    const result = await env.workspace.prompt(sessionId, 'Hello')
    expect(result.stopReason).toBe('refusal')
    expect(heard(env)).toEqual([OPUS_SPENT])
    expect(env.prompts).toHaveLength(1)
    expect(env.switches).toEqual([])
    expect(env.workspace.modelOf(sessionId)).toBe(OPUS)
  })

  it('shows the second limit, and stops, when the secondary model is spent too', async () => {
    const env = setup({ turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: SONNET_SPENT, stopReason: 'refusal' }] })
    const sessionId = await startChat(env)
    const result = await env.workspace.prompt(sessionId, 'Hello')
    expect(result.stopReason).toBe('refusal')
    expect(heard(env)).toEqual([SONNET_SPENT])
    expect(env.prompts).toHaveLength(2) // no third try, no ping-pong back to Opus
    expect(env.workspace.modelOf(sessionId)).toBe(SONNET)
  })

  it('stays on the secondary model for the next message, without asking Opus again', async () => {
    const env = setup({ turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { stopReason: 'end_turn' }, { says: SONNET_SPENT, stopReason: 'refusal' }] })
    const sessionId = await startChat(env)
    await env.workspace.prompt(sessionId, 'one')
    await env.workspace.prompt(sessionId, 'two')
    expect(heard(env)).toEqual([SONNET_SPENT]) // and, from Sonnet, it is shown rather than swapped back
    expect(env.switches).toHaveLength(1)
  })

  it("switches that chat alone: the default, other chats and new chats stay on the main model", async () => {
    const env = setup({ turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { stopReason: 'end_turn' }] })
    const spent = await startChat(env)
    const other = (await env.workspace.create('chat')).sessionId
    await env.workspace.prompt(spent, 'Hello')
    const later = (await env.workspace.create('chat')).sessionId

    expect(env.runsOn(spent)).toBe(SONNET)
    expect(env.runsOn(other)).toBe(OPUS)
    expect(env.runsOn(later)).toBe(OPUS)
    expect(env.defaultModel()).toBe(OPUS)
  })

  it('still switches with a Code Puppy that cannot give a chat its own model (as it always did: for everything)', async () => {
    const env = setup({ bootstrap: false, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: 'Done.', stopReason: 'end_turn' }] })
    const sessionId = await startChat(env)
    expect((await env.workspace.prompt(sessionId, 'Hello')).stopReason).toBe('end_turn')
    expect(env.runsOn(sessionId)).toBe(SONNET)
    expect(env.workspace.modelOf(sessionId)).toBe(SONNET)
    expect(heard(env)).toEqual(['Done.'])
  })
})

describe('when it should not switch', () => {
  const blocked: Turn[] = [{ says: OPUS_SPENT, stopReason: 'refusal' }]

  it('does nothing unless the user turned it on and chose both models', async () => {
    for (const settings of [{ ...ON, enabled: false }, { ...ON, secondary: null }, { ...ON, main: null }]) {
      const env = setup({ settings, turns: blocked })
      const result = await env.workspace.prompt(await startChat(env), 'Hello')
      expect(result.stopReason).toBe('refusal')
      expect(heard(env)).toEqual([OPUS_SPENT])
      expect(env.prompts).toHaveLength(1)
      expect(env.switches).toEqual([])
    }
  })

  it('does nothing when the chat is not on the main model', async () => {
    const env = setup({ model: 'gpt-5.6-sol', turns: blocked })
    await env.workspace.prompt(await startChat(env), 'Hello')
    expect(heard(env)).toEqual([OPUS_SPENT])
    expect(env.prompts).toHaveLength(1)
  })

  it('does nothing in a chat the user put on another model, and still works in the others', async () => {
    const env = setup({ turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: OPUS_SPENT, stopReason: 'refusal' }, { stopReason: 'end_turn' }] })
    const chosen = await startChat(env)
    const onDefault = (await env.workspace.create('chat')).sessionId
    await env.workspace.setModel('gpt-5.6-sol', chosen)

    // (the fake says Opus is spent whatever the chat runs on: what matters is that this chat is not on the main model)
    expect((await env.workspace.prompt(chosen, 'Hello')).stopReason).toBe('refusal')
    expect(heard(env)).toEqual([OPUS_SPENT])
    expect(env.runsOn(chosen)).toBe('gpt-5.6-sol')

    expect((await env.workspace.prompt(onDefault, 'Hello')).stopReason).toBe('end_turn')
    expect(env.switches).toEqual([{ sessionId: onDefault, from: OPUS, to: SONNET }])
  })

  it('does nothing for a failure that is not a spent quota', async () => {
    const env = setup({ turns: [{ says: `${RUN_FAILED}: Connection error.`, stopReason: 'refusal' }] })
    await env.workspace.prompt(await startChat(env), 'Hello')
    expect(heard(env)).toEqual([`${RUN_FAILED}: Connection error.`])
    expect(env.prompts).toHaveLength(1)
    expect(env.switches).toEqual([])
  })
})

describe('a turn that runs into a usage limit, with nothing set up', () => {
  const HAIKU = 'claude-haiku-5-5'
  const AUTO: ModelFallbackSettings = { automatic: true, enabled: false, main: null, secondary: null }
  // What the models cost, as the quota service reads it: Opus is in the large tier, Sonnet is not, Haiku is free.
  const costs: ModelCosts = { names: [OPUS, SONNET, HAIKU], burnRates: { [OPUS]: 1, [SONNET]: 0.58, [HAIKU]: 0 } }

  it('carries on with the best model that still has quota, with no model chosen by the user', async () => {
    const env = setup({ settings: AUTO, costs, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: 'Done.', stopReason: 'end_turn' }] })
    const sessionId = await startChat(env)

    const result = await env.workspace.prompt(sessionId, 'Please tidy the readme.')

    expect(result.stopReason).toBe('end_turn')
    expect(env.runsOn(sessionId)).toBe(SONNET)
    expect(env.switches).toEqual([{ sessionId, from: OPUS, to: SONNET }])
    expect(heard(env)).toEqual(['Done.']) // the window never saw the 402
    expect(env.text(1)).toBe('Please tidy the readme.')
  })

  it('goes on to another model when the replacement is out too, and the work still gets done', async () => {
    const env = setup({
      settings: AUTO,
      costs,
      turns: [{ usesTool: true, says: OPUS_SPENT, stopReason: 'refusal' }, { says: SONNET_SPENT, stopReason: 'refusal' }, { says: 'Finished.', stopReason: 'end_turn' }],
    })
    const sessionId = await startChat(env)

    const result = await env.workspace.prompt(sessionId, 'Rename the helper everywhere.')

    expect(result.stopReason).toBe('end_turn')
    expect(env.runsOn(sessionId)).toBe(HAIKU) // the standard quota was spent too, so only a free model could answer
    expect(env.switches).toEqual([{ sessionId, from: OPUS, to: SONNET }, { sessionId, from: SONNET, to: HAIKU }])
    expect(heard(env)).toEqual(['Finished.'])
    expect(env.prompts).toHaveLength(3)
    expect(env.text(2)).toBe(RETRY_NOTE) // every model after the first is told some of the work may be done
  })

  it('shows the error, once, when there is nothing left to carry on with', async () => {
    const env = setup({ settings: AUTO, costs: { names: [OPUS], burnRates: { [OPUS]: 1 } }, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }] })
    const sessionId = await startChat(env)
    expect((await env.workspace.prompt(sessionId, 'Hello')).stopReason).toBe('refusal')
    expect(heard(env)).toEqual([OPUS_SPENT])
    expect(env.switches).toEqual([])
    expect(env.runsOn(sessionId)).toBe(OPUS)
  })

  it('shows the error when it was turned off', async () => {
    const env = setup({ settings: { ...AUTO, automatic: false }, costs, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }] })
    const sessionId = await startChat(env)
    await env.workspace.prompt(sessionId, 'Hello')
    expect(heard(env)).toEqual([OPUS_SPENT])
    expect(env.switches).toEqual([])
  })

  it('stops after a few switches instead of chasing a spent quota for ever', async () => {
    const free = ['f1', 'f2', 'f3', 'f4', 'f5']
    const many: ModelCosts = { names: [OPUS, ...free], burnRates: { [OPUS]: 1, ...Object.fromEntries(free.map((name) => [name, 0])) } }
    const spent = (model: string) => ({ says: `${RUN_FAILED}: status_code: 402, model_name: ${model}, body: Large-model token quota exceeded`, stopReason: 'refusal' as const })
    const env = setup({ settings: AUTO, costs: many, turns: [spent(OPUS), spent('f1'), spent('f2'), spent('f3'), spent('f4')] })
    const sessionId = await startChat(env)
    expect((await env.workspace.prompt(sessionId, 'Hello')).stopReason).toBe('refusal')
    expect(env.switches).toHaveLength(4)
    expect(env.prompts).toHaveLength(5) // the first try and four more
    expect(heard(env)).toHaveLength(1) // and the last one's error is the one shown
  })

  it('does not run into the same wall twice: the next message starts on a model that still has quota', async () => {
    const env = setup({ settings: AUTO, costs, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: 'One.', stopReason: 'end_turn' }, { says: 'Two.', stopReason: 'end_turn' }] })
    const sessionId = await startChat(env)
    await env.workspace.prompt(sessionId, 'First')
    expect(env.prompts).toHaveLength(2) // refused once, then answered
    await env.workspace.prompt(sessionId, 'Second')
    expect(env.prompts).toHaveLength(3) // the chat stayed on the model that works
    expect(env.runsOn(sessionId)).toBe(SONNET)
  })

  it('moves a new chat off a model known to be out before sending anything', async () => {
    const env = setup({ settings: AUTO, costs, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: 'One.', stopReason: 'end_turn' }, { says: 'Two.', stopReason: 'end_turn' }] })
    const first = await startChat(env)
    await env.workspace.prompt(first, 'First') // learns that Opus is out
    const second = (await env.workspace.create('chat')).sessionId // a new chat starts on the default model: Opus
    expect(env.workspace.modelOf(second)).toBe(OPUS)
    await env.workspace.prompt(second, 'Hello')
    expect(env.prompts).toHaveLength(3) // no refused try this time
    expect(env.runsOn(second)).toBe(SONNET)
    expect(env.switches.map((change) => change.sessionId)).toEqual([first, second]) // and it says so, as it did the first time
  })

  it("keeps going past the user's own secondary when that has run out too: Opus, then Sonnet, then whatever still answers", async () => {
    const pair: ModelFallbackSettings = { automatic: true, enabled: true, main: OPUS, secondary: SONNET }
    const env = setup({
      settings: pair,
      costs,
      turns: [{ usesTool: true, says: OPUS_SPENT, stopReason: 'refusal' }, { says: SONNET_SPENT, stopReason: 'refusal' }, { says: 'Finished.', stopReason: 'end_turn' }],
    })
    const sessionId = await startChat(env)

    const result = await env.workspace.prompt(sessionId, 'Rename the helper everywhere.')

    expect(result.stopReason).toBe('end_turn')
    expect(env.switches).toEqual([{ sessionId, from: OPUS, to: SONNET }, { sessionId, from: SONNET, to: HAIKU }]) // the pair first, then on
    expect(heard(env)).toEqual(['Finished.']) // no error ever reached the window
    expect(env.runsOn(sessionId)).toBe(HAIKU)
    expect(env.text(2)).toBe(RETRY_NOTE)
  })

  it('stops at the pair when keeping going is off, as the user asked', async () => {
    const strict: ModelFallbackSettings = { automatic: false, enabled: true, main: OPUS, secondary: SONNET }
    const env = setup({ settings: strict, costs, turns: [{ says: OPUS_SPENT, stopReason: 'refusal' }, { says: SONNET_SPENT, stopReason: 'refusal' }] })
    const sessionId = await startChat(env)
    expect((await env.workspace.prompt(sessionId, 'Hello')).stopReason).toBe('refusal')
    expect(env.switches).toEqual([{ sessionId, from: OPUS, to: SONNET }])
    expect(heard(env)).toHaveLength(1) // the secondary's error: nothing further was tried
  })
})
