/** What a file is, in words, from the ending of its name: the model is told it, and so is the person looking at the chip. */
const LABELS = new Map<string, string>([
  ...['xlsx', 'xlsm', 'xlsb', 'xls'].map((ext): [string, string] => [ext, 'Excel workbook']),
  ...['pptx', 'pptm', 'ppt'].map((ext): [string, string] => [ext, 'PowerPoint presentation']),
  ...['docx', 'docm', 'doc'].map((ext): [string, string] => [ext, 'Word document']),
  ['pdf', 'PDF'],
  ['zip', 'zip archive'],
  ['parquet', 'Parquet data file'],
  ['ipynb', 'Jupyter notebook'],
])

export function fileLabel(name: string): string {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).trim().toLowerCase() : ''
  if (!ext) return 'file'
  return LABELS.get(ext) ?? `${ext.toUpperCase()} file`
}

/** A size a person can read: 512 B, 340 KB, 1.2 MB, 3.5 GB. */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`
}
