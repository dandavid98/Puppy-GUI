import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SessionIndex } from './sessionIndex'

const fresh = () => join(mkdtempSync(join(tmpdir(), 'puppy-index-')), 'sessions.json')

describe('SessionIndex', () => {
  it('knows only the sessions it was told about, whatever the id looks like', () => {
    const index = new SessionIndex(fresh())
    for (const id of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(index.get(id)).toBeUndefined()
      expect(index.update(id, { title: 'sneaky' })).toBeUndefined()
    }
    expect(index.get('anything-else')).toBeUndefined()
  })

  it('keeps sessions across restarts', () => {
    const path = fresh()
    new SessionIndex(path).create('sess_1', 'chat')
    expect(new SessionIndex(path).get('sess_1')?.kind).toBe('chat')
  })

  it('remembers the pack and the agent a chat was started from, across restarts', () => {
    const path = fresh()
    const index = new SessionIndex(path)
    index.create('in_pack', 'chat', 'seller-insights')
    index.create('from_agent', 'chat', undefined, 'qa-kitten')
    index.create('plain', 'chat')
    const again = new SessionIndex(path)
    expect(again.get('in_pack')).toMatchObject({ packId: 'seller-insights' })
    expect(again.get('in_pack')?.agent).toBeUndefined()
    expect(again.get('from_agent')).toMatchObject({ agent: 'qa-kitten' })
    expect(again.get('from_agent')?.packId).toBeUndefined()
    expect(again.get('plain')?.agent).toBeUndefined()
  })

  it('keeps the agent when the chat is renamed or pinned: where it started does not change', () => {
    const index = new SessionIndex(fresh())
    index.create('s', 'chat', undefined, 'qa-kitten')
    index.update('s', { title: 'Renamed', pinned: true })
    expect(index.get('s')).toMatchObject({ agent: 'qa-kitten', title: 'Renamed', pinned: true })
  })
})
