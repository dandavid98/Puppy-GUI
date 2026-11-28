import { ChevronLeft, ChevronRight } from 'lucide-react'
import { pageNumbers } from '../../lib/pages'

const STEP = 'grid size-8 place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-40'
const NUMBER = 'h-8 min-w-8 rounded-lg px-2 text-sm tabular-nums'

/** Previous, page numbers (1 … 4 [5] 6 … 9), next. Renders nothing for a single page. */
export function Pager({ page, count, onPage, label }: { page: number; count: number; onPage: (page: number) => void; label: string }) {
  if (count < 2) return null
  return (
    <nav aria-label={label} className="flex items-center gap-1">
      <button type="button" onClick={() => onPage(page - 1)} disabled={page === 1} aria-label="Previous page" className={STEP}>
        <ChevronLeft size={16} aria-hidden />
      </button>
      {pageNumbers(page, count).map((shown, index) =>
        shown === null ? (
          <span key={`gap-${index}`} aria-hidden className="px-1 text-sm text-muted">
            …
          </span>
        ) : (
          <button
            key={shown}
            type="button"
            onClick={() => onPage(shown)}
            aria-label={`Page ${shown}`}
            aria-current={shown === page ? 'page' : undefined}
            className={`${NUMBER} ${shown === page ? 'bg-raised font-semibold text-ink' : 'text-muted hover:bg-raised hover:text-ink'}`}
          >
            {shown}
          </button>
        ),
      )}
      <button type="button" onClick={() => onPage(page + 1)} disabled={page === count} aria-label="Next page" className={STEP}>
        <ChevronRight size={16} aria-hidden />
      </button>
    </nav>
  )
}
