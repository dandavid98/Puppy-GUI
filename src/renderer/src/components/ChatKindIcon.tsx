import { Bot, CodeXml, MessagesSquare, Package, type LucideIcon } from 'lucide-react'
import type { ChatKind } from '../lib/chatKind'

/** One icon for each kind of conversation: the sidebar's pages use these too, so a row looks like the page it came from. */
export const KIND_ICON: Record<ChatKind, LucideIcon> = { chat: MessagesSquare, pack: Package, agent: Bot, code: CodeXml }

const SPOKEN: Record<ChatKind, string> = { chat: 'Chat', pack: 'Pack chat', agent: 'Agent chat', code: 'Code session' }

/** Shown before a conversation's title: seen as an icon (with its name on hover), heard as its name. */
export function ChatKindIcon({ kind }: { kind: ChatKind }) {
  const Icon = KIND_ICON[kind]
  return (
    <>
      <span title={SPOKEN[kind]} className="flex shrink-0 text-muted">
        <Icon size={13} aria-hidden />
      </span>
      <span className="sr-only">{SPOKEN[kind]}: </span>
    </>
  )
}
