// Generación de PDF de facturas / presupuestos. Se carga de forma diferida.
import { Document, Image, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer'
import { countryName } from '@/lib/countries'
import { fmtDate } from '@/lib/format'
import { LEGAL_MENTIONS } from '@/lib/sales'
import { docTotals, lineBase } from '@/lib/tax'
import type { Contact, SalesDoc, SettingsData } from '@/lib/types'

const L = {
  es: {
    invoice: 'Factura', credit_note: 'Factura rectificativa', quote: 'Presupuesto', proforma: 'Factura proforma', royalty: 'Liquidación',
    number: 'Número', date: 'Fecha', due: 'Vencimiento', validUntil: 'Válido hasta', billTo: 'Facturar a', from: 'Emisor',
    concept: 'Concepto', qty: 'Cant.', price: 'Precio', disc: 'Dto.', vat: 'IVA', amount: 'Importe',
    subtotal: 'Base imponible', discount: 'Descuento', vatLine: 'IVA', irpf: 'Retención IRPF', total: 'Total',
    payment: 'Forma de pago', transfer: 'Transferencia bancaria', notes: 'Notas', rectifies: 'Rectifica a la factura', taxId: 'NIF', vatId: 'NIF-IVA',
    eqEur: 'Contravalor en euros', rate: 'tipo de cambio',
  },
  en: {
    invoice: 'Invoice', credit_note: 'Credit note', quote: 'Quote', proforma: 'Proforma invoice', royalty: 'Statement',
    number: 'Number', date: 'Date', due: 'Due date', validUntil: 'Valid until', billTo: 'Bill to', from: 'From',
    concept: 'Description', qty: 'Qty', price: 'Unit price', disc: 'Disc.', vat: 'VAT', amount: 'Amount',
    subtotal: 'Subtotal', discount: 'Discount', vatLine: 'VAT', irpf: 'Spanish withholding tax (IRPF)', total: 'Total',
    payment: 'Payment details', transfer: 'Bank transfer', notes: 'Notes', rectifies: 'Corrects invoice', taxId: 'Tax ID', vatId: 'VAT ID',
    eqEur: 'Equivalent in EUR', rate: 'exchange rate',
  },
}

const GOLD = '#785B2D'
const INK = '#171923'
const MUTED = '#525969'
const LINE = '#E4E7ED'

const s = StyleSheet.create({
  page: { padding: 44, paddingBottom: 64, fontSize: 9.5, color: INK, fontFamily: 'Helvetica', lineHeight: 1.45 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: GOLD },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  brand: { fontSize: 22, color: INK, letterSpacing: -0.3 },
  title: { fontSize: 18, fontFamily: 'Helvetica-Bold', marginBottom: 6 },
  label: { fontSize: 7.5, color: MUTED, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 3 },
  muted: { color: MUTED },
  bold: { fontFamily: 'Helvetica-Bold' },
  th: { fontSize: 7.5, color: MUTED, textTransform: 'uppercase', letterSpacing: 0.6, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: INK },
  td: { paddingVertical: 7, borderBottomWidth: 0.5, borderBottomColor: LINE },
  footer: { position: 'absolute', bottom: 26, left: 44, right: 44, fontSize: 7.5, color: MUTED, textAlign: 'center' },
})

const fmt = (n: number, currency: string, lang: 'es' | 'en') =>
  new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-GB', { style: 'currency', currency, useGrouping: 'always' as any }).format(n)

function InvoiceDoc({ doc, contact, settings, logo, rectifiesCode }: { doc: SalesDoc; contact?: Contact; settings: SettingsData; logo?: string | null; rectifiesCode?: string | null }) {
  const lang = doc.language ?? 'es'
  const t = L[lang]
  const tot = docTotals(doc)
  const p = settings.profile
  const money = (n: number) => fmt(n, doc.currency, lang)
  const isQuote = doc.doc_type === 'quote'
  const hasDisc = doc.lines.some((l) => Number(l.discount) > 0)
  const mention = doc.tax_regime !== 'national' ? LEGAL_MENTIONS[doc.tax_regime][lang] : null
  const date = (d: string | null) => (d ? (lang === 'es' ? fmtDate(d, 'dd/MM/yyyy') : new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })) : '—')

  const col = { concept: '50%', qty: '9%', price: '15%', disc: '8%', vat: '8%', amount: '18%' }
  if (!hasDisc) col.concept = '58%'

  return (
    <Document title={`${t[doc.doc_type]} ${doc.code ?? ''}`} author={p.name || 'scorentia.'} creator="scorentia.">
      <Page size="A4" style={s.page}>
        <View style={s.topBar} fixed />
        <View style={[s.between, { marginBottom: 30, alignItems: 'flex-start' }]}>
          <View>
            {logo ? <Image src={logo} style={{ maxHeight: 46, maxWidth: 170, objectFit: 'contain' }} /> : <Text style={s.brand}>{p.name || 'scorentia.'}</Text>}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.title}>{t[doc.doc_type]}</Text>
            <Text style={[s.bold, { fontSize: 11 }]}>{doc.code ?? (lang === 'es' ? 'Borrador' : 'Draft')}</Text>
          </View>
        </View>

        <View style={[s.row, { marginBottom: 26, gap: 24 }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>{t.from}</Text>
            <Text style={s.bold}>{p.legal_name || p.name}</Text>
            {p.tax_id ? <Text>{t.taxId}: {p.tax_id}</Text> : null}
            {p.vat_number && doc.tax_regime !== 'national' ? <Text>{t.vatId}: {p.vat_number}</Text> : null}
            {p.address ? <Text style={s.muted}>{p.address}</Text> : null}
            {(p.postal_code || p.city) && <Text style={s.muted}>{[p.postal_code, p.city, p.province].filter(Boolean).join(' · ')}</Text>}
            <Text style={s.muted}>{countryName(p.country || 'ES')}</Text>
            {p.email ? <Text style={s.muted}>{p.email}</Text> : null}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>{t.billTo}</Text>
            <Text style={s.bold}>{contact?.legal_name || contact?.name || '—'}</Text>
            {contact?.tax_id ? <Text>{t.taxId}: {contact.tax_id}</Text> : null}
            {contact?.vat_number ? <Text>{t.vatId}: {contact.vat_number}</Text> : null}
            {contact?.address ? <Text style={s.muted}>{contact.address}</Text> : null}
            {(contact?.postal_code || contact?.city) && <Text style={s.muted}>{[contact?.postal_code, contact?.city, contact?.province].filter(Boolean).join(' · ')}</Text>}
            {contact?.country ? <Text style={s.muted}>{countryName(contact.country)}</Text> : null}
          </View>
          <View style={{ width: 120 }}>
            <Text style={s.label}>{t.date}</Text>
            <Text style={{ marginBottom: 6 }}>{date(doc.issue_date)}</Text>
            {doc.due_date ? (
              <>
                <Text style={s.label}>{isQuote ? t.validUntil : t.due}</Text>
                <Text>{date(doc.due_date)}</Text>
              </>
            ) : null}
            {rectifiesCode ? (
              <>
                <Text style={[s.label, { marginTop: 6 }]}>{t.rectifies}</Text>
                <Text>{rectifiesCode}</Text>
              </>
            ) : null}
          </View>
        </View>

        <View style={s.row}>
          <Text style={[s.th, { width: col.concept }]}>{t.concept}</Text>
          <Text style={[s.th, { width: col.qty, textAlign: 'right' }]}>{t.qty}</Text>
          <Text style={[s.th, { width: col.price, textAlign: 'right' }]}>{t.price}</Text>
          {hasDisc && <Text style={[s.th, { width: col.disc, textAlign: 'right' }]}>{t.disc}</Text>}
          <Text style={[s.th, { width: col.vat, textAlign: 'right' }]}>{t.vat}</Text>
          <Text style={[s.th, { width: col.amount, textAlign: 'right' }]}>{t.amount}</Text>
        </View>
        {doc.lines.map((l) => (
          <View key={l.id} style={s.row} wrap={false}>
            <View style={[s.td, { width: col.concept, paddingRight: 8 }]}>
              <Text>{l.concept || '—'}</Text>
              {l.description ? <Text style={[s.muted, { fontSize: 8.5 }]}>{l.description}</Text> : null}
            </View>
            <Text style={[s.td, { width: col.qty, textAlign: 'right' }]}>{String(l.qty).replace('.', lang === 'es' ? ',' : '.')}</Text>
            <Text style={[s.td, { width: col.price, textAlign: 'right' }]}>{money(Number(l.price))}</Text>
            {hasDisc && <Text style={[s.td, { width: col.disc, textAlign: 'right' }]}>{l.discount ? `${l.discount}%` : ''}</Text>}
            <Text style={[s.td, { width: col.vat, textAlign: 'right' }]}>{l.vat}%</Text>
            <Text style={[s.td, { width: col.amount, textAlign: 'right' }]}>{money(lineBase(l))}</Text>
          </View>
        ))}

        <View style={[s.row, { marginTop: 18 }]} wrap={false}>
          <View style={{ flex: 1, paddingRight: 30 }}>
            {mention ? <Text style={[s.muted, { fontSize: 8.5, marginBottom: 10 }]}>{mention}</Text> : null}
            {doc.notes ? (
              <>
                <Text style={s.label}>{t.notes}</Text>
                <Text style={{ marginBottom: 10 }}>{doc.notes}</Text>
              </>
            ) : null}
            {!isQuote && p.iban ? (
              <>
                <Text style={s.label}>{t.payment}</Text>
                <Text>{doc.meta?.payment_method || t.transfer}</Text>
                <Text>IBAN: {p.iban}</Text>
                {p.swift ? <Text>SWIFT/BIC: {p.swift}</Text> : null}
              </>
            ) : null}
          </View>
          <View style={{ width: 220 }}>
            {tot.discount > 0 && (
              <View style={[s.between, { paddingVertical: 3 }]}>
                <Text style={s.muted}>{t.discount}</Text>
                <Text>-{money(tot.discount)}</Text>
              </View>
            )}
            <View style={[s.between, { paddingVertical: 3 }]}>
              <Text style={s.muted}>{t.subtotal}</Text>
              <Text>{money(tot.base)}</Text>
            </View>
            {tot.byVat.map((g) => (
              <View key={g.rate} style={[s.between, { paddingVertical: 3 }]}>
                <Text style={s.muted}>
                  {t.vatLine} {g.rate}%
                </Text>
                <Text>{money(g.vat)}</Text>
              </View>
            ))}
            {tot.irpf !== 0 && (
              <View style={[s.between, { paddingVertical: 3 }]}>
                <Text style={s.muted}>
                  {t.irpf} {tot.irpfRate > 0 ? `${tot.irpfRate}%` : ''}
                </Text>
                <Text>-{money(tot.irpf)}</Text>
              </View>
            )}
            <View style={[s.between, { marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: INK }]}>
              <Text style={[s.bold, { fontSize: 12 }]}>{t.total}</Text>
              <Text style={[s.bold, { fontSize: 12 }]}>{money(tot.total)}</Text>
            </View>
            {doc.currency !== 'EUR' && (
              <Text style={[s.muted, { fontSize: 7.5, marginTop: 4, textAlign: 'right' }]}>
                {t.eqEur}: {fmt(tot.totalEur, 'EUR', lang)} ({t.rate} {doc.exchange_rate})
              </Text>
            )}
          </View>
        </View>

        <Text style={s.footer} fixed>
          {doc.footer || [p.legal_name || p.name, p.tax_id, p.email, p.website].filter(Boolean).join('  ·  ')}
        </Text>
        <Text style={[s.footer, { bottom: 14 }]} render={({ pageNumber, totalPages }) => (totalPages > 1 ? `${pageNumber} / ${totalPages}` : '')} fixed />
      </Page>
    </Document>
  )
}

export async function renderInvoicePdf(args: { doc: SalesDoc; contact?: Contact; settings: SettingsData; logo?: string | null; rectifiesCode?: string | null }) {
  return pdf(<InvoiceDoc {...args} />).toBlob()
}
