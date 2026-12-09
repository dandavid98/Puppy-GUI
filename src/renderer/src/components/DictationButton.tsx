import { Mic } from 'lucide-react'
import type { DictationPhase } from '../state/dictation'

/** Beside the send button: click to start dictating, click again to stop. */
export function DictationButton({ phase, onClick }: { phase: DictationPhase; onClick: () => void }) {
  const on = phase !== 'idle'
  const label = on ? 'Stop dictating' : 'Dictate'
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={phase === 'stopping'}
      aria-label={label}
      title={label}
      className={`mb-1 grid size-8 shrink-0 place-items-center rounded-lg disabled:opacity-60 ${
        on ? 'bg-accent/15 text-accent ring-1 ring-accent/40' : 'text-muted hover:bg-raised hover:text-ink'
      } ${phase === 'listening' ? 'motion-safe:animate-pulse' : ''}`}
    >
      <Mic size={17} aria-hidden />
    </button>
  )
}
