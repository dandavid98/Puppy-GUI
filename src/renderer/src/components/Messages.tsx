import { useState } from 'react'
import { ArrowRightLeft, Brain, ChevronRight, CircleX, PanelRight, PawPrint, Pencil } from 'lucide-react'
import type { Reply, Sent } from '../state/edits'
import type { ThreadItem } from '../state/thread'
import { parseCanvasPrompt, type Tweak } from '../lib/rewrite'
import { AttachmentChips } from './AttachmentChips'
import { CanvasRequest, TweakChips } from './DraftTools'
import { CopyButton, Markdown } from './Markdown'
import { MessageEditor } from './MessageEditor'
import { ToolCallCard } from './ToolCallCard'
import { MESSAGE_ACTION } from './ui/chip'

/** What may be done to messages in this chat: chats only, and not while a reply is coming in. */
export interface MessageEdits {
  /** Resolves true once Code Puppy remembers the new wording. */
  editReply: (reply: Reply, text: string) => Promise<boolean>
  resend: (message: Sent, text: string) => Promise<unknown>
  openCanvas: (reply: Reply) => void
  tweak: (tweak: Tweak) => void
  /** The reply the quick tweaks show under. */
  latestReplyId?: string
}

/** Shown on hover (or keyboard focus) under a message. */
const HOVER_ACTIONS = 'flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100'

function UserMessage({ item, edits }: { item: Sent; edits?: MessageEdits }) {
  const [editing, setEditing] = useState(false)
  const request = parseCanvasPrompt(item.text)
  // Attachments cannot be sent again (only their previews are kept), and a canvas request is the canvas's to redo.
  const editable = edits && !request && item.text.trim() && !item.attachments?.length

  if (editing && edits) {
    return (
      <div className="ml-auto w-[85%]">
        <MessageEditor
          initial={item.text}
          label="Edit message"
          submitLabel="Send"
          busyLabel="Sending..."
          note="Code Puppy forgets this message and everything after it, then answers the new one."
          onCancel={() => setEditing(false)}
          onSubmit={(text) => edits.resend(item, text)}
        />
      </div>
    )
  }
  return (
    <div className="group flex flex-col items-end gap-2">
      <AttachmentChips files={item.attachments ?? []} align="end" />
      {item.text &&
        (request ? (
          <CanvasRequest request={request} />
        ) : (
          <div className="selectable max-w-[85%] rounded-2xl bg-raised px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap">{item.text}</div>
        ))}
      {editable && (
        <div className={`-mt-1 ${HOVER_ACTIONS}`}>
          <button type="button" onClick={() => setEditing(true)} aria-label="Edit message" className={MESSAGE_ACTION}>
            <Pencil size={14} aria-hidden />
            <span>Edit</span>
          </button>
        </div>
      )}
    </div>
  )
}

function AssistantMessage({ item, edits }: { item: Reply; edits?: MessageEdits }) {
  const [editing, setEditing] = useState(false)

  if (editing && edits) {
    return (
      <MessageEditor
        initial={item.text}
        label="Edit reply"
        submitLabel="Save"
        busyLabel="Saving..."
        note="Code Puppy will remember your version."
        onCancel={() => setEditing(false)}
        onSubmit={(text) => edits.editReply(item, text)}
      />
    )
  }
  return (
    <div className="group">
      <Markdown text={item.text} />
      <div className={`mt-1 ${HOVER_ACTIONS}`}>
        <CopyButton text={item.text} />
        {edits && (
          <>
            <button type="button" onClick={() => setEditing(true)} aria-label="Edit reply" className={MESSAGE_ACTION}>
              <Pencil size={14} aria-hidden />
              <span>Edit</span>
            </button>
            <button type="button" onClick={() => edits.openCanvas(item)} className={MESSAGE_ACTION}>
              <PanelRight size={14} aria-hidden />
              <span>Open in canvas</span>
            </button>
          </>
        )}
      </div>
      {edits && item.id === edits.latestReplyId && (
        <div className="mt-2">
          <TweakChips label="Change this reply" onTweak={edits.tweak} />
        </div>
      )}
    </div>
  )
}

function Thought({ text, open }: { text: string; open: boolean }) {
  return (
    <details open={open} className="group text-sm text-muted">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md py-1 hover:text-ink [&::-webkit-details-marker]:hidden">
        <Brain size={14} aria-hidden />
        Thought process
        <ChevronRight size={14} aria-hidden className="transition-transform group-open:rotate-90" />
      </summary>
      <div className="selectable mt-1 border-l-2 border-line pl-3 leading-6 whitespace-pre-wrap">{text}</div>
    </details>
  )
}

function ErrorMessage({ text }: { text: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
      <CircleX size={16} aria-hidden className="mt-0.5 shrink-0" />
      <span className="selectable">{text}</span>
    </div>
  )
}

function NoteMessage({ text }: { text: string }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-xl bg-raised px-4 py-3 text-sm text-muted">
      <ArrowRightLeft size={16} aria-hidden className="mt-0.5 shrink-0" />
      <span className="selectable">{text}</span>
    </div>
  )
}

/** Shown while a turn runs and nothing is streaming yet. */
export function Thinking() {
  return (
    <div className="flex items-center gap-2 text-sm text-muted" role="status">
      <PawPrint size={16} aria-hidden className="animate-pulse text-accent" />
      <span>Sniffing around...</span>
    </div>
  )
}

export function Message({
  item,
  showWork = false,
  edits,
}: {
  item: ThreadItem
  /** Thinking mode: thoughts and tool calls start open. */
  showWork?: boolean
  edits?: MessageEdits
}) {
  switch (item.type) {
    case 'user':
      return <UserMessage item={item} edits={edits} />
    case 'assistant':
      return <AssistantMessage item={item as Reply} edits={edits} />
    case 'thought':
      return <Thought text={item.text} open={showWork} />
    case 'error':
      return <ErrorMessage text={item.text} />
    case 'note':
      return <NoteMessage text={item.text} />
    case 'tool':
      return <ToolCallCard call={item.call} open={showWork} />
  }
}
