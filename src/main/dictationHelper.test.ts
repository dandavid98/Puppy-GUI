import { describe, expect, it } from 'vitest'
import { explainFailure, parseHelperLine, toDictationEvent } from './dictationHelper'

describe('parseHelperLine: what the Swift helper prints, one JSON object a line', () => {
  it('reads each of its messages', () => {
    expect(parseHelperLine('{"event":"preparing"}')).toEqual({ event: 'preparing' })
    expect(parseHelperLine('{"event":"ready"}')).toEqual({ event: 'ready' })
    expect(parseHelperLine('{"event":"done"}')).toEqual({ event: 'done' })
    expect(parseHelperLine('{"text":"Hello there.","event":"text"}')).toEqual({ event: 'text', text: 'Hello there.' })
    expect(parseHelperLine('{"code":"mic-denied","event":"error","detail":""}')).toEqual({ event: 'error', code: 'mic-denied', detail: '' })
  })

  it('keeps leading spaces in text: a later sentence arrives as " Then ..." and the space is what joins it to the first', () => {
    expect(parseHelperLine('{"event":"text","text":" Then export it."}')).toEqual({ event: 'text', text: ' Then export it.' })
  })

  it('ignores anything that is not one of its messages, rather than trusting it', () => {
    for (const line of ['', 'not json', '[1,2]', '42', '{"event":"unheard-of"}', '{"event":"text"}', '{"event":"text","text":7}', '{}']) {
      expect(parseHelperLine(line), line).toBeNull()
    }
  })

  it('treats an error that names no code as a general one', () => {
    expect(parseHelperLine('{"event":"error"}')).toEqual({ event: 'error', code: 'engine', detail: undefined })
  })
})

describe('explainFailure: plain words, and what to do about it', () => {
  it('says where to turn the microphone on', () => {
    expect(explainFailure('mic-denied')).toContain('System Settings > Privacy & Security > Microphone')
  })

  it('says there is no microphone, and where to pick one', () => {
    expect(explainFailure('no-mic')).toContain('System Settings > Sound > Input')
  })

  it('blames the network, and names the VPN, when the English model could not be fetched', () => {
    expect(explainFailure('assets')).toMatch(/VPN/)
  })

  it('passes on what the helper said for anything it does not know, without dumping an empty message', () => {
    expect(explainFailure('engine', ' the engine fell over ')).toBe('Dictation stopped: the engine fell over. Try again.')
    expect(explainFailure('engine')).toBe('Dictation stopped: something went wrong. Try again.')
  })
})

describe('toDictationEvent: what the window hears', () => {
  it('turns the helper’s lines into the window’s events', () => {
    expect(toDictationEvent({ event: 'preparing' })).toEqual({ type: 'preparing' })
    expect(toDictationEvent({ event: 'ready' })).toEqual({ type: 'listening' })
    expect(toDictationEvent({ event: 'text', text: 'Hi' })).toEqual({ type: 'text', text: 'Hi' })
    expect(toDictationEvent({ event: 'done' })).toEqual({ type: 'ended' })
  })

  it('ends with the reason, in plain words, when the helper hit an error', () => {
    expect(toDictationEvent({ event: 'error', code: 'no-mic' })).toEqual({ type: 'ended', error: explainFailure('no-mic') })
  })
})
