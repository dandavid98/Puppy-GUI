import { useRef, useState } from 'react'
import { ArrowUp, PanelRight, PawPrint, X } from 'lucide-react'
import type { CanvasAsk } from '../state/canvas'
import { TweakChips } from './DraftTools'
import { CopyButton } from './Markdown'
import { PRIMARY_BUTTON } from './ui/Page'

interface Props {
  text: string
  /** A request is running: the draft is Code Puppy's until its new version arrives. */
  waiting: boolean
  canSave: boolean
  onChange: (text: string) => void
  onSave: () => Promise<unknown>
  onAsk: (request: CanvasAsk) => void
  onClose: () => void
}

const HEADER_BUTTON = 'rounded-md p-1.5 text-muted hover:bg-raised hover:text-ink'

/**
 * A draft beside the chat, to work on like a document: type in it, select a part and ask for a change to just
 * that, or use the quick changes. Each new version Code Puppy writes replaces the draft.
 */
export function CanvasPanel({ text, waiting, canSave, onChange, onSave, onAsk, onClose }: Props) {
  const editor = useRef<HTMLTextAreaElement>(null)
  const [selection, setSelection] = useState('')
  const [ask, setAsk] = useState('')
  const [saving, setSaving] = useState(false)

  // A textarea keeps its selection while the ask box has focus, but stops showing it: so it is quoted below.
  const readSelection = () => {
    const box = editor.current
    if (box) setSelection(box.value.slice(box.selectionStart, box.selectionEnd))
  }
  const request = (instruction: string) => {
    onAsk({ instruction, ...(selection.trim() && { selection }) })
    setAsk('')
    setSelection('')
  }
  const save = async () => {
    setSaving(true)
    try {
      await onSave()
    } finally {
      setSaving(false)
    }
  }

  return (
    <aside aria-label="Canvas" className="flex w-[50%] min-w-96 shrink-0 flex-col border-l border-line bg-surface">
      <header className="drag flex h-12 shrink-0 items-center gap-1.5 border-b border-line pr-2 pl-4">
        <PanelRight size={15} aria-hidden className="text-muted" />
        <h2 className="flex-1 text-sm font-medium">Canvas</h2>
        {canSave && (
          <button type="button" onClick={() => void save()} disabled={saving} title="Put your version in the chat, so Code Puppy remembers it" className={`${PRIMARY_BUTTON} py-1 text-xs`}>
            {saving ? 'Saving...' : 'Save to chat'}
          </button>
        )}
        <CopyButton text={text} />
        <button type="button" onClick={onClose} aria-label="Close canvas" className={HEADER_BUTTON}>
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <textarea
          ref={editor}
          aria-label="Draft"
          value={text}
          readOnly={waiting}
          onChange={(event) => onChange(event.target.value)}
          onSelect={readSelection}
          className={`selectable size-full resize-none bg-transparent px-8 py-6 text-[15px] leading-7 outline-none ${waiting ? 'text-muted' : ''}`}
        />
        {waiting && (
          <p role="status" className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted shadow-sm">
            <PawPrint size={14} aria-hidden className="animate-pulse text-accent" />
            Puppy is rewriting...
          </p>
        )}
      </div>
      <footer className="shrink-0 space-y-2.5 border-t border-line p-3">
        {selection.trim() && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="min-w-0 flex-1 truncate">Selected: “{selection.trim()}”</span>
            <button type="button" onClick={() => setSelection('')} aria-label="Forget the selection" className="rounded p-0.5 hover:bg-raised hover:text-ink">
              <X size={12} aria-hidden />
            </button>
          </div>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (ask.trim()) request(ask)
          }}
          className="flex items-center gap-2"
        >
          <input
            aria-label="Ask Puppy to change the draft"
            placeholder={selection.trim() ? 'Change the selected part...' : 'Ask Puppy to change the draft...'}
            value={ask}
            disabled={waiting}
            onChange={(event) => setAsk(event.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm focus:border-accent/60 focus:outline-none disabled:opacity-60"
          />
          <button type="submit" disabled={waiting || !ask.trim()} aria-label="Ask Puppy" className={`${PRIMARY_BUTTON} px-2`}>
            <ArrowUp size={15} aria-hidden />
          </button>
        </form>
        <TweakChips label="Change the draft" disabled={waiting} onTweak={(tweak) => request(tweak.instruction)} />
      </footer>
    </aside>
  )
}
