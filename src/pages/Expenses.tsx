import { useMemo, useRef, useState, useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  AudioLines,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCheck,
  Clock,
  Download,
  GraduationCap,
  HeartPulse,
  Laptop,
  Megaphone,
  Paperclip,
  Pencil,
  Percent,
  Piano,
  Plane,
  Plus,
  Puzzle,
  Receipt,
  Repeat,
  Scale,
  ScanLine,
  Trash2,
  Umbrella,
  Users,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { doneFiles, peekFiles } from '@/lib/gmail/handoff'
import { useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { PeriodPicker, usePeriod } from '@/hooks/usePeriod'
import { db } from '@/lib/db'
import { countryZone, flag } from '@/lib/countries'
import { downloadCsv } from '@/lib/csv'
import { fmtDate, fmtShort, money, num, round2, todayISO } from '@/lib/format'
import { EXPENSE_PAY_STATE, EXPENSE_REGIME } from '@/lib/labels'
import { FREQ_LABEL } from '@/lib/recurring'
import { expensePayState, expenseTotals, isRealExpense, type ExpenseTotals, type PayState } from '@/lib/tax'
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, IconTile, Money, PageHeader, PageSkeleton, SearchInput, Select, Stat, Table, Tabs, type Tone } from '@/components/ui'
import { useConfirm } from '@/components/ui/overlay'
import { BulkBar, ColumnPicker, DataTable, useColumnPrefs, useSelection, type Column } from '@/components/DataTable'
import { BulkEditModal, BulkPayModal, MoneyCell, type BulkItem } from '@/components/finance/BulkModals'
import { blankExpense, ExpenseDrawer } from '@/components/finance/ExpenseForm'
import { ScanInvoicesModal } from '@/components/finance/ScanInvoices'
import type { Contact, Expense } from '@/lib/types'

/** Un icono por categoría para reconocerlas de un vistazo. */
const CAT_ICON: Record<string, [React.ReactNode, Tone]> = {
  equipo_informatico: [<Laptop />, 'info'],
  equipo_musical: [<Piano />, 'info'],
  software: [<Puzzle />, 'accent'],
  librerias: [<AudioLines />, 'accent'],
  suscripciones: [<Repeat />, 'accent'],
  colaboradores: [<Users />, 'success'],
  seguridad_social: [<HeartPulse />, 'neutral'],
  gestoria: [<Briefcase />, 'neutral'],
  alquiler: [<Building2 />, 'neutral'],
  reparaciones: [<Wrench />, 'neutral'],
  telecomunicaciones: [<Wifi />, 'neutral'],
  suministros: [<Zap />, 'neutral'],
  formacion: [<GraduationCap />, 'info'],
  viajes: [<Plane />, 'info'],
  comisiones: [<Percent />, 'neutral'],
  marketing: [<Megaphone />, 'accent'],
  seguros: [<Umbrella />, 'neutral'],
  cuotas: [<BadgeCheck />, 'neutral'],
  tributos: [<Scale />, 'neutral'],
}
const catIcon = (id: string): [React.ReactNode, Tone] => CAT_ICON[id] ?? [<Receipt />, 'neutral']

interface Row {
  e: Expense
  t: ExpenseTotals
  pay: { state: PayState; paid: number; pending: number }
  c?: Contact
  files: number
  archived: boolean
}

export default function Expenses() {
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [params, setParams] = useSearchParams()
  const { rows: expenses, loading } = useRows('expenses')
  const { rows: contacts } = useRows('contacts')
  const { rows: movements } = useRows('movements')
  const { rows: files } = useRows('files')
  const { rows: projects } = useRows('projects')
  const { settings } = useSettings()
  const { range, label } = usePeriod()
  const [tab, setTab] = useState<'list' | 'recurring'>('list')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [state, setState] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const today = todayISO()
  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const catName = useMemo(() => new Map(settings.expense_categories.map((c) => [c.id, c.name])), [settings])
  const fileCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const f of files) if (f.entity_type === 'expense') m.set(f.entity_id, (m.get(f.entity_id) ?? 0) + 1)
    return m
  }, [files])

  const isNew = params.get('nuevo') === '1'
  const newProject = params.get('proyecto')
  const newSupplier = params.get('proveedor')
  const viewId = params.get('ver')
  const mailKey = params.get('correo')
  const mailFiles = useRef<File[]>([])
  const fresh = useMemo(() => {
    if (!isNew) return null
    const e = blankExpense(settings.taxes.vat_default)
    e.project_id = newProject
    // Adjunto traído desde el correo («Crear gasto con este archivo»)
    const fromMail = peekFiles(mailKey)
    mailFiles.current = fromMail?.files ?? []
    if (fromMail?.concept) e.concept = fromMail.concept
    if (fromMail?.date) e.date = fromMail.date
    const sup = newSupplier ? contactById.get(newSupplier) : undefined
    if (sup) {
      const zone = countryZone(sup.country)
      e.contact_id = sup.id
      e.tax_regime = zone === 'ES' ? 'national' : zone === 'EU' ? 'eu_reverse' : 'import_reverse'
      e.currency = sup.currency || 'EUR'
    }
    return e
  }, [isNew, newProject, newSupplier, mailKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (fresh) doneFiles(mailKey)
  }, [fresh, mailKey])
  const open: Expense | null = fresh ?? (viewId ? (expenses.find((x) => x.id === viewId) ?? null) : null)
  const close = () => setParams({})

  const all = useMemo(
    () =>
      expenses
        .filter(isRealExpense)
        .filter((e) => e.date >= range[0] && e.date <= range[1])
        .map<Row>((e) => ({
          e,
          t: expenseTotals(e),
          pay: expensePayState(e, movements, today),
          c: e.contact_id ? contactById.get(e.contact_id) : undefined,
          files: fileCount.get(e.id) ?? 0,
          archived: !!e.meta?.archived,
        })),
    [expenses, range, movements, today, contactById, fileCount],
  )
  const list = useMemo(
    () =>
      all
        .filter((x) => showArchived || !x.archived)
        .filter((x) => !q || `${x.e.concept} ${x.c?.name ?? ''} ${x.e.number ?? ''} ${x.e.notes ?? ''}`.toLowerCase().includes(q.toLowerCase()))
        .filter((x) => !cat || x.e.category === cat)
        .filter((x) => !state || x.pay.state === state)
        .sort((a, b) => b.e.date.localeCompare(a.e.date)),
    [all, showArchived, q, cat, state],
  )
  const sel = useSelection(list.map((x) => x.e.id))
  const picked = list.filter((x) => sel.has(x.e.id))
  const templates = expenses.filter((e) => e.recurrence)

  const sum = (f: (x: Row) => number) => round2(list.reduce((s, x) => s + f(x), 0))
  const totals = {
    base: sum((x) => x.t.baseEur),
    vat: sum((x) => x.t.vatEur),
    deductibleVat: sum((x) => x.t.deductibleVatEur),
    irpf: sum((x) => x.t.irpfEur),
    irpfExpense: sum((x) => x.t.irpfExpenseEur),
    total: sum((x) => x.t.totalEur),
    pending: sum((x) => (x.pay.state !== 'paid' ? x.pay.pending * Number(x.e.exchange_rate || 1) : 0)),
  }
  const byCat = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of list) m.set(x.e.category, (m.get(x.e.category) ?? 0) + x.t.baseEur)
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7)
  }, [list])
  const maxCat = Math.max(1, ...byCat.map(([, v]) => v))

  const columns: Column<Row>[] = [
    {
      id: 'icono',
      label: 'Icono de categoría',
      header: <span className="sr-only">Categoría</span>,
      className: 'w-10 !pr-0',
      cell: ({ e }) => {
        const [icon, tone] = catIcon(e.category)
        return (
          <span title={catName.get(e.category) ?? e.category}>
            <IconTile icon={icon} tone={tone} size="sm" />
          </span>
        )
      },
    },
    { id: 'fecha', label: 'Fecha', className: 'whitespace-nowrap text-muted', cell: ({ e }) => fmtShort(e.date) },
    {
      id: 'proveedor',
      label: 'Proveedor',
      cell: ({ c }) =>
        c ? (
          <span className="flex min-w-0 max-w-52 items-center gap-2">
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
      cell: ({ e, files: n }) => (
        <span className="flex min-w-0 max-w-64 items-center gap-1.5">
          <span className="truncate">{e.concept}</span>
          {n > 0 && <Paperclip className="size-3 shrink-0 text-faint" />}
          {e.template_id && <Repeat className="size-3 shrink-0 text-faint" />}
          {e.is_asset && <span className="shrink-0 text-[11px] text-faint">· inversión</span>}
        </span>
      ),
    },
    { id: 'categoria', label: 'Categoría', className: 'text-muted', cell: ({ e }) => <span className="block max-w-44 truncate">{catName.get(e.category) ?? e.category}</span> },
    {
      id: 'estado',
      label: 'Estado',
      cell: ({ pay, archived }) => (
        <span className="flex items-center gap-1.5">
          <Badge tone={EXPENSE_PAY_STATE[pay.state].tone}>{EXPENSE_PAY_STATE[pay.state].label}</Badge>
          {archived && <Archive className="size-3.5 text-faint" aria-label="Archivado" />}
        </span>
      ),
    },
    { id: 'numero', label: 'Nº de factura', defaultVisible: false, className: 'mono whitespace-nowrap text-muted', cell: ({ e }) => e.number || '—' },
    { id: 'regimen', label: 'Régimen de IVA', defaultVisible: false, className: 'whitespace-nowrap text-muted', cell: ({ e }) => EXPENSE_REGIME[e.tax_regime]?.label ?? e.tax_regime },
    { id: 'cuenta', label: 'Pagado desde', defaultVisible: false, className: 'text-muted', cell: ({ e }) => e.meta?.account ?? '—' },
    { id: 'proyecto', label: 'Proyecto', defaultVisible: false, className: 'text-muted', cell: ({ e }) => <span className="block max-w-40 truncate">{e.project_id ? (projectName.get(e.project_id) ?? '—') : '—'}</span> },
    { id: 'base', label: 'Base', num: true, cell: ({ e, t }) => <MoneyCell value={t.base} eur={t.baseEur} currency={e.currency} rate={Number(e.exchange_rate)} source={e.meta?.fx_source} />, footer: money(totals.base) },
    {
      id: 'iva',
      label: 'IVA',
      num: true,
      className: 'text-muted',
      cell: ({ e, t }) =>
        e.tax_regime === 'national' ? (
          t.vat ? money(t.vatEur) : '—'
        ) : e.tax_regime === 'no_vat' ? (
          <span className="text-faint">—</span>
        ) : (
          <span className="text-[12px] text-faint" title="Inversión del sujeto pasivo: el IVA se declara y se deduce a la vez, no lo pagas al proveedor">
            ISP
          </span>
        ),
      footer: money(totals.vat),
    },
    { id: 'ivaded', label: 'IVA deducible', defaultVisible: false, num: true, className: 'text-muted', cell: ({ t }) => (t.deductibleVatEur ? money(t.deductibleVatEur) : '—'), footer: money(totals.deductibleVat) },
    { id: 'irpfded', label: 'Deducible en IRPF', defaultVisible: false, num: true, className: 'text-muted', cell: ({ t }) => money(t.irpfExpenseEur), footer: money(totals.irpfExpense) },
    { id: 'retencion', label: 'Retención', defaultVisible: false, num: true, className: 'text-muted', cell: ({ t }) => (t.irpf ? `−${money(t.irpfEur)}` : '—'), footer: totals.irpf ? `−${money(totals.irpf)}` : undefined },
    { id: 'total', label: 'Total', num: true, className: 'font-medium', cell: ({ e, t }) => <MoneyCell value={t.total} eur={t.totalEur} currency={e.currency} rate={Number(e.exchange_rate)} source={e.meta?.fx_source} />, footer: money(totals.total) },
    {
      id: 'cambio',
      label: 'Tipo de cambio',
      defaultVisible: false,
      className: 'whitespace-nowrap text-muted',
      cell: ({ e }) =>
        e.currency === 'EUR' ? (
          '—'
        ) : (
          <span className="inline-flex flex-col leading-tight">
            <span className="amount">
              1 {e.currency} = {num(Number(e.exchange_rate), 4)} €
            </span>
            {e.meta?.fx_source && <span className="text-[11px] text-faint">{e.meta.fx_source}</span>}
          </span>
        ),
    },
    {
      id: 'archivos',
      label: 'Archivos',
      defaultVisible: false,
      num: true,
      className: 'text-muted',
      cell: ({ files: n }) =>
        n ? (
          <span className="inline-flex items-center gap-1">
            <Paperclip className="size-3" />
            {n}
          </span>
        ) : (
          '—'
        ),
    },
  ]
  const prefs = useColumnPrefs('gastos', columns)

  if (loading) return <PageSkeleton />

  const exportCsv = (rows: Row[], name: string) =>
    downloadCsv(
      name,
      ['Fecha', 'Nº factura', 'Proveedor', 'NIF', 'Concepto', 'Categoría', 'Base', 'Tipo IVA', 'IVA', 'IVA deducible', 'Retención', 'Total', 'Moneda', 'Cambio', 'Fuente del cambio', 'Base EUR', 'Estado', 'Pagado desde'],
      rows.map((x) => [
        x.e.date,
        x.e.number ?? '',
        x.c?.name ?? '',
        x.c?.tax_id ?? '',
        x.e.concept,
        catName.get(x.e.category) ?? x.e.category,
        x.t.base,
        x.e.vat_rate,
        x.t.vat,
        x.t.deductibleVatEur,
        x.t.irpf,
        x.t.total,
        x.e.currency,
        Number(x.e.exchange_rate),
        x.e.meta?.fx_source ?? '',
        x.t.baseEur,
        EXPENSE_PAY_STATE[x.pay.state].label,
        x.e.meta?.account ?? '',
      ]),
    )

  async function bulk(work: () => Promise<void>, done: string) {
    try {
      await work()
      toast.success(done)
      sel.clear()
    } catch (err) {
      toast.error('No se ha podido completar', { description: err instanceof Error ? err.message : String(err) })
    } finally {
      await qc.invalidateQueries()
    }
  }
  const item = (x: Row): BulkItem => ({ id: x.e.id, date: x.e.date, pending: x.pay.pending, currency: x.e.currency, rate: Number(x.e.exchange_rate || 1), concept: x.e.concept, meta: (x.e.meta ?? {}) as Record<string, unknown> })
  const pendingPicked = picked.filter((x) => x.pay.state !== 'paid' && x.pay.pending > 0)
  const allArchived = picked.length > 0 && picked.every((x) => x.archived)
  const n = picked.length
  const archive = () =>
    bulk(async () => {
      for (const x of picked) await db.update('expenses', x.e.id, { meta: { ...(x.e.meta ?? {}), archived: allArchived ? undefined : true } })
    }, allArchived ? `${n} desarchivado${n === 1 ? '' : 's'}` : `${n} archivado${n === 1 ? '' : 's'}: siguen contando en tus impuestos`)
  const remove = async () => {
    if (!(await confirm({ title: `¿Eliminar ${n} gasto${n === 1 ? '' : 's'}?`, description: 'Se borran también sus pagos y archivos adjuntos. No se puede deshacer.', confirmLabel: 'Eliminar', danger: true }))) return
    const ids = new Set(picked.map((x) => x.e.id))
    await bulk(async () => {
      const own = files.filter((f) => f.entity_type === 'expense' && ids.has(f.entity_id))
      if (own.length) await db.storage.remove(own.map((f) => f.path)).catch(() => {})
      for (const f of own) await db.remove('files', f.id)
      for (const id of ids) await db.remove('expenses', id)
    }, `${n} gasto${n === 1 ? '' : 's'} eliminado${n === 1 ? '' : 's'}`)
  }

  return (
    <div>
      <PageHeader
        title="Gastos"
        icon={<Receipt />}
        tone="info"
        subtitle="Facturas de proveedores, suscripciones, equipo y cuotas"
        actions={
          <>
            <PeriodPicker />
            <Button icon={<Download className="size-4" />} onClick={() => exportCsv(list, `gastos-${label}.csv`)} disabled={!list.length}>
              Exportar
            </Button>
            <Button icon={<ScanLine className="size-4" />} onClick={() => setScanOpen(true)}>
              Escanear facturas
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nuevo gasto
            </Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Gastos · ${label}`} value={money(totals.base)} hint={`${list.length} registros · base imponible`} icon={<Receipt />} iconTone="info" />
        <Stat label="IVA soportado deducible" value={money(totals.deductibleVat)} hint="Se resta en el modelo 303" icon={<Percent />} iconTone="accent" />
        <Stat label="Deducible en el IRPF" value={money(totals.irpfExpense)} hint="Resta en el 130 y en la renta" icon={<Scale />} iconTone="neutral" />
        <Stat
          label="Pendiente de pago"
          value={money(totals.pending)}
          tone={totals.pending ? 'warning' : 'success'}
          hint={totals.pending ? `${list.filter((x) => x.pay.state !== 'paid').length} sin pagar del todo` : 'Todo pagado'}
          icon={<Clock />}
          iconTone={totals.pending ? 'warning' : 'success'}
        />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'list', label: 'Gastos', count: list.length },
          { value: 'recurring', label: 'Recurrentes', count: templates.length },
        ]}
        className="mb-4"
      />

      {tab === 'list' ? (
        <>
          {byCat.length > 1 && (
            <Card className="mb-5">
              <CardHeader title="En qué gastas" subtitle={`Base imponible en euros · ${label}`} />
              <div className="grid gap-x-8 gap-y-3 px-4 pb-4 sm:grid-cols-2">
                {byCat.map(([id, v]) => {
                  const [icon, tone] = catIcon(id)
                  return (
                    <div key={id} className="flex items-center gap-3">
                      <IconTile icon={icon} tone={tone} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between gap-2 text-[13px]">
                          <span className="truncate">{catName.get(id) ?? id}</span>
                          <span className="amount shrink-0">{money(v, 'EUR', { decimals: 0 })}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-raised">
                          <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${(v / maxCat) * 100}%` }} />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder="Buscar concepto, proveedor o nº…" className="w-full sm:w-72" />
            <Select value={cat} onChange={(e) => setCat(e.target.value)} options={settings.expense_categories.map((c) => ({ value: c.id, label: c.name }))} placeholder="Todas las categorías" className="w-56" aria-label="Categoría" />
            <Select value={state} onChange={(e) => setState(e.target.value)} options={(['pending', 'partial', 'overdue', 'paid'] as PayState[]).map((s) => ({ value: s, label: EXPENSE_PAY_STATE[s].label }))} placeholder="Todos los estados" className="w-48" aria-label="Estado" />
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-btn px-2 text-[13px] text-muted hover:text-text">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Ver archivados{all.some((x) => x.archived) ? ` (${all.filter((x) => x.archived).length})` : ''}
            </label>
            <div className="ml-auto">
              <ColumnPicker columns={columns} prefs={prefs} />
            </div>
          </div>
          <Card className="overflow-hidden">
            {list.length ? (
              <DataTable
                rows={list}
                rowKey={(x) => x.e.id}
                columns={columns}
                prefs={prefs}
                selection={sel}
                onRowClick={(x) => setParams({ ver: x.e.id })}
                rowClassName={(x) => x.archived && 'opacity-60'}
                footerLabel={`${list.length} gasto${list.length === 1 ? '' : 's'}`}
              />
            ) : (
              <EmptyState
                icon={<Receipt className="size-5" />}
                title={expenses.length ? `Sin gastos en ${label}` : 'Registra tu primer gasto'}
                description="Plugins, librerías, cuota de autónomos, gestoría, equipo… Adjunta la factura y scorentia. calcula el IVA deducible y el gasto fiscal."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button icon={<ScanLine className="size-4" />} onClick={() => setScanOpen(true)}>
                      Escanear facturas
                    </Button>
                    <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                      Nuevo gasto
                    </Button>
                  </div>
                }
              />
            )}
          </Card>
        </>
      ) : (
        <Card className="overflow-hidden">
          {templates.length ? (
            <Table>
              <thead>
                <tr>
                  <th>Concepto</th>
                  <th>Proveedor</th>
                  <th>Frecuencia</th>
                  <th>Próximo</th>
                  <th>Estado</th>
                  <th className="num">Importe</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((e) => (
                  <tr key={e.id} className="cursor-pointer" onClick={() => setParams({ ver: e.id })}>
                    <td className="font-medium">
                      <span className="flex items-center gap-2.5">
                        <IconTile icon={catIcon(e.category)[0]} tone={catIcon(e.category)[1]} size="sm" />
                        {e.concept}
                      </span>
                    </td>
                    <td className="text-muted">{contactById.get(e.contact_id ?? '')?.name ?? '—'}</td>
                    <td className="text-muted">{FREQ_LABEL[e.recurrence!.freq]}</td>
                    <td className="text-muted">{fmtDate(e.recurrence!.next)}</td>
                    <td>{e.recurrence!.active ? <Badge tone="success">Activa</Badge> : <Badge>Pausada</Badge>}</td>
                    <td className="num">
                      <Money value={expenseTotals(e).total} currency={e.currency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <EmptyState
              icon={<Repeat className="size-5" />}
              title="Sin gastos recurrentes"
              description="Crea un gasto y activa «Gasto recurrente» para la cuota de autónomos, la gestoría o tus suscripciones. Se generarán solos cada periodo."
              action={
                <Button icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                  Nuevo gasto
                </Button>
              }
            />
          )}
        </Card>
      )}

      {tab === 'list' && (
        <BulkBar
          count={sel.size}
          onClear={sel.clear}
          noun={['seleccionado', 'seleccionados']}
          actions={[
            { label: 'Marcar pagado', icon: <CheckCheck />, onClick: () => setPayOpen(true), disabled: !pendingPicked.length },
            { label: 'Editar', icon: <Pencil />, onClick: () => setEditOpen(true) },
            { label: allArchived ? 'Desarchivar' : 'Archivar', icon: allArchived ? <ArchiveRestore /> : <Archive />, onClick: archive },
            { label: 'Exportar', icon: <Download />, onClick: () => exportCsv(picked, 'gastos-seleccion.csv') },
            { label: 'Eliminar', icon: <Trash2 />, onClick: remove, danger: true },
          ]}
        />
      )}
      <BulkPayModal open={payOpen} onOpenChange={setPayOpen} direction="out" items={pendingPicked.map(item)} accounts={settings.accounts} run={bulk} />
      <BulkEditModal open={editOpen} onOpenChange={setEditOpen} table="expenses" items={picked.map(item)} categories={settings.expense_categories} accounts={settings.accounts} run={bulk} />
      <ExpenseDrawer expense={open} onClose={close} initialFiles={fresh ? mailFiles.current : undefined} />
      <ScanInvoicesModal open={scanOpen} onOpenChange={setScanOpen} />
    </div>
  )
}
