// Línea de «Observaciones» con la conversión a euros de una factura en otra divisa,
// con el mismo texto que ponían las facturas emitidas desde Holded:
//   «Cantidad en €(EUR) según conversión oficial del BDE (Banco de España): 774,50€»
//   «Cantidad en €(EUR) final recibida en cuenta bancaria tras conversión monetaria de PayPal: 513,38€»
//   «Cantidad en €(EUR) final recibida en cuenta bancaria: 180,17€»
import { round2 } from './format'
import { docTotals } from './tax'
import type { SalesDoc } from './types'

/** Orígenes del tipo oficial (el de referencia del BCE, que publica el Banco de España). */
export const OFFICIAL_FX_SOURCES = ['Banco de España', 'BCE']
/** Plataformas que cambian la divisa por su cuenta antes de pasarte el dinero. */
const PLATFORM = /paypal|wise|revolut|payoneer|stripe|skrill/i
/** Orígenes que dicen de dónde sale la cifra, no cómo te llegó el dinero: por defecto no se imprimen. */
const NOT_A_CONVERSION = /aproximad|libro de la gestor/i

type FxDoc = Pick<SalesDoc, 'doc_type' | 'currency' | 'lines' | 'exchange_rate' | 'foreign_withholding' | 'meta' | 'language'>

/** Modo del cambio: los documentos antiguos con origen PayPal, Wise… cuentan como manuales. */
export function fxModeOf(doc: Pick<SalesDoc, 'meta'>): 'official' | 'manual' {
  if (doc.meta?.fx_mode) return doc.meta.fx_mode
  const src = doc.meta?.fx_source
  return src && !OFFICIAL_FX_SOURCES.includes(src) ? 'manual' : 'official'
}

/** «513,38€», como en las facturas de Holded (sin espacio y con separador de miles). */
const eurText = (n: number) => `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as never }).format(n)}€`

/** El texto de la conversión, o null si la factura está en euros, es un presupuesto o se ha desactivado. */
export function fxNote(doc: FxDoc): string | null {
  if (doc.currency === 'EUR' || doc.doc_type === 'quote' || doc.doc_type === 'proforma') return null
  const src = doc.meta?.fx_source?.trim()
  if (!(doc.meta?.fx_note ?? !(src && NOT_A_CONVERSION.test(src)))) return null
  const t = docTotals(doc)
  const en = doc.language === 'en'
  if (fxModeOf(doc) === 'official') {
    const eur = eurText(t.totalEur)
    return en ? `Amount in €(EUR) at the official exchange rate of the BDE (Bank of Spain): ${eur}` : `Cantidad en €(EUR) según conversión oficial del BDE (Banco de España): ${eur}`
  }
  // Lo que llegó de verdad: el total menos la retención en origen, al cambio que se aplicó
  const eur = eurText(round2((t.total - Number(doc.foreign_withholding || 0)) * t.rate))
  if (src && PLATFORM.test(src))
    return en ? `Final amount in €(EUR) received in the bank account after ${src} currency conversion: ${eur}` : `Cantidad en €(EUR) final recibida en cuenta bancaria tras conversión monetaria de ${src}: ${eur}`
  return en ? `Final amount in €(EUR) received in the bank account: ${eur}` : `Cantidad en €(EUR) final recibida en cuenta bancaria: ${eur}`
}
