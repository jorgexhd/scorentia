import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AlertTriangle, Ban, Check, ChevronLeft, Copy, Download, FileMinus, FileText, Globe2, GripVertical, Mail, MoreHorizontal, Music2, Paperclip, Plus, RefreshCw, Send, Sparkles, Trash2, Undo2, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { useMutations, useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { contactRegime, CURRENCIES, REGIME_LABEL } from '@/lib/countries'
import { fmtDate, fmtShort, money, round2, todayISO } from '@/lib/format'
import { eurRate } from '@/lib/fx'
import { fxModeOf, fxNote, OFFICIAL_FX_SOURCES as OFFICIAL_SOURCES } from '@/lib/fxNote'
import { accountOptions, DOC_TYPE, PAY_STATE, QUOTE_STATE, ROYALTY_TYPES } from '@/lib/labels'
import { docLedgerAccount, INCOME_ACCOUNTS, ledgerOptions } from '@/lib/accounting'
import { applyContactTaxes, assignNumber, blankDoc, duplicateCode, duplicateDoc, LEGAL_MENTIONS, newLine, suggestCode } from '@/lib/sales'
import { docPayState, docReserve, docTotals, lineBase, manualEur, type DocTotals } from '@/lib/tax'
import { projectWorkflow } from '@/lib/projects'
import type { DocLine, DocType, FileRow, SalesDoc, TaxRegime } from '@/lib/types'
import { AmountInput, Badge, Button, Card, CardHeader, Checkbox, EmptyState, Input, Money, PageSkeleton, Segmented, Select, Textarea } from '@/components/ui'
import { Menu, useConfirm } from '@/components/ui/overlay'
import { ContactSelect, ProjectSelect } from '@/components/ContactForm'
import { PaymentModal } from '@/components/finance/PaymentModal'
import { downloadBlob } from '@/lib/csv'
import { DropZone, FileLine, FilePreview, useFileActions } from '@/components/files'
import { useCompose } from '@/components/mail/Compose'
import { parseAddressList } from '@/lib/gmail/mime'
import { takeFiles } from '@/lib/gmail/handoff'

const VAT_OPTS = [21, 10, 4, 0].map((v) => ({ value: String(v), label: `${v} %` }))
const IRPF_OPTS = [0, 7, 15, 19].map((v) => ({ value: String(v), label: `${v} %` }))

export default function SalesEditor() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { rows: docs, loading } = useRows('sales_docs')
  const { rows: contacts } = useRows('contacts')
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: movements } = useRows('movements')
  const { rows: files } = useRows('files')
  const { settings } = useSettings()
  const { upload } = useFileActions()
  const { idx } = useWorkflowIndex()
  const m = useMutations('sales_docs')
  const mm = useMutations('movements')
  const confirm = useConfirm()
  const compose = useCompose()
  const isNew = id === 'nuevo'
  const [doc, setDoc] = useState<SalesDoc | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [preview, setPreview] = useState<FileRow | null>(null)
  const loadedFor = useRef<string | null>(null)
  const autoCode = useRef<string | null>(null)
  /** Documento nuevo recién guardado: no hay que volver a montarlo en blanco mientras cambia la URL. */
  const justCreated = useRef<string | null>(null)

  // Carga / construcción inicial del documento
  useEffect(() => {
    if (loading) return
    if (!isNew) justCreated.current = null
    else if (justCreated.current) return
    const key = `${id}?${params.toString()}`
    if (loadedFor.current === key) return
    if (!isNew) {
      const found = docs.find((d) => d.id === id)
      if (found) {
        setDoc(structuredClone(found))
        setDirty(false)
        loadedFor.current = key
      }
      return
    }
    const type = (params.get('tipo') as DocType) || 'invoice'
    let d: SalesDoc
    const from = params.get('desde') && docs.find((x) => x.id === params.get('desde'))
    const rect = params.get('rectifica') && docs.find((x) => x.id === params.get('rectifica'))
    const conv = params.get('convertir') && docs.find((x) => x.id === params.get('convertir'))
    if (rect) {
      d = { ...duplicateDoc(rect, 'credit_note'), series: settings.invoicing.series.credit_note, rectifies_id: rect.id, lines: rect.lines.map((l) => ({ ...l, id: crypto.randomUUID(), qty: -Math.abs(l.qty) })), notes: null }
    } else if (conv) {
      d = { ...duplicateDoc(conv, 'invoice'), series: settings.invoicing.series.invoice, converted_from_id: conv.id }
    } else if (from) {
      d = { ...duplicateDoc(from, from.doc_type), series: from.series }
    } else {
      const project = projects.find((p) => p.id === params.get('proyecto'))
      const contact = contacts.find((c) => c.id === (params.get('cliente') ?? project?.client_id))
      d = blankDoc(type, settings, contact)
      if (project) {
        d.project_id = project.id
        d.currency = project.currency || d.currency
        const its = items.filter((i) => i.project_id === project.id && Number(i.fee) > 0).sort((a, b) => a.position - b.position)
        const base = d.lines[0]
        if (its.length) d.lines = its.map((i) => newLine(base.vat, base.irpf, { concept: `${project.name} — ${i.title}`, price: Number(i.fee), item_id: i.id }))
        else if (project.budget) d.lines = [newLine(base.vat, base.irpf, { concept: project.name, price: Number(project.budget) })]
        else d.lines = [newLine(base.vat, base.irpf, { concept: project.name })]
      }
    }
    // Adjunto traído desde el correo («Crear ingreso con este archivo»)
    const fromMail = takeFiles(params.get('correo'))
    if (fromMail) {
      setPendingFiles(fromMail.files)
      if (fromMail.date) d.issue_date = fromMail.date
      if (fromMail.concept && !d.lines[0]?.concept) d.lines = [{ ...d.lines[0], concept: fromMail.concept }, ...d.lines.slice(1)]
    }
    setDoc(d)
    setDirty(true)
    loadedFor.current = key
  }, [loading, id, isNew, params, docs, contacts, projects, items, settings])

  // Tipo de cambio automático
  useEffect(() => {
    if (!doc || doc.currency === 'EUR' || doc.exchange_rate !== 1 || fxModeOf(doc) === 'manual') return
    eurRate(doc.currency, doc.issue_date)
      .then((r) => setDoc((d) => (d ? { ...d, exchange_rate: round2(r * 10000) / 10000 } : d)))
      .catch(() => toast.message('Introduce el tipo de cambio manualmente', { description: 'No se ha podido consultar el BCE.' }))
  }, [doc?.currency, doc?.issue_date]) // eslint-disable-line react-hooks/exhaustive-deps

  const contact = useMemo(() => contacts.find((c) => c.id === doc?.contact_id), [contacts, doc?.contact_id])
  const totals = useMemo(() => (doc ? docTotals(doc) : null), [doc])
  const today = todayISO()
  const canSuggest = !!doc && (doc.doc_type === 'invoice' || doc.doc_type === 'credit_note')
  const linkOptions = useMemo(() => {
    const byProject = new Map<string, typeof items>()
    for (const i of items) byProject.set(i.project_id, [...(byProject.get(i.project_id) ?? []), i])
    return [...projects]
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
      .flatMap((p) => [
        { value: `p:${p.id}`, label: `Todo el proyecto`, group: p.name },
        ...(byProject.get(p.id) ?? []).sort((a, b) => a.position - b.position).map((i) => ({ value: `i:${i.id}`, label: i.title, group: p.name })),
      ])
  }, [projects, items])
  const suggestion = useMemo(() => (doc && canSuggest ? suggestCode(doc, docs, contact) : null), [doc?.id, doc?.contact_id, doc?.issue_date, canSuggest, docs, contact]) // eslint-disable-line react-hooks/exhaustive-deps

  // Número sugerido según el pagador (S26T3002…): se rellena solo en facturas nuevas mientras no lo cambies tú.
  useEffect(() => {
    if (!doc || !suggestion || doc.status !== 'draft' || docs.some((d) => d.id === doc.id && d.code)) return
    if (doc.code && doc.code !== autoCode.current) return
    if (doc.code === suggestion) return
    autoCode.current = suggestion
    setDoc((d) => (d ? { ...d, code: suggestion } : d))
  }, [suggestion]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading || !doc || !totals) {
    if (!loading && !isNew && !docs.find((d) => d.id === id)) return <EmptyState title="Documento no encontrado" action={<Button onClick={() => nav('/facturas')}>Volver</Button>} />
    return <PageSkeleton />
  }

  const set = (patch: Partial<SalesDoc>) => {
    setDoc((d) => (d ? { ...d, ...patch } : d))
    setDirty(true)
  }
  const setLine = (lineId: string, patch: Partial<DocLine>) => set({ lines: doc.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) })

  const isQuote = doc.doc_type === 'quote' || doc.doc_type === 'proforma'
  const isDraft = doc.status === 'draft'
  const persisted = docs.some((d) => d.id === doc.id)
  const pay = docPayState(doc, movements, today)
  const stateInfo = isQuote ? QUOTE_STATE[doc.status] : PAY_STATE[pay.state]
  const reserve = docReserve(doc, settings)
  const listPath = isQuote ? '/presupuestos' : '/facturas'
  const rectified = doc.rectifies_id ? docs.find((d) => d.id === doc.rectifies_id) : undefined
  const payments = movements.filter((mv) => mv.invoice_id === doc.id).sort((a, b) => a.date.localeCompare(b.date))
  const dup = duplicateCode(doc, docs)
  const own = files.filter((f) => f.entity_type === 'invoice' && f.entity_id === doc.id)
  const original = docs.find((d) => d.id === doc.id)
  const touchedIssued =
    !!original && (JSON.stringify(original.lines) !== JSON.stringify(doc.lines) || original.contact_id !== doc.contact_id || original.issue_date !== doc.issue_date || original.currency !== doc.currency || original.tax_regime !== doc.tax_regime)
  const isUs = contact?.country === 'US'

  async function save(patch: Partial<SalesDoc> = {}, quiet = false) {
    const next = { ...doc!, ...patch, code: (patch.code ?? doc!.code)?.trim() || null }
    // Con el cambio manual, el tipo guardado es el que sale de los euros cobrados.
    if (manualEur(next) !== null) next.exchange_rate = Math.round(docTotals(next).rate * 1e6) / 1e6
    if (!next.lines.some((l) => l.concept.trim() || l.price)) {
      toast.error('Añade al menos una línea con concepto o importe')
      return null
    }
    const clash = duplicateCode(next, docs)
    if (clash) {
      toast.error(`El número ${next.code} ya lo usa otro documento`, { description: `${DOC_TYPE[clash.doc_type].label} del ${fmtShort(clash.issue_date)}. Cámbialo antes de guardar.` })
      return null
    }
    setSaving(true)
    try {
      const saved = persisted ? await m.update(next.id, next) : await m.create(next)
      for (const f of pendingFiles) await upload(f, { entity_type: 'invoice', entity_id: next.id, project_id: next.project_id, kind: 'statement' })
      if (pendingFiles.length) setPendingFiles([])
      if (!persisted && next.converted_from_id) await m.update(next.converted_from_id, { status: 'invoiced' })
      setDoc(structuredClone({ ...next, ...saved }))
      setDirty(false)
      if (!quiet) toast.success('Guardado')
      if (!persisted) {
        loadedFor.current = `${next.id}?`
        justCreated.current = next.id
        nav(`/ventas/${next.id}`, { replace: true })
      }
      return saved
    } finally {
      setSaving(false)
    }
  }

  /** Al registrar un cobro en divisa: la factura pasa a contar lo que te llegó en euros. */
  async function applyPaidRate(eurPerUnit: number, account: string | null) {
    const d = doc!
    const net = round2(docTotals(d).total - Number(d.foreign_withholding || 0))
    const prev = d.meta?.fx_source
    const source = account ?? (prev && !OFFICIAL_SOURCES.includes(prev) ? prev : d.meta?.account) ?? undefined
    const meta = { ...(d.meta ?? {}), fx_mode: 'manual' as const, fx_eur: round2(net * eurPerUnit), fx_source: source }
    const exchange_rate = Math.round(docTotals({ ...d, meta }).rate * 1e6) / 1e6
    await m.update(d.id, { meta, exchange_rate })
    setDoc((x) => (x ? { ...x, meta, exchange_rate } : x))
    toast.success('Cambio de la factura actualizado', { description: `${money(meta.fx_eur)} en euros` })
  }

  async function issue() {
    if (!doc!.contact_id) {
      toast.error('Selecciona un cliente antes de emitir')
      return
    }
    const num = assignNumber(doc!, docs, settings, contact)
    const saved = await save({ ...num, status: isQuote ? 'sent' : 'issued' }, true)
    if (saved) toast.success(`${DOC_TYPE[doc!.doc_type].label} ${num.code} emitida`)
  }

  async function downloadPdf() {
    setPdfBusy(true)
    try {
      const { renderInvoicePdf, loadLogo, pdfName } = await import('@/components/finance/InvoicePdf')
      const blob = await renderInvoicePdf({ doc: doc!, contact, settings, logo: await loadLogo(settings), rectifiesCode: rectified?.code })
      downloadBlob(blob, pdfName(doc!, contact))
    } catch (e) {
      toast.error('No se ha podido generar el PDF', { description: String(e) })
    } finally {
      setPdfBusy(false)
    }
  }

  /** Abre un correo para el cliente con el PDF ya adjunto. */
  function emailDoc() {
    const d = doc!
    const en = d.language === 'en'
    const kind = MAIL_KIND[d.doc_type]?.[en ? 'en' : 'es'] ?? (en ? 'invoice' : 'factura')
    const me = settings.profile.name || settings.profile.legal_name || ''
    const greet = contact?.contact_person?.trim().split(/\s+/)[0]
    const amount = new Intl.NumberFormat(en ? 'en-US' : 'es-ES', { style: 'currency', currency: d.currency || 'EUR' }).format(docTotals(d).total)
    const body = en
      ? `Hi${greet ? ` ${greet}` : ''},\n\nPlease find attached ${kind} ${d.code ?? ''} for ${amount}.\n\nBest regards,\n${me}`
      : `Hola${greet ? ` ${greet}` : ''}:\n\nTe adjunto la ${kind} ${d.code ?? ''} por ${amount}.\n\nUn saludo,\n${me}`
    compose({
      title: en ? `Enviar ${MAIL_KIND[d.doc_type]?.es ?? 'factura'} (en inglés)` : `Enviar ${kind}`,
      to: parseAddressList(contact?.email),
      subject: `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${d.code ?? ''}${me ? ` · ${me}` : ''}`.replace(/\s+/g, ' ').trim(),
      body,
      loadAttachments: async () => {
        const { renderInvoicePdf, loadLogo, pdfName } = await import('@/components/finance/InvoicePdf')
        const blob = await renderInvoicePdf({ doc: d, contact, settings, logo: await loadLogo(settings), rectifiesCode: rectified?.code })
        return [{ filename: pdfName(d, contact), mimeType: 'application/pdf', data: new Uint8Array(await blob.arrayBuffer()) }]
      },
      onSent: () => {
        const meta = { ...(d.meta ?? {}), emailed_at: todayISO() }
        m.update(d.id, { meta })
        setDoc((x) => (x ? { ...x, meta } : x))
      },
    })
  }

  async function remove() {
    const ok = await confirm({
      title: `¿Eliminar ${DOC_TYPE[doc!.doc_type].label.toLowerCase()} ${doc!.code ?? '(borrador)'}?`,
      description: doc!.code && !isQuote ? 'Eliminar facturas emitidas rompe la numeración correlativa. Para corregirla es mejor emitir una rectificativa o anularla.' : 'Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      danger: true,
    })
    if (!ok) return
    if (persisted) await m.remove(doc!.id)
    nav(listPath)
  }

  const addFromCues = () => {
    const project = projects.find((p) => p.id === doc.project_id)
    if (!project) return
    const its = items.filter((i) => i.project_id === project.id).sort((a, b) => a.position - b.position)
    const wf = projectWorkflow(project, idx)
    const base = doc.lines[0] ?? newLine(settings.taxes.vat_default, 0)
    const lines = its.map((i) => newLine(base.vat, base.irpf, { concept: `${wf?.item_label ?? 'Cue'} — ${i.title}`, price: Number(i.fee || 0), item_id: i.id }))
    set({ lines: [...doc.lines.filter((l) => l.concept || l.price), ...lines] })
  }

  return (
    <div className="pb-16">
      <Link to={listPath} className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-text">
        <ChevronLeft className="size-4" /> {isQuote ? 'Presupuestos' : 'Facturas'}
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight">
              {DOC_TYPE[doc.doc_type].label} <span className="mono text-muted">{doc.code || (persisted ? 'sin número' : 'nueva')}</span>
            </h1>
            {stateInfo && <Badge tone={stateInfo.tone}>{stateInfo.label}</Badge>}
            {dirty && <span className="text-[12px] text-faint">Cambios sin guardar</span>}
            {!dirty && doc.meta?.emailed_at && <span className="text-[12px] text-faint">Enviada por correo el {fmtShort(doc.meta.emailed_at)}</span>}
          </div>
          {rectified && (
            <p className="mt-1 text-muted text-[13px]">
              Rectifica a{' '}
              <Link className="mono hover:underline" to={`/ventas/${rectified.id}`}>
                {rectified.code}
              </Link>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {persisted && (
            <Button icon={<Download className="size-4" />} onClick={downloadPdf} loading={pdfBusy}>
              PDF
            </Button>
          )}
          {persisted && !isDraft && doc.doc_type !== 'royalty' && doc.status !== 'cancelled' && (
            <Button icon={<Mail className="size-4" />} onClick={emailDoc} title={doc.meta?.emailed_at ? `Enviada por correo el ${fmtShort(doc.meta.emailed_at)}` : 'Enviar por correo con el PDF adjunto'}>
              Enviar
            </Button>
          )}
          {!isDraft && !isQuote && doc.status !== 'cancelled' && pay.state !== 'paid' && persisted && (
            <Button icon={<Wallet className="size-4" />} onClick={() => setPayOpen(true)}>
              Registrar cobro
            </Button>
          )}
          {doc.doc_type === 'quote' && doc.status !== 'invoiced' && persisted && (
            <Button icon={<FileText className="size-4" />} onClick={() => nav(`/ventas/nuevo?tipo=invoice&convertir=${doc.id}`)}>
              Convertir en factura
            </Button>
          )}
          {(dirty || !persisted) && (
            <Button variant={isDraft ? 'secondary' : 'primary'} onClick={() => save()} loading={saving}>
              {isDraft ? 'Guardar borrador' : 'Guardar cambios'}
            </Button>
          )}
          {isDraft && (
            <Button variant="primary" icon={<Send className="size-4" />} onClick={issue} loading={saving}>
              {isQuote ? 'Emitir' : 'Emitir factura'}
            </Button>
          )}
          {persisted && (
            <Menu
              trigger={
                <Button size="icon" aria-label="Más acciones">
                  <MoreHorizontal className="size-4" />
                </Button>
              }
              items={[
                { label: 'Duplicar', icon: <Copy />, onSelect: () => nav(`/ventas/nuevo?desde=${doc.id}`) },
                ...(doc.doc_type === 'invoice' && !isDraft ? [{ label: 'Crear factura rectificativa', icon: <FileMinus />, onSelect: () => nav(`/ventas/nuevo?tipo=credit_note&rectifica=${doc.id}`) }] : []),
                ...(doc.doc_type === 'quote'
                  ? [
                      { label: 'Marcar como aceptado', icon: <Check />, onSelect: () => save({ status: 'accepted' }) },
                      { label: 'Marcar como rechazado', icon: <X />, onSelect: () => save({ status: 'rejected' }) },
                    ]
                  : []),
                ...(!isDraft && !isQuote && doc.status !== 'cancelled' ? [{ label: 'Anular', icon: <Ban />, onSelect: () => save({ status: 'cancelled' }) }] : []),
                ...(!isDraft ? [{ label: 'Volver a borrador', icon: <Undo2 />, onSelect: () => save({ status: 'draft' }) }] : []),
                { separator: true, label: '' },
                { label: 'Eliminar', icon: <Trash2 />, danger: true, onSelect: remove },
              ]}
            />
          )}
        </div>
      </div>

      {!isDraft && !isQuote && dirty && touchedIssued && (
        <div className="mb-4 flex items-center gap-2 rounded-card border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
          <AlertTriangle className="size-4 shrink-0" /> Estás modificando una factura emitida. Si ya la enviaste, lo correcto es emitir una rectificativa.
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5 min-w-0">
          <Card className="p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="md:col-span-2">
                <ContactSelect
                  label="Cliente"
                  kind="client"
                  value={doc.contact_id}
                  onChange={(_, c) => {
                    setDoc((d) => (d ? applyContactTaxes(d, c, settings) : d))
                    setDirty(true)
                  }}
                  placeholder="Selecciona un cliente"
                />
              </div>
              <Input
                label={isQuote ? 'Número' : 'Número de factura'}
                value={doc.code ?? ''}
                onChange={(e) => set({ code: e.target.value.toUpperCase() || null })}
                placeholder={suggestion ?? (isQuote ? 'Se asigna al emitir' : 'p. ej. S26T3002')}
                className="mono uppercase"
                spellCheck={false}
                hint={
                  dup ? (
                    <span className="text-danger">
                      Ya existe: {DOC_TYPE[dup.doc_type].label.toLowerCase()} del {fmtShort(dup.issue_date)}
                    </span>
                  ) : suggestion && !doc.code ? (
                    <button type="button" className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => set({ code: suggestion })}>
                      <Sparkles className="size-3" /> Usar {suggestion}
                    </button>
                  ) : canSuggest ? (
                    'Iniciales del pagador + año + trimestre + nº'
                  ) : undefined
                }
              />
              <Input label="Fecha de emisión" type="date" value={doc.issue_date} onChange={(e) => set({ issue_date: e.target.value })} />
              <Input label={doc.doc_type === 'quote' ? 'Válido hasta' : 'Vencimiento'} type="date" value={doc.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value || null })} />
              <ProjectSelect value={doc.project_id} onChange={(pid) => set({ project_id: pid })} />
              <Select label="Categoría de ingreso" value={doc.category ?? ''} onChange={(e) => set({ category: e.target.value || null })} options={settings.income_categories.map((c) => ({ value: c.id, label: c.name }))} />
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              title="Conceptos"
              action={
                doc.project_id ? (
                  <Button size="sm" variant="ghost" onClick={addFromCues}>
                    Añadir desde cues
                  </Button>
                ) : undefined
              }
            />
            <div className="overflow-x-auto">
              <table className="data-table min-w-[800px] table-fixed">
                <thead>
                  <tr>
                    <th className="w-6" />
                    <th>Concepto</th>
                    <th className="num w-[68px]">Cant.</th>
                    <th className="num w-[108px]">Precio</th>
                    <th className="num w-[68px]">Dto. %</th>
                    <th className="w-[88px]">IVA</th>
                    <th className="w-[88px]">IRPF</th>
                    <th className="num w-[108px]">Importe</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {doc.lines.map((l) => (
                    <tr key={l.id} className="align-top">
                      <td className="pt-3 text-faint">
                        <GripVertical className="size-4" />
                      </td>
                      <td className="py-2">
                        <Input value={l.concept} onChange={(e) => setLine(l.id, { concept: e.target.value })} placeholder="Composición de música original…" aria-label="Concepto" />
                        <input value={l.description ?? ''} onChange={(e) => setLine(l.id, { description: e.target.value })} placeholder="Descripción (opcional)" className="mt-1 w-full bg-transparent px-2.5 text-[12px] text-muted outline-none placeholder:text-faint" aria-label="Descripción" />
                        {!isQuote && <LineLink line={l} options={linkOptions} onChange={(project_id, item_id) => setLine(l.id, { project_id, item_id })} />}
                      </td>
                      <td className="py-2">
                        <Input type="number" step="any" value={l.qty} onChange={(e) => setLine(l.id, { qty: Number(e.target.value) })} className="px-2 text-right tabular" aria-label="Cantidad" />
                      </td>
                      <td className="py-2">
                        <AmountInput value={l.price} onChange={(n) => setLine(l.id, { price: n })} aria-label="Precio" />
                      </td>
                      <td className="py-2">
                        <Input type="number" min={0} max={100} value={l.discount || ''} onChange={(e) => setLine(l.id, { discount: Number(e.target.value) })} className="px-2 text-right tabular" placeholder="0" aria-label="Descuento" />
                      </td>
                      <td className="py-2">
                        <Select value={String(l.vat)} onChange={(e) => setLine(l.id, { vat: Number(e.target.value) })} options={VAT_OPTS} aria-label="IVA" />
                      </td>
                      <td className="py-2">
                        <Select value={String(l.irpf)} onChange={(e) => setLine(l.id, { irpf: Number(e.target.value) })} options={IRPF_OPTS} aria-label="IRPF" />
                      </td>
                      <td className="num pt-4 font-medium">{money(lineBase(l), doc.currency)}</td>
                      <td className="pt-2">
                        <Button variant="ghost" size="icon-sm" aria-label="Eliminar línea" onClick={() => set({ lines: doc.lines.filter((x) => x.id !== l.id) })} disabled={doc.lines.length === 1}>
                          <Trash2 className="size-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-3">
              <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => set({ lines: [...doc.lines, newLine(doc.lines.at(-1)?.vat ?? settings.taxes.vat_default, doc.lines.at(-1)?.irpf ?? 0)] })}>
                Añadir línea
              </Button>
            </div>
          </Card>

          <Card className="p-5 grid gap-4 md:grid-cols-2">
            <Textarea label="Observaciones (salen en el PDF)" value={doc.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} rows={3} placeholder="Forma de pago, cuenta, referencia del pagador…" />
            <Textarea label="Pie de página (opcional)" value={doc.footer ?? ''} onChange={(e) => set({ footer: e.target.value || null })} rows={3} placeholder="Por defecto: número, total y vencimiento" />
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <Paperclip className="size-4 text-faint" /> Adjuntos
              <span className="font-normal text-faint">· liquidación, extracto, contrato…</span>
            </div>
            {own.map((f) => (
              <FileLine key={f.id} file={f} onPreview={setPreview} />
            ))}
            {pendingFiles.map((f, i) => (
              <div key={i} className="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-[13px]">
                <Paperclip className="size-3.5 text-faint" /> <span className="flex-1 truncate">{f.name}</span>
                <span className="text-[11px] text-faint">se sube al guardar</span>
                <button onClick={() => setPendingFiles(pendingFiles.filter((_, j) => j !== i))} aria-label="Quitar">
                  <X className="size-3.5 text-faint" />
                </button>
              </div>
            ))}
            <DropZone
              compact
              label="Arrastra o elige PDF, CSV o Excel"
              onFiles={(fs) => (persisted ? fs.forEach((f) => upload(f, { entity_type: 'invoice', entity_id: doc.id, project_id: doc.project_id, kind: 'statement' })) : setPendingFiles([...pendingFiles, ...fs]))}
            />
          </Card>

          {!isQuote && (
            <details className="group rounded-card border border-border bg-panel" open={!!(doc.meta?.period || doc.meta?.works || doc.meta?.territory || doc.meta?.right_type)}>
              <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
                <Music2 className="size-4 text-faint" /> Datos de royalties
                <span className="font-normal text-faint">· opcional, solo para ti</span>
                <span className="ml-auto text-faint transition-transform group-open:rotate-90">›</span>
              </summary>
              <div className="grid grid-cols-1 gap-4 px-5 pb-5 md:grid-cols-2">
                <Input label="Periodo liquidado" value={doc.meta?.period ?? ''} onChange={(e) => set({ meta: { ...(doc.meta ?? {}), period: e.target.value || undefined } })} placeholder="p. ej. agosto 2026 · 2.º semestre" />
                <Select label="Tipo de derecho" value={doc.meta?.right_type ?? ''} onChange={(e) => set({ meta: { ...(doc.meta ?? {}), right_type: e.target.value || undefined } })} options={ROYALTY_TYPES.map((r) => ({ value: r.id, label: r.name }))} placeholder="—" />
                <Input label="Obras / catálogo" value={doc.meta?.works ?? ''} onChange={(e) => set({ meta: { ...(doc.meta ?? {}), works: e.target.value || undefined } })} placeholder="Títulos incluidos" />
                <Input label="Territorio" value={doc.meta?.territory ?? ''} onChange={(e) => set({ meta: { ...(doc.meta ?? {}), territory: e.target.value || undefined } })} placeholder="España, EE. UU., mundial…" />
              </div>
            </details>
          )}
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <div className="space-y-2 text-[13px]">
              {totals.discount > 0 && <Row label="Descuento" value={`-${money(totals.discount, doc.currency)}`} />}
              <Row label="Base imponible" value={money(totals.base, doc.currency)} />
              {totals.byVat.map((g) => (
                <Row key={g.rate} label={`IVA ${g.rate} %`} value={money(g.vat, doc.currency)} />
              ))}
              {totals.irpf !== 0 && <Row label={`Retención IRPF${totals.irpfRate > 0 ? ` ${totals.irpfRate} %` : ''}`} value={`-${money(totals.irpf, doc.currency)}`} />}
              <div className="flex items-baseline justify-between border-t border-border-soft pt-3">
                <span className="font-semibold">Total</span>
                <span className="text-[22px] font-semibold amount">{money(totals.total, doc.currency)}</span>
              </div>
              {doc.currency !== 'EUR' && <Row label="Equivalente en euros" value={money(totals.totalEur)} muted />}
            </div>
            {reserve > 0 && !isQuote && (
              <div className="mt-4 rounded-md bg-info-soft px-3 py-2.5 text-[12px] leading-relaxed text-info">
                <strong className="font-semibold">Aparta {money(reserve)}</strong> para el modelo 130: este cliente no te practica retención, así que tributa el {settings.taxes.foreign_reserve_rate} % del ingreso en tu pago trimestral.
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-4">
            <Select
              label="Régimen de IVA"
              value={doc.tax_regime}
              onChange={(e) => {
                const r = e.target.value as TaxRegime
                set({ tax_regime: r, lines: r === 'national' ? doc.lines : doc.lines.map((l) => ({ ...l, vat: 0, irpf: 0 })) })
              }}
              options={(Object.keys(REGIME_LABEL) as TaxRegime[]).map((r) => ({ value: r, label: REGIME_LABEL[r] }))}
              hint={contact && contactRegime(contact) !== doc.tax_regime ? `El régimen habitual de este cliente es «${REGIME_LABEL[contactRegime(contact)]}»` : undefined}
            />
            {doc.tax_regime !== 'national' && <p className="text-[12px] text-faint leading-relaxed">Se añadirá al PDF: «{LEGAL_MENTIONS[doc.tax_regime][doc.language]}»</p>}
            {!isQuote && (
              <Select
                label="Cuenta contable"
                value={docLedgerAccount(doc, settings)}
                onChange={(e) => {
                  const meta = { ...(doc.meta ?? {}) }
                  const byCategory = docLedgerAccount({ category: doc.category, meta: {} }, settings)
                  if (e.target.value === byCategory) delete meta.ledger_account
                  else meta.ledger_account = e.target.value
                  set({ meta })
                }}
                options={ledgerOptions(INCOME_ACCOUNTS, docLedgerAccount(doc, settings))}
                hint={doc.meta?.ledger_account ? 'Elegida a mano para esta factura' : 'La de su categoría. Cámbiala si este ingreso va a otra cuenta'}
              />
            )}
            {!isQuote && (
              <Select
                label="Cuenta de cobro"
                value={doc.meta?.account ?? ''}
                onChange={(e) => set({ meta: { ...(doc.meta ?? {}), account: e.target.value || undefined } })}
                options={[{ value: '', label: 'Sin indicar' }, ...accountOptions(settings.accounts, doc.meta?.account)]}
                hint="Solo para ti, no sale en el PDF"
              />
            )}
            {!isQuote && settings.profile.iban && (
              <Checkbox
                checked={doc.meta?.show_iban ?? doc.tax_regime === 'national'}
                onChange={(v) => set({ meta: { ...(doc.meta ?? {}), show_iban: v } })}
                label="Poner mi IBAN en el PDF"
              />
            )}
            <Textarea label="Nota interna" value={doc.meta?.internal_note ?? ''} onChange={(e) => set({ meta: { ...(doc.meta ?? {}), internal_note: e.target.value || undefined } })} rows={2} hint="Solo para ti, no sale en el PDF" />
            <div className="grid grid-cols-2 gap-3">
              <Select label="Moneda" value={doc.currency} onChange={(e) => set({ currency: e.target.value, exchange_rate: 1 })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
              <Select
                label="Idioma"
                value={doc.language}
                onChange={(e) => set({ language: e.target.value as 'es' | 'en' })}
                options={[
                  { value: 'es', label: 'Español' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </div>
            {doc.currency !== 'EUR' && <FxBlock doc={doc} totals={totals} set={set} accounts={settings.accounts} />}
            {doc.tax_regime === 'export' && !isQuote && (
              <div className="space-y-2 rounded-md border border-border-soft p-3">
                <div className="flex items-center gap-2 text-[12px] font-semibold">
                  <Globe2 className="size-3.5 text-faint" /> Impuesto retenido en {isUs ? 'EE. UU.' : 'el extranjero'}
                </div>
                <p className="text-[12px] leading-relaxed text-muted">
                  {isUs
                    ? 'Con tu W-8BEN en vigor, el convenio España–EE. UU. deja los royalties sin retención: lo normal es 0. Solo si el 1042-S anual muestra «Federal tax withheld» (casilla 7a) apúntalo aquí; se descuenta en la renta.'
                    : 'Lo normal es 0. Rellénalo solo si el pagador te descontó impuestos en su país: se descuentan en la renta como doble imposición.'}
                </p>
                <AmountInput aria-label="Impuesto retenido en origen" value={doc.foreign_withholding} onChange={(n) => set({ foreign_withholding: n })} currency={doc.currency} placeholder="0" />
                {Number(doc.foreign_withholding) > 0 && (
                  <p className="text-[12px] text-faint">
                    Neto recibido: <span className="amount text-text">{money(totals.total - Number(doc.foreign_withholding), doc.currency)}</span>
                  </p>
                )}
              </div>
            )}
          </Card>

          {!isQuote && persisted && !isDraft && (
            <Card>
              <CardHeader title="Cobros" subtitle={pay.state === 'paid' ? 'Cobrada por completo' : `Pendiente ${money(pay.pending, doc.currency)}`} />
              <div className="px-4 pb-4 space-y-1">
                {payments.map((p) => (
                  <div key={p.id} className="group flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover">
                    <span className="text-muted">{fmtDate(p.date)}</span>
                    <span className="flex-1" />
                    <Money value={Number(p.doc_amount ?? p.amount)} currency={doc.currency} />
                    <button className="opacity-0 group-hover:opacity-100 text-faint hover:text-danger" aria-label="Eliminar cobro" onClick={() => mm.remove(p.id)}>
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
                {pay.state !== 'paid' && (
                  <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setPayOpen(true)}>
                    Registrar cobro
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>

      <PaymentModal
        open={payOpen}
        onOpenChange={setPayOpen}
        direction="in"
        docId={doc.id}
        pending={pay.pending}
        currency={doc.currency}
        rate={totals.rate}
        concept={`Cobro ${doc.code ?? ''} ${contact?.name ?? ''}`.trim()}
        applyRate={{ label: 'Usar este cambio en la factura', defaultOn: pay.paid === 0 || fxModeOf(doc) === 'manual', apply: applyPaidRate }}
      />
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${muted ? 'text-faint' : ''}`}>
      <span className={muted ? '' : 'text-muted'}>{label}</span>
      <span className="amount">{value}</span>
    </div>
  )
}

/** Vincula una línea a una canción o a un proyecto (para repartir liquidaciones de royalties). */
function LineLink({ line, options, onChange }: { line: DocLine; options: { value: string; label: string; group: string }[]; onChange: (projectId: string | null, itemId: string | null) => void }) {
  const value = line.item_id ? `i:${line.item_id}` : line.project_id ? `p:${line.project_id}` : ''
  const [open, setOpen] = useState(false)
  if (!value && !open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex items-center gap-1 whitespace-nowrap px-2.5 text-left text-[12px] text-faint hover:text-accent">
        <Music2 className="size-3" /> Vincular a canción o proyecto
      </button>
    )
  return (
    <div className="mt-1 flex items-center gap-1.5 px-1">
      <Music2 className="size-3.5 shrink-0 text-accent" />
      <Select
        autoFocus={open && !value}
        value={value}
        onChange={(e) => {
          const v = e.target.value
          if (!v) {
            onChange(null, null)
            setOpen(false)
          } else if (v.startsWith('i:')) onChange(null, v.slice(2))
          else onChange(v.slice(2), null)
        }}
        options={options}
        placeholder="Sin vincular (vale el proyecto de la factura)"
        className="h-8 text-[12.5px]"
        aria-label="Canción o proyecto de esta línea"
      />
    </div>
  )
}

const MAIL_KIND: Partial<Record<DocType, { es: string; en: string }>> = {
  invoice: { es: 'factura', en: 'invoice' },
  credit_note: { es: 'factura rectificativa', en: 'credit note' },
  quote: { es: 'presupuesto', en: 'quote' },
  proforma: { es: 'factura proforma', en: 'proforma invoice' },
}

const FX_EXTRA_SOURCES = ['Libro de la gestoría', 'Otro']

/** Conversión a euros: tipo oficial del BCE o lo que cobraste de verdad (PayPal, Wise, banco…). */
function FxBlock({ doc, totals, set, accounts }: { doc: SalesDoc; totals: DocTotals; set: (p: Partial<SalesDoc>) => void; accounts: string[] }) {
  const mode = fxModeOf(doc)
  const net = round2(totals.total - Number(doc.foreign_withholding || 0))
  const eur = doc.meta?.fx_eur ?? round2(net * Number(doc.exchange_rate || 1))
  const [official, setOfficial] = useState<number | null>(null)
  useEffect(() => {
    if (mode !== 'manual') return
    let alive = true
    eurRate(doc.currency, doc.issue_date)
      .then((r) => alive && setOfficial(r))
      .catch(() => alive && setOfficial(null))
    return () => {
      alive = false
    }
  }, [mode, doc.currency, doc.issue_date])
  const meta = doc.meta ?? {}
  const account = meta.account
  const sources = [...new Set([...accounts, ...FX_EXTRA_SOURCES, ...(meta.fx_source && !OFFICIAL_SOURCES.includes(meta.fx_source) ? [meta.fx_source] : [])])]

  function toManual() {
    const src = meta.fx_source && !OFFICIAL_SOURCES.includes(meta.fx_source) ? meta.fx_source : account && accounts.includes(account) ? account : 'PayPal'
    set({ meta: { ...meta, fx_mode: 'manual', fx_eur: round2(net * Number(doc.exchange_rate || 1)), fx_source: src } })
  }
  function toOfficial() {
    set({ meta: { ...meta, fx_mode: 'official', fx_eur: undefined, fx_source: 'Banco de España' } })
    eurRate(doc.currency, doc.issue_date)
      .then((r) => set({ exchange_rate: round2(r * 10000) / 10000, meta: { ...meta, fx_mode: 'official', fx_eur: undefined, fx_source: 'Banco de España' } }))
      .catch(() => toast.message('Escribe el tipo de cambio a mano', { description: 'No se ha podido consultar el BCE.' }))
  }

  const diff = official ? round2(eur - net * official) : null
  return (
    <div className="space-y-3 rounded-md border border-border-soft p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold">Conversión a euros</span>
        <Segmented
          size="sm"
          value={mode}
          onChange={(v) => (v === 'manual' ? toManual() : toOfficial())}
          options={[
            { value: 'official', label: 'Oficial (BCE)' },
            { value: 'manual', label: 'Manual' },
          ]}
        />
      </div>
      {mode === 'official' ? (
        <>
          <div className="flex items-end gap-2">
            <Input label={`1 ${doc.currency} = … EUR`} type="number" step="0.0001" value={doc.exchange_rate} onChange={(e) => set({ exchange_rate: Number(e.target.value) || 1 })} className="tabular" wrapClass="flex-1" hint="Tipo de referencia del BCE (lo publica el Banco de España) del día de emisión" />
            <Button
              size="icon"
              aria-label="Actualizar tipo de cambio"
              className="mb-[22px]"
              onClick={() =>
                eurRate(doc.currency, doc.issue_date)
                  .then((r) => set({ exchange_rate: round2(r * 10000) / 10000 }))
                  .catch(() => toast.error('No se ha podido consultar el BCE'))
              }
            >
              <RefreshCw className="size-4" />
            </Button>
          </div>
          <p className="text-[12px] text-faint">
            Equivale a <span className="amount text-text">{money(totals.totalEur)}</span>
            {account && /paypal|wise|revolut/i.test(account) && <> · Si {account} te aplicó su propio cambio, pasa a «Manual» y escribe lo que te llegó.</>}
          </p>
        </>
      ) : (
        <>
          <AmountInput
            label="Cobrado en euros"
            value={eur}
            onChange={(n) => set({ meta: { ...meta, fx_mode: 'manual', fx_eur: n } })}
            currency="EUR"
            hint={`Lo que te llegó por los ${money(net, doc.currency)} de la factura, con el cambio que te aplicaron`}
          />
          <Select label="Cambio aplicado por" value={meta.fx_source ?? ''} onChange={(e) => set({ meta: { ...meta, fx_source: e.target.value || undefined } })} options={sources.map((x) => ({ value: x, label: x }))} placeholder="Sin indicar" />
          <div className="space-y-0.5 text-[12px] text-faint">
            <p>
              Tipo resultante: <span className="amount text-text">1 {doc.currency} = {totals.rate.toLocaleString('es-ES', { maximumFractionDigits: 4, minimumFractionDigits: 4 })} €</span>
            </p>
            {official !== null && diff !== null && (
              <p>
                Con el tipo oficial ({official.toLocaleString('es-ES', { maximumFractionDigits: 4, minimumFractionDigits: 4 })}) serían {money(round2(net * official))}
                {Math.abs(diff) >= 0.01 && (
                  <>
                    {' '}
                    · <span className={diff < 0 ? 'text-danger' : 'text-success'}>{diff > 0 ? '+' : ''}{money(diff)}</span>
                  </>
                )}
              </p>
            )}
            <p>En ingresos, impuestos e informes cuenta esta cifra. El PDF sigue en {doc.currency}.</p>
          </div>
        </>
      )}
      <FxNoteToggle doc={doc} set={set} />
    </div>
  )
}

/** La conversión en las observaciones del PDF, con el texto que ponían las facturas de Holded. */
function FxNoteToggle({ doc, set }: { doc: SalesDoc; set: (p: Partial<SalesDoc>) => void }) {
  if (doc.doc_type === 'quote' || doc.doc_type === 'proforma') return null
  const meta = doc.meta ?? {}
  const on = fxNote(doc) !== null
  const preview = fxNote({ ...doc, meta: { ...meta, fx_note: true } })
  return (
    <div className="border-t border-border-soft pt-3">
      <Checkbox checked={on} onChange={(v) => set({ meta: { ...meta, fx_note: v } })} label="Poner la conversión en las observaciones del PDF" />
      {preview && <p className={`mt-1.5 pl-6 text-[12px] ${on ? 'text-muted' : 'text-faint line-through'}`}>«{preview}»</p>}
    </div>
  )
}
