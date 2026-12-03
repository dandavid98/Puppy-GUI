/** The few parts of a Markdown tree this needs (mdast), so it does not depend on the parser's own types. */
export interface MdNode {
  type: string
  value?: string
  align?: (string | null)[]
  children?: MdNode[]
}

/** A figure as people write one in a table: $1,234 · 7.5% · 1.2M · -12 · (1,200) · 340K. */
const FIGURE = /^\(?[-+]?[$€£¥]?[-+]?((\d{1,3}(,\d{3})+|\d+)(\.\d+)?|\.\d+)(e[+-]?\d+)?\s?[%kmbt]?\)?$/i
/** What a table puts where there is no figure. */
const GAP = /^(|-|–|—|n\/a|na|null|none)$/i

const words = (node: MdNode): string => node.value ?? (node.children ?? []).map(words).join('')

function alignTable(table: MdNode): void {
  const [header, ...rows] = table.children ?? []
  if (!header || !rows.length || !table.align) return
  table.align = table.align.map((chosen, column) => {
    if (chosen) return chosen // what the author asked for stands
    const cells = rows.map((row) => words(row.children?.[column] ?? { type: 'text', value: '' }).trim())
    const figures = cells.filter((text) => !GAP.test(text))
    return figures.length && figures.every((text) => FIGURE.test(text)) ? 'right' : null
  })
}

/** A remark plugin: a column of figures lines up on the right (header too), so they can be compared at a glance. */
export function alignNumberColumns() {
  const visit = (node: MdNode): void => {
    if (node.type === 'table') alignTable(node)
    node.children?.forEach(visit)
  }
  return visit
}
