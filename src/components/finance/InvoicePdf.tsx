// PDF de facturas y presupuestos con el mismo diseño que las de Holded. Se carga de forma diferida.
import { Document, Font, Image, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer'
import regularUrl from '@/assets/fonts/DejaVuSansCondensed.ttf?url'
import boldUrl from '@/assets/fonts/DejaVuSansCondensed-Bold.ttf?url'
import { db } from '@/lib/db'
import { countryName } from '@/lib/countries'
import { fxNote } from '@/lib/fxNote'
import { DOC_TYPE } from '@/lib/labels'
import { LEGAL_MENTIONS } from '@/lib/sales'
import { docTotals, lineBase } from '@/lib/tax'
import type { Contact, SalesDoc, SettingsData } from '@/lib/types'

Font.register({ family: 'DejaVu', fonts: [{ src: regularUrl }, { src: boldUrl, fontWeight: 'bold' }] })
Font.registerHyphenationCallback((w) => [w])

const L = {
  es: {
    invoice: 'Factura', credit_note: 'Factura rectificativa', quote: 'Presupuesto', proforma: 'Factura proforma', royalty: 'Factura',
    number: 'Número #', date: 'Fecha', due: 'Vencimiento', validUntil: 'Válido hasta', rectifies: 'Rectifica a', client: 'Cliente',
    concept: 'Concepto', price: 'Precio', units: 'Unidades', subtotal: 'Subtotal', vat: 'IVA', total: 'Total', disc: 'Dto.',
    base: 'Base imponible', discount: 'Descuento', vatLine: 'IVA', irpf: 'Retención IRPF', notSubject: 'No sujeto', reverse: 'Inversión del sujeto pasivo', exempt: 'Exento',
    notes: 'Observaciones', payment: 'Forma de pago', transfer: 'Transferencia bancaria',
    page: (n: number, t: number) => `Pág. ${n} de ${t}`, draft: 'Borrador',
  },
  en: {
    invoice: 'Invoice', credit_note: 'Credit note', quote: 'Quote', proforma: 'Proforma invoice', royalty: 'Invoice',
    number: 'Number #', date: 'Date', due: 'Due date', validUntil: 'Valid until', rectifies: 'Corrects', client: 'Client',
    concept: 'Description', price: 'Price', units: 'Units', subtotal: 'Subtotal', vat: 'VAT', total: 'Total', disc: 'Disc.',
    base: 'Taxable base', discount: 'Discount', vatLine: 'VAT', irpf: 'Spanish withholding (IRPF)', notSubject: 'Not subject to VAT', reverse: 'Reverse charge', exempt: 'Exempt',
    notes: 'Notes', payment: 'Payment details', transfer: 'Bank transfer',
    page: (n: number, t: number) => `Page ${n} of ${t}`, draft: 'Draft',
  },
}

const INK = '#000000'
const M = 32 // margen lateral (pt), como Holded

const s = StyleSheet.create({
  page: { paddingTop: 32, paddingHorizontal: M, paddingBottom: 72, fontFamily: 'DejaVu', fontSize: 8.8, color: INK, lineHeight: 1.48 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, height: 3, backgroundColor: INK },
  title: { fontSize: 19.5, fontWeight: 'bold', marginBottom: 14, lineHeight: 1.1 },
  bold: { fontWeight: 'bold' },
  metaRow: { flexDirection: 'row', width: 131, paddingVertical: 1.6 },
  metaLabel: { width: 66, fontWeight: 'bold', paddingLeft: 2 },
  metaValue: { flex: 1, textAlign: 'right' },
  parties: { flexDirection: 'row', marginTop: 26, marginBottom: 34 },
  th: { fontSize: 6.7, textTransform: 'uppercase', paddingBottom: 8 },
  td: { paddingTop: 7, paddingBottom: 7 },
  totalsRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6.5 },
  rule: { position: 'absolute', left: M, right: M, bottom: 49, height: 0.8, backgroundColor: INK },
  // lineHeight 0: con el interlineado heredado de la página, react-pdf no pinta el texto dinámico («Pág. X de Y»).
  footText: { position: 'absolute', left: M, right: M, bottom: 22, fontSize: 6.4, lineHeight: 0 },
})

const SYMBOL: Record<string, string> = { USD: '$', GBP: '£', CAD: 'CA$', AUD: 'A$', MXN: 'MX$', JPY: '¥', CHF: 'CHF ' }

/** Importe al estilo Holded: «$611,07», «£1.200,00», «611,07€». */
export function holdedMoney(n: number, currency: string) {
  const neg = n < 0
  const body = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as never }).format(Math.abs(n))
  const out = currency === 'EUR' ? `${body}€` : SYMBOL[currency] ? `${SYMBOL[currency]}${body}` : `${body} ${currency}`
  return neg ? `-${out}` : out
}
const dmy = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '')
const numStr = (n: number) => String(Number(n)).replace('.', ',')

function cityLine(c: { city?: string | null; postal_code?: string | null; province?: string | null; country?: string | null }, withCountry: boolean) {
  const spanish = !c.country || c.country === 'ES'
  const head = spanish ? [c.city && c.postal_code ? `${c.city} (${c.postal_code})` : c.city || c.postal_code, c.province].filter(Boolean).join(', ') : [c.city, [c.province, c.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return [head, withCountry ? countryName(c.country || 'ES') : null].filter(Boolean).join(', ')
}

function InvoiceDoc({ doc, contact, settings, logo, rectifiesCode }: { doc: SalesDoc; contact?: Contact; settings: SettingsData; logo?: string | null; rectifiesCode?: string | null }) {
  const lang = doc.language === 'en' ? 'en' : 'es'
  const t = L[lang]
  const tot = docTotals(doc)
  const p = settings.profile
  const money = (n: number) => holdedMoney(n, doc.currency)
  const isQuote = doc.doc_type === 'quote' || doc.doc_type === 'proforma'
  const hasDisc = doc.lines.some((l) => Number(l.discount) > 0)
  const mention = doc.tax_regime !== 'national' ? LEGAL_MENTIONS[doc.tax_regime][lang] : null
  // En otra divisa: los euros que corresponden, como ponían las facturas de Holded
  const fx = fxNote(doc)
  const showIban = !isQuote && !!p.iban && (doc.meta?.show_iban ?? doc.tax_regime === 'national')
  const code = doc.code || t.draft
  const clientName = contact ? (contact.legal_name && contact.name && contact.legal_name !== contact.name ? `${contact.legal_name} - ${contact.name}` : contact.legal_name || contact.name) : '—'
  const taxLabel = (rate: number) => (rate > 0 ? `${t.vatLine} ${numStr(rate)}%` : doc.tax_regime === 'eu_reverse' ? t.reverse : doc.tax_regime === 'exempt' ? t.exempt : t.notSubject)

  // Columnas como en Holded: concepto ancho, el resto alineado a la izquierda y el total a la derecha.
  // La del total crece si hay importes largos (a costa del concepto).
  const lineTotal = (l: (typeof doc.lines)[number]) => lineBase(l) * (1 + Number(l.vat) / 100)
  const longest = Math.max(...doc.lines.map((l) => Math.max(money(lineTotal(l)).length, money(Number(l.price)).length)), 7)
  const extra = Math.max(0, (longest - 7) * 1.1)
  const pctW = (n: number) => `${n}%`
  const w = hasDisc
    ? { concept: pctW(44 - extra), price: pctW(12 + extra / 3), units: '10%', disc: '7%', subtotal: pctW(12.5 + extra / 3), vat: '5%', total: pctW(9.5 + extra / 3) }
    : { concept: pctW(52.5 - extra), price: pctW(12 + extra / 3), units: '12.5%', disc: '0%', subtotal: pctW(12.5 + extra / 3), vat: '4.5%', total: pctW(6 + extra / 3) }
  const due = doc.due_date ?? (isQuote ? null : doc.issue_date)

  return (
    <Document title={doc.code ?? t[doc.doc_type]} author={p.legal_name || p.name || ''} creator="scorentia." producer="scorentia.">
      <Page size="A4" style={s.page}>
        <View style={s.topBar} fixed />

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View>
            <Text style={s.title}>{t[doc.doc_type]}</Text>
            <View style={s.metaRow}>
              <Text style={s.metaLabel}>{t.number}</Text>
              <Text style={s.metaValue}>{code}</Text>
            </View>
            <View style={s.metaRow}>
              <Text style={s.metaLabel}>{t.date}</Text>
              <Text style={s.metaValue}>{dmy(doc.issue_date)}</Text>
            </View>
            {due ? (
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>{isQuote ? t.validUntil : t.due}</Text>
                <Text style={s.metaValue}>{dmy(due)}</Text>
              </View>
            ) : null}
            {rectifiesCode ? (
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>{t.rectifies}</Text>
                <Text style={s.metaValue}>{rectifiesCode}</Text>
              </View>
            ) : null}
          </View>
          {logo ? <Image src={logo} style={{ maxHeight: 54, maxWidth: 170, objectFit: 'contain', marginTop: 2 }} /> : null}
        </View>

        <View style={s.parties}>
          <View style={{ width: '68%', paddingRight: 16 }}>
            <Text style={s.bold}>{p.legal_name || p.name}</Text>
            {p.address ? <Text>{p.address}</Text> : null}
            <Text>{cityLine(p, true)}</Text>
            {p.tax_id ? <Text>{doc.tax_regime === 'eu_reverse' && p.vat_number ? p.vat_number : p.tax_id}</Text> : null}
            {p.email || p.phone ? <Text> </Text> : null}
            {p.email ? <Text>{p.email}</Text> : null}
            {p.phone ? <Text>{p.phone}</Text> : null}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.bold}>{t.client}</Text>
            <Text>{clientName}</Text>
            {contact?.address ? <Text>{contact.address}</Text> : null}
            {contact && (contact.city || contact.postal_code || contact.province) ? <Text>{cityLine(contact, false)}</Text> : null}
            {contact?.vat_number || contact?.tax_id ? <Text>{doc.tax_regime === 'eu_reverse' ? contact.vat_number || contact.tax_id : contact.tax_id || contact.vat_number}</Text> : null}
            {contact?.phone ? <Text>{contact.phone}</Text> : null}
          </View>
        </View>

        <View style={{ flexDirection: 'row', borderBottomWidth: 0.8, borderBottomColor: INK }} fixed>
          <Text style={[s.th, { width: w.concept }]}>{t.concept}</Text>
          <Text style={[s.th, { width: w.price }]}>{t.price}</Text>
          <Text style={[s.th, { width: w.units }]}>{t.units}</Text>
          {hasDisc ? <Text style={[s.th, { width: w.disc }]}>{t.disc}</Text> : null}
          <Text style={[s.th, { width: w.subtotal }]}>{t.subtotal}</Text>
          <Text style={[s.th, { width: w.vat }]}>{t.vat}</Text>
          <Text style={[s.th, { width: w.total, textAlign: 'right' }]}>{t.total}</Text>
        </View>
        {doc.lines.map((l) => {
          const sub = lineBase(l)
          return (
            <View key={l.id} style={{ flexDirection: 'row' }} wrap={false}>
              <View style={[s.td, { width: w.concept, paddingRight: 10 }]}>
                <Text>{l.concept || '—'}</Text>
                {l.description ? <Text style={{ color: '#444', fontSize: 7.2, marginTop: 1 }}>{l.description}</Text> : null}
              </View>
              <Text style={[s.td, { width: w.price }]}>{money(Number(l.price))}</Text>
              <Text style={[s.td, { width: w.units }]}>{numStr(l.qty)}</Text>
              {hasDisc ? <Text style={[s.td, { width: w.disc }]}>{l.discount ? `${numStr(l.discount)}%` : ''}</Text> : null}
              <Text style={[s.td, { width: w.subtotal }]}>{money(sub)}</Text>
              <Text style={[s.td, { width: w.vat }]}>{numStr(l.vat)}%</Text>
              <Text style={[s.td, { width: w.total, textAlign: 'right' }]}>{money(lineTotal(l))}</Text>
            </View>
          )
        })}

        <View style={{ flexDirection: 'row', marginTop: 14 }} wrap={false}>
          <View style={{ width: '50%' }} />
          <View style={{ width: '50%', borderTopWidth: 0.8, borderTopColor: INK, paddingTop: 3 }}>
            {tot.discount > 0 ? (
              <View style={s.totalsRow}>
                <Text style={s.bold}>{t.discount.toUpperCase()}</Text>
                <Text style={s.bold}>-{money(tot.discount)}</Text>
              </View>
            ) : null}
            <View style={s.totalsRow}>
              <Text style={s.bold}>{t.base.toUpperCase()}</Text>
              <Text style={s.bold}>{money(tot.base)}</Text>
            </View>
            {(tot.byVat.length ? tot.byVat : [{ rate: 0, base: tot.base, vat: 0 }]).map((g) => (
              <View key={g.rate} style={s.totalsRow}>
                <Text style={s.bold}>{taxLabel(g.rate)}</Text>
                <Text style={s.bold}>{money(g.vat)}</Text>
              </View>
            ))}
            {tot.irpf !== 0 ? (
              <View style={s.totalsRow}>
                <Text style={s.bold}>
                  {t.irpf}
                  {tot.irpfRate > 0 ? ` ${numStr(tot.irpfRate)}%` : ''}
                </Text>
                <Text style={s.bold}>-{money(tot.irpf)}</Text>
              </View>
            ) : null}
            <View style={[s.totalsRow, { borderTopWidth: 0.8, borderTopColor: INK, marginTop: 2 }]}>
              <Text style={s.bold}>{t.total.toUpperCase()}</Text>
              <Text style={s.bold}>{money(tot.total)}</Text>
            </View>
          </View>
        </View>

        {fx || doc.notes || mention ? (
          <View style={{ marginTop: 24 }} wrap={false}>
            <Text style={s.bold}>{t.notes}</Text>
            {fx ? <Text>{fx}</Text> : null}
            {doc.notes ? <Text style={{ marginTop: fx ? 4 : 0 }}>{doc.notes}</Text> : null}
            {mention ? <Text style={{ marginTop: fx || doc.notes ? 4 : 0 }}>{mention}</Text> : null}
          </View>
        ) : null}

        {showIban ? (
          <View style={{ marginTop: 16 }} wrap={false}>
            <Text style={s.bold}>{t.payment}</Text>
            <Text>{doc.meta?.payment_method || t.transfer}</Text>
            <Text>IBAN: {p.iban}</Text>
            {p.swift ? <Text>SWIFT/BIC: {p.swift}</Text> : null}
          </View>
        ) : null}

        {doc.footer ? (
          <Text style={{ position: 'absolute', left: M, right: M, bottom: 62, fontSize: 6.5, textAlign: 'center', color: '#444' }} fixed>
            {doc.footer}
          </Text>
        ) : null}
        <View style={s.rule} fixed />
        <Text style={s.footText} fixed>
          {`${code} - ${money(tot.total)}${due ? ` ${isQuote ? t.validUntil : t.due} ${dmy(due)}` : ''}`}
        </Text>
        <Text style={[s.footText, { textAlign: 'right' }]} render={({ pageNumber, totalPages }) => t.page(pageNumber, totalPages)} fixed />
      </Page>
    </Document>
  )
}

export async function renderInvoicePdf(args: { doc: SalesDoc; contact?: Contact; settings: SettingsData; logo?: string | null; rectifiesCode?: string | null }) {
  return pdf(<InvoiceDoc {...args} />).toBlob()
}

/** Logo de Ajustes como data URL (o null si no hay). */
export async function loadLogo(settings: SettingsData) {
  const path = settings.profile.logo_path
  if (!path) return null
  try {
    const blob = await (await fetch(await db.storage.url(path))).blob()
    return await new Promise<string>((res) => {
      const r = new FileReader()
      r.onload = () => res(String(r.result))
      r.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/** Nombre del archivo: «S26T3002 - Soundrop.pdf». */
export function pdfName(doc: SalesDoc, contact?: Contact | null) {
  const head = doc.code || `${DOC_TYPE[doc.doc_type][doc.language === 'en' ? 'en' : 'label']} borrador`
  return `${head}${contact ? ` - ${contact.name}` : ''}.pdf`.replace(/[/\\?%*:|"<>]/g, '-')
}
