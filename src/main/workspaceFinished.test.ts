import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PromptResponse } from '@agentclientprotocol/sdk'
import { describe, expect, it } from 'vitest'
import type { AgentPool } from './acp/agentPool'
import { SessionIndex } from './sessionIndex'
import type { SettingsStore } from './settings'
import { Workspace } from './workspace'

type Finished = { sessionId: string; stopReason?: PromptResponse['stopReason'] }

/** A Code Puppy that ends each prompt as scripted: a stop reason, or `'fail'` for a request that blows up. Smart titles are on. */
function setup(ends: (PromptResponse['stopReason'] | 'fail')[]) {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-finished-'))
  let asked = 0
  let created = 0
  const context = {
    request: async (method: string) => {
      if (method === 'session/new') return { sessionId: `s${++created}`, configOptions: [] }
      if (method === 'session/prompt') {
        const end = ends[asked++] ?? 'end_turn'
        if (end === 'fail') throw new Error('the model went away')
        return { stopReason: end }
      }
      return {}
    },
    notify: async () => undefined,
  }
  const pool = new EventEmitter()
  Object.assign(pool, { forFolder: () => ({ context: async () => context }), folders: () => [], cancelPermissions: () => undefined })
  const workspace = new Workspace(pool as unknown as AgentPool, new SessionIndex(join(dir, 'sessions.json')), { get: () => ({ smartTitles: true }) } as unknown as SettingsStore, join(dir, 'chats'), () => ({}))
  const finished: Finished[] = []
  workspace.on('finished', (event: Finished) => finished.push(event))
  const settle = () => new Promise((resolve) => setTimeout(resolve, 60)) // the title turn runs on its own, after the answer
  return { workspace, finished, settle, asked: () => asked }
}

describe('Workspace says when a prompt is finished, once, however it ended', () => {
  it('says it once with how it ended, even though the title is then asked for in a turn of its own', async () => {
    const { workspace, finished, settle, asked } = setup(['end_turn', 'end_turn'])
    const { sessionId } = await workspace.create('chat')
    await workspace.prompt(sessionId, 'Plan my quarterly review')
    await settle()
    expect(asked(), 'the title turn did run').toBe(2)
    expect(finished).toEqual([{ sessionId, stopReason: 'end_turn' }])
  })

  it('says a stopped prompt was cancelled', async () => {
    const { workspace, finished } = setup(['cancelled'])
    const { sessionId } = await workspace.create('chat')
    await workspace.prompt(sessionId, 'Long job')
    expect(finished).toEqual([{ sessionId, stopReason: 'cancelled' }])
  })

  it('says it when the request failed, with no stop reason, and the failure still reaches the caller', async () => {
    const { workspace, finished } = setup(['fail'])
    const { sessionId } = await workspace.create('chat')
    await expect(workspace.prompt(sessionId, 'Hello')).rejects.toThrow('the model went away')
    expect(finished).toEqual([{ sessionId, stopReason: undefined }])
  })

  it('says nothing for a message turned away before anything was sent', async () => {
    const { workspace, finished } = setup([])
    const { sessionId } = await workspace.create('chat')
    const gone = { kind: 'file', name: 'gone.xlsx', mimeType: '', path: join(tmpdir(), 'puppy-no-such-file.xlsx'), size: 1 } as const
    await expect(workspace.prompt(sessionId, 'read it', [gone])).rejects.toThrow('gone.xlsx')
    expect(finished).toEqual([])
  })
})
