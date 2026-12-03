import { fitRules } from './presentation'

/**
 * Packs: a team's setup in one piece. The MCP servers its chats get, what its data means and how to work
 * with it (Code Puppy reads that as the chats' rules), questions to start from, and shortcuts like
 * "/seller-snapshot 12345".
 *
 * A pack is shared as a Puppy Agent Marketplace agent, so anyone can publish one and teammates get its
 * updates the way they get any marketplace agent's. The agent's system prompt is the pack's instructions,
 * so it also works as a plain agent in the terminal; what only Puppy uses (servers, starters, shortcuts)
 * rides in a marked block at the end of it, the one field the marketplace is sure to keep as written.
 */

export interface PackShortcut {
  /** Typed after a slash: lowercase words with dashes. */
  name: string
  description: string
  /** What is sent. `{input}` becomes whatever was typed after the command. */
  prompt: string
}

export interface Pack {
  /** Its agent's name, in Code Puppy and the marketplace: lowercase words with dashes. */
  id: string
  name: string
  description: string
  /** Who it is for, what the data means, how to work: the rules of every chat in the pack. */
  instructions: string
  /** Walmart MCP marketplace server ids. Its chats get these, and other chats do not. */
  servers: string[]
  /** Ready-made questions for the home screen. */
  starters: string[]
  shortcuts: PackShortcut[]
}

export type PackSource = 'builtin' | 'local' | 'marketplace'

export interface InstalledPack extends Pack {
  /** Comes with Puppy, made on this Mac, or installed from the marketplace (and kept up to date from it). */
  source: PackSource
}

/** A pack in the marketplace, before it is installed. */
export interface PackListing {
  id: string
  name: string
  description: string
  author: string
  version: number | null
  downloads: number | null
}

/**
 * Who a shared pack is for. The marketplace has exactly these three: everyone in the company, only the author (for
 * their own other machines), or the members of one AD group (a team: the way to share with teammates and nobody else).
 */
export type PackAccess = { level: 'public' } | { level: 'private' } | { level: 'ad_group'; group: string }

/** What the marketplace answers when nobody is signed in; the Packs page turns it into a Sign in button. */
export const SIGN_IN_NEEDED = 'Sign in to the Puppy marketplace first, then try again.'

const AD_GROUP = /^[\w][\w .@-]{0,98}[\w]$/

/** Why this cannot be sent to the marketplace, or null when it can. Also what makes an IPC argument safe to pass on. */
export function accessProblem(access: unknown): string | null {
  const given = access as { level?: unknown; group?: unknown } | null
  if (given?.level === 'public' || given?.level === 'private') return null
  if (given?.level !== 'ad_group') return 'Choose who the pack is for.'
  const group = typeof given.group === 'string' ? given.group.trim() : ''
  if (!group) return "Type your team's AD group."
  return AD_GROUP.test(group) ? null : 'An AD group name uses letters, numbers, spaces and these marks: . _ @ -'
}

/** Code Puppy cuts each AGENTS.md at this many characters. */
export const AGENTS_MD_LIMIT = 10_000
/** A pack's own instructions: this leaves room for the heading Puppy adds. */
export const MAX_INSTRUCTIONS = 9_500
export const PACK_TAG = 'puppy-pack'
const MARKER = 'puppy-pack:v1'
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** "Seller Insights" -> "seller-insights" */
export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '')
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])

/** What is wrong with a pack, in words for its author; empty when it can be saved. */
export function packProblems(pack: Pack): string[] {
  const problems: string[] = []
  if (!ID.test(pack.id) || pack.id.length > 50) problems.push('The id must be lowercase words joined by dashes, like "seller-insights".')
  if (!pack.name) problems.push('Give the pack a name.')
  if (!pack.description) problems.push('Say in a line what the pack is for.')
  if (!pack.instructions) problems.push('Write the instructions: who it is for and what its data means.')
  if (pack.instructions.length > MAX_INSTRUCTIONS) problems.push(`The instructions are ${pack.instructions.length.toLocaleString()} characters; Code Puppy reads at most ${MAX_INSTRUCTIONS.toLocaleString()}.`)
  const names = pack.shortcuts.map((shortcut) => shortcut.name)
  for (const shortcut of pack.shortcuts) {
    if (!ID.test(shortcut.name)) problems.push(`"/${shortcut.name}" is not a usable shortcut name: lowercase words joined by dashes.`)
    if (!shortcut.prompt) problems.push(`"/${shortcut.name}" has nothing to send.`)
  }
  if (new Set(names).size !== names.length) problems.push('Two shortcuts have the same name.')
  return problems
}

/** A pack from anywhere untrusted (a file, the marketplace): tidied, or null if it is not one. */
export function toPack(value: unknown): Pack | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const pack: Pack = {
    id: text(raw.id),
    name: text(raw.name),
    description: text(raw.description),
    instructions: text(raw.instructions),
    servers: [...new Set(texts(raw.servers))],
    starters: texts(raw.starters),
    shortcuts: (Array.isArray(raw.shortcuts) ? raw.shortcuts : []).flatMap((item) => {
      const shortcut = (item ?? {}) as Record<string, unknown>
      const name = text(shortcut.name).replace(/^\//, '')
      return name ? [{ name, description: text(shortcut.description), prompt: text(shortcut.prompt) }] : []
    }),
  }
  return packProblems(pack).length ? null : pack
}

/**
 * What Code Puppy reads as the rules of every chat in the pack: the pack's own, then how to show data (which is the app's, not the
 * pack's). The pack's words always come whole; the rules take what room is left, so the end of the file is never what is cut.
 */
export function agentsMd(pack: Pack): string {
  const own = `# ${pack.name}\n\nYou are working in the ${pack.name} pack: ${pack.description}\n\n${pack.instructions}\n`
  const rules = fitRules(AGENTS_MD_LIMIT - own.length - 2) // the blank line before them, and the newline after
  return rules ? `${own}\n${rules}\n` : own
}

/** The tools a pack's agent has when used on its own in the terminal: Code Puppy's own set. */
const AGENT_TOOLS = ['list_agents', 'invoke_agent', 'list_files', 'read_file', 'grep', 'create_file', 'replace_in_file', 'agent_run_shell_command', 'ask_user_question', 'activate_skill', 'list_or_search_skills', 'load_image_for_analysis']

/** A Code Puppy JSON agent, as saved in its agents folder and published to the marketplace. */
export interface PackAgent {
  name: string
  display_name: string
  description: string
  system_prompt: string
  tools: string[]
  tags: string[]
  category: string
}

export function toAgent(pack: Pack): PackAgent {
  const extras = { servers: pack.servers, starters: pack.starters, shortcuts: pack.shortcuts }
  return {
    name: pack.id,
    display_name: pack.name,
    description: pack.description,
    // "-->" cannot appear in JSON's output unescaped once "<" and ">" are escaped, so the block always ends where it should.
    system_prompt: `${pack.instructions}\n\n<!-- ${MARKER} ${JSON.stringify(extras).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')} -->\n`,
    tools: AGENT_TOOLS,
    tags: [PACK_TAG],
    category: 'custom',
  }
}

const BLOCK = new RegExp(`\\n*<!-- ${MARKER} (\\{.*\\}) -->\\s*$`, 's')

/** The pack inside a Code Puppy agent, or null when the agent is not a pack. */
export function fromAgent(value: unknown): Pack | null {
  if (!value || typeof value !== 'object') return null
  const agent = value as Record<string, unknown>
  const prompt = typeof agent.system_prompt === 'string' ? agent.system_prompt : Array.isArray(agent.system_prompt) ? agent.system_prompt.join('\n') : ''
  const block = BLOCK.exec(prompt)
  if (!block) return null
  let extras: unknown
  try {
    extras = JSON.parse(block[1])
  } catch {
    return null
  }
  return toPack({ ...(extras as object), id: agent.name, name: agent.display_name || agent.name, description: agent.description, instructions: prompt.slice(0, block.index) })
}

/** "/seller-snapshot 12345" with the pack's shortcuts: the prompt it stands for. Anything else comes back as typed. */
export function expandShortcut(typed: string, shortcuts: PackShortcut[]): string {
  const match = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/.exec(typed.trim())
  const shortcut = match && shortcuts.find((candidate) => candidate.name === match[1])
  if (!shortcut) return typed
  const input = match[2]?.trim() ?? ''
  return shortcut.prompt.includes('{input}') ? shortcut.prompt.replaceAll('{input}', input) : [shortcut.prompt, input].filter(Boolean).join('\n\n')
}
