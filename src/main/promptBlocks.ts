import type { ContentBlock } from '@agentclientprotocol/sdk'
import type { Attachment } from '@shared/api'
import { fileLabel, formatSize } from '@shared/fileKinds'

/** Used when the user sends only attachments: the agent still needs a question. */
export const ATTACHMENTS_ONLY = 'Please take a look at the attached files.'

type KeptFile = Extract<Attachment, { kind: 'file' }>

/** A path or name on one line: one with a line break in it must not be able to add lines to what the model is told. */
const oneLine = (text: string) => String(text).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim()

/**
 * Code Puppy can only be sent text and images (a workbook or a deck reaches it as a note that says "binary resource"), so a file
 * that is neither is not sent: the model is told where it is, and opens it as it would in the terminal.
 */
function whereTheyAre(files: KeptFile[]): ContentBlock {
  const lines = files.map((file) => `- ${oneLine(file.path)} (${fileLabel(file.name)}, ${formatSize(file.size)})`)
  return { type: 'text', text: `Attached files, on the user's Mac and not pasted here (open them from disk with your tools):\n${lines.join('\n')}` }
}

/**
 * A message as ACP content blocks: attachments first (images as image blocks, text files as embedded resources Code Puppy
 * wraps in <context>, then a note of where the other files are), then the text. The text stays last: editing a message finds it by it.
 */
export function promptBlocks(text: string, attachments: Attachment[] = []): ContentBlock[] {
  const inline = attachments.flatMap((file): ContentBlock[] => {
    if (file.kind === 'file') return []
    return [
      file.kind === 'image'
        ? { type: 'image', data: file.data, mimeType: file.mimeType }
        : { type: 'resource', resource: { uri: `file:///${encodeURIComponent(file.name)}`, mimeType: file.mimeType, text: file.text } },
    ]
  })
  const kept = attachments.filter((file): file is KeptFile => file.kind === 'file')
  const question = text.trim() || (attachments.length ? ATTACHMENTS_ONLY : '')
  return [...inline, ...(kept.length ? [whereTheyAre(kept)] : []), { type: 'text', text: question }]
}
