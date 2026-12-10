import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Download, Plus, Users } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { contactRegime, countryName, flag, REGIME_SHORT } from '@/lib/countries'
import { downloadCsv } from '@/lib/csv'
import { cn, initials, money, todayISO } from '@/lib/format'
import { docPayState, docTotals, expenseTotals, isIncomeDoc, isRealExpense } from '@/lib/tax'
import type { Contact } from '@/lib/types'
import { Badge, Button, Card, EmptyState, PageHeader, PageSkeleton, SearchInput, Table, Tabs } from '@/components/ui'
import { ContactFormModal, emptyContact } from '@/components/ContactForm'

type Tab = 'all' | 'clients' | 'suppliers'

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent', className)} aria-hidden>
      {initials(name)}
    </span>
  )
}

export default function Contacts() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const { rows: contacts, loading } = useRows('contacts')
  const { rows: docs } = useRows('sales_docs')
  const { rows: expenses } = useRows('expenses')
  const { rows: projects } = useRows('projects')
  const { rows: movements } = useRows('movements')
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const creating = params.get('nuevo') === '1'
  const today = todayISO()
  const year = today.slice(0, 4)

  const stats = useMemo(() => {
    const map = new Map<string, { billed: number; billedYear: number; pending: number; spent: number; projects: number }>()
    const get = (id: string) => {
      if (!map.has(id)) map.set(id, { billed: 0, billedYear: 0, pending: 0, spent: 0, projects: 0 })
      return map.get(id)!
    }
    for (const d of docs) {
      if (!d.contact_id || !isIncomeDoc(d)) continue
      const s = get(d.contact_id)
      const t = docTotals(d)
      s.billed += t.baseEur
      if (d.issue_date.startsWith(year)) s.billedYear += t.baseEur
      const p = docPayState(d, movements, today)
      if (['pending', 'partial', 'overdue'].includes(p.state)) s.pending += p.pending * Number(d.exchange_rate || 1)
    }
    for (const e of expenses) {
      if (!e.contact_id || !isRealExpense(e)) continue
      get(e.contact_id).spent += expenseTotals(e).baseEur
    }
    for (const p of projects) if (p.client_id) get(p.client_id).projects++
    return map
  }, [docs, expenses, projects, movements, today, year])

  const newContact = useMemo(() => emptyContact(tab === 'suppliers' ? 'supplier' : 'client'), [creating]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = contacts
    .filter((c) => (tab === 'clients' ? c.kind !== 'supplier' : tab === 'suppliers' ? c.kind !== 'client' : true))
    .filter((c) => showInactive || c.active !== false)
    .filter((c) => !q || `${c.name} ${c.legal_name ?? ''} ${c.tax_id ?? ''} ${c.email ?? ''} ${c.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))

  if (loading) return <PageSkeleton />

  const exportCsv = () =>
    downloadCsv(
      'contactos.csv',
      ['Nombre', 'Razón social', 'Tipo', 'NIF', 'NIF-IVA', 'País', 'Email', 'Teléfono', 'Dirección', 'C.P.', 'Ciudad', 'Provincia', 'Facturado', 'Gastado'],
      list.map((c) => [c.name, c.legal_name ?? '', c.kind, c.tax_id ?? '', c.vat_number ?? '', c.country, c.email ?? '', c.phone ?? '', c.address ?? '', c.postal_code ?? '', c.city ?? '', c.province ?? '', stats.get(c.id)?.billed ?? 0, stats.get(c.id)?.spent ?? 0]),
    )

  const count = (t: Tab) => contacts.filter((c) => c.active !== false && (t === 'clients' ? c.kind !== 'supplier' : t === 'suppliers' ? c.kind !== 'client' : true)).length

  return (
    <div>
      <PageHeader icon={<Users />} tone="info"
        title="Contactos"
        subtitle="Clientes, publishers, agencias y proveedores"
        actions={
          <>
            <Button icon={<Download className="size-4" />} onClick={exportCsv} disabled={!list.length}>
              CSV
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nuevo contacto
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: 'Todos', count: count('all') },
            { value: 'clients', label: 'Clientes', count: count('clients') },
            { value: 'suppliers', label: 'Proveedores', count: count('suppliers') },
          ]}
        />
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-[var(--accent)]" />
            Inactivos
          </label>
          <SearchInput value={q} onChange={setQ} placeholder="Buscar contacto…" className="w-64" />
        </div>
      </div>

      <Card className="overflow-hidden">
        {list.length ? (
          <Table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>País</th>
                <th>Régimen</th>
                <th className="num">Proyectos</th>
                <th className="num">Facturado {year}</th>
                <th className="num">Pendiente</th>
                <th className="num">Gastos</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const s = stats.get(c.id)
                const regime = contactRegime(c)
                return (
                  <tr key={c.id} className={cn('cursor-pointer', c.active === false && 'opacity-60')} onClick={() => nav(`/contactos/${c.id}`)}>
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={c.name} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{c.name}</div>
                          <div className="truncate text-[12px] text-faint">{[c.kind === 'supplier' ? 'Proveedor' : c.kind === 'both' ? 'Cliente y proveedor' : 'Cliente', c.email].filter(Boolean).join(' · ')}</div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-muted">
                      {flag(c.country)} {countryName(c.country)}
                    </td>
                    <td>
                      <Badge tone={regime === 'national' ? 'neutral' : regime === 'export' ? 'warning' : 'info'} dot={false}>
                        {REGIME_SHORT[regime]}
                      </Badge>
                    </td>
                    <td className="num text-muted">{s?.projects || '—'}</td>
                    <td className="num">{s?.billedYear ? money(s.billedYear) : '—'}</td>
                    <td className={cn('num', !!s?.pending && 'text-warning')}>{s?.pending ? money(s.pending) : '—'}</td>
                    <td className="num text-muted">{s?.spent ? money(s.spent) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        ) : (
          <EmptyState
            icon={<Users className="size-5" />}
            title={contacts.length ? 'Sin resultados' : 'Aún no hay contactos'}
            description={contacts.length ? 'Prueba con otra búsqueda o filtro.' : 'Añade a tus clientes (publishers, estudios, agencias) y proveedores. Según su país, scorentia. sabrá si aplicar IVA, retención o la reserva del 20 %.'}
            action={
              !contacts.length && (
                <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                  Nuevo contacto
                </Button>
              )
            }
          />
        )}
      </Card>

      <ContactFormModal
        open={creating}
        onOpenChange={(o) => !o && setParams({})}
        initial={newContact}
        onSaved={(c: Contact) => nav(`/contactos/${c.id}`)}
      />
    </div>
  )
}
