import type { HistoryTarget } from '@shared/api'
import { sameText } from '@shared/sameText'
import type { ThreadItem } from './thread'

/** A reply of Code Puppy's. (Spelt out: 'assistant' shares its ThreadItem variant with thought/error/note, so Extract would drop it.) */
export type Reply = { type: 'assistant'; id: string; text: string }
type Editable = Extract<ThreadItem, { type: 'user' }> | Reply

/**
 * How Code Puppy's memory will know this message: its kind, what it says, and how many earlier messages of
 * the kind say the same (so "Shorter" sent twice are told apart).
 */
export function targetOf(items: ThreadItem[], item: Editable): HistoryTarget {
  const before = items.slice(0, items.indexOf(item))
  const occurrence = before.filter((other) => other.type === item.type && sameText(other.text, item.text)).length
  return { kind: item.type, text: item.text, occurrence }
}

/** The reply the quick tweaks work on: the chat's last message, if it is Code Puppy's. */
export function latestReply(items: ThreadItem[]): Reply | undefined {
  const last = items.findLast((item) => item.type !== 'thought' && item.type !== 'note')
  return last?.type === 'assistant' ? (last as Reply) : undefined
}
