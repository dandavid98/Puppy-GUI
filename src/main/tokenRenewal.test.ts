import { describe, expect, it } from 'vitest'
import { isNewerToken, toCapture, tokenAt, waitForToken, type RenewalPage, type RenewalRequest } from './tokenRenewal'

const NOW = Date.UTC(2026, 11, 4, 15, 0)
const HOUR = 3_600_000
const jwt = (claims: object) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`
const endsIn = (ms: number) => jwt({ exp: (NOW + ms) / 1000, email: 'me@walmart.com' })
const stored = (token: string) => JSON.stringify({ state: { token, user: 'me' }, version: 0 })

const URL_ = 'https://pw.example.com/scans'
const TIMING = { pollMs: 1_000, showAfterMs: 3_000, silentMs: 10_000, interactiveMs: 60_000 }

/** A page that shows `afterPolls` empty reads before holding `value`, and records what was done to it. */
function fakePage({ value = null as string | null, afterPolls = 0, url = URL_, closeAfterPolls = Infinity } = {}) {
  let polls = 0
  const log: string[] = []
  const page: Omit<RenewalPage, 'closed'> & { closed: boolean; log: string[]; isShown: boolean } = {
    log,
    isShown: false,
    closed: false,
    forgetSite: async (site) => void log.push(`forget ${site}`),
    load: async (site) => void log.push(`load ${site}`),
    currentUrl: () => url,
    readStorage: async (key) => {
      polls++
      log.push(`read ${key}`)
      if (polls > closeAfterPolls) page.closed = true
      return polls > afterPolls ? value : null
    },
    show: () => void (page.isShown = true),
    close: () => {
      log.push('close')
      page.closed = true
    },
  }
  return page
}

function fakeClock() {
  let now = NOW
  return { now: () => now, sleep: async (ms: number) => void (now += ms) }
}

const request = (overrides: Partial<RenewalRequest> = {}): RenewalRequest => ({
  url: URL_,
  capture: { storageKey: 'auth-storage', tokenPath: 'state.token' },
  accept: (token) => isNewerToken(token, endsIn(HOUR), NOW),
  interactive: false,
  ...overrides,
})

describe('tokenAt', () => {
  it('follows a dotted path into the JSON, or takes the bare value without one', () => {
    expect(tokenAt(stored('abc'), 'state.token')).toBe('abc')
    expect(tokenAt('  bare.jwt.here  ', '')).toBe('bare.jwt.here')
  })

  it('is null for a missing key, bad JSON, a missing path or a value that is not text', () => {
    for (const [raw, path] of [[null, 'state.token'], ['not json', 'state.token'], [stored('abc'), 'state.nope'], [JSON.stringify({ state: { token: 7 } }), 'state.token'], ['', '']] as const) {
      expect(tokenAt(raw, path)).toBeNull()
    }
  })
})

describe('isNewerToken', () => {
  it('takes a token that has not ended and ends after the current one, or any live one when there is none', () => {
    expect(isNewerToken(endsIn(7 * 24 * HOUR), endsIn(HOUR), NOW)).toBe(true)
    expect(isNewerToken(endsIn(HOUR), undefined, NOW)).toBe(true)
    expect(isNewerToken(endsIn(HOUR), 'not-a-jwt', NOW)).toBe(true)
  })

  it('refuses the same token, an older one, an ended one and anything that is not a JWT with an expiry', () => {
    const current = endsIn(HOUR)
    expect(isNewerToken(current, current, NOW)).toBe(false)
    expect(isNewerToken(endsIn(HOUR / 2), current, NOW)).toBe(false)
    expect(isNewerToken(endsIn(-HOUR), undefined, NOW)).toBe(false)
    expect(isNewerToken('ghp_notajwt', undefined, NOW)).toBe(false)
    expect(isNewerToken(jwt({ email: 'me@walmart.com' }), undefined, NOW)).toBe(false)
  })
})

describe('toCapture', () => {
  it('trims and keeps a good setting', () => {
    expect(toCapture({ storageKey: ' auth-storage ', tokenPath: ' state.token ' })).toEqual({ storageKey: 'auth-storage', tokenPath: 'state.token' })
    expect(toCapture({ storageKey: 'token' })).toEqual({ storageKey: 'token', tokenPath: '' })
  })

  it('refuses a missing or odd key and a path that is not names joined by dots', () => {
    for (const bad of [{}, { storageKey: '' }, { storageKey: 'a\nb' }, { storageKey: 'x'.repeat(201) }]) expect(() => toCapture(bad)).toThrow(/local storage key/)
    for (const tokenPath of ['state..token', 'state[0]', 'a.b()', '.token']) expect(() => toCapture({ storageKey: 'k', tokenPath })).toThrow(/names joined by dots/)
  })
})

describe('waitForToken', () => {
  it('forgets the site first, so it must issue a fresh token, then returns it and closes the window', async () => {
    const fresh = endsIn(7 * 24 * HOUR)
    const page = fakePage({ value: stored(fresh), afterPolls: 2 })
    expect(await waitForToken(page, request(), TIMING, fakeClock())).toBe(fresh)
    expect(page.log[0]).toBe(`forget ${URL_}`)
    expect(page.log[1]).toBe(`load ${URL_}`)
    expect(page.log.at(-1)).toBe('close')
    expect(page.isShown).toBe(false)
  })

  it('never reads storage while the page is away on another site, such as the sign-in page', async () => {
    const page = fakePage({ value: stored(endsIn(7 * 24 * HOUR)), url: 'https://login.example.com/authorize' })
    expect(await waitForToken(page, request(), TIMING, fakeClock())).toBeNull()
    expect(page.log.some((line) => line.startsWith('read'))).toBe(false)
  })

  it('ignores a token it should not take (the one already in the file) and gives up quietly in time', async () => {
    const page = fakePage({ value: stored(endsIn(HOUR)) })
    const clock = fakeClock()
    expect(await waitForToken(page, request(), TIMING, clock)).toBeNull()
    expect(clock.now() - NOW).toBe(TIMING.silentMs)
    expect(page.isShown).toBe(false) // nobody asked: no window
    expect(page.closed).toBe(true)
  })

  it('when asked by a person, shows the window if signing in takes a while, and waits for them', async () => {
    const fresh = endsIn(7 * 24 * HOUR)
    const page = fakePage({ value: stored(fresh), afterPolls: 20 })
    expect(await waitForToken(page, request({ interactive: true }), TIMING, fakeClock())).toBe(fresh)
    expect(page.isShown).toBe(true)
  })

  it('stops as soon as the person closes the window, and survives a load that fails on a redirect', async () => {
    const page = fakePage({ closeAfterPolls: 4 })
    page.load = async () => Promise.reject(new Error('ERR_ABORTED'))
    const clock = fakeClock()
    expect(await waitForToken(page, request({ interactive: true }), TIMING, clock)).toBeNull()
    expect(clock.now() - NOW).toBeLessThan(TIMING.interactiveMs)
  })
})
