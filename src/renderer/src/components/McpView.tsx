import { useCallback, useMemo, useState } from 'react'
import { BadgeCheck, RefreshCw, Trash2 } from 'lucide-react'
import { catalogServerId, type ConnectionActions, type CustomMcpDraft, type McpCatalogEntry, type McpListing, type McpState } from '@shared/api'
import { packsUsing, type McpServerCheck } from '@shared/mcpStatus'
import type { InstalledPack } from '@shared/packs'
import { useMcpChecks } from '../state/useMcpChecks'
import { readableError } from '../state/usePuppy'
import { ConnectionsSection } from './ConnectionsSection'
import { McpCatalogItem } from './McpCatalogItem'
import { McpCustomForm } from './McpCustomForm'
import { AddControl, McpSearchList } from './McpSearchList'
import { ServerStatusLine } from './ServerStatusLine'
import { BUTTON, Page, Section } from './ui/Page'
import { Switch } from './ui/Switch'

interface Props {
  mcp: McpState | null
  /** The packs on this Mac: a server one of them lists says so. */
  packs: InstalledPack[]
  checkServers: () => Promise<McpServerCheck[]>
  listMarketplace: () => Promise<McpListing[]>
  listCatalog: () => Promise<McpCatalogEntry[]>
  addServer: (id: string) => Promise<McpState>
  addCatalogServer: (id: string, values: Record<string, string>) => Promise<McpState>
  addCustomServer: (draft: CustomMcpDraft) => Promise<McpState>
  removeServer: (id: string) => Promise<McpState>
  setServerEnabled: (id: string, enabled: boolean) => Promise<McpState>
  signIn: () => Promise<McpState>
  connections: ConnectionActions
}

/** Which packs a server is there for, and what its switch means for it. Nothing for a server the user added for themselves. */
function usedBy(names: string[], enabled: boolean): string | undefined {
  if (!names.length) return undefined
  const list = names.join(' and ')
  return enabled ? `Added for ${list}. It's on, so every other new chat gets it too.` : `Added for ${list}. Off here means only ${list} chats get it, not your other chats.`
}

const listingText = (listing: McpListing) => `${listing.displayName} ${listing.description} ${listing.author} ${listing.tags.join(' ')}`
const entryText = (entry: McpCatalogEntry) => `${entry.displayName} ${entry.description} ${entry.category} ${entry.tags.join(' ')}`

export function McpView({ mcp, packs, checkServers, listMarketplace, listCatalog, addServer, addCatalogServer, addCustomServer, removeServer, setServerEnabled, signIn, connections }: Props) {
  const [adding, setAdding] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  // Read again whenever the sign-in or the list of servers changes: a server just added has no standing yet, and its row would say "Checking..." for good.
  const { checks, checking: checkingServers, refresh } = useMcpChecks(checkServers, `${mcp?.signedIn}|${mcp?.servers.map((server) => server.id).join(',')}`)

  const added = useMemo(() => new Set(mcp?.servers.map((server) => server.id)), [mcp])
  // The ones that can run on this Mac first.
  const loadCatalog = useCallback(async () => (await listCatalog()).sort((a, b) => Number(!!a.unavailable) - Number(!!b.unavailable)), [listCatalog])

  const attempt = (work: () => Promise<unknown>) => {
    setError(null)
    return work().catch((failure: unknown) => setError(readableError(failure)))
  }
  const add = (id: string) => {
    setAdding(id)
    void attempt(() => addServer(id)).finally(() => setAdding(null))
  }
  const busy = adding !== null || checking
  const signInNow = () => {
    setSigningIn(true)
    void attempt(signIn).finally(() => setSigningIn(false))
  }

  return (
    <Page
      title="MCP servers"
      description="Give Code Puppy more tools, from Walmart's MCP marketplace, Code Puppy's own catalog, or an address of your own. Servers you add here are Puppy's only: Code Puppy in the terminal does not see them. They join new chats, and chats you reopen."
    >
      <ConnectionsSection signedIn={mcp?.signedIn} actions={connections} signIn={signIn} />
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}

      <Section
        title="Your servers"
        description="The switch decides which chats get a server's tools: on, every new chat; off, only chats from a pack that needs it. It doesn't connect anything. The line under each says whether a chat could use it right now. One that can't is left out of the chat."
        action={
          <button type="button" onClick={refresh} disabled={checkingServers} className={BUTTON}>
            <RefreshCw size={14} aria-hidden className={checkingServers ? 'animate-spin' : ''} />
            Check servers again
          </button>
        }
      >
        {mcp?.servers.length ? (
          <ul aria-label="Your servers" className="divide-y divide-line">
            {mcp.servers.map((server) => {
              const standing = checks?.find((check) => check.id === server.id)
              return (
                <li key={server.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <Switch label={server.displayName} description={usedBy(packsUsing(packs, server.id), server.enabled)} checked={server.enabled} onChange={(enabled) => void attempt(() => setServerEnabled(server.id, enabled))} />
                    <ServerStatusLine status={standing?.status} host={standing?.host} via={standing?.via} onSignIn={signInNow} signingIn={signingIn} />
                  </div>
                  <button type="button" onClick={() => void attempt(() => removeServer(server.id))} aria-label={`Remove ${server.displayName}`} title="Remove" className="rounded-md p-1.5 text-muted hover:bg-raised hover:text-danger">
                    <Trash2 size={15} aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">None yet. Add one from the marketplace, the catalog, or your own address below.</p>
        )}
      </Section>

      <Section title="Add your own server" description="Have the address of an MCP server, such as one your team hosts? Add it with its key. Puppy asks it once to check it answers before saving it.">
        <McpCustomForm locked={busy} onAdd={addCustomServer} onBusy={setChecking} />
      </Section>

      <McpSearchList
        title="Code Puppy catalog"
        what="Code Puppy's catalog"
        load={loadCatalog}
        describe={(entries) => `${entries.length} servers. Ones whose package no longer exists are left out, and ones this Mac cannot run say what they need.`}
        searchLabel="Search the catalog"
        placeholder="Search by name, category or tag"
        listLabel="Catalog servers"
        searchText={entryText}
        keyOf={(entry) => entry.id}
      >
        {(entry) => (
          <McpCatalogItem
            entry={entry}
            added={added.has(catalogServerId(entry.id))}
            locked={busy}
            onAdd={(values) => addCatalogServer(entry.id, values)}
            onBusy={setChecking}
          />
        )}
      </McpSearchList>

      <McpSearchList
        title="Walmart MCP marketplace"
        what="the marketplace"
        load={listMarketplace}
        describe={(listings) => `${listings.length} servers. Each adds its tools to Code Puppy.`}
        searchLabel="Search the marketplace"
        placeholder="Search by name, team or tag"
        listLabel="Marketplace servers"
        searchText={listingText}
        keyOf={(listing) => listing.id}
      >
        {(listing) => (
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-sm font-medium">{listing.displayName}</h3>
                {listing.verified && <BadgeCheck size={14} className="text-accent" aria-label="Verified" />}
              </div>
              {listing.author && <p className="text-xs text-muted">{listing.author}</p>}
              <p className="mt-1 line-clamp-2 text-sm text-muted">{listing.description}</p>
            </div>
            <AddControl name={listing.displayName} added={added.has(listing.id)} busy={adding === listing.id} disabled={busy} onAdd={() => add(listing.id)} />
          </div>
        )}
      </McpSearchList>
    </Page>
  )
}
