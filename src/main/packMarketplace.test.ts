import { describe, expect, it } from 'vitest'
import { PACK_TAG, SIGN_IN_NEEDED } from '@shared/packs'
import { CodePuppyPackMarketplace, explain, toPackListings } from './packMarketplace'

describe('explain', () => {
  it('turns "sign in first" in any wording into one sentence, and pulls details out of JSON', () => {
    expect(explain('{"detail":"Authentication required. Log in via the browser"}')).toBe(SIGN_IN_NEEDED)
    expect(explain('{"error":"Name already taken by another author"}')).toBe('Name already taken by another author')
    expect(explain('')).toBe('The marketplace did not answer.')
  })
})

describe('toPackListings', () => {
  it('keeps well-formed agents and tolerates missing fields', () => {
    expect(toPackListings({ agents: [{ name: 'seller-insights', display_name: 'Seller Insights', description: 'd', author: 'Ann', version: 3, downloads: 12 }, { name: 'bare' }, { nope: 1 }, null], error: null })).toEqual([
      { id: 'seller-insights', name: 'Seller Insights', description: 'd', author: 'Ann', version: 3, downloads: 12 },
      { id: 'bare', name: 'bare', description: '', author: '', version: null, downloads: null },
    ])
  })

  it('says why it could not read the marketplace', () => {
    expect(() => toPackListings(null)).toThrow(/Could not read/)
    expect(() => toPackListings({ agents: [], error: 'Authentication required' })).toThrow(/Sign in/)
  })
})

describe('CodePuppyPackMarketplace', () => {
  const make = (emitted: unknown) => {
    const calls: string[][] = []
    const run = async (_python: string, args: string[]) => {
      calls.push(args.slice(3))
      return `noise\nPUPPY_JSON ${JSON.stringify(emitted)}\n`
    }
    return { calls, market: new CodePuppyPackMarketplace(() => '/py', run) }
  }

  it('searches only for packs', async () => {
    const { market, calls } = make({ agents: [{ name: 'a' }], error: null })
    expect(await market.search('seller')).toHaveLength(1)
    expect(calls).toEqual([['seller', PACK_TAG]])
  })

  it('installs, publishes and reports a refusal in words', async () => {
    expect(await make({ success: true, version: 4 }).market.publish('/f.json', { level: 'public' })).toBe(4)
    await expect(make({ success: true }).market.install('a')).resolves.toBeUndefined()
    await expect(make({ success: false, error: 'Authentication required' }).market.install('a')).rejects.toThrow(/Sign in/)
    await expect(make(null).market.publish('/f.json', { level: 'private' })).rejects.toThrow(/did not answer/)
  })

  it('publishes for the people asked for: everyone, only me, or one AD group', async () => {
    const { market, calls } = make({ success: true, version: 1 })
    await market.publish('/f.json', { level: 'public' })
    await market.publish('/f.json', { level: 'private' })
    await market.publish('/f.json', { level: 'ad_group', group: ' Seller-Insights-Team ' })
    expect(calls).toEqual([
      ['/f.json', PACK_TAG, 'public', ''],
      ['/f.json', PACK_TAG, 'private', ''],
      ['/f.json', PACK_TAG, 'ad_group', 'Seller-Insights-Team'],
    ])
  })

  it('sends nothing to Code Puppy for an access it could not have checked', async () => {
    const { market, calls } = make({ success: true })
    await expect(market.publish('/f.json', { level: 'ad_group', group: '' })).rejects.toThrow(/AD group/)
    await expect(market.publish('/f.json', { level: 'ad_group', group: 'x"; import os' })).rejects.toThrow(/letters, numbers/)
    await expect(market.publish('/f.json', { level: 'everyone' } as never)).rejects.toThrow(/Choose who/)
    expect(calls).toEqual([])
  })

  it('needs Code Puppy', async () => {
    await expect(new CodePuppyPackMarketplace(() => null).search('')).rejects.toThrow(/not installed/)
  })
})
