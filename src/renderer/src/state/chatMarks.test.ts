import { describe, expect, it } from 'vitest'
import { chatMarks } from './chatMarks'
import type { Thread } from './store'

const thread = (running: boolean) => ({ running }) as Thread

describe('chatMarks', () => {
  it('marks a chat that is working, and one that finished unseen, and nothing else', () => {
    const marks = chatMarks({ busy: thread(true), idle: thread(false), done: thread(false) }, ['done'])
    expect(marks).toEqual({ busy: 'working', done: 'done' })
  })

  it('shows working over done: a chat answering again is working', () => {
    expect(chatMarks({ a: thread(true) }, ['a'])).toEqual({ a: 'working' })
  })

  it('marks an unseen chat even when its thread is not open any more', () => {
    expect(chatMarks({}, ['gone'])).toEqual({ gone: 'done' })
  })
})
