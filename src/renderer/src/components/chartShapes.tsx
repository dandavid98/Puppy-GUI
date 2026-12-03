import { formatFull, formatTick, formatValue, niceScale, type ChartSpec } from '@shared/chartSpec'

/** Mid-tone colours that stand out from both the light and the dark background; the first is the app's own accent. */
export const SERIES_COLORS = ['var(--color-accent)', '#3b82c4', '#4a9d6b', '#8b6fc9', '#2aa3a3', '#cf5c7a', '#b08a2e', '#7a8794']
export const colorOf = (index: number) => SERIES_COLORS[index % SERIES_COLORS.length]

interface ShapeProps {
  chart: ChartSpec
  /** The chart in words: what a screen reader says in place of the picture. */
  label: string
}

const WIDTH = 640
const fits = (text: string, room: number) => (text.length > room ? `${text.slice(0, Math.max(1, room - 1))}…` : text)
/** Show every n-th label, so neighbours do not run into each other. */
const stepFor = (count: number, room: number, each = 64) => Math.ceil(count / Math.max(1, Math.floor(room / each)))
const range = (chart: ChartSpec) => chart.series.flatMap((series) => series.values)

function Svg({ height, label, children }: { height: number; label: string; children: React.ReactNode }) {
  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={label} className="h-auto w-full" fontSize={11}>
      {children}
    </svg>
  )
}

/** One bar per value, grouped by label: for comparing a few things, or a few things over a few periods. */
export function BarChart({ chart, label }: ShapeProps) {
  const [height, left, right, top, bottom] = [300, 58, 12, 22, 32]
  const [plotWidth, plotHeight] = [WIDTH - left - right, height - top - bottom]
  const values = range(chart)
  const scale = niceScale(Math.min(0, ...values), Math.max(0, ...values))
  const y = (value: number) => top + plotHeight * (1 - (value - scale.min) / (scale.max - scale.min))
  const [groups, count] = [chart.labels.length, chart.series.length]
  const group = plotWidth / groups
  const barWidth = Math.min(48, (group * 0.72) / count)
  const step = stepFor(groups, plotWidth)
  const showValues = groups * count <= 14
  return (
    <Svg height={height} label={label}>
      {scale.ticks.map((tick) => (
        <g key={tick}>
          <line x1={left} x2={WIDTH - right} y1={y(tick)} y2={y(tick)} className="stroke-line" />
          <text x={left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle" className="fill-muted">
            {formatTick(tick, chart.unit)}
          </text>
        </g>
      ))}
      <line x1={left} x2={WIDTH - right} y1={y(0)} y2={y(0)} className="stroke-muted" />
      {chart.labels.map((name, at) => {
        const origin = left + group * at + (group - barWidth * count) / 2
        return (
          <g key={at}>
            {chart.series.map((series, s) => {
              const value = series.values[at]
              const x = origin + barWidth * s
              return (
                <g key={s}>
                  <rect x={x} y={Math.min(y(0), y(value))} width={barWidth} height={Math.max(1, Math.abs(y(0) - y(value)))} rx={3} style={{ fill: colorOf(s) }}>
                    <title>{`${name}, ${series.name}: ${formatFull(value, chart.unit)}`}</title>
                  </rect>
                  {showValues && (
                    <text x={x + barWidth / 2} y={value >= 0 ? y(value) - 5 : y(value) + 13} textAnchor="middle" className="fill-ink">
                      {formatValue(value, chart.unit)}
                    </text>
                  )}
                </g>
              )
            })}
            {at % step === 0 && (
              <text x={left + group * at + group / 2} y={height - bottom + 17} textAnchor="middle" className="fill-muted">
                {fits(name, Math.floor((group * step) / 6.4))}
              </text>
            )}
          </g>
        )
      })}
    </Svg>
  )
}

/** Bars lying down, with their names alongside: for rankings and for names too long to fit under a bar. */
export function HBarChart({ chart, label }: ShapeProps) {
  const [left, right, top, bottom] = [Math.min(190, Math.max(70, Math.max(...chart.labels.map((name) => Math.min(name.length, 26))) * 6.4 + 14)), 60, 8, 30]
  const count = chart.series.length
  const row = count * 16 + 12
  const height = top + chart.labels.length * row + bottom
  const plotWidth = WIDTH - left - right
  const values = range(chart)
  const scale = niceScale(Math.min(0, ...values), Math.max(0, ...values))
  const x = (value: number) => left + plotWidth * ((value - scale.min) / (scale.max - scale.min))
  return (
    <Svg height={height} label={label}>
      {scale.ticks.map((tick) => (
        <g key={tick}>
          <line x1={x(tick)} x2={x(tick)} y1={top} y2={height - bottom} className="stroke-line" />
          <text x={x(tick)} y={height - bottom + 16} textAnchor="middle" className="fill-muted">
            {formatTick(tick, chart.unit)}
          </text>
        </g>
      ))}
      <line x1={x(0)} x2={x(0)} y1={top} y2={height - bottom} className="stroke-muted" />
      {chart.labels.map((name, at) => (
        <g key={at}>
          <text x={left - 8} y={top + row * at + row / 2} textAnchor="end" dominantBaseline="middle" className="fill-ink">
            {fits(name, 26)}
            <title>{name}</title>
          </text>
          {chart.series.map((series, s) => {
            const value = series.values[at]
            const y = top + row * at + 6 + s * 16
            return (
              <g key={s}>
                <rect x={Math.min(x(0), x(value))} y={y} width={Math.max(1, Math.abs(x(value) - x(0)))} height={13} rx={3} style={{ fill: colorOf(s) }}>
                  <title>{`${name}, ${series.name}: ${formatFull(value, chart.unit)}`}</title>
                </rect>
                <text x={value >= 0 ? x(value) + 6 : x(value) - 6} y={y + 6.5} textAnchor={value >= 0 ? 'start' : 'end'} dominantBaseline="middle" className="fill-ink">
                  {formatValue(value, chart.unit)}
                </text>
              </g>
            )
          })}
        </g>
      ))}
    </Svg>
  )
}

/** A line per series across the labels: for how something changes over time. */
export function LineChart({ chart, label }: ShapeProps) {
  const [height, left, right, top, bottom] = [300, 58, 24, 22, 32]
  const [plotWidth, plotHeight] = [WIDTH - left - right, height - top - bottom]
  const values = range(chart)
  const scale = niceScale(Math.min(...values), Math.max(...values))
  const y = (value: number) => top + plotHeight * (1 - (value - scale.min) / (scale.max - scale.min))
  const count = chart.labels.length
  const x = (at: number) => (count === 1 ? left + plotWidth / 2 : left + (plotWidth * at) / (count - 1))
  const step = stepFor(count, plotWidth)
  const markers = count <= 30
  const showValues = chart.series.length === 1 && count <= 12
  return (
    <Svg height={height} label={label}>
      {scale.ticks.map((tick) => (
        <g key={tick}>
          <line x1={left} x2={WIDTH - right} y1={y(tick)} y2={y(tick)} className="stroke-line" />
          <text x={left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle" className="fill-muted">
            {formatTick(tick, chart.unit)}
          </text>
        </g>
      ))}
      {chart.labels.map(
        (name, at) =>
          at % step === 0 && (
            <text key={at} x={x(at)} y={height - bottom + 17} textAnchor="middle" className="fill-muted">
              {fits(name, Math.floor((plotWidth / count) * step / 6.4))}
            </text>
          ),
      )}
      {chart.series.map((series, s) => (
        <g key={s} style={{ color: colorOf(s) }}>
          <path d={series.values.map((value, at) => `${at ? 'L' : 'M'}${x(at)},${y(value)}`).join('')} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {markers &&
            series.values.map((value, at) => (
              <circle key={at} cx={x(at)} cy={y(value)} r={3.5} fill="currentColor">
                <title>{`${chart.labels[at]}, ${series.name}: ${formatFull(value, chart.unit)}`}</title>
              </circle>
            ))}
          {showValues &&
            series.values.map((value, at) => (
              <text key={at} x={x(at)} y={y(value) - 9} textAnchor="middle" className="fill-ink">
                {formatValue(value, chart.unit)}
              </text>
            ))}
        </g>
      ))}
    </Svg>
  )
}

/** One point on a circle of radius `radius` around (centre, centre), `angle` radians round from the top. */
const onCircle = (centre: number, radius: number, angle: number) => `${centre + radius * Math.cos(angle)} ${centre + radius * Math.sin(angle)}`

/** A ring cut into slices, with a legend that gives each slice its figure and share: for how a whole divides. */
export function PieChart({ chart, label }: ShapeProps) {
  const [size, outer, inner] = [220, 104, 62]
  const centre = size / 2
  const { values } = chart.series[0]
  const total = values.reduce((sum, value) => sum + value, 0)
  let angle = -Math.PI / 2
  const slices = values.map((value, at) => {
    const from = angle
    angle += (value / total) * 2 * Math.PI
    return { at, value, from, to: angle, share: value / total }
  })
  const arc = ({ from, to }: { from: number; to: number }) => {
    const large = to - from > Math.PI ? 1 : 0
    return `M${onCircle(centre, outer, from)} A${outer} ${outer} 0 ${large} 1 ${onCircle(centre, outer, to)} L${onCircle(centre, inner, to)} A${inner} ${inner} 0 ${large} 0 ${onCircle(centre, inner, from)}Z`
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="h-auto w-[220px] max-w-full" fontSize={11}>
        {slices
          .filter((slice) => slice.value > 0)
          .map((slice) =>
            slice.share > 0.9999 ? (
              <circle key={slice.at} cx={centre} cy={centre} r={(outer + inner) / 2} fill="none" strokeWidth={outer - inner} style={{ stroke: colorOf(slice.at) }} />
            ) : (
              <path key={slice.at} d={arc(slice)} className="stroke-surface" strokeWidth={2} style={{ fill: colorOf(slice.at) }}>
                <title>{`${chart.labels[slice.at]}: ${formatFull(slice.value, chart.unit)} (${Math.round(slice.share * 100)}%)`}</title>
              </path>
            ),
          )}
        <text x={centre} y={centre - 2} textAnchor="middle" fontSize={18} fontWeight={600} className="fill-ink">
          {formatValue(total, chart.unit)}
        </text>
        <text x={centre} y={centre + 16} textAnchor="middle" className="fill-muted">
          total
        </text>
      </svg>
      <ul aria-hidden className="m-0 grid list-none gap-1.5 p-0 text-[13px]">
        {slices.map((slice) => (
          <li key={slice.at} className="flex items-center gap-2">
            <span className="size-3 shrink-0 rounded-sm" style={{ background: colorOf(slice.at) }} />
            <span className="max-w-[16rem] truncate">{chart.labels[slice.at]}</span>
            <span className="ml-1 text-muted tabular-nums">
              {formatValue(slice.value, chart.unit)} · {Math.round(slice.share * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
