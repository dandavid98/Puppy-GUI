import type { DictationEvent } from '@shared/dictation'

/** Where the mic button is: `starting` is asked-for-but-not-heard-back, `preparing` is fetching the English model (first time only). */
export type DictationPhase = 'idle' | 'starting' | 'preparing' | 'listening' | 'stopping'

export interface DictationUi {
  phase: DictationPhase
  /** Why the last go did not work, in plain words. Cleared by the next go. */
  error: string | null
}

export const NOT_DICTATING: DictationUi = { phase: 'idle', error: null }

/** What the person did (`begin`, `stop`), what could not be started (`failed`), and what the main process says. */
export type DictationAction = { type: 'begin' } | { type: 'stop' } | { type: 'failed'; error: string } | DictationEvent

export function dictationReducer(ui: DictationUi, action: DictationAction): DictationUi {
  switch (action.type) {
    case 'begin':
      return { phase: 'starting', error: null }
    case 'stop':
      return ui.phase === 'idle' ? ui : { ...ui, phase: 'stopping' }
    case 'failed':
      return { phase: 'idle', error: action.error }
    case 'ended':
      return ui.phase === 'idle' ? ui : { phase: 'idle', error: action.error ?? null } // nothing of ours is on: it is another box's, or already over
    case 'preparing':
      return ui.phase === 'starting' ? { ...ui, phase: 'preparing' } : ui
    case 'listening':
      return ui.phase === 'starting' || ui.phase === 'preparing' ? { ...ui, phase: 'listening' } : ui
    case 'text':
      return ui
  }
}

/** The line under the box while the mic is on. */
export function dictationNote({ phase }: DictationUi): string | null {
  switch (phase) {
    case 'starting':
      return 'Starting...'
    case 'preparing':
      return "Getting Apple's English speech ready. This only happens the first time."
    case 'listening':
      return "Listening... click the mic again when you're done."
    case 'stopping':
      return 'Finishing...'
    case 'idle':
      return null
  }
}

/** The draft either side of where the words go: the caret, or the text that was selected (the words replace it). */
export interface DictationBase {
  before: string
  after: string
}

export function dictationBase(draft: string, selectionStart: number, selectionEnd: number): DictationBase {
  return { before: draft.slice(0, selectionStart), after: draft.slice(selectionEnd) }
}

/**
 * The draft with what has been said so far dropped in, and where the caret goes (the end of the new words). Spaced the way a person
 * would: a space between the draft and the words only if neither side has one already. Each call is from the same base, so each
 * replaces the last rather than adding to it.
 */
export function withDictation({ before, after }: DictationBase, said: string): { value: string; caret: number } {
  const words = said.trim()
  if (!words) return { value: before + after, caret: before.length }
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^\s/.test(after) ? ' ' : ''
  const head = before + lead + words
  return { value: head + trail + after, caret: head.length }
}
