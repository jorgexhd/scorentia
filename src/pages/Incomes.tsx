import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Music2, Paperclip, Plus, Trash2, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { useMutations, useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { PeriodPicker, usePeriod } from '@/hooks/usePeriod'
import { CURRENCIES, defaultTaxes, flag } from '@/lib/countries'
import { fmtDate, fmtShort, money, round2, todayISO } from '@/lib/format'
import { eurRate } from '@/lib/fx'
import { accountOptions, PAY_STATE, ROYALTY_TYPES } from '@/lib/labels'
import { blankDoc, newLine } from '@/lib/sales'
import { docPayState, docTotals } from '@/lib/tax'
import type { FileRow, SalesDoc } from '@/lib/types'
import { AmountInput, Badge, Button, Card, CardHeader, Checkbox, EmptyState, Input, Money, PageHeader, PageSkeleton, SearchInput, Select, Stat, Table, Textarea } from '@/components/ui'
import { Drawer, useConfirm } from '@/components/ui/overlay'
import { ContactSelect, ProjectSelect } from '@/components/ContactForm'
import { DropZone, FileLine, FilePreview, useFileActions } from '@/components/files'
import { PaymentModal } from '@/components/finance/PaymentModal'

export default function Incomes() {
  const [params, setParams] = useSearchParams()
  const { rows: docs, loading } = useRows('sales_docs')
  const { rows: contacts } = useRows('contacts')
  const { rows: movements } = useRows('movements')
  const { settings } = useSettings()
  const { range, label } = usePeriod()
  const [q, setQ] = useState('')
  const today = todayISO()
  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])
  const isNew = params.get('nuevo') === '1'
  const viewId = params.get('ver')
  const fresh = useMemo(() => (isNew ? blankDoc('royalty', settings) : null), [isNew]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = fresh ?? (viewId ? (docs.find((d) => d.id === viewId) ?? null) : null)

  const list = useMemo(
    () =>
      docs
        .filter((d) => d.doc_type === 'royalty' && d.issue_date >= range[0] && d.issue_date <= range[1])
        .map((d) => ({ d, t: docTotals(d), pay: docPayState(d, movements, today), c: d.contact_id ? contactById.get(d.contact_id) : undefined }))
        .filter((x) => !q || `${x.d.code ?? ''} ${x.c?.name ?? ''} ${x.d.meta?.works ?? ''} ${x.d.meta?.period ?? ''}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.d.issue_date.localeCompare(a.d.issue_date)),
    [docs, range, movements, today, contactById, q],
  )

  if (loading) return <PageSkeleton />

  const total = list.reduce((s, x) => s + x.t.baseEur, 0)
  const pending = list.filter((x) => x.pay.state !== 'paid' && x.d.status !== 'cancelled').reduce((s, x) => s + x.pay.pending * Number(x.d.exchange_rate || 1), 0)
  const byType = ROYALTY_TYPES.map((rt) => ({ ...rt, amount: list.filter((x) => (x.d.meta?.right_type ?? 'other') === rt.id).reduce((s, x) => s + x.t.baseEur, 0) })).filter((x) => x.amount > 0)
  const byPayer = [...list.reduce((m, x) => m.set(x.c?.name ?? 'Sin pagador', (m.get(x.c?.name ?? 'Sin pagador') ?? 0) + x.t.baseEur), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 6)
  const maxType = Math.max(1, ...byType.map((b) => b.amount))
  const maxPayer = Math.max(1, ...byPayer.map((b) => b[1]))

  return (
    <div>
      <PageHeader
        title="Royalties e ingresos"
        subtitle="Liquidaciones de SGAE, publishers, distribuidoras y otros ingresos sin factura emitida"
        actions={
          <>
            <PeriodPicker />
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nueva liquidación
            </Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={`Royalties · ${label}`} value={money(total)} hint={`${list.length} liquidaciones`} />
        <Stat label="Pendiente de cobro" value={money(pending)} tone={pending ? 'warning' : undefined} />
        <Stat label="Retenciones" value={money(list.reduce((s, x) => s + x.t.irpfEur + x.t.withholdingEur, 0))} hint="IRPF y retenciones en origen" />
      </div>

      {list.length > 0 && (
        <div className="mb-5 grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader title="Por tipo de derecho" subtitle={label} />
            <div className="space-y-2.5 px-4 pb-4">
              {byType.map((b) => (
                <BarRow key={b.id} label={b.name} value={b.amount} max={maxType} />
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Por pagador" subtitle={label} />
            <div className="space-y-2.5 px-4 pb-4">
              {byPayer.map(([name, v]) => (
                <BarRow key={name} label={name} value={v} max={maxPayer} />
              ))}
            </div>
          </Card>
        </div>
      )}

      <div className="mb-4">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar pagador, obra, periodo…" className="w-full sm:w-80" />
      </div>
      <Card className="overflow-hidden">
        {list.length ? (
          <Table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Pagador</th>
                <th>Referencia</th>
                <th>Periodo</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th className="num">Base</th>
                <th className="num">A cobrar</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ d, t, pay, c }) => (
                <tr key={d.id} className="cursor-pointer" onClick={() => setParams({ ver: d.id })}>
                  <td className="text-muted whitespace-nowrap">{fmtShort(d.issue_date)}</td>
                  <td className="max-w-52 truncate">
                    {c && <span className="mr-1.5">{flag(c.country)}</span>}
                    {c?.name ?? '—'}
                  </td>
                  <td className="mono text-muted">{d.code ?? '—'}</td>
                  <td className="text-muted">{d.meta?.period ?? '—'}</td>
                  <td className="text-muted max-w-48 truncate">{ROYALTY_TYPES.find((r) => r.id === d.meta?.right_type)?.name ?? '—'}</td>
                  <td>
                    <Badge tone={PAY_STATE[pay.state].tone}>{PAY_STATE[pay.state].label}</Badge>
                  </td>
                  <td className="num text-muted">{money(t.base, d.currency)}</td>
                  <td className="num font-medium">
                    <Money value={t.total - Number(d.foreign_withholding || 0)} currency={d.currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <EmptyState
            icon={<Music2 className="size-5" />}
            title={`Sin liquidaciones en ${label}`}
            description="Registra cada liquidación de derechos (SGAE, publishers, distribuidoras digitales). Cuentan como ingreso en tus impuestos sin duplicar facturas."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                Nueva liquidación
              </Button>
            }
          />
        )}
      </Card>
      <RoyaltyDrawer doc={open} onClose={() => setParams({})} />
    </div>
  )
}

function BarRow({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[13px]">
        <span className="truncate text-muted">{label}</span>
        <span className="amount">{money(value)}</span>
      </div>
      <div className="h-1.5 rounded-full bg-raised">
        <div className="h-full rounded-full bg-accent/80" style={{ width: `${(value / max) * 100}%` }} />
      </div>
    </div>
  )
}

function RoyaltyDrawer({ doc, onClose }: { doc: SalesDoc | null; onClose: () => void }) {
  const { rows: docs } = useRows('sales_docs')
  const { rows: movements } = useRows('movements')
  const { rows: files } = useRows('files')
  const { rows: accounts } = useRows('accounts')
  const { settings } = useSettings()
  const m = useMutations('sales_docs')
  const mm = useMutations('movements')
  const confirm = useConfirm()
  const { upload } = useFileActions()
  const [d, setD] = useState<SalesDoc | null>(doc)
  const [received, setReceived] = useState(false)
  const [account, setAccount] = useState('')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [preview, setPreview] = useState<FileRow | null>(null)
  const [payOpen, setPayOpen] = useState(false)
  const persisted = !!d && docs.some((x) => x.id === d.id)

  useEffect(() => {
    setD(doc ? structuredClone(doc) : null)
    setReceived(false)
    setPendingFiles([])
    setAccount(accounts.find((a) => !a.archived)?.id ?? '')
  }, [doc?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!d || d.currency === 'EUR' || d.exchange_rate !== 1) return
    eurRate(d.currency, d.issue_date)
      .then((r) => setD((x) => (x ? { ...x, exchange_rate: round2(r * 10000) / 10000 } : x)))
      .catch(() => {})
  }, [d?.currency, d?.issue_date]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return <Drawer open={false} onOpenChange={() => {}} title="">{null}</Drawer>
  const line = d.lines[0] ?? newLine(0, 0)
  const t = docTotals(d)
  const pay = docPayState(d, movements, todayISO())
  const own = files.filter((f) => f.entity_type === 'invoice' && f.entity_id === d.id)
  const payments = movements.filter((mv) => mv.invoice_id === d.id)

  const set = (patch: Partial<SalesDoc>) => setD((x) => (x ? { ...x, ...patch } : x))
  const setLine = (patch: Partial<typeof line>) => set({ lines: [{ ...line, ...patch }] })
  const setGross = (gross: number, commission = d.meta?.commission ?? 0) => set({ meta: { ...d.meta, gross, commission }, lines: [{ ...line, price: round2(gross - commission) }] })

  async function save() {
    if (!d!.contact_id) return toast.error('Indica quién te paga (SGAE, publisher…)')
    const next = { ...d!, lines: [{ ...line, concept: line.concept || `Liquidación ${d!.meta?.period ?? ''}`.trim() }] }
    const saved = persisted ? await m.update(next.id, next) : await m.create(next)
    for (const f of pendingFiles) await upload(f, { entity_type: 'invoice', entity_id: saved.id, project_id: next.project_id, kind: 'statement' })
    if (!persisted && received) {
      const tt = docTotals(next)
      const net = round2(tt.total - Number(next.foreign_withholding || 0))
      await mm.create({ account_id: account || null, date: next.issue_date, amount: round2(net * next.exchange_rate), doc_amount: tt.total, concept: `Royalties ${next.meta?.period ?? ''}`.trim(), invoice_id: saved.id, expense_id: null, kind: 'payment', transfer_id: null, notes: null })
    }
    toast.success('Liquidación guardada')
    onClose()
  }

  async function remove() {
    if (!(await confirm({ title: '¿Eliminar esta liquidación?', confirmLabel: 'Eliminar', danger: true }))) return
    await m.remove(d!.id)
    onClose()
  }

  return (
    <Drawer
      open={!!doc}
      onOpenChange={(o) => !o && onClose()}
      title={persisted ? 'Liquidación de royalties' : 'Nueva liquidación'}
      subtitle={persisted ? <Badge tone={PAY_STATE[pay.state].tone}>{PAY_STATE[pay.state].label}</Badge> : 'Ingreso sin factura emitida por ti'}
      width="max-w-2xl"
      actions={
        persisted ? (
          <Button variant="ghost" size="icon-sm" onClick={remove} aria-label="Eliminar">
            <Trash2 className="size-4" />
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ContactSelect
            label="Pagador"
            kind="client"
            value={d.contact_id}
            onChange={(id, c) => {
              const tx = defaultTaxes(c, settings.taxes.vat_default, settings.taxes.irpf_retention)
              set({ contact_id: id, tax_regime: tx.regime, currency: c?.currency ?? d.currency, lines: [{ ...line, vat: tx.vat, irpf: tx.irpf }] })
            }}
            placeholder="SGAE, publisher, distribuidora…"
          />
          <Input label="Referencia" value={d.code ?? ''} onChange={(e) => set({ code: e.target.value || null })} placeholder="Nº de liquidación" className="mono" />
          <Input label="Fecha de liquidación" type="date" value={d.issue_date} onChange={(e) => set({ issue_date: e.target.value })} />
          <Input label="Periodo liquidado" value={d.meta?.period ?? ''} onChange={(e) => set({ meta: { ...d.meta, period: e.target.value } })} placeholder="p. ej. 2.º semestre 2026" />
          <Select label="Tipo de derecho" value={d.meta?.right_type ?? ''} onChange={(e) => set({ meta: { ...d.meta, right_type: e.target.value } })} options={ROYALTY_TYPES.map((r) => ({ value: r.id, label: r.name }))} placeholder="—" />
          <Select label="Categoría de ingreso" value={d.category ?? ''} onChange={(e) => set({ category: e.target.value })} options={settings.income_categories.map((c) => ({ value: c.id, label: c.name }))} />
          <Select label="Cuenta de cobro" value={d.meta?.account ?? ''} onChange={(e) => set({ meta: { ...d.meta, account: e.target.value || undefined } })} options={[{ value: '', label: 'Sin indicar' }, ...accountOptions(settings.accounts, d.meta?.account)]} hint="Solo para ti" />
          <Input label="Concepto" value={line.concept} onChange={(e) => setLine({ concept: e.target.value })} placeholder="Liquidación de derechos" wrapClass="md:col-span-2" />
        </div>

        <div className="rounded-card border border-border-soft p-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <AmountInput label="Importe bruto" value={d.meta?.gross ?? line.price} onChange={(n) => setGross(n)} currency={d.currency} />
            <AmountInput label="Comisiones / gastos" value={d.meta?.commission ?? 0} onChange={(n) => setGross(d.meta?.gross ?? line.price, n)} currency={d.currency} placeholder="0" hint="Se restan de la base" />
            <Select label="Moneda" value={d.currency} onChange={(e) => set({ currency: e.target.value, exchange_rate: 1 })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
            <Select label="IVA" value={String(line.vat)} onChange={(e) => setLine({ vat: Number(e.target.value) })} options={[21, 10, 4, 0].map((v) => ({ value: String(v), label: `${v} %` }))} />
            <Select label="Retención IRPF" value={String(line.irpf)} onChange={(e) => setLine({ irpf: Number(e.target.value) })} options={[0, 7, 15, 19, 24].map((v) => ({ value: String(v), label: v ? `${v} %` : 'Sin retención' }))} />
            <AmountInput label="Retención en origen" value={d.foreign_withholding} onChange={(n) => set({ foreign_withholding: n })} currency={d.currency} placeholder="0" hint="Impuesto retenido en el extranjero" />
            {d.currency !== 'EUR' && <Input label={`1 ${d.currency} = … EUR`} type="number" step="0.0001" value={d.exchange_rate} onChange={(e) => set({ exchange_rate: Number(e.target.value) || 1 })} />}
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-md bg-raised/60 p-3 text-[13px] md:grid-cols-4">
            <div>
              <div className="text-[11px] text-faint">Base computable</div>
              <div className="amount">{money(t.base, d.currency)}</div>
            </div>
            <div>
              <div className="text-[11px] text-faint">IVA</div>
              <div className="amount">{money(t.vat, d.currency)}</div>
            </div>
            <div>
              <div className="text-[11px] text-faint">Retenciones</div>
              <div className="amount">-{money(t.irpf + Number(d.foreign_withholding || 0), d.currency)}</div>
            </div>
            <div>
              <div className="text-[11px] text-faint">Neto a cobrar</div>
              <div className="amount font-semibold">{money(t.total - Number(d.foreign_withholding || 0), d.currency)}</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input label="Obras / catálogo" value={d.meta?.works ?? ''} onChange={(e) => set({ meta: { ...d.meta, works: e.target.value } })} placeholder="Títulos incluidos" />
          <Input label="Territorio" value={d.meta?.territory ?? ''} onChange={(e) => set({ meta: { ...d.meta, territory: e.target.value } })} placeholder="España, EE. UU., mundial…" />
          <ProjectSelect value={d.project_id} onChange={(pid) => set({ project_id: pid })} label="Proyecto (opcional)" />
          <Textarea label="Notas" value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} rows={2} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <Paperclip className="size-4 text-faint" /> Documento de liquidación
          </div>
          {own.map((f) => (
            <FileLine key={f.id} file={f} onPreview={setPreview} />
          ))}
          {pendingFiles.map((f, i) => (
            <div key={i} className="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-[13px]">
              <Paperclip className="size-3.5 text-faint" /> <span className="flex-1 truncate">{f.name}</span>
              <button onClick={() => setPendingFiles(pendingFiles.filter((_, j) => j !== i))} aria-label="Quitar">
                <X className="size-3.5 text-faint" />
              </button>
            </div>
          ))}
          <DropZone compact label="Adjuntar PDF, CSV o Excel de la liquidación" onFiles={(fs) => (persisted ? fs.forEach((f) => upload(f, { entity_type: 'invoice', entity_id: d.id, project_id: d.project_id, kind: 'statement' })) : setPendingFiles([...pendingFiles, ...fs]))} />
        </div>

        {persisted ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[13px] font-semibold">
                <Wallet className="size-4 text-faint" /> Cobros
              </div>
              {pay.state !== 'paid' && (
                <Button size="sm" onClick={() => setPayOpen(true)}>
                  Registrar cobro
                </Button>
              )}
            </div>
            {payments.map((p) => (
              <div key={p.id} className="group flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover">
                <span className="text-muted">{fmtDate(p.date)}</span>
                <span className="flex-1" />
                <span className="amount">{money(p.amount)}</span>
                <button className="opacity-0 group-hover:opacity-100 text-faint hover:text-danger" aria-label="Eliminar cobro" onClick={() => mm.remove(p.id)}>
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4 rounded-card bg-raised/60 p-3">
            <Checkbox checked={received} onChange={setReceived} label="Ya está cobrada" />
            {received && accounts.length > 0 && <Select value={account} onChange={(e) => setAccount(e.target.value)} options={accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }))} placeholder="Sin cuenta" className="w-52" aria-label="Cuenta" />}
          </div>
        )}
      </div>
      <PaymentModal open={payOpen} onOpenChange={setPayOpen} direction="in" docId={d.id} pending={pay.pending} currency={d.currency} rate={d.exchange_rate} concept={`Royalties ${d.meta?.period ?? ''}`.trim()} />
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </Drawer>
  )
}
