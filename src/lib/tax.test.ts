import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DEFAULT_SETTINGS } from './defaults'
import { docLedgerAccount, expenseLedgerAccount, journal, trialBalance } from './accounting'
import {
  amortizationIn,
  docPayState,
  docTotals,
  expenseTotals,
  model130,
  model303,
  model303Raw,
  model347,
  vatPeriodChoices,
  model349,
  noWithholdingReserve,
  withholdingModel,
  type FinanceCtx,
} from './tax'
import { TABLE_COLUMNS, type Contact, type Expense, type Payroll, type SalesDoc } from './types'
import { reducedRetentionUntil, rentaCalc, workIncome, workReduction } from './irpf'
import { retaAnalysis } from './reta'
import { forecastYear } from './forecast'
import { homePcts } from './home'

const contact = (id: string, country: string, extra: Partial<Contact> = {}): Contact =>
  ({ id, name: id, country, is_company: true, tax_regime: 'auto', kind: 'client', currency: 'EUR', language: 'es', tags: [], active: true, ...extra }) as Contact

const doc = (p: Partial<SalesDoc>): SalesDoc =>
  ({
    id: Math.random().toString(36).slice(2),
    doc_type: 'invoice',
    status: 'issued',
    currency: 'EUR',
    exchange_rate: 1,
    tax_regime: 'national',
    lines: [],
    foreign_withholding: 0,
    meta: {},
    issue_date: '2026-02-10',
    ...p,
  }) as SalesDoc

const exp = (p: Partial<Expense>): Expense =>
  ({
    id: Math.random().toString(36).slice(2),
    date: '2026-02-15',
    concept: 'Gasto',
    category: 'software',
    base: 100,
    vat_rate: 21,
    irpf_rate: 0,
    tax_regime: 'national',
    deductible_pct: 100,
    vat_deductible: true,
    currency: 'EUR',
    exchange_rate: 1,
    is_asset: false,
    recurrence: null,
    tags: [],
    ...p,
  }) as Expense

const line = (price: number, vat = 21, irpf = 15) => ({ id: 'l', concept: 'Cue', qty: 1, price, discount: 0, vat, irpf })

describe('totales de documento', () => {
  it('calcula base, IVA, IRPF y total', () => {
    const t = docTotals(doc({ lines: [line(1000), { ...line(500), discount: 10 }] }))
    expect(t.base).toBe(1450)
    expect(t.vat).toBe(304.5)
    expect(t.irpf).toBe(217.5)
    expect(t.total).toBe(1537)
  })
  it('convierte a euros con el tipo de cambio', () => {
    const t = docTotals(doc({ currency: 'USD', exchange_rate: 0.9, lines: [line(2000, 0, 0)] }))
    expect(t.baseEur).toBe(1800)
  })
  it('estado de cobro', () => {
    const d = doc({ lines: [line(1000)], due_date: '2026-01-01' })
    expect(docPayState(d, [], '2026-03-01').state).toBe('overdue')
    const m = { id: 'm', invoice_id: d.id, amount: 1060, doc_amount: 1060 } as any
    expect(docPayState(d, [m], '2026-03-01').state).toBe('paid')
  })
})

describe('gastos', () => {
  it('IVA deducible con afectación parcial', () => {
    const t = expenseTotals(exp({ base: 100, deductible_pct: 50 }))
    expect(t.vat).toBe(21)
    expect(t.deductibleVat).toBe(10.5)
    expect(t.irpfExpenseEur).toBe(50)
  })
  it('inversión del sujeto pasivo', () => {
    const t = expenseTotals(exp({ base: 200, tax_regime: 'import_reverse' }))
    expect(t.vat).toBe(0)
    expect(t.ispVat).toBe(42)
    expect(t.total).toBe(200)
  })
  it('amortiza un año completo', () => {
    const e = exp({ base: 2600, is_asset: true, asset_type: 'computer', asset_rate: 26, date: '2026-01-01' })
    expect(amortizationIn(e, ['2026-01-01', '2026-12-31'])).toBeCloseTo(676, 0)
  })
})

describe('modelos', () => {
  const es = contact('es', 'ES')
  const us = contact('us', 'US')
  const de = contact('de', 'DE')
  const ctx: FinanceCtx = {
    contacts: [es, us, de],
    settings: { ...DEFAULT_SETTINGS, taxes: { ...DEFAULT_SETTINGS.taxes, hard_to_justify: false } },
    movements: [],
    docs: [
      doc({ contact_id: 'es', lines: [line(1000)] }),
      doc({ contact_id: 'us', tax_regime: 'export', currency: 'USD', exchange_rate: 0.9, lines: [line(2000, 0, 0)] }),
      doc({ contact_id: 'de', tax_regime: 'eu_reverse', lines: [line(500, 0, 0)] }),
      doc({ status: 'draft', lines: [line(9999)] }),
    ],
    expenses: [exp({ base: 100 }), exp({ base: 50, tax_regime: 'eu_reverse', contact_id: 'de' }), exp({ base: 300, irpf_rate: 15, category: 'gestoria', contact_id: 'es' })],
  }

  it('303 separa nacional, UE y no sujetas', () => {
    const m = model303(ctx, 2026, 1)
    expect(m.devengado).toEqual([{ rate: 21, base: 1000, vat: 210 }])
    expect(m.noSujetas).toBe(1800)
    expect(m.entregasUE).toBe(500)
    expect(m.intraAdq.vat).toBe(10.5)
    expect(m.totalDevengado).toBe(220.5)
    expect(m.totalDeducible).toBe(21 + 10.5 + 63)
    expect(m.resultado).toBe(220.5 - 94.5)
  })

  it('130: 20 % del rendimiento menos retenciones', () => {
    const m = model130(ctx, 2026, 1)
    expect(m.ingresos).toBe(3300)
    expect(m.gastos).toBe(450)
    expect(m.rendimiento).toBe(2850)
    expect(m.cuota).toBe(570)
    expect(m.retenciones).toBe(150)
    expect(m.aIngresar).toBe(420)
    expect(m.detalle.ingresosSinRetencion).toBe(2300)
  })

  it('130 acumulado descuenta pagos anteriores', () => {
    const ctx2 = { ...ctx, docs: [...ctx.docs, doc({ contact_id: 'us', tax_regime: 'export', issue_date: '2026-05-01', lines: [line(1000, 0, 0)] })] }
    const q2 = model130(ctx2, 2026, 2)
    expect(q2.anteriores).toBe(420)
    expect(q2.cuota).toBe(770)
    expect(q2.aIngresar).toBe(200)
  })

  it('reserva del 20 % para ingresos sin retención', () => {
    const r = noWithholdingReserve(ctx, ['2026-01-01', '2026-03-31'])
    expect(r.foreignBase).toBe(2300)
    expect(r.foreignReserve).toBe(460)
  })

  it('111, 349 y 347', () => {
    expect(withholdingModel(ctx, 2026, 1, '111').retenciones).toBe(45)
    const m349 = model349(ctx, 2026, 1)
    expect(m349.map((r) => r.key).sort()).toEqual(['I', 'S'])
    expect(model347(ctx, 2026)).toEqual([])
  })

  it('la contabilidad cuadra', () => {
    const tb = trialBalance(journal(ctx, ['2026-01-01', '2026-12-31']))
    const debit = tb.reduce((s, r) => s + r.debit, 0)
    const credit = tb.reduce((s, r) => s + r.credit, 0)
    expect(Math.abs(debit - credit)).toBeLessThan(0.02)
  })
})

describe('esquema SQL', () => {
  it('las columnas del código coinciden con supabase/schema.sql', () => {
    const sql = readFileSync(path.resolve(import.meta.dirname, '../../supabase/schema.sql'), 'utf8')
    for (const [table, cols] of Object.entries(TABLE_COLUMNS)) {
      const m = sql.match(new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`))
      expect(m, table).toBeTruthy()
      const sqlCols = m![1]
        .split('\n')
        .map((l) => l.trim().split(/\s+/)[0])
        .filter((c) => c && /^[a-z_]+$/.test(c))
      expect(sqlCols.sort(), table).toEqual([...cols].sort())
    }
  })
})

describe('IVA entre años y compras UE', () => {
  const de = contact('de', 'DE')
  const base: FinanceCtx = {
    contacts: [de],
    settings: DEFAULT_SETTINGS,
    movements: [],
    docs: [doc({ issue_date: '2026-02-10', lines: [line(100)] })],
    expenses: [exp({ date: '2025-11-10', base: 1000 })], // 4T 2025: 210 € de IVA a compensar
  }

  it('arrastra el IVA a compensar del 4T al año siguiente', () => {
    expect(model303(base, 2025, 4).resultadoFinal).toBe(-210)
    const q1 = model303(base, 2026, 1)
    expect(q1.compensadoAnterior).toBe(21)
    expect(q1.resultadoFinal).toBe(0)
    expect(q1.pendienteCompensar).toBe(189)
  })

  it('no arrastra si en el 4T se pidió la devolución', () => {
    const ctx = { ...base, settings: { ...DEFAULT_SETTINGS, filings: { '303-2025-4': { filed_at: '2026-01-20', amount: 0, movement_id: null, refund: true } } } }
    expect(model303(ctx, 2026, 1).resultadoFinal).toBe(21)
  })

  it('bienes de la UE: casillas 36-37 y clave A del 349; servicios: 28-29 y clave I', () => {
    const ctx: FinanceCtx = {
      ...base,
      docs: [],
      expenses: [
        exp({ base: 200, tax_regime: 'eu_reverse', contact_id: 'de', meta: { eu_kind: 'goods' } }),
        exp({ base: 100, tax_regime: 'eu_reverse', contact_id: 'de', meta: { eu_kind: 'services' } }),
      ],
    }
    const m = model303(ctx, 2026, 1)
    expect(m.intraAdq).toEqual({ base: 300, vat: 63 })
    expect(m.intraCorriente).toEqual({ base: 200, vat: 42 })
    expect(m.interiorCorriente).toEqual({ base: 100, vat: 21 })
    expect(m.resultado).toBe(0)
    expect(model349(ctx, 2026, 1).map((r) => `${r.key}:${r.base}`).sort()).toEqual(['A:200', 'I:100'])
  })
})

describe('renta: escalas, nóminas y reducciones', () => {
  const taxes = DEFAULT_SETTINGS.taxes
  const noWork = workIncome([], 2026)
  const activity = (net: number) => ({ ingresos: net, gastos: 0, dificilJustificacion: 0, retenciones: 0, extranjeras: 0 })

  it('escala estatal + autonómica general', () => {
    const r = rentaCalc({ activity: activity(30000), work: noWork, pagos130: 0, pension: 0, taxes })
    expect(r.cuotaEstatal).toBe(3055.5)
    expect(r.cuotaAutonomica).toBe(3055.5)
    expect(r.tipoMarginal).toBe(30)
  })

  it('escala de la Comunidad de Madrid', () => {
    const r = rentaCalc({ activity: activity(30000), work: noWork, pagos130: 0, pension: 0, taxes: { ...taxes, region: 'madrid' } })
    expect(r.cuotaAutonomica).toBe(2675.18)
  })

  it('nóminas: cotizaciones, 2.000 € y certificado anual en lugar de nóminas sueltas', () => {
    const p = (x: Partial<Payroll>): Payroll =>
      ({ id: Math.random().toString(36), kind: 'payslip', date: '2026-03-31', employer_name: 'Empresa', gross: 1500, in_kind: 0, exempt: 0, ss_employee: 100, irpf_withheld: 150, net: 1250, ...x }) as Payroll
    const slips = [p({}), p({ date: '2026-04-30' })]
    const w = workIncome(slips, 2026)
    expect(w.ingresos).toBe(3000)
    expect(w.cotizaciones).toBe(200)
    expect(w.otrosGastos).toBe(2000)
    expect(w.rendimientoNeto).toBe(800)
    expect(w.retenciones).toBe(300)
    const withCert = workIncome([...slips, p({ kind: 'certificate', date: '2027-01-20', period_end: '2026-12-31', gross: 18000, ss_employee: 1150, irpf_withheld: 2000 })], 2026)
    expect(withCert.rows).toHaveLength(1)
    expect(withCert.ingresos).toBe(18000)
    expect(workReduction(14000)).toBe(7302)
    expect(workReduction(25000)).toBe(0)
  })

  it('la reducción del trabajo no se aplica si la actividad supera 6.500 €', () => {
    const w = { ...noWork, rows: [], ingresos: 12000, cotizaciones: 760, otrosGastos: 2000, rendimientoNeto: 9240, retenciones: 600 }
    expect(rentaCalc({ activity: activity(5000), work: w, pagos130: 0, pension: 0, taxes }).trabajo.reduccion).toBe(7302)
    expect(rentaCalc({ activity: activity(20000), work: w, pagos130: 0, pension: 0, taxes }).trabajo.reduccion).toBe(0)
  })

  it('el 7 % dura el año de alta y los dos siguientes', () => {
    expect(reducedRetentionUntil('2024-05-01')).toBe('2026-12-31')
  })
})

describe('cuota de autónomos', () => {
  it('calcula el tramo y la regularización', () => {
    const r = retaAnalysis({ year: 2026, activityNet: 24000, cuotas: 3600, reta: { base: 950.98, monthly_quota: null, flat_rate_until: null }, activityStart: '2020-01-01' })
    expect(r.computableYear).toBe(25668)
    expect(r.computableMonthly).toBe(2139)
    expect(r.bracket).toMatchObject({ table: 'general', n: 6, min: 1274.51 })
    expect(r.regularization).toBe(1222.94)
    expect(r.recommendedQuota).toBe(401.47)
  })

  it('la tarifa plana no se regulariza', () => {
    const r = retaAnalysis({ year: 2026, activityNet: 24000, cuotas: 960, reta: { base: 950.98, monthly_quota: null, flat_rate_until: '2027-03-31' }, activityStart: '2026-04-01' })
    expect(r.months).toBe(9)
    expect(r.flatMonths).toBe(9)
    expect(r.regularization).toBe(0)
  })
})

describe('previsión', () => {
  it('con «solo lo registrado» la proyección coincide con lo registrado', () => {
    const ctx: FinanceCtx = {
      contacts: [contact('us', 'US')],
      settings: { ...DEFAULT_SETTINGS, forecast: { ...DEFAULT_SETTINGS.forecast, method: 'registered' } },
      movements: [],
      docs: [doc({ contact_id: 'us', tax_regime: 'export', issue_date: '2026-03-10', lines: [line(10000, 0, 0)] })],
      expenses: [exp({ base: 1000, date: '2026-05-01' })],
    }
    const f = forecastYear(ctx, 2026, '2026-12-09')
    expect(f.projected.ingresos).toBe(10000)
    expect(f.quarters[0].m130).toBe(1900) // 20 % de (10.000 − 5 % difícil justificación)
    expect(f.payments.some((p) => p.key === 'renta-2026')).toBe(true)
  })
})

describe('vivienda afecta, reducción por inicio y aplazamientos', () => {
  const home = { periods: [{ from: '2026-08-01', work_m2: 25, total_m2: 140 }, { from: '2024-02-01', work_m2: 6, total_m2: 140 }] }

  it('suministros: 30 % de la proporción en IRPF y la proporción en IVA', () => {
    expect(homePcts({ home }, '2025-05-01', 'supplies')).toEqual({ irpf: 1.29, vat: 4.29 })
    expect(homePcts({ home }, '2026-09-01', 'supplies')).toEqual({ irpf: 5.36, vat: 17.86 })
    expect(homePcts({ home }, '2026-09-01', 'property')).toEqual({ irpf: 17.86, vat: 17.86 })
    expect(homePcts({ home }, '2024-01-10', 'supplies')).toEqual({ irpf: 1.29, vat: 4.29 })
    expect(homePcts({ home: { periods: [] } }, '2025-01-01', 'supplies')).toBeNull()
  })

  it('el IVA de la vivienda se deduce con su propio %', () => {
    const t = expenseTotals(exp({ base: 100, deductible_pct: 1.29, meta: { home: 'supplies', vat_pct: 4.29 } }))
    expect(t.deductibleVat).toBe(0.9)
    expect(t.irpfExpenseEur).toBe(1.29)
    const m = model303({ ...ctxBase(), expenses: [exp({ base: 100, deductible_pct: 1.29, meta: { vat_pct: 4.29 } })] }, 2026, 1)
    expect(m.interiorCorriente).toEqual({ base: 4.29, vat: 0.9 })
  })

  it('reducción del 20 % por inicio y mínimo autonómico valenciano', () => {
    const work = { ...workIncome([], 2026), ingresos: 6400, cotizaciones: 100, otrosGastos: 2000, rendimientoNeto: 4300, retenciones: 130 }
    const r = rentaCalc({
      activity: { ingresos: 30000, gastos: 3000, dificilJustificacion: 1350, retenciones: 0, extranjeras: 0 },
      work,
      pagos130: 0,
      pension: 0,
      taxes: { ...DEFAULT_SETTINGS.taxes, region: 'valencia' },
      startReduction: true,
    })
    expect(r.actividad.reduccionInicio).toBe(5130)
    expect(r.baseLiquidable).toBe(24820)
    expect(r.minimoAutonomico).toBe(6105)
    expect(r.cuotaEstatal).toBe(2278.5)
    expect(r.cuotaAutonomica).toBe(2153.55)
  })

  it('el 130 encadena lo ya presentado (casilla 05) y la renta usa los pagos reales', () => {
    const ctx: FinanceCtx = {
      ...ctxBase(),
      settings: { ...DEFAULT_SETTINGS, filings: { '130-2026-1': { filed_at: '2026-04-20', amount: 1234.56, movement_id: null } } },
      docs: [doc({ issue_date: '2026-02-10', tax_regime: 'export', lines: [line(10000, 0, 0)] }), doc({ issue_date: '2026-05-10', tax_regime: 'export', lines: [line(5000, 0, 0)] })],
    }
    expect(model130(ctx, 2026, 2).anteriores).toBe(1234.56)
  })

  it('los plazos de aplazamiento pendientes cuentan en la previsión', () => {
    const ctx: FinanceCtx = {
      ...ctxBase(),
      settings: { ...DEFAULT_SETTINGS, debts: [{ id: 'a', concept: 'Fraccionamiento 130', date: '2027-01-20', amount: 540.47, paid: false }, { id: 'b', concept: 'Pagado', date: '2026-11-20', amount: 536.91, paid: true }] },
    }
    const f = forecastYear(ctx, 2026, '2026-12-09')
    expect(f.payments.filter((p) => p.key.startsWith('debt-')).map((p) => p.key)).toEqual(['debt-a'])
    expect(f.pendingTotal).toBeGreaterThanOrEqual(540.47)
  })
})

function ctxBase(): FinanceCtx {
  return { contacts: [], settings: DEFAULT_SETTINGS, movements: [], docs: [], expenses: [] }
}

describe('303: devoluciones, bienes de inversión y facturas que llegan tarde', () => {
  it('una devolución del proveedor va a rectificación de deducciones (40/41), no resta de la 28', () => {
    const ctx = { ...ctxBase(), expenses: [exp({ base: 500, date: '2026-07-10' }), exp({ base: -2000, date: '2026-07-20', concept: 'Ordenador devuelto' })] }
    const m = model303Raw(ctx, 2026, 3)
    expect(m.interiorCorriente).toEqual({ base: 500, vat: 105 })
    expect(m.rectificacion).toEqual({ base: -2000, vat: -420 })
    expect(m.totalDeducible).toBe(-315)
  })

  it('solo es bien de inversión en el IVA desde 3.005,06 €', () => {
    const ctx = {
      ...ctxBase(),
      expenses: [
        exp({ base: 2500, date: '2026-09-01', is_asset: true, asset_type: 'computer', asset_rate: 26 }),
        exp({ base: 4000, date: '2026-09-02', is_asset: true, asset_type: 'equipment', asset_rate: 12 }),
        exp({ base: 1500, date: '2026-09-03', tax_regime: 'eu_reverse', is_asset: true, asset_type: 'furniture', asset_rate: 10, meta: { eu_kind: 'goods' } }),
      ],
    }
    const m = model303Raw(ctx, 2026, 3)
    expect(m.interiorCorriente.base).toBe(2500)
    expect(m.interiorInversion.base).toBe(4000)
    expect(m.intraCorriente.base).toBe(1500)
    expect(m.intraInversion.base).toBe(0)
  })

  it('el IVA de una factura que llegó tarde se puede declarar en un trimestre posterior; el IRPF sigue en su fecha', () => {
    const late = exp({ base: 1000, date: '2026-09-11', meta: { vat_period: '2026-4' } })
    const ctx = { ...ctxBase(), expenses: [late] }
    expect(model303Raw(ctx, 2026, 3).totalDeducible).toBe(0)
    expect(model303Raw(ctx, 2026, 4).totalDeducible).toBe(210)
    expect(model130(ctx, 2026, 3).detalle.gastosReales).toBe(1000)
    expect(vatPeriodChoices('2026-11-30').map((o) => o.value)).toEqual(['2026-4', '2027-1', '2027-2', '2027-3', '2027-4'])
  })
})

describe('cuenta contable', () => {
  it('por defecto la de la categoría (705); se puede elegir otra y el diario la usa', () => {
    const settings = DEFAULT_SETTINGS
    const d = doc({ category: 'composicion', lines: [line(1000, 21, 0)] })
    expect(docLedgerAccount(d, settings)).toBe('705')
    const d2 = { ...d, id: 'x2', meta: { ledger_account: '759' } }
    expect(docLedgerAccount(d2, settings)).toBe('759')
    const j = journal({ ...ctxBase(), docs: [d2] }, ['2026-01-01', '2026-12-31'])
    expect(j[0].lines.find((l) => l.credit === 1000)?.account).toBe('759')
  })
  it('en un bien de inversión manda la cuenta de inmovilizado', () => {
    const settings = DEFAULT_SETTINGS
    expect(expenseLedgerAccount(exp({ is_asset: true, asset_type: 'computer', meta: { ledger_account: '628' } }), settings)).toBe('217')
    expect(expenseLedgerAccount(exp({ meta: { ledger_account: '623' } }), settings)).toBe('623')
  })
})

