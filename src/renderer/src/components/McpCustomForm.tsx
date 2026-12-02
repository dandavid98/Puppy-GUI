import { useId, useState, type FormEvent } from 'react'
import { LockKeyhole, Plus } from 'lucide-react'
import type { CustomMcpDraft, McpState } from '@shared/api'
import { readableError } from '../state/usePuppy'
import { BUTTON } from './ui/Page'

const INPUT = 'mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-accent/60 focus:outline-none'

interface Props {
  /** Another server is being added: one at a time. */
  locked: boolean
  onAdd: (draft: CustomMcpDraft) => Promise<McpState>
  onBusy: (busy: boolean) => void
}

/**
 * Adds a hosted MCP server by its address, with the key it asks for. Adding asks the server once whether it answers (with the
 * key), so a wrong address or key is told here, with the form still filled in, rather than found out in a chat later.
 */
export function McpCustomForm({ locked, onAdd, onBusy }: Props) {
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: keyof CustomMcpDraft) => String(form.get(name) ?? '')
    setChecking(true)
    setError(null)
    onBusy(true)
    onAdd({ name: field('name'), url: field('url'), key: field('key') })
      .then(() => setOpen(false)) // the form goes, and the key with it
      .catch((failure: unknown) => setError(readableError(failure)))
      .finally(() => {
        setChecking(false)
        onBusy(false)
      })
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} disabled={locked} className={BUTTON}>
        <Plus size={14} aria-hidden />
        Add your own server
      </button>
    )
  }

  return (
    <form aria-label="Add your own server" onSubmit={submit} className="space-y-3 rounded-xl border border-line p-4">
      <div>
        <label htmlFor={`${formId}-name`} className="text-sm">Name</label>
        <input id={`${formId}-name`} name="name" required autoFocus autoComplete="off" disabled={checking} placeholder="AITrace Datasets" className={INPUT} />
      </div>
      <div>
        <label htmlFor={`${formId}-url`} className="text-sm">Address</label>
        <input id={`${formId}-url`} name="url" required autoComplete="off" spellCheck={false} disabled={checking} placeholder="https://example.walmart.com/api/mcp" className={INPUT} />
        <p className="mt-1 text-xs text-muted">Starts with https://. A server on this Mac can use http://.</p>
      </div>
      <div>
        <label htmlFor={`${formId}-key`} className="text-sm">
          Key<span className="text-muted"> (optional)</span>
        </label>
        <input id={`${formId}-key`} name="key" type="password" autoComplete="off" spellCheck={false} disabled={checking} className={INPUT} />
        <p className="mt-1 flex items-start gap-1.5 text-xs text-muted">
          <LockKeyhole size={13} aria-hidden className="mt-px shrink-0" />
          Paste just the key. It is sent to this server as "Authorization: Bearer", stored encrypted on this Mac, and never shown again.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={checking || locked} className="rounded-lg bg-accent px-3.5 py-1.5 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-60">
          {checking ? 'Adding...' : 'Add server'}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={checking} className={BUTTON}>
          Cancel
        </button>
      </div>
      {checking && (
        <p role="status" className="text-xs text-muted">
          Asking the server once to check it answers.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm break-words whitespace-pre-line text-danger">
          {error}
        </p>
      )}
    </form>
  )
}
