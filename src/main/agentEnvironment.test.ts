import { describe, expect, it } from 'vitest'
import { AgentEnvironment } from './agentEnvironment'

const PROXIED = { HTTPS_PROXY: 'http://proxy.example.com:8080', NO_PROXY: 'localhost' }

/** An environment that needs whatever `needs.now` is, and counts how often Code Puppy was started again. */
function setup(first: Record<string, string> = {}) {
  const needs = { now: first }
  const restarts = { count: 0, fail: false }
  const environment = new AgentEnvironment(
    async () => needs.now,
    async () => {
      restarts.count++
      if (restarts.fail) throw new Error('Code Puppy would not start')
    },
  )
  return { environment, needs, restarts }
}

describe('AgentEnvironment', () => {
  it('is nothing until Code Puppy starts, and then what was needed as it started', async () => {
    const { environment } = setup(PROXIED)
    expect(environment.get()).toEqual({})
    await environment.refresh()
    expect(environment.get()).toEqual(PROXIED)
  })

  it('starts Code Puppy again when what it needs has changed, and from then on gives the new environment', async () => {
    const { environment, needs, restarts } = setup()
    await environment.refresh() // started with nothing
    needs.now = PROXIED // a server that needs a proxy is added
    await environment.follow()
    expect(restarts.count).toBe(1)
    expect(environment.get()).toEqual(PROXIED)
  })

  it('starts it again when what it needs has gone, so it is not left on a proxy nothing needs', async () => {
    const { environment, needs, restarts } = setup(PROXIED)
    await environment.refresh()
    needs.now = {} // the last such server is removed
    await environment.follow()
    expect(restarts.count).toBe(1)
    expect(environment.get()).toEqual({})
  })

  it('leaves Code Puppy alone when nothing it needs has changed: a restart interrupts a chat in progress', async () => {
    const { environment, needs, restarts } = setup(PROXIED)
    await environment.refresh()
    await environment.follow()
    needs.now = { ...PROXIED } // the same, as a different object
    await environment.follow()
    expect(restarts.count).toBe(0)
    const none = setup()
    await none.environment.refresh()
    await none.environment.follow() // no proxy before, none now: the usual case, and it must cost nothing
    expect(none.restarts.count).toBe(0)
  })

  it('tells of a restart that failed, but keeps the new environment: the next start is the one that matters', async () => {
    const { environment, needs, restarts } = setup()
    await environment.refresh()
    needs.now = PROXIED
    restarts.fail = true
    await expect(environment.follow()).rejects.toThrow('would not start')
    expect(environment.get()).toEqual(PROXIED)
  })
})
