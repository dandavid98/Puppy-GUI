import { accessProblem, type InstalledPack, type Pack, type PackAccess, type PackListing } from '@shared/packs'
import type { PackMarketplace } from './packMarketplace'
import type { PackStore } from './packs'
import type { PackHost } from './workspace'

/** Where a pack's servers come from: saved (switched off) on first use, so only the pack's chats get them. */
export interface PackServers {
  ensure(ids: string[]): Promise<void>
}

/** Packs as the window uses them: this Mac's, the marketplace's, and what a pack's chat needs to start. */
export class PackService implements PackHost {
  constructor(
    private readonly store: PackStore,
    private readonly market: PackMarketplace,
    private readonly servers: PackServers,
  ) {}

  list(): InstalledPack[] {
    return this.store.list()
  }

  save(pack: Pack): InstalledPack {
    return this.store.save(pack)
  }

  remove(id: string): InstalledPack[] {
    this.store.remove(id)
    return this.store.list()
  }

  /** The chat folder and servers for a new or reopened chat in the pack. Never throws for a server that cannot be added. */
  async open(id: string): Promise<{ folder: string; servers: string[] } | null> {
    const pack = this.store.get(id)
    if (!pack) return null
    await this.servers.ensure(pack.servers)
    return { folder: this.store.folder(id), servers: pack.servers }
  }

  search(query: string): Promise<PackListing[]> {
    return this.market.search(query.trim())
  }

  /** Install, or update to the marketplace's latest. Refuses to overwrite an agent that is not a pack. */
  async install(id: string): Promise<InstalledPack> {
    this.store.assertNotForeign(id)
    await this.market.install(id)
    const pack = this.store.get(id)
    if (!pack) {
      this.store.discard(id) // downloaded, but it is a plain agent: not ours to keep under this name
      throw new Error(`"${id}" is not a Puppy pack.`)
    }
    return pack
  }

  /** Share a pack (or a new version of it) with the people `access` names. A built-in one is first saved as the user's own. */
  async publish(id: string, access: PackAccess): Promise<InstalledPack> {
    const problem = accessProblem(access)
    if (problem) throw new Error(problem)
    const pack = this.store.get(id)
    if (!pack) throw new Error('That pack is no longer on this Mac.')
    this.store.save(pack) // writes the agent file the marketplace takes
    await this.market.publish(this.store.agentFile(id), access)
    return this.store.get(id) ?? pack
  }
}
