import { useState } from 'react'
import { Download, MessageSquarePlus, Pencil, Plus, RotateCw, Search, Share2, Trash2 } from 'lucide-react'
import type { McpState } from '@shared/api'
import { SIGN_IN_NEEDED, type InstalledPack, type Pack, type PackAccess, type PackListing, type PackSource } from '@shared/packs'
import { readableError } from '../state/usePuppy'
import { PackEditor } from './PackEditor'
import { PackShareDialog } from './PackShareDialog'
import { ConfirmDialog } from './ui/ConfirmDialog'
import { BUTTON, Page, PRIMARY_BUTTON, SEARCH_INPUT, Section } from './ui/Page'

export interface PackActions {
  startChat: (packId: string) => void
  save: (pack: Pack) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
  install: (id: string) => Promise<unknown>
  publish: (id: string, access: PackAccess) => Promise<unknown>
  /** The marketplace sign-in (the same one the MCP servers page uses). */
  signIn: () => Promise<unknown>
  search: (query: string) => Promise<PackListing[]>
}

interface Props {
  packs: InstalledPack[]
  mcp: McpState | null
  actions: PackActions
}

const SOURCE: Record<PackSource, string> = { builtin: 'Comes with Puppy', local: 'Yours', marketplace: 'From the marketplace' }

function Badge({ children }: { children: string }) {
  return <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-medium text-muted">{children}</span>
}

interface CardProps {
  pack: InstalledPack
  busy: string | null
  onStart: () => void
  onEdit: () => void
  onShare: () => void
  onRemove: () => void
  onUpdate: () => void
}

function PackCard({ pack, busy, onStart, onEdit, onShare, onRemove, onUpdate }: CardProps) {
  return (
    <li className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{pack.name}</h3>
        <Badge>{SOURCE[pack.source]}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">{pack.description}</p>
      <p className="mt-2 text-xs text-muted">
        {pack.servers.length} {pack.servers.length === 1 ? 'server' : 'servers'}
        {pack.shortcuts.length > 0 && <> · {pack.shortcuts.map((shortcut) => `/${shortcut.name}`).join('  ')}</>}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onStart} aria-label={`Start a chat in ${pack.name}`} className={PRIMARY_BUTTON}>
          <MessageSquarePlus size={14} aria-hidden />
          Start a chat
        </button>
        <button type="button" onClick={onEdit} aria-label={`Edit ${pack.name}`} className={BUTTON}>
          <Pencil size={14} aria-hidden />
          Edit
        </button>
        <button type="button" onClick={onShare} disabled={busy !== null} aria-label={`Share ${pack.name}`} title="Publish to the Puppy marketplace so teammates can install it" className={BUTTON}>
          <Share2 size={14} aria-hidden />
          {busy === `share:${pack.id}` ? 'Sharing...' : 'Share'}
        </button>
        {pack.source === 'marketplace' && (
          <button type="button" onClick={onUpdate} disabled={busy !== null} aria-label={`Update ${pack.name}`} title="Get the newest version from the marketplace (your edits to it are replaced)" className={BUTTON}>
            <RotateCw size={14} aria-hidden />
            {busy === `install:${pack.id}` ? 'Updating...' : 'Update'}
          </button>
        )}
        {pack.source !== 'builtin' && (
          <button type="button" onClick={onRemove} aria-label={`Remove ${pack.name}`} className={BUTTON}>
            <Trash2 size={14} aria-hidden />
            Remove
          </button>
        )}
      </div>
    </li>
  )
}

/** Packs: a team's setup (servers, rules, shortcuts) in one piece, shared through the Puppy marketplace. */
export function PacksView({ packs, mcp, actions }: Props) {
  const [editing, setEditing] = useState<{ pack: Pack | null } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [toRemove, setToRemove] = useState<InstalledPack | null>(null)
  const [toShare, setToShare] = useState<InstalledPack | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<PackListing[] | null>(null)
  const [searching, setSearching] = useState(false)

  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key)
    setNote(null)
    try {
      await work()
      setNote({ text: done, bad: false })
    } catch (failure) {
      setNote({ text: readableError(failure), bad: true })
    } finally {
      setBusy(null)
    }
  }
  const search = async () => {
    setSearching(true)
    setNote(null)
    try {
      setFound(await actions.search(query))
    } catch (failure) {
      setFound(null)
      setNote({ text: readableError(failure), bad: true })
    } finally {
      setSearching(false)
    }
  }
  const have = new Set(packs.map((pack) => pack.id))

  return (
    <Page title="Packs" description="A pack is a team's setup in one piece: its MCP servers, what its data means, and shortcuts. Start a chat in one and it knows the team's way of working.">
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        <p role="status" className={`text-sm empty:hidden ${note?.bad ? 'text-danger' : 'text-muted'}`}>{note?.text}</p>
        {note?.text === SIGN_IN_NEEDED && (
          <button type="button" disabled={busy !== null} onClick={() => void run('signin', actions.signIn, 'Signed in. Try again.')} className={PRIMARY_BUTTON}>
            {busy === 'signin' ? 'Waiting for the sign-in...' : 'Sign in'}
          </button>
        )}
      </div>

      {editing ? (
        <Section title={editing.pack ? `Edit ${editing.pack.name}` : 'New pack'}>
          <PackEditor
            initial={editing.pack}
            mcp={mcp}
            onCancel={() => setEditing(null)}
            onSave={async (pack) => {
              await actions.save(pack)
              setEditing(null)
              setNote({ text: `Saved ${pack.name}.`, bad: false })
            }}
          />
        </Section>
      ) : (
        <>
          <Section
            title="Your packs"
            action={
              <button type="button" onClick={() => setEditing({ pack: null })} className={BUTTON}>
                <Plus size={14} aria-hidden />
                New pack
              </button>
            }
          >
            <ul aria-label="Your packs" className="grid gap-3">
              {packs.map((pack) => (
                <PackCard
                  key={pack.id}
                  pack={pack}
                  busy={busy}
                  onStart={() => actions.startChat(pack.id)}
                  onEdit={() => setEditing({ pack })}
                  onShare={() => setToShare(pack)}
                  onUpdate={() => void run(`install:${pack.id}`, () => actions.install(pack.id), `Updated ${pack.name}.`)}
                  onRemove={() => setToRemove(pack)}
                />
              ))}
            </ul>
          </Section>

          <Section title="Find packs" description="Packs your teammates have shared. Installed ones stay up to date by themselves.">
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void search()
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
                <input type="search" aria-label="Search packs" placeholder="Search shared packs (empty shows them all)" value={query} onChange={(event) => setQuery(event.target.value)} className={SEARCH_INPUT} />
              </div>
              <button type="submit" disabled={searching} className={BUTTON}>{searching ? 'Searching...' : 'Search'}</button>
            </form>
            {found && (found.length ? (
              <ul aria-label="Shared packs" className="mt-3 space-y-2">
                {found.map((listing) => (
                  <li key={listing.id} className="flex items-start gap-3 rounded-xl border border-line p-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{listing.name}</p>
                      <p className="line-clamp-2 text-sm text-muted">{listing.description}</p>
                      <p className="mt-0.5 text-xs text-muted">{[listing.author && `by ${listing.author}`, listing.downloads !== null && `${listing.downloads} installs`].filter(Boolean).join(' · ')}</p>
                    </div>
                    <button type="button" disabled={busy !== null} onClick={() => void run(`install:${listing.id}`, () => actions.install(listing.id), `Installed ${listing.name}.`)} aria-label={`${have.has(listing.id) ? 'Update' : 'Install'} ${listing.name}`} className={BUTTON}>
                      <Download size={14} aria-hidden />
                      {busy === `install:${listing.id}` ? 'Installing...' : have.has(listing.id) ? 'Update' : 'Install'}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">No shared packs found.</p>
            ))}
          </Section>
        </>
      )}

      <PackShareDialog
        packName={toShare?.name ?? null}
        onCancel={() => setToShare(null)}
        onShare={(access) => {
          const pack = toShare
          setToShare(null)
          if (pack) void run(`share:${pack.id}`, () => actions.publish(pack.id, access), `Shared ${pack.name} with ${access.level === 'public' ? 'everyone' : access.level === 'private' ? 'only you' : access.group.trim()}. They find it under "Find packs", and get its updates.`)
        }}
      />
      <ConfirmDialog
        open={toRemove !== null}
        title="Remove pack?"
        message={`"${toRemove?.name}" will be taken off this Mac. Chats already started in it are kept.`}
        confirmLabel="Remove"
        danger
        onCancel={() => setToRemove(null)}
        onConfirm={() => {
          const pack = toRemove
          setToRemove(null)
          if (pack) void run(`remove:${pack.id}`, () => actions.remove(pack.id), `Removed ${pack.name}.`)
        }}
      />
    </Page>
  )
}
