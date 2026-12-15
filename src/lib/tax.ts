// Motor fiscal de scorentia. (autónomo en estimación directa simplificada, España).
// Todos los cálculos son orientativos y se basan en los registros introducidos.
import { countryZone } from './countries'
import { pendingAfter303 } from './filings'
import { round2 } from './format'
import { rentaCalc, workIncome, type RentaResult } from './irpf'
import type { AssetType, Contact, DocLine, Expense, Movement, Payroll, SalesDoc, SettingsData } from './types'

/* ───────────── Periodos ───────────── */

export type Quarter = 1 | 2 | 3 | 4

export function quarterRange(year: number, q: Quarter): [string, string] {
  const startMonth = (q - 1) * 3 + 1
  const endMonth = startMonth + 2
  const lastDay = new Date(year, endMonth, 0).getDate()
  return [`${year}-${String(startMonth).padStart(2, '0')}-01`, `${year}-${String(endMonth).padStart(2, '0')}-${lastDay}`]
}
export function yearRange(year: number): [string, string] {
  return [`${year}-01-01`, `${year}-12-31`]
}
export function quarterOf(date: string): Quarter {
  return (Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1) as Quarter
}
export function currentQuarter(): { year: number; q: Quarter } {
  const d = new Date()
  return { year: d.getFullYear(), q: (Math.floor(d.getMonth() / 3) + 1) as Quarter }
}
const inRange = (d: string | null | undefined, [a, b]: [string, string]) => !!d && d >= a && d <= b

/* ───────────── Documentos de venta ───────────── */

export interface VatGroup {
  rate: number
  base: number
  vat: number
}
export interface DocTotals {
  gross: number
  discount: number
  base: number
  vat: number
  irpf: number
  total: number
  byVat: VatGroup[]
  irpfRate: number
  // equivalentes en EUR
  baseEur: number
  vatEur: number
  irpfEur: number
  totalEur: number
  withholdingEur: number
  /** EUR por unidad de la divisa que se aplica de verdad (oficial o el que pusiste a mano). */
  rate: number
}

type FxDoc = Pick<SalesDoc, 'lines' | 'exchange_rate' | 'foreign_withholding'> & Partial<Pick<SalesDoc, 'currency' | 'meta'>>

/** Euros cobrados que escribiste a mano (PayPal, Wise…), o null si se usa el tipo oficial. */
export function manualEur(doc: Partial<Pick<SalesDoc, 'currency' | 'meta'>>): number | null {
  const m = doc.meta
  if (!m || m.fx_mode !== 'manual' || m.fx_eur === undefined || m.fx_eur === null || doc.currency === 'EUR') return null
  const n = Number(m.fx_eur)
  return Number.isFinite(n) ? n : null
}

/** Tipo de cambio efectivo: con el modo manual sale de los euros cobrados ÷ lo que se esperaba cobrar en la divisa. */
function effectiveRate(doc: FxDoc, total: number) {
  const eur = manualEur(doc)
  const net = round2(total - Number(doc.foreign_withholding || 0))
  if (eur !== null && Math.abs(net) >= 0.01) return Math.abs(eur / net)
  return Number(doc.exchange_rate || 1)
}

/** EUR por unidad de la divisa del documento (el oficial o el de tus euros cobrados). */
export function docRate(doc: FxDoc): number {
  return docTotals(doc).rate
}

export function lineBase(l: DocLine) {
  return round2(Number(l.qty || 0) * Number(l.price || 0) * (1 - Number(l.discount || 0) / 100))
}

export function docTotals(doc: FxDoc): DocTotals {
  let gross = 0
  let base = 0
  const vatMap = new Map<number, number>()
  const irpfMap = new Map<number, number>()
  for (const l of doc.lines ?? []) {
    const g = round2(Number(l.qty || 0) * Number(l.price || 0))
    const b = lineBase(l)
    gross += g
    base += b
    vatMap.set(Number(l.vat || 0), (vatMap.get(Number(l.vat || 0)) ?? 0) + b)
    irpfMap.set(Number(l.irpf || 0), (irpfMap.get(Number(l.irpf || 0)) ?? 0) + b)
  }
  const byVat = [...vatMap.entries()]
    .map(([rate, b]) => ({ rate, base: round2(b), vat: round2((b * rate) / 100) }))
    .sort((a, b) => b.rate - a.rate)
  const vat = round2(byVat.reduce((s, g) => s + g.vat, 0))
  const irpf = round2([...irpfMap.entries()].reduce((s, [rate, b]) => s + round2((b * rate) / 100), 0))
  base = round2(base)
  const total = round2(base + vat - irpf)
  const fx = effectiveRate(doc, total)
  const irpfRates = [...irpfMap.keys()].filter((r) => r > 0)
  return {
    gross: round2(gross),
    discount: round2(gross - base),
    base,
    vat,
    irpf,
    total,
    byVat,
    irpfRate: irpfRates.length === 1 ? irpfRates[0] : irpfRates.length ? -1 : 0,
    baseEur: round2(base * fx),
    vatEur: round2(vat * fx),
    irpfEur: round2(irpf * fx),
    totalEur: round2(total * fx),
    withholdingEur: round2(Number(doc.foreign_withholding || 0) * fx),
    rate: fx,
  }
}

/** Documentos que cuentan como ingreso fiscal (devengo por fecha de emisión). */
export function isIncomeDoc(d: SalesDoc) {
  return ['invoice', 'credit_note', 'royalty'].includes(d.doc_type) && !['draft', 'cancelled'].includes(d.status)
}

export type PayState = 'draft' | 'cancelled' | 'paid' | 'partial' | 'pending' | 'overdue'

export function paidAmount(movs: Movement[], key: 'invoice_id' | 'expense_id', id: string) {
  return round2(movs.filter((m) => m[key] === id).reduce((s, m) => s + Number(m.doc_amount ?? Math.abs(m.amount)), 0))
}

export function docPayState(doc: SalesDoc, movs: Movement[], today: string): { state: PayState; paid: number; pending: number } {
  const t = docTotals(doc)
  const paid = paidAmount(movs, 'invoice_id', doc.id)
  const pending = round2(t.total - paid)
  if (doc.status === 'draft') return { state: 'draft', paid, pending }
  if (doc.status === 'cancelled') return { state: 'cancelled', paid, pending: 0 }
  if (Math.abs(t.total) > 0 && Math.abs(pending) < 0.01) return { state: 'paid', paid, pending: 0 }
  if (t.total < 0) return { state: paid !== 0 ? 'paid' : 'pending', paid, pending }
  if (paid > 0) return { state: doc.due_date && doc.due_date < today ? 'overdue' : 'partial', paid, pending }
  if (doc.due_date && doc.due_date < today) return { state: 'overdue', paid, pending }
  return { state: 'pending', paid, pending }
}

/* ───────────── Gastos ───────────── */

export const ASSET_TYPES: Record<AssetType, { label: string; rate: number; account: string }> = {
  computer: { label: 'Equipos informáticos', rate: 26, account: '217' },
  software: { label: 'Aplicaciones informáticas', rate: 26, account: '206' },
  equipment: { label: 'Equipamiento de estudio / audio', rate: 12, account: '213' },
  furniture: { label: 'Mobiliario', rate: 10, account: '216' },
  installation: { label: 'Instalaciones (acústica…)', rate: 10, account: '215' },
  vehicle: { label: 'Elementos de transporte', rate: 16, account: '218' },
  other: { label: 'Otro inmovilizado', rate: 10, account: '219' },
}

export interface ExpenseTotals {
  base: number
  vat: number // IVA pagado al proveedor (solo nacional)
  ispVat: number // IVA autoliquidado (inversión del sujeto pasivo)
  irpf: number
  total: number
  deductibleVat: number
  // EUR
  baseEur: number
  vatEur: number
  ispVatEur: number
  irpfEur: number
  totalEur: number
  deductibleVatEur: number
  /** Gasto deducible en IRPF (si no es inversión). */
  irpfExpenseEur: number
}

/** % del IVA soportado que se deduce: el propio si lo tiene (vivienda afecta), si no la afectación. */
export function vatPct(e: Pick<Expense, 'deductible_pct' | 'meta'>) {
  return Number(e.meta?.vat_pct ?? e.deductible_pct ?? 100) / 100
}

export function expenseTotals(e: Expense): ExpenseTotals {
  const base = round2(Number(e.base || 0))
  const rate = Number(e.vat_rate || 0)
  const vat = e.tax_regime === 'national' ? round2((base * rate) / 100) : 0
  const ispVat = e.tax_regime === 'eu_reverse' || e.tax_regime === 'import_reverse' ? round2((base * rate) / 100) : 0
  const irpf = round2((base * Number(e.irpf_rate || 0)) / 100)
  const total = round2(base + vat - irpf)
  const pct = Number(e.deductible_pct ?? 100) / 100
  const deductibleVat = e.vat_deductible ? round2((vat + ispVat) * vatPct(e)) : 0
  const fx = Number(e.exchange_rate || 1)
  // El IVA no deducible de la parte afecta en el IRPF es más gasto (si el IVA se deduce en menor
  // proporción que la afectación). El IVA de la parte privada no es gasto.
  const nonDeductibleCost = e.vat_deductible ? round2((vat + ispVat) * Math.max(0, pct - vatPct(e))) : round2((vat + ispVat) * pct)
  const irpfExpense = e.is_asset ? 0 : round2(base * pct + nonDeductibleCost)
  return {
    base,
    vat,
    ispVat,
    irpf,
    total,
    deductibleVat,
    baseEur: round2(base * fx),
    vatEur: round2(vat * fx),
    ispVatEur: round2(ispVat * fx),
    irpfEur: round2(irpf * fx),
    totalEur: round2(total * fx),
    deductibleVatEur: round2(deductibleVat * fx),
    irpfExpenseEur: round2(irpfExpense * fx),
  }
}

export function isRealExpense(e: Expense) {
  return !e.recurrence // las plantillas recurrentes no son gastos
}

export function expensePayState(e: Expense, movs: Movement[], today: string): { state: PayState; paid: number; pending: number } {
  const t = expenseTotals(e)
  const paid = paidAmount(movs, 'expense_id', e.id)
  const pending = round2(t.total - paid)
  if (Math.abs(pending) < 0.01) return { state: 'paid', paid, pending: 0 }
  if (paid > 0) return { state: 'partial', paid, pending }
  if (e.due_date && e.due_date < today) return { state: 'overdue', paid, pending }
  return { state: 'pending', paid, pending }
}

/** Amortización fiscal (lineal) de un bien de inversión dentro de un intervalo de fechas. */
export function amortizationIn(e: Expense, [from, to]: [string, string]) {
  if (!e.is_asset) return 0
  const rate = Number(e.asset_rate ?? ASSET_TYPES[e.asset_type ?? 'other'].rate) / 100
  if (rate <= 0) return 0
  const costEur = round2(Number(e.base || 0) * Number(e.exchange_rate || 1) + (e.vat_deductible ? 0 : expenseTotals(e).vatEur + expenseTotals(e).ispVatEur))
  const value = costEur * (Number(e.deductible_pct ?? 100) / 100)
  const start = new Date(e.date)
  const lifeEnd = new Date(start.getTime() + (365 / rate) * 86400000)
  const a = new Date(Math.max(start.getTime(), new Date(from).getTime()))
  const b = new Date(Math.min(lifeEnd.getTime(), new Date(to).getTime() + 86400000))
  const days = Math.max(0, (b.getTime() - a.getTime()) / 86400000)
  return round2((value * rate * days) / 365)
}

export function accumulatedAmortization(e: Expense, until: string) {
  return amortizationIn(e, [e.date, until])
}

/* ───────────── Contexto ───────────── */

export interface FinanceCtx {
  docs: SalesDoc[]
  expenses: Expense[]
  movements: Movement[]
  contacts: Contact[]
  settings: SettingsData
  payrolls?: Payroll[]
}

/** Compra intracomunitaria de bienes (si no se indica, se trata como servicio). */
export function isEuGoods(e: Expense) {
  return e.tax_regime === 'eu_reverse' && e.meta?.eu_kind === 'goods'
}

function contactMap(ctx: FinanceCtx) {
  return new Map(ctx.contacts.map((c) => [c.id, c]))
}

export function incomeDocsIn(ctx: FinanceCtx, range: [string, string]) {
  return ctx.docs.filter((d) => isIncomeDoc(d) && inRange(d.issue_date, range))
}
export function expensesIn(ctx: FinanceCtx, range: [string, string]) {
  return ctx.expenses.filter((e) => isRealExpense(e) && inRange(e.date, range))
}

/** Valor a partir del cual un bien es «bien de inversión» a efectos del IVA (art. 108.Dos.5.º LIVA). */
export const VAT_INVESTMENT_MIN = 3005.06

/** Trimestre ('2026-4') en el que una compra declara su IVA: el de su fecha o el que elegiste. */
export function vatPeriodOf(e: Pick<Expense, 'date' | 'meta'>): string {
  const p = e.meta?.vat_period
  if (p && /^\d{4}-[1-4]$/.test(p)) return p
  return `${e.date.slice(0, 4)}-${quarterOf(e.date)}`
}

/** El trimestre de una fecha y los cuatro siguientes, para declarar el IVA de una factura que llegó tarde. */
export function vatPeriodChoices(date: string): { value: string; label: string }[] {
  let y = Number(date.slice(0, 4))
  let q = quarterOf(date) as number
  const out: { value: string; label: string }[] = []
  for (let i = 0; i < 5; i++) {
    out.push({ value: `${y}-${q}`, label: `${q}T ${y}${i === 0 ? ' (el de su fecha)' : ''}` })
    q += 1
    if (q > 4) {
      q = 1
      y += 1
    }
  }
  return out
}

/** Compras cuyo IVA va en el 303 de ese trimestre. */
export function vatExpensesIn(ctx: FinanceCtx, year: number, q: Quarter) {
  const key = `${year}-${q}`
  return ctx.expenses.filter((e) => isRealExpense(e) && !!e.date && vatPeriodOf(e) === key)
}

/** En el 303, solo es bien de inversión lo que se amortiza y cuesta al menos 3.005,06 €; lo demás va con los gastos corrientes. */
export function isVatInvestment(e: Expense) {
  return !!e.is_asset && Math.abs(expenseTotals(e).baseEur) >= VAT_INVESTMENT_MIN
}

/* ───────────── Modelo 303 · IVA trimestral ───────────── */

export interface Model303 {
  devengado: { rate: number; base: number; vat: number }[]
  intraAdq: { base: number; vat: number } // 10 / 11
  ispOther: { base: number; vat: number } // 12 / 13
  totalDevengado: number // 27
  interiorCorriente: { base: number; vat: number } // 28 / 29
  interiorInversion: { base: number; vat: number } // 30 / 31
  intraCorriente: { base: number; vat: number } // 36 / 37
  intraInversion: { base: number; vat: number } // 38 / 39
  /** Devoluciones y abonos de proveedores: rectificación de deducciones. */
  rectificacion: { base: number; vat: number } // 40 / 41
  totalDeducible: number // 45
  resultado: number // 46
  compensadoAnterior: number // 78
  pendienteCompensar: number // 87
  resultadoFinal: number // 71
  entregasUE: number // 59
  noSujetas: number // 120
  exentas: number
}

const emptyBV = () => ({ base: 0, vat: 0 })

export function model303Raw(ctx: FinanceCtx, year: number, q: Quarter): Omit<Model303, 'compensadoAnterior' | 'pendienteCompensar' | 'resultadoFinal'> {
  const range = quarterRange(year, q)
  const rates = new Map<number, { base: number; vat: number }>()
  let entregasUE = 0
  let noSujetas = 0
  let exentas = 0
  for (const d of incomeDocsIn(ctx, range)) {
    const t = docTotals(d)
    const fx = t.rate
    if (d.tax_regime === 'eu_reverse') entregasUE += t.baseEur
    else if (d.tax_regime === 'export') noSujetas += t.baseEur
    else if (d.tax_regime === 'exempt') exentas += t.baseEur
    else
      for (const g of t.byVat) {
        if (g.rate === 0) {
          exentas += round2(g.base * fx)
          continue
        }
        const cur = rates.get(g.rate) ?? emptyBV()
        cur.base += round2(g.base * fx)
        cur.vat += round2(g.vat * fx)
        rates.set(g.rate, cur)
      }
  }
  const intraAdq = emptyBV()
  const ispOther = emptyBV()
  const interiorCorriente = emptyBV()
  const interiorInversion = emptyBV()
  const intraCorriente = emptyBV()
  const intraInversion = emptyBV()
  const rectificacion = emptyBV()
  // El trimestre del IVA puede no ser el de la fecha (facturas que llegaron tarde)
  for (const e of vatExpensesIn(ctx, year, q)) {
    const t = expenseTotals(e)
    const dedBase = e.vat_deductible ? round2(t.baseEur * vatPct(e)) : 0
    const inv = isVatInvestment(e)
    // Una devolución o un abono del proveedor (importe negativo) no resta de 28-39: rectifica deducciones (40/41)
    const deduct = (bucket: { base: number; vat: number }) => {
      const target = dedBase < 0 || t.deductibleVatEur < 0 ? rectificacion : bucket
      target.base += dedBase
      target.vat += t.deductibleVatEur
    }
    if (e.tax_regime === 'national') {
      if (t.vatEur === 0) continue
      deduct(inv ? interiorInversion : interiorCorriente)
    } else if (e.tax_regime === 'eu_reverse') {
      // 10/11 incluye bienes y servicios; el IVA deducible de los bienes va a 36-39 y el
      // de los servicios a 28-31 (operaciones interiores), según las instrucciones del 303.
      intraAdq.base += t.baseEur
      intraAdq.vat += t.ispVatEur
      const goods = isEuGoods(e)
      deduct(goods ? (inv ? intraInversion : intraCorriente) : inv ? interiorInversion : interiorCorriente)
    } else if (e.tax_regime === 'import_reverse') {
      ispOther.base += t.baseEur
      ispOther.vat += t.ispVatEur
      deduct(inv ? interiorInversion : interiorCorriente)
    }
  }
  const r = (o: { base: number; vat: number }) => ({ base: round2(o.base), vat: round2(o.vat) })
  const devengado = [...rates.entries()].map(([rate, v]) => ({ rate, ...r(v) })).sort((a, b) => a.rate - b.rate)
  const totalDevengado = round2(devengado.reduce((s, x) => s + x.vat, 0) + intraAdq.vat + ispOther.vat)
  const totalDeducible = round2(interiorCorriente.vat + interiorInversion.vat + intraCorriente.vat + intraInversion.vat + rectificacion.vat)
  return {
    devengado,
    intraAdq: r(intraAdq),
    ispOther: r(ispOther),
    totalDevengado,
    interiorCorriente: r(interiorCorriente),
    interiorInversion: r(interiorInversion),
    intraCorriente: r(intraCorriente),
    intraInversion: r(intraInversion),
    rectificacion: r(rectificacion),
    totalDeducible,
    resultado: round2(totalDevengado - totalDeducible),
    entregasUE: round2(entregasUE),
    noSujetas: round2(noSujetas),
    exentas: round2(exentas),
  }
}

const cache303 = new WeakMap<FinanceCtx, Map<string, Model303>>()
const firstYearCache = new WeakMap<FinanceCtx, number>()

function firstDataYear(ctx: FinanceCtx) {
  let y = firstYearCache.get(ctx)
  if (y === undefined) {
    const dates = [...ctx.docs.map((d) => d.issue_date), ...ctx.expenses.map((e) => e.date)].filter(Boolean)
    y = dates.length ? Number(dates.reduce((a, b) => (a < b ? a : b)).slice(0, 4)) : new Date().getFullYear()
    firstYearCache.set(ctx, y)
  }
  return y
}

/**
 * IVA a compensar que llega del 4T del año anterior. Si en ese 4T se pidió la
 * devolución (se marca al presentar el 303), no se arrastra.
 */
export function carryIn303(ctx: FinanceCtx, year: number) {
  const prev = year - 1
  if (prev < firstDataYear(ctx)) return 0
  const filed = ctx.settings.filings?.[`303-${prev}-4`]
  if (filed?.refund) return 0
  // Lo que presentó la gestoría manda sobre el cálculo
  return pendingAfter303(filed) ?? model303(ctx, prev, 4).pendienteCompensar
}

/** 303 con compensación de cuotas negativas de trimestres anteriores (también del año anterior). */
export function model303(ctx: FinanceCtx, year: number, q: Quarter): Model303 {
  const key = `${year}-${q}`
  let cache = cache303.get(ctx)
  if (!cache) cache303.set(ctx, (cache = new Map()))
  const hit = cache.get(key)
  if (hit) return hit
  let pending = carryIn303(ctx, year)
  let out: Model303 | null = null
  for (let i = 1 as Quarter; i <= q; i = (i + 1) as Quarter) {
    const raw = model303Raw(ctx, year, i)
    let compensado = 0
    let final = raw.resultado
    if (raw.resultado > 0 && pending > 0) {
      compensado = Math.min(pending, raw.resultado)
      final = round2(raw.resultado - compensado)
      pending = round2(pending - compensado)
    } else if (raw.resultado < 0) {
      // Q1-Q3: a compensar; Q4: se puede solicitar devolución o compensar el año siguiente
      pending = round2(pending - raw.resultado)
      final = raw.resultado
    }
    out = { ...raw, compensadoAnterior: compensado, pendienteCompensar: pending, resultadoFinal: round2(final) }
    // Trimestres ya presentados: lo que queda por compensar es lo que dijo la gestoría
    if (i < q) {
      const filed = pendingAfter303(ctx.settings.filings?.[`303-${year}-${i}`])
      if (filed != null) pending = filed
    }
  }
  cache.set(key, out!)
  return out!
}

/* ───────────── Modelo 130 · pago fraccionado IRPF ───────────── */

export interface Model130 {
  ingresos: number // 01
  gastos: number // 02
  rendimiento: number // 03
  cuota: number // 04
  anteriores: number // 05
  retenciones: number // 06
  resultado07: number // 07
  deduccion110: number // 13
  aIngresar: number // 19
  detalle: {
    gastosReales: number
    amortizaciones: number
    dificilJustificacion: number
    ingresosConRetencion: number
    ingresosSinRetencion: number
  }
}

function ytd130(ctx: FinanceCtx, year: number, q: Quarter) {
  const range: [string, string] = [`${year}-01-01`, quarterRange(year, q)[1]]
  let ingresos = 0
  let retenciones = 0
  let conRet = 0
  let sinRet = 0
  for (const d of incomeDocsIn(ctx, range)) {
    const t = docTotals(d)
    ingresos += t.baseEur
    retenciones += t.irpfEur
    if (t.irpfEur !== 0) conRet += t.baseEur
    else sinRet += t.baseEur
  }
  let gastosReales = 0
  for (const e of expensesIn(ctx, range)) gastosReales += expenseTotals(e).irpfExpenseEur
  let amort = 0
  for (const e of ctx.expenses.filter((x) => x.is_asset && isRealExpense(x) && x.date <= range[1]))
    amort += amortizationIn(e, range)
  const s = ctx.settings.taxes
  const preNet = ingresos - gastosReales - amort
  const dj = s.hard_to_justify ? Math.min(Math.max(0, preNet) * (s.hard_to_justify_rate / 100), s.hard_to_justify_cap) : 0
  return {
    ingresos: round2(ingresos),
    gastosReales: round2(gastosReales),
    amortizaciones: round2(amort),
    dificilJustificacion: round2(dj),
    retenciones: round2(retenciones),
    conRet: round2(conRet),
    sinRet: round2(sinRet),
  }
}

export function art110Deduction(prevYearNet: number) {
  if (prevYearNet <= 9000) return 100
  if (prevYearNet <= 10000) return 75
  if (prevYearNet <= 11000) return 50
  if (prevYearNet <= 12000) return 25
  return 0
}

export function model130(ctx: FinanceCtx, year: number, q: Quarter): Model130 {
  const rate = ctx.settings.taxes.model130_rate / 100
  let anteriores = 0
  let result: Model130 | null = null
  const prevNet = ctx.settings.taxes.art110_deduction ? annualNet(ctx, year - 1) : Infinity
  const ded = ctx.settings.taxes.art110_deduction ? art110Deduction(prevNet) : 0
  for (let i = 1 as Quarter; i <= q; i = (i + 1) as Quarter) {
    const y = ytd130(ctx, year, i)
    const gastos = round2(y.gastosReales + y.amortizaciones + y.dificilJustificacion)
    const rendimiento = round2(y.ingresos - gastos)
    const cuota = round2(Math.max(0, rendimiento * rate))
    const r07 = round2(cuota - anteriores - y.retenciones)
    const r19 = round2(r07 - ded)
    result = {
      ingresos: y.ingresos,
      gastos,
      rendimiento,
      cuota,
      anteriores: round2(anteriores),
      retenciones: y.retenciones,
      resultado07: r07,
      deduccion110: ded,
      aIngresar: Math.max(0, r19),
      detalle: {
        gastosReales: y.gastosReales,
        amortizaciones: y.amortizaciones,
        dificilJustificacion: y.dificilJustificacion,
        ingresosConRetencion: y.conRet,
        ingresosSinRetencion: y.sinRet,
      },
    }
    // Casilla 05: lo ingresado en trimestres anteriores; si ya se presentó, cuenta lo presentado
    const filed = i < q ? ctx.settings.filings?.[`130-${year}-${i}`] : undefined
    if (filed?.boxes?.['07'] != null) anteriores = Number(filed.boxes['05'] ?? anteriores) + Math.max(0, Number(filed.boxes['07']))
    else if (filed) anteriores += Math.max(0, Number(filed.amount) || 0)
    else if (r07 > 0) anteriores += r07
  }
  return result!
}

/* ───────────── Reserva por ingresos sin retención (EE. UU. y otros extranjeros) ───────────── */

export interface ReserveRow {
  doc: SalesDoc
  contact: Contact | undefined
  baseEur: number
  reserve: number
}

/**
 * Los clientes extranjeros (p. ej. EE. UU.) no practican retención de IRPF. Ese ingreso
 * tributa íntegro en el modelo 130 (20 % del rendimiento), así que conviene apartarlo.
 */
export function noWithholdingReserve(ctx: FinanceCtx, range: [string, string]) {
  const cm = contactMap(ctx)
  const rate = ctx.settings.taxes.foreign_reserve_rate / 100
  const rows: ReserveRow[] = incomeDocsIn(ctx, range)
    .filter((d) => docTotals(d).irpf === 0)
    .map((d) => {
      const t = docTotals(d)
      return { doc: d, contact: d.contact_id ? cm.get(d.contact_id) : undefined, baseEur: t.baseEur, reserve: round2(t.baseEur * rate) }
    })
  const foreign = rows.filter((r) => r.doc.tax_regime === 'export' || r.doc.tax_regime === 'eu_reverse')
  return {
    rows,
    foreign,
    base: round2(rows.reduce((s, r) => s + r.baseEur, 0)),
    reserve: round2(rows.reduce((s, r) => s + r.reserve, 0)),
    foreignBase: round2(foreign.reduce((s, r) => s + r.baseEur, 0)),
    foreignReserve: round2(foreign.reduce((s, r) => s + r.reserve, 0)),
  }
}

/** Reserva sugerida para un documento concreto (para mostrarla en la factura). */
export function docReserve(doc: SalesDoc, settings: SettingsData) {
  const t = docTotals(doc)
  if (t.irpf !== 0 || !['invoice', 'royalty'].includes(doc.doc_type)) return 0
  return round2(t.baseEur * (settings.taxes.foreign_reserve_rate / 100))
}

/* ───────────── Modelos 111 y 115 · retenciones practicadas ───────────── */

export function withholdingModel(ctx: FinanceCtx, year: number, q: Quarter, kind: '111' | '115') {
  const range = quarterRange(year, q)
  const list = expensesIn(ctx, range).filter(
    (e) => Number(e.irpf_rate) > 0 && (kind === '115' ? e.category === 'alquiler' : e.category !== 'alquiler'),
  )
  const perceptores = new Set(list.map((e) => e.contact_id ?? e.id))
  const base = round2(list.reduce((s, e) => s + expenseTotals(e).baseEur, 0))
  const retenciones = round2(list.reduce((s, e) => s + expenseTotals(e).irpfEur, 0))
  return { list, perceptores: perceptores.size, base, retenciones }
}

/* ───────────── Modelo 349 · operaciones intracomunitarias ───────────── */

export type Key349 = 'S' | 'I' | 'A'
export const KEY349_LABEL: Record<Key349, string> = {
  S: 'Servicios prestados',
  I: 'Servicios adquiridos',
  A: 'Bienes adquiridos',
}

export function model349(ctx: FinanceCtx, year: number, q: Quarter) {
  const range = quarterRange(year, q)
  const cm = contactMap(ctx)
  const rows = new Map<string, { contact: Contact | undefined; key: Key349; base: number }>()
  for (const d of incomeDocsIn(ctx, range).filter((d) => d.tax_regime === 'eu_reverse')) {
    const k = `S-${d.contact_id}`
    const cur = rows.get(k) ?? { contact: d.contact_id ? cm.get(d.contact_id) : undefined, key: 'S' as const, base: 0 }
    cur.base = round2(cur.base + docTotals(d).baseEur)
    rows.set(k, cur)
  }
  for (const e of expensesIn(ctx, range).filter((e) => e.tax_regime === 'eu_reverse')) {
    const key: Key349 = isEuGoods(e) ? 'A' : 'I'
    const k = `${key}-${e.contact_id}`
    const cur = rows.get(k) ?? { contact: e.contact_id ? cm.get(e.contact_id) : undefined, key, base: 0 }
    cur.base = round2(cur.base + expenseTotals(e).baseEur)
    rows.set(k, cur)
  }
  return [...rows.values()].sort((a, b) => b.base - a.base)
}

/* ───────────── Modelo 347 · operaciones con terceros > 3.005,06 € ───────────── */

export function model347(ctx: FinanceCtx, year: number) {
  const cm = contactMap(ctx)
  const acc = new Map<string, { contact: Contact; key: 'A' | 'B'; total: number; quarters: number[] }>()
  const add = (contactId: string | null, key: 'A' | 'B', amount: number, date: string) => {
    if (!contactId) return
    const c = cm.get(contactId)
    if (!c || countryZone(c.country) !== 'ES') return
    const k = `${key}-${contactId}`
    const cur = acc.get(k) ?? { contact: c, key, total: 0, quarters: [0, 0, 0, 0] }
    cur.total = round2(cur.total + amount)
    cur.quarters[quarterOf(date) - 1] = round2(cur.quarters[quarterOf(date) - 1] + amount)
    acc.set(k, cur)
  }
  for (const d of incomeDocsIn(ctx, yearRange(year))) {
    const t = docTotals(d)
    if (t.irpf !== 0 || d.tax_regime !== 'national') continue // operaciones con retención excluidas
    add(d.contact_id, 'B', round2(t.baseEur + t.vatEur), d.issue_date)
  }
  for (const e of expensesIn(ctx, yearRange(year))) {
    const t = expenseTotals(e)
    if (t.irpf !== 0 || e.tax_regime !== 'national') continue
    add(e.contact_id, 'A', round2(t.baseEur + t.vatEur), e.date)
  }
  return [...acc.values()].filter((r) => Math.abs(r.total) > 3005.06).sort((a, b) => b.total - a.total)
}

/* ───────────── Modelo 390 · resumen anual IVA ───────────── */

export function model390(ctx: FinanceCtx, year: number) {
  const qs = ([1, 2, 3, 4] as Quarter[]).map((q) => model303Raw(ctx, year, q))
  const sum = (f: (m: (typeof qs)[number]) => number) => round2(qs.reduce((s, m) => s + f(m), 0))
  const rates = new Map<number, { base: number; vat: number }>()
  for (const m of qs)
    for (const d of m.devengado) {
      const cur = rates.get(d.rate) ?? emptyBV()
      cur.base = round2(cur.base + d.base)
      cur.vat = round2(cur.vat + d.vat)
      rates.set(d.rate, cur)
    }
  return {
    quarters: qs,
    devengado: [...rates.entries()].map(([rate, v]) => ({ rate, ...v })).sort((a, b) => a.rate - b.rate),
    totalDevengado: sum((m) => m.totalDevengado),
    totalDeducible: sum((m) => m.totalDeducible),
    resultado: sum((m) => m.resultado),
    entregasUE: sum((m) => m.entregasUE),
    noSujetas: sum((m) => m.noSujetas),
    volumen: sum((m) => m.devengado.reduce((s, d) => s + d.base, 0) + m.entregasUE + m.noSujetas + m.exentas),
  }
}

/* ───────────── Renta anual (modelo 100) · estimación orientativa ───────────── */

/** Totales de la actividad en un intervalo (criterio IRPF). */
export function activityTotals(ctx: FinanceCtx, range: [string, string]) {
  let ingresos = 0
  let retenciones = 0
  let extranjeras = 0
  let conRet = 0
  for (const d of incomeDocsIn(ctx, range)) {
    const t = docTotals(d)
    ingresos += t.baseEur
    retenciones += t.irpfEur
    extranjeras += t.withholdingEur
    if (t.irpfEur !== 0) conRet += t.baseEur
  }
  let gastos = 0
  let cuotasReta = 0
  for (const e of expensesIn(ctx, range)) {
    const t = expenseTotals(e)
    gastos += t.irpfExpenseEur
    if (e.category === 'seguridad_social') cuotasReta += t.irpfExpenseEur
  }
  for (const e of ctx.expenses.filter((x) => x.is_asset && isRealExpense(x) && x.date <= range[1])) gastos += amortizationIn(e, range)
  return {
    ingresos: round2(ingresos),
    gastos: round2(gastos),
    retenciones: round2(retenciones),
    extranjeras: round2(extranjeras),
    conRetencion: round2(conRet),
    cuotasReta: round2(cuotasReta),
  }
}

/** Provisión de gastos de difícil justificación sobre un rendimiento previo. */
export function hardToJustify(settings: SettingsData, preNet: number) {
  const s = settings.taxes
  return s.hard_to_justify ? round2(Math.min(Math.max(0, preNet) * (s.hard_to_justify_rate / 100), s.hard_to_justify_cap)) : 0
}

export function annualNet(ctx: FinanceCtx, year: number) {
  const y = ytd130(ctx, year, 4)
  return round2(y.ingresos - y.gastosReales - y.amortizaciones - y.dificilJustificacion)
}

/** Renta con lo registrado del año (actividad + nóminas + pagos del 130). */
export function annualEstimate(ctx: FinanceCtx, year: number, pension = ctx.settings.forecast?.pension ?? 0): RentaResult {
  const a = activityTotals(ctx, yearRange(year))
  let pagos = 0
  for (const q of [1, 2, 3, 4] as Quarter[]) {
    const filed = ctx.settings.filings?.[`130-${year}-${q}`]
    pagos += filed ? Math.max(0, Number(filed.amount) || 0) : model130Quarter(ctx, year, q)
  }
  return rentaCalc({
    activity: {
      ingresos: a.ingresos,
      gastos: a.gastos,
      dificilJustificacion: hardToJustify(ctx.settings, a.ingresos - a.gastos),
      retenciones: a.retenciones,
      extranjeras: a.extranjeras,
    },
    work: workIncome(ctx.payrolls ?? [], year),
    pagos130: round2(pagos),
    pension,
    taxes: ctx.settings.taxes,
    startReduction: (ctx.settings.taxes.start_reduction_years ?? []).includes(year),
  })
}

/** Importe a ingresar de un trimestre concreto del 130 (no acumulado). */
export function model130Quarter(ctx: FinanceCtx, year: number, q: Quarter) {
  return model130(ctx, year, q).aIngresar
}

/* ───────────── Calendario fiscal ───────────── */

export interface TaxDeadline {
  date: string
  start: string
  title: string
  models: string[]
  period: string
  year: number
  q?: Quarter
}

export function taxDeadlines(year: number): TaxDeadline[] {
  const list: TaxDeadline[] = [
    { start: `${year}-04-01`, date: `${year}-04-20`, title: '1.er trimestre', models: ['303', '130', '111', '115', '349'], period: `1T ${year}`, year, q: 1 },
    { start: `${year}-04-02`, date: `${year}-06-30`, title: 'Declaración de la renta', models: ['100'], period: `${year - 1}`, year: year - 1 },
    { start: `${year}-07-01`, date: `${year}-07-20`, title: '2.º trimestre', models: ['303', '130', '111', '115', '349'], period: `2T ${year}`, year, q: 2 },
    { start: `${year}-10-01`, date: `${year}-10-20`, title: '3.er trimestre', models: ['303', '130', '111', '115', '349'], period: `3T ${year}`, year, q: 3 },
    { start: `${year + 1}-01-01`, date: `${year + 1}-01-30`, title: '4.º trimestre y resúmenes anuales', models: ['303', '130', '111', '115', '349', '390', '190', '180'], period: `4T ${year}`, year, q: 4 },
    { start: `${year + 1}-02-01`, date: `${year + 1}-02-28`, title: 'Operaciones con terceros', models: ['347'], period: `${year}`, year },
  ]
  return list.sort((a, b) => a.date.localeCompare(b.date))
}

export function nextDeadline(today: string) {
  const y = Number(today.slice(0, 4))
  return [...taxDeadlines(y - 1), ...taxDeadlines(y)]
    .filter((d) => d.date >= today && d.models.includes('303'))
    .sort((a, b) => a.date.localeCompare(b.date))[0]
}

/* ───────────── Resúmenes para el dashboard ───────────── */

export function periodSummary(ctx: FinanceCtx, range: [string, string]) {
  let ingresos = 0
  let gastos = 0
  let vatOut = 0
  let vatIn = 0
  let retenciones = 0
  for (const d of incomeDocsIn(ctx, range)) {
    const t = docTotals(d)
    ingresos += t.baseEur
    vatOut += t.vatEur
    retenciones += t.irpfEur
  }
  for (const e of expensesIn(ctx, range)) {
    const t = expenseTotals(e)
    gastos += e.is_asset ? 0 : t.irpfExpenseEur
    vatIn += t.deductibleVatEur - t.ispVatEur * (e.vat_deductible ? vatPct(e) : 0)
  }
  for (const e of ctx.expenses.filter((x) => x.is_asset && isRealExpense(x) && x.date <= range[1])) gastos += amortizationIn(e, range)
  return {
    ingresos: round2(ingresos),
    gastos: round2(gastos),
    beneficio: round2(ingresos - gastos),
    vatOut: round2(vatOut),
    vatIn: round2(vatIn),
    retenciones: round2(retenciones),
  }
}

export function monthlySeries(ctx: FinanceCtx, year: number) {
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i, ingresos: 0, gastos: 0 }))
  for (const d of incomeDocsIn(ctx, yearRange(year))) months[Number(d.issue_date.slice(5, 7)) - 1].ingresos += docTotals(d).baseEur
  for (const e of expensesIn(ctx, yearRange(year))) {
    const t = expenseTotals(e)
    months[Number(e.date.slice(5, 7)) - 1].gastos += e.is_asset ? t.baseEur : t.irpfExpenseEur
  }
  return months.map((m) => ({ ...m, ingresos: round2(m.ingresos), gastos: round2(m.gastos) }))
}
