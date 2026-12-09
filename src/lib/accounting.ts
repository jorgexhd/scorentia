// Contabilidad generada automáticamente a partir de facturas, gastos y cobros/pagos
// (Plan General Contable simplificado). Orientativo: no sustituye la revisión de una gestoría.
import { round2 } from './format'
import {
  ASSET_TYPES,
  amortizationIn,
  docTotals,
  expenseTotals,
  isIncomeDoc,
  isRealExpense,
  type FinanceCtx,
} from './tax'
import type { Account } from './types'

export const PGC: Record<string, string> = {
  '206': 'Aplicaciones informáticas',
  '213': 'Maquinaria',
  '215': 'Otras instalaciones',
  '216': 'Mobiliario',
  '217': 'Equipos para procesos de información',
  '218': 'Elementos de transporte',
  '219': 'Otro inmovilizado material',
  '280': 'Amortización acumulada del inmovilizado intangible',
  '281': 'Amortización acumulada del inmovilizado material',
  '410': 'Acreedores por prestaciones de servicios',
  '430': 'Clientes',
  '472': 'H.P. IVA soportado',
  '473': 'H.P. retenciones y pagos a cuenta',
  '4731': 'H.P. retenciones en el extranjero',
  '4751': 'H.P. acreedora por retenciones practicadas',
  '477': 'H.P. IVA repercutido',
  '572': 'Bancos e instituciones de crédito',
  '600': 'Compras',
  '607': 'Trabajos realizados por otras empresas',
  '621': 'Arrendamientos y cánones',
  '622': 'Reparaciones y conservación',
  '623': 'Servicios de profesionales independientes',
  '625': 'Primas de seguros',
  '626': 'Servicios bancarios y similares',
  '627': 'Publicidad, propaganda y relaciones públicas',
  '628': 'Suministros',
  '629': 'Otros servicios',
  '631': 'Otros tributos',
  '642': 'Seguridad Social a cargo de la empresa',
  '668': 'Diferencias negativas de cambio',
  '680': 'Amortización del inmovilizado intangible',
  '681': 'Amortización del inmovilizado material',
  '705': 'Prestaciones de servicios',
  '759': 'Ingresos por servicios diversos',
  '768': 'Diferencias positivas de cambio',
}

export interface JLine {
  account: string
  debit: number
  credit: number
}
export interface JEntry {
  id: string
  date: string
  concept: string
  ref: string
  source: 'invoice' | 'expense' | 'payment' | 'amortization'
  sourceId: string
  lines: JLine[]
}

export function accountName(code: string, bankAccounts?: Account[]) {
  if (code.startsWith('572.') && bankAccounts) {
    const acc = bankAccounts.find((a) => a.id === code.slice(4))
    if (acc) return `Bancos · ${acc.name}`
  }
  return PGC[code] ?? PGC[code.slice(0, 3)] ?? 'Cuenta'
}

function clean(lines: JLine[]): JLine[] {
  // Los importes negativos (rectificativas) se pasan a la columna contraria.
  return lines
    .map((l) => {
      const net = round2(l.debit - l.credit)
      return { account: l.account, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 }
    })
    .filter((l) => l.debit > 0.004 || l.credit > 0.004)
}

export function journal(ctx: FinanceCtx, range: [string, string]): JEntry[] {
  const entries: JEntry[] = []
  const inR = (d: string) => d >= range[0] && d <= range[1]
  const cat = (id: string | null, list: { id: string; account: string }[]) => list.find((c) => c.id === id)?.account

  const docs = new Map(ctx.docs.map((d) => [d.id, d]))
  const exps = new Map(ctx.expenses.map((e) => [e.id, e]))

  for (const d of ctx.docs.filter((d) => isIncomeDoc(d) && inR(d.issue_date))) {
    const t = docTotals(d)
    const incomeAcc = cat(d.category, ctx.settings.income_categories) ?? '705'
    entries.push({
      id: `inv-${d.id}`,
      date: d.issue_date,
      concept: d.doc_type === 'royalty' ? `Liquidación ${d.code ?? ''}`.trim() : `Factura ${d.code ?? ''}`.trim(),
      ref: d.code ?? '',
      source: 'invoice',
      sourceId: d.id,
      lines: clean([
        { account: '430', debit: t.totalEur - t.withholdingEur, credit: 0 },
        { account: '473', debit: t.irpfEur, credit: 0 },
        { account: '4731', debit: t.withholdingEur, credit: 0 },
        { account: incomeAcc, debit: 0, credit: t.baseEur },
        { account: '477', debit: 0, credit: t.vatEur },
      ]),
    })
  }

  for (const e of ctx.expenses.filter((e) => isRealExpense(e) && inR(e.date))) {
    const t = expenseTotals(e)
    const acc = e.is_asset ? ASSET_TYPES[e.asset_type ?? 'other'].account : (cat(e.category, ctx.settings.expense_categories) ?? '629')
    const nonDedVat = round2(t.vatEur + t.ispVatEur - t.deductibleVatEur)
    entries.push({
      id: `exp-${e.id}`,
      date: e.date,
      concept: e.concept,
      ref: e.number ?? '',
      source: 'expense',
      sourceId: e.id,
      lines: clean([
        { account: acc, debit: t.baseEur + nonDedVat, credit: 0 },
        { account: '472', debit: t.deductibleVatEur, credit: 0 },
        { account: '477', debit: 0, credit: t.ispVatEur },
        { account: '4751', debit: 0, credit: t.irpfEur },
        { account: '410', debit: 0, credit: t.totalEur },
      ]),
    })
  }

  for (const m of ctx.movements.filter((m) => inR(m.date) && (m.invoice_id || m.expense_id))) {
    const bank = m.account_id ? `572.${m.account_id}` : '572'
    if (m.invoice_id) {
      const d = docs.get(m.invoice_id)
      if (!d) continue
      const applied = round2(Number(m.doc_amount ?? m.amount) * Number(d.exchange_rate || 1))
      const diff = round2(m.amount - applied)
      entries.push({
        id: `pay-${m.id}`,
        date: m.date,
        concept: `Cobro ${d.code ?? ''}`.trim(),
        ref: d.code ?? '',
        source: 'payment',
        sourceId: m.id,
        lines: clean([
          { account: bank, debit: m.amount, credit: 0 },
          { account: '668', debit: diff < 0 ? -diff : 0, credit: 0 },
          { account: '768', debit: 0, credit: diff > 0 ? diff : 0 },
          { account: '430', debit: 0, credit: applied },
        ]),
      })
    } else if (m.expense_id) {
      const e = exps.get(m.expense_id)
      if (!e) continue
      const applied = round2(Number(m.doc_amount ?? Math.abs(m.amount)) * Number(e.exchange_rate || 1))
      const paid = Math.abs(m.amount)
      const diff = round2(paid - applied)
      entries.push({
        id: `pay-${m.id}`,
        date: m.date,
        concept: `Pago ${e.concept}`,
        ref: e.number ?? '',
        source: 'payment',
        sourceId: m.id,
        lines: clean([
          { account: '410', debit: applied, credit: 0 },
          { account: '668', debit: diff > 0 ? diff : 0, credit: 0 },
          { account: '768', debit: 0, credit: diff < 0 ? -diff : 0 },
          { account: bank, debit: 0, credit: paid },
        ]),
      })
    }
  }

  // Amortizaciones: un asiento por bien al cierre de cada año (o a la fecha final del rango).
  for (const e of ctx.expenses.filter((x) => x.is_asset && isRealExpense(x))) {
    const startYear = Number(range[0].slice(0, 4))
    const endYear = Number(range[1].slice(0, 4))
    for (let y = startYear; y <= endYear; y++) {
      const from = `${y}-01-01` < range[0] ? range[0] : `${y}-01-01`
      const to = `${y}-12-31` > range[1] ? range[1] : `${y}-12-31`
      const amount = amortizationIn(e, [from, to])
      if (amount <= 0) continue
      const intangible = e.asset_type === 'software'
      entries.push({
        id: `amort-${e.id}-${y}`,
        date: to,
        concept: `Amortización ${e.concept}`,
        ref: '',
        source: 'amortization',
        sourceId: e.id,
        lines: clean([
          { account: intangible ? '680' : '681', debit: amount, credit: 0 },
          { account: intangible ? '280' : '281', debit: 0, credit: amount },
        ]),
      })
    }
  }

  return entries.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

export interface LedgerRow {
  account: string
  debit: number
  credit: number
  balance: number
}

export function trialBalance(entries: JEntry[]): LedgerRow[] {
  const map = new Map<string, LedgerRow>()
  for (const e of entries)
    for (const l of e.lines) {
      const r = map.get(l.account) ?? { account: l.account, debit: 0, credit: 0, balance: 0 }
      r.debit = round2(r.debit + l.debit)
      r.credit = round2(r.credit + l.credit)
      r.balance = round2(r.debit - r.credit)
      map.set(l.account, r)
    }
  return [...map.values()].sort((a, b) => a.account.localeCompare(b.account))
}

export function profitAndLoss(entries: JEntry[]) {
  const rows = trialBalance(entries)
  const income = rows.filter((r) => r.account.startsWith('7')).map((r) => ({ ...r, amount: round2(r.credit - r.debit) }))
  const expense = rows.filter((r) => r.account.startsWith('6')).map((r) => ({ ...r, amount: round2(r.debit - r.credit) }))
  const totalIncome = round2(income.reduce((s, r) => s + r.amount, 0))
  const totalExpense = round2(expense.reduce((s, r) => s + r.amount, 0))
  return { income, expense, totalIncome, totalExpense, result: round2(totalIncome - totalExpense) }
}
