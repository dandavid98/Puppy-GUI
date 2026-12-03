import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentsMd, fromAgent, packProblems, toAgent, type InstalledPack, type Pack } from '@shared/packs'
import { readJson, writeJsonAtomic } from './jsonFile'

/** Code Puppy's own folder (~/.code_puppy, or under XDG_DATA_HOME when that is set, as Code Puppy does). */
function codePuppyData(env: NodeJS.ProcessEnv): string {
  return env.XDG_DATA_HOME ? join(env.XDG_DATA_HOME, 'code_puppy') : join(homedir(), '.code_puppy')
}

export interface PackPaths {
  /** Code Puppy's JSON agents: packs are saved there, so they work in the terminal too and marketplace installs land there. */
  agents: string
  /** Code Puppy's record of marketplace installs (and so of what updates from the marketplace). */
  installs: string
  /** Puppy's folder per pack, each with the AGENTS.md its chats run under. */
  folders: string
}

/** Where Code Puppy keeps agents: its marketplace plugin always uses ~/.code_puppy, and so does its loader unless XDG_DATA_HOME is set. */
export function packPaths(userData: string, env: NodeJS.ProcessEnv = process.env): PackPaths {
  const data = codePuppyData(env)
  return { agents: join(data, 'agents'), installs: join(homedir(), '.code_puppy', 'agent_hashes.json'), folders: join(userData, 'packs') }
}

/**
 * The packs on this Mac: Puppy's built-in ones, and every pack among Code Puppy's agents (made here, or
 * installed from the marketplace), which take the place of a built-in pack with the same id. That is how a
 * built-in pack is changed: saving it makes it the user's own.
 */
export class PackStore {
  constructor(
    private readonly paths: PackPaths,
    private readonly builtins: readonly Pack[] = [],
  ) {}

  list(): InstalledPack[] {
    const installed = readJson<Record<string, unknown>>(this.paths.installs, {})
    const packs = new Map<string, InstalledPack>(this.builtins.map((pack) => [pack.id, { ...pack, source: 'builtin' }]))
    for (const file of this.agentFiles()) {
      const pack = fromAgent(readJson<unknown>(join(this.paths.agents, file), null))
      if (pack) packs.set(pack.id, { ...pack, source: Object.hasOwn(installed, pack.id) ? 'marketplace' : 'local' })
    }
    return [...packs.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  get(id: string): InstalledPack | undefined {
    return this.list().find((pack) => pack.id === id)
  }

  /**
   * Save a pack. Never over an agent that is not a pack. A pack from the marketplace may be edited (its author
   * does, to publish a new version), but the marketplace's next update replaces an edit that was not published.
   */
  save(pack: Pack): InstalledPack {
    const problems = packProblems(pack)
    if (problems.length) throw new Error(problems.join(' '))
    this.assertNotForeign(pack.id)
    writeJsonAtomic(this.agentPath(pack.id), toAgent(pack))
    return this.get(pack.id) ?? { ...pack, source: 'local' }
  }

  /** Throws when `id` is taken by an agent that is not a pack: installing or saving would overwrite someone's agent. */
  assertNotForeign(id: string): void {
    const path = this.agentPath(id)
    if (existsSync(path) && !fromAgent(readJson<unknown>(path, null))) throw new Error(`Code Puppy already has an agent called "${id}". Give the pack another id.`)
  }

  /** The agent file of a pack saved on this Mac (what is published). */
  agentFile(id: string): string {
    return this.agentPath(id)
  }

  /** Take a pack off this Mac (a built-in one cannot be: removing the user's version brings it back). Its chats keep their folder. */
  remove(id: string): void {
    const pack = this.get(id)
    if (!pack) throw new Error('That pack is no longer on this Mac.')
    if (pack.source === 'builtin') throw new Error('Packs that come with Puppy cannot be removed.')
    this.discard(id)
  }

  /** Delete the agent file, whatever it holds. */
  discard(id: string): void {
    rmSync(this.agentPath(id), { force: true })
  }

  /** The folder a pack's chats run in, with its AGENTS.md brought up to date: Code Puppy reads it when each chat starts. */
  folder(id: string): string {
    const pack = this.get(id)
    if (!pack) throw new Error('That pack is no longer on this Mac.')
    const folder = join(this.paths.folders, id)
    writeRules(folder, agentsMd(pack))
    return folder
  }

  private agentPath(id: string): string {
    return join(this.paths.agents, `${id}.json`) // ids are dash-separated lowercase words: already the name Code Puppy files them under
  }

  private agentFiles(): string[] {
    try {
      return readdirSync(this.paths.agents).filter((file) => file.endsWith('.json'))
    } catch {
      return [] // no agents folder yet
    }
  }
}

/** Put `text` where Code Puppy reads the rules of a chat run in `folder` (when each chat starts), writing only when it has changed. */
export function writeRules(folder: string, text: string): void {
  const rules = join(folder, '.code_puppy', 'AGENTS.md')
  if (readText(rules) === text) return
  mkdirSync(join(folder, '.code_puppy'), { recursive: true })
  writeFileSync(rules, text)
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}
