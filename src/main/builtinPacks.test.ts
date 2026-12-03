import { describe, expect, it } from 'vitest'
import { AGENTS_MD_LIMIT, agentsMd, fromAgent, MAX_INSTRUCTIONS, packProblems, toAgent } from '@shared/packs'
import { BUILTIN_PACKS } from './builtinPacks'

describe('built-in packs', () => {
  it.each(BUILTIN_PACKS.map((pack) => [pack.id, pack] as const))('%s is a valid pack that survives being published', (_id, pack) => {
    expect(packProblems(pack)).toEqual([])
    expect(fromAgent(toAgent(pack))).toEqual(pack)
  })

  it.each(BUILTIN_PACKS.map((pack) => [pack.id, pack] as const))('%s: its chats are told how to show data, and all of it fits in what Code Puppy reads', (_id, pack) => {
    const rules = agentsMd(pack)
    expect(rules.length).toBeLessThanOrEqual(AGENTS_MD_LIMIT)
    expect(rules).toContain('## Showing data')
    expect(rules).toContain(pack.instructions)
  })

  it('have distinct ids', () => {
    expect(new Set(BUILTIN_PACKS.map((pack) => pack.id)).size).toBe(BUILTIN_PACKS.length)
  })
})

describe('Office Pro', () => {
  const office = BUILTIN_PACKS.find((pack) => pack.id === 'office-pro')

  it('is there, with the four marketplace servers it was built around', () => {
    expect(office?.servers).toEqual(['wmt-excel-parser-app', 'wmt-powerbi-mcp-server', 'wmt-fintech-pbi-mcp', 'wmt-apm0021914-mcp-general-visual'])
  })

  it('has room left in the instructions Code Puppy reads', () => {
    expect(office!.instructions.length).toBeLessThan(MAX_INSTRUCTIONS - 300)
  })

  it('takes what was typed after each shortcut only where one is meant to', () => {
    const takesInput = office!.shortcuts.filter((shortcut) => shortcut.prompt.includes('{input}')).map((shortcut) => shortcut.name)
    expect(takesInput).toEqual(['deck', 'workbook', 'doc', 'formula', 'explain-file', 'clean-data', 'dax', 'email'])
  })

  it('does not let headlines claim timing or causes it was not given', () => {
    expect(office!.instructions).toMatch(/add no timing .*cause .*or trend you were not given.*tenseless noun phrase/)
  })

  it('puts the template logo on every slide but the cover, and leaves the cover emblem alone', () => {
    expect(office!.instructions).toMatch(/Put the Walmart logo on every slide except the cover/)
    expect(office!.instructions).toContain('add_picture(io.BytesIO(logo.image.blob), logo.left, logo.top, logo.width, logo.height)')
    expect(office!.instructions).toContain("Leave the cover's emblem exactly as the template has it")
    expect(office!.instructions).not.toMatch(/stray|magenta/i) // it is the Walmart spark, not a flaw
  })

  it('keeps scripts out of the places people look', () => {
    expect(office!.instructions).toMatch(/scripts and previews in \/tmp\/office-pro\/ \(mkdir -p it\), never in the user's home folder/)
  })

  it('never lets Puppy send, post or delete without being told', () => {
    expect(office!.instructions).toMatch(/Never send an email, post to Teams/)
    expect(office!.shortcuts.find((shortcut) => shortcut.name === 'email')?.prompt).toContain('Do not send anything')
  })
})
