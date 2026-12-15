// Periodo de las listas de ingresos, gastos y contabilidad: año, trimestre o mes.
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { quarterRange, yearRange, type Quarter } from './tax'

export interface Period {
  year: number
  q: Quarter | 0 // 0 = año completo
  /** Un mes concreto (1-12). Si está, manda sobre el trimestre. */
  m?: number
}

export const monthName = (m: number) => format(new Date(2000, m - 1, 1), 'LLLL', { locale: es })

export function monthRange(year: number, m: number): [string, string] {
  const mm = String(m).padStart(2, '0')
  const last = new Date(year, m, 0).getDate()
  return [`${year}-${mm}-01`, `${year}-${mm}-${String(last).padStart(2, '0')}`]
}

export function periodRange(p: Period): [string, string] {
  if (p.m) return monthRange(p.year, p.m)
  return p.q ? quarterRange(p.year, p.q) : yearRange(p.year)
}

export function periodLabel(p: Period) {
  if (p.m) return `${monthName(p.m)} ${p.year}`
  return p.q ? `${p.q}T ${p.year}` : String(p.year)
}

/** El periodo anterior o siguiente del mismo tipo (mes, trimestre o año). */
export function stepPeriod(p: Period, dir: 1 | -1): Period {
  if (p.m) {
    const i = p.year * 12 + (p.m - 1) + dir
    return { year: Math.floor(i / 12), q: 0, m: (i % 12) + 1 }
  }
  if (p.q) {
    const i = p.year * 4 + (p.q - 1) + dir
    return { year: Math.floor(i / 4), q: ((i % 4) + 1) as Quarter }
  }
  return { year: p.year + dir, q: 0 }
}
