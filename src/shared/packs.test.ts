import { describe, expect, it } from 'vitest'
import { PRESENTATION_COMPACT, PRESENTATION_RULES } from './presentation'
import { AGENTS_MD_LIMIT, accessProblem, agentsMd, expandShortcut, fromAgent, MAX_INSTRUCTIONS, packProblems, slug, toAgent, toPack, type Pack } from './packs'

const pack: Pack = {
  id: 'seller-insights',
  name: 'Seller Insights',
  description: 'Seller sales, GMV and reviews.',
  instructions: 'GMV means gross merchandise value.\n\nUse <trusted> tables only --> really.',
  servers: ['wmt-seller-three-sixty-mcp'],
  starters: ['Top sellers by GMV last week'],
  shortcuts: [{ name: 'seller-snapshot', description: 'One seller at a glance', prompt: 'Snapshot of seller {input}.' }],
}

describe('slug', () => {
  it('makes an id from a name', () => {
    expect(slug('Seller Insights')).toBe('seller-insights')
    expect(slug('  2024 GMV & Reviews!! ')).toBe('gmv-reviews')
  })
})

describe('toPack', () => {
  it('tidies what it is given', () => {
    const tidied = toPack({ ...pack, name: '  Seller Insights ', servers: ['a', 'a', ' ', 7], shortcuts: [{ name: '/x-y', prompt: 'p' }, { prompt: 'no name' }] })
    expect(tidied).toMatchObject({ name: 'Seller Insights', servers: ['a'], shortcuts: [{ name: 'x-y', description: '', prompt: 'p' }] })
  })

  it('refuses what is not a usable pack', () => {
    expect(toPack(null)).toBeNull()
    expect(toPack({ ...pack, id: 'Seller Insights' })).toBeNull()
    expect(toPack({ ...pack, instructions: '' })).toBeNull()
    expect(toPack({ ...pack, instructions: 'x'.repeat(MAX_INSTRUCTIONS + 1) })).toBeNull()
  })
})

describe('packProblems', () => {
  it('names each problem, for the editor to show', () => {
    expect(packProblems(pack)).toEqual([])
    const twice = { name: 'same', description: '', prompt: 'p' }
    expect(packProblems({ ...pack, shortcuts: [twice, twice, { name: 'Bad Name', description: '', prompt: '' }] })).toEqual([
      '"/Bad Name" is not a usable shortcut name: lowercase words joined by dashes.',
      '"/Bad Name" has nothing to send.',
      'Two shortcuts have the same name.',
    ])
  })
})

describe('toAgent / fromAgent', () => {
  it('a pack survives the trip through a marketplace agent, even with "-->" in it', () => {
    const agent = toAgent(pack)
    expect(agent).toMatchObject({ name: 'seller-insights', display_name: 'Seller Insights', tags: ['puppy-pack'] })
    expect(agent.system_prompt.startsWith(pack.instructions)).toBe(true)
    expect(fromAgent(agent)).toEqual(pack)
  })

  it('an ordinary agent, or a damaged block, is not a pack', () => {
    expect(fromAgent({ name: 'scout', system_prompt: 'You analyse things.' })).toBeNull()
    expect(fromAgent({ ...toAgent(pack), system_prompt: 'x\n<!-- puppy-pack:v1 {not json} -->' })).toBeNull()
    expect(fromAgent('nope')).toBeNull()
  })

  it('reads a system prompt saved as a list of lines, as some agents are', () => {
    const agent = toAgent(pack)
    expect(fromAgent({ ...agent, system_prompt: agent.system_prompt.split('\n') })).toEqual(pack)
  })
})

describe('agentsMd and the size Code Puppy reads', () => {
  const sized = (length: number): Pack => ({ ...pack, instructions: 'x'.repeat(length) })

  it('never goes over what Code Puppy reads, whatever the pack, and keeps the pack whole', () => {
    for (const length of [0, 100, 5000, 7000, 7800, 8000, 8900, MAX_INSTRUCTIONS]) {
      const text = agentsMd(sized(length))
      expect(text.length, `${length} characters of instructions`).toBeLessThanOrEqual(AGENTS_MD_LIMIT)
      expect(text).toContain('x'.repeat(length)) // the pack's own words are never the ones that give way
    }
  })

  it('tells a pack with room the whole of it, one with a little room the short form, and one with none nothing', () => {
    expect(agentsMd(sized(1000))).toContain(PRESENTATION_RULES)
    const tight = agentsMd(sized(8000))
    expect(tight).toContain(PRESENTATION_COMPACT)
    expect(tight).not.toContain(PRESENTATION_RULES)
    expect(agentsMd(sized(MAX_INSTRUCTIONS))).not.toContain('## Showing data')
  })
})

describe('agentsMd', () => {
  it('heads the instructions with what the pack is', () => {
    expect(agentsMd(pack)).toBe(
      `# Seller Insights\n\nYou are working in the Seller Insights pack: Seller sales, GMV and reviews.\n\n${pack.instructions}\n\n${PRESENTATION_RULES}\n`,
    )
  })
})

describe('expandShortcut', () => {
  it('fills in what follows the command', () => {
    expect(expandShortcut('/seller-snapshot 12345', pack.shortcuts)).toBe('Snapshot of seller 12345.')
  })

  it('appends the input when the prompt has no place for it', () => {
    const shortcuts = [{ name: 'digest', description: '', prompt: 'Weekly review digest.' }]
    expect(expandShortcut('/digest', shortcuts)).toBe('Weekly review digest.')
    expect(expandShortcut('/digest electronics only', shortcuts)).toBe('Weekly review digest.\n\nelectronics only')
  })

  it('leaves everything else as typed', () => {
    expect(expandShortcut('/compact', pack.shortcuts)).toBe('/compact')
    expect(expandShortcut('what is /seller-snapshot?', pack.shortcuts)).toBe('what is /seller-snapshot?')
  })
})

describe('accessProblem', () => {
  it('accepts the three ways the marketplace can share, and an AD group by its name', () => {
    expect(accessProblem({ level: 'public' })).toBeNull()
    expect(accessProblem({ level: 'private' })).toBeNull()
    expect(accessProblem({ level: 'ad_group', group: ' Seller-Insights.Team_1 ' })).toBeNull()
  })

  it('says what is missing or wrong', () => {
    expect(accessProblem({ level: 'ad_group', group: '  ' })).toMatch(/AD group/)
    expect(accessProblem({ level: 'ad_group' })).toMatch(/AD group/)
    expect(accessProblem({ level: 'ad_group', group: 'a;b' })).toMatch(/letters, numbers/)
    expect(accessProblem({ level: 'ad_group', group: 'x'.repeat(200) })).toMatch(/letters, numbers/)
    expect(accessProblem({ level: 'everyone' })).toMatch(/Choose who/)
    expect(accessProblem(null)).toMatch(/Choose who/)
  })
})
