import { existsSync } from 'node:fs'
import type { Attachment } from '@shared/api'

/**
 * Files kept where they are are not sent with the message, so they can be gone by the time it is: moved, renamed or deleted since
 * they were dropped in. The names of those, so the person hears it at once rather than from Code Puppy failing to find them.
 */
export function missingFiles(attachments: readonly Attachment[], exists: (path: string) => boolean = existsSync): string[] {
  return attachments.flatMap((file) => (file.kind === 'file' && !(typeof file.path === 'string' && file.path && exists(file.path)) ? [file.name] : []))
}

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

export function missingMessage(names: string[]): string {
  return `${list(names)} can't be found any more: it was moved or deleted. Attach ${names.length === 1 ? 'it' : 'them'} again.`
}
