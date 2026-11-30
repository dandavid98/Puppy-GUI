import { useState } from 'react'
import { BUTTON, PRIMARY_BUTTON } from './ui/Page'

interface Props {
  initial: string
  /** Names the box for screen readers: "Edit reply". */
  label: string
  submitLabel: string
  busyLabel: string
  /** What submitting will do, said under the box. */
  note?: string
  onCancel: () => void
  /** Resolves once done; the editor stays open (busy) until then. */
  onSubmit: (text: string) => Promise<unknown>
}

/** A message being edited in place: grows with its text, Esc cancels, Cmd/Ctrl+Enter submits. */
export function MessageEditor({ initial, label, submitLabel, busyLabel, note, onCancel, onSubmit }: Props) {
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const ready = text.trim().length > 0 && text !== initial && !busy

  const submit = async () => {
    if (!ready) return
    setBusy(true)
    try {
      await onSubmit(text)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="w-full rounded-2xl border border-line bg-surface p-3">
      <textarea
        aria-label={label}
        value={text}
        autoFocus
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onCancel()
          } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void submit()
          }
        }}
        className="selectable field-sizing-content max-h-[60vh] min-h-12 w-full resize-none bg-transparent text-[15px] leading-6 outline-none"
      />
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        {note && <p className="mr-auto text-xs text-muted">{note}</p>}
        <button type="button" onClick={onCancel} disabled={busy} className={BUTTON}>
          Cancel
        </button>
        <button type="button" onClick={() => void submit()} disabled={!ready} className={PRIMARY_BUTTON}>
          {busy ? busyLabel : submitLabel}
        </button>
      </div>
    </div>
  )
}
