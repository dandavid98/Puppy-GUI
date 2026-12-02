import type { SessionSummary } from '@shared/api'

/** What a conversation is, by where it began: the same four things the sidebar's own tabs and pages are called. */
export type ChatKind = 'chat' | 'pack' | 'agent' | 'code'

/** A code session is code; otherwise a pack decides (it shapes the chat), then an agent's card, else a plain chat. */
export function chatKind(session: Pick<SessionSummary, 'kind' | 'packId' | 'agent'>): ChatKind {
  if (session.kind === 'code') return 'code'
  if (session.packId) return 'pack'
  if (session.agent) return 'agent'
  return 'chat'
}
