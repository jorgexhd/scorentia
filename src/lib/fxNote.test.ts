import { describe, expect, it } from 'vitest'
import { fxNote } from './fxNote'
import type { SalesDoc } from './types'

// Cifras inventadas: lo que importa es el texto, igual que el de las facturas de Holded.
const doc = (p: Partial<SalesDoc> = {}): SalesDoc =>
  ({
    doc_type: 'invoice',
    currency: 'USD',
    exchange_rate: 0.85,
    foreign_withholding: 0,
    language: 'es',
    lines: [{ id: 'l1', concept: 'Royalties', description: '', qty: 1, price: 100, discount: 0, vat: 0, irpf: 0 }],
    meta: {},
    ...p,
  }) as SalesDoc

describe('fxNote', () => {
  it('PayPal (y otras plataformas): lo recibido tras su conversión', () => {
    expect(fxNote(doc({ meta: { fx_source: 'PayPal' } }))).toBe('Cantidad en €(EUR) final recibida en cuenta bancaria tras conversión monetaria de PayPal: 85,00€')
    expect(fxNote(doc({ meta: { fx_source: 'Wise', fx_mode: 'manual', fx_eur: 84.1 } }))).toBe('Cantidad en €(EUR) final recibida en cuenta bancaria tras conversión monetaria de Wise: 84,10€')
  })

  it('tipo oficial: conversión del BDE, con separador de miles', () => {
    const d = doc({ exchange_rate: 0.9, lines: [{ id: 'l1', concept: 'x', description: '', qty: 1, price: 1234.5, discount: 0, vat: 0, irpf: 0 }], meta: { fx_source: 'Banco de España' } })
    expect(fxNote(d)).toBe('Cantidad en €(EUR) según conversión oficial del BDE (Banco de España): 1.111,05€')
    expect(fxNote(doc({ meta: {} }))).toBe('Cantidad en €(EUR) según conversión oficial del BDE (Banco de España): 85,00€')
  })

  it('importe recibido en el banco, sin plataforma', () => {
    expect(fxNote(doc({ meta: { fx_source: 'Importe recibido' } }))).toBe('Cantidad en €(EUR) final recibida en cuenta bancaria: 85,00€')
  })

  it('lo recibido descuenta la retención en origen', () => {
    expect(fxNote(doc({ foreign_withholding: 30, meta: { fx_source: 'PayPal' } }))).toMatch(/: 59,50€$/)
  })

  it('en inglés', () => {
    expect(fxNote(doc({ language: 'en', meta: { fx_source: 'PayPal' } }))).toBe('Final amount in €(EUR) received in the bank account after PayPal currency conversion: 85,00€')
  })

  it('no sale en euros, presupuestos, cambios aproximados o si se desactiva', () => {
    expect(fxNote(doc({ currency: 'EUR', exchange_rate: 1 }))).toBeNull()
    expect(fxNote(doc({ doc_type: 'quote' }))).toBeNull()
    expect(fxNote(doc({ meta: { fx_source: 'Aproximado' } }))).toBeNull()
    expect(fxNote(doc({ meta: { fx_source: 'Libro de la gestoría' } }))).toBeNull()
    expect(fxNote(doc({ meta: { fx_source: 'PayPal', fx_note: false } }))).toBeNull()
    expect(fxNote(doc({ meta: { fx_source: 'Libro de la gestoría', fx_note: true } }))).toBe('Cantidad en €(EUR) final recibida en cuenta bancaria: 85,00€')
  })
})
