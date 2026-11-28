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
})
