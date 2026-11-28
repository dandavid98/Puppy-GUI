import { describe, expect, it } from 'vitest'
import { pageCount, pageNumbers } from './pages'

describe('pageNumbers', () => {
  it('lists every page when there are only a few', () => {
    expect(pageNumbers(1, 1)).toEqual([1])
    expect(pageNumbers(2, 3)).toEqual([1, 2, 3])
    expect(pageNumbers(2, 4)).toEqual([1, 2, 3, 4])
    expect(pageNumbers(1, 5)).toEqual([1, 2, null, 5]) // two hidden pages (3 and 4) do get the ellipsis
  })

  it('keeps first, last and the neighbours of the current page, with gaps between', () => {
    expect(pageNumbers(5, 9)).toEqual([1, null, 4, 5, 6, null, 9])
    expect(pageNumbers(1, 9)).toEqual([1, 2, null, 9])
    expect(pageNumbers(9, 9)).toEqual([1, null, 8, 9])
  })

  it('shows a single hidden page rather than an ellipsis for it', () => {
    expect(pageNumbers(4, 9)).toEqual([1, 2, 3, 4, 5, null, 9])
    expect(pageNumbers(6, 9)).toEqual([1, null, 5, 6, 7, 8, 9])
  })
})

describe('pageCount', () => {
  it('rounds up, and an empty list still has one page', () => {
    expect(pageCount(330, 40)).toBe(9)
    expect(pageCount(40, 40)).toBe(1)
    expect(pageCount(41, 40)).toBe(2)
    expect(pageCount(0, 40)).toBe(1)
  })
})
