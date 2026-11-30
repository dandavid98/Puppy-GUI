import { describe, expect, it } from 'vitest'
import { isUsable, packSources, packSourcesProblem, packsUsing, type McpServerCheck } from './mcpStatus'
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
  })

  it('mentions the VPN only when nothing at all answers', () => {
    const problem = packSourcesProblem('P', packSources(pack('P', ['a', 'b']), [check('a', 'offline'), check('b', 'offline')]))
    expect(problem?.text).toContain('Walmart VPN')
    expect(packSourcesProblem('P', packSources(pack('P', ['a']), [check('a', 'wrong-address')]))?.text).not.toContain('VPN')
  })
})
