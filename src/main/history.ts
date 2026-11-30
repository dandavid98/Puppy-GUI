import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { HistoryEdit, HistoryTarget } from '@shared/api'
import { sameText } from '@shared/sameText'
import { acpSessionDir, safeName } from './acp/sessionStore'

/**
 * Editing a chat's past, for real: Code Puppy keeps each ACP chat's memory as pydantic-ai messages in
 * `<session>.json` (a versioned envelope, see code_puppy/session_storage.py) and saves it only when a
 * turn ends. While a chat is idle we may rewrite that file; loading the session again then gives Code
 * Puppy a fresh agent with the edited memory, and its replay redraws the chat. Nothing is ever guessed:
 * a message that cannot be matched exactly leaves the file untouched.
 */

export interface Part {
  part_kind?: string
  content?: unknown
  [key: string]: unknown
}
export interface Message {
  kind?: string
  parts?: Part[]
  [key: string]: unknown
}
interface Envelope {
  format?: unknown
  messages?: unknown
  [key: string]: unknown
}

/** The envelope versions this understands; a newer Code Puppy format is left alone. */
const KNOWN_FORMATS = new Set([2])

type Kind = 'user' | 'assistant' | 'thought' | 'tool'

/** What Code Puppy's replay shows for each part (plugins/acp/replay.py); system prompts and tool returns show nothing. */
const SHOWN_AS: Record<string, Kind> = { 'user-prompt': 'user', text: 'assistant', thinking: 'thought', 'tool-call': 'tool' }

/** One message on screen, made of these parts of the history. */
export interface Segment {
  kind: Kind
  text: string
  parts: { message: number; part: number }[]
}

/** Replay's `_text_of`: a string, or the strings of a multimodal list (images dropped), trimmed. */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .filter((item): item is string => typeof item === 'string' && item.length > 0)
      .join('\n')
      .trim()
  }
  return ''
}

/**
 * The chat as the window draws it after a replay: parts in order, consecutive text of the same kind
 * run together into one message (as the window's appendText does), every tool call its own.
 */
export function segments(messages: Message[]): Segment[] {
  const found: Segment[] = []
  messages.forEach((message, messageIndex) => {
    message.parts?.forEach((part, partIndex) => {
      const kind = SHOWN_AS[part.part_kind ?? '']
      if (!kind) return
      const where = { message: messageIndex, part: partIndex }
      if (kind === 'tool') return void found.push({ kind, text: '', parts: [where] })
      const text = textOf(part.content)
      if (!text) return // replay skips empty text, so the window never sees it
      const last = found.at(-1)
      if (last?.kind === kind) {
        last.text += text
        last.parts.push(where)
      } else {
        found.push({ kind, text, parts: [where] })
      }
    })
  })
  return found
}

/**
 * Does this history message say what the window shows? Replies must match (whitespace aside, see sameText).
 * A user message may also carry attached text files in front of what was typed: Code Puppy splices them in
 * above the question, separated by a blank line.
 */
function says(segment: Segment, target: HistoryTarget): boolean {
  if (sameText(segment.text, target.text)) return true
  const typed = target.text.trim()
  return target.kind === 'user' && typed.length > 0 && segment.text.endsWith(`\n${typed}`)
}

/** The history message a window message stands for: the nth (from 0) of its kind saying the same thing. */
export function locate(messages: Message[], target: HistoryTarget): Segment {
  const matches = segments(messages).filter((segment) => segment.kind === target.kind && says(segment, target))
  const found = matches[target.occurrence]
  if (!found) throw new Error("Puppy couldn't find that message in Code Puppy's memory of this chat, so nothing was changed.")
  return found
}

/** Drop the given parts, then any message they leave empty. */
function withoutParts(messages: Message[], drop: Segment['parts']): Message[] {
  const dropped = new Set(drop.map(({ message, part }) => `${message}:${part}`))
  return messages.flatMap((message, messageIndex) => {
    const parts = message.parts?.filter((_part, partIndex) => !dropped.has(`${messageIndex}:${partIndex}`))
    if (parts && parts.length === 0 && message.parts?.length) return []
    return [{ ...message, parts }]
  })
}

/** A reply says something else now: its first part holds the new text, the rest of it goes. */
export function replaceReply(messages: Message[], target: HistoryTarget, text: string): Message[] {
  const reply = locate(messages, { ...target, kind: 'assistant' })
  const [first, ...rest] = reply.parts
  const edited = messages.map((message, messageIndex) =>
    messageIndex === first.message ? { ...message, parts: message.parts?.map((part, partIndex) => (partIndex === first.part ? { ...part, content: text } : part)) } : message,
  )
  return withoutParts(edited, rest)
}

/**
 * Forget one of the user's messages and everything after it, so it can be asked again. Anything sharing its
 * request from before it (the system prompt, on some Code Puppy versions) stays.
 */
export function cutFrom(messages: Message[], target: HistoryTarget): Message[] {
  const asked = locate(messages, { ...target, kind: 'user' })
  const { message, part } = asked.parts[0]
  const before = messages[message].parts?.slice(0, part) ?? []
  return [...messages.slice(0, message), ...(before.length ? [{ ...messages[message], parts: before }] : [])]
}

export function applyEdit(messages: Message[], edit: HistoryEdit): Message[] {
  return edit.type === 'replaceReply' ? replaceReply(messages, edit.target, edit.text) : cutFrom(messages, edit.target)
}

function isTarget(value: unknown): value is HistoryTarget {
  const target = value as HistoryTarget | null
  return (
    typeof target === 'object' &&
    target !== null &&
    (target.kind === 'user' || target.kind === 'assistant') &&
    typeof target.text === 'string' &&
    Number.isInteger(target.occurrence) &&
    target.occurrence >= 0
  )
}

/** The window's request, checked: it crosses from the renderer. */
export function isHistoryEdit(value: unknown): value is HistoryEdit {
  const edit = value as HistoryEdit | null
  if (typeof edit !== 'object' || edit === null || !isTarget(edit.target)) return false
  if (edit.type === 'replaceReply') return typeof edit.text === 'string' && edit.text.trim().length > 0
  return edit.type === 'cutFrom'
}

/** Rewrite a chat's saved history in place (atomically). Throws, changing nothing, if it cannot be done exactly. */
export function editSavedHistory(sessionId: string, edit: HistoryEdit, dir: string = acpSessionDir()): void {
  const file = join(dir, `${safeName(sessionId)}.json`)
  let envelope: Envelope
  try {
    envelope = JSON.parse(readFileSync(file, 'utf8')) as Envelope
  } catch {
    throw new Error("Puppy couldn't read Code Puppy's memory of this chat, so nothing was changed.")
  }
  if (!KNOWN_FORMATS.has(envelope.format as number) || !Array.isArray(envelope.messages)) {
    throw new Error("This chat was saved by a Code Puppy version Puppy can't edit yet, so nothing was changed.")
  }
  const messages = applyEdit(envelope.messages as Message[], edit)
  const temporary = `${file}.puppy-edit`
  writeFileSync(temporary, JSON.stringify({ ...envelope, messages }, null, 2))
  renameSync(temporary, file)
}
