// Ingresos: facturas emitidas (también las de royalties) y rectificativas en una sola lista.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Banknote, CheckCheck, Clock, Download, FileDown, FileText, Paperclip, Pencil, PiggyBank, Plus, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useRows } from '@/hooks/useData'
import { useFinance } from '@/hooks/useDomain'
import { useSettings } from '@/hooks/useSettings'
import { PeriodPicker, usePeriod } from '@/hooks/usePeriod'
import { db } from '@/lib/db'
import { flag } from '@/lib/countries'
import { downloadBlob, downloadCsv } from '@/lib/csv'
import { fmtDate, fmtShort, money, num, round2, todayISO } from '@/lib/format'
import { PAY_STATE } from '@/lib/labels'
import { accountName, docLedgerAccount } from '@/lib/accounting'
import { reserveYear } from '@/lib/reserve'
import { ROYALTY_CATS } from '@/lib/catalog'
import { docPayState, docRate, docReserve, docTotals, type DocTotals, type PayState } from '@/lib/tax'
import type { Contact, SalesDoc } from '@/lib/types'
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, IconTile, PageHeader, PageSkeleton, SearchInput, Select, Stat, type Tone } from '@/components/ui'
import { useConfirm } from '@/components/ui/overlay'
import { BulkBar, ColumnPicker, DataTable, useColumnPrefs, useSelection, type Column } from '@/components/DataTable'
import { ColumnChart } from '@/components/charts/ColumnChart'
import { BulkEditModal, BulkPayModal, MoneyCell, type BulkItem } from '@/components/finance/BulkModals'
import { MonthButton } from '@/components/finance/ReserveCard'

interface Row {
  d: SalesDoc
  t: DocTotals
  pay: { state: PayState; paid: number; pending: number }
  c?: Contact
  reserve: number
  files: number
  archived: boolean
}

const KIND: Record<string, { label: string; icon: React.ReactNode; tone: Tone }> = {
  invoice: { label: 'Factura', icon: <FileText />, tone: 'accent' },
  credit_note: { label: 'Rectificativa', icon: <RotateCcw />, tone: 'warning' },
}
const kindOf = (t: string) => KIND[t] ?? KIND.invoice
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export default function Income() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [params] = useSearchParams()
  const { ctx, loading } = useFinance()
  const { rows: files } = useRows('files')
  const { rows: projects } = useRows('projects')
  const { settings } = useSettings()
  const { range, label } = usePeriod()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [state, setState] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const today = todayISO()
  const { docs, movements, contacts } = ctx
  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const catName = useMemo(() => new Map(settings.income_categories.map((c) => [c.id, c.name])), [settings])
  const fileCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const f of files) if (f.entity_type === 'invoice') m.set(f.entity_id, (m.get(f.entity_id) ?? 0) + 1)
    return m
  }, [files])

  // Enlaces antiguos (?ver=… de las liquidaciones, ?nuevo=…): todo se abre ya en el editor de facturas.
  useEffect(() => {
    const ver = params.get('ver')
    if (ver) nav(`/ventas/${ver}`, { replace: true })
    else if (params.get('nuevo')) nav('/ventas/nuevo?tipo=invoice', { replace: true })
  }, [params, nav])

  const all = useMemo(
    () =>
      docs
        .filter((d) => ['invoice', 'credit_note', 'royalty'].includes(d.doc_type))
        .filter((d) => d.issue_date >= range[0] && d.issue_date <= range[1])
        .map<Row>((d) => ({
          d,
          t: docTotals(d),
          pay: docPayState(d, movements, today),
          c: d.contact_id ? contactById.get(d.contact_id) : undefined,
          reserve: d.status === 'cancelled' || d.status === 'draft' ? 0 : docReserve(d, settings),
          files: fileCount.get(d.id) ?? 0,
          archived: !!d.meta?.archived,
        })),
    [docs, range, movements, today, contactById, settings, fileCount],
  )
  const list = useMemo(
    () =>
      all
        .filter((x) => showArchived || !x.archived)
        .filter((x) => !cat || x.d.category === cat)
        .filter((x) => !state || x.pay.state === state)
        .filter((x) => !q || `${x.d.code ?? ''} ${x.c?.name ?? ''} ${x.d.lines.map((l) => l.concept).join(' ')} ${x.d.meta?.period ?? ''} ${x.d.meta?.works ?? ''}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.d.issue_date.localeCompare(a.d.issue_date) || (b.d.number ?? 0) - (a.d.number ?? 0)),
    [all, showArchived, cat, state, q],
  )
  const sel = useSelection(list.map((x) => x.d.id))
  const picked = list.filter((x) => sel.has(x.d.id))

  const counted = list.filter((x) => !['draft', 'cancelled'].includes(x.d.status))
  const sum = (f: (x: Row) => number, rows = counted) => round2(rows.reduce((s, x) => s + f(x), 0))
  const totals = {
    base: sum((x) => x.t.baseEur),
    vat: sum((x) => x.t.vatEur),
    irpf: sum((x) => x.t.irpfEur),
    reserve: sum((x) => x.reserve),
    total: sum((x) => x.t.totalEur),
    pending: sum((x) => (['pending', 'partial', 'overdue'].includes(x.pay.state) ? x.pay.pending * docRate(x.d) : 0)),
  }

  const columns: Column<Row>[] = [
    {
      id: 'tipo',
      label: 'Tipo',
      header: <span className="sr-only">Tipo</span>,
      className: 'w-10 !pr-0',
      cell: ({ d }) => (
        <span title={kindOf(d.doc_type).label}>
          <IconTile icon={kindOf(d.doc_type).icon} tone={kindOf(d.doc_type).tone} size="sm" />
        </span>
      ),
    },
    {
      id: 'numero',
      label: 'Número',
      className: 'whitespace-nowrap',
      cell: ({ d }) => (
        <span className="mono block max-w-36 truncate" title={d.code ?? undefined}>
          {d.code || <span className="font-sans text-faint">Sin número</span>}
        </span>
      ),
    },
    { id: 'fecha', label: 'Fecha', className: 'whitespace-nowrap text-muted', cell: ({ d }) => fmtShort(d.issue_date) },
    {
      id: 'cliente',
      label: 'Cliente o pagador',
      cell: ({ c }) =>
        c ? (
          <span className="flex min-w-0 max-w-44 items-center gap-2">
            <Avatar name={c.name} size="sm" />
            <span className="truncate">{c.name}</span>
            <span className="shrink-0 text-[12px]">{flag(c.country)}</span>
          </span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
    {
      id: 'concepto',
      label: 'Concepto',
      cell: ({ d, files: n }) => (
        <span className="flex min-w-0 max-w-48 items-center gap-1.5 text-muted">
          <span className="truncate">{d.lines[0]?.concept || d.meta?.period || '—'}</span>
          {n > 0 && <Paperclip className="size-3 shrink-0 text-faint" />}
        </span>
      ),
    },
    { id: 'categoria', label: 'Categoría', defaultVisible: false, className: 'text-muted', cell: ({ d }) => <span className="block max-w-40 truncate">{catName.get(d.category ?? '') ?? '—'}</span> },
    {
      id: 'estado',
      label: 'Estado',
      cell: ({ pay, archived }) => (
        <span className="flex items-center gap-1.5">
          <Badge tone={PAY_STATE[pay.state].tone}>{PAY_STATE[pay.state].label}</Badge>
          {archived && <Archive className="size-3.5 text-faint" aria-label="Archivada" />}
        </span>
      ),
    },
    { id: 'vencimiento', label: 'Vencimiento', defaultVisible: false, className: 'whitespace-nowrap text-muted', cell: ({ d }) => (d.due_date ? fmtDate(d.due_date, 'd MMM') : '—') },
    { id: 'cuenta', label: 'Cuenta de cobro', defaultVisible: false, className: 'text-muted', cell: ({ d }) => d.meta?.account ?? '—' },
    {
      id: 'contable',
      label: 'Cuenta contable',
      defaultVisible: false,
      className: 'text-muted',
      cell: ({ d }) => {
        const a = docLedgerAccount(d, settings)
        return (
          <span className="whitespace-nowrap" title={accountName(a)}>
            <span className="mono">{a}</span> {accountName(a)}
          </span>
        )
      },
    },
    { id: 'proyecto', label: 'Proyecto', defaultVisible: false, className: 'text-muted', cell: ({ d }) => <span className="block max-w-40 truncate">{d.project_id ? (projectName.get(d.project_id) ?? '—') : '—'}</span> },
    { id: 'base', label: 'Base', num: true, cell: ({ d, t }) => <MoneyCell value={t.base} eur={t.baseEur} currency={d.currency} rate={t.rate} source={d.meta?.fx_source} />, footer: money(totals.base) },
    { id: 'iva', label: 'IVA', num: true, defaultVisible: false, className: 'text-muted', cell: ({ t }) => (t.vat ? money(t.vatEur) : '—'), footer: money(totals.vat) },
    {
      id: 'retencion',
      label: 'Retención o a apartar',
      header: (
        <span title={`Si el cliente te retiene IRPF, ya lo adelanta a Hacienda. Si no (extranjero, AdSense…), conviene apartar el ${settings.taxes.foreign_reserve_rate} % para el 130.`}>
          Retención · apartar
        </span>
      ),
      num: true,
      cell: ({ t, reserve }) =>
        t.irpf > 0 ? (
          <span className="inline-flex flex-col items-end leading-tight" title="Ya retenido por el cliente: cuenta como pago a cuenta">
            <span className="amount text-muted">−{money(t.irpfEur)}</span>
            <span className="text-[11px] text-faint">retenido {t.irpfRate > 0 ? `${num(t.irpfRate, 0)} %` : ''}</span>
          </span>
        ) : reserve > 0 ? (
          <span className="inline-flex flex-col items-end leading-tight" title={`Sin retención: aparta el ${settings.taxes.foreign_reserve_rate} %`}>
            <span className="amount inline-flex items-center gap-1 text-accent">
              <PiggyBank className="size-3.5" />
              {money(reserve)}
            </span>
            <span className="text-[11px] text-faint">apartar {num(settings.taxes.foreign_reserve_rate, 0)} %</span>
          </span>
        ) : (
          <span className="text-faint">—</span>
        ),
      footer: (
        <span className="inline-flex flex-col items-end leading-tight">
          <span className="amount text-muted">−{money(totals.irpf)}</span>
          <span className="amount text-[11px] font-normal text-accent">apartar {money(totals.reserve)}</span>
        </span>
      ),
    },
    { id: 'total', label: 'Total', num: true, className: 'font-medium', cell: ({ d, t }) => <MoneyCell value={t.total} eur={t.totalEur} currency={d.currency} rate={t.rate} source={d.meta?.fx_source} />, footer: money(totals.total) },
    {
      id: 'cambio',
      label: 'Tipo de cambio',
      defaultVisible: false,
      className: 'whitespace-nowrap text-muted',
      cell: ({ d }) =>
        d.currency === 'EUR' ? (
          '—'
        ) : (
          <span className="inline-flex flex-col leading-tight">
            <span className="amount">
              1 {d.currency} = {num(docRate(d), 4)} €
            </span>
            {d.meta?.fx_source && <span className="text-[11px] text-faint">{d.meta.fx_source}</span>}
          </span>
        ),
    },
    { id: 'archivos', label: 'Archivos', defaultVisible: false, num: true, className: 'text-muted', cell: ({ files: n }) => (n ? <span className="inline-flex items-center gap-1"><Paperclip className="size-3" />{n}</span> : '—') },
  ]
  const prefs = useColumnPrefs('ingresos', columns)

  // Mes en curso (y el anterior si quedó sin apartar) para la hucha
  const hucha = useMemo(() => reserveYear(ctx, Number(today.slice(0, 4)), today, []), [ctx, today])
  const nowMonth = hucha.months[Number(today.slice(5, 7)) - 1]
  const prevMonth = nowMonth.month > 1 ? hucha.months[nowMonth.month - 2] : null

  // Gráfico: ingresos por mes del periodo, trabajos frente a royalties (por categoría)
  const chart = useMemo(() => {
    const months: string[] = []
    const [a, b] = range
    for (let y = Number(a.slice(0, 4)), m = Number(a.slice(5, 7)); `${y}-${String(m).padStart(2, '0')}` <= b.slice(0, 7); m === 12 ? (y++, (m = 1)) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`)
    if (months.length > 24 || months.length < 2) return null // con un solo mes el gráfico no aporta nada
    const pool = all.filter((x) => !['draft', 'cancelled'].includes(x.d.status))
    return months.map((k) => {
      const inMonth = pool.filter((x) => x.d.issue_date.startsWith(k))
      const facturas = round2(inMonth.filter((x) => !ROYALTY_CATS.has(x.d.category ?? '')).reduce((s, x) => s + x.t.baseEur, 0))
      const royalties = round2(inMonth.filter((x) => ROYALTY_CATS.has(x.d.category ?? '')).reduce((s, x) => s + x.t.baseEur, 0))
      const m = Number(k.slice(5, 7))
      return { label: MONTHS[m - 1], full: `${MONTHS[m - 1]} ${k.slice(0, 4)}`, values: { facturas, royalties } }
    })
  }, [all, range])
  const byPayer = useMemo(() => {
    const m = new Map<string, { name: string; amount: number; n: number }>()
    for (const x of counted) {
      const k = x.c?.id ?? '-'
      const cur = m.get(k) ?? { name: x.c?.name ?? 'Sin pagador', amount: 0, n: 0 }
      cur.amount += x.t.baseEur
      cur.n++
      m.set(k, cur)
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount).slice(0, 6)
  }, [counted])
  const maxPayer = Math.max(1, ...byPayer.map((p) => p.amount))

  if (loading) return <PageSkeleton />

  const csvRows = (rows: Row[]) =>
    rows.map((x) => [
      x.d.issue_date,
      x.d.code ?? '',
      kindOf(x.d.doc_type).label,
      x.c?.name ?? '',
      x.c?.tax_id ?? x.c?.vat_number ?? '',
      x.d.lines[0]?.concept ?? '',
      x.t.base,
      x.t.vat,
      x.t.irpf,
      x.t.total,
      x.d.currency,
      x.t.rate,
      x.d.meta?.fx_source ?? '',
      x.t.baseEur,
      x.t.totalEur,
      x.reserve,
      PAY_STATE[x.pay.state].label,
      x.d.meta?.account ?? '',
      docLedgerAccount(x.d, settings),
    ])
  const exportCsv = (rows: Row[], name: string) =>
    downloadCsv(name, ['Fecha', 'Número', 'Tipo', 'Cliente', 'NIF', 'Concepto', 'Base', 'IVA', 'IRPF', 'Total', 'Moneda', 'Cambio', 'Fuente del cambio', 'Base EUR', 'Total EUR', 'A apartar', 'Estado', 'Cuenta de cobro', 'Cuenta contable'], csvRows(rows))

  async function bulk(work: () => Promise<void>, done: string) {
    try {
      await work()
      toast.success(done)
      sel.clear()
    } catch (e) {
      toast.error('No se ha podido completar', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      await qc.invalidateQueries()
    }
  }
  const allArchived = picked.length > 0 && picked.every((x) => x.archived)
  const archive = () =>
    bulk(async () => {
      for (const x of picked) await db.update('sales_docs', x.d.id, { meta: { ...(x.d.meta ?? {}), archived: allArchived ? undefined : true } })
    }, allArchived ? `${picked.length} desarchivada${picked.length === 1 ? '' : 's'}` : `${picked.length} archivada${picked.length === 1 ? '' : 's'}: siguen contando en tus impuestos`)
  const remove = async () => {
    const n = picked.length
    if (!(await confirm({ title: `¿Eliminar ${n} documento${n === 1 ? '' : 's'}?`, description: 'Se borran también sus cobros y archivos adjuntos. No se puede deshacer.', confirmLabel: 'Eliminar', danger: true }))) return
    const ids = new Set(picked.map((x) => x.d.id))
    await bulk(async () => {
      const own = files.filter((f) => ids.has(f.entity_id))
      if (own.length) await db.storage.remove(own.map((f) => f.path)).catch(() => {})
      for (const f of own) await db.remove('files', f.id)
      for (const id of ids) await db.remove('sales_docs', id)
    }, `${n} documento${n === 1 ? '' : 's'} eliminado${n === 1 ? '' : 's'}`)
  }
  const item = (x: Row): BulkItem => ({ id: x.d.id, date: x.d.issue_date, pending: x.pay.pending, currency: x.d.currency, rate: x.t.rate, concept: x.d.code ?? x.d.lines[0]?.concept ?? '', meta: x.d.meta as Record<string, unknown> })
  async function downloadPdfs(rows: Row[]) {
    if (!rows.length) return
    setPdfBusy(true)
    try {
      const { renderInvoicePdf, loadLogo, pdfName } = await import('@/components/finance/InvoicePdf')
      const logo = await loadLogo(settings)
      const docsById = new Map(docs.map((d) => [d.id, d]))
      const out: { name: string; blob: Blob }[] = []
      for (const x of rows) {
        const blob = await renderInvoicePdf({ doc: x.d, contact: x.c, settings, logo, rectifiesCode: x.d.rectifies_id ? docsById.get(x.d.rectifies_id)?.code : null })
        out.push({ name: pdfName(x.d, x.c), blob })
      }
      if (out.length === 1) return downloadBlob(out[0].blob, out[0].name)
      const { zipSync } = await import('fflate')
      const used = new Map<string, number>()
      const entries: Record<string, Uint8Array> = {}
      for (const f of out) {
        const n = used.get(f.name) ?? 0
        used.set(f.name, n + 1)
        entries[n ? f.name.replace(/\.pdf$/, ` (${n + 1}).pdf`) : f.name] = new Uint8Array(await f.blob.arrayBuffer())
      }
      downloadBlob(new Blob([zipSync(entries, { level: 0 }) as BlobPart], { type: 'application/zip' }), `facturas-${label}.zip`)
      toast.success(`${out.length} facturas en PDF`)
    } catch (e) {
      toast.error('No se han podido generar los PDF', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setPdfBusy(false)
    }
  }
  const pendingPicked = picked.filter((x) => ['pending', 'partial', 'overdue'].includes(x.pay.state) && x.pay.pending > 0)

  return (
    <div>
      <PageHeader
        title="Ingresos"
        icon={<Banknote />}
        subtitle="Todas tus facturas emitidas, también las de royalties"
        actions={
          <>
            <PeriodPicker />
            <Button icon={<Download className="size-4" />} onClick={() => exportCsv(list, `ingresos-${label}.csv`)} disabled={!list.length}>
              Exportar
            </Button>
            <Button icon={<FileDown className="size-4" />} onClick={() => downloadPdfs(list.filter((x) => x.d.status !== 'draft'))} loading={pdfBusy} disabled={!list.some((x) => x.d.status !== 'draft')} title="Un PDF por factura del periodo, en un .zip">
              PDFs
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => nav('/ventas/nuevo?tipo=invoice')}>
              Nueva factura
            </Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Ingresado · ${label}`} value={money(totals.base)} hint={`${counted.length} documentos · base imponible`} icon={<Banknote />} />
        <Stat
          label="Pendiente de cobro"
          value={money(totals.pending)}
          hint={totals.pending ? `${counted.filter((x) => ['pending', 'partial', 'overdue'].includes(x.pay.state)).length} sin cobrar del todo` : 'Todo cobrado'}
          tone={totals.pending ? 'warning' : 'success'}
          icon={<Clock />}
          iconTone={totals.pending ? 'warning' : 'success'}
        />
        <Stat label="Retenido por clientes" value={money(totals.irpf)} hint="Ya adelantado a Hacienda" icon={<ShieldCheck />} iconTone="info" />
        <Stat label={`A apartar · ${num(settings.taxes.foreign_reserve_rate, 0)} % sin retención`} value={money(totals.reserve)} hint="Para el 130 del trimestre" icon={<PiggyBank />}>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border-soft pt-2 text-[12px] text-muted">
            <span className="capitalize">{fmtDate(`${nowMonth.key}-01`, 'MMMM')}:</span>
            <MonthButton m={nowMonth} />
            {prevMonth && !prevMonth.saved && prevMonth.suggested > 0 && (
              <>
                <span className="capitalize text-warning">{fmtDate(`${prevMonth.key}-01`, 'MMMM')}:</span>
                <MonthButton m={prevMonth} />
              </>
            )}
          </div>
        </Stat>
      </div>

      {chart && counted.length > 0 && (
        <div className="mb-5 grid gap-5 lg:grid-cols-[1.7fr_1fr]">
          <Card className="min-w-0">
            <CardHeader title="Ingresos por mes" subtitle={`Base imponible en euros · ${label}`} />
            <div className="px-2 pb-3">
              <ColumnChart
                ariaLabel="Ingresos por mes: trabajos y royalties"
                data={chart}
                series={[
                  { key: 'facturas', label: 'Trabajos y licencias', color: 'var(--chart-1)' },
                  { key: 'royalties', label: 'Royalties y derechos', color: 'var(--chart-2)' },
                ]}
              />
            </div>
          </Card>
          <Card className="min-w-0">
            <CardHeader title="Quién te paga" subtitle={label} />
            <div className="space-y-3 px-4 pb-4">
              {byPayer.map((p) => (
                <div key={p.name} className="flex items-center gap-3">
                  <Avatar name={p.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-2 text-[13px]">
                      <span className="truncate">{p.name}</span>
                      <span className="amount shrink-0">{money(p.amount, 'EUR', { decimals: 0 })}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-raised">
                      <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${(p.amount / maxPayer) * 100}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar número, cliente, concepto…" className="w-full sm:w-72" />
        <Select value={cat} onChange={(e) => setCat(e.target.value)} options={settings.income_categories.map((c) => ({ value: c.id, label: c.name }))} placeholder="Todas las categorías" className="w-56" aria-label="Categoría" />
        <Select
          value={state}
          onChange={(e) => setState(e.target.value)}
          options={(['pending', 'partial', 'overdue', 'paid', 'draft', 'cancelled'] as PayState[]).map((s) => ({ value: s, label: PAY_STATE[s].label }))}
          placeholder="Todos los estados"
          className="w-48"
          aria-label="Estado"
        />
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-btn px-2 text-[13px] text-muted hover:text-text">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Ver archivadas{all.some((x) => x.archived) ? ` (${all.filter((x) => x.archived).length})` : ''}
        </label>
        <div className="ml-auto">
          <ColumnPicker columns={columns} prefs={prefs} />
        </div>
      </div>

      <Card className="overflow-hidden">
        {list.length ? (
          <DataTable
            rows={list}
            rowKey={(x) => x.d.id}
            columns={columns}
            prefs={prefs}
            selection={sel}
            onRowClick={(x) => nav(`/ventas/${x.d.id}`)}
            rowClassName={(x) => (x.archived || x.d.status === 'cancelled') && 'opacity-60'}
            footerLabel={`${list.length} documento${list.length === 1 ? '' : 's'}`}
          />
        ) : (
          <EmptyState
            icon={<Banknote className="size-5" />}
            title={all.length ? `Nada que mostrar en ${label}` : 'Aún no hay ingresos'}
            description={all.length ? 'Cambia el periodo o los filtros.' : 'Crea tu primera factura: trabajos, licencias o royalties, todo cuenta igual en tus impuestos.'}
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => nav('/ventas/nuevo?tipo=invoice')}>
                Nueva factura
              </Button>
            }
          />
        )}
      </Card>

      <BulkBar
        count={sel.size}
        onClear={sel.clear}
        noun={['seleccionado', 'seleccionados']}
        actions={[
          { label: 'Marcar cobrado', icon: <CheckCheck />, onClick: () => setPayOpen(true), disabled: !pendingPicked.length },
          { label: 'Editar', icon: <Pencil />, onClick: () => setEditOpen(true) },
          { label: allArchived ? 'Desarchivar' : 'Archivar', icon: allArchived ? <ArchiveRestore /> : <Archive />, onClick: archive },
          { label: 'PDF', icon: <FileDown />, onClick: () => downloadPdfs(picked), disabled: pdfBusy },
          { label: 'Exportar', icon: <Download />, onClick: () => exportCsv(picked, `ingresos-seleccion.csv`) },
          { label: 'Eliminar', icon: <Trash2 />, onClick: remove, danger: true },
        ]}
      />

      <BulkPayModal open={payOpen} onOpenChange={setPayOpen} direction="in" items={pendingPicked.map(item)} accounts={settings.accounts} run={bulk} />
      <BulkEditModal open={editOpen} onOpenChange={setEditOpen} table="sales_docs" items={picked.map(item)} categories={settings.income_categories} accounts={settings.accounts} run={bulk} />
    </div>
  )
}
