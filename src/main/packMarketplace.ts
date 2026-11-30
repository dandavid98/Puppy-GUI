import { accessProblem, PACK_TAG, SIGN_IN_NEEDED, type PackAccess, type PackListing } from '@shared/packs'
import { runPython, runScript, type Runner } from './codePuppyPython'

/**
 * The Puppy Agent Marketplace, through code-puppy's own plugin: it knows the backend, the user's sign-in
 * and the certificates, and keeps installed agents up to date by itself (at every Code Puppy start).
 * A pack is an ordinary marketplace agent carrying the "puppy-pack" tag (see @shared/packs).
 */
export interface PackMarketplace {
  search(query: string): Promise<PackListing[]>
  /** Saves the agent to Code Puppy's agents folder and records it for updates. Overwrites an earlier copy. */
  install(id: string): Promise<void>
  /** Publishes the agent saved at `file`, for the people `access` names. Resolves to its version. */
  publish(file: string, access: PackAccess): Promise<number | null>
}

const IMPORT = 'from code_puppy.plugins.agent_marketplace import tools\n'

const SEARCH_SCRIPT = `${IMPORT}
found = tools.marketplace_search_agents(query=sys.argv[1], tags=[sys.argv[2]], sort="downloads", limit=50).model_dump()
emit({"agents": found.get("agents") or [], "error": found.get("error")})
`

const INSTALL_SCRIPT = `${IMPORT}
done = tools.marketplace_download_agent(sys.argv[1], force=True).model_dump()
emit({"success": done.get("success"), "error": done.get("error")})
`

const PUBLISH_SCRIPT = `${IMPORT}
done = tools.marketplace_upload_agent(sys.argv[1], tags=[sys.argv[2]], access_level=sys.argv[3], ad_group=sys.argv[4] or None).model_dump()
emit({"success": done.get("success"), "version": done.get("version"), "error": done.get("error")})
`

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** Turn the marketplace's error (often JSON, often "sign in first") into a sentence for the user. */
export function explain(error: unknown): string {
  const raw = text(error)
  if (/authentication required|not authenticated|log in|sign in|expired|\b401\b/i.test(raw)) return SIGN_IN_NEEDED
  const detail = /"(?:detail|error)"\s*:\s*"([^"]+)"/.exec(raw)?.[1]
  return detail ?? (raw.trim() || 'The marketplace did not answer.')
}

/** The marketplace's list of packs, tidied. Throws a readable error when it could not be read. */
export function toPackListings(emitted: unknown): PackListing[] {
  const raw = emitted as { agents?: unknown; error?: unknown } | null
  if (!raw) throw new Error('Could not read the marketplace.')
  if (raw.error) throw new Error(explain(raw.error))
  if (!Array.isArray(raw.agents)) throw new Error('Could not read the marketplace.')
  return raw.agents
    .filter((agent): agent is Record<string, unknown> => !!agent && typeof agent === 'object' && typeof agent.name === 'string')
    .map((agent) => ({
      id: text(agent.name),
      name: text(agent.display_name) || text(agent.name),
      description: text(agent.description),
      author: text(agent.author) || text(agent.author_name) || text(agent.owner) || text(agent.created_by),
      version: count(agent.version),
      downloads: count(agent.downloads) ?? count(agent.download_count),
    }))
}

function checked(emitted: unknown): { version?: unknown } {
  const raw = emitted as { success?: unknown; error?: unknown; version?: unknown } | null
  if (!raw) throw new Error('The marketplace did not answer.')
  if (raw.success !== true) throw new Error(explain(raw.error))
  return raw
}

export class CodePuppyPackMarketplace implements PackMarketplace {
  constructor(
    private readonly python: () => string | null,
    private readonly run: Runner = runPython,
  ) {}

  private interpreter(): string {
    const python = this.python()
    if (!python) throw new Error('Code Puppy is not installed where Puppy can find it.')
    return python
  }

  async search(query: string): Promise<PackListing[]> {
    return toPackListings(await runScript(this.interpreter(), SEARCH_SCRIPT, { args: [query, PACK_TAG] }, this.run))
  }

  async install(id: string): Promise<void> {
    checked(await runScript(this.interpreter(), INSTALL_SCRIPT, { args: [id] }, this.run))
  }

  async publish(file: string, access: PackAccess): Promise<number | null> {
    const problem = accessProblem(access) // these go straight to Code Puppy: never send what was not checked
    if (problem) throw new Error(problem)
    const group = access.level === 'ad_group' ? access.group.trim() : ''
    return count(checked(await runScript(this.interpreter(), PUBLISH_SCRIPT, { args: [file, PACK_TAG, access.level, group] }, this.run)).version)
  }
}
