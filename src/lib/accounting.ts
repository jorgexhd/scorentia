// Contabilidad generada automáticamente a partir de facturas, gastos y cobros/pagos
// (Plan General Contable simplificado). Orientativo: no sustituye la revisión de una gestoría.
import { round2 } from './format'
import {
  ASSET_TYPES,
  amortizationIn,
  docRate,
  docTotals,
  expenseTotals,
  isIncomeDoc,
  isRealExpense,
  type FinanceCtx,
} from './tax'
import type { Account, Expense, SalesDoc, SettingsData } from './types'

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

export interface LedgerOption {
  value: string
  label: string
  group: string
}

const opts = (group: string, list: [string, string][]): LedgerOption[] => list.map(([value, name]) => ({ value, label: `${value} · ${name}`, group }))

/** Cuentas de ingresos del PGC que se pueden elegir en una factura (como en Holded). */
export const INCOME_ACCOUNTS: LedgerOption[] = [
  ...opts('Ventas e ingresos (70)', [
    ['700', 'Ventas de mercaderías'],
    ['701', 'Ventas de productos terminados'],
    ['702', 'Ventas de productos semiterminados'],
    ['703', 'Ventas de subproductos y residuos'],
    ['704', 'Ventas de envases y embalajes'],
    ['705', 'Prestaciones de servicios'],
    ['706', 'Descuentos sobre ventas por pronto pago'],
    ['708', 'Devoluciones de ventas y operaciones similares'],
    ['709', 'Rappels sobre ventas'],
  ]),
  ...opts('Subvenciones (74)', [['740', 'Subvenciones, donaciones y legados a la explotación']]),
  ...opts('Otros ingresos de gestión (75)', [
    ['751', 'Resultados de operaciones en común'],
    ['752', 'Ingresos por arrendamientos'],
    ['753', 'Ingresos de propiedad industrial cedida en explotación'],
    ['754', 'Ingresos por comisiones'],
    ['759', 'Ingresos por servicios diversos'],
  ]),
  ...opts('Financieros y excepcionales', [
    ['768', 'Diferencias positivas de cambio'],
    ['769', 'Otros ingresos financieros'],
    ['778', 'Ingresos excepcionales'],
  ]),
]

/** Cuentas de gastos del PGC para una compra (las de inmovilizado, si es un bien de inversión). */
export const EXPENSE_ACCOUNTS: LedgerOption[] = [
  ...opts('Compras (60)', [
    ['600', 'Compras de mercaderías'],
    ['602', 'Compras de otros aprovisionamientos'],
    ['607', 'Trabajos realizados por otras empresas'],
  ]),
  ...opts('Servicios exteriores (62)', [
    ['621', 'Arrendamientos y cánones'],
    ['622', 'Reparaciones y conservación'],
    ['623', 'Servicios de profesionales independientes'],
    ['624', 'Transportes'],
    ['625', 'Primas de seguros'],
    ['626', 'Servicios bancarios y similares'],
    ['627', 'Publicidad, propaganda y relaciones públicas'],
    ['628', 'Suministros'],
    ['629', 'Otros servicios'],
  ]),
  ...opts('Tributos y personal (63-64)', [
    ['631', 'Otros tributos'],
    ['640', 'Sueldos y salarios'],
    ['642', 'Seguridad Social a cargo de la empresa'],
    ['649', 'Otros gastos sociales'],
  ]),
  ...opts('Financieros y excepcionales', [
    ['662', 'Intereses de deudas'],
    ['668', 'Diferencias negativas de cambio'],
    ['669', 'Otros gastos financieros'],
    ['678', 'Gastos excepcionales'],
  ]),
]

export const ASSET_ACCOUNTS: LedgerOption[] = opts('Inmovilizado (2)', [
  ['206', 'Aplicaciones informáticas'],
  ['213', 'Maquinaria'],
  ['215', 'Otras instalaciones'],
  ['216', 'Mobiliario'],
  ['217', 'Equipos para procesos de información'],
  ['218', 'Elementos de transporte'],
  ['219', 'Otro inmovilizado material'],
])

for (const o of [...INCOME_ACCOUNTS, ...EXPENSE_ACCOUNTS, ...ASSET_ACCOUNTS]) PGC[o.value] ??= o.label.split(' · ')[1]

const catAccount = (id: string | null | undefined, list: { id: string; account: string }[]) => {
  const a = list.find((c) => c.id === id)?.account
  return a && /^\d{3,}$/.test(a) ? a : undefined
}

/** Cuenta de ingresos de una factura: la elegida, si no la de su categoría, si no la 705. */
export function docLedgerAccount(d: Pick<SalesDoc, 'category' | 'meta'>, settings: Pick<SettingsData, 'income_categories'>): string {
  return d.meta?.ledger_account || catAccount(d.category, settings.income_categories) || '705'
}

/** Cuenta de un gasto: la elegida, si no la de su categoría (o la de inmovilizado si es un bien de inversión). */
export function expenseLedgerAccount(e: Pick<Expense, 'category' | 'meta' | 'is_asset' | 'asset_type'>, settings: Pick<SettingsData, 'expense_categories'>): string {
  const chosen = e.meta?.ledger_account
  if (e.is_asset) return chosen?.startsWith('2') ? chosen : ASSET_TYPES[e.asset_type ?? 'other'].account
  if (chosen && !chosen.startsWith('2')) return chosen
  return catAccount(e.category, settings.expense_categories) || '629'
}

/** Opciones para el selector, con la cuenta actual aunque no esté en la lista. */
export function ledgerOptions(list: LedgerOption[], current: string): LedgerOption[] {
  if (list.some((o) => o.value === current)) return list
  return [{ value: current, label: `${current} · ${accountName(current)}`, group: 'Otras' }, ...list]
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
  const docs = new Map(ctx.docs.map((d) => [d.id, d]))
  const exps = new Map(ctx.expenses.map((e) => [e.id, e]))

  for (const d of ctx.docs.filter((d) => isIncomeDoc(d) && inR(d.issue_date))) {
    const t = docTotals(d)
    const incomeAcc = docLedgerAccount(d, ctx.settings)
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
    const acc = expenseLedgerAccount(e, ctx.settings)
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
      const applied = round2(Number(m.doc_amount ?? m.amount) * docRate(d))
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
