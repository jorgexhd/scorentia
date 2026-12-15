import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeft, FileSignature, FileText, Globe, Mail, MoreHorizontal, Pencil, Phone, Plus, Receipt } from 'lucide-react'
import { useMutations, useRows } from '@/hooks/useData'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { useSettings } from '@/hooks/useSettings'
import { contactRegime, countryName, flag, REGIME_LABEL } from '@/lib/countries'
import { cn, fmtShort, money, pct, todayISO } from '@/lib/format'
import { DOC_TYPE, EXPENSE_PAY_STATE, PAY_STATE, QUOTE_STATE } from '@/lib/labels'
import { projectProgress, projectStage, projectWorkflow } from '@/lib/projects'
import { docPayState, docRate, docReserve, docTotals, expensePayState, expenseTotals, isIncomeDoc, isRealExpense } from '@/lib/tax'
import { Badge, Button, Card, CardHeader, EmptyState, Money, PageSkeleton, Progress, Stat, Table, Tabs, toneOf } from '@/components/ui'
import { Menu, useConfirm } from '@/components/ui/overlay'
import { ContactFormModal } from '@/components/ContactForm'
import { FilePreview } from '@/components/files'
import { ForeignTaxCard } from '@/components/finance/UsForms'
import { ContactMail } from '@/components/mail/ContactMail'
import type { FileRow } from '@/lib/types'
import { Avatar } from './Contacts'

type Tab = 'summary' | 'projects' | 'docs' | 'expenses'

export default function ContactDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { rows: contacts, loading } = useRows('contacts')
  const { rows: docs } = useRows('sales_docs')
  const { rows: expenses } = useRows('expenses')
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: movements } = useRows('movements')
  const { rows: files } = useRows('files')
  const [preview, setPreview] = useState<FileRow | null>(null)
  const { idx } = useWorkflowIndex()
  const { settings } = useSettings()
  const cm = useMutations('contacts')
  const confirm = useConfirm()
  const [tab, setTab] = useState<Tab>('summary')
  const [editing, setEditing] = useState(false)
  const today = todayISO()
  const c = contacts.find((x) => x.id === id)

  const data = useMemo(() => {
    const myDocs = docs
      .filter((d) => d.contact_id === id)
      .map((d) => ({ d, t: docTotals(d), pay: docPayState(d, movements, today) }))
      .sort((a, b) => b.d.issue_date.localeCompare(a.d.issue_date))
    const income = myDocs.filter((x) => isIncomeDoc(x.d))
    const myExpenses = expenses
      .filter((e) => e.contact_id === id && isRealExpense(e))
      .map((e) => ({ e, t: expenseTotals(e), pay: expensePayState(e, movements, today) }))
      .sort((a, b) => b.e.date.localeCompare(a.e.date))
    const myProjects = projects.filter((p) => p.client_id === id)
    const billed = income.reduce((s, x) => s + x.t.baseEur, 0)
    const collected = income.reduce((s, x) => s + x.pay.paid * docRate(x.d), 0)
    const pending = income.filter((x) => ['pending', 'partial', 'overdue'].includes(x.pay.state)).reduce((s, x) => s + x.pay.pending * docRate(x.d), 0)
    const overdue = income.filter((x) => x.pay.state === 'overdue').length
    const spent = myExpenses.reduce((s, x) => s + x.t.baseEur, 0)
    const reserve = income.reduce((s, x) => s + docReserve(x.d, settings), 0)
    // Días medios de cobro
    const delays: number[] = []
    for (const x of income) {
      if (x.pay.state !== 'paid') continue
      const last = movements.filter((m) => m.invoice_id === x.d.id).sort((a, b) => b.date.localeCompare(a.date))[0]
      if (last) delays.push((new Date(last.date).getTime() - new Date(x.d.issue_date).getTime()) / 86400000)
    }
    const avgDays = delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null
    return { myDocs, income, myExpenses, myProjects, billed, collected, pending, overdue, spent, reserve, avgDays }
  }, [docs, expenses, projects, movements, id, today, settings])

  if (loading) return <PageSkeleton />
  if (!c)
    return (
      <EmptyState
        title="Contacto no encontrado"
        action={
          <Button onClick={() => nav('/contactos')} icon={<ArrowLeft className="size-4" />}>
            Volver a contactos
          </Button>
        }
      />
    )

  const regime = contactRegime(c)
  const contactFiles = files.filter((f) => f.entity_type === 'contact' && f.entity_id === c.id)
  const isClient = c.kind !== 'supplier'
  const isSupplier = c.kind !== 'client'
  const docLink = (d: { id: string }) => `/ventas/${d.id}`

  const remove = async () => {
    const linked = data.myDocs.length + data.myExpenses.length + data.myProjects.length
    if (
      !(await confirm({
        title: `¿Eliminar «${c.name}»?`,
        description: linked ? `Tiene ${linked} documentos, gastos o proyectos vinculados: se conservarán, pero sin contacto. Si solo quieres ocultarlo, márcalo como inactivo.` : 'Esta acción no se puede deshacer.',
        confirmLabel: 'Eliminar',
        danger: true,
      }))
    )
      return
    await cm.remove(c.id)
    nav('/contactos')
  }

  return (
    <div>
      <Link to="/contactos" className="mb-3 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-text">
        <ArrowLeft className="size-3.5" /> Contactos
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={c.name} className="size-12 text-[15px]" />
          <div className="min-w-0">
            <h1 className="truncate text-[24px] font-semibold tracking-tight">{c.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <span>{c.kind === 'supplier' ? 'Proveedor' : c.kind === 'both' ? 'Cliente y proveedor' : 'Cliente'}</span>
              <span className="text-faint">·</span>
              <span>
                {flag(c.country)} {countryName(c.country)}
              </span>
              <Badge tone={regime === 'national' ? 'neutral' : regime === 'export' ? 'warning' : 'info'} dot={false}>
                {REGIME_LABEL[regime]}
              </Badge>
              {c.active === false && <Badge>Inactivo</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isClient && (
            <Button variant="primary" icon={<FileText className="size-4" />} onClick={() => nav(`/ventas/nuevo?tipo=invoice&cliente=${c.id}`)}>
              Nueva factura
            </Button>
          )}
          <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
            Editar
          </Button>
          <Menu
            trigger={
              <Button size="icon" aria-label="Más acciones">
                <MoreHorizontal className="size-4" />
              </Button>
            }
            items={[
              ...(isClient
                ? [
                    { label: 'Nuevo presupuesto', icon: <FileSignature className="size-4" />, onSelect: () => nav(`/ventas/nuevo?tipo=quote&cliente=${c.id}`) },
                    { label: 'Nuevo proyecto', icon: <Plus className="size-4" />, onSelect: () => nav(`/proyectos?nuevo=1&cliente=${c.id}`) },
                  ]
                : []),
              ...(isSupplier ? [{ label: 'Nuevo gasto', icon: <Receipt className="size-4" />, onSelect: () => nav(`/gastos?nuevo=1&proveedor=${c.id}`) }] : []),
              { label: c.active === false ? 'Marcar como activo' : 'Marcar como inactivo', onSelect: () => cm.update(c.id, { active: c.active === false }), separator: true },
              { label: 'Eliminar contacto', danger: true, onSelect: remove },
            ]}
          />
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isClient ? (
          <>
            <Stat label="Facturado (base)" value={money(data.billed)} hint={`${data.income.filter((x) => !['draft', 'cancelled'].includes(x.d.status)).length} documentos`} />
            <Stat label="Cobrado" value={money(data.collected)} hint={data.avgDays != null ? `Cobra en ~${data.avgDays} días` : undefined} />
            <Stat label="Pendiente de cobro" value={money(data.pending)} tone={data.overdue ? 'danger' : data.pending ? 'warning' : undefined} hint={data.overdue ? `${data.overdue} vencidas` : undefined} />
            {regime === 'export' ? (
              <Stat label={`Reserva ${settings.taxes.foreign_reserve_rate} % (130)`} value={money(data.reserve)} tone="warning" hint="Sin retención en origen" />
            ) : (
              <Stat label="Proyectos" value={data.myProjects.length} hint={`${data.myProjects.filter((p) => !p.archived).length} activos`} />
            )}
          </>
        ) : (
          <>
            <Stat label="Gastado (base)" value={money(data.spent)} hint={`${data.myExpenses.length} gastos`} />
            <Stat label="Pendiente de pago" value={money(data.myExpenses.reduce((s, x) => s + (x.pay.pending > 0.01 ? x.pay.pending * Number(x.e.exchange_rate || 1) : 0), 0))} />
            <Stat label="IVA soportado" value={money(data.myExpenses.reduce((s, x) => s + x.t.deductibleVatEur, 0))} />
            <Stat label="Último gasto" value={data.myExpenses[0] ? fmtShort(data.myExpenses[0].e.date) : '—'} />
          </>
        )}
      </div>

      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'summary', label: 'Resumen' },
          ...(isClient ? [{ value: 'projects' as Tab, label: 'Proyectos', count: data.myProjects.length }] : []),
          ...(isClient || data.myDocs.length ? [{ value: 'docs' as Tab, label: 'Ventas', count: data.myDocs.length }] : []),
          ...(isSupplier || data.myExpenses.length ? [{ value: 'expenses' as Tab, label: 'Gastos', count: data.myExpenses.length }] : []),
        ]}
      />

      {tab === 'summary' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader title="Datos" />
            <dl className="space-y-3 px-4 pb-4 text-[13px]">
              <Info label="Razón social" value={c.legal_name} />
              <Info label={c.country === 'ES' ? 'NIF / CIF' : 'Tax ID'} value={c.tax_id} mono />
              {c.vat_number && <Info label="NIF-IVA" value={c.vat_number} mono />}
              <Info label="Persona de contacto" value={c.contact_person} />
              {c.email && (
                <Info
                  label="Email"
                  value={
                    <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1.5 text-accent hover:underline">
                      <Mail className="size-3.5" /> {c.email}
                    </a>
                  }
                />
              )}
              {c.phone && (
                <Info
                  label="Teléfono"
                  value={
                    <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1.5 hover:underline">
                      <Phone className="size-3.5" /> {c.phone}
                    </a>
                  }
                />
              )}
              {c.website && (
                <Info
                  label="Web"
                  value={
                    <a href={c.website.startsWith('http') ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-accent hover:underline">
                      <Globe className="size-3.5" /> {c.website.replace(/^https?:\/\//, '')}
                    </a>
                  }
                />
              )}
              <Info label="Dirección" value={[c.address, [c.postal_code, c.city].filter(Boolean).join(' '), c.province].filter(Boolean).join(', ') || null} />
              <Info label="IBAN" value={c.iban} mono />
              {c.tags.length > 0 && (
                <Info
                  label="Etiquetas"
                  value={
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <Badge key={t} dot={false}>
                          {t}
                        </Badge>
                      ))}
                    </div>
                  }
                />
              )}
            </dl>
          </Card>
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <CardHeader title="Fiscalidad" />
              <div className="grid grid-cols-2 gap-4 px-4 pb-4 text-[13px] md:grid-cols-4">
                <Info label="Régimen" value={REGIME_LABEL[regime]} />
                <Info label="IVA" value={regime === 'national' ? `${settings.taxes.vat_default} %` : 'Sin IVA'} />
                <Info label="Retención IRPF" value={c.default_irpf != null ? pct(c.default_irpf, 2) : regime === 'national' && c.is_company ? `${settings.taxes.irpf_retention} % (auto)` : '0 %'} />
                <Info label="Moneda · idioma" value={`${c.currency} · ${c.language === 'en' ? 'Inglés' : 'Español'}`} />
                {c.payment_days != null && <Info label="Plazo de pago" value={`${c.payment_days} días`} />}
              </div>
              {regime === 'export' && (
                <p className="mx-4 mb-4 rounded-control bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-text">
                  Cliente sin retención en origen. En cada trimestre, el modelo 130 te pedirá el {settings.taxes.model130_rate} % del rendimiento neto que genere: aparta el {settings.taxes.foreign_reserve_rate} % de lo que cobres.
                </p>
              )}
              {regime === 'eu_reverse' && !c.vat_number && (
                <p className="mx-4 mb-4 rounded-control bg-danger-soft px-3 py-2 text-[12px] text-text">Falta el NIF-IVA intracomunitario: es obligatorio para facturar sin IVA y declararlo en el modelo 349.</p>
              )}
            </Card>
            {regime === 'export' && isClient && <ForeignTaxCard c={c} income={data.income} files={contactFiles} onPreview={setPreview} />}
            <ContactMail c={c} />
            {data.myDocs.length > 0 && (
              <Card className="overflow-hidden">
                <CardHeader title="Últimas ventas" action={<Button variant="ghost" size="sm" onClick={() => setTab('docs')}>Ver todas</Button>} />
                <DocsTable rows={data.myDocs.slice(0, 5)} onOpen={(d) => nav(docLink(d))} />
              </Card>
            )}
            {c.notes && (
              <Card>
                <CardHeader title="Notas" />
                <p className="whitespace-pre-wrap px-4 pb-4 text-[13px] leading-relaxed text-muted">{c.notes}</p>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === 'projects' && (
        <Card className="overflow-hidden">
          {data.myProjects.length ? (
            <Table>
              <thead>
                <tr>
                  <th>Proyecto</th>
                  <th>Estado</th>
                  <th>Progreso</th>
                  <th>Entrega</th>
                  <th className="num">Presupuesto</th>
                </tr>
              </thead>
              <tbody>
                {data.myProjects.map((p) => {
                  const its = items.filter((i) => i.project_id === p.id)
                  const { stage } = projectStage(p, its, idx)
                  const prog = projectProgress(its, projectWorkflow(p, idx), idx)
                  return (
                    <tr key={p.id} className={cn('cursor-pointer', p.archived && 'opacity-60')} onClick={() => nav(`/proyectos/${p.id}`)}>
                      <td className="font-medium">{p.name}</td>
                      <td>{stage && <Badge tone={toneOf(stage.color)}>{stage.name}</Badge>}</td>
                      <td className="w-48">
                        <div className="flex items-center gap-2">
                          <Progress value={prog} className="flex-1" />
                          <span className="tabular text-[12px] text-muted">{Math.round(prog * 100)} %</span>
                        </div>
                      </td>
                      <td className="text-muted">{p.due_date ? fmtShort(p.due_date) : '—'}</td>
                      <td className="num">{p.budget ? money(p.budget, p.currency) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </Table>
          ) : (
            <EmptyState
              title="Sin proyectos"
              action={
                <Button icon={<Plus className="size-4" />} onClick={() => nav(`/proyectos?nuevo=1&cliente=${c.id}`)}>
                  Nuevo proyecto
                </Button>
              }
            />
          )}
        </Card>
      )}

      {tab === 'docs' && (
        <Card className="overflow-hidden">
          {data.myDocs.length ? <DocsTable rows={data.myDocs} onOpen={(d) => nav(docLink(d))} /> : <EmptyState title="Sin documentos" />}
        </Card>
      )}

      {tab === 'expenses' && (
        <Card className="overflow-hidden">
          {data.myExpenses.length ? (
            <Table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Concepto</th>
                  <th>Estado</th>
                  <th className="num">Base</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.myExpenses.map(({ e, t, pay }) => (
                  <tr key={e.id} className="cursor-pointer" onClick={() => nav(`/gastos?ver=${e.id}`)}>
                    <td className="whitespace-nowrap text-muted">{fmtShort(e.date)}</td>
                    <td className="max-w-96 truncate">{e.concept || '—'}</td>
                    <td>
                      <Badge tone={EXPENSE_PAY_STATE[pay.state].tone}>{EXPENSE_PAY_STATE[pay.state].label}</Badge>
                    </td>
                    <td className="num">{money(t.base, e.currency)}</td>
                    <td className="num font-medium">{money(t.total, e.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <EmptyState
              title="Sin gastos"
              action={
                <Button icon={<Plus className="size-4" />} onClick={() => nav(`/gastos?nuevo=1&proveedor=${c.id}`)}>
                  Nuevo gasto
                </Button>
              }
            />
          )}
        </Card>
      )}

      <ContactFormModal open={editing} onOpenChange={setEditing} initial={c} />
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}

function Info({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wide text-faint">{label}</dt>
      <dd className={cn('mt-0.5 break-words', mono && 'mono', !value && 'text-faint')}>{value || '—'}</dd>
    </div>
  )
}

function DocsTable({ rows, onOpen }: { rows: { d: import('@/lib/types').SalesDoc; t: ReturnType<typeof docTotals>; pay: ReturnType<typeof docPayState> }[]; onOpen: (d: import('@/lib/types').SalesDoc) => void }) {
  return (
    <Table>
      <thead>
        <tr>
          <th>Fecha</th>
          <th>Número</th>
          <th>Tipo</th>
          <th>Estado</th>
          <th className="num">Base</th>
          <th className="num">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ d, t, pay }) => {
          const isQuote = d.doc_type === 'quote' || d.doc_type === 'proforma'
          const st = isQuote ? QUOTE_STATE[d.status] : PAY_STATE[pay.state]
          return (
            <tr key={d.id} className="cursor-pointer" onClick={() => onOpen(d)}>
              <td className="whitespace-nowrap text-muted">{fmtShort(d.issue_date)}</td>
              <td className="mono text-[12px]">{d.code ?? <span className="text-faint">Borrador</span>}</td>
              <td className="text-muted">{DOC_TYPE[d.doc_type].label}</td>
              <td>{st && <Badge tone={st.tone}>{st.label}</Badge>}</td>
              <td className="num">{money(t.base, d.currency)}</td>
              <td className="num font-medium">
                <Money value={t.total} currency={d.currency} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </Table>
  )
}
