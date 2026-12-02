import { describe, expect, it } from 'vitest'
import { hasNewServers, isUsable, packSources, packSourcesProblem, packsUsing, STATUS_DETAIL, STATUS_LABEL, type McpServerCheck, type PackSourceStatus } from './mcpStatus'
import type { InstalledPack } from './packs'

const pack = (name: string, servers: string[]) => ({ name, servers }) as InstalledPack
const check = (id: string, status: McpServerCheck['status']): McpServerCheck => ({ id, displayName: id.toUpperCase(), status })

describe('packsUsing', () => {
  it('names the packs that list a server, and none for a server of the user\'s own', () => {
    const packs = [pack('Seller Insights', ['a', 'b']), pack('Other', ['b'])]
    expect(packsUsing(packs, 'a')).toEqual(['Seller Insights'])
    expect(packsUsing(packs, 'b')).toEqual(['Seller Insights', 'Other'])
    expect(packsUsing(packs, 'mine')).toEqual([])
  })
})

describe('packSources', () => {
  it('lists what the pack lists, in its order, and calls a server that was never saved not-added', () => {
    const sources = packSources(pack('P', ['a', 'b', 'c']), [check('c', 'reachable'), check('a', 'wrong-address')])
    expect(sources.map(({ id, status }) => [id, status])).toEqual([['a', 'wrong-address'], ['b', 'not-added'], ['c', 'reachable']])
  })
})

describe('hasNewServers: whether a closed warning has something new to say', () => {
  it('is false when the same servers are out', () => expect(hasNewServers(['a', 'b'], ['a', 'b'])).toBe(false))
  it('is false when some have come back: that is progress, not trouble', () => expect(hasNewServers(['a'], ['a', 'b'])).toBe(false))
  it('is true when one is out that was not out when it was closed', () => expect(hasNewServers(['a', 'c'], ['a', 'b'])).toBe(true))
  it('is true when nothing was out before', () => expect(hasNewServers(['a'], [])).toBe(true))
})

describe('packSourcesProblem', () => {
  it('says nothing while everything can be used (a server on this Mac counts)', () => {
    expect(isUsable('local')).toBe(true)
    expect(packSourcesProblem('P', packSources(pack('P', ['a', 'b']), [check('a', 'reachable'), check('b', 'local')]))).toBeNull()
  })

  it('counts and names what is out, and says whether signing in would help', () => {
    const sources = packSources(pack('Seller Insights', ['a', 'b', 'c']), [check('a', 'reachable'), check('b', 'needs-sign-in'), check('c', 'wrong-address')])
    const problem = packSourcesProblem('Seller Insights', sources)
    expect(problem?.text).toBe("Seller Insights can't use 2 of its 3 data sources right now, so it answers without them: B (sign-in needed), C (its address does not exist).")
    expect(problem?.signIn).toBe(true)
    expect(problem?.ids).toEqual(['b', 'c']) // which, in the pack's order
  })

  it('names the same servers however each one stands, so a change of wording is not a new problem', () => {
    const ids = (status: McpServerCheck['status']) => packSourcesProblem('P', packSources(pack('P', ['a', 'b']), [check('a', 'reachable'), check('b', status)]))?.ids
    expect(ids('unreachable')).toEqual(['b'])
    expect(ids('offline')).toEqual(['b'])
    expect(ids('needs-sign-in')).toEqual(['b'])
  })

  it('says none when all of them are out, and does not offer a sign-in that cannot help', () => {
    const problem = packSourcesProblem('P', packSources(pack('P', ['a', 'b']), [check('a', 'unreachable'), check('b', 'needs-setup')]))
    expect(problem?.text).toContain("can't use any of its 2 data sources")
    expect(problem?.text).toContain("A (doesn't answer), B (needs setup)")
    expect(problem?.text).not.toContain('VPN') // nothing says the VPN is the cause
    expect(problem?.signIn).toBe(false)
  })

  it('offers a sign-in for a server that could not even be added', () => {
    expect(packSourcesProblem('P', packSources(pack('P', ['a']), []))?.signIn).toBe(true)
    expect(packSourcesProblem('P', packSources(pack('P', ['a']), []))?.ids).toEqual(['a'])
  })

  it("never names the VPN, whatever is wrong: the app has its own VPN check, and a status only says what it saw", () => {
    const statuses = Object.keys(STATUS_LABEL) as PackSourceStatus[]
    const words = [...Object.values(STATUS_LABEL), ...Object.values(STATUS_DETAIL)]
    for (const word of words) expect(word).not.toMatch(/vpn|eagle/i)
    const everything = statuses.map((status) => ({ id: status, displayName: status, status }))
    expect(packSourcesProblem('P', everything)?.text).not.toMatch(/vpn|eagle/i)
  })
})
