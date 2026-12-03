/**
 * The chart block: what Code Puppy writes (a fenced block whose language is `chart`, holding JSON) and what the chat draws from it.
 * The model is told this format in its rules (see presentation.ts), so what is accepted here is what it is asked to write.
 *
 *   { "type": "bar", "title": "GMV by month", "unit": "$",
 *     "labels": ["Jun", "Jul", "Aug"],
 *     "series": [{ "name": "GMV", "values": [120000, 135000, 128000] }] }
 */

export const CHART_TYPES = ['bar', 'hbar', 'line', 'pie'] as const
export type ChartType = (typeof CHART_TYPES)[number]

export interface ChartSeries {
  name: string
  values: number[]
}

export interface ChartSpec {
  type: ChartType
  title: string | null
  /** "$", "%", or a word ("orders"): how the numbers are labelled. */
  unit: string | null
  labels: string[]
  series: ChartSeries[]
}

export type ParsedChart =
  | { ok: true; chart: ChartSpec }
  /** `syntax` is true when the text is not JSON at all, which is what a block still being written looks like. */
  | { ok: false; reason: string; syntax: boolean }

/** More than this cannot be read on a chart this size: a table is the way to show it. */
export const MAX_POINTS = 60
export const MAX_SERIES = 6
export const MAX_SLICES = 8

const refuse = (reason: string): ParsedChart => ({ ok: false, reason, syntax: false })
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/** A number as a model writes one: a number, or a string that is only a number (no commas, symbols or words). */
function plainNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && /^\s*-?\d+(\.\d+)?(e[+-]?\d+)?\s*$/i.test(value) ? Number(value) : NaN
  return Number.isFinite(number) ? number : null
}

export function parseChart(source: string): ParsedChart {
  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch {
    return { ok: false, reason: 'The block is not JSON (yet).', syntax: true }
  }
  if (!isRecord(raw)) return refuse('A chart is a JSON object with labels and series.')

  const type = raw.type === undefined ? 'bar' : CHART_TYPES.find((known) => known === raw.type)
  if (!type) return refuse('type must be bar, hbar, line or pie.')

  if (!Array.isArray(raw.labels) || !raw.labels.length) return refuse('labels must be a list of the names along the chart.')
  if (raw.labels.length > MAX_POINTS) return refuse(`A chart can show at most ${MAX_POINTS} points: summarise, or use a table.`)
  const labels = raw.labels.map((label) => String(label))

  if (!Array.isArray(raw.series) || !raw.series.length) return refuse('series must be a list with a name and values for each.')
  if (raw.series.length > MAX_SERIES) return refuse(`A chart can show at most ${MAX_SERIES} series.`)

  const series: ChartSeries[] = []
  for (const [index, item] of raw.series.entries()) {
    if (!isRecord(item) || !Array.isArray(item.values)) return refuse(`Series ${index + 1} needs a name and a list of values.`)
    const name = text(item.name) ?? `Series ${index + 1}`
    if (item.values.length !== labels.length) return refuse(`"${name}" has ${item.values.length} values for ${labels.length} labels: they must match.`)
    const values: number[] = []
    for (const [at, value] of item.values.entries()) {
      const number = plainNumber(value)
      if (number === null) return refuse(`Value ${at + 1} of "${name}" is not a plain number (no commas, symbols or words).`)
      values.push(number)
    }
    series.push({ name, values })
  }

  if (type === 'pie') {
    if (series.length !== 1) return refuse('A pie shows one series.')
    if (labels.length > MAX_SLICES) return refuse(`A pie can show at most ${MAX_SLICES} slices: use a bar chart for more.`)
    if (series[0].values.some((value) => value < 0)) return refuse('A pie cannot show negative values.')
    if (series[0].values.every((value) => value === 0)) return refuse('Every slice is zero: there is nothing to draw.')
  }

  return { ok: true, chart: { type, title: text(raw.title), unit: text(raw.unit), labels, series } }
}

/** The numbers along an axis: evenly spaced round values that cover [min, max]. Whether zero belongs in the range is for the caller. */
export function niceScale(min: number, max: number, target = 5): { min: number; max: number; ticks: number[] } {
  let low = min
  let high = max
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1
    low -= pad
    high += pad
  }
  const rough = (high - low) / target
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= rough) ?? 10) * magnitude
  const first = Math.floor(low / step)
  const last = Math.ceil(high / step)
  const tidy = (value: number) => Math.round(value * 1e10) / 1e10 // 0.6000000000000001 is not a tick
  const ticks: number[] = []
  for (let at = first; at <= last; at++) ticks.push(tidy(at * step))
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks }
}

const CURRENCY = new Set(['$', '€', '£', '¥'])
const compact = (digits: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: digits })
const COMPACT = [compact(1), compact(2)]

function labelled(body: string, negative: boolean, unit: string | null): string {
  const sign = negative && body !== '0' ? '-' : ''
  if (!unit) return `${sign}${body}`
  if (CURRENCY.has(unit)) return `${sign}${unit}${body}`
  return unit === '%' ? `${sign}${body}%` : `${sign}${body} ${unit}`
}

/** A number as it reads on a chart: short (1.2M, 135K, 12.3%), with more care the smaller it is. `fine` keeps one more digit of the big ones. */
export function formatValue(value: number, unit: string | null, fine = false): string {
  const size = Math.abs(value)
  const digits = size < 1 ? 2 : size < 100 ? 1 : 0
  const body = size >= 1000 ? COMPACT[fine ? 1 : 0].format(size) : size.toLocaleString('en-US', { maximumFractionDigits: digits })
  return labelled(body, value < 0, unit)
}

/** A number on an axis: an axis must not round (1.25M is not 1.3M), where a label on a bar may. */
export const formatTick = (value: number, unit: string | null): string => formatValue(value, unit, true)

/** The same number written out whole, for the data table and the text under a bar. */
export function formatFull(value: number, unit: string | null): string {
  return labelled(Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2 }), value < 0, unit)
}

const KIND: Record<ChartType, string> = { bar: 'Bar chart', hbar: 'Bar chart', line: 'Line chart', pie: 'Pie chart' }
const SPOKEN_POINTS = 12

/** The chart in words, for a screen reader and for anyone who cannot make out the picture. */
export function describeChart(chart: ChartSpec): string {
  const head = chart.title ? `${KIND[chart.type]}: ${chart.title}.` : `${KIND[chart.type]}.`
  const each = chart.series.map((series) => {
    const points = chart.labels.slice(0, SPOKEN_POINTS).map((label, at) => `${label} ${formatValue(series.values[at], chart.unit)}`)
    const more = chart.labels.length - SPOKEN_POINTS
    return `${series.name}: ${points.join(', ')}${more > 0 ? `, and ${more} more` : ''}.`
  })
  return [head, ...each].join(' ')
}
