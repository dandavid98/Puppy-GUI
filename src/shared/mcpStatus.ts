import type { InstalledPack } from './packs'

/**
 * Whether a saved server can be used right now, as far as Puppy can tell without asking it for anything:
 *  - reachable: its address answers and nothing it needs is missing (the sign-in, if it needs that). It may still refuse the account.
 *  - needs-sign-in: it needs the marketplace sign-in, and there is none (or it has expired).
 *  - needs-setup: a key or setting it needs is missing.
 *  - wrong-address: its address does not exist (DNS has never heard of it) while other servers' addresses do, so the network is
 *    fine and the fault is the address: a wrong one in the listing.
 *  - offline: nothing at all answers, not even the addresses of the others. (Whether that is the VPN is for the app's own VPN check and
 *    banner to say: a status here only reports what was seen, and never names a cause it has not measured.)
 *  - unreachable: its address exists, but it did not accept a connection.
 *  - local: it runs on this Mac, so there is nothing to reach.
 * A chat is started without a server that is missing its sign-in or setup (see toAcpServers), and Code Puppy leaves out one that cannot
 * be reached, so everything but reachable and local means a chat without that server's tools.
 */
export type McpServerStatus = 'reachable' | 'needs-sign-in' | 'needs-setup' | 'wrong-address' | 'offline' | 'unreachable' | 'local'

/** What asking an address showed: it answered, its name does not exist, or the name exists and nothing answered. */
export type ReachResult = 'answers' | 'unknown-host' | 'no-answer'

export interface McpServerCheck {
  id: string
  displayName: string
  status: McpServerStatus
  /** The name it is reached at (not the path, never a key), for a server that is reached over the network. */
  host?: string
  /** The proxy's name, when this server is reached through one: the network sends some addresses that way (see proxyRoutes.ts). */
  via?: string
}

/** What a pack lists that is not even saved (the marketplace could not be asked), as well as what is. */
export type PackSourceStatus = McpServerStatus | 'not-added'

export interface PackSource {
  id: string
  displayName: string
  status: PackSourceStatus
  host?: string
}

export const STATUS_LABEL: Record<PackSourceStatus, string> = {
  reachable: 'Reachable',
  'needs-sign-in': 'Sign in needed',
  'needs-setup': 'Needs setup',
  'wrong-address': 'Address not found',
  offline: 'Offline: nothing answers',
  unreachable: "Doesn't answer",
  local: 'Runs on this Mac',
  'not-added': 'Not added yet',
}

/** The same, as part of a sentence. */
const STATUS_IN_SENTENCE: Record<PackSourceStatus, string> = {
  reachable: 'reachable',
  'needs-sign-in': 'sign-in needed',
  'needs-setup': 'needs setup',
  'wrong-address': 'its address does not exist',
  offline: "can't reach it, nothing answers",
  unreachable: "doesn't answer",
  local: 'runs on this Mac',
  'not-added': 'not added yet',
}

export const STATUS_DETAIL: Record<PackSourceStatus, string> = {
  reachable: 'Its address answers, and nothing it needs is missing (a server that needs the sign-in has it). It can still refuse your account.',
  'needs-sign-in': "It needs your marketplace sign-in, and there isn't a valid one. Chats start without its tools until you sign in.",
  'needs-setup': 'A key or setting it needs is missing. Chats start without its tools.',
  'wrong-address': "Its address isn't in DNS, but the addresses of your other servers are, so the listing most likely has the wrong address. Chats go on without its tools.",
  offline: "None of your servers' addresses answer, not even the ones that usually do, so check your connection. Chats go on without their tools.",
  unreachable: "Its address exists, but it didn't accept a connection in time: it may be down, or blocked from here. Chats go on without its tools.",
  local: 'It runs on this Mac.',
  'not-added': "Puppy couldn't add it from the marketplace yet (sign in, then check again). Chats start without it.",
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
  /** Which servers are out, in the pack's order: what a person who has seen this problem has seen. Its wording can change between looks; this does not. */
  ids: string[]
}

/**
 * Whether a warning that was closed when `closedIds` were out has anything new to say about `ids`: a server out now that was not then.
 * Some having come back is progress, and the same ones still being out is what the person already knows.
 */
export function hasNewServers(ids: readonly string[], closedIds: readonly string[]): boolean {
  return ids.some((id) => !closedIds.includes(id))
}

/** Null when everything the pack lists can be used. */
export function packSourcesProblem(packName: string, sources: readonly PackSource[]): PackSourcesProblem | null {
  const out = sources.filter((source) => !isUsable(source.status))
  if (!out.length) return null
  const which = out.map((source) => `${source.displayName} (${STATUS_IN_SENTENCE[source.status]})`).join(', ')
  const count = out.length === sources.length ? `any of its ${sources.length}` : `${out.length} of its ${sources.length}`
  return {
    text: `${packName} can't use ${count} data sources right now, so it answers without them: ${which}.`,
    signIn: out.some((source) => source.status === 'needs-sign-in' || source.status === 'not-added'),
    ids: out.map((source) => source.id),
  }
}
