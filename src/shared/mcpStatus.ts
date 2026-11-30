import type { InstalledPack } from './packs'

/**
 * Whether a saved server can be used right now, as far as Puppy can tell without asking it for anything:
 *  - reachable: its address answers and nothing it needs is missing (the sign-in, if it needs that). It may still refuse the account.
 *  - needs-sign-in: it needs the marketplace sign-in, and there is none (or it has expired).
 *  - needs-setup: a key or setting it needs is missing.
 *  - unreachable: its address does not answer (off the VPN, or an address only some networks can see).
 *  - local: it runs on this Mac, so there is nothing to reach.
 * A chat is started without a server that is missing its sign-in or setup (see toAcpServers), and Code Puppy leaves out one that cannot
 * be reached, so everything but reachable and local means a chat without that server's tools.
 */
export type McpServerStatus = 'reachable' | 'needs-sign-in' | 'needs-setup' | 'unreachable' | 'local'

export interface McpServerCheck {
  id: string
  displayName: string
  status: McpServerStatus
}

/** What a pack lists that is not even saved (the marketplace could not be asked), as well as what is. */
export type PackSourceStatus = McpServerStatus | 'not-added'

export interface PackSource {
  id: string
  displayName: string
  status: PackSourceStatus
}

export const STATUS_LABEL: Record<PackSourceStatus, string> = {
  reachable: 'Reachable',
  'needs-sign-in': 'Sign in needed',
  'needs-setup': 'Needs setup',
  unreachable: "Can't reach it (VPN?)",
  local: 'Runs on this Mac',
  'not-added': 'Not added yet',
}

/** The same, as part of a sentence. */
const STATUS_IN_SENTENCE: Record<PackSourceStatus, string> = {
  reachable: 'reachable',
  'needs-sign-in': 'sign-in needed',
  'needs-setup': 'needs setup',
  unreachable: "can't reach it",
  local: 'runs on this Mac',
  'not-added': 'not added yet',
}

export const STATUS_DETAIL: Record<PackSourceStatus, string> = {
  reachable: 'Its address answers, and nothing it needs is missing (a server that needs the sign-in has it). It can still refuse your account.',
  'needs-sign-in': "It needs your marketplace sign-in, and there isn't a valid one. Chats start without its tools until you sign in.",
  'needs-setup': 'A key or setting it needs is missing. Chats start without its tools.',
  unreachable: "Its address doesn't answer from here: connect to the Walmart VPN (or Eagle WiFi), or it may only be visible from some networks. Chats go on without its tools.",
  local: 'It runs on this Mac.',
  'not-added': "Puppy couldn't add it from the marketplace yet (sign in, and be on the VPN). Chats start without it.",
}

/** Without that server's tools, a chat goes on regardless. */
export const isUsable = (status: PackSourceStatus): boolean => status === 'reachable' || status === 'local'

/** The packs that list a server, by name: what the server is there for. */
export function packsUsing(packs: readonly InstalledPack[], serverId: string): string[] {
  return packs.filter((pack) => pack.servers.includes(serverId)).map((pack) => pack.name)
}

/** What a pack lists, each with how it stands. A server that was never saved is not-added. */
export function packSources(pack: Pick<InstalledPack, 'servers'>, checks: readonly McpServerCheck[]): PackSource[] {
  return pack.servers.map((id) => {
    const found = checks.find((check) => check.id === id)
    return found ?? { id, displayName: id, status: 'not-added' }
  })
}

export interface PackSourcesProblem {
  /** One sentence for the chat: how many of the pack's data sources are out, and which. */
  text: string
  /** Signing in would help with at least one. */
  signIn: boolean
}

/** Null when everything the pack lists can be used. */
export function packSourcesProblem(packName: string, sources: readonly PackSource[]): PackSourcesProblem | null {
  const out = sources.filter((source) => !isUsable(source.status))
  if (!out.length) return null
  const which = out.map((source) => `${source.displayName} (${STATUS_IN_SENTENCE[source.status]})`).join(', ')
  const count = out.length === sources.length ? `none of its ${sources.length}` : `${out.length} of its ${sources.length}`
  const vpn = out.some((source) => source.status === 'unreachable') ? " If you're not on the Walmart VPN (or Eagle WiFi), connect first." : ''
  return {
    text: `${packName} can't use ${count} data sources right now, so it answers without them: ${which}.${vpn}`,
    signIn: out.some((source) => source.status === 'needs-sign-in' || source.status === 'not-added'),
  }
}
