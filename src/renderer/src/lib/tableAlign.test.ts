import { describe, expect, it } from 'vitest'
import { alignNumberColumns, type MdNode } from './tableAlign'

const cell = (value: string): MdNode => ({ type: 'tableCell', children: [{ type: 'text', value }] })
const row = (...values: string[]): MdNode => ({ type: 'tableRow', children: values.map(cell) })
const table = (align: (string | null)[], ...rows: MdNode[]): MdNode => ({ type: 'table', align, children: rows })
const aligned = (node: MdNode) => {
  alignNumberColumns()(node)
  return (node as { align: (string | null)[] }).align
}

describe('alignNumberColumns: numbers line up on the right, words on the left', () => {
  it('right-aligns a column of figures, however they are written', () => {
    const t = table([null, null], row('Seller', 'GMV'), row('Acme', '$1,234'), row('Bolt', '$56'), row('Cog', '7.5%'))
    expect(aligned(t)).toEqual([null, 'right'])
  })

  it.each([['1.2M'], ['340K'], ['-12'], ['+3.5%'], ['(1,200)'], ['€5.00'], ['1e3'], ['12,345,678.9'], ['2.5B'], ['0']])('reads %s as a number', (figure) => {
    expect(aligned(table([null], row('H'), row(figure), row('4')))).toEqual(['right'])
  })

  it.each([['Acme'], ['12 sellers'], ['Q3 2025'], ['1,2,3'], ['2025-06-01'], ['n/a thing']])('does not read %s as a number', (words) => {
    expect(aligned(table([null], row('H'), row(words), row('4')))).toEqual([null])
  })

  it('leaves a column of words alone', () => {
    expect(aligned(table([null], row('Seller'), row('Acme'), row('Bolt')))).toEqual([null])
  })

  it('does not let a few gaps in a column of figures stop it lining up', () => {
    const t = table([null], row('GMV'), row('12'), row('n/a'), row('—'), row(''), row('-'), row('7'))
    expect(aligned(t)).toEqual(['right'])
  })

  it('needs at least one figure: a column of only gaps is not numbers', () => {
    expect(aligned(table([null], row('GMV'), row('n/a'), row('—')))).toEqual([null])
  })

  it('keeps the alignment the author asked for', () => {
    const t = table(['center', 'left', null], row('A', 'B', 'C'), row('1', '2', '3'))
    expect(aligned(t)).toEqual(['center', 'left', 'right'])
  })

  it('leaves a table with no rows under its header alone', () => {
    expect(aligned(table([null, null], row('A', 'B')))).toEqual([null, null])
  })

  it('reads the words in a cell that has formatting in it', () => {
    const bold: MdNode = { type: 'tableCell', children: [{ type: 'strong', children: [{ type: 'text', value: '$99' }] }] }
    const t = table([null], row('Total'), { type: 'tableRow', children: [bold] })
    expect(aligned(t)).toEqual(['right'])
  })

  it('finds a table wherever it is, and does nothing to the rest', () => {
    const inner = table([null], row('H'), row('5'))
    const tree: MdNode = { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: '12' }] }, { type: 'blockquote', children: [inner] }] }
    alignNumberColumns()(tree)
    expect((inner as { align: unknown }).align).toEqual(['right'])
    expect(JSON.stringify(tree)).not.toContain('"align":["left"')
  })

  it('copes with a row that is shorter than the header', () => {
    expect(aligned(table([null, null], row('A', 'B'), row('1'), row('2', '3')))).toEqual(['right', 'right'])
  })
})
