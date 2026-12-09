import type { StopReason } from '@agentclientprotocol/sdk'

/** The part of Electron's `app.dock` that is used; macOS only, so the whole thing may be missing. */
export interface Dock {
  bounce(type: 'informational'): unknown
}

/**
 * The little bounce of the Dock icon that says "come and look", for when Code Puppy has finished a prompt and you are somewhere else.
 *
 * `informational` is one second of bounce; `critical` would go on until you came back, which is far too much for "done".
 * No bounce while you are in Puppy (you can see it finish), nor for a prompt you stopped yourself. A prompt that failed has no stop
 * reason and does bounce: it is over, and you will want to know.
 */
export function bounceDock(dock: Dock | undefined, windowFocused: () => boolean): (done: { stopReason?: StopReason }) => void {
  return ({ stopReason }) => {
    if (!dock || windowFocused() || stopReason === 'cancelled') return
    dock.bounce('informational')
  }
}
