import { describe, expect, it } from 'vitest'
import { fileLabel, formatSize } from './fileKinds'

describe('fileLabel: what sort of file this is, in words', () => {
  it.each([
    ['Q3 sales.xlsx', 'Excel workbook'],
    ['old.xls', 'Excel workbook'],
    ['macros.xlsm', 'Excel workbook'],
    ['deck.pptx', 'PowerPoint presentation'],
    ['old.ppt', 'PowerPoint presentation'],
    ['memo.docx', 'Word document'],
    ['old.doc', 'Word document'],
    ['report.pdf', 'PDF'],
    ['bundle.zip', 'zip archive'],
    ['data.parquet', 'Parquet data file'],
    ['analysis.ipynb', 'Jupyter notebook'],
  ])('%s is a %s', (name, label) => {
    expect(fileLabel(name)).toBe(label)
  })

  it('goes by the ending, whatever its case, and the last dot of a name', () => {
    expect(fileLabel('REPORT.PDF')).toBe('PDF')
    expect(fileLabel('v2.final.XLSX')).toBe('Excel workbook')
  })

  it('names the ending of a file it does not know, and says plain "file" when there is none', () => {
    expect(fileLabel('photo.heic')).toBe('HEIC file')
    expect(fileLabel('Makefile')).toBe('file')
    expect(fileLabel('trailing.')).toBe('file')
    expect(fileLabel('')).toBe('file')
  })
})

describe('formatSize: a size a person can read', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [340 * 1024, '340 KB'],
    [1_258_291, '1.2 MB'],
    [25 * 1024 * 1024, '25 MB'],
    [150 * 1024 * 1024, '150 MB'],
    [3.5 * 1024 ** 3, '3.5 GB'],
  ])('%s bytes reads %s', (bytes, text) => {
    expect(formatSize(bytes)).toBe(text)
  })

  it('does not break on a size that makes no sense', () => {
    expect(formatSize(-5)).toBe('0 B')
    expect(formatSize(Number.NaN)).toBe('0 B')
  })
})
