/** Quick changes to a draft, offered under the latest reply and in the canvas. */
export const TWEAKS = [
  { id: 'shorter', label: 'Shorter', instruction: 'Make it shorter, keeping what matters.' },
  { id: 'longer', label: 'Longer', instruction: 'Make it longer and more detailed.' },
  { id: 'formal', label: 'More formal', instruction: 'Make it more formal and professional.' },
  { id: 'friendly', label: 'Friendlier', instruction: 'Make it friendlier and warmer.' },
  { id: 'polish', label: 'Polish', instruction: 'Polish it: fix grammar, spelling and flow without changing the meaning.' },
] as const

export type Tweak = (typeof TWEAKS)[number]

/** A tweak of the latest reply, sent as an ordinary message. */
export const tweakPrompt = (tweak: Tweak) => `${tweak.instruction} Reply with only the new version.`

const ONLY_THE_DRAFT = 'Reply with only the full updated draft: no introduction, no notes.'
const ONLY_THE_SELECTION = 'Only change this part of the draft and keep the rest exactly as it is:'

/** What the canvas asks for: an instruction, the draft as it stands now (with the user's own edits), and maybe a part of it. */
export interface CanvasRequest {
  instruction: string
  draft: string
  selection?: string
}

/**
 * The message a canvas request sends. The draft travels with it, so Code Puppy works on what the user sees,
 * typed changes included. The tags let the chat show it compactly (see parseCanvasPrompt).
 */
export function canvasPrompt({ instruction, draft, selection }: CanvasRequest): string {
  const part = selection?.trim() ? `\n\n${ONLY_THE_SELECTION}\n<selection>\n${selection}\n</selection>` : ''
  return `${instruction.trim()}${part}\n\n<draft>\n${draft}\n</draft>\n\n${ONLY_THE_DRAFT}`
}

const CANVAS = /^([\s\S]*?)(?:\n\n[^\n]*\n<selection>\n([\s\S]*?)\n<\/selection>)?\n\n<draft>\n([\s\S]*)\n<\/draft>\n\n[^\n]*$/

/** A canvas request, read back from a sent message (live or replayed); null for anything else. */
export function parseCanvasPrompt(text: string): CanvasRequest | null {
  const found = CANVAS.exec(text.trim())
  if (!found) return null
  const [, instruction, selection, draft] = found
  return { instruction: instruction.trim(), draft, ...(selection === undefined ? {} : { selection }) }
}
