import { describe, expect, it } from 'vitest'
import type { Attachment } from '@shared/api'
import { missingFiles, missingMessage } from './attachedFiles'

const file = (name: string, path = `/Users/me/${name}`): Attachment => ({ kind: 'file', name, mimeType: '', path, size: 1 })
const there = (...paths: string[]) => (path: string) => paths.includes(path)

describe('missingFiles: files that were moved or deleted between attaching and sending', () => {
  it('finds none when everything is still there', () => {
    expect(missingFiles([file('a.xlsx'), file('b.pptx')], there('/Users/me/a.xlsx', '/Users/me/b.pptx'))).toEqual([])
  })

  it('names the ones that are gone', () => {
    expect(missingFiles([file('a.xlsx'), file('b.pptx')], there('/Users/me/a.xlsx'))).toEqual(['b.pptx'])
    expect(missingFiles([file('a.xlsx'), file('b.pptx')], there())).toEqual(['a.xlsx', 'b.pptx'])
  })

  it('looks only at files kept where they are: pasted text and images are with the message already', () => {
    const inline: Attachment[] = [
      { kind: 'text', name: 'n.txt', mimeType: 'text/plain', text: 'x' },
      { kind: 'image', name: 'i.png', mimeType: 'image/png', data: 'AAAA' },
    ]
    expect(missingFiles(inline, () => false)).toEqual([])
  })

  it('does not throw on a path that is not text', () => {
    const odd = { kind: 'file', name: 'x.xlsx', mimeType: '', path: undefined, size: 1 } as unknown as Attachment
    expect(missingFiles([odd], () => true)).toEqual(['x.xlsx'])
  })
})

describe('missingMessage', () => {
  it('says what is gone and what to do', () => {
    expect(missingMessage(['Q3 sales.xlsx'])).toBe("Q3 sales.xlsx can't be found any more: it was moved or deleted. Attach it again.")
  })

  it('lists more than one the way a person would', () => {
    expect(missingMessage(['a.xlsx', 'b.pptx'])).toContain('a.xlsx and b.pptx can\'t be found')
    expect(missingMessage(['a', 'b', 'c'])).toContain('a, b and c can\'t be found')
  })
})
