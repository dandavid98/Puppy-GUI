import type { ConnectionCapture } from '@shared/api'
import { readToken } from './jwt'

/**
 * Getting a new login token from a web page, the way a person does it by hand
 * ("open ProductWatch, run this in the console, copy the token"), minus the
 * person. Puppy opens the page in a window of its own, waits until the page
 * holds a token newer than the one in the file, and hands that back. Nothing
 * here knows Electron: the window is a `RenewalPage`, so the waiting can be
 * tested on its own.
 */

/** The part of a browser window the renewal needs. */
export interface RenewalPage {
  /** Forgets what this site kept in local storage, so it has to sign in afresh and issue a new token. */
  forgetSite(url: string): Promise<void>
  load(url: string): Promise<void>
  /** The address the page is on now: after a sign-in redirect it is the sign-in page, not the one asked for. */
  currentUrl(): string
  /** The page's own local storage value for `key`, or null. */
  readStorage(key: string): Promise<string | null>
  show(): void
  readonly closed: boolean
  close(): void
}

export interface RenewalRequest {
  url: string
  capture: ConnectionCapture
  /** True for a token worth saving. */
  accept: (token: string) => boolean
  /** True when a person asked for it: the window shows if signing in takes a moment, and waits for them. */
  interactive: boolean
}

export interface RenewalTiming {
  /** How often the page is looked at. */
  pollMs: number
  /** Interactive: how long a silent success gets before the window shows, so a quick one never flashes. */
  showAfterMs: number
  /** How long to wait before giving up: short when nobody is watching, long enough to sign in when somebody is. */
  silentMs: number
  interactiveMs: number
}

export const DEFAULT_TIMING: RenewalTiming = { pollMs: 1_000, showAfterMs: 3_000, silentMs: 45_000, interactiveMs: 5 * 60_000 }

const PATH = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/
const MAX_KEY = 200

/** A capture setting from the window, checked, or why not. */
export function toCapture(raw: unknown): ConnectionCapture {
  const value = (raw ?? {}) as Partial<ConnectionCapture>
  const storageKey = String(value.storageKey ?? '').trim()
  const tokenPath = String(value.tokenPath ?? '').trim()
  if (!storageKey || storageKey.length > MAX_KEY || /[\u0000-\u001f]/.test(storageKey)) throw new Error('Say which local storage key holds the token, like auth-storage.')
  if (tokenPath && !PATH.test(tokenPath)) throw new Error('The path to the token is names joined by dots, like state.token.')
  return { storageKey, tokenPath }
}

/** The token in a local storage value: the value itself when there is no path, else the string at `path` in its JSON. */
export function tokenAt(raw: string | null, path: string): string | null {
  if (!raw) return null
  if (!path) return raw.trim() || null
  let node: unknown
  try {
    node = JSON.parse(raw)
  } catch {
    return null
  }
  for (const part of path.split('.')) {
    if (!node || typeof node !== 'object') return null
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' && node.trim() ? node.trim() : null
}

/** A token worth saving over `current`: a login token that has not ended, and ends later than the one in the file. */
export function isNewerToken(candidate: string, current: string | undefined, now: number): boolean {
  const ends = readToken(candidate)?.expiresAtMs
  if (!ends || ends <= now) return false
  const currentEnds = current ? readToken(current)?.expiresAtMs : null
  return !currentEnds || ends > currentEnds
}

const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Waits for the page to hold an acceptable token, and closes the window either way. Storage is only read
 * while the page is on the renewal page's own origin, never on the sign-in page it may pass through.
 * Null when there was none in time, or the person closed the window.
 */
export async function waitForToken(
  page: RenewalPage,
  request: RenewalRequest,
  timing: RenewalTiming = DEFAULT_TIMING,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> } = { now: Date.now, sleep: pause },
): Promise<string | null> {
  const started = clock.now()
  const limit = request.interactive ? timing.interactiveMs : timing.silentMs
  let shown = false
  try {
    await page.forgetSite(request.url)
    // A redirect to the sign-in page makes the first load "fail" (ERR_ABORTED): what the page then holds decides, not this.
    await page.load(request.url).catch(() => undefined)
    while (!page.closed && clock.now() - started < limit) {
      if (sameOrigin(page.currentUrl(), request.url)) {
        const token = tokenAt(await page.readStorage(request.capture.storageKey).catch(() => null), request.capture.tokenPath)
        if (token && request.accept(token)) return token
      }
      if (request.interactive && !shown && clock.now() - started >= timing.showAfterMs) {
        page.show()
        shown = true
      }
      await clock.sleep(timing.pollMs)
    }
    return null
  } finally {
    if (!page.closed) page.close()
  }
}
