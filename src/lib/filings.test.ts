import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './defaults'
import { compareBoxes, filingResult, gastosSinProvision, myBoxes130, myBoxes303, pendingAfter303 } from './filings'
import { forecastYear } from './forecast'
import { model130, model303, type FinanceCtx } from './tax'
import type { Contact, Expense, Filing, SalesDoc } from './types'

// Cifras inventadas: solo comprueban la mecánica.
const es = {
  id: 'es',
  name: 'Cliente',
  country: 'ES',
  is_company: true,
  tax_regime: 'auto',
  kind: 'client',
  currency: 'EUR',
  language: 'es',
  tags: [],
  active: true,
} as unknown as Contact

const invoice = (issue_date: string, price: number): SalesDoc =>
  ({
    id: Math.random().toString(36).slice(2),
    doc_type: 'invoice',
    status: 'issued',
    currency: 'EUR',
    exchange_rate: 1,
    tax_regime: 'national',
    contact_id: 'es',
    lines: [{ id: 'l', concept: 'Cue', qty: 1, price, discount: 0, vat: 21, irpf: 0 }],
    foreign_withholding: 0,
    meta: {},
    issue_date,
  }) as unknown as SalesDoc

const expense = (date: string, base: number): Expense =>
  ({
    id: Math.random().toString(36).slice(2),
    date,
    concept: 'Gasto',
    category: 'software',
    base,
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
  }) as unknown as Expense

const filing = (p: Partial<Filing>): Filing => ({
  filed_at: '2030-04-20',
  amount: 0,
  movement_id: null,
  by: 'gestoria',
  ...p,
})

const ctxWith = (filings: Record<string, Filing>, docs: SalesDoc[], expenses: Expense[]): FinanceCtx => ({
  contacts: [es],
  movements: [],
  docs,
  expenses,
  settings: { ...DEFAULT_SETTINGS, filings },
})

describe('lo presentado por la gestoría', () => {
  it('saca el IVA pendiente tras un 303 (110 − 78 más lo que sale a compensar)', () => {
    expect(pendingAfter303(filing({ boxes: { '87': 10, '71': -40 } }))).toBe(50)
    expect(pendingAfter303(filing({ boxes: { '87': 0, '71': 25 } }))).toBe(0)
    expect(pendingAfter303(filing({ result: -12 }))).toBe(12)
    expect(pendingAfter303(filing({ amount: 30 }))).toBeNull()
  })

  it('el resultado sale de la casilla del modelo, si no del resultado guardado y si no de lo pagado', () => {
    expect(filingResult('130', filing({ boxes: { '19': 80 }, result: 1, amount: 2 }))).toBe(80)
    expect(filingResult('303', filing({ result: -15, amount: 0 }))).toBe(-15)
    expect(filingResult('111', filing({ amount: 42 }))).toBe(42)
  })

  it('quita la provisión de difícil justificación de la casilla 02', () => {
    const taxes = DEFAULT_SETTINGS.taxes // 5 % con tope de 2.000
    // 01 = 10.000, gastos reales 2.000 → provisión 400 → 02 = 2.400
    expect(gastosSinProvision(2400, 10000, taxes)).toBe(2000)
    // Con el tope: 01 = 100.000, gastos 10.000 → provisión 2.000 → 02 = 12.000
    expect(gastosSinProvision(12000, 100000, taxes)).toBe(10000)
    expect(gastosSinProvision(500, 1000, { ...taxes, hard_to_justify: false })).toBe(500)
  })

  it('compara casilla a casilla las que la app también calcula', () => {
    const { diffs, checked } = compareBoxes('303', { '27': 210, '45': 21, '71': 189 }, { '27': 210, '45': 30, '71': 180, '60': 1000 })
    expect(checked).toBe(3)
    expect(diffs.map((d) => [d.n, d.delta])).toEqual([
      ['45', 9],
      ['71', -9],
    ])
  })

  it('el 303 encadena la compensación con lo que presentó la gestoría', () => {
    // 1T: IVA devengado 21, deducible 42 → mi cálculo deja 21 a compensar.
    const docs = [invoice('2030-02-10', 100), invoice('2030-05-10', 1000)]
    const expenses = [expense('2030-02-15', 200)]
    const mine = ctxWith({}, docs, expenses)
    expect(model303(mine, 2030, 1).resultadoFinal).toBe(-21)
    expect(model303(mine, 2030, 2).compensadoAnterior).toBe(21)
    // La gestoría dejó 50 a compensar en el 1T: el 2T usa su cifra.
    const theirs = ctxWith({ '303-2030-1': filing({ boxes: { '71': -50, '87': 0 } }) }, docs, expenses)
    const q2 = model303(theirs, 2030, 2)
    expect(q2.compensadoAnterior).toBe(50)
    expect(q2.resultadoFinal).toBe(160)
    expect(myBoxes303(q2)['110']).toBe(50)
  })

  it('el 130 usa los pagos fraccionados presentados en la casilla 05', () => {
    const docs = [invoice('2030-02-10', 1000), invoice('2030-05-10', 1000)]
    const ctx = ctxWith({ '130-2030-1': filing({ boxes: { '05': 0, '07': 300, '19': 300 } }) }, docs, [])
    const q2 = model130(ctx, 2030, 2)
    expect(q2.anteriores).toBe(300)
    expect(myBoxes130(q2)['05']).toBe(300)
  })

  it('la previsión usa las cifras presentadas y guarda tu cálculo al lado', () => {
    const docs = [invoice('2030-02-10', 1000)]
    const ctx = ctxWith(
      {
        '130-2030-1': filing({
          boxes: {
            '01': 1200,
            '02': 100,
            '05': 0,
            '06': 0,
            '07': 220,
            '19': 220,
          },
        }),
        '303-2030-1': filing({
          boxes: { '27': 252, '45': 0, '71': 252 },
          amount: 252,
        }),
      },
      docs,
      [],
    )
    const f = forecastYear(
      {
        ...ctx,
        settings: {
          ...ctx.settings,
          forecast: { ...ctx.settings.forecast, method: 'registered' },
        },
      },
      2030,
      '2030-12-31',
    )
    const q1 = f.quarters[0]
    expect(q1.filed.by).toBe('gestoria')
    expect(q1.totals.ingresos).toBe(1200)
    expect(q1.filed.mine.ingresos).toBe(1000)
    expect(q1.vatFinal).toBe(252)
    expect(q1.filed.mine.vatFinal).toBe(210)
    expect(q1.m130).toBe(220)
    expect(f.quarters[1].filed.by).toBeNull()
  })
})
