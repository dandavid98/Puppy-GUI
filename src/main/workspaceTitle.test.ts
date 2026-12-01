import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PromptResponse, SessionNotification } from '@agentclientprotocol/sdk'
import { describe, expect, it } from 'vitest'
import { RUN_FAILED } from '@shared/usageLimit'
import type { AgentPool } from './acp/agentPool'
import { SessionIndex } from './sessionIndex'
import type { SettingsStore } from './settings'
import { Workspace } from './workspace'

/** What Code Puppy streams when the gateway says the model is spent (the 402 from a real chat's saved title). */
const SPENT = `${RUN_FAILED}: status_code: 402, model_name: claude-opus-5-5, body: {'error': {'message': "Large-model token quota exceeded for job family 'DATA ANALYTICS'."}}`
const FIRST_MESSAGE = 'Help me plan the quarterly review\nwith the numbers from March'

type Turn = { says: string; stopReason: PromptResponse['stopReason'] }

/** A Code Puppy that answers the chat's first message, then the request for its title, as scripted. Smart titles are on. */
function setup(turns: Turn[]) {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-title-'))
  const pool = new EventEmitter()
  let asked = 0
  let created = 0
  const context = {
    request: async (method: string, params: Record<string, unknown>) => {
      if (method === 'session/new') return { sessionId: `s${++created}`, configOptions: [] }
      if (method === 'session/prompt') {
        const turn = turns[asked++]
        const update: SessionNotification = { sessionId: params.sessionId as string, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: turn.says } } }
        pool.emit('sessionUpdate', update)
        return { stopReason: turn.stopReason }
      }
      return {}
    },
    notify: async () => undefined,
  }
  Object.assign(pool, { forFolder: () => ({ context: async () => context }), folders: () => [], cancelPermissions: () => undefined })
  const index = new SessionIndex(join(dir, 'sessions.json'))
  const workspace = new Workspace(pool as unknown as AgentPool, index, { get: () => ({ smartTitles: true }) } as unknown as SettingsStore, join(dir, 'chats'), () => ({}))

  /** Sends the first message, and waits for the title attempt that follows it (it runs on its own, after the answer). */
  async function firstMessage(): Promise<string | null> {
    const { sessionId } = await workspace.create('chat')
    await workspace.prompt(sessionId, FIRST_MESSAGE)
    for (let tries = 0; tries < 50 && asked < 2; tries++) await new Promise((resolve) => setTimeout(resolve, 5))
    await new Promise((resolve) => setTimeout(resolve, 20)) // let the attempt finish
    expect(asked, 'the title was asked for').toBe(2)
    return index.get(sessionId)?.title ?? null
  }
  return { firstMessage }
}

describe('a chat is titled by the model, but only with a real title', () => {
  it('uses the title the model wrote', async () => {
    const env = setup([{ says: 'Sure, here is a plan.', stopReason: 'end_turn' }, { says: 'Quarterly review planning', stopReason: 'end_turn' }])
    expect(await env.firstMessage()).toBe('Quarterly review planning')
  })

  it('keeps the first line of the message when the title request ran into the usage limit', async () => {
    const env = setup([{ says: 'Sure, here is a plan.', stopReason: 'end_turn' }, { says: SPENT, stopReason: 'refusal' }])
    expect(await env.firstMessage()).toBe('Help me plan the quarterly review')
  })

  it('keeps it too when the request did not finish, even if what it said looks like a title', async () => {
    const env = setup([{ says: 'Sure, here is a plan.', stopReason: 'end_turn' }, { says: 'Sorry about that', stopReason: 'refusal' }])
    expect(await env.firstMessage()).toBe('Help me plan the quarterly review')
  })

  it('does not take a failed-turn notice for a title, whatever the turn says about how it ended', async () => {
    const env = setup([{ says: 'Sure, here is a plan.', stopReason: 'end_turn' }, { says: SPENT, stopReason: 'end_turn' }])
    expect(await env.firstMessage()).toBe('Help me plan the quarterly review')
  })
})
