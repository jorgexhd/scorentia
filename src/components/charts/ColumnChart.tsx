import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Table2, BarChart3 } from 'lucide-react'
import { cn, money } from '@/lib/format'

export interface Series {
  key: string
  label: string
  /** Token CSS del color de la serie (p. ej. var(--chart-1)). */
  color: string
}

export interface ColumnDatum {
  label: string
  full: string
  values: Record<string, number>
  extra?: ReactNode
}

const H = 220
const PAD = { top: 12, right: 8, bottom: 26, left: 48 }

/** Máximo «redondo» divisible en 4 tramos limpios (10K, 20K, 30K, 40K…). */
function niceMax(v: number) {
  if (v <= 0) return 1000
  const exp = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / exp
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 6 ? 6 : f <= 8 ? 8 : 10
  return nice * exp
}

function tick(v: number) {
  if (Math.abs(v) >= 10000) return `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(v / 1000)}K`
  return new Intl.NumberFormat('es-ES', { useGrouping: 'always' as any }).format(Math.round(v))
}

/** Columna con 4 px redondeados en el extremo de datos y base recta. */
function columnPath(x: number, w: number, y0: number, y1: number) {
  const h = Math.abs(y0 - y1)
  if (h < 0.5) return ''
  const r = Math.min(4, h, w / 2)
  if (y1 < y0) {
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`
  }
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`
}

/**
 * Columnas agrupadas (una por serie) con eje Y único, tooltip por grupo y vista de tabla.
 */
export function ColumnChart({ data, series, ariaLabel, highlight }: { data: ColumnDatum[]; series: Series[]; ariaLabel: string; highlight?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [asTable])

  const all = data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0))
  const max = niceMax(Math.max(0, ...all))
  const min = Math.min(0, ...all) < 0 ? -niceMax(-Math.min(...all)) : 0
  const innerW = width - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom
  const y = (v: number) => PAD.top + ((max - v) / (max - min)) * innerH
  const band = innerW / Math.max(1, data.length)
  const gap = 2
  const barW = Math.max(3, Math.min(20, (band * 0.62 - gap * (series.length - 1)) / series.length))
  const groupW = barW * series.length + gap * (series.length - 1)
  const ticks = Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4)

  const legend = (
    <div className="flex items-center gap-4 text-[12px] text-muted">
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
          {s.label}
        </span>
      ))}
    </div>
  )

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        {legend}
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-[12px] text-faint hover:bg-hover hover:text-text"
          aria-pressed={asTable}
        >
          {asTable ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />}
          {asTable ? 'Gráfico' : 'Tabla'}
        </button>
      </div>
      {asTable ? (
        <div className="max-h-[240px] overflow-auto">
          <table className="data-table compact">
            <thead>
              <tr>
                <th>Mes</th>
                {series.map((s) => (
                  <th key={s.key} className="num">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.full}>
                  <td className="capitalize">{d.full}</td>
                  {series.map((s) => (
                    <td key={s.key} className="num">
                      {money(d.values[s.key] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
          <svg width={width} height={H} role="img" aria-label={ariaLabel} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--border-soft)" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tabular" fontSize={11} fill="var(--faint)">
                  {tick(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const gx = PAD.left + band * i + (band - groupW) / 2
              return (
                <g key={d.full} opacity={hover === null || hover === i ? 1 : 0.45} style={{ transition: 'opacity 150ms' }}>
                  {series.map((s, j) => {
                    const v = d.values[s.key] ?? 0
                    return <path key={s.key} d={columnPath(gx + j * (barW + gap), barW, y(0), y(v))} fill={s.color} />
                  })}
                  <text x={PAD.left + band * i + band / 2} y={H - 8} textAnchor="middle" fontSize={11} fill={highlight === i ? 'var(--text)' : 'var(--faint)'} fontWeight={highlight === i ? 600 : 400} className="capitalize">
                    {d.label}
                  </text>
                  <rect
                    x={PAD.left + band * i}
                    y={PAD.top}
                    width={band}
                    height={innerH}
                    fill="transparent"
                    tabIndex={0}
                    role="button"
                    aria-label={`${d.full}: ${series.map((s) => `${s.label} ${money(d.values[s.key] ?? 0)}`).join(', ')}`}
                    onPointerEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    className="outline-none"
                  />
                </g>
              )
            })}
            {min < 0 && <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--border)" strokeWidth={1} />}
          </svg>
          {hover !== null && data[hover] && (
            <div
              className="pointer-events-none absolute z-10 min-w-40 rounded-btn border border-border bg-panel px-3 py-2 shadow-[var(--shadow)]"
              style={{
                left: Math.min(width - 170, Math.max(0, PAD.left + band * hover + band / 2 - 80)),
                top: 0,
              }}
            >
              <div className="mb-1 text-[11px] capitalize text-faint">{data[hover].full}</div>
              {series.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-4 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 text-muted">
                    <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden />
                    {s.label}
                  </span>
                  <span className="amount font-semibold text-text">{money(data[hover].values[s.key] ?? 0)}</span>
                </div>
              ))}
              {data[hover].extra && <div className={cn('mt-1 border-t border-border-soft pt-1 text-[12px]')}>{data[hover].extra}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
