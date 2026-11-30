import { useEffect, useState } from 'react'
import { canvasPrompt } from '../lib/rewrite'
import type { Reply } from './edits'
import type { Thread } from './store'

interface Canvas {
  sessionId: string
  /** The draft as it stands, the user's typing included. */
  text: string
  /** The reply it shows (by id, which survives a reload): saving rewords that one. */
  sourceId: string
  /** While a canvas request runs: how many messages the chat had before it, to find the new version after. */
  waitingFrom: number | null
}

/** What the canvas asks Code Puppy for (the draft is added from the canvas itself). */
export interface CanvasAsk {
  instruction: string
  selection?: string
}

/**
 * The canvas: one draft beside its chat, which follows each new version Code Puppy writes for it. Requests
 * carry the draft as it stands, so typed changes are what Code Puppy works on; "Save to chat" rewords the
 * reply it came from, so the chat (and Code Puppy's memory) has the user's version too.
 */
export function useCanvas(thread: Thread | undefined, send: (text: string) => unknown, editReply: (thread: Thread, reply: Reply, text: string) => Promise<boolean>) {
  const [canvas, setCanvas] = useState<Canvas | null>(null)

  // A request finished: its reply is the new version (if it failed, the draft stays as it was).
  useEffect(() => {
    if (canvas?.waitingFrom == null || thread?.sessionId !== canvas.sessionId || thread.running) return
    const fresh = thread.items.slice(canvas.waitingFrom).findLast((item): item is Reply => item.type === 'assistant')
    setCanvas({ ...canvas, waitingFrom: null, ...(fresh && { text: fresh.text, sourceId: fresh.id }) })
  }, [canvas, thread])

  const open = (reply: Reply) => {
    if (thread) setCanvas({ sessionId: thread.sessionId, text: reply.text, sourceId: reply.id, waitingFrom: null })
  }
  const shown = canvas && thread?.sessionId === canvas.sessionId ? canvas : null
  if (!shown || !thread) return { open, canvas: null }

  const source = thread.items.find((item) => item.id === shown.sourceId && item.type === 'assistant') as Reply | undefined
  const waiting = shown.waitingFrom !== null
  return {
    open,
    canvas: {
      text: shown.text,
      waiting,
      /** Only while the chat is idle, and the reply it came from is still there and says something else. */
      canSave: !!source && !waiting && !thread.running && !thread.replaying && shown.text.trim() !== source.text.trim(),
      setText: (text: string) => setCanvas({ ...shown, text }),
      save: () => (source ? editReply(thread, source, shown.text) : Promise.resolve(false)),
      ask: (request: CanvasAsk) => {
        setCanvas({ ...shown, waitingFrom: thread.items.length })
        send(canvasPrompt({ ...request, draft: shown.text }))
      },
      close: () => setCanvas(null),
    },
  }
}
