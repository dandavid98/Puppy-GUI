import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DictationEvent } from '@shared/dictation'
import { parseHelperLine, toDictationEvent } from './dictationHelper'

/** How the helper is run; tests hand in a pretend one. */
export type SpawnHelper = (command: string, args: string[]) => ChildProcessWithoutNullStreams

const runHelper: SpawnHelper = (command, args) => spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] })

/** A helper that is told to stop and does not get on with it is not left holding the microphone. */
const STOP_GRACE_MS = 5000
/** Apple's newer speech engine (SpeechAnalyzer) arrived with macOS 26. */
const FIRST_MACOS_WITH_SPEECH_ANALYZER = 26

/**
 * The Swift helper the build leaves beside the code (scripts/build-dictation.cjs), or null where dictation cannot work:
 * not a Mac, a Mac older than macOS 26, or no helper (the Swift build was skipped or failed).
 */
export function usableHelper({ mainDir, platform, systemVersion, exists = existsSync }: { mainDir: string; platform: string; systemVersion: string | undefined; exists?: (path: string) => boolean }): string | null {
  const major = Number.parseInt(systemVersion ?? '', 10)
  if (platform !== 'darwin' || !(major >= FIRST_MACOS_WITH_SPEECH_ANALYZER)) return null // written so that a version nobody can read (NaN) is no use either
  const helper = join(mainDir, '..', 'native', 'puppy-dictate')
  return exists(helper) ? helper : null
}

/** Everything about the go that is happening now. */
interface Run {
  child: ChildProcessWithoutNullStreams
  /** The helper has said it is listening (before that it is starting up, or fetching the English model). */
  listening: boolean
  stopAsked: boolean
  /** Kills a helper that was asked to stop and did not. */
  failsafe?: NodeJS.Timeout
}

/**
 * The mic button's engine room: runs the Swift helper while someone is dictating and passes on what it hears.
 * One go at a time. Every go ends with exactly one `ended` event, whatever happened, so the window never waits on a
 * microphone that is not there.
 */
export class Dictation extends EventEmitter<{ event: [DictationEvent] }> {
  private current: Run | null = null

  /** `audioFile` is for tests: the helper reads that recording instead of listening, so nobody has to speak, and then waits to be stopped, as a person would. */
  constructor(
    private readonly helper: string | null,
    private readonly options: { audioFile?: string; spawnHelper?: SpawnHelper } = {},
  ) {
    super()
  }

  get available(): boolean {
    return this.helper !== null
  }

  start(): void {
    if (!this.helper) throw new Error("Dictation isn't available in this copy of Puppy. It needs a Mac running macOS 26 or later.")
    if (this.current) throw new Error('Puppy is already listening.')
    const { audioFile, spawnHelper = runHelper } = this.options
    const run: Run = { child: spawnHelper(this.helper, ['listen', ...(audioFile ? ['--file', audioFile, '--hold'] : [])]), listening: false, stopAsked: false }
    this.current = run
    const { child } = run

    let over = false
    const end = (error?: string) => {
      if (over) return
      over = true
      clearTimeout(run.failsafe)
      if (this.current === run) this.current = null
      this.emit('event', error ? { type: 'ended', error } : { type: 'ended' })
    }

    const hear = (line: string) => {
      const helperEvent = parseHelperLine(line.trim())
      if (!helperEvent || over) return
      if (helperEvent.event === 'ready') run.listening = true
      const event = toDictationEvent(helperEvent)
      if (event?.type === 'ended') end(event.error)
      else if (event) this.emit('event', event)
    }
    let unread = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      unread += chunk
      for (let newline = unread.indexOf('\n'); newline >= 0; newline = unread.indexOf('\n')) {
        hear(unread.slice(0, newline))
        unread = unread.slice(newline + 1)
      }
    })
    child.stdin.on('error', () => undefined) // it may have gone already: that is what 'exit' is for
    child.on('error', (error) => end(`Dictation couldn't start: ${error.message}`))
    child.on('exit', () => end(run.stopAsked ? undefined : 'Dictation stopped unexpectedly. Try again.'))
  }

  /** Finish what has been said and stop. Before it is listening there is nothing to finish: it is cancelled. */
  stop(): void {
    const run = this.current
    if (!run || run.stopAsked) return
    run.stopAsked = true
    if (!run.listening) {
      run.child.kill('SIGTERM')
      return
    }
    run.child.stdin.write('stop\n')
    run.failsafe = setTimeout(() => run.child.kill('SIGKILL'), STOP_GRACE_MS).unref()
  }

  /** Puppy is closing: drop the microphone at once. */
  dispose(): void {
    this.current?.child.kill('SIGKILL')
  }
}
