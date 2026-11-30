import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cutFrom, editSavedHistory, isHistoryEdit, replaceReply, segments, type Message, type Part } from './history'

// Shaped like a real Code Puppy save: system prompt alone, then turns with thinking, tools and replies.
const request = (...parts: Part[]): Message => ({ kind: 'request', parts })
const response = (...parts: Part[]): Message => ({ kind: 'response', parts })
const system = { part_kind: 'system-prompt', content: 'You are Code Puppy.' }
const asked = (content: unknown) => ({ part_kind: 'user-prompt', content })
const said = (content: string) => ({ part_kind: 'text', content })
const thought = (content: string) => ({ part_kind: 'thinking', content, signature: 'sig' })
const tool = { part_kind: 'tool-call', tool_name: 'read_file', args: '{}' }
const toolReturn = { part_kind: 'tool-return', content: { ok: true } }

const history = () => [
  request(system),
  request(asked('Draft an email to Sam')),
  response(thought('Sam is a colleague'), said('Hi Sam,\n\nThanks!')),
  request(asked('Now one to Alex')),
  response(said('Let me check'), tool),
  request(toolReturn),
  response(said('Hi Alex,\n\nCheers!')),
  request(asked('Draft an email to Sam')),
  response(said('Hello again Sam')),
]

describe('segments', () => {
  it('shows what replay shows, merged as the window merges it', () => {
    expect(segments(history()).map(({ kind, text }) => [kind, text])).toEqual([
      ['user', 'Draft an email to Sam'],
      ['thought', 'Sam is a colleague'],
      ['assistant', 'Hi Sam,\n\nThanks!'],
      ['user', 'Now one to Alex'],
      ['assistant', 'Let me check'],
      ['tool', ''],
      ['assistant', 'Hi Alex,\n\nCheers!'],
      ['user', 'Draft an email to Sam'],
      ['assistant', 'Hello again Sam'],
    ])
  })

  it('reads the text of a prompt with an image in it, and skips empty text', () => {
    const shown = segments([request(asked(['What is this?', { kind: 'binary', data: 'xx' }])), response(said('  '), said('A dog'))])
    expect(shown.map(({ kind, text }) => [kind, text])).toEqual([
      ['user', 'What is this?'],
      ['assistant', 'A dog'],
    ])
  })
})

describe('replaceReply', () => {
  it('rewords the reply the user edited, and nothing else', () => {
    const edited = replaceReply(history(), { kind: 'assistant', text: 'Hi Alex, Cheers!', occurrence: 0 }, 'Hi Alex,\n\nThanks a lot!')
    expect(segments(edited).filter((segment) => segment.kind === 'assistant').map((segment) => segment.text)).toEqual(['Hi Sam,\n\nThanks!', 'Let me check', 'Hi Alex,\n\nThanks a lot!', 'Hello again Sam'])
    expect(edited).toHaveLength(history().length)
  })

  it('keeps thinking (and its signature) beside a reworded reply', () => {
    const edited = replaceReply(history(), { kind: 'assistant', text: 'Hi Sam,\n\nThanks!', occurrence: 0 }, 'Dear Sam')
    expect(edited[2].parts).toEqual([thought('Sam is a colleague'), said('Dear Sam')])
  })

  it('puts a reply that came in several parts into one, matching it as streamed live or as replayed', () => {
    const split = [request(asked('Hi')), response(said('Hello '), said('there'))]
    expect(replaceReply(split, { kind: 'assistant', text: 'Hello there', occurrence: 0 }, 'Hey')[1].parts).toEqual([said('Hey')])
    expect(replaceReply(split, { kind: 'assistant', text: 'Hellothere', occurrence: 0 }, 'Hey')[1].parts).toEqual([said('Hey')])
  })

  it('changes nothing when the reply cannot be found', () => {
    expect(() => replaceReply(history(), { kind: 'assistant', text: 'Never said this', occurrence: 0 }, 'x')).toThrow(/couldn't find/)
    expect(() => replaceReply(history(), { kind: 'assistant', text: 'Hi Sam, Thanks!', occurrence: 1 }, 'x')).toThrow(/couldn't find/)
  })
})

describe('cutFrom', () => {
  it('forgets the message and everything after it', () => {
    const cut = cutFrom(history(), { kind: 'user', text: 'Now one to Alex', occurrence: 0 })
    expect(cut).toEqual(history().slice(0, 3))
  })

  it('tells repeated messages apart by how many came before', () => {
    expect(cutFrom(history(), { kind: 'user', text: 'Draft an email to Sam', occurrence: 1 })).toEqual(history().slice(0, 7))
    expect(cutFrom(history(), { kind: 'user', text: 'Draft an email to Sam', occurrence: 0 })).toEqual([request(system)])
  })

  it('keeps a system prompt that shares the request, and finds a message under its attached files', () => {
    const shared = [request(system, asked('<context>notes.txt...</context>\n\nSummarise this'))]
    expect(cutFrom(shared, { kind: 'user', text: 'Summarise this', occurrence: 0 })).toEqual([request(system)])
  })

  it('does not mistake a longer message for a shorter one', () => {
    const similar = [request(asked('please fix it')), response(said('ok'))]
    expect(() => cutFrom(similar, { kind: 'user', text: 'fix it', occurrence: 0 })).toThrow(/couldn't find/)
  })
})

describe('editSavedHistory', () => {
  const saved = (envelope: object) => {
    const dir = mkdtempSync(join(tmpdir(), 'puppy-history-'))
    writeFileSync(join(dir, 'sess_1.json'), JSON.stringify(envelope))
    return { dir, read: () => JSON.parse(readFileSync(join(dir, 'sess_1.json'), 'utf8')) }
  }
  const edit = { type: 'cutFrom', target: { kind: 'user', text: 'Now one to Alex', occurrence: 0 } } as const

  it('rewrites the messages and keeps the rest of the envelope', () => {
    const { dir, read } = saved({ format: 2, code_puppy: '0.1.75', encoding: 'pydantic-ai-messages', messages: history() })
    editSavedHistory('sess_1', edit, dir)
    expect(read()).toEqual({ format: 2, code_puppy: '0.1.75', encoding: 'pydantic-ai-messages', messages: history().slice(0, 3) })
  })

  it('leaves a format it does not know untouched', () => {
    const { dir, read } = saved({ format: 3, messages: history() })
    expect(() => editSavedHistory('sess_1', edit, dir)).toThrow(/can't edit yet/)
    expect(read().messages).toEqual(history())
  })

  it('says so when there is no saved history', () => {
    expect(() => editSavedHistory('sess_missing', edit, mkdtempSync(join(tmpdir(), 'puppy-history-')))).toThrow(/couldn't read/)
  })
})

describe('isHistoryEdit', () => {
  const target = { kind: 'user', text: 'hi', occurrence: 0 }
  it('accepts the two edits, and nothing malformed', () => {
    expect(isHistoryEdit({ type: 'cutFrom', target })).toBe(true)
    expect(isHistoryEdit({ type: 'replaceReply', target: { ...target, kind: 'assistant' }, text: 'Hello' })).toBe(true)
    expect(isHistoryEdit({ type: 'replaceReply', target, text: '   ' })).toBe(false)
    expect(isHistoryEdit({ type: 'cutFrom', target: { ...target, occurrence: -1 } })).toBe(false)
    expect(isHistoryEdit({ type: 'deleteEverything', target })).toBe(false)
    expect(isHistoryEdit(null)).toBe(false)
  })
})
