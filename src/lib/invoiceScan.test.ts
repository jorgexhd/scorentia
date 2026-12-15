import { describe, expect, it } from 'vitest'
import { conceptFromFile, matchContact, sameTaxId, scanToProposal, type ScanContext } from './invoiceScan'
import { expenseTotals } from './tax'
import type { Contact, Expense } from './types'

const blank = (): Expense => ({
  id: 'new', contact_id: null, project_id: null, date: '2026-12-15', due_date: null, number: null, concept: '', category: 'software', base: 0, vat_rate: 21, irpf_rate: 0,
  tax_regime: 'national', deductible_pct: 100, vat_deductible: true, currency: 'EUR', exchange_rate: 1, is_asset: false, asset_type: null, asset_rate: null, notes: null, tags: [], recurrence: null, template_id: null, meta: {},
})
const contact = (p: Partial<Contact>): Contact => ({ id: p.id ?? 'c1', kind: 'supplier', name: 'X', legal_name: null, tax_id: null, vat_number: null, country: 'ES', is_company: true, address: null, city: null, postal_code: null, province: null, email: null, phone: null, website: null, contact_person: null, currency: 'EUR', language: 'es', payment_days: null, iban: null, tax_regime: 'auto', default_irpf: null, notes: null, tags: [], active: true, ...p }) as Contact
const cats = [{ id: 'software', name: 'Software' }, { id: 'telecomunicaciones', name: 'Internet' }, { id: 'gestoria', name: 'Gestoría' }, { id: 'equipo_musical', name: 'Equipo musical' }, { id: 'otros', name: 'Otros' }]
const ctx = (p: Partial<ScanContext> = {}): ScanContext => ({ contacts: [], expenses: [], categories: cats, ownTaxIds: ['12345678Z', 'ES12345678Z'], today: '2026-12-15', vatDefault: 21, ...p })

describe('escanear facturas de gasto', () => {
  it('el concepto es el nombre del archivo', () => {
    expect(conceptFromFile('Factura Orange marzo 2026.pdf')).toBe('Factura Orange marzo 2026')
    expect(conceptFromFile('ticket.final.JPEG')).toBe('ticket.final')
  })

  it('NIF con o sin prefijo de país', () => {
    expect(sameTaxId('ESB12345678', 'b-12345678')).toBe(true)
    expect(sameTaxId('B12345678', 'B87654321')).toBe(false)
  })

  it('proveedor español con IVA y retención (gestoría), ya en tus contactos por NIF', () => {
    const gest = contact({ id: 'g', name: 'Gestoría Ejemplo', tax_id: 'B11111111' })
    const prev: Expense = { ...blank(), id: 'p', contact_id: 'g', date: '2026-11-30', concept: 'nov', category: 'gestoria', base: 50 }
    const p = scanToProposal(
      { supplier_name: 'GESTORIA EJEMPLO, S.L.', supplier_tax_id: 'ES-B11111111', supplier_country: 'ES', issue_date: '2026-12-31', invoice_number: 'F-0412', base: 50, vat_rate: 21, vat_amount: 10.5, irpf_rate: 15, irpf_amount: 7.5, total: 53, paid: false, category: 'otros' },
      'Gestoría diciembre.pdf',
      blank(),
      ctx({ contacts: [gest], expenses: [prev] }),
    )
    expect(p.expense).toMatchObject({ concept: 'Gestoría diciembre', contact_id: 'g', date: '2026-12-31', number: 'F-0412', base: 50, vat_rate: 21, irpf_rate: 15, tax_regime: 'national', category: 'gestoria' })
    expect(p.matchedBy).toBe('tax_id')
    expect(p.paid).toBe(false)
    expect(p.newContact).toBeNull()
    expect(p.warnings).toEqual([])
  })

  it('software de la UE sin IVA → intracomunitario (servicios) y proveedor nuevo', () => {
    const p = scanToProposal({ supplier_name: 'Plugin Company GmbH', supplier_tax_id: 'DE123456789', issue_date: '2026-10-02', currency: 'EUR', base: 99, vat_amount: 0, total: 99, goods: false, category: 'software' }, 'Plugin.pdf', blank(), ctx())
    expect(p.expense).toMatchObject({ tax_regime: 'eu_reverse', vat_rate: 21, category: 'software', meta: { eu_kind: 'services' } })
    expect(p.newContact).toMatchObject({ name: 'Plugin Company GmbH', country: 'DE', tax_id: 'DE123456789', vat_number: 'DE123456789', kind: 'supplier' })
  })

  it('suscripción de EE. UU. en dólares sin IVA → inversión del sujeto pasivo', () => {
    const p = scanToProposal({ supplier_name: 'Sample Library Inc.', supplier_country: 'US', issue_date: '2026-09-01', currency: 'usd', total: 19.99, goods: false }, 'Samples.png', blank(), ctx())
    expect(p.expense).toMatchObject({ tax_regime: 'import_reverse', currency: 'USD', base: 19.99 })
  })

  it('IVA extranjero: no se deduce y se avisa', () => {
    const p = scanToProposal({ supplier_name: 'Shop', supplier_country: 'DE', issue_date: '2026-09-01', base: 100, vat_rate: 19, vat_amount: 19, total: 119 }, 'Shop.pdf', blank(), ctx())
    expect(p.expense.vat_deductible).toBe(false)
    expect(p.warnings.join(' ')).toMatch(/no es un tipo español/)
    expect(expenseTotals(p.expense).total).toBe(119)
  })

  it('si la IA toma tu NIF por el del proveedor, se descarta', () => {
    const p = scanToProposal({ supplier_name: 'Yo Mismo', supplier_tax_id: '12345678-Z', base: 10, vat_rate: 21, vat_amount: 2.1, total: 12.1, issue_date: '2026-01-01' }, 'a.pdf', blank(), ctx())
    expect(p.newContact).toBeNull()
    expect(p.expense.contact_id).toBeNull()
    expect(p.warnings[0]).toMatch(/tu propio NIF/)
  })

  it('total que no cuadra, sin fecha y abono', () => {
    const p = scanToProposal({ kind: 'credit_note', supplier_name: 'Tienda', base: 100, vat_rate: 21, vat_amount: 21, total: 125 }, 'abono.pdf', blank(), ctx())
    expect(p.expense.base).toBe(-100)
    expect(p.expense.date).toBe('2026-12-15')
    const w = p.warnings.join(' | ')
    expect(w).toMatch(/Sin fecha/)
    expect(w).toMatch(/abono/)
    expect(w).toMatch(/no cuadra/)
  })

  it('base a partir del total cuando falta', () => {
    const p = scanToProposal({ supplier_name: 'Orange', issue_date: '2026-03-13', vat_rate: 21, vat_amount: 7.35, total: 42.35 }, 'orange.pdf', blank(), ctx())
    expect(p.expense.base).toBe(35)
  })

  it('detecta duplicados por número o por fecha y total', () => {
    const o = contact({ id: 'o', name: 'Orange Espagne S.A.U.' })
    const prev: Expense = { ...blank(), id: 'p', contact_id: 'o', date: '2026-03-13', concept: 'Orange marzo', category: 'telecomunicaciones', base: 35, number: 'FA-1' }
    const byNum = scanToProposal({ supplier_name: 'Orange Espagne', invoice_number: 'fa 1', issue_date: '2026-03-14', base: 35, vat_rate: 21, vat_amount: 7.35, total: 42.35 }, 'o.pdf', blank(), ctx({ contacts: [o], expenses: [prev] }))
    expect(byNum.duplicateOf?.id).toBe('p')
    expect(byNum.expense.category).toBe('telecomunicaciones')
    const byTotal = scanToProposal({ supplier_name: 'Orange Espagne', issue_date: '2026-03-13', base: 35, vat_rate: 21, vat_amount: 7.35, total: 42.35 }, 'o.pdf', blank(), ctx({ contacts: [o], expenses: [prev] }))
    expect(byTotal.duplicateOf?.id).toBe('p')
    expect(matchContact([o], { supplier_name: 'ORANGE ESPAGNE, S.A.U.' })?.by).toBe('name')
  })
})
