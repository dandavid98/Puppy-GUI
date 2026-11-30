import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { McpState } from '@shared/api'
import { packProblems, slug, type Pack, type PackShortcut } from '@shared/packs'
import { BUTTON, PRIMARY_BUTTON } from './ui/Page'

interface Props {
  /** The pack being changed; null for a new one. */
  initial: Pack | null
  /** The MCP servers on this Mac, offered as a checklist. */
  mcp: McpState | null
  onSave: (pack: Pack) => Promise<unknown>
  onCancel: () => void
}

const FIELD = 'w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm focus:border-accent/60 focus:outline-none'
const LABEL = 'mb-1 block text-sm font-medium'
const HINT = 'mb-1.5 text-xs text-muted'

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)

/** Making or changing a pack. Shows what is wrong as you go, and saves only a pack that can work. */
export function PackEditor({ initial, mcp, onSave, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [instructions, setInstructions] = useState(initial?.instructions ?? '')
  const [servers, setServers] = useState<string[]>(initial?.servers ?? [])
  const [starters, setStarters] = useState((initial?.starters ?? []).join('\n'))
  const [shortcuts, setShortcuts] = useState<PackShortcut[]>(initial?.shortcuts ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pack: Pack = { id: initial?.id ?? slug(name), // an existing pack keeps its id: renaming would make a second pack
    name: name.trim(), description: description.trim(), instructions: instructions.trim(), servers, starters: lines(starters), shortcuts: shortcuts.map((shortcut) => ({ ...shortcut, name: shortcut.name.replace(/^\//, '').trim(), prompt: shortcut.prompt.trim() })) }
  const problems = packProblems(pack)
  const known = new Set(mcp?.servers.map((server) => server.id))
  const choices = [...(mcp?.servers ?? []).map(({ id, displayName }) => ({ id, label: displayName })), ...servers.filter((server) => !known.has(server)).map((server) => ({ id: server, label: `${server} (not added on this Mac yet)` }))]

  const toggle = (server: string) => setServers((now) => (now.includes(server) ? now.filter((other) => other !== server) : [...now, server]))
  const change = (index: number, patch: Partial<PackShortcut>) => setShortcuts((now) => now.map((shortcut, at) => (at === index ? { ...shortcut, ...patch } : shortcut)))

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await onSave(pack)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '') : String(failure))
      setSaving(false)
    }
  }

  return (
    <form
      aria-label={initial ? `Edit ${initial.name}` : 'New pack'}
      onSubmit={(event) => {
        event.preventDefault()
        if (!problems.length) void save()
      }}
      className="space-y-4"
    >
      <div>
        <label htmlFor="pack-name" className={LABEL}>Name</label>
        <input id="pack-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Seller Insights" className={FIELD} />
        {!initial && pack.id && <p className="mt-1 text-xs text-muted">Its id will be <code>{pack.id}</code>. It cannot be changed later.</p>}
      </div>
      <div>
        <label htmlFor="pack-description" className={LABEL}>What it is for</label>
        <input id="pack-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Seller sales, GMV and reviews." className={FIELD} />
      </div>
      <div>
        <label htmlFor="pack-instructions" className={LABEL}>Instructions</label>
        <p className={HINT}>Who it is for, what the data means, which tables to trust and which to avoid. Every chat in the pack follows this.</p>
        <textarea id="pack-instructions" value={instructions} onChange={(event) => setInstructions(event.target.value)} rows={10} className={`${FIELD} selectable resize-y font-mono text-[13px] leading-5`} />
        <p className={`mt-1 text-xs ${problems.some((problem) => problem.startsWith('The instructions are')) ? 'text-danger' : 'text-muted'}`}>{instructions.trim().length.toLocaleString()} characters</p>
      </div>

      <fieldset>
        <legend className={LABEL}>MCP servers</legend>
        <p className={HINT}>Chats in this pack get these, and other chats do not. Add servers from the MCP servers page, or share the pack and teammates get them when they start a chat.</p>
        {choices.length ? (
          <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
            {choices.map(({ id: server, label }) => (
              <li key={server}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={servers.includes(server)} onChange={() => toggle(server)} className="accent-accent" />
                  {label}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No MCP servers on this Mac yet.</p>
        )}
      </fieldset>

      <div>
        <label htmlFor="pack-starters" className={LABEL}>Starter questions</label>
        <p className={HINT}>One per line. They show on the home screen of a chat in this pack.</p>
        <textarea id="pack-starters" value={starters} onChange={(event) => setStarters(event.target.value)} rows={3} className={`${FIELD} resize-y`} />
      </div>

      <fieldset>
        <legend className={LABEL}>Shortcuts</legend>
        <p className={HINT}>Type /name in a chat to send the prompt. Use {'{input}'} where what is typed after the name goes.</p>
        <ul className="space-y-3">
          {shortcuts.map((shortcut, index) => (
            <li key={index} className="space-y-1.5 rounded-lg border border-line p-3">
              <div className="flex gap-2">
                <input aria-label={`Shortcut ${index + 1} name`} value={shortcut.name} onChange={(event) => change(index, { name: event.target.value })} placeholder="seller-snapshot" className={FIELD} />
                <input aria-label={`Shortcut ${index + 1} description`} value={shortcut.description} onChange={(event) => change(index, { description: event.target.value })} placeholder="What it does" className={FIELD} />
                <button type="button" onClick={() => setShortcuts((now) => now.filter((_, at) => at !== index))} aria-label={`Remove shortcut ${index + 1}`} className="rounded-md p-1.5 text-muted hover:bg-raised hover:text-ink">
                  <Trash2 size={15} aria-hidden />
                </button>
              </div>
              <textarea aria-label={`Shortcut ${index + 1} prompt`} value={shortcut.prompt} onChange={(event) => change(index, { prompt: event.target.value })} rows={2} placeholder="Snapshot of seller {input}: ..." className={`${FIELD} resize-y`} />
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setShortcuts((now) => [...now, { name: '', description: '', prompt: '' }])} className={`${BUTTON} mt-2`}>
          <Plus size={14} aria-hidden />
          Add a shortcut
        </button>
      </fieldset>

      {(error || (problems.length > 0 && (name || instructions))) && (
        <ul role="alert" className="space-y-0.5 text-sm text-danger">
          {(error ? [error] : problems).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={BUTTON}>Cancel</button>
        <button type="submit" disabled={saving || problems.length > 0} className={PRIMARY_BUTTON}>
          {saving ? 'Saving...' : 'Save pack'}
        </button>
      </div>
    </form>
  )
}
