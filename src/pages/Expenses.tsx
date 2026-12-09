import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Download, Paperclip, Plus, Receipt, Repeat } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { PeriodPicker, usePeriod } from '@/hooks/usePeriod'
import { countryZone } from '@/lib/countries'
import { downloadCsv } from '@/lib/csv'
import { fmtDate, fmtShort, money, todayISO } from '@/lib/format'
import { EXPENSE_PAY_STATE } from '@/lib/labels'
import { FREQ_LABEL } from '@/lib/recurring'
import { expensePayState, expenseTotals, isRealExpense, type PayState } from '@/lib/tax'
import { Badge, Button, Card, EmptyState, Money, PageHeader, PageSkeleton, SearchInput, Select, Stat, Table, Tabs } from '@/components/ui'
import { blankExpense, ExpenseDrawer } from '@/components/finance/ExpenseForm'
import type { Expense } from '@/lib/types'

export default function Expenses() {
  const [params, setParams] = useSearchParams()
  const { rows: expenses, loading } = useRows('expenses')
  const { rows: contacts } = useRows('contacts')
  const { rows: movements } = useRows('movements')
  const { rows: files } = useRows('files')
  const { settings } = useSettings()
  const { range, label } = usePeriod()
  const [tab, setTab] = useState<'list' | 'recurring'>('list')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [state, setState] = useState('')
  const today = todayISO()
  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])
  const catName = useMemo(() => new Map(settings.expense_categories.map((c) => [c.id, c.name])), [settings])
  const withFiles = useMemo(() => new Set(files.filter((f) => f.entity_type === 'expense').map((f) => f.entity_id)), [files])

  const isNew = params.get('nuevo') === '1'
  const newProject = params.get('proyecto')
  const newSupplier = params.get('proveedor')
  const viewId = params.get('ver')
  const fresh = useMemo(() => {
    if (!isNew) return null
    const e = blankExpense(settings.taxes.vat_default)
    e.project_id = newProject
    const sup = newSupplier ? contactById.get(newSupplier) : undefined
    if (sup) {
      const zone = countryZone(sup.country)
      e.contact_id = sup.id
      e.tax_regime = zone === 'ES' ? 'national' : zone === 'EU' ? 'eu_reverse' : 'import_reverse'
      e.currency = sup.currency || 'EUR'
    }
    return e
  }, [isNew, newProject, newSupplier]) // eslint-disable-line react-hooks/exhaustive-deps
  const open: Expense | null = fresh ?? (viewId ? (expenses.find((x) => x.id === viewId) ?? null) : null)
  const close = () => setParams({})

  const list = useMemo(
    () =>
      expenses
        .filter(isRealExpense)
        .filter((e) => e.date >= range[0] && e.date <= range[1])
        .map((e) => ({ e, t: expenseTotals(e), pay: expensePayState(e, movements, today), c: e.contact_id ? contactById.get(e.contact_id) : undefined }))
        .filter((x) => !q || `${x.e.concept} ${x.c?.name ?? ''} ${x.e.number ?? ''}`.toLowerCase().includes(q.toLowerCase()))
        .filter((x) => !cat || x.e.category === cat)
        .filter((x) => !state || x.pay.state === state)
        .sort((a, b) => b.e.date.localeCompare(a.e.date)),
    [expenses, range, movements, today, contactById, q, cat, state],
  )
  const templates = expenses.filter((e) => e.recurrence)

  if (loading) return <PageSkeleton />

  const totalBase = list.reduce((s, x) => s + x.t.baseEur, 0)
  const deductibleVat = list.reduce((s, x) => s + x.t.deductibleVatEur, 0)
  const pendingPay = list.filter((x) => x.pay.state !== 'paid').reduce((s, x) => s + x.pay.pending * Number(x.e.exchange_rate || 1), 0)

  const exportCsv = () =>
    downloadCsv(
      `gastos-${label}.csv`,
      ['Fecha', 'Nº factura', 'Proveedor', 'NIF', 'Concepto', 'Categoría', 'Base', 'Tipo IVA', 'IVA', 'IVA deducible', 'Retención', 'Total', 'Moneda', 'Base EUR', 'Estado'],
      list.map((x) => [x.e.date, x.e.number ?? '', x.c?.name ?? '', x.c?.tax_id ?? '', x.e.concept, catName.get(x.e.category) ?? x.e.category, x.t.base, x.e.vat_rate, x.t.vat, x.t.deductibleVatEur, x.t.irpf, x.t.total, x.e.currency, x.t.baseEur, EXPENSE_PAY_STATE[x.pay.state].label]),
    )

  return (
    <div>
      <PageHeader
        title="Gastos"
        subtitle="Facturas de proveedores, suscripciones, equipo y cuotas"
        actions={
          <>
            <PeriodPicker />
            <Button icon={<Download className="size-4" />} onClick={exportCsv} disabled={!list.length}>
              Exportar
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nuevo gasto
            </Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={`Gastos · ${label}`} value={money(totalBase)} hint={`${list.length} registros · base imponible`} />
        <Stat label="IVA soportado deducible" value={money(deductibleVat)} hint="Se resta en el modelo 303" />
        <Stat label="Pendiente de pago" value={money(pendingPay)} tone={pendingPay ? 'warning' : undefined} hint={pendingPay ? 'Registra el pago desde cada gasto' : 'Todo pagado'} onClick={() => setState('pending')} />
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
          <div className="mb-4 flex flex-wrap gap-2">
            <SearchInput value={q} onChange={setQ} placeholder="Buscar concepto, proveedor o nº…" className="w-full sm:w-80" />
            <Select value={cat} onChange={(e) => setCat(e.target.value)} options={settings.expense_categories.map((c) => ({ value: c.id, label: c.name }))} placeholder="Todas las categorías" className="w-56" aria-label="Categoría" />
            <Select value={state} onChange={(e) => setState(e.target.value)} options={(['pending', 'partial', 'overdue', 'paid'] as PayState[]).map((s) => ({ value: s, label: EXPENSE_PAY_STATE[s].label }))} placeholder="Todos los estados" className="w-44" aria-label="Estado" />
          </div>
          <Card className="overflow-hidden">
            {list.length ? (
              <Table>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Proveedor</th>
                    <th>Concepto</th>
                    <th>Categoría</th>
                    <th>Estado</th>
                    <th className="num">Base</th>
                    <th className="num">IVA</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(({ e, t, pay, c }) => (
                    <tr key={e.id} className="cursor-pointer" onClick={() => setParams({ ver: e.id })}>
                      <td className="text-muted whitespace-nowrap">{fmtShort(e.date)}</td>
                      <td className="max-w-48 truncate">{c?.name ?? '—'}</td>
                      <td className="max-w-80">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate">{e.concept}</span>
                          {withFiles.has(e.id) && <Paperclip className="size-3 shrink-0 text-faint" />}
                          {e.template_id && <Repeat className="size-3 shrink-0 text-faint" />}
                          {e.is_asset && <span className="text-[11px] text-faint">· inversión</span>}
                        </div>
                      </td>
                      <td className="text-muted max-w-48 truncate">{catName.get(e.category) ?? e.category}</td>
                      <td>
                        <Badge tone={EXPENSE_PAY_STATE[pay.state].tone}>{EXPENSE_PAY_STATE[pay.state].label}</Badge>
                      </td>
                      <td className="num text-muted">{money(t.base, e.currency)}</td>
                      <td className="num text-muted">{money(e.tax_regime === 'national' ? t.vat : 0, e.currency)}</td>
                      <td className="num font-medium">
                        <Money value={t.total} currency={e.currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5} className="text-muted">
                      {list.length} gastos
                    </td>
                    <td className="num">{money(totalBase)}</td>
                    <td className="num">{money(list.reduce((s, x) => s + x.t.vatEur, 0))}</td>
                    <td className="num">{money(list.reduce((s, x) => s + x.t.totalEur, 0))}</td>
                  </tr>
                </tfoot>
              </Table>
            ) : (
              <EmptyState
                icon={<Receipt className="size-5" />}
                title={expenses.length ? `Sin gastos en ${label}` : 'Registra tu primer gasto'}
                description="Plugins, librerías, cuota de autónomos, gestoría, equipo… Adjunta la factura y scorentia. calcula el IVA deducible y el gasto fiscal."
                action={
                  <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                    Nuevo gasto
                  </Button>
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
                    <td className="font-medium">{e.concept}</td>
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

      <ExpenseDrawer expense={open} onClose={close} />
    </div>
  )
}
