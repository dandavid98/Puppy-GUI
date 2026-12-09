import { describe, expect, it } from 'vitest'
import { dictationBase, dictationNote, dictationReducer, NOT_DICTATING, withDictation, type DictationAction, type DictationUi } from './dictation'

const run = (actions: DictationAction[], from: DictationUi = NOT_DICTATING) => actions.reduce(dictationReducer, from)
const phase = (actions: DictationAction[], from?: DictationUi) => run(actions, from).phase

describe('dictationReducer: the mic button, from click to done', () => {
  it('goes starting > listening > stopping > idle on an ordinary go', () => {
    expect(phase([{ type: 'begin' }])).toBe('starting')
    expect(phase([{ type: 'begin' }, { type: 'listening' }])).toBe('listening')
    expect(phase([{ type: 'begin' }, { type: 'listening' }, { type: 'stop' }])).toBe('stopping')
    expect(phase([{ type: 'begin' }, { type: 'listening' }, { type: 'stop' }, { type: 'ended' }])).toBe('idle')
  })

  it('passes through preparing the first time, while the English model is fetched', () => {
    expect(phase([{ type: 'begin' }, { type: 'preparing' }])).toBe('preparing')
    expect(phase([{ type: 'begin' }, { type: 'preparing' }, { type: 'listening' }])).toBe('listening')
  })

  it('can be stopped before it is listening: that cancels it', () => {
    expect(phase([{ type: 'begin' }, { type: 'stop' }, { type: 'ended' }])).toBe('idle')
    expect(phase([{ type: 'begin' }, { type: 'preparing' }, { type: 'stop' }, { type: 'ended' }])).toBe('idle')
  })

  it('does not go back to listening once it has been told to stop, however late the news is', () => {
    expect(phase([{ type: 'begin' }, { type: 'stop' }, { type: 'listening' }])).toBe('stopping')
    expect(phase([{ type: 'begin' }, { type: 'listening' }, { type: 'stop' }, { type: 'preparing' }])).toBe('stopping')
  })

  it('keeps the reason when a go ends badly, and forgets it at the next one', () => {
    const failed = run([{ type: 'begin' }, { type: 'ended', error: 'No microphone.' }])
    expect(failed).toEqual({ phase: 'idle', error: 'No microphone.' })
    expect(dictationReducer(failed, { type: 'begin' }).error).toBeNull()
  })

  it('goes back to idle with the reason when it could not even be started', () => {
    expect(run([{ type: 'begin' }, { type: 'failed', error: 'Dictation is not available.' }])).toEqual({ phase: 'idle', error: 'Dictation is not available.' })
  })

  it('ignores news when it is not on: another message box\'s go, or one already over', () => {
    expect(run([{ type: 'ended' }])).toBe(NOT_DICTATING)
    expect(run([{ type: 'ended', error: 'Late.' }])).toBe(NOT_DICTATING)
    expect(run([{ type: 'listening' }, { type: 'preparing' }, { type: 'text', text: 'hi' }])).toBe(NOT_DICTATING)
    expect(run([{ type: 'stop' }])).toBe(NOT_DICTATING)
  })
})

describe('dictationNote: what the line under the box says', () => {
  it('says something for each stage, and nothing when it is off', () => {
    expect(dictationNote(NOT_DICTATING)).toBeNull()
    expect(dictationNote({ phase: 'starting', error: null })).toMatch(/Starting/)
    expect(dictationNote({ phase: 'preparing', error: null })).toMatch(/first time/)
    expect(dictationNote({ phase: 'listening', error: null })).toMatch(/click the mic again/)
    expect(dictationNote({ phase: 'stopping', error: null })).toMatch(/Finishing/)
  })
})

describe('withDictation: the words go in where the caret was', () => {
  it('fills an empty box', () => {
    expect(withDictation(dictationBase('', 0, 0), 'Hello there.')).toEqual({ value: 'Hello there.', caret: 12 })
  })

  it('puts a space between what was already typed and the words', () => {
    const base = dictationBase('Please check', 12, 12)
    expect(withDictation(base, 'the sales file.')).toEqual({ value: 'Please check the sales file.', caret: 28 })
  })

  it('does not double a space that is already there, either side', () => {
    expect(withDictation(dictationBase('Hi ', 3, 3), 'there').value).toBe('Hi there')
    expect(withDictation(dictationBase('Hi\n', 3, 3), 'there').value).toBe('Hi\nthere')
    expect(withDictation(dictationBase('A  B', 2, 2), 'x').value).toBe('A x B') // the draft has a space on each side of the caret already: none is added
  })

  it('goes in the middle, spaced both sides, with the caret after the new words', () => {
    const base = dictationBase('Send it to Sam', 7, 7) // after "Send it"
    expect(withDictation(base, 'right away')).toEqual({ value: 'Send it right away to Sam', caret: 18 })
  })

  it('replaces text that was selected', () => {
    const base = dictationBase('Email Sam about Friday', 6, 9) // "Sam" selected
    expect(withDictation(base, 'Priya').value).toBe('Email Priya about Friday')
  })

  it('replaces the last go each time rather than adding to it, because every call is from the same base', () => {
    const base = dictationBase('Note:', 5, 5)
    expect(withDictation(base, 'Hel').value).toBe('Note: Hel')
    expect(withDictation(base, 'Hello there').value).toBe('Note: Hello there')
  })

  it('leaves the draft exactly as it was while nothing has been said yet, or only silence', () => {
    expect(withDictation(dictationBase('Keep this', 4, 4), '').value).toBe('Keep this')
    expect(withDictation(dictationBase('Keep this', 4, 4), '   ').value).toBe('Keep this')
  })

  it('trims what the engine says: a later sentence arrives with a space on the front', () => {
    expect(withDictation(dictationBase('', 0, 0), ' Then export it. ').value).toBe('Then export it.')
  })
})
