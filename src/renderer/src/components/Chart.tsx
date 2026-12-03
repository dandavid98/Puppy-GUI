import { describeChart, formatFull, type ChartSpec, type ChartType } from '@shared/chartSpec'
import { BarChart, colorOf, HBarChart, LineChart, PieChart } from './chartShapes'

const SHAPES: Record<ChartType, typeof BarChart> = { bar: BarChart, hbar: HBarChart, line: LineChart, pie: PieChart }

/** Which colour is which series (a pie names its own slices). */
function Legend({ chart }: { chart: ChartSpec }) {
  return (
    <ul aria-hidden className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 px-4 pt-2 pb-0 text-xs text-muted">
      {chart.series.map((series, at) => (
        <li key={at} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: colorOf(at) }} />
          {series.name}
        </li>
      ))}
    </ul>
  )
}

/** The numbers behind the picture, for reading them exactly (and for anyone the picture does not reach). */
function DataTable({ chart }: { chart: ChartSpec }) {
  return (
    <details className="border-t border-line">
      <summary className="cursor-pointer px-4 py-2 text-xs text-muted hover:text-ink">Show data</summary>
      <div tabIndex={0} role="region" aria-label="Chart data" className="overflow-x-auto px-4 pb-3">
        <table className="w-full text-left text-[13px] tabular-nums">
          <caption className="sr-only">{chart.title ?? 'Chart data'}</caption>
          <thead>
            <tr className="border-b border-line text-muted">
              <th scope="col" className="py-1 pr-4 font-medium" />
              {chart.series.map((series, at) => (
                <th key={at} scope="col" className="py-1 pr-4 text-right font-medium whitespace-nowrap">
                  {series.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {chart.labels.map((name, row) => (
              <tr key={row} className="border-b border-line last:border-0">
                <th scope="row" className="py-1 pr-4 font-normal">
                  {name}
                </th>
                {chart.series.map((series, at) => (
                  <td key={at} className="py-1 pr-4 text-right">
                    {formatFull(series.values[row], chart.unit)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

/** A chart Code Puppy asked for (see @shared/chartSpec), drawn in the chat's own colours. */
export function Chart({ chart }: { chart: ChartSpec }) {
  const Shape = SHAPES[chart.type]
  return (
    <figure className="not-prose my-4 overflow-hidden rounded-xl border border-line bg-surface">
      {chart.title && <figcaption className="px-4 pt-3 text-sm font-medium">{chart.title}</figcaption>}
      {chart.type !== 'pie' && chart.series.length > 1 && <Legend chart={chart} />}
      <div className="px-3 py-3">
        <Shape chart={chart} label={describeChart(chart)} />
      </div>
      <DataTable chart={chart} />
    </figure>
  )
}
