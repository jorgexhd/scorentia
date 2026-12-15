import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { addDays, addMonths, endOfMonth, format, startOfMonth, startOfWeek } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarDays, ChevronLeft, ChevronRight, FileText, FolderKanban, Landmark, Music2, Receipt } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { useFinance, useWorkflowIndex } from '@/hooks/useDomain'
import { capFirst, cn, isoDate, money, todayISO } from '@/lib/format'
import { projectStage } from '@/lib/projects'
import { contactMeta, w8benExpiry } from '@/lib/catalog'
import { docPayState, expensePayState, isIncomeDoc, isRealExpense, taxDeadlines } from '@/lib/tax'
import { Button, Card, PageHeader, PageSkeleton } from '@/components/ui'

type Kind = 'cue' | 'project' | 'invoice' | 'expense' | 'tax'

interface Ev {
  id: string
  kind: Kind
  date: string
  title: string
  sub?: string
  href: string
  overdue?: boolean
}

const KIND: Record<Kind, { label: string; icon: typeof Music2; cls: string }> = {
  cue: { label: 'Entregados', icon: Music2, cls: 'bg-accent-soft text-text' },
  project: { label: 'Proyectos', icon: FolderKanban, cls: 'bg-accent text-on-accent' },
  invoice: { label: 'Cobros', icon: FileText, cls: 'bg-success-soft text-text' },
  expense: { label: 'Pagos', icon: Receipt, cls: 'bg-raised text-text' },
  tax: { label: 'Impuestos', icon: Landmark, cls: 'bg-warning-soft text-text' },
}

const WEEKDAYS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom']

export default function Calendar() {
  const today = todayISO()
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [hidden, setHidden] = useState<Set<Kind>>(() => new Set())
  const [selected, setSelected] = useState<string | null>(today)
  const { rows: projects, loading } = useRows('projects')
  const { rows: items } = useRows('items')
  const { ctx } = useFinance()
  const { idx } = useWorkflowIndex()

  const events = useMemo(() => {
    const list: Ev[] = []
    const active = new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p]))
    // Cues y canciones: el día en que los entregaste (la fecha límite es la del proyecto)
    for (const it of items) {
      const p = active.get(it.project_id)
      if (!p || !it.due_date) continue
      list.push({ id: it.id, kind: 'cue', date: it.due_date, title: it.title, sub: `${p.name} · entregado`, href: `/proyectos/${p.id}?cue=${it.id}` })
    }
    for (const p of active.values()) {
      if (!p.due_date) continue
      const done = projectStage(p, items.filter((i) => i.project_id === p.id), idx).stage?.is_done
      list.push({ id: p.id, kind: 'project', date: p.due_date, title: p.name, sub: 'Entrega final', href: `/proyectos/${p.id}`, overdue: !done && p.due_date < today })
    }
    for (const d of ctx.docs.filter(isIncomeDoc)) {
      const pay = docPayState(d, ctx.movements, today)
      if (!['pending', 'partial', 'overdue'].includes(pay.state) || !d.due_date) continue
      const c = ctx.contacts.find((x) => x.id === d.contact_id)
      list.push({ id: d.id, kind: 'invoice', date: d.due_date, title: `${c?.name ?? 'Cobro'} · ${money(pay.pending, d.currency, { decimals: 0 })}`, sub: d.code ?? undefined, href: `/ventas/${d.id}`, overdue: pay.state === 'overdue' })
    }
    for (const e of ctx.expenses.filter(isRealExpense)) {
      const pay = expensePayState(e, ctx.movements, today)
      if (pay.pending <= 0.01 || !e.due_date) continue
      list.push({ id: e.id, kind: 'expense', date: e.due_date, title: `${e.concept || 'Pago'} · ${money(pay.pending, e.currency, { decimals: 0 })}`, href: `/gastos?ver=${e.id}`, overdue: e.due_date < today })
    }
    // Recurrentes: próximas ocurrencias
    for (const t of ctx.expenses.filter((e) => e.recurrence?.active)) {
      const next = t.recurrence!.next
      if (next) list.push({ id: `${t.id}-rec`, kind: 'expense', date: next, title: `${t.concept} (recurrente)`, href: `/gastos?ver=${t.id}` })
    }
    const y = month.getFullYear()
    for (const dl of [...taxDeadlines(y - 1), ...taxDeadlines(y)]) {
      const key = dl.q ? `303-${dl.year}-${dl.q}` : dl.models.includes('347') ? `347-${dl.year}` : null
      list.push({ id: dl.date + dl.title, kind: 'tax', date: dl.date, title: `Modelos ${dl.models.slice(0, 4).join(', ')}${dl.models.length > 4 ? '…' : ''}`, sub: `${dl.title} · ${dl.period}`, href: '/impuestos', overdue: !!key && !ctx.settings.filings[key] && dl.date < today && dl.date > `${y - 1}-06-01` })
    }
    for (const c of ctx.contacts) {
      const until = w8benExpiry(contactMeta(c).w8ben_signed)
      if (until) list.push({ id: `w8ben-${c.id}`, kind: 'tax', date: until, title: `Caduca el W-8BEN de ${c.name}`, sub: 'Fírmalo de nuevo antes de esta fecha', href: `/contactos/${c.id}`, overdue: until < today })
    }
    return list
  }, [projects, items, ctx, idx, today, month])

  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>()
    for (const e of events) {
      if (hidden.has(e.kind)) continue
      const arr = m.get(e.date) ?? []
      arr.push(e)
      m.set(e.date, arr)
    }
    const order: Kind[] = ['tax', 'project', 'cue', 'invoice', 'expense']
    for (const arr of m.values()) arr.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    return m
  }, [events, hidden])

  if (loading) return <PageSkeleton />

  const gridStart = startOfWeek(startOfMonth(month), { weekStartsOn: 1 })
  const gridEnd = endOfMonth(month)
  const days: Date[] = []
  for (let d = gridStart; d <= gridEnd || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d)
  const monthKey = format(month, 'yyyy-MM')
  const selEvents = selected ? (byDay.get(selected) ?? []) : []
  const monthEvents = [...byDay.entries()].filter(([k]) => k.startsWith(monthKey)).sort(([a], [b]) => a.localeCompare(b))

  const toggle = (k: Kind) =>
    setHidden((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  return (
    <div>
      <PageHeader icon={<CalendarDays />} tone="info"
        title="Calendario"
        subtitle="Entregas, cobros, pagos y plazos fiscales"
        actions={
          <div className="flex items-center gap-2">
            <Button size="icon" aria-label="Mes anterior" onClick={() => setMonth((m) => addMonths(m, -1))}>
              <ChevronLeft className="size-4" />
            </Button>
            <div className="w-36 text-center text-[14px] font-semibold">{capFirst(format(month, 'MMMM yyyy', { locale: es }))}</div>
            <Button size="icon" aria-label="Mes siguiente" onClick={() => setMonth((m) => addMonths(m, 1))}>
              <ChevronRight className="size-4" />
            </Button>
            <Button
              onClick={() => {
                setMonth(startOfMonth(new Date()))
                setSelected(today)
              }}
            >
              Hoy
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar tipos">
        {(Object.keys(KIND) as Kind[]).map((k) => {
          const K = KIND[k]
          const on = !hidden.has(k)
          return (
            <button
              key={k}
              onClick={() => toggle(k)}
              aria-pressed={on}
              className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] transition-colors', on ? 'border-border bg-panel text-text' : 'border-border-soft text-faint line-through')}
            >
              <K.icon className="size-3.5" /> {K.label}
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_300px]">
        <Card className="hidden overflow-hidden md:block">
          <div className="grid grid-cols-7 border-b border-border-soft">
            {WEEKDAYS.map((w) => (
              <div key={w} className="px-2 py-2 text-[11px] font-medium uppercase tracking-wide text-faint">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d, i) => {
              const key = isoDate(d)
              const inMonth = key.startsWith(monthKey)
              const evs = byDay.get(key) ?? []
              const isToday = key === today
              const isSel = key === selected
              return (
                <button
                  key={key}
                  onClick={() => setSelected(key)}
                  className={cn(
                    'flex min-h-[112px] min-w-0 flex-col justify-start border-b border-border-soft p-1.5 text-left transition-colors hover:bg-hover',
                    i % 7 !== 6 && 'border-r',
                    !inMonth && 'bg-canvas/40',
                    isSel && 'bg-accent-soft/50 hover:bg-accent-soft/60',
                  )}
                  aria-label={`${format(d, "d 'de' MMMM", { locale: es })}, ${evs.length} eventos`}
                >
                  <div className="mb-1 flex justify-end">
                    <span className={cn('inline-flex size-6 items-center justify-center rounded-full text-[12px] tabular', isToday ? 'bg-accent font-semibold text-on-accent' : inMonth ? 'text-muted' : 'text-faint/60')}>{d.getDate()}</span>
                  </div>
                  <div className="space-y-0.5">
                    {evs.slice(0, 3).map((e) => (
                      <div key={e.kind + e.id} className={cn('truncate rounded-[5px] px-1.5 py-0.5 text-[11px] leading-4', KIND[e.kind].cls, e.overdue && 'ring-1 ring-danger/60')} title={`${e.title}${e.sub ? ` — ${e.sub}` : ''}`}>
                        {e.title}
                      </div>
                    ))}
                    {evs.length > 3 && <div className="px-1.5 text-[11px] text-faint">+{evs.length - 3} más</div>}
                  </div>
                </button>
              )
            })}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="hidden overflow-hidden md:block">
            <div className="border-b border-border-soft px-4 py-3">
              <div className="text-[14px] font-semibold">{selected ? capFirst(format(new Date(`${selected}T12:00:00`), "EEEE, d 'de' MMMM", { locale: es })) : 'Selecciona un día'}</div>
              <div className="text-[12px] text-faint">{selEvents.length ? `${selEvents.length} eventos` : 'Sin eventos'}</div>
            </div>
            <EventList events={selEvents} />
          </Card>

          {/* Agenda en móvil */}
          <Card className="overflow-hidden md:hidden">
            {monthEvents.length ? (
              monthEvents.map(([day, evs]) => (
                <div key={day} className="border-b border-border-soft last:border-b-0">
                  <div className={cn('px-4 pt-3 text-[12px] font-medium first-letter:uppercase', day === today ? 'text-accent' : 'text-muted')}>{format(new Date(`${day}T12:00:00`), "EEEE d", { locale: es })}</div>
                  <EventList events={evs} />
                </div>
              ))
            ) : (
              <div className="px-4 py-8 text-center text-[13px] text-faint">Sin eventos este mes</div>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

function EventList({ events }: { events: Ev[] }) {
  if (!events.length) return null
  return (
    <ul className="py-1">
      {events.map((e) => {
        const K = KIND[e.kind]
        return (
          <li key={e.kind + e.id}>
            <Link to={e.href} className="flex items-start gap-3 px-4 py-2 transition-colors hover:bg-hover">
              <span className={cn('mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full', K.cls)}>
                <K.icon className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{e.title}</div>
                <div className="truncate text-[12px] text-faint">
                  {K.label.replace(/s$/, '')}
                  {e.sub ? ` · ${e.sub}` : ''}
                  {e.overdue && <span className="text-danger"> · vencido</span>}
                </div>
              </div>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
