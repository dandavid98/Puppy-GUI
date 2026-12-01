import type { ChatMark } from '../state/chatMarks'

/**
 * Beside a chat in the sidebar: three dots floating while it works, one steady dot once it has finished a reply nobody saw.
 * Both in the accent colour, so they are not mistaken for the grey "..." options button beside them. (A dot or three dots, never colour
 * alone; the dots hold still for people who ask for reduced motion.)
 */
export function ChatMarker({ mark }: { mark: ChatMark }) {
  if (mark === 'done') return <span aria-hidden data-mark="done" className="block size-2 shrink-0 rounded-full bg-accent" />
  return (
    <span aria-hidden data-mark="working" className="flex shrink-0 items-center gap-0.5">
      {[0, 1, 2].map((dot) => (
        <span key={dot} className="size-1 rounded-full bg-accent opacity-70 motion-safe:animate-dot-float" style={{ animationDelay: `${dot * 0.2}s` }} />
      ))}
    </span>
  )
}

/** What a screen reader hears after the chat's title. */
export const MARK_SPOKEN: Record<ChatMark, string> = { working: 'working', done: 'finished, not opened yet' }
