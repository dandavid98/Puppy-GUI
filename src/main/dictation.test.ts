import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { DictationEvent } from '@shared/dictation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Dictation, usableHelper } from './dictation'

/** A pretend helper: say things with `print`, and see what it was sent and whether it was killed. */
function pretendHelper() {
  const stdout = new PassThrough()
  const stdin = new PassThrough()
  const sent: string[] = []
  stdin.on('data', (chunk: Buffer) => sent.push(chunk.toString()))
  const child = Object.assign(new EventEmitter(), {
    stdout,
    stdin,
    stderr: new PassThrough(),
    kill: vi.fn((signal: string) => {
      child.emit('exit', null, signal)
      return true
    }),
  })
  return {
    child: child as unknown as ChildProcessWithoutNullStreams,
    print: (...lines: string[]) => stdout.write(lines.map((line) => `${line}\n`).join('')),
    raw: (chunk: string) => stdout.write(chunk),
    exit: (code = 0) => child.emit('exit', code, null),
    fail: (error: Error) => child.emit('error', error),
    sent,
    kill: child.kill,
  }
}

const HELPER = '/app/out/native/puppy-dictate'

function setup(options: { audioFile?: string; helper?: string | null } = {}) {
  const helper = pretendHelper()
  const spawnHelper = vi.fn(() => helper.child)
  const dictation = new Dictation(options.helper === undefined ? HELPER : options.helper, { audioFile: options.audioFile, spawnHelper })
  const events: DictationEvent[] = []
  dictation.on('event', (event) => events.push(event))
  /** The helper's output reaches us on the next turn of the event loop. */
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  return { helper, spawnHelper, dictation, events, settle }
}

afterEach(() => vi.useRealTimers())

describe('Dictation: one go at the mic button', () => {
  it('runs the helper, and passes on what it hears in order, ending when it is done', async () => {
    const { helper, spawnHelper, dictation, events, settle } = setup()
    dictation.start()
    expect(spawnHelper).toHaveBeenCalledWith(HELPER, ['listen'])
    helper.print('{"event":"preparing"}', '{"event":"ready"}', '{"event":"text","text":"Hello"}', '{"event":"text","text":"Hello there."}', '{"event":"done"}')
    await settle()
    expect(events).toEqual([{ type: 'preparing' }, { type: 'listening' }, { type: 'text', text: 'Hello' }, { type: 'text', text: 'Hello there.' }, { type: 'ended' }])
  })

  it('reads a recording instead of listening when it is given one (for tests)', () => {
    const { dictation, spawnHelper } = setup({ audioFile: '/tmp/clip.aiff' })
    dictation.start()
    expect(spawnHelper).toHaveBeenCalledWith(HELPER, ['listen', '--file', '/tmp/clip.aiff', '--hold'])
  })

  it('puts a line back together when it arrives in pieces, and splits several that arrive at once', async () => {
    const { helper, dictation, events, settle } = setup()
    dictation.start()
    helper.raw('{"event":"ready"}\n{"event":"te')
    helper.raw('xt","text":"Hi"}\n{"event":"text","text":"Hi you"}\n')
    await settle()
    expect(events).toEqual([{ type: 'listening' }, { type: 'text', text: 'Hi' }, { type: 'text', text: 'Hi you' }])
  })

  it('ignores anything the helper prints that is not one of its messages', async () => {
    const { helper, dictation, events, settle } = setup()
    dictation.start()
    helper.print('2026-12-09 objc[123]: some system chatter', '{"event":"ready"}', 'garbage')
    await settle()
    expect(events).toEqual([{ type: 'listening' }])
  })

  it('ends with the reason, in plain words, when the helper reports a problem, and only once', async () => {
    const { helper, dictation, events, settle } = setup()
    dictation.start()
    helper.print('{"event":"error","code":"mic-denied","detail":""}')
    await settle()
    helper.exit(1) // the helper then exits, as it does after reporting a problem
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'ended', error: expect.stringContaining('Microphone') })
  })

  it('says so when the helper dies without a word', () => {
    const { helper, dictation, events } = setup()
    dictation.start()
    helper.exit(139)
    expect(events).toEqual([{ type: 'ended', error: 'Dictation stopped unexpectedly. Try again.' }])
  })

  it('says so when the helper cannot be run at all', () => {
    const { helper, dictation, events } = setup()
    dictation.start()
    helper.fail(new Error('spawn EACCES'))
    expect(events).toEqual([{ type: 'ended', error: "Dictation couldn't start: spawn EACCES" }])
  })
})

describe('Dictation: stopping', () => {
  it('asks a listening helper to finish, and ends when it has, with no error and without killing it', async () => {
    const { helper, dictation, events, settle } = setup()
    dictation.start()
    helper.print('{"event":"ready"}', '{"event":"text","text":"Almost"}')
    await settle()
    dictation.stop()
    expect(helper.sent).toEqual(['stop\n'])
    expect(helper.kill).not.toHaveBeenCalled()
    helper.print('{"event":"text","text":"Almost done."}', '{"event":"done"}')
    await settle()
    expect(events.at(-2)).toEqual({ type: 'text', text: 'Almost done.' })
    expect(events.at(-1)).toEqual({ type: 'ended' })
  })

  it('cancels a helper that is not listening yet (starting up, or fetching the English model)', () => {
    const { helper, dictation, events } = setup()
    dictation.start()
    dictation.stop()
    expect(helper.kill).toHaveBeenCalledWith('SIGTERM')
    expect(events).toEqual([{ type: 'ended' }])
  })

  it('kills a helper that was told to stop and did not, so the microphone is not left on', async () => {
    vi.useFakeTimers()
    const { helper, dictation, events } = setup()
    dictation.start()
    helper.print('{"event":"ready"}')
    await vi.advanceTimersByTimeAsync(0)
    dictation.stop()
    expect(helper.kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    expect(helper.kill).toHaveBeenCalledWith('SIGKILL')
    expect(events.at(-1)).toEqual({ type: 'ended' })
  })

  it('does nothing if there is nothing to stop, and asks only once if told twice', async () => {
    const { helper, dictation, settle } = setup()
    expect(() => dictation.stop()).not.toThrow()
    dictation.start()
    helper.print('{"event":"ready"}')
    await settle()
    dictation.stop()
    dictation.stop()
    expect(helper.sent).toEqual(['stop\n'])
  })

  it('drops the microphone at once when Puppy closes', () => {
    const { helper, dictation } = setup()
    dictation.start()
    dictation.dispose()
    expect(helper.kill).toHaveBeenCalledWith('SIGKILL')
  })
})

describe('Dictation: one go at a time, and only where it can work', () => {
  it('refuses a second go while one is on, and allows another once it has ended', () => {
    const { helper, dictation } = setup()
    dictation.start()
    expect(() => dictation.start()).toThrow('already listening')
    helper.exit(0)
    expect(() => dictation.start()).not.toThrow()
  })

  it('is not available, and says why, without a helper', () => {
    const { dictation } = setup({ helper: null })
    expect(dictation.available).toBe(false)
    expect(() => dictation.start()).toThrow('macOS 26')
  })
})

describe('usableHelper: where dictation can work', () => {
  const found = () => true
  const base = { mainDir: '/app/out/main', platform: 'darwin', systemVersion: '26.7.1', exists: found }

  it('finds the helper the build left beside the code', () => {
    expect(usableHelper(base)).toBe('/app/out/native/puppy-dictate')
  })

  it('is no use on a Mac older than macOS 26, which has no such speech engine', () => {
    expect(usableHelper({ ...base, systemVersion: '15.5' })).toBeNull()
    expect(usableHelper({ ...base, systemVersion: '26.0' })).not.toBeNull()
  })

  it('is no use off a Mac, or when the system version is not known', () => {
    expect(usableHelper({ ...base, platform: 'linux' })).toBeNull()
    expect(usableHelper({ ...base, platform: 'win32' })).toBeNull()
    expect(usableHelper({ ...base, systemVersion: undefined })).toBeNull()
  })

  it('is no use if the Swift build did not leave a helper', () => {
    expect(usableHelper({ ...base, exists: () => false })).toBeNull()
  })
})
