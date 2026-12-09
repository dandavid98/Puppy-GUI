/**
 * What the window is told while the mic button is on (main → window, Push.dictation). The Swift helper behind it says more
 * (see native/dictate/main.swift); this is the part the window needs, with the errors already in plain words.
 */
export type DictationEvent =
  /** Getting Apple's English speech model, which only happens the first time. */
  | { type: 'preparing' }
  | { type: 'listening' }
  /** Everything said so far in this go. Each one replaces the one before: the end of it is still being worked out. */
  | { type: 'text'; text: string }
  /** Over, one way or another. `error` is what to tell the person, if it did not go well. */
  | { type: 'ended'; error?: string }
