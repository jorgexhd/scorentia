import type { Tone } from '@/components/ui'
import type { DocStatus, DocType, ExpenseRegime, FileKind } from './types'
import type { PayState } from './tax'

export const PAY_STATE: Record<PayState, { label: string; tone: Tone }> = {
  draft: { label: 'Borrador', tone: 'neutral' },
  cancelled: { label: 'Anulada', tone: 'neutral' },
  paid: { label: 'Cobrado', tone: 'success' },
  partial: { label: 'Cobro parcial', tone: 'info' },
  pending: { label: 'Pendiente', tone: 'warning' },
  overdue: { label: 'Vencido', tone: 'danger' },
}

export const EXPENSE_PAY_STATE: Record<PayState, { label: string; tone: Tone }> = {
  ...PAY_STATE,
  paid: { label: 'Pagado', tone: 'success' },
  partial: { label: 'Pago parcial', tone: 'info' },
}

export const QUOTE_STATE: Partial<Record<DocStatus, { label: string; tone: Tone }>> = {
  draft: { label: 'Borrador', tone: 'neutral' },
  sent: { label: 'Enviado', tone: 'info' },
  accepted: { label: 'Aceptado', tone: 'success' },
  rejected: { label: 'Rechazado', tone: 'danger' },
  invoiced: { label: 'Facturado', tone: 'accent' },
  issued: { label: 'Emitido', tone: 'info' },
  cancelled: { label: 'Anulado', tone: 'neutral' },
}

export const DOC_TYPE: Record<DocType, { label: string; plural: string; en: string }> = {
  invoice: { label: 'Factura', plural: 'Facturas', en: 'Invoice' },
  credit_note: { label: 'Factura rectificativa', plural: 'Rectificativas', en: 'Credit note' },
  quote: { label: 'Presupuesto', plural: 'Presupuestos', en: 'Quote' },
  proforma: { label: 'Proforma', plural: 'Proformas', en: 'Proforma invoice' },
  royalty: { label: 'Liquidación', plural: 'Liquidaciones', en: 'Statement' },
}

export const EXPENSE_REGIME: Record<ExpenseRegime, { label: string; hint: string }> = {
  national: { label: 'Nacional con IVA', hint: 'Proveedor español: IVA soportado deducible.' },
  eu_reverse: { label: 'UE · inversión del sujeto pasivo', hint: 'Proveedor de la UE (p. ej. plugins de Alemania). IVA autoliquidado: se declara y se deduce en el 303.' },
  import_reverse: { label: 'Fuera de la UE · inversión del sujeto pasivo', hint: 'Servicios de empresas no establecidas (p. ej. software de EE. UU.). IVA autoliquidado.' },
  no_vat: { label: 'Sin IVA', hint: 'Cuota de autónomos, seguros, tasas, operaciones exentas…' },
}

export const FILE_KIND: Record<FileKind, string> = {
  brief: 'Brief',
  version: 'Versión',
  stem: 'Stems',
  reference: 'Referencia',
  contract: 'Contrato',
  receipt: 'Justificante',
  statement: 'Liquidación',
  other: 'Otro',
}

export const ROYALTY_TYPES = [
  { id: 'performance', name: 'Comunicación pública (performance)' },
  { id: 'mechanical', name: 'Reproducción mecánica' },
  { id: 'sync', name: 'Sincronización' },
  { id: 'publishing', name: 'Editorial (publishing)' },
  { id: 'streaming', name: 'Streaming / digital' },
  { id: 'master', name: 'Máster / grabación' },
  { id: 'neighboring', name: 'Derechos conexos' },
  { id: 'other', name: 'Otros' },
]

export const ACCOUNT_KINDS = [
  { value: 'bank', label: 'Banco' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'wise', label: 'Wise' },
  { value: 'stripe', label: 'Stripe' },
  { value: 'cash', label: 'Efectivo' },
  { value: 'other', label: 'Otra' },
]
