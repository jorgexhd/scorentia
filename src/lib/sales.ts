import { addDays, format } from 'date-fns'
import { uid } from './db'
import { defaultTaxes } from './countries'
import { todayISO } from './format'
import type { Contact, DocLine, DocType, SalesDoc, SettingsData } from './types'

export function seriesFor(type: DocType, s: SettingsData) {
  if (type === 'royalty') return ''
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

export function assignNumber(doc: SalesDoc, docs: SalesDoc[], s: SettingsData): Pick<SalesDoc, 'series' | 'number' | 'code'> {
  if (doc.number && doc.code) return { series: doc.series, number: doc.number, code: doc.code }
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
    due_date: type === 'royalty' ? null : format(addDays(new Date(), type === 'quote' ? 30 : days), 'yyyy-MM-dd'),
    status: type === 'royalty' ? 'issued' : 'draft',
    currency: contact?.currency ?? 'EUR',
    exchange_rate: 1,
    language: contact?.language ?? s.invoicing.default_language,
    tax_regime: t.regime,
    category: type === 'royalty' ? 'royalties_editoriales' : 'composicion',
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
    status: type === 'royalty' ? 'issued' : 'draft',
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
