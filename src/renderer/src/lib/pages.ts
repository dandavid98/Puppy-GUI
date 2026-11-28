/**
 * The page numbers a pager offers, with null for a gap: 1 … 4 [5] 6 … 9. Always the first and
 * last page and the current one's neighbours; a gap of a single page shows that page instead
 * (1 2 3, not 1 … 3), since the ellipsis would take the same room.
 */
export function pageNumbers(current: number, count: number): (number | null)[] {
  const wanted = [...new Set([1, current - 1, current, current + 1, count])].filter((page) => page >= 1 && page <= count).sort((a, b) => a - b)
  const shown: (number | null)[] = []
  wanted.forEach((page, index) => {
    const gap = index ? page - wanted[index - 1] : 1
    if (gap === 2) shown.push(page - 1)
    else if (gap > 2) shown.push(null)
    shown.push(page)
  })
  return shown
}

/** How many pages `total` items take, `size` to a page (at least one, so an empty list still has page 1). */
export const pageCount = (total: number, size: number) => Math.max(1, Math.ceil(total / size))
