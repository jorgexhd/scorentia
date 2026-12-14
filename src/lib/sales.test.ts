import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './defaults'
import { assignNumber, duplicateCode, initialsFor, suggestCode } from './sales'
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
