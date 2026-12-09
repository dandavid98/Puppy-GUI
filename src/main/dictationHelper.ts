import type { DictationEvent } from '@shared/dictation'

/** One line from the Swift helper (native/dictate/main.swift). */
export type HelperEvent =
  | { event: 'preparing' }
  | { event: 'ready' }
  | { event: 'text'; text: string }
  | { event: 'done' }
  | { event: 'error'; code: string; detail?: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** A line the helper printed, or null for anything that is not one of its messages (the system sometimes prints its own). */
export function parseHelperLine(line: string): HelperEvent | null {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return null
  }
  if (!isRecord(value)) return null
  switch (value.event) {
    case 'preparing':
    case 'ready':
    case 'done':
      return { event: value.event }
    case 'text':
      return typeof value.text === 'string' ? { event: 'text', text: value.text } : null
    case 'error':
      return { event: 'error', code: typeof value.code === 'string' ? value.code : 'engine', detail: typeof value.detail === 'string' ? value.detail : undefined }
    default:
      return null
  }
}

/** What to tell the person when dictation could not go ahead, and what to do about it. */
export function explainFailure(code: string, detail?: string): string {
  switch (code) {
    case 'mic-denied':
      return "Puppy can't use the microphone. Turn it on for Puppy in System Settings > Privacy & Security > Microphone, then try again."
    case 'no-mic':
      return "Puppy can't find a microphone. Plug one in, or pick one in System Settings > Sound > Input."
    case 'assets':
      return "Puppy couldn't download Apple's English speech model (it only needs to once). Check you are on the VPN or Eagle WiFi, then try again."
    case 'unsupported-language':
      return "This Mac can't do English dictation."
    case 'file':
      return "Puppy couldn't read that audio file."
    default:
      return `Dictation stopped: ${detail?.trim() || 'something went wrong'}. Try again.`
  }
}

/** The helper's line as the window should hear it (null when it needs no telling). */
export function toDictationEvent(helper: HelperEvent): DictationEvent | null {
  switch (helper.event) {
    case 'preparing':
      return { type: 'preparing' }
    case 'ready':
      return { type: 'listening' }
    case 'text':
      return { type: 'text', text: helper.text }
    case 'done':
      return { type: 'ended' }
    case 'error':
      return { type: 'ended', error: explainFailure(helper.code, helper.detail) }
  }
}
