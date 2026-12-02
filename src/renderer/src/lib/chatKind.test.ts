import { describe, expect, it } from 'vitest'
import { chatKind } from './chatKind'

describe('chatKind: what sort of conversation a sidebar row is', () => {
  it('is a plain chat unless it began somewhere in particular', () => {
    expect(chatKind({ kind: 'chat' })).toBe('chat')
    expect(chatKind({ kind: 'chat', packId: null, agent: null })).toBe('chat')
  })

  it('is a pack chat when it started in a pack', () => {
    expect(chatKind({ kind: 'chat', packId: 'seller-insights', agent: null })).toBe('pack')
  })

  it('is an agent chat when it started from an agent', () => {
    expect(chatKind({ kind: 'chat', packId: null, agent: 'qa-kitten' })).toBe('agent')
  })

  it('says pack when both are recorded: the pack is what shapes the chat', () => {
    expect(chatKind({ kind: 'chat', packId: 'p', agent: 'qa-kitten' })).toBe('pack')
  })

  it('is code for a code session, whatever else it carries', () => {
    expect(chatKind({ kind: 'code' })).toBe('code')
    expect(chatKind({ kind: 'code', packId: 'p', agent: 'a' })).toBe('code')
  })

  it('treats an empty id as none (an old record, or one cleared)', () => {
    expect(chatKind({ kind: 'chat', packId: '', agent: '' })).toBe('chat')
  })
})
