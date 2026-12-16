// Facturas de gasto leídas con IA: de los datos extraídos a un gasto que revisas antes de guardarlo.
import { countryZone, EU_COUNTRIES } from './countries'
import { fmtDate, round2 } from './format'
import { expenseTotals } from './tax'
import type { Category, Contact, Expense } from './types'

/** Lo que devuelve /api/scan (todo puede faltar). */
export interface ScannedInvoice {
  kind?: 'invoice' | 'receipt' | 'credit_note' | 'not_invoice' | null
  supplier_name?: string | null
  supplier_tax_id?: string | null
  supplier_country?: string | null
  supplier_email?: string | null
  invoice_number?: string | null
  issue_date?: string | null
  due_date?: string | null
  currency?: string | null
  base?: number | null
  vat_rate?: number | null
  vat_amount?: number | null
  vat_rates_count?: number | null
  irpf_rate?: number | null
  irpf_amount?: number | null
  total?: number | null
  reverse_charge?: boolean | null
  goods?: boolean | null
  paid?: boolean | null
  category?: string | null
  description?: string | null
}

export interface ScanProposal {
  expense: Expense
  /** Proveedor que no está en tus contactos y se creará al aprobar. */
  newContact: Partial<Contact> | null
  matchedBy: 'tax_id' | 'name' | null
  paid: boolean
  duplicateOf: Expense | null
  warnings: string[]
}

export interface ScanContext {
  contacts: Contact[]
  expenses: Expense[]
  categories: Pick<Category, 'id' | 'name'>[]
  /** NIF y NIF-IVA propios: si la IA los toma por los del proveedor, se descartan. */
  ownTaxIds: string[]
  today: string
  vatDefault: number
}

const SPANISH_RATES = [21, 10, 4, 5, 2, 0]
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** «Factura Orange marzo.pdf» → «Factura Orange marzo». */
export function conceptFromFile(name: string) {
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, '').trim()
  return base || name
}

export function normTaxId(s: string | null | undefined) {
  return (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Mismo NIF aunque uno lleve el prefijo del país (ESB12345678 = B12345678). */
export function sameTaxId(a: string | null | undefined, b: string | null | undefined) {
  const x = normTaxId(a)
  const y = normTaxId(b)
  if (x.length < 5 || y.length < 5) return false
  if (x === y) return true
  const strip = (v: string) => (/^[A-Z]{2}/.test(v) && v.length > 9 ? v.slice(2) : v)
  return strip(x) === strip(y)
}

const LEGAL = /\b(s\.?\s?l\.?\s?u?|s\.?\s?a\.?\s?u?|s\.?\s?l\.?\s?l|s\.?\s?coop|inc|llc|ltd|limited|gmbh|ag|bv|b\.v|sas|sarl|srl|s\.?\s?r\.?\s?l|plc|co|corp|corporation|company)\.?$/i

export function normName(s: string | null | undefined) {
  let t = (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[,.]+$/, '')
    .trim()
  for (let i = 0; i < 2; i++) t = t.replace(LEGAL, '').replace(/[,.\s]+$/, '').trim()
  return t.replace(/[^a-z0-9]+/g, ' ').trim()
}

export function matchContact(contacts: Contact[], scan: ScannedInvoice): { contact: Contact; by: 'tax_id' | 'name' } | null {
  if (scan.supplier_tax_id) {
    const c = contacts.find((x) => sameTaxId(x.tax_id, scan.supplier_tax_id) || sameTaxId(x.vat_number, scan.supplier_tax_id))
    if (c) return { contact: c, by: 'tax_id' }
  }
  const n = normName(scan.supplier_name)
  if (n.length >= 3) {
    const exact = contacts.find((x) => normName(x.name) === n || normName(x.legal_name) === n)
    if (exact) return { contact: exact, by: 'name' }
    if (n.length >= 5) {
      const loose = contacts.find((x) => {
        const m = normName(x.name)
        return m.length >= 5 && (m.includes(n) || n.includes(m))
      })
      if (loose) return { contact: loose, by: 'name' }
    }
  }
  return null
}

/** País del proveedor: el que dice la IA, el prefijo de su NIF-IVA o el del contacto. */
function supplierCountry(scan: ScannedInvoice, contact: Contact | null) {
  const c = (scan.supplier_country ?? '').toUpperCase()
  if (/^[A-Z]{2}$/.test(c)) return c
  const prefix = normTaxId(scan.supplier_tax_id).slice(0, 2)
  if (/^[A-Z]{2}$/.test(prefix) && (prefix === 'ES' || EU_COUNTRIES.includes(prefix)) && normTaxId(scan.supplier_tax_id).length > 9) return prefix
  return contact?.country ?? 'ES'
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Convierte lo leído en un gasto propuesto, con avisos de lo que conviene mirar. */
export function scanToProposal(scan: ScannedInvoice, fileName: string, blank: Expense, ctx: ScanContext): ScanProposal {
  const warnings: string[] = []
  const e: Expense = { ...blank, meta: { ...(blank.meta ?? {}) } }
  e.concept = conceptFromFile(fileName)

  // Proveedor (si la IA ha tomado tus propios datos por los del proveedor, se ignoran)
  const own = ctx.ownTaxIds.filter(Boolean)
  const s: ScannedInvoice = { ...scan }
  if (s.supplier_tax_id && own.some((o) => sameTaxId(o, s.supplier_tax_id))) {
    warnings.push('La IA ha leído tu propio NIF como el del proveedor: elige el proveedor a mano.')
    s.supplier_tax_id = null
    s.supplier_name = null
  }
  const match = matchContact(ctx.contacts, s)
  const contact = match?.contact ?? null
  const country = supplierCountry(s, contact)
  let newContact: Partial<Contact> | null = null
  if (contact) e.contact_id = contact.id
  else if (s.supplier_name?.trim()) {
    const tax = normTaxId(s.supplier_tax_id) || null
    newContact = {
      kind: 'supplier',
      name: s.supplier_name.trim(),
      tax_id: tax,
      vat_number: tax && countryZone(country) === 'EU' ? tax : null,
      country,
      is_company: true,
      currency: (s.currency ?? '').toUpperCase().match(/^[A-Z]{3}$/) ? s.currency!.toUpperCase() : 'EUR',
      language: country === 'ES' ? 'es' : 'en',
      tax_regime: 'auto',
      email: s.supplier_email?.trim() || null,
      tags: [],
      active: true,
    }
  } else warnings.push('No se ve el proveedor: elígelo a mano.')

  // Fechas y número
  e.date = s.issue_date && ISO_DATE.test(s.issue_date) ? s.issue_date : ctx.today
  if (!s.issue_date || !ISO_DATE.test(s.issue_date)) warnings.push('Sin fecha de factura: se ha puesto la de hoy.')
  e.due_date = s.due_date && ISO_DATE.test(s.due_date) && s.due_date >= e.date ? s.due_date : null
  e.number = s.invoice_number?.trim() || null
  e.currency = (s.currency ?? '').toUpperCase().match(/^[A-Z]{3}$/) ? s.currency!.toUpperCase() : 'EUR'
  e.exchange_rate = 1

  // Importes
  const rate = num(s.vat_rate)
  const vatAmount = num(s.vat_amount)
  const irpfRate = num(s.irpf_rate)
  const total = num(s.total)
  let base = num(s.base)
  const charged = (vatAmount ?? 0) > 0.004 || (vatAmount === null && (rate ?? 0) > 0)
  if (base === null && total !== null) base = round2(total / (1 + (charged ? (rate ?? 0) : 0) / 100 - (irpfRate ?? 0) / 100))
  if (base === null) warnings.push('No se ha podido leer la base imponible.')
  e.base = round2(base ?? 0)
  e.irpf_rate = irpfRate && irpfRate > 0 && irpfRate < 50 ? irpfRate : 0

  // Régimen de IVA
  const zone = countryZone(country)
  if (charged) {
    e.tax_regime = 'national'
    e.vat_rate = rate ?? (e.base ? round2(((vatAmount ?? 0) / e.base) * 100) : ctx.vatDefault)
    if (!SPANISH_RATES.includes(e.vat_rate)) {
      e.vat_deductible = false
      warnings.push(`IVA del ${e.vat_rate} %: no es un tipo español, así que no se deduce (cuenta como gasto).`)
    }
  } else if (zone === 'EU') {
    e.tax_regime = 'eu_reverse'
    e.vat_rate = ctx.vatDefault
    e.meta = { ...e.meta, eu_kind: s.goods ? 'goods' : 'services' }
  } else if (zone === 'WORLD') {
    if (s.goods) {
      e.tax_regime = 'no_vat'
      e.vat_rate = 0
      warnings.push('Bienes importados: el IVA se paga en la aduana (DUA). Si lo tienes, regístralo como nacional con ese IVA.')
    } else {
      e.tax_regime = 'import_reverse'
      e.vat_rate = ctx.vatDefault
    }
  } else {
    // Proveedor español sin IVA: exento o no sujeto (seguros, cuota de autónomos, tasas…)
    e.tax_regime = 'no_vat'
    e.vat_rate = 0
  }
  if ((s.vat_rates_count ?? 1) > 1) warnings.push('La factura tiene varios tipos de IVA: se ha puesto el principal. Revisa base e IVA.')

  // Abonos en negativo
  if (s.kind === 'credit_note' && e.base > 0) {
    e.base = -e.base
    warnings.push('Es un abono o factura rectificativa: va en negativo.')
  }
  if (s.kind === 'not_invoice') warnings.push('No parece una factura.')

  // Categoría: la del último gasto de ese proveedor; si no, la que propone la IA
  const last = contact ? [...ctx.expenses].filter((x) => x.contact_id === contact.id && !x.recurrence).sort((a, b) => b.date.localeCompare(a.date))[0] : undefined
  const ids = new Set(ctx.categories.map((c) => c.id))
  if (last && ids.has(last.category)) {
    e.category = last.category
    e.deductible_pct = last.deductible_pct
    if (last.meta?.home) e.meta = { ...e.meta, home: last.meta.home }
    if (last.is_asset) warnings.push('El último gasto de este proveedor fue un bien de inversión: revisa si este también.')
  } else if (s.category && ids.has(s.category)) e.category = s.category
  else if (ids.has('otros')) e.category = 'otros'
  if (s.description?.trim()) e.notes = s.description.trim().slice(0, 200)

  // Cuadre con el total de la factura
  const t = expenseTotals(e)
  if (total !== null && Math.abs(Math.abs(t.total) - Math.abs(total)) > 0.02 && e.tax_regime === 'national')
    warnings.push(`El total no cuadra: la factura dice ${total.toFixed(2)} y con estos datos salen ${t.total.toFixed(2)}.`)
  if (e.base >= 300 && /equipo|informatic|musical/.test(e.category) && !last?.is_asset)
    warnings.push('Equipo de más de 300 €: si dura más de un año, ábrelo en detalle y márcalo como bien de inversión.')

  // ¿Ya lo tienes?
  const duplicateOf =
    ctx.expenses.find((x) => {
      if (x.recurrence) return false
      if (e.number && x.number && normTaxId(x.number) === normTaxId(e.number) && (!e.contact_id || x.contact_id === e.contact_id)) return true
      return x.date === e.date && Math.abs(expenseTotals(x).total - t.total) < 0.01 && (!e.contact_id || !x.contact_id || x.contact_id === e.contact_id)
    }) ?? null
  if (duplicateOf) warnings.unshift(`Parece que ya lo tienes: «${duplicateOf.concept}» del ${fmtDate(duplicateOf.date)}.`)

  return { expense: e, newContact, matchedBy: match?.by ?? null, paid: s.paid !== false, duplicateOf, warnings }
}

/**
 * Cuánto esperar antes de volver a intentarlo (0 = no reintentar). Google recomienda espaciar los
 * reintentos: si Gemini va saturado, volver a llamar al segundo suele fallar igual.
 */
export function retryDelay(code: string | undefined, attempt: number): number {
  switch (code) {
    case 'rate_limit':
      return attempt <= 2 ? 30_000 : 0
    case 'busy':
    case 'timeout':
      return attempt === 1 ? 8_000 : attempt === 2 ? 25_000 : 0
    case 'failed':
      return attempt === 1 ? 5_000 : 0
    case undefined: // sin conexión o error inesperado
      return attempt === 1 ? 5_000 : 0
    default: // quota, too_big…: reintentar no cambia nada
      return 0
  }
}
