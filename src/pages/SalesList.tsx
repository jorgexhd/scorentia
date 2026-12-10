import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Download, FileSignature, FileText, Plus } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { PeriodPicker, usePeriod } from '@/hooks/usePeriod'
import { flag } from '@/lib/countries'
import { downloadCsv } from '@/lib/csv'
import { fmtDate, fmtShort, money, todayISO } from '@/lib/format'
import { DOC_TYPE, PAY_STATE, QUOTE_STATE } from '@/lib/labels'
import { docPayState, docTotals, type PayState } from '@/lib/tax'
import { Badge, Button, Card, EmptyState, Money, PageHeader, PageSkeleton, SearchInput, Select, Stat, Table } from '@/components/ui'

export default function SalesList({ kind }: { kind: 'invoices' | 'quotes' }) {
  const nav = useNavigate()
  const { rows: docs, loading } = useRows('sales_docs')
  const { rows: contacts } = useRows('contacts')
  const { rows: movements } = useRows('movements')
  const { range, label } = usePeriod()
  const [q, setQ] = useState('')
  const [state, setState] = useState('')
  const today = todayISO()
  const isQuotes = kind === 'quotes'
  const types = isQuotes ? ['quote', 'proforma'] : ['invoice', 'credit_note']
  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts])

  const list = useMemo(
    () =>
      docs
        .filter((d) => types.includes(d.doc_type))
        .filter((d) => d.issue_date >= range[0] && d.issue_date <= range[1])
        .map((d) => ({ d, t: docTotals(d), pay: docPayState(d, movements, today), c: d.contact_id ? contactById.get(d.contact_id) : undefined }))
        .filter((x) => !q || `${x.d.code ?? ''} ${x.c?.name ?? ''} ${x.d.lines.map((l) => l.concept).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
        .filter((x) => !state || (isQuotes ? x.d.status === state : x.pay.state === state))
        .sort((a, b) => b.d.issue_date.localeCompare(a.d.issue_date) || (b.d.number ?? 0) - (a.d.number ?? 0)),
    [docs, range, movements, today, contactById, q, state, isQuotes], // eslint-disable-line react-hooks/exhaustive-deps
  )

  if (loading) return <PageSkeleton />

  const issued = list.filter((x) => !['draft', 'cancelled'].includes(x.d.status))
  const totalBase = issued.reduce((s, x) => s + x.t.baseEur, 0)
  const pending = issued.filter((x) => ['pending', 'partial', 'overdue'].includes(x.pay.state)).reduce((s, x) => s + x.pay.pending * Number(x.d.exchange_rate || 1), 0)
  const overdue = issued.filter((x) => x.pay.state === 'overdue')

  const exportCsv = () =>
    downloadCsv(
      `${isQuotes ? 'presupuestos' : 'facturas'}-${label}.csv`,
      ['Fecha', 'Número', 'Tipo', 'Cliente', 'NIF', 'Base', 'IVA', 'IRPF', 'Total', 'Moneda', 'Total EUR', 'Estado'],
      list.map((x) => [x.d.issue_date, x.d.code ?? 'Borrador', DOC_TYPE[x.d.doc_type].label, x.c?.name ?? '', x.c?.tax_id ?? '', x.t.base, x.t.vat, x.t.irpf, x.t.total, x.d.currency, x.t.totalEur, isQuotes ? (QUOTE_STATE[x.d.status]?.label ?? '') : PAY_STATE[x.pay.state].label]),
    )

  const stateOpts = isQuotes
    ? (['draft', 'sent', 'accepted', 'rejected', 'invoiced'] as const).map((s) => ({ value: s, label: QUOTE_STATE[s]!.label }))
    : (['draft', 'pending', 'partial', 'overdue', 'paid', 'cancelled'] as PayState[]).map((s) => ({ value: s, label: PAY_STATE[s].label }))

  return (
    <div>
      <PageHeader icon={isQuotes ? <FileSignature /> : <FileText />}
        title={isQuotes ? 'Presupuestos' : 'Facturas'}
        subtitle={isQuotes ? 'Presupuestos y proformas para tus clientes' : 'Facturas emitidas y rectificativas'}
        actions={
          <>
            <PeriodPicker />
            <Button icon={<Download className="size-4" />} onClick={exportCsv} disabled={!list.length}>
              Exportar
            </Button>
            {isQuotes && (
              <Button onClick={() => nav('/ventas/nuevo?tipo=proforma')} icon={<Plus className="size-4" />}>
                Proforma
              </Button>
            )}
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => nav(`/ventas/nuevo?tipo=${isQuotes ? 'quote' : 'invoice'}`)}>
              {isQuotes ? 'Nuevo presupuesto' : 'Nueva factura'}
            </Button>
          </>
        }
      />

      {!isQuotes && (
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label={`Facturado · ${label}`} value={money(totalBase)} hint={`${issued.length} documentos · base imponible`} />
          <Stat label="Pendiente de cobro" value={money(pending)} hint={pending ? 'Incluye cobros parciales' : 'Todo cobrado'} tone={pending ? 'warning' : 'success'} onClick={() => setState('pending')} />
          <Stat label="Vencido" value={money(overdue.reduce((s, x) => s + x.pay.pending * Number(x.d.exchange_rate || 1), 0))} hint={`${overdue.length} facturas`} tone={overdue.length ? 'danger' : undefined} onClick={() => setState('overdue')} />
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar por número, cliente o concepto…" className="w-full sm:w-80" />
        <Select value={state} onChange={(e) => setState(e.target.value)} options={stateOpts} placeholder="Todos los estados" className="w-48" aria-label="Estado" />
        {(q || state) && (
          <Button variant="ghost" onClick={() => (setQ(''), setState(''))}>
            Limpiar filtros
          </Button>
        )}
      </div>

      <Card className="overflow-hidden">
        {list.length ? (
          <Table>
            <thead>
              <tr>
                <th>Número</th>
                <th>Fecha</th>
                <th>Cliente</th>
                <th>Concepto</th>
                <th>{isQuotes ? 'Válido hasta' : 'Vencimiento'}</th>
                <th>Estado</th>
                <th className="num">Base</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ d, t, pay, c }) => {
                const st = isQuotes ? QUOTE_STATE[d.status] : PAY_STATE[pay.state]
                return (
                  <tr key={d.id} className="cursor-pointer" onClick={() => nav(`/ventas/${d.id}`)}>
                    <td className="mono whitespace-nowrap">
                      {d.code ?? <span className="text-faint">Borrador</span>}
                      {d.doc_type === 'credit_note' && <span className="ml-1.5 text-[11px] text-faint font-sans">rect.</span>}
                      {d.doc_type === 'proforma' && <span className="ml-1.5 text-[11px] text-faint font-sans">proforma</span>}
                    </td>
                    <td className="text-muted whitespace-nowrap">{fmtShort(d.issue_date)}</td>
                    <td className="max-w-56 truncate">
                      {c ? (
                        <>
                          <span className="mr-1.5">{flag(c.country)}</span>
                          {c.name}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-w-72 truncate text-muted">{d.lines[0]?.concept}</td>
                    <td className="text-muted whitespace-nowrap">{d.due_date ? fmtDate(d.due_date, 'd MMM') : '—'}</td>
                    <td>{st && <Badge tone={st.tone}>{st.label}</Badge>}</td>
                    <td className="num text-muted">{money(t.base, d.currency)}</td>
                    <td className="num font-medium">
                      <Money value={t.total} currency={d.currency} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={6} className="text-muted">
                  {list.length} documentos
                </td>
                <td className="num">{money(list.filter((x) => x.d.status !== 'cancelled').reduce((s, x) => s + x.t.baseEur, 0))}</td>
                <td className="num">{money(list.filter((x) => x.d.status !== 'cancelled').reduce((s, x) => s + x.t.totalEur, 0))}</td>
              </tr>
            </tfoot>
          </Table>
        ) : (
          <EmptyState
            icon={isQuotes ? <FileSignature className="size-5" /> : <FileText className="size-5" />}
            title={docs.some((d) => types.includes(d.doc_type)) ? `Nada en ${label}` : isQuotes ? 'Aún no hay presupuestos' : 'Aún no hay facturas'}
            description={docs.some((d) => types.includes(d.doc_type)) ? 'Cambia el periodo o los filtros para ver otros documentos.' : 'Crea tu primera factura: numeración automática, IVA y retención según el cliente, y PDF en español o inglés.'}
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => nav(`/ventas/nuevo?tipo=${isQuotes ? 'quote' : 'invoice'}`)}>
                {isQuotes ? 'Nuevo presupuesto' : 'Nueva factura'}
              </Button>
            }
          />
        )}
      </Card>
    </div>
  )
}
