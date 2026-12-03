import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toAgent, type Pack } from '@shared/packs'
import { PackStore, packPaths, writeRules } from './packs'

const pack = (id: string, overrides: Partial<Pack> = {}): Pack => ({
  id,
  name: id.toUpperCase(),
  description: `${id} things`,
  instructions: `How ${id} works.`,
  servers: [],
  starters: [],
  shortcuts: [],
  ...overrides,
})

function setup(builtins: Pack[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-packs-'))
  const paths = { agents: join(dir, 'agents'), installs: join(dir, 'agent_hashes.json'), folders: join(dir, 'packs') }
  const writeAgent = (name: string, agent: unknown) => {
    mkdirSync(paths.agents, { recursive: true })
    writeFileSync(join(paths.agents, `${name}.json`), JSON.stringify(agent))
  }
  return { store: new PackStore(paths, builtins), paths, writeAgent }
}

describe('packPaths', () => {
  it("follows Code Puppy: its agents under XDG_DATA_HOME when set, and Puppy's own folder for chats", () => {
    expect(packPaths('/ud', { XDG_DATA_HOME: '/xdg' })).toMatchObject({ agents: '/xdg/code_puppy/agents', folders: '/ud/packs' })
  })
})

describe('PackStore', () => {
  it("lists built-in packs and the packs among Code Puppy's agents, not its other agents", () => {
    const { store, writeAgent, paths } = setup([pack('builtin-one')])
    writeAgent('mine', toAgent(pack('mine')))
    writeAgent('shared', toAgent(pack('shared')))
    writeAgent('scout', { name: 'scout', system_prompt: 'not a pack' })
    writeFileSync(join(paths.agents, 'broken.json'), '{nope')
    writeFileSync(paths.installs, JSON.stringify({ shared: { version: 3 } }))
    expect(store.list().map(({ id, source }) => [id, source])).toEqual([
      ['builtin-one', 'builtin'],
      ['mine', 'local'],
      ['shared', 'marketplace'],
    ])
  })

  it('saving a built-in pack makes it the user\'s own; removing that brings the built-in back', () => {
    const { store } = setup([pack('sellers')])
    store.save(pack('sellers', { name: 'My Sellers' }))
    expect(store.get('sellers')).toMatchObject({ name: 'My Sellers', source: 'local' })
    store.remove('sellers')
    expect(store.get('sellers')).toMatchObject({ name: 'SELLERS', source: 'builtin' })
    expect(() => store.remove('sellers')).toThrow(/come with Puppy/)
    expect(() => store.remove('nothing')).toThrow(/no longer/)
  })

  it('never saves over an agent that is not a pack, nor a broken pack; a marketplace pack may be edited', () => {
    const { store, writeAgent, paths } = setup()
    writeAgent('scout', { name: 'scout', system_prompt: 'not a pack' })
    expect(() => store.save(pack('scout'))).toThrow(/already has an agent/)
    writeAgent('shared', toAgent(pack('shared')))
    writeFileSync(paths.installs, JSON.stringify({ shared: {} }))
    expect(store.save(pack('shared', { name: 'Mine now' }))).toMatchObject({ name: 'Mine now', source: 'marketplace' })
    expect(() => store.save(pack('Bad Id'))).toThrow(/lowercase words/)
  })

  it("saves packs as Code Puppy agents, so they work in the terminal and can be published as they are", () => {
    const { store, paths } = setup()
    store.save(pack('mine'))
    expect(JSON.parse(readFileSync(join(paths.agents, 'mine.json'), 'utf8'))).toEqual(toAgent(pack('mine')))
  })

  it('puts rules where Code Puppy reads them, and brings an old file up to date', () => {
    const folder = mkdtempSync(join(tmpdir(), 'puppy-rules-'))
    const read = () => readFileSync(join(folder, '.code_puppy', 'AGENTS.md'), 'utf8')
    writeRules(folder, 'First.')
    expect(read()).toBe('First.')
    writeRules(folder, 'Second.')
    expect(read()).toBe('Second.')
  })

  it("keeps each pack's chat folder with its AGENTS.md up to date", () => {
    const { store, paths } = setup([pack('sellers')])
    const folder = store.folder('sellers')
    expect(folder).toBe(join(paths.folders, 'sellers'))
    const rules = () => readFileSync(join(folder, '.code_puppy', 'AGENTS.md'), 'utf8')
    expect(rules()).toContain('How sellers works.')
    expect(rules()).toContain('```chart') // and how to show data: every pack's chats are told, whoever wrote the pack
    store.save(pack('sellers', { instructions: 'New rules.' }))
    store.folder('sellers')
    expect(rules()).toContain('New rules.')
    expect(() => store.folder('gone')).toThrow(/no longer/)
  })
})
