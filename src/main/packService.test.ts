import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toAgent, type Pack } from '@shared/packs'
import type { PackMarketplace } from './packMarketplace'
import { PackService } from './packService'
import { PackStore } from './packs'

const pack = (id: string, servers: string[] = []): Pack => ({ id, name: id, description: 'd', instructions: 'rules', servers, starters: [], shortcuts: [] })

function setup(market: Partial<PackMarketplace> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'puppy-packsvc-'))
  const paths = { agents: join(dir, 'agents'), installs: join(dir, 'hashes.json'), folders: join(dir, 'packs') }
  const store = new PackStore(paths, [pack('sellers', ['s1', 's2'])])
  const ensured: string[][] = []
  const published: string[] = []
  const service = new PackService(
    store,
    { search: async () => [], install: async () => undefined, publish: async (file) => (published.push(file), 2), ...market },
    { ensure: async (ids) => void ensured.push(ids) },
  )
  const writeAgent = (name: string, agent: unknown) => {
    mkdirSync(paths.agents, { recursive: true })
    writeFileSync(join(paths.agents, `${name}.json`), JSON.stringify(agent))
  }
  return { service, store, paths, ensured, published, writeAgent }
}

describe('PackService', () => {
  it("opens a pack's chat: its servers are saved first, and the folder holds its rules", async () => {
    const { service, ensured } = setup()
    const opened = await service.open('sellers')
    expect(ensured).toEqual([['s1', 's2']])
    expect(opened).toMatchObject({ servers: ['s1', 's2'] })
    expect(opened?.folder).toMatch(/sellers$/)
    expect(await service.open('gone')).toBeNull()
  })

  it('installs a pack, and refuses (and cleans up) when the download is a plain agent', async () => {
    const a = setup()
    a.writeAgent('other', toAgent(pack('other')))
    const fresh = setup({ install: async () => a.writeAgent('x', { name: 'x', system_prompt: 'plain' }) })
    await expect(fresh.service.install('x')).rejects.toThrow(/not a Puppy pack/)
    expect(fresh.store.list().map((p) => p.id)).toEqual(['sellers'])
  })

  it("will not install over someone's own agent", async () => {
    const { service, writeAgent } = setup()
    writeAgent('scout', { name: 'scout', system_prompt: 'plain' })
    await expect(service.install('scout')).rejects.toThrow(/already has an agent/)
  })

  it('publishes the saved agent file, saving a built-in pack as the user\'s own first', async () => {
    const { service, published, paths } = setup()
    await service.publish('sellers', { level: 'public' })
    expect(published).toEqual([join(paths.agents, 'sellers.json')])
    await expect(service.publish('gone', { level: 'public' })).rejects.toThrow(/no longer/)
    await expect(service.publish('sellers', { level: 'ad_group', group: '' })).rejects.toThrow(/AD group/)
    expect(published).toHaveLength(1) // the refused one was never sent
  })
})
