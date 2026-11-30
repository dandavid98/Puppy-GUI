import { Briefcase, Expand, FileText, Shrink, Smile, Sparkles, type LucideIcon } from 'lucide-react'
import { TWEAKS, type CanvasRequest as Request, type Tweak } from '../lib/rewrite'
import { CHIP, CHIP_ICON } from './ui/chip'

const ICONS: Record<Tweak['id'], LucideIcon> = { shorter: Shrink, longer: Expand, formal: Briefcase, friendly: Smile, polish: Sparkles }

/** Shorter, Longer, More formal, Friendlier, Polish: under the latest reply and in the canvas. */
export function TweakChips({ label, disabled = false, onTweak }: { label: string; disabled?: boolean; onTweak: (tweak: Tweak) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {TWEAKS.map((tweak) => {
        const Icon = ICONS[tweak.id]
        return (
          <button key={tweak.id} type="button" disabled={disabled} onClick={() => onTweak(tweak)} className={`${CHIP} disabled:pointer-events-none disabled:opacity-50`}>
            <Icon size={CHIP_ICON} aria-hidden />
            {tweak.label}
          </button>
        )
      })}
    </div>
  )
}

const wordsIn = (text: string) => text.trim().split(/\s+/).filter(Boolean).length

/** A canvas request as the chat shows it: what was asked, the part it was about, and the draft folded away. */
export function CanvasRequest({ request }: { request: Request }) {
  return (
    <div className="selectable max-w-[85%] space-y-2 rounded-2xl bg-raised px-4 py-2.5 text-[15px] leading-6">
      <p className="whitespace-pre-wrap">{request.instruction}</p>
      {request.selection && <blockquote className="line-clamp-3 border-l-2 border-accent/60 pl-2 text-sm text-muted whitespace-pre-wrap">{request.selection}</blockquote>}
      <details className="group text-xs text-muted">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 hover:text-ink [&::-webkit-details-marker]:hidden">
          <FileText size={13} aria-hidden />
          Canvas draft · {wordsIn(request.draft)} words
        </summary>
        <div className="mt-1.5 text-sm whitespace-pre-wrap">{request.draft}</div>
      </details>
    </div>
  )
}
