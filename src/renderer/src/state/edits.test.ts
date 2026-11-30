import { describe, expect, it } from 'vitest'
import { latestReply, targetOf } from './edits'
import type { ThreadItem } from './thread'

const user = (id: string, text: string): ThreadItem => ({ type: 'user', id, text })
const reply = (id: string, text: string): ThreadItem => ({ type: 'assistant', id, text })

describe('targetOf', () => {
  it('tells repeated messages apart by how many said the same before (whitespace aside)', () => {
    const items = [user('u1', 'Shorter'), reply('a1', 'Hi there'), user('u2', 'Shorter '), reply('a2', 'Hithere')]
    expect(targetOf(items, items[0] as never)).toEqual({ kind: 'user', text: 'Shorter', occurrence: 0 })
    expect(targetOf(items, items[2] as never)).toEqual({ kind: 'user', text: 'Shorter ', occurrence: 1 })
    expect(targetOf(items, items[3] as never)).toEqual({ kind: 'assistant', text: 'Hithere', occurrence: 1 })
  })
})

describe('latestReply', () => {
  it("is the last message when it is Code Puppy's, thoughts and notes aside", () => {
    const answered: ThreadItem[] = [user('u1', 'Hi'), reply('a1', 'Hello'), { type: 'note', id: 'n', text: 'Switched model' }]
    expect(latestReply(answered)?.id).toBe('a1')
    expect(latestReply([...answered, user('u2', 'More?')])).toBeUndefined()
    expect(latestReply([user('u1', 'Hi'), reply('a1', 'Hello'), { type: 'error', id: 'e', text: 'Failed' }])).toBeUndefined()
  })
})
