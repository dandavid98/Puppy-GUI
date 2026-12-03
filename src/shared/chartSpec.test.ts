import { describe, expect, it } from 'vitest'
import { describeChart, formatFull, formatTick, formatValue, niceScale, parseChart, type ChartSpec } from './chartSpec'

const ok = (source: unknown): ChartSpec => {
  const parsed = parseChart(typeof source === 'string' ? source : JSON.stringify(source))
  if (!parsed.ok) throw new Error(`expected a chart, got: ${parsed.reason}`)
  return parsed.chart
}
const bad = (source: unknown) => {
  const parsed = parseChart(typeof source === 'string' ? source : JSON.stringify(source))
  if (parsed.ok) throw new Error('expected a refusal')
  return parsed
}
const months = { labels: ['Jun', 'Jul', 'Aug'], series: [{ name: 'GMV', values: [120000, 135000, 128000] }] }

describe('parseChart: what the model writes in a chart block', () => {
  it('reads a bar chart, and fills in what was left out', () => {
    expect(ok(months)).toEqual({ type: 'bar', title: null, unit: null, labels: ['Jun', 'Jul', 'Aug'], series: [{ name: 'GMV', values: [120000, 135000, 128000] }] })
  })

  it('keeps the type, title and unit it was given', () => {
    expect(ok({ ...months, type: 'line', title: 'GMV by month', unit: '$' })).toMatchObject({ type: 'line', title: 'GMV by month', unit: '$' })
  })

  it.each(['bar', 'hbar', 'line', 'pie'])('knows %s', (type) => {
    expect(ok({ ...months, type, series: [months.series[0]] }).type).toBe(type)
  })

  it('takes labels that are numbers (years) as the words they are shown as', () => {
    expect(ok({ labels: [2023, 2024], series: [{ name: 'Sales', values: [1, 2] }] }).labels).toEqual(['2023', '2024'])
  })

  it('takes numbers written as plain numeric strings, and names an unnamed series', () => {
    expect(ok({ labels: ['a', 'b'], series: [{ values: ['10', '20.5'] }] }).series).toEqual([{ name: 'Series 1', values: [10, 20.5] }])
  })

  it('says it is not JSON (yet) for a block still being written, without calling it wrong', () => {
    const half = bad('{ "labels": ["Jun", "Jul"], "series": [{ "name": "GMV", "val')
    expect(half.syntax).toBe(true)
  })

  it('says what is wrong with JSON that is complete but not a chart', () => {
    for (const source of ['[1, 2, 3]', '"text"', '42', 'null']) expect(bad(source)).toMatchObject({ syntax: false, reason: expect.stringContaining('object') })
    expect(bad({ ...months, type: 'donut' }).reason).toContain('bar, hbar, line or pie')
    expect(bad({ series: months.series }).reason).toContain('labels')
    expect(bad({ labels: [], series: months.series }).reason).toContain('labels')
    expect(bad({ labels: months.labels }).reason).toContain('series')
    expect(bad({ labels: months.labels, series: [] }).reason).toContain('series')
  })

  it('names the series whose values do not line up with the labels', () => {
    const wrong = bad({ labels: ['a', 'b', 'c'], series: [{ name: 'Fine', values: [1, 2, 3] }, { name: 'Short', values: [1, 2] }] })
    expect(wrong.reason).toContain('Short')
    expect(wrong.reason).toContain('3')
  })

  it.each([['"1,234"'], ['null'], ['"n/a"'], ['"$5"'], ['true'], ['{}']])('refuses the value %s, which is not a plain number', (value) => {
    expect(bad(`{ "labels": ["a", "b"], "series": [{ "name": "S", "values": [1, ${value}] }] }`).reason).toContain('plain number')
  })

  it('refuses values that are not finite, and keeps a chart to a size that can be read', () => {
    expect(bad('{ "labels": ["a"], "series": [{ "name": "S", "values": [1e999] }] }').reason).toContain('plain number')
    const labels = Array.from({ length: 61 }, (_, i) => `l${i}`)
    expect(bad({ labels, series: [{ name: 'S', values: labels.map(() => 1) }] }).reason).toContain('60')
    const many = Array.from({ length: 7 }, (_, i) => ({ name: `S${i}`, values: [1, 2, 3] }))
    expect(bad({ labels: months.labels, series: many }).reason).toContain('6 series')
  })

  it('draws a pie only for one series of positive shares, a few of them', () => {
    expect(bad({ ...months, type: 'pie', series: [months.series[0], { name: 'B', values: [1, 2, 3] }] }).reason).toContain('one series')
    expect(bad({ labels: ['a', 'b'], type: 'pie', series: [{ name: 'S', values: [5, -1] }] }).reason).toContain('negative')
    expect(bad({ labels: ['a', 'b'], type: 'pie', series: [{ name: 'S', values: [0, 0] }] }).reason).toContain('nothing')
    const labels = Array.from({ length: 9 }, (_, i) => `l${i}`)
    expect(bad({ labels, type: 'pie', series: [{ name: 'S', values: labels.map(() => 1) }] }).reason).toContain('8')
  })

  it('allows negative values in a bar or line chart (a change can fall)', () => {
    expect(ok({ labels: ['a', 'b'], type: 'bar', series: [{ name: 'Growth', values: [-4, 7] }] }).series[0].values).toEqual([-4, 7])
  })
})

describe('niceScale: the numbers along an axis', () => {
  it('runs from zero up to a round number above the largest value', () => {
    expect(niceScale(0, 97)).toEqual({ min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100] })
    expect(niceScale(0, 1).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    const big = niceScale(0, 1_234_567)
    expect(big.ticks[0]).toBe(0)
    expect(big.max).toBe(1_250_000)
    expect(big.ticks.at(-1)).toBe(1_250_000)
  })

  it('reaches below zero when there are negative values, and passes through zero', () => {
    const scale = niceScale(-30, 80)
    expect(scale.min).toBeLessThanOrEqual(-30)
    expect(scale.max).toBeGreaterThanOrEqual(80)
    expect(scale.ticks).toContain(0)
  })

  it('has ticks that are evenly spaced, with no floating point crumbs', () => {
    for (const [low, high] of [[0, 0.7], [0, 3], [0, 0.3], [-1, 1], [0, 12345]]) {
      const { ticks } = niceScale(low, high)
      const step = ticks[1] - ticks[0]
      ticks.forEach((tick, i) => expect(tick).toBeCloseTo(ticks[0] + step * i, 9))
      ticks.forEach((tick) => expect(String(tick).length).toBeLessThan(10))
    }
  })

  it('still gives a usable scale when every value is the same, or zero', () => {
    for (const [low, high] of [[5, 5], [0, 0], [-3, -3]]) {
      const scale = niceScale(low, high)
      expect(scale.ticks.length).toBeGreaterThanOrEqual(2)
      expect(scale.min).toBeLessThanOrEqual(low)
      expect(scale.max).toBeGreaterThanOrEqual(high)
      expect(scale.max).toBeGreaterThan(scale.min)
    }
  })
})

describe('formatValue: a number as it is read on a chart', () => {
  it.each([
    [1_234_567, '$', '$1.2M'],
    [135_000, '$', '$135K'],
    [12.345, '%', '12.3%'],
    [950, null, '950'],
    [1500, null, '1.5K'],
    [0.1234, null, '0.12'],
    [1200, 'orders', '1.2K orders'],
    [-1500, '$', '-$1.5K'],
    [0, '%', '0%'],
    [2_500_000_000, null, '2.5B'],
  ])('%s with unit %j reads %s', (value, unit, expected) => {
    expect(formatValue(value, unit)).toBe(expected)
  })

  it('writes an axis tick exactly: 1.25M is not 1.3M', () => {
    expect(formatTick(1_250_000, '$')).toBe('$1.25M')
    expect(formatTick(250_000, '$')).toBe('$250K')
    expect(formatTick(1_000_000, '$')).toBe('$1M')
    expect(formatTick(12_500, null)).toBe('12.5K')
    expect(formatTick(0, '%')).toBe('0%')
    expect(formatTick(-2500, null)).toBe('-2.5K')
    expect(formatValue(1_250_000, '$')).toBe('$1.3M') // a label on a bar stays short
  })

  it('writes a number out in full for the data table and the hover text', () => {
    expect(formatFull(1234567.891, '$')).toBe('$1,234,567.89')
    expect(formatFull(12.5, '%')).toBe('12.5%')
    expect(formatFull(-1500, null)).toBe('-1,500')
    expect(formatFull(3, 'orders')).toBe('3 orders')
  })
})

describe('describeChart: the chart in words, for anyone who cannot see it', () => {
  it('names the kind, the title and each value', () => {
    const text = describeChart(ok({ ...months, title: 'GMV by month', unit: '$' }))
    expect(text).toBe('Bar chart: GMV by month. GMV: Jun $120K, Jul $135K, Aug $128K.')
  })

  it('goes through each series, and says what kind of chart a line or pie is', () => {
    const line = describeChart(ok({ labels: ['a', 'b'], type: 'line', series: [{ name: 'X', values: [1, 2] }, { name: 'Y', values: [3, 4] }] }))
    expect(line).toBe('Line chart. X: a 1, b 2. Y: a 3, b 4.')
    expect(describeChart(ok({ labels: ['a', 'b'], type: 'pie', series: [{ name: 'S', values: [1, 3] }] }))).toContain('Pie chart')
    expect(describeChart(ok({ labels: ['a'], type: 'hbar', series: [{ name: 'S', values: [1] }] }))).toContain('Bar chart')
  })

  it('does not read out a long chart point by point', () => {
    const labels = Array.from({ length: 30 }, (_, i) => `d${i + 1}`)
    const text = describeChart(ok({ labels, type: 'line', series: [{ name: 'S', values: labels.map((_, i) => i) }] }))
    expect(text).toContain('d12 11')
    expect(text).not.toContain('d13 ')
    expect(text).toContain('18 more')
  })
})
