// Cotización de autónomos (RETA) por ingresos reales (RDL 13/2022).
// Cada año se cotiza de forma provisional con una base elegida; cuando Hacienda
// comunica los rendimientos reales, la Seguridad Social regulariza: si cotizaste
// por debajo de tu tramo te reclama la diferencia y si cotizaste por encima te la devuelve.
import { addMonths, format } from 'date-fns'
import { round2 } from './format'
import type { SettingsData } from './types'

export interface RetaBracket {
  n: number
  table: 'reducida' | 'general'
  from: number // rendimientos netos mensuales desde (€)
  to: number // hasta (€)
  min: number // base mínima (€/mes)
  max: number // base máxima (€/mes)
}

const brackets = (maxTop: number): RetaBracket[] => {
  const rows: [RetaBracket['table'], number, number, number, number][] = [
    ['reducida', 0, 670, 653.59, 718.94],
    ['reducida', 670, 900, 718.95, 900],
    ['reducida', 900, 1166.7, 849.67, 1166.7],
    ['general', 1166.7, 1300, 950.98, 1300],
    ['general', 1300, 1500, 960.78, 1500],
    ['general', 1500, 1700, 960.78, 1700],
    ['general', 1700, 1850, 1143.79, 1850],
    ['general', 1850, 2030, 1209.15, 2030],
    ['general', 2030, 2330, 1274.51, 2330],
    ['general', 2330, 2760, 1356.21, 2760],
    ['general', 2760, 3190, 1437.91, 3190],
    ['general', 3190, 3620, 1519.61, 3620],
    ['general', 3620, 4050, 1601.31, 4050],
    ['general', 4050, 6000, 1732.03, maxTop],
    ['general', 6000, Infinity, 1928.1, maxTop],
  ]
  let gi = 0
  let ri = 0
  return rows.map(([table, from, to, min, max]) => ({ n: table === 'reducida' ? ++ri : ++gi, table, from, to, min, max }))
}

/**
 * Tablas por año. 2026 mantiene los tramos de 2025 (se prorrogaron) con el tipo
 * actualizado por el MEI (0,9 %) y la nueva base máxima. Si se publican cambios,
 * basta con añadir el año aquí.
 */
export const RETA_TABLES: Record<number, { rate: number; brackets: RetaBracket[]; note: string }> = {
  2025: { rate: 31.4, brackets: brackets(4909.5), note: 'Tramos 2025 · tipo 31,4 % (incluye MEI 0,8 %)' },
  2026: { rate: 31.5, brackets: brackets(5101.2), note: 'Tramos 2025 prorrogados en 2026 · tipo 31,5 % (incluye MEI 0,9 %)' },
}

export function retaTable(year: number) {
  const years = Object.keys(RETA_TABLES).map(Number).sort((a, b) => a - b)
  const y = [...years].reverse().find((k) => k <= year) ?? years[0]
  return { year: y, ...RETA_TABLES[y] }
}

export function bracketFor(monthly: number, year: number) {
  const t = retaTable(year)
  return t.brackets.find((b) => monthly < b.to) ?? t.brackets[t.brackets.length - 1]
}

/** Fecha en la que tendría efecto un cambio de base pedido hoy (hasta 6 cambios al año). */
export function nextBaseChangeDate(today: string) {
  const d = new Date(`${today}T12:00:00`)
  const m = d.getMonth() // 0..11 · ventanas bimestrales: ene-feb → 1 mar, mar-abr → 1 may…
  const effectMonth = Math.floor(m / 2) * 2 + 2
  const eff = addMonths(new Date(d.getFullYear(), 0, 1), effectMonth)
  return format(eff, 'yyyy-MM-dd')
}

export interface RetaAnalysis {
  year: number
  tableNote: string
  rate: number
  months: number // meses de alta considerados
  flatMonths: number // meses con tarifa plana (sin regularización)
  activityNet: number
  cuotas: number
  computableYear: number
  computableMonthly: number
  bracket: RetaBracket
  currentBase: number | null
  currentQuota: number | null
  recommendedBase: number
  recommendedQuota: number
  /** > 0 te reclamarán · < 0 te devolverán. */
  regularization: number
  brackets: RetaBracket[]
}

/**
 * @param activityNet rendimiento neto de la actividad del año (criterio IRPF), sin sumar la cuota.
 * @param cuotas cuotas de autónomos pagadas en el año (se suman al rendimiento, como hace la Seguridad Social).
 */
export function retaAnalysis(opts: { year: number; activityNet: number; cuotas: number; reta: SettingsData['reta']; activityStart: string | null }): RetaAnalysis {
  const { year, reta } = opts
  const t = retaTable(year)
  const startY = opts.activityStart ? Number(opts.activityStart.slice(0, 4)) : null
  const startM = opts.activityStart ? Number(opts.activityStart.slice(5, 7)) : 1
  const months = startY === year ? 13 - startM : startY && startY > year ? 0 : 12
  let flatMonths = 0
  if (reta.flat_rate_until) {
    const fy = Number(reta.flat_rate_until.slice(0, 4))
    const fm = Number(reta.flat_rate_until.slice(5, 7))
    if (fy > year) flatMonths = months
    else if (fy === year) flatMonths = Math.min(months, Math.max(0, fm - (startY === year ? startM - 1 : 0)))
  }
  const computableYear = round2(Math.max(0, (opts.activityNet + opts.cuotas) * 0.93))
  const computableMonthly = months ? round2(computableYear / months) : 0
  const bracket = bracketFor(computableMonthly, year)
  const currentBase =
    reta.base && reta.base > 0 ? reta.base : reta.monthly_quota && reta.monthly_quota > 0 ? round2((reta.monthly_quota * 100) / t.rate) : null
  const currentQuota = currentBase ? round2((currentBase * t.rate) / 100) : null
  const regMonths = Math.max(0, months - flatMonths)
  let regularization = 0
  if (currentBase && regMonths) {
    if (currentBase < bracket.min) regularization = ((bracket.min - currentBase) * t.rate * regMonths) / 100
    else if (currentBase > bracket.max) regularization = (-(currentBase - bracket.max) * t.rate * regMonths) / 100
  }
  return {
    year,
    tableNote: t.note,
    rate: t.rate,
    months,
    flatMonths,
    activityNet: round2(opts.activityNet),
    cuotas: round2(opts.cuotas),
    computableYear,
    computableMonthly,
    bracket,
    currentBase,
    currentQuota,
    recommendedBase: bracket.min,
    recommendedQuota: round2((bracket.min * t.rate) / 100),
    regularization: round2(regularization),
    brackets: t.brackets,
  }
}
