import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DEFAULT_SETTINGS } from './defaults'
import { journal, trialBalance } from './accounting'
import {
  amortizationIn,
  docPayState,
  docTotals,
  expenseTotals,
  model130,
  model303,
  model347,
  model349,
  noWithholdingReserve,
  withholdingModel,
  type FinanceCtx,
} from './tax'
import { TABLE_COLUMNS, type Contact, type Expense, type SalesDoc } from './types'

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
