import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from './Markdown'

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />)
const FENCE = '`'.repeat(3)
const chart = (spec: object | string) => `${FENCE}chart\n${typeof spec === 'string' ? spec : JSON.stringify(spec, null, 2)}\n${FENCE}`
const months = { title: 'GMV by month', unit: '$', labels: ['Jun', 'Jul', 'Aug'], series: [{ name: 'GMV', values: [120000, 135000, 128000] }] }

describe('a table in a message', () => {
  const table = '| Seller | GMV ($) | Share |\n| --- | --- | --- |\n| Acme | $1,234 | 12% |\n| Bolt | $56 | 3.5% |'

  it('sits in a card that can be scrolled from the keyboard when it is wide', () => {
    expect(html(table)).toMatch(/<div role="region" aria-label="Table" tabindex="0"[^>]*><table>/)
  })

  it('lines the figures up on the right, header and cells alike, and leaves the names on the left', () => {
    const out = html(table)
    expect(out).toMatch(/<th style="text-align:right">GMV \(\$\)<\/th>/)
    expect(out).toMatch(/<td style="text-align:right">\$1,234<\/td>/)
    expect(out).toMatch(/<th>Seller<\/th>/)
    expect(out).toMatch(/<td>Acme<\/td>/)
  })
})

describe('a chart block in a message', () => {
  it('is drawn: a picture that says what it shows, with the data a click away', () => {
    const out = html(`Here you go.\n\n${chart({ ...months, type: 'bar' })}`)
    expect(out).toContain('<svg')
    expect(out).toContain('role="img"')
    expect(out).toContain('aria-label="Bar chart: GMV by month. GMV: Jun $120K, Jul $135K, Aug $128K."')
    expect(out).toContain('<figcaption')
    expect(out).toContain('Show data')
    expect(out).toContain('$120,000') // in full, in the data table
    expect(out).not.toContain('language-chart') // it is not shown as code
    expect(out).toContain('Here you go.')
  })

  it.each(['bar', 'hbar', 'line', 'pie'])('draws a %s chart', (type) => {
    const out = html(chart({ ...months, type }))
    expect(out).toContain('<svg')
    expect(out).not.toContain('Could not draw')
  })

  it('draws two series with a legend that names them', () => {
    const out = html(chart({ labels: ['Q1', 'Q2'], type: 'line', series: [{ name: 'Online', values: [3, 4] }, { name: 'Stores', values: [5, 2] }] }))
    expect(out).toContain('Online')
    expect(out).toContain('Stores')
  })

  it("gives a pie's slices their figure and share", () => {
    const out = html(chart({ labels: ['A', 'B'], type: 'pie', unit: '$', series: [{ name: 'S', values: [75, 25] }] }))
    expect(out).toContain('75%')
    expect(out).toContain('25%')
  })

  it('stays as code, with no complaint, while it is still being written', () => {
    const out = html(chart('{ "labels": ["Jun", "Jul"], "series": [{ "name": "GMV", "val'))
    expect(out).toContain('language-chart')
    expect(out).not.toContain('role="img"') // no chart (a code block's Copy icon is an svg too)
    expect(out).not.toContain('Could not draw')
  })

  it('stays as code, and says what is wrong, when it is whole but is not a chart', () => {
    const out = html(chart({ labels: ['a', 'b'], series: [{ name: 'S', values: [1, 2, 3] }] }))
    expect(out).toContain('language-chart')
    expect(out).not.toContain('role="img"') // no chart (a code block's Copy icon is an svg too)
    expect(out).toContain('Could not draw this as a chart: ')
    expect(out).toContain('&quot;S&quot; has 3 values for 2 labels')
  })

  it('leaves every other code block as it was', () => {
    const out = html(`${FENCE}js\nconst chart = 1\n${FENCE}`)
    expect(out).toContain('const')
    expect(out).not.toContain('role="img"') // no chart (a code block's Copy icon is an svg too)
    expect(out).not.toContain('Could not draw')
  })
})
