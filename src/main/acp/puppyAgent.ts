import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createWriteStream } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientConnection,
  type ClientContext,
  type SessionNotification,
} from '@agentclientprotocol/sdk'
import type { AgentStatus, PermissionPrompt } from '@shared/api'
import type { Agent } from './agentPool'
import { jsonLinesOnly } from './jsonLinesOnly'
import { acpLaunch } from './launch'
import { PermissionBroker } from './permissionBroker'
import type { PermissionLevel } from '@shared/permissions'

type Events = {
  status: [AgentStatus]
  sessionUpdate: [SessionNotification]
  permissionRequest: [PermissionPrompt]
}

/** Before its first start, and again once stopped: "starts when next used", which is not an error. */
const IDLE: AgentStatus = { state: 'starting' }

/**
 * One long-lived `code-puppy --acp` process and its ACP connection, started IN
 * the folder it serves (see AgentPool for why that matters). Every
 * conversation for that folder is a session on this one connection, so we pay
 * Code Puppy's start-up cost once per folder, not per chat.
 */
export class PuppyAgent extends EventEmitter<Events> implements Agent {
  /** How long Code Puppy gets to answer `initialize` before we call it stuck (it can hang off the VPN). */
  startTimeoutMs = 90_000
  /** How long a stopped Code Puppy gets to exit on SIGTERM before it is killed outright. */
  stopGraceMs = 3_000
  private child: ChildProcess | null = null
  private connection: ClientConnection | null = null
  private connecting: Promise<ClientContext> | null = null
  private current: AgentStatus = IDLE
  /** Bumped by stop(), so a boot still waiting on `beforeStart` knows not to go ahead. */
  private generation = 0
  private readonly permissions: PermissionBroker

  constructor(
    private readonly locateBinary: () => string,
    /** The folder this process works in: its working directory, and what its shell tool and prompt see. */
    readonly folder: string,
    private readonly logPath: string,
    private readonly version: string,
    /** Awaited before each start: e.g. choosing the agent, which Code Puppy reads once, as it starts. */
    private readonly beforeStart: () => Promise<unknown> = async () => undefined,
    /** How much each chat may do without asking: at full access its permission questions are answered "allow". */
    levelOf: (sessionId: string) => PermissionLevel = () => 'standard',
    /** Added to Puppy's own environment at every start (see McpService.proxyEnvironment): asked again each time, since it changes with the network. */
    private readonly environment: () => NodeJS.ProcessEnv = () => ({}),
  ) {
    super()
    this.permissions = new PermissionBroker((prompt) => this.emit('permissionRequest', prompt), levelOf)
  }

  get status(): AgentStatus {
    return this.current
  }

  /** A ready ACP context, booting code-puppy on first use (or after a crash). */
  context(): Promise<ClientContext> {
    if (!this.connecting) {
      const attempt: Promise<ClientContext> = this.boot().catch((error: unknown) => {
        // Only the current attempt may tear down: one abandoned by restart() fails
        // late (its connection was closed under it) and must not kill its successor.
        if (this.connecting === attempt) {
          this.stop()
          this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) })
        }
        throw error
      })
      this.connecting = attempt
    }
    return this.connecting
  }

  async restart(): Promise<void> {
    this.stop()
    await this.context()
  }

  stop(): void {
    const child = this.child
    this.generation++
    this.child = null
    this.connecting = null
    this.current = IDLE // quietly: whoever stopped us reports what happens next (an error, or a restart)
    this.permissions.cancelAll()
    this.connection?.close()
    this.connection = null
    if (child) this.terminate(child)
  }

  /** SIGTERM, then SIGKILL if it is still around after the grace period: a stuck Code Puppy must not outlive a restart. */
  private terminate(child: ChildProcess): void {
    if (child.exitCode !== null || child.signalCode !== null) return
    const kill = setTimeout(() => child.kill('SIGKILL'), this.stopGraceMs)
    kill.unref() // never keep the app alive just to finish a kill
    child.once('exit', () => clearTimeout(kill))
    child.kill()
  }

  answerPermission(requestId: string, optionId: string | null): void {
    this.permissions.answer(requestId, optionId)
  }

  cancelPermissions(sessionId: string): void {
    this.permissions.cancelSession(sessionId)
  }

  private async boot(): Promise<ClientContext> {
    this.setStatus({ state: 'starting' })
    const generation = this.generation
    await this.beforeStart().catch(() => undefined) // best effort: Code Puppy's own default is a fine fallback
    if (generation !== this.generation) throw new Error('Code Puppy was stopped before it started.')
    const { command, args } = acpLaunch(this.locateBinary())
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: this.folder,
      env: { ...process.env, ...this.environment(), PWD: this.folder }, // shells trust $PWD over the real directory when it disagrees
    })
    this.child = child
    const log = createWriteStream(this.logPath, { flags: 'a' })
    log.write(`\n--- code-puppy started in ${this.folder} ---\n`)
    child.stderr.pipe(log)
    // stderr's end closes the log, but a failed spawn never ends it: close on 'error' too.
    const closeLog = () => {
      if (!log.writableEnded) log.end()
    }
    child.once('close', closeLog)
    child.once('error', closeLog)
    child.once('error', (error) => this.onChildGone(child, `Could not start Code Puppy: ${error.message}`))
    child.once('exit', (code, signal) =>
      this.onChildGone(child, `Code Puppy stopped unexpectedly (${signal ?? `exit code ${code}`}).`),
    )

    const stream = ndJsonStream(
      Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      (Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>).pipeThrough(jsonLinesOnly()),
    )
    const app = client()
      .onNotification('session/update', ({ params }) => {
        this.emit('sessionUpdate', params)
      })
      .onRequest('session/request_permission', ({ params }) => this.permissions.ask(params))

    this.connection = app.connect(stream)
    const context = this.connection.agent
    // Code Puppy does its own file I/O and shell; we only host approvals.
    await withTimeout(
      context.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'puppy-desktop', version: this.version },
      }),
      this.startTimeoutMs,
      'Code Puppy took too long to start. Check that you are on the VPN or Eagle WiFi, then Restart.',
    )
    if (generation !== this.generation) throw new Error('Code Puppy was stopped before it started.')
    this.setStatus({ state: 'ready' })
    return context
  }

  private onChildGone(child: ChildProcess, message: string): void {
    if (child !== this.child) return // an intentional stop() or an old process
    this.connection?.close(new Error(message)) // rejects in-flight requests
    this.stop()
    this.setStatus({ state: 'error', message })
  }

  private setStatus(status: AgentStatus): void {
    this.current = status
    this.emit('status', status)
  }
}

/** `promise`, or a rejection with `message` once `ms` have passed. */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}
