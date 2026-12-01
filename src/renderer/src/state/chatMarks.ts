import type { Thread } from './store'

/** What the sidebar shows beside a chat: it is working on a reply, or it finished one nobody saw. */
export type ChatMark = 'working' | 'done'

/** Working wins over done: a chat that is answering again is working. Everything else has no mark. */
export function chatMarks(threads: Record<string, Pick<Thread, 'running'>>, unread: readonly string[]): Record<string, ChatMark> {
  const marks: Record<string, ChatMark> = {}
  for (const id of unread) marks[id] = 'done'
  for (const [id, thread] of Object.entries(threads)) if (thread.running) marks[id] = 'working'
  return marks
}
