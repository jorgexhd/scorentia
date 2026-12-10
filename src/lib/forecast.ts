// Previsión fiscal: proyecta el año en curso a partir de lo registrado y calcula
// lo que queda por pagar a Hacienda (IVA, 130, retenciones, renta) y la
// regularización de la cuota de autónomos.
import { differenceInCalendarDays, format, subMonths } from 'date-fns'
import { filingResult, gastosSinProvision, pendingAfter303 } from './filings'
import { round2 } from './format'
import { rentaCalc, workIncome, type RentaResult } from './irpf'
import { retaAnalysis, type RetaAnalysis } from './reta'
import {
  activityTotals,
  annualEstimate,
  carryIn303,
  hardToJustify,
  model130,
  model303,
  model303Raw,
  quarterRange,
  taxDeadlines,
  withholdingModel,
  type FinanceCtx,
  type Quarter,
} from './tax'

type Totals = ReturnType<typeof activityTotals>
const ZERO: Totals = { ingresos: 0, gastos: 0, retenciones: 0, extranjeras: 0, conRetencion: 0, cuotasReta: 0 }

const scale = (t: Totals, k: number): Totals => ({
  ingresos: t.ingresos * k,
  gastos: t.gastos * k,
  retenciones: t.retenciones * k,
  extranjeras: t.extranjeras * k,
  conRetencion: t.conRetencion * k,
  cuotasReta: t.cuotasReta * k,
})
const add = (a: Totals, b: Totals): Totals => ({
  ingresos: a.ingresos + b.ingresos,
  gastos: a.gastos + b.gastos,
  retenciones: a.retenciones + b.retenciones,
  extranjeras: a.extranjeras + b.extranjeras,
  conRetencion: a.conRetencion + b.conRetencion,
  cuotasReta: a.cuotasReta + b.cuotasReta,
})

/** Meses (con decimales) transcurridos del año a fecha de hoy. */
function elapsedMonths(year: number, today: string) {
  const ty = Number(today.slice(0, 4))
  if (ty > year) return 12
  if (ty < year) return 0
  const start = new Date(year, 0, 1)
  const days = differenceInCalendarDays(new Date(`${today}T12:00:00`), start) + 1
  const total = differenceInCalendarDays(new Date(year + 1, 0, 1), start)
  return (days / total) * 12
}

function monthsBetween(from: string, to: string) {
  const d = differenceInCalendarDays(new Date(`${to}T12:00:00`), new Date(`${from}T12:00:00`)) + 1
  return Math.max(0, (d / 365.25) * 12)
}

export type PaymentStatus = 'filed' | 'overdue' | 'due' | 'accruing' | 'estimated'

export interface PaymentItem {
  key: string
  date: string | null
  title: string
  detail: string
  models: string[]
  amount: number // > 0 a pagar · < 0 a devolver/compensar
  status: PaymentStatus
}

export interface QuarterForecast {
  q: Quarter
  status: 'past' | 'current' | 'future'
  totals: Totals
  vat: number // resultado del 303 antes de compensar
  vatFinal: number
  m130: number
  withholdings: number
  /** Cifras que salen de lo presentado (normalmente por la gestoría) y, al lado, tu cálculo. */
  filed: {
    by: 'gestoria' | 'self' | null
    totals: boolean
    vat: boolean
    m130: boolean
    mine: { ingresos: number; gastos: number; vatFinal: number; m130: number }
  }
}

export interface Forecast {
  year: number
  today: string
  elapsed: number
  remaining: number
  method: 'run_rate' | 'registered'
  runRateBasis: 'last12' | 'ytd' | 'none'
  monthly: Totals
  registered: Totals
  projected: Totals
  usesQuotaFromSettings: boolean
  quarters: QuarterForecast[]
  renta: RentaResult
  rentaRegistered: RentaResult
  reta: RetaAnalysis
  payments: PaymentItem[]
  /** Pendiente de pagar a Hacienda (positivos sin presentar), estimado. */
  pendingTotal: number
  /** Lo que ya has generado y deberías tener apartado hoy. */
  accruedNow: number
  /** Ahorro mensual recomendado hasta la renta para cubrir lo que falta por generar. */
  monthlySaving: number
  reserveRates: { noRetention: number; withRetention: number }
}

export function forecastYear(ctx: FinanceCtx, year: number, today: string): Forecast {
  const settings = ctx.settings
  const opts = settings.forecast
  const elapsed = elapsedMonths(year, today)
  const remaining = Math.max(0, 12 - elapsed)
  const yearRange: [string, string] = [`${year}-01-01`, `${year}-12-31`]
  const registered = activityTotals(ctx, yearRange)

  // Ritmo mensual: últimos 12 meses si hay historia suficiente; si no, lo que va de año.
  const dates = [...ctx.docs.map((d) => d.issue_date), ...ctx.expenses.map((e) => e.date)].filter(Boolean).sort()
  const firstDate = dates[0]
  const yearAgo = format(subMonths(new Date(`${today}T12:00:00`), 12), 'yyyy-MM-dd')
  let monthly = ZERO
  let runRateBasis: Forecast['runRateBasis'] = 'none'
  if (opts.method === 'run_rate' && remaining > 0) {
    if (firstDate && firstDate <= yearAgo) {
      monthly = scale(activityTotals(ctx, [yearAgo, today]), 1 / 12)
      runRateBasis = 'last12'
    } else if (elapsed >= 1) {
      monthly = scale(activityTotals(ctx, [`${year}-01-01`, today]), 1 / elapsed)
      runRateBasis = 'ytd'
    }
  }
  // Cuota de autónomos: si no hay gastos registrados de esa categoría, se usa la de Ajustes.
  const quota = Number(settings.reta.monthly_quota || 0)
  const usesQuotaFromSettings = registered.cuotasReta === 0 && quota > 0
  if (usesQuotaFromSettings) monthly = { ...monthly, gastos: monthly.gastos + quota, cuotasReta: quota }
  const extraMonthly: Totals = remaining
    ? { ...ZERO, ingresos: (opts.extra_income || 0) / remaining, gastos: (opts.extra_expenses || 0) / remaining }
    : ZERO
  const perMonth = add(monthly, extraMonthly)

  // Trimestres
  const quarters: QuarterForecast[] = []
  const vatYtdMonths = Math.max(1, Math.min(elapsed, 12))
  let vatActualYtd = 0
  for (const q of [1, 2, 3, 4] as Quarter[]) if (quarterRange(year, q)[0] <= today) vatActualYtd += model303Raw(ctx, year, q).resultado
  const vatMonthly = opts.method === 'run_rate' && elapsed >= 1 ? vatActualYtd / vatYtdMonths : 0

  let pendingVat = carryIn303(ctx, year)
  let cum = ZERO
  let anteriores = 0
  // Acumulado del 130 según la gestoría (ingresos, gastos sin provisión y retenciones)
  const filedCum = { ingresos: 0, gastos: 0, retenciones: 0 }
  for (const q of [1, 2, 3, 4] as Quarter[]) {
    const [start, end] = quarterRange(year, q)
    const status: QuarterForecast['status'] = end < today ? 'past' : start <= today ? 'current' : 'future'
    const actual = activityTotals(ctx, [start, end])
    const restMonths = status === 'past' ? 0 : status === 'current' ? monthsBetween(today, end) - 1 / 30 : 3
    let totals = add(actual, scale(perMonth, Math.max(0, restMonths)))
    const mineTotals = totals
    const f130box = settings.filings?.[`130-${year}-${q}`]
    const fb = f130box?.boxes
    let totalsFiled = false
    if (fb && fb['01'] != null && fb['02'] != null) {
      // La gestoría presentó el 130 acumulado: el trimestre es la diferencia con lo anterior
      const ing = Number(fb['01'])
      const gas = gastosSinProvision(Number(fb['02']), ing, settings.taxes)
      const ret = fb['06'] != null ? Number(fb['06']) : filedCum.retenciones + actual.retenciones
      totals = { ...totals, ingresos: round2(ing - filedCum.ingresos), gastos: round2(gas - filedCum.gastos), retenciones: round2(ret - filedCum.retenciones) }
      filedCum.ingresos = ing
      filedCum.gastos = gas
      filedCum.retenciones = ret
      totalsFiled = true
    } else {
      filedCum.ingresos = round2(filedCum.ingresos + totals.ingresos)
      filedCum.gastos = round2(filedCum.gastos + totals.gastos)
      filedCum.retenciones = round2(filedCum.retenciones + totals.retenciones)
    }
    const rawVat = model303Raw(ctx, year, q).resultado
    const vat = round2(rawVat + vatMonthly * Math.max(0, restMonths))
    // Compensación de IVA
    let vatFinal = vat
    let mineVatFinal = vat
    const f303 = settings.filings?.[`303-${year}-${q}`]
    const vatFiled = f303 ? filingResult('303', f303) : null
    if (status === 'past' || vatFiled != null) {
      const m = model303(ctx, year, q)
      mineVatFinal = m.resultadoFinal
      vatFinal = vatFiled ?? m.resultadoFinal
      pendingVat = pendingAfter303(f303) ?? (vatFiled != null && vatFiled >= 0 ? 0 : m.pendienteCompensar)
    } else if (vat > 0 && pendingVat > 0) {
      const c = Math.min(pendingVat, vat)
      vatFinal = round2(vat - c)
      pendingVat = round2(pendingVat - c)
    } else if (vat < 0) pendingVat = round2(pendingVat - vat)
    // 130 acumulado
    cum = add(cum, totals)
    let m130: number
    let mine130: number
    const filed130 = settings.filings?.[`130-${year}-${q}`]
    if (status === 'past' || filed130) {
      const m = model130(ctx, year, q)
      mine130 = m.aIngresar
      m130 = filed130 ? round2(Math.max(0, filingResult('130', filed130) ?? 0)) : m.aIngresar
      anteriores = filed130?.boxes?.['07'] != null ? Number(filed130.boxes['05'] ?? m.anteriores) + Math.max(0, Number(filed130.boxes['07'])) : m.anteriores + (filed130 ? m130 : Math.max(0, m.resultado07))
    } else {
      const pre = cum.ingresos - cum.gastos
      const net = pre - hardToJustify(settings, pre)
      const cuota = Math.max(0, net * (settings.taxes.model130_rate / 100))
      const r07 = cuota - anteriores - cum.retenciones
      m130 = round2(Math.max(0, r07))
      mine130 = m130
      if (r07 > 0) anteriores += r07
    }
    const withholdings = round2(withholdingModel(ctx, year, q, '111').retenciones + withholdingModel(ctx, year, q, '115').retenciones)
    const anyFiled = f303 ?? filed130
    quarters.push({
      q,
      status,
      totals: roundT(totals),
      vat,
      vatFinal: round2(vatFinal),
      m130,
      withholdings,
      filed: {
        by: anyFiled ? (anyFiled.by ?? 'gestoria') : null,
        totals: totalsFiled,
        vat: vatFiled != null,
        m130: !!filed130,
        mine: { ingresos: round2(mineTotals.ingresos), gastos: round2(mineTotals.gastos), vatFinal: round2(mineVatFinal), m130: round2(mine130) },
      },
    })
  }

  const projected = roundT(quarters.reduce((s, q) => add(s, q.totals), ZERO))
  const pagos130 = round2(quarters.reduce((s, q) => s + q.m130, 0))
  const preNet = projected.ingresos - projected.gastos
  const dj = hardToJustify(settings, preNet)
  const work = workIncome(ctx.payrolls ?? [], year)
  const renta = rentaCalc({
    activity: { ingresos: projected.ingresos, gastos: projected.gastos, dificilJustificacion: dj, retenciones: projected.retenciones, extranjeras: projected.extranjeras },
    work,
    pagos130,
    pension: opts.pension || 0,
    taxes: settings.taxes,
    startReduction: (settings.taxes.start_reduction_years ?? []).includes(year),
  })
  const rentaRegistered = annualEstimate(ctx, year)
  const reta = retaAnalysis({
    year,
    activityNet: renta.actividad.rendimiento,
    cuotas: projected.cuotasReta,
    reta: settings.reta,
    activityStart: settings.taxes.activity_start,
  })

  // Calendario de pagos (año anterior pendiente + año actual)
  const filings = settings.filings ?? {}
  const payments: PaymentItem[] = []
  const deadlines = taxDeadlines(year)
  for (const qf of quarters) {
    const dl = deadlines.find((d) => d.q === qf.q)!
    const f303 = filings[`303-${year}-${qf.q}`]
    const f130 = filings[`130-${year}-${qf.q}`]
    const amount = round2(Math.max(0, qf.vatFinal) + qf.m130 + qf.withholdings)
    const filed = Boolean(f303 || f130)
    const status: PaymentStatus = filed
      ? 'filed'
      : qf.status === 'past'
        ? dl.date < today
          ? 'overdue'
          : 'due'
        : qf.status === 'current'
          ? 'accruing'
          : 'estimated'
    const parts = [
      qf.vatFinal > 0 ? `IVA ${fmt(qf.vatFinal)}` : qf.vatFinal < 0 ? `IVA a compensar ${fmt(-qf.vatFinal)}` : null,
      qf.m130 > 0 ? `130 ${fmt(qf.m130)}` : null,
      qf.withholdings > 0 ? `retenciones ${fmt(qf.withholdings)}` : null,
    ].filter(Boolean)
    payments.push({
      key: `q-${year}-${qf.q}`,
      date: dl.date,
      title: `${qf.q}.º trimestre ${year}`,
      detail: filed ? `${(f303 ?? f130)?.by === 'self' ? 'Presentado por ti' : 'Presentado por la gestoría'}${parts.length ? ` · ${parts.join(' · ')}` : ''}` : parts.join(' · ') || 'Sin importe a ingresar',
      models: ['303', '130', ...(qf.withholdings ? ['111/115'] : [])],
      amount: filed ? round2((f303?.amount ?? 0) + (f130?.amount ?? 0)) : amount,
      status,
    })
  }
  // Renta del año anterior si aún no ha llegado junio
  const prevRentaDate = `${year}-06-30`
  const prev = year - 1
  if (today <= prevRentaDate && !filings[`100-${prev}`] && (ctx.docs.some((d) => d.issue_date?.startsWith(String(prev))) || (ctx.payrolls ?? []).some((p) => p.date.startsWith(String(prev))))) {
    const r = annualEstimate(ctx, prev)
    payments.push({
      key: `renta-${prev}`,
      date: prevRentaDate,
      title: `Renta ${prev}`,
      detail: r.resultado >= 0 ? 'Resultado estimado a pagar' : 'Resultado estimado a devolver',
      models: ['100'],
      amount: r.resultado,
      status: 'due',
    })
  }
  const filedRenta = filings[`100-${year}`]
  const rentaFiled = filedRenta ? filingResult('100', filedRenta) : null
  payments.push({
    key: `renta-${year}`,
    date: `${year + 1}-06-30`,
    title: `Renta ${year}`,
    detail: filedRenta
      ? `${filedRenta.by === 'self' ? 'Presentada por ti' : 'Presentada por la gestoría'} · ${(rentaFiled ?? 0) >= 0 ? 'a pagar' : 'a devolver'}`
      : renta.resultado >= 0
        ? 'Diferencia a pagar en la declaración'
        : 'Saldrá a devolver',
    models: ['100'],
    amount: rentaFiled ?? renta.resultado,
    status: filedRenta ? 'filed' : 'estimated',
  })
  if (Math.abs(reta.regularization) >= 1)
    payments.push({
      key: `reta-${year}`,
      date: null,
      title: `Regularización cuota de autónomos ${year}`,
      detail: reta.regularization > 0 ? 'La Seguridad Social te reclamará la diferencia' : 'La Seguridad Social te devolverá la diferencia',
      models: ['RETA'],
      amount: reta.regularization,
      status: 'estimated',
    })
  // Aplazamientos y fraccionamientos pendientes (ya son deuda: cuentan como devengado)
  let debtsOwed = 0
  for (const d of settings.debts ?? []) {
    if (d.paid) continue
    const amount = round2(Number(d.amount) || 0)
    debtsOwed += amount
    payments.push({
      key: `debt-${d.id}`,
      date: d.date,
      title: d.concept || 'Plazo de aplazamiento',
      detail: d.date < today ? 'Plazo vencido sin marcar como pagado' : 'Plazo de aplazamiento o fraccionamiento',
      models: ['Aplazamiento'],
      amount,
      status: d.date < today ? 'overdue' : 'due',
    })
  }
  payments.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))

  const open = payments.filter((p) => p.status !== 'filed' && p.amount > 0)
  const pendingTotal = round2(open.reduce((s, p) => s + p.amount, 0))

  // Ya generado: trimestres sin presentar con datos reales + renta si el año acabase hoy
  let accrued = 0
  for (const qf of quarters) {
    if (qf.status === 'future') continue
    if (filings[`303-${year}-${qf.q}`] || filings[`130-${year}-${qf.q}`]) continue
    const m303 = model303(ctx, year, qf.q).resultadoFinal
    accrued += Math.max(0, m303) + model130(ctx, year, qf.q).aIngresar + qf.withholdings
  }
  accrued += Math.max(0, rentaRegistered.resultado)
  const prevRenta = payments.find((p) => p.key === `renta-${prev}`)
  if (prevRenta && prevRenta.amount > 0) accrued += prevRenta.amount
  if (reta.regularization > 0) accrued += reta.regularization * (Math.min(elapsed, 12) / 12)
  accrued += debtsOwed
  const accruedNow = round2(accrued)

  const rentaDate = new Date(`${year + 1}-06-30T12:00:00`)
  const monthsToRenta = Math.max(1, differenceInCalendarDays(rentaDate, new Date(`${today}T12:00:00`)) / 30.44)
  const monthlySaving = round2(Math.max(0, pendingTotal - accruedNow) / monthsToRenta)

  const marginal = renta.tipoMarginal || 20
  return {
    year,
    today,
    elapsed: round2(elapsed),
    remaining: round2(remaining),
    method: opts.method,
    runRateBasis,
    monthly: roundT(monthly),
    registered,
    projected,
    usesQuotaFromSettings,
    quarters,
    renta,
    rentaRegistered,
    reta,
    payments,
    pendingTotal,
    accruedNow,
    monthlySaving,
    reserveRates: { noRetention: marginal, withRetention: Math.max(0, round2(marginal - settings.taxes.irpf_retention)) },
  }
}

function roundT(t: Totals): Totals {
  return {
    ingresos: round2(t.ingresos),
    gastos: round2(t.gastos),
    retenciones: round2(t.retenciones),
    extranjeras: round2(t.extranjeras),
    conRetencion: round2(t.conRetencion),
    cuotasReta: round2(t.cuotasReta),
  }
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
