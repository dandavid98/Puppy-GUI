import { EventEmitter } from 'node:events'
import type { McpServer } from '@agentclientprotocol/sdk'
import { catalogIdOf, catalogServerId, customServerId, type CustomMcpDraft, type McpCatalogEntry, type McpListing, type McpSource, type McpState } from '@shared/api'
import type { McpServerCheck, McpServerStatus, ReachResult } from '@shared/mcpStatus'
import { slug } from '@shared/packs'
import { readJson, writeJsonAtomic } from './jsonFile'
import { readToken } from './jwt'
import type { Catalog, CatalogTemplate } from './mcpCatalog'
import type { Marketplace, MarketplaceToken } from './mcpMarketplace'
import { allowedUrl, correctCatalogSpec, CUSTOM_KEY_VARIABLE, mentions, packageMirrors, parseSpec, strings, text, TOKEN_VARIABLE, toAcpSpec, type ServerSpec } from './mcpSpec'
import type { McpVault } from './mcpVault'
import { proxyEnvironment as environmentFor, proxyFromRoute, proxyName, staysDirect } from './proxyRoutes'

/**
 * The MCP servers the user added to Puppy, from Walmart's marketplace, Code
 * Puppy's catalog or an address of their own. Kept in Puppy's own data folder (never in code-puppy's
 * mcp_servers.json, so the terminal is unaffected) and handed to Code Puppy per
 * chat through ACP when a session starts.
 *
 * What a server needs at start (the marketplace sign-in, the user's API keys and
 * settings) is saved as placeholders and filled in here, in memory: the token is
 * read from code-puppy's sign-in, keys from the encrypted vault. Neither is sent
 * to the window or written in the clear.
 */

export type StoredMcpServer = {
  id: string
  /** Code Puppy's name for it: the start of its tool names. */
  name: string
  displayName: string
  source: McpSource
  enabled: boolean
  /** The values it needs when a chat starts. */
  variables: string[]
} & ServerSpec

/** A token this close to expiring is read again rather than handed to a new chat. */
const TOKEN_MARGIN_MS = 5 * 60_000
/** Long enough for a server's tools to be told apart, short enough that "prefix_tool" stays within models' 64-character limit. */
const MAX_PREFIX = 16

/** Short, unique, model-safe tool-name prefixes: "accelerator-mcp" stays, "sof0001528-activemq-mcp-server" is trimmed. */
export function toolPrefixes(names: string[]): string[] {
  const taken = new Set<string>()
  return names.map((name) => {
    const base = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX_PREFIX).replace(/-+$/, '') || 'mcp'
    let prefix = base
    for (let n = 2; taken.has(prefix); n++) prefix = `${base.slice(0, MAX_PREFIX - String(n).length)}${n}`
    taken.add(prefix)
    return prefix
  })
}

/** ACP specs for these servers (which ones a chat gets is sessionServers' call). Ones still missing a value (no sign-in, a key that cannot be read) are left out rather than sent to fail. */
export function toAcpServers(servers: StoredMcpServer[], valuesFor: (server: StoredMcpServer) => Record<string, string>, mirrors: Record<string, string> = {}): McpServer[] {
  const usable = servers
    .map((server) => ({ server, values: valuesFor(server) }))
    .filter(({ server, values }) => server.variables.every((name) => values[name]))
  const prefixes = toolPrefixes(usable.map(({ server }) => server.name))
  return usable.map(({ server, values }, index) => toAcpSpec(server, prefixes[index], values, mirrors))
}

/** Saved servers, including ones from before catalog servers existed (marketplace only, token implied by the headers). */
export function readServers(path: string): StoredMcpServer[] {
  const saved = readJson<unknown>(path, [])
  if (!Array.isArray(saved)) return []
  return saved.flatMap((raw: Record<string, unknown>) => {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.name !== 'string') return []
    const parsed = parseSpec(raw.type ?? 'http', raw)
    if (!parsed) return []
    const source: McpSource = raw.source === 'catalog' || raw.source === 'custom' ? raw.source : 'marketplace'
    const spec = source === 'catalog' ? correctCatalogSpec(catalogIdOf(raw.id), parsed) : parsed
    return [{
      id: raw.id,
      name: raw.name,
      displayName: typeof raw.displayName === 'string' && raw.displayName ? raw.displayName : raw.id,
      source,
      enabled: raw.enabled !== false,
      variables: Array.isArray(raw.variables) ? strings(raw.variables) : mentions(spec, TOKEN_VARIABLE) ? [TOKEN_VARIABLE] : [],
      ...spec,
    } satisfies StoredMcpServer]
  })
}

/** Loaded once per run; a failure is tried again next time. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null
  return () =>
    (loading ??= load().catch((error: unknown) => {
      loading = null
      throw error
    }))
}

/** What the user typed, completed with defaults and checked: only the entry's own fields are kept. */
export function completeValues(entry: McpCatalogEntry, typed: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    entry.fields.map((field) => {
      const value = (typeof typed[field.name] === 'string' ? (typed[field.name] as string).trim() : '') || field.default
      if (!value && field.required) throw new Error(`${field.label} is needed.`)
      return [field.name, value]
    }).filter(([, value]) => value),
  )
}

/**
 * What to look at, from what the server said. A refused request names its status (see CHECK_SCRIPT), and the status says whether
 * it was the key (401, 403) or the address (404, 405: nothing there). Anything else, or a failure with no status, says only what is certain.
 */
export function hintFor(reason: string, hasKey: boolean): string {
  const status = /\bHTTP (\d{3})\b/.exec(reason)?.[1]
  if (status === '401' || status === '403') {
    return hasKey ? 'The server refused the key: check it was copied whole, and is the kind of key it asks for.' : 'The server wants a key: add the one it asks for.'
  }
  if (status === '404' || status === '405') return "The server has nothing at that address: check its path (an MCP server's address often ends in /mcp or /api/mcp)."
  return hasKey ? 'Check the address and the key.' : 'Check the address.'
}

export interface McpSources {
  market: Marketplace
  catalog: Catalog
  vault: McpVault
  /** Where a remote server really lives (see redirects.ts). */
  resolveUrl?: (url: string) => Promise<string>
  /** What asking a remote server's address shows: it answers, its name does not exist, or nothing answers. Through `proxy` when it has to go that way. */
  reach: (url: string, proxy: string | null) => Promise<ReachResult>
  /** What the system's proxy rules say about an address, in Chromium's words (`PROXY host:port; DIRECT`): see proxyRoutes.ts. */
  route: (url: string) => Promise<string>
  /** The environment Puppy runs in: where it shows whether the person has a proxy of their own. */
  env: NodeJS.ProcessEnv
}

export class McpService extends EventEmitter<{ changed: [McpState] }> {
  private servers: StoredMcpServer[]
  private signedIn: boolean | null = null
  private cached: { token: string; expiresAtMs: number; knownExpiryMs: number | null } | null = null
  readonly marketplace: () => Promise<McpListing[]>
  private readonly templates: () => Promise<CatalogTemplate[]>

  constructor(
    private readonly path: string,
    private readonly sources: McpSources,
    private readonly now: () => number = Date.now,
  ) {
    super()
    this.servers = readServers(path)
    this.marketplace = once(() => sources.market.list()) // code-puppy caches it on disk too
    this.templates = once(() => sources.catalog.list())
  }

  get state(): McpState {
    return { servers: this.servers.map(({ id, displayName, enabled, source }) => ({ id, displayName, enabled, source })), signedIn: this.signedIn }
  }

  async catalog(): Promise<McpCatalogEntry[]> {
    return (await this.templates()).map(({ entry }) => entry)
  }

  async add(id: string): Promise<McpState> {
    if (!this.has(id)) await this.addListed(id, true)
    return this.state
  }

  /**
   * A pack's servers: any not saved yet are saved switched off, so only the pack's chats get them (see
   * sessionServers). Never throws: a server that cannot be added leaves the chat without it, not without a chat.
   */
  async ensure(ids: string[]): Promise<void> {
    for (const id of ids.filter((id) => !this.has(id))) await this.addListed(id, false).catch(() => undefined)
  }

  private async addListed(id: string, enabled: boolean): Promise<void> {
    const config = await this.sources.market.config(id)
    if (!config) throw new Error('That server is no longer in the marketplace.')
    const { id: _id, name, displayName, ...listed } = config
    const spec = this.sources.resolveUrl ? { ...listed, url: await this.sources.resolveUrl(listed.url) } : listed
    const variables = mentions(spec, TOKEN_VARIABLE) ? [TOKEN_VARIABLE] : []
    if (!this.has(id)) this.save([...this.servers, { id, name, displayName, source: 'marketplace', enabled, variables, ...spec }]) // (one may have arrived meanwhile)
  }

  /** Starts it once first: a server that cannot start (bad key, broken package) is not added, and the reason is the error. */
  async addFromCatalog(catalogId: string, typed: Record<string, unknown>): Promise<McpState> {
    const id = catalogServerId(catalogId)
    if (this.has(id)) return this.state
    const template = (await this.templates()).find(({ entry }) => entry.id === catalogId)
    if (!template) throw new Error("That server is no longer in Code Puppy's catalog.")
    if (template.entry.unavailable) throw new Error(`${template.entry.displayName}: ${template.entry.unavailable}.`)
    const values = completeValues(template.entry, typed)
    const [prefix] = toolPrefixes([template.name])
    try {
      await this.sources.catalog.check(toAcpSpec(template.spec, prefix, values, packageMirrors()))
    } catch (error) {
      throw new Error(`${template.entry.displayName} did not start, so it was not added. ${error instanceof Error ? error.message : ''}`.trim())
    }
    if (Object.keys(values).length) this.sources.vault.set(id, values)
    const server: StoredMcpServer = { id, name: template.name, displayName: template.entry.displayName, source: 'catalog', enabled: true, variables: Object.keys(values), ...template.spec }
    this.save([...this.servers, server])
    return this.state
  }

  /**
   * A hosted server the user adds by its address, with the key it asks for (sent as a Bearer header), if any. Like a catalog
   * server it is asked once first (a real MCP handshake, with the key), so one that does not answer, or refuses the key, is not
   * added. The address and a placeholder are saved; the key goes only to the encrypted vault, and never into an error message.
   */
  async addCustom(draft: CustomMcpDraft): Promise<McpState> {
    const displayName = text(draft.name).trim()
    const url = text(draft.url).trim()
    const key = text(draft.key).trim()
    const name = slug(displayName)
    if (!name) throw new Error('Give it a name, with at least one letter in it.')
    if (!allowedUrl(url)) throw new Error('Its address must start with https:// (http:// is allowed only for a server on this Mac).')
    if (/\s/.test(key)) throw new Error('The key can\'t have spaces or line breaks in it: paste just the key, without "Bearer".')
    const id = customServerId(name)
    if (this.has(id)) throw new Error(`${displayName} is already added. Remove it first to add it again.`)

    const spec: ServerSpec = { type: 'http', url, headers: key ? { Authorization: `Bearer \${${CUSTOM_KEY_VARIABLE}}` } : {} }
    const values: Record<string, string> = key ? { [CUSTOM_KEY_VARIABLE]: key } : {}
    const [prefix] = toolPrefixes([name])
    const { proxy, environment } = await this.approach(url, displayName)
    try {
      await this.sources.catalog.check(toAcpSpec(spec, prefix, values), environment)
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      // The check often cannot say why (a refused key comes back as just "Server returned an error response"), so it says what to look at.
      const lines = [
        `${displayName} did not answer as an MCP server, so it was not added.`,
        key ? reason.split(key).join('***') : reason,
        environment && proxy ? `Tried through the proxy ${proxyName(proxy)}.` : '', // so a failure is not read as the proxy having been skipped
        hintFor(reason, key !== ''),
      ]
      throw new Error(lines.filter(Boolean).join('\n'))
    }
    if (key) this.sources.vault.set(id, values)
    this.save([...this.servers, { id, name, displayName, source: 'custom', enabled: true, variables: Object.keys(values), ...spec }])
    return this.state
  }

  remove(id: string): McpState {
    this.sources.vault.delete(id)
    this.save(this.servers.filter((server) => server.id !== id))
    return this.state
  }

  setEnabled(id: string, enabled: boolean): McpState {
    this.save(this.servers.map((server) => (server.id === id ? { ...server, enabled } : server)))
    return this.state
  }

  /** Is the saved sign-in still good? Never opens a browser. */
  async checkSignIn(): Promise<McpState> {
    this.remember(await this.sources.market.token())
    return this.state
  }

  async signIn(): Promise<McpState> {
    this.remember(await this.sources.market.signIn())
    return this.state
  }

  /** The sign-in as the Connections list shows it: who, and when it really ends (not the hour assumed when that is unknown). */
  async signInDetails(): Promise<{ signedIn: boolean; expiresAtMs: number | null; account: string | null }> {
    await this.checkSignIn()
    return { signedIn: this.cached !== null, expiresAtMs: this.cached?.knownExpiryMs ?? null, account: this.cached ? (readToken(this.cached.token)?.account ?? null) : null }
  }

  /** A value the user typed for a catalog server (its API key), read in the main process only. */
  savedKey(catalogId: string, name: string): string | null {
    const id = catalogServerId(catalogId)
    return this.has(id) ? (this.sources.vault.get(id)[name] ?? null) : null
  }

  /**
   * What a new (or reopened) chat gets: the servers switched on, plus `include` (a pack chat's own, even when
   * switched off). Never throws: a chat must start even when the marketplace cannot be reached.
   */
  async sessionServers(include: readonly string[] = []): Promise<McpServer[]> {
    const enabled = this.servers.filter((server) => server.enabled || include.includes(server.id))
    if (!enabled.length) return []
    const token = enabled.some((server) => server.variables.includes(TOKEN_VARIABLE)) ? await this.freshToken() : null
    return toAcpServers(enabled, (server) => this.valuesOf(server, token), packageMirrors())
  }

  /**
   * How each saved server stands right now (see McpServerStatus), switched on or not: whether a chat that asked for it would
   * really get its tools. Reads the saved sign-in (never opens a browser, never spends anything) and asks each address what it shows.
   *
   * It says only what it saw. A name that does not exist points at the network only if the other names do not exist either: when the
   * others answer, the network is fine and the address is the problem. It never names the VPN: the app has its own check for that.
   */
  async check(): Promise<McpServerCheck[]> {
    const token = this.servers.some((server) => server.variables.includes(TOKEN_VARIABLE)) ? await this.freshToken() : null
    const proxies = await Promise.all(this.servers.map((server) => (server.source === 'custom' && server.type !== 'stdio' ? this.proxyOf(server.url) : null)))
    const shown = await Promise.all(this.servers.map((server, index) => (server.type === 'stdio' ? null : this.sources.reach(server.url, proxies[index] ?? null).catch((): ReachResult => 'no-answer'))))
    const networkUp = shown.includes('answers')
    return this.servers.map((server, index) => {
      const proxy = proxies[index]
      return {
        id: server.id,
        displayName: server.displayName,
        status: this.statusOf(server, shown[index], networkUp, token),
        ...(server.type !== 'stdio' && { host: new URL(server.url).hostname }),
        ...(proxy && { via: new URL(proxy).hostname }),
      }
    })
  }

  private statusOf(server: StoredMcpServer, shown: ReachResult | null, networkUp: boolean, token: string | null): McpServerStatus {
    // The address comes first: signing in cannot help a server that is not there.
    if (shown === 'unknown-host') return networkUp ? 'wrong-address' : 'offline'
    if (shown === 'no-answer') return 'unreachable'
    const values = this.valuesOf(server, token)
    const missing = server.variables.filter((name) => !values[name])
    if (missing.includes(TOKEN_VARIABLE)) return 'needs-sign-in'
    if (missing.length) return 'needs-setup'
    return server.type === 'stdio' ? 'local' : 'reachable'
  }

  /** What a server is given when a chat starts: its keys from the vault, and the marketplace sign-in. Whatever is missing is simply absent. */
  private valuesOf(server: StoredMcpServer, token: string | null): Record<string, string> {
    return {
      ...(server.source === 'marketplace' ? {} : this.sources.vault.get(server.id)), // catalog and own servers keep their keys there
      ...(token ? { [TOKEN_VARIABLE]: token } : {}),
    }
  }

  /**
   * What Code Puppy is started with so that the person's own servers reach their addresses: the proxy the network sends them
   * through (see proxyRoutes.ts), for the whole process. Nothing when none of them needs one, so a person who adds no such server
   * sees no change. Only their own servers count: the marketplace's and the catalog's work as they are. One that is switched off
   * still counts, so switching it on needs no restart. Looked up each time, since it changes with the network.
   */
  async proxyEnvironment(): Promise<Record<string, string>> {
    const proxied = await this.proxiedServers()
    const [first] = proxied
    if (!first) return {}
    return environmentFor(first.proxy, proxied.filter(({ proxy }) => proxy === first.proxy).map(({ host }) => host), this.sources.env)
  }

  /** How a server about to be added is reached, and what the check is given for it: Code Puppy will be started with the same, so a check that passes means a chat will too. */
  private async approach(url: string, displayName: string): Promise<{ proxy: string | null; environment?: Record<string, string> }> {
    const proxy = await this.proxyOf(url)
    if (!proxy) return { proxy }
    const proxied = await this.proxiedServers()
    const clash = proxied.find((other) => other.proxy !== proxy)
    if (clash) throw new Error(`${displayName} needs the proxy ${proxyName(proxy)}, but ${clash.host} already goes through ${proxyName(clash.proxy)}. Puppy can use one proxy at a time.`)
    const environment = environmentFor(proxy, [...proxied.map(({ host }) => host), new URL(url).hostname], this.sources.env)
    return { proxy, environment: Object.keys(environment).length ? environment : undefined } // none when the person has a proxy of their own
  }

  /**
   * The proxy to reach an address through, or null for direct. Never throws: a lookup that fails is a direct connection, as before.
   * An address Code Puppy keeps direct whatever it is told (see staysDirect) is direct here too, so a check agrees with a chat.
   */
  private async proxyOf(url: string): Promise<string | null> {
    try {
      if (staysDirect(new URL(url).hostname)) return null
      return proxyFromRoute(await this.sources.route(url))
    } catch {
      return null
    }
  }

  private async proxiedServers(): Promise<{ host: string; proxy: string }[]> {
    const found: { host: string; proxy: string }[] = []
    for (const server of this.servers) {
      if (server.source !== 'custom' || server.type === 'stdio') continue
      const proxy = await this.proxyOf(server.url)
      if (proxy) found.push({ host: new URL(server.url).hostname, proxy })
    }
    return found
  }

  private has(id: string): boolean {
    return this.servers.some((server) => server.id === id)
  }

  private async freshToken(): Promise<string | null> {
    if (this.cached && this.cached.expiresAtMs - TOKEN_MARGIN_MS > this.now()) return this.cached.token
    try {
      this.remember(await this.sources.market.token())
    } catch {
      this.cached = null
    }
    return this.cached?.token ?? null
  }

  private remember({ token, expiresAt }: MarketplaceToken): void {
    // Unknown expiry: trust it for an hour, then look again.
    this.cached = token ? { token, expiresAtMs: expiresAt ? expiresAt * 1000 : this.now() + 3_600_000, knownExpiryMs: expiresAt ? expiresAt * 1000 : null } : null
    const signedIn = token !== null
    if (signedIn !== this.signedIn) {
      this.signedIn = signedIn
      this.emit('changed', this.state)
    }
  }

  private save(servers: StoredMcpServer[]): void {
    this.servers = servers
    writeJsonAtomic(this.path, servers)
    this.emit('changed', this.state)
  }
}
