import { describe, expect, it } from 'vitest'
import {
  classify,
  encodingAttempts,
  fitWithin,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_EDGE,
  MAX_TEXT_BYTES,
  needsShrinking,
  readAttachment,
  SEND_IMAGE_BYTES,
  shrinkNote,
  withExtensionFor,
} from './attachments'

const MB = 1024 * 1024

describe('classify', () => {
  it('accepts images well past the old 5 MB limit, because big ones are shrunk before sending', () => {
    expect(classify('shot.png', 'image/png', 1000)).toEqual({ kind: 'image' })
    expect(classify('retina.png', 'image/png', 12 * MB)).toEqual({ kind: 'image' })
    expect(classify('edge.png', 'image/png', MAX_IMAGE_BYTES)).toEqual({ kind: 'image' })
  })

  it('still refuses absurdly large images, in plain words', () => {
    expect(classify('huge.jpg', 'image/jpeg', MAX_IMAGE_BYTES + 1)).toEqual({ error: 'huge.jpg is over 30 MB.' })
  })

  it('accepts text and code by mime type or extension', () => {
    expect(classify('notes.txt', 'text/plain', 10)).toEqual({ kind: 'text' })
    expect(classify('app.tsx', '', 10)).toEqual({ kind: 'text' })
    expect(classify('data.json', 'application/json', 10)).toEqual({ kind: 'text' })
  })

  it('leaves anything else to be opened from where it is: a workbook, a deck, a PDF, an archive, a type nobody has heard of', () => {
    expect(classify('report.pdf', 'application/pdf', 10)).toEqual({ kind: 'file' })
    expect(classify('Q3.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 2 * MB)).toEqual({ kind: 'file' })
    expect(classify('deck.pptx', '', 300 * MB)).toEqual({ kind: 'file' }) // nothing is read in, so size is no limit
    expect(classify('bundle.zip', 'application/zip', 10)).toEqual({ kind: 'file' })
    expect(classify('mystery.xyz', '', 0)).toEqual({ kind: 'file' })
    expect(classify('photo.heic', 'image/heic', 10)).toEqual({ kind: 'file' }) // an image type the model cannot be sent
  })

  it('opens a text file too big to paste in from where it is, rather than turning it away', () => {
    expect(classify('huge.log', 'text/plain', MAX_TEXT_BYTES + 1)).toEqual({ kind: 'file' })
    expect(classify('big.csv', 'text/csv', 40 * MB)).toEqual({ kind: 'file' })
  })
})

describe('readAttachment', () => {
  const sheet = () => new File([new Uint8Array(2048)], 'Q3 sales.xlsx', { type: 'application/vnd.ms-excel' })

  it('keeps a workbook where it is: its place on this Mac, its name, type and size, and none of its contents', async () => {
    const { attachment, note } = await readAttachment(sheet(), () => '/Users/me/Documents/Q3 sales.xlsx')
    expect(attachment).toEqual({ kind: 'file', name: 'Q3 sales.xlsx', mimeType: 'application/vnd.ms-excel', path: '/Users/me/Documents/Q3 sales.xlsx', size: 2048 })
    expect(note).toBeUndefined()
  })

  it('asks the file where it lives, not the other way round (a file knows its place only to the app)', async () => {
    const asked: File[] = []
    const file = sheet()
    await readAttachment(file, (given) => (asked.push(given), '/x/y.xlsx'))
    expect(asked).toEqual([file])
  })

  it('still reads a small text file in, and does not need to know where it is', async () => {
    const file = new File(['a,b\n1,2'], 'tiny.csv', { type: 'text/csv' })
    const { attachment } = await readAttachment(file, () => '')
    expect(attachment).toEqual({ kind: 'text', name: 'tiny.csv', mimeType: 'text/csv', text: 'a,b\n1,2' })
  })

  it('opens a big text file from where it is', async () => {
    const big = new File([new Uint8Array(MAX_TEXT_BYTES + 1)], 'huge.log', { type: 'text/plain' })
    const { attachment } = await readAttachment(big, () => '/var/log/huge.log')
    expect(attachment).toMatchObject({ kind: 'file', name: 'huge.log', path: '/var/log/huge.log', size: MAX_TEXT_BYTES + 1 })
  })

  it('says so in plain words when it cannot tell where a file is (a pasted one has no place)', async () => {
    await expect(readAttachment(sheet(), () => '')).rejects.toThrow(/Q3 sales\.xlsx.*where it is.*drag it in|paperclip/i)
  })

  it('still refuses an image too big to shrink', async () => {
    const huge = { name: 'huge.jpg', type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 } as File
    await expect(readAttachment(huge, () => '/x')).rejects.toThrow('huge.jpg is over 30 MB.')
  })
})

describe('needsShrinking', () => {
  it('leaves images that already fit alone, byte for byte', () => {
    expect(needsShrinking({ type: 'image/png', size: 1000 })).toBe(false)
    expect(needsShrinking({ type: 'image/png', size: SEND_IMAGE_BYTES })).toBe(false)
  })

  it('shrinks images over the send limit, up to the most we accept', () => {
    expect(needsShrinking({ type: 'image/png', size: SEND_IMAGE_BYTES + 1 })).toBe(true)
    expect(needsShrinking({ type: 'image/jpeg', size: MAX_IMAGE_BYTES })).toBe(true)
    expect(needsShrinking({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 })).toBe(false) // refused outright instead
  })

  it('never applies to text', () => {
    expect(needsShrinking({ type: 'text/plain', size: 10 * MB })).toBe(false)
  })

  it('keeps the send limit safely under the 5 MB the model allows, even after base64 adds a third', () => {
    expect(SEND_IMAGE_BYTES * (4 / 3)).toBeLessThan(5 * MB)
  })
})

describe('fitWithin', () => {
  it('scales the longer side down, keeping the shape', () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3000, 6000, 2000)).toEqual({ width: 1000, height: 2000 })
  })

  it('never enlarges, and never collapses to nothing', () => {
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(10_000, 1, 100)).toEqual({ width: 100, height: 1 })
  })
})

describe('encodingAttempts', () => {
  it('tries lossless PNG first for screenshots and diagrams, then JPEG getting smaller', () => {
    const attempts = encodingAttempts('image/png')
    expect(attempts[0]).toEqual({ maxEdge: MAX_IMAGE_EDGE, type: 'image/png' })
    const jpegs = attempts.filter((attempt) => attempt.type === 'image/jpeg')
    expect(jpegs.length).toBeGreaterThan(2)
    for (let i = 1; i < jpegs.length; i++) {
      const [before, after] = [jpegs[i - 1], jpegs[i]]
      expect(after.maxEdge <= before.maxEdge && after.quality! <= before.quality!).toBe(true) // each step is no bigger than the last
    }
  })

  it('goes straight to JPEG for a JPEG (re-encoding it as PNG would only make it bigger)', () => {
    expect(encodingAttempts('image/jpeg').every((attempt) => attempt.type === 'image/jpeg')).toBe(true)
  })

  it('always has a last resort small enough to succeed on anything reasonable', () => {
    const last = encodingAttempts('image/png').at(-1)!
    expect(last.maxEdge).toBeLessThanOrEqual(768)
  })
})

describe('naming and wording', () => {
  it('renames to match the new format, so the name never lies', () => {
    expect(withExtensionFor('shot.png', 'image/jpeg')).toBe('shot.jpg')
    expect(withExtensionFor('Screen Shot 2026.11.24.png', 'image/jpeg')).toBe('Screen Shot 2026.11.24.jpg')
    expect(withExtensionFor('photo.webp', 'image/png')).toBe('photo.png')
    expect(withExtensionFor('pasted', 'image/jpeg')).toBe('pasted.jpg')
  })

  it('tells the user what happened', () => {
    expect(shrinkNote('shot.png', 12.34 * MB, 1.8 * MB)).toBe('shot.png was shrunk to fit (12.3 MB to 1.8 MB).')
  })
})
