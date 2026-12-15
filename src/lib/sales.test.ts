import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './defaults'
import { assignNumber, duplicateCode, initialsFor, suggestCode } from './sales'
import { docRate, docTotals, manualEur } from './tax'
import type { SalesDoc } from './types'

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
    issue_date: '2026-01-10',
    ...p,
  }) as SalesDoc

describe('initialsFor', () => {
  it('ignora sufijos legales y acentos', () => {
    expect(initialsFor('Acme Music LLC')).toBe('AM')
    expect(initialsFor('Ñandú Estudio, S.L.')).toBe('NE')
    expect(initialsFor('Zeta')).toBe('Z')
    expect(initialsFor('LLC')).toBe('F')
  })
})

describe('suggestCode', () => {
  const docs = [
    doc({ id: 'a', contact_id: 'c1', code: 'AX26T3001', issue_date: '2026-07-15' }),
    doc({ id: 'b', contact_id: 'c1', code: 'AX26T3002', issue_date: '2026-08-15' }),
    doc({ id: 'c', contact_id: 'c2', code: 'B26T3001', issue_date: '2026-08-20' }),
  ]

  it('sigue las iniciales del pagador y el correlativo del trimestre', () => {
    expect(suggestCode({ id: 'n', contact_id: 'c1', issue_date: '2026-09-30' }, docs)).toBe('AX26T3003')
  })

  it('reinicia el correlativo al cambiar de trimestre', () => {
    expect(suggestCode({ id: 'n', contact_id: 'c1', issue_date: '2026-10-01' }, docs)).toBe('AX26T4001')
  })

  it('saca las iniciales del nombre si el pagador no tiene facturas', () => {
    expect(suggestCode({ id: 'n', contact_id: 'c9', issue_date: '2026-02-01' }, docs, { name: 'Coral Records Inc.' })).toBe('CR26T1001')
  })

  it('sin cliente no sugiere nada', () => {
    expect(suggestCode({ id: 'n', contact_id: null, issue_date: '2026-02-01' }, docs)).toBeNull()
  })
})

describe('duplicateCode', () => {
  const docs = [doc({ id: 'a', code: 'AX26T3001' }), doc({ id: 'q', doc_type: 'quote', code: 'P26-001' })]

  it('detecta un número repetido sin distinguir mayúsculas', () => {
    expect(duplicateCode({ id: 'n', code: 'ax26t3001', doc_type: 'invoice' }, docs)?.id).toBe('a')
  })

  it('no se compara consigo misma ni con presupuestos', () => {
    expect(duplicateCode({ id: 'a', code: 'AX26T3001', doc_type: 'invoice' }, docs)).toBeNull()
    expect(duplicateCode({ id: 'n', code: 'P26-001', doc_type: 'invoice' }, docs)).toBeNull()
  })
})

describe('assignNumber', () => {
  it('respeta el número escrito a mano', () => {
    const r = assignNumber(doc({ code: ' ZZ26T4007 ', contact_id: 'c1' }), [], DEFAULT_SETTINGS)
    expect(r).toEqual({ series: 'ZZ26T4', number: 7, code: 'ZZ26T4007' })
  })

  it('si está vacío, usa la sugerencia del pagador', () => {
    const prev = doc({ id: 'a', contact_id: 'c1', code: 'AX26T4001', issue_date: '2026-10-02' })
    const r = assignNumber(doc({ code: null, contact_id: 'c1', issue_date: '2026-11-05' }), [prev], DEFAULT_SETTINGS)
    expect(r.code).toBe('AX26T4002')
  })
})

describe('conversión a euros', () => {
  const usd = (meta: SalesDoc['meta'], extra: Partial<SalesDoc> = {}) =>
    doc({ currency: 'USD', exchange_rate: 0.9, tax_regime: 'export', lines: [{ id: 'l', concept: 'Licencia', qty: 1, price: 1000, discount: 0, vat: 0, irpf: 0 }], meta, ...extra })

  it('usa el tipo oficial si no hay importe manual', () => {
    const t = docTotals(usd({}))
    expect(t.totalEur).toBe(900)
    expect(t.rate).toBe(0.9)
  })

  it('con el modo manual cuenta los euros cobrados (PayPal)', () => {
    const d = usd({ fx_mode: 'manual', fx_eur: 873.41, fx_source: 'PayPal' })
    const t = docTotals(d)
    expect(t.totalEur).toBe(873.41)
    expect(t.baseEur).toBe(873.41)
    expect(docRate(d)).toBeCloseTo(0.87341, 6)
  })

  it('reparte la retención en origen con el mismo cambio', () => {
    const d = usd({ fx_mode: 'manual', fx_eur: 765 }, { foreign_withholding: 150 })
    const t = docTotals(d)
    expect(t.rate).toBeCloseTo(0.9, 6)
    expect(t.totalEur).toBe(900)
    expect(t.withholdingEur).toBe(135)
  })

  it('ignora el importe manual en euros o en modo oficial', () => {
    expect(manualEur({ currency: 'EUR', meta: { fx_mode: 'manual', fx_eur: 5 } })).toBeNull()
    expect(docTotals(usd({ fx_mode: 'official', fx_eur: 500 })).totalEur).toBe(900)
  })

  it('abonos: el cambio sale positivo aunque el importe sea negativo', () => {
    const d = doc({ currency: 'USD', exchange_rate: 0.9, doc_type: 'credit_note', lines: [{ id: 'l', concept: 'Abono', qty: -1, price: 200, discount: 0, vat: 0, irpf: 0 }], meta: { fx_mode: 'manual', fx_eur: -170 } })
    const t = docTotals(d)
    expect(t.rate).toBeCloseTo(0.85, 6)
    expect(t.totalEur).toBe(-170)
  })
})
