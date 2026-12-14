import { addDays, format } from 'date-fns'
import { uid } from './db'
import { defaultTaxes } from './countries'
import { todayISO } from './format'
import type { Contact, DocLine, DocType, SalesDoc, SettingsData } from './types'

export function seriesFor(type: DocType, s: SettingsData) {
  return s.invoicing.series[type as keyof SettingsData['invoicing']['series']] ?? 'F'
}

export function formatCode(fmt: string, series: string, year: number, n: number, pad: number) {
  return fmt
    .replace('{S}', series)
    .replace('{YYYY}', String(year))
    .replace('{YY}', String(year).slice(2))
    .replace('{N}', String(n).padStart(pad, '0'))
}

/** Siguiente número correlativo por serie y año (sin huecos). */
export function nextNumber(docs: SalesDoc[], type: DocType, series: string, year: number) {
  return (
    docs
      .filter((d) => d.doc_type === type && d.series === series && d.number != null && d.issue_date?.startsWith(String(year)))
      .reduce((m, d) => Math.max(m, d.number ?? 0), 0) + 1
  )
}

/** Pauta de numeración por pagador: iniciales + año (2 cifras) + T + trimestre + correlativo del trimestre (S26T3002). */
export const CODE_PATTERN = /^([A-Z]{1,6})(\d{2})T([1-4])(\d{2,4})$/

const LEGAL_SUFFIX = new Set(['LLC', 'INC', 'LTD', 'LIMITED', 'SL', 'SLU', 'SA', 'SAU', 'GMBH', 'BV', 'SAS', 'SRL', 'CORP', 'CO', 'PLC', 'AB', 'AG', 'OY', 'APS', 'THE', 'DE', 'DEL', 'LA', 'EL', 'Y', 'AND', 'OF'])

/** Iniciales para un pagador nuevo: «Soundrop LLC» → S, «Epidemic Audio» → EA. */
export function initialsFor(name: string) {
  const words = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !LEGAL_SUFFIX.has(w) && /[A-Z]/.test(w))
  return words.slice(0, 2).map((w) => w.replace(/[^A-Z]/g, '')[0]).join('') || 'F'
}

/**
 * Sugiere el número de una factura siguiendo la pauta del propio pagador:
 * toma sus iniciales de facturas anteriores (o las saca del nombre) y continúa
 * el correlativo del trimestre de la fecha de emisión.
 */
export function suggestCode(doc: Pick<SalesDoc, 'id' | 'contact_id' | 'issue_date'>, docs: SalesDoc[], contact?: Pick<Contact, 'name'> | null) {
  if (!doc.contact_id || !doc.issue_date) return null
  const yy = doc.issue_date.slice(2, 4)
  const q = Math.floor((Number(doc.issue_date.slice(5, 7)) - 1) / 3) + 1
  const own = docs
    .filter((d) => d.id !== doc.id && d.contact_id === doc.contact_id && d.code && CODE_PATTERN.test(d.code))
    .sort((a, b) => b.issue_date.localeCompare(a.issue_date))
  const initials = own[0] ? own[0].code!.match(CODE_PATTERN)![1] : contact?.name ? initialsFor(contact.name) : null
  if (!initials) return null
  const prefix = `${initials}${yy}T${q}`
  let last = 0
  let pad = 3
  for (const d of docs) {
    const m = d.id !== doc.id && d.code ? d.code.match(CODE_PATTERN) : null
    if (m && `${m[1]}${m[2]}T${m[3]}` === prefix) {
      last = Math.max(last, Number(m[4]))
      pad = m[4].length
    }
  }
  return `${prefix}${String(last + 1).padStart(pad, '0')}`
}

/** Otro documento de ingresos con el mismo número (la numeración no puede repetirse). */
export function duplicateCode(doc: Pick<SalesDoc, 'id' | 'code' | 'doc_type'>, docs: SalesDoc[]) {
  const code = doc.code?.trim().toUpperCase()
  if (!code) return null
  const sameFamily = (t: string) => (['quote', 'proforma'].includes(doc.doc_type) ? t === doc.doc_type : ['invoice', 'credit_note', 'royalty'].includes(t))
  return docs.find((d) => d.id !== doc.id && sameFamily(d.doc_type) && d.code?.trim().toUpperCase() === code) ?? null
}

/** Número al emitir: respeta el que hayas escrito; si no hay, lo sugiere. */
export function assignNumber(doc: SalesDoc, docs: SalesDoc[], s: SettingsData, contact?: Pick<Contact, 'name'> | null): Pick<SalesDoc, 'series' | 'number' | 'code'> {
  const typed = doc.code?.trim()
  if (typed) {
    const m = typed.match(CODE_PATTERN)
    return { series: m ? `${m[1]}${m[2]}T${m[3]}` : doc.series, number: m ? Number(m[4]) : doc.number, code: typed }
  }
  if (doc.doc_type === 'invoice' || doc.doc_type === 'credit_note') {
    const code = suggestCode(doc, docs, contact)
    if (code) {
      const m = code.match(CODE_PATTERN)!
      return { series: `${m[1]}${m[2]}T${m[3]}`, number: Number(m[4]), code }
    }
  }
  const series = doc.series || seriesFor(doc.doc_type, s)
  const year = Number(doc.issue_date.slice(0, 4))
  const n = nextNumber(docs.filter((d) => d.id !== doc.id), doc.doc_type, series, year)
  return { series, number: n, code: formatCode(s.invoicing.number_format, series, year, n, s.invoicing.number_padding) }
}

export function newLine(vat: number, irpf: number, p: Partial<DocLine> = {}): DocLine {
  return { id: uid(), concept: '', qty: 1, price: 0, discount: 0, vat, irpf, ...p }
}

export function blankDoc(type: DocType, s: SettingsData, contact?: Contact | null): SalesDoc {
  const t = defaultTaxes(contact, s.taxes.vat_default, s.taxes.irpf_retention)
  const issue = todayISO()
  const days = contact?.payment_days ?? s.invoicing.default_due_days
  return {
    id: uid(),
    doc_type: type,
    series: seriesFor(type, s),
    number: null,
    code: null,
    contact_id: contact?.id ?? null,
    project_id: null,
    issue_date: issue,
    due_date: format(addDays(new Date(), type === 'quote' ? 30 : days), 'yyyy-MM-dd'),
    status: 'draft',
    currency: contact?.currency ?? 'EUR',
    exchange_rate: 1,
    language: contact?.language ?? s.invoicing.default_language,
    tax_regime: t.regime,
    category: 'composicion',
    lines: [newLine(t.vat, t.irpf)],
    notes: s.invoicing.default_notes || null,
    footer: s.invoicing.footer || null,
    rectifies_id: null,
    converted_from_id: null,
    foreign_withholding: 0,
    meta: {},
  }
}

/** Aplica los impuestos por defecto del cliente a todas las líneas. */
export function applyContactTaxes(doc: SalesDoc, contact: Contact | undefined, s: SettingsData): SalesDoc {
  const t = defaultTaxes(contact, s.taxes.vat_default, s.taxes.irpf_retention)
  return {
    ...doc,
    contact_id: contact?.id ?? null,
    tax_regime: t.regime,
    currency: contact?.currency ?? doc.currency,
    language: contact?.language ?? doc.language,
    lines: doc.lines.map((l) => ({ ...l, vat: t.vat, irpf: t.irpf })),
  }
}

export function duplicateDoc(doc: SalesDoc, type: DocType = doc.doc_type): SalesDoc {
  return {
    ...doc,
    id: uid(),
    doc_type: type,
    number: null,
    code: null,
    status: 'draft',
    issue_date: todayISO(),
    lines: doc.lines.map((l) => ({ ...l, id: uid() })),
    rectifies_id: null,
    converted_from_id: null,
    created_at: undefined,
    updated_at: undefined,
  }
}

export const LEGAL_MENTIONS = {
  eu_reverse: {
    es: 'Operación con inversión del sujeto pasivo. Art. 84.Uno.2º y 69 de la Ley 37/1992 del IVA (art. 196 Directiva 2006/112/CE).',
    en: 'Reverse charge: VAT to be accounted for by the recipient (Art. 196 Council Directive 2006/112/EC).',
  },
  export: {
    es: 'Operación no sujeta a IVA por reglas de localización (art. 69 de la Ley 37/1992 del IVA).',
    en: 'VAT not applicable: services supplied to a business established outside the EU (Art. 69 Spanish VAT Act 37/1992).',
  },
  exempt: {
    es: 'Operación exenta de IVA.',
    en: 'VAT exempt transaction.',
  },
} as const
