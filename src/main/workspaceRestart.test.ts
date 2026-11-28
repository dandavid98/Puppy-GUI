import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentPool } from './acp/agentPool'
import { PermissionLevels } from './acp/permissionLevels'
import { SessionIndex } from './sessionIndex'
import type { SettingsStore } from './settings'
import { Workspace } from './workspace'

interface Call {
  process: number
  method: string
  params: Record<string, unknown>
}

/**
 * A Code Puppy that can restart: each process (a context) only knows the
 * sessions created or loaded in it, and replays a session's history as
 * session/update notifications when loading it, like the real one.
 */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-restart-'))
  const calls: Call[] = []
  const pool = new EventEmitter()
  let created = 0
  let generation = 0
  /** Runs once Code Puppy has answered a session/load: e.g. it restarting again, mid-reopen. */
  let afterLoad = () => {}

  function process() {
    const id = ++generation
    const known = new Set<string>()
    return {
      request: async (method: string, params: Record<string, unknown>) => {
        calls.push({ process: id, method, params })
        const sessionId = params.sessionId as string
        if (method === 'session/new') {
          const fresh = `s${++created}`
          known.add(fresh)
          return { sessionId: fresh, configOptions: [] }
        }
        if (method === 'session/load') {
          pool.emit('sessionUpdate', { sessionId, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'replayed' } } })
          known.add(sessionId)
          afterLoad()
          return { configOptions: [] }
        }
        if (method === 'session/set_mode') return { _meta: { puppy: { permission: params.modeId } } }
        if (!known.has(sessionId)) throw new Error(`unknown session: ${sessionId}`)
        if (method === 'session/prompt') return { stopReason: 'end_turn' }
        return { configOptions: [] }
      },
      notify: async () => undefined,
    }
  }

  let current = process()
  const agent = { context: async () => current }
  Object.assign(pool, { forFolder: () => agent, home: agent, folders: () => [], cancelPermissions: () => undefined })
  const index = new SessionIndex(join(dir, 'sessions.json'))
  const workspace = new Workspace(pool as unknown as AgentPool, index, { get: () => ({ smartTitles: false }) } as unknown as SettingsStore, join(dir, 'chats'), () => ({}), async () => [], new PermissionLevels())
  const restart = () => {
    current = process()
  }
  return { workspace, pool, calls, restart, latest: () => generation, onLoad: (hook: () => void) => (afterLoad = hook) }
}

describe('Workspace, after Code Puppy restarts', () => {
  it('loads an open chat into the new process before talking to it', async () => {
    const { workspace, calls, restart, latest } = setup()
    const { sessionId } = await workspace.create('chat')
    restart()
    expect(await workspace.prompt(sessionId, 'still there?')).toMatchObject({ stopReason: 'end_turn' })
    const inNew = calls.filter((call) => call.process === latest()).map((call) => call.method)
    expect(inNew).toEqual(['session/load', 'session/prompt'])
  })

  it('keeps the replayed history away from the window, which already shows it', async () => {
    const { workspace, pool, restart } = setup()
    const { sessionId } = await workspace.create('chat')
    const muted: boolean[] = []
    pool.on('sessionUpdate', ({ sessionId: from }) => muted.push(workspace.isReopening(from)))
    restart()
    await workspace.prompt(sessionId, 'hello')
    expect(muted).toEqual([true])
    expect(workspace.isReopening(sessionId)).toBe(false)
  })

  it("gives the chat its permission level back in the new process", async () => {
    const { workspace, calls, restart, latest } = setup()
    const { sessionId } = await workspace.create('chat')
    await workspace.setPermissionLevel(sessionId, 'full')
    restart()
    await workspace.prompt(sessionId, 'go')
    const setMode = calls.find((call) => call.process === latest() && call.method === 'session/set_mode')
    expect(setMode?.params).toEqual({ sessionId, modeId: 'full' })
  })

  it('loads it once, however many requests arrive together', async () => {
    const { workspace, calls, restart, latest } = setup()
    const { sessionId } = await workspace.create('chat')
    restart()
    await Promise.all([workspace.prompt(sessionId, 'one'), workspace.cancel(sessionId), workspace.prompt(sessionId, 'two')])
    const loads = calls.filter((call) => call.process === latest() && call.method === 'session/load')
    expect(loads).toHaveLength(1)
  })

  it('never waits on itself when Code Puppy restarts again in the middle of a reopen', async () => {
    const { workspace, restart, onLoad } = setup()
    const { sessionId } = await workspace.create('chat')
    await workspace.setPermissionLevel(sessionId, 'full') // so the reopen has restoring to do after its load
    restart()
    onLoad(() => {
      onLoad(() => {})
      restart()
    })
    const settled = workspace.prompt(sessionId, 'hello?').then(
      () => 'settled',
      () => 'settled',
    )
    const stuck = new Promise((done) => setTimeout(() => done('stuck'), 1_000))
    expect(await Promise.race([settled, stuck])).toBe('settled')
    expect(workspace.isReopening(sessionId)).toBe(false)
  })

  it('leaves a chat in a process that never restarted alone', async () => {
    const { workspace, calls } = setup()
    const { sessionId } = await workspace.create('chat')
    await workspace.prompt(sessionId, 'hi')
    expect(calls.some((call) => call.method === 'session/load')).toBe(false)
  })
})
