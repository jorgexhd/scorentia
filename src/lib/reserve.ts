// Hucha para Hacienda: cada mes se aparta un porcentaje de lo ingresado para pagar el 130
// del trimestre de una vez, sin fraccionarlo.
import { round2 } from './format'
import { docTotals, incomeDocsIn, type FinanceCtx, type Quarter } from './tax'

export interface ReserveMonth {
  key: string // '2026-03'
  month: number // 1-12
  /** Base imponible ingresada en el mes (en euros). */
  income: number
  /** IVA cobrado en el mes: no es tuyo, va al 303. */
  vat: number
  suggested: number
  saved: { amount: number; at: string } | null
  status: 'past' | 'current' | 'future'
}

export interface ReserveQuarter {
  q: Quarter
  months: ReserveMonth[]
  saved: number
  suggested: number
  /** 130 del trimestre: lo presentado o, si no, la estimación. */
  due: number
  filed: boolean
  /** Apartado menos lo que toca pagar (positivo: sobra). */
  diff: number
}

export interface ReserveYear {
  rate: number
  months: ReserveMonth[]
  quarters: ReserveQuarter[]
  saved: number
  /** Lo apartado que ya se ha usado para pagar 130 presentados. */
  used: number
  /** Lo que debería quedar en la hucha ahora mismo. */
  balance: number
}

export function monthKey(date: string) {
  return date.slice(0, 7)
}

export function reserveYear(ctx: FinanceCtx, year: number, today: string, due130: number[]): ReserveYear {
  const rate = ctx.settings.reserve?.rate ?? 20
  const marks = ctx.settings.reserve?.months ?? {}
  const nowKey = monthKey(today)
  const months: ReserveMonth[] = []
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`
    const last = new Date(year, m, 0).getDate()
    const docs = incomeDocsIn(ctx, [`${key}-01`, `${key}-${String(last).padStart(2, '0')}`])
    const income = round2(docs.reduce((s, d) => s + docTotals(d).baseEur, 0))
    const vat = round2(docs.reduce((s, d) => s + docTotals(d).vatEur, 0))
    months.push({
      key,
      month: m,
      income,
      vat,
      suggested: round2(Math.max(0, income) * (rate / 100)),
      saved: marks[key] ?? null,
      status: key < nowKey ? 'past' : key === nowKey ? 'current' : 'future',
    })
  }
  const quarters: ReserveQuarter[] = ([1, 2, 3, 4] as Quarter[]).map((q) => {
    const ms = months.slice((q - 1) * 3, q * 3)
    const saved = round2(ms.reduce((s, m) => s + (m.saved?.amount ?? 0), 0))
    const filing = ctx.settings.filings?.[`130-${year}-${q}`]
    const due = round2(filing ? Math.max(0, Number(filing.amount) || 0) : Math.max(0, due130[q - 1] ?? 0))
    return { q, months: ms, saved, suggested: round2(ms.reduce((s, m) => s + m.suggested, 0)), due, filed: !!filing, diff: round2(saved - due) }
  })
  const saved = round2(quarters.reduce((s, q) => s + q.saved, 0))
  const used = round2(quarters.filter((q) => q.filed).reduce((s, q) => s + Math.min(q.due, q.saved), 0))
  return { rate, months, quarters, saved, used, balance: round2(saved - used) }
}
