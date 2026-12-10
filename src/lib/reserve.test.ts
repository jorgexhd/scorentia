import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './defaults'
import { reserveYear } from './reserve'
import { docReserve, type FinanceCtx } from './tax'
import type { SalesDoc, SettingsData } from './types'

const doc = (p: Partial<SalesDoc>): SalesDoc =>
  ({
    id: Math.random().toString(36).slice(2),
    doc_type: 'invoice',
    status: 'issued',
    currency: 'EUR',
    exchange_rate: 1,
    tax_regime: 'export',
    lines: [],
    foreign_withholding: 0,
    meta: {},
    issue_date: '2026-01-10',
    ...p,
  }) as SalesDoc
const line = (price: number, vat = 0, irpf = 0) => ({ id: 'l', concept: 'Cue', qty: 1, price, discount: 0, vat, irpf })

const ctxWith = (docs: SalesDoc[], settings: Partial<SettingsData> = {}): FinanceCtx => ({
  docs,
  expenses: [],
  movements: [],
  contacts: [],
  settings: { ...DEFAULT_SETTINGS, ...settings },
})

describe('hucha para el 130', () => {
  it('sugiere apartar el porcentaje de la base de cada mes, en euros', () => {
    const ctx = ctxWith([
      doc({ issue_date: '2026-01-10', lines: [line(1000)] }),
      doc({ issue_date: '2026-01-20', currency: 'USD', exchange_rate: 0.9, lines: [line(500)] }),
      doc({ issue_date: '2026-02-05', lines: [line(300, 21)], tax_regime: 'national' }),
    ])
    const r = reserveYear(ctx, 2026, '2026-02-15', [])
    expect(r.months[0].income).toBe(1450)
    expect(r.months[0].suggested).toBe(290)
    expect(r.months[0].status).toBe('past')
    expect(r.months[1].status).toBe('current')
    expect(r.months[1].vat).toBe(63) // el IVA no entra en la hucha del 130
    expect(r.months[1].suggested).toBe(60)
    expect(r.months[2].status).toBe('future')
  })

  it('ignora borradores y anuladas, y respeta otro porcentaje', () => {
    const ctx = ctxWith(
      [doc({ lines: [line(1000)] }), doc({ status: 'draft', lines: [line(5000)] }), doc({ status: 'cancelled', lines: [line(5000)] })],
      { reserve: { rate: 25, months: {} } },
    )
    expect(reserveYear(ctx, 2026, '2026-03-01', []).months[0].suggested).toBe(250)
  })

  it('compara lo apartado con el 130 estimado del trimestre', () => {
    const ctx = ctxWith([doc({ lines: [line(1000)] })], {
      reserve: { rate: 20, months: { '2026-01': { amount: 200, at: '2026-01-31' }, '2026-02': { amount: 50, at: '2026-02-28' } } },
    })
    const r = reserveYear(ctx, 2026, '2026-03-10', [180, 0, 0, 0])
    expect(r.quarters[0].saved).toBe(250)
    expect(r.quarters[0].due).toBe(180)
    expect(r.quarters[0].diff).toBe(70)
    expect(r.quarters[0].filed).toBe(false)
    expect(r.used).toBe(0)
    expect(r.balance).toBe(250)
  })

  it('al presentar el 130, descuenta de la hucha lo pagado (como mucho lo apartado)', () => {
    const ctx = ctxWith([], {
      reserve: { rate: 20, months: { '2026-01': { amount: 100, at: '2026-01-31' }, '2026-04': { amount: 300, at: '2026-04-30' } } },
      filings: {
        '130-2026-1': { filed_at: '2026-04-15', amount: 160, movement_id: null },
        '130-2026-2': { filed_at: '2026-07-15', amount: 120, movement_id: null },
      },
    })
    const r = reserveYear(ctx, 2026, '2026-08-01', [999, 999, 0, 0])
    expect(r.quarters[0].due).toBe(160) // manda lo presentado, no la estimación
    expect(r.quarters[0].diff).toBe(-60)
    expect(r.used).toBe(100 + 120)
    expect(r.balance).toBe(400 - 220)
  })

  it('docReserve solo pide apartar cuando no hay retención', () => {
    expect(docReserve(doc({ lines: [line(1000)] }), DEFAULT_SETTINGS)).toBe(200)
    expect(docReserve(doc({ tax_regime: 'national', lines: [line(1000, 21, 15)] }), DEFAULT_SETTINGS)).toBe(0)
  })
})
