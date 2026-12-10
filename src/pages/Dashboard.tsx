import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ArrowRight, Banknote, CalendarClock, Check, FolderKanban, Music2, Receipt, Sparkles, TrendingUp, UserPlus, Wallet } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { useFinance, useWorkflowIndex } from '@/hooks/useDomain'
import { useSettings } from '@/hooks/useSettings'
import { capFirst, cn, daysUntil, fmtDate, fmtShort, money, num, relativeDue, round2, todayISO } from '@/lib/format'
import { itemStage, projectProgress, projectStage, projectWorkflow } from '@/lib/projects'
import { currentQuarter, docPayState, isIncomeDoc, model130, model303, monthlySeries, nextDeadline, noWithholdingReserve, periodSummary, quarterRange, withholdingModel, type Quarter } from '@/lib/tax'
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, IconTile, PageSkeleton, Progress, toneOf, type Tone } from '@/components/ui'
import { ColumnChart } from '@/components/charts/ColumnChart'

function greeting() {
  const h = new Date().getHours()
  return h < 6 ? 'Buenas noches' : h < 14 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches'
}

export default function Dashboard() {
  const nav = useNavigate()
  const today = todayISO()
  const { ctx, loading } = useFinance()
  const { settings } = useSettings()
  const { idx } = useWorkflowIndex()
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: accounts } = useRows('accounts')
  const { rows: activity } = useRows('activity')
  const year = Number(today.slice(0, 4))
  const curMonth = Number(today.slice(5, 7)) - 1

  const d = useMemo(() => {
    const yr: [string, string] = [`${year}-01-01`, `${year}-12-31`]
    const sum = periodSummary(ctx, yr)
    const prev = periodSummary(ctx, [`${year - 1}-01-01`, `${year - 1}-${today.slice(5)}`])
    const series = monthlySeries(ctx, year)

    // Impuestos del próximo plazo
    const dl = nextDeadline(today)
    const tq = dl?.q ? { year: dl.year, q: dl.q } : currentQuarter()
    const m303 = model303(ctx, tq.year, tq.q as Quarter)
    const m130 = model130(ctx, tq.year, tq.q as Quarter)
    const ret = withholdingModel(ctx, tq.year, tq.q as Quarter, '111').retenciones + withholdingModel(ctx, tq.year, tq.q as Quarter, '115').retenciones
    const taxDue = round2(Math.max(0, m303.resultadoFinal) + m130.aIngresar + ret)
    const reserve = noWithholdingReserve(ctx, quarterRange(tq.year, tq.q as Quarter))

    // Tesorería
    const balance = accounts
      .filter((a) => !a.archived)
      .reduce((s, a) => s + Number(a.initial_balance || 0) + ctx.movements.filter((m) => m.account_id === a.id && m.date >= a.initial_date).reduce((x, m) => x + Number(m.amount), 0), 0)

    // Cobros pendientes
    const receivables = ctx.docs
      .filter(isIncomeDoc)
      .map((doc) => ({ doc, pay: docPayState(doc, ctx.movements, today), c: ctx.contacts.find((c) => c.id === doc.contact_id) }))
      .filter((x) => ['pending', 'partial', 'overdue'].includes(x.pay.state))
      .sort((a, b) => (a.doc.due_date ?? a.doc.issue_date).localeCompare(b.doc.due_date ?? b.doc.issue_date))
    const receivableTotal = receivables.reduce((s, x) => s + x.pay.pending * Number(x.doc.exchange_rate || 1), 0)

    return { sum, prev, series, dl, tq, m303, m130, ret, taxDue, reserve, balance: round2(balance), receivables, receivableTotal }
  }, [ctx, year, today, accounts])

  const deliveries = useMemo(() => {
    const active = new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p]))
    const list: { id: string; title: string; sub: string; date: string; href: string; kind: 'item' | 'project' }[] = []
    // Lo que está en la última etapa abierta (En revisión) ya lo has entregado: si la fecha pasó, no es un retraso tuyo.
    const open = idx.stages.filter((s) => !s.is_done)
    const waiting = open.length > 1 ? open[open.length - 1].id : null
    const waitingLate = (stageId: string | undefined, date: string) => !!waiting && stageId === waiting && (daysUntil(date) ?? 0) < 0
    for (const it of items) {
      const p = active.get(it.project_id)
      const st = itemStage(it, idx)
      if (!p || !it.due_date || st?.is_done || waitingLate(st?.id, it.due_date)) continue
      list.push({ id: it.id, title: it.title, sub: p.name, date: it.due_date, href: `/proyectos/${p.id}?cue=${it.id}`, kind: 'item' })
    }
    for (const p of active.values()) {
      if (!p.due_date) continue
      const its = items.filter((i) => i.project_id === p.id)
      const st = projectStage(p, its, idx).stage
      if (st?.is_done || waitingLate(st?.id, p.due_date)) continue
      list.push({ id: p.id, title: p.name, sub: 'Entrega del proyecto', date: p.due_date, href: `/proyectos/${p.id}`, kind: 'project' })
    }
    return list.filter((x) => (daysUntil(x.date) ?? 99) <= 21).sort((a, b) => a.date.localeCompare(b.date))
  }, [projects, items, idx])

  const activeProjects = useMemo(
    () =>
      projects
        .filter((p) => !p.archived)
        .map((p) => {
          const its = items.filter((i) => i.project_id === p.id)
          return { p, its, stage: projectStage(p, its, idx).stage, progress: projectProgress(its, projectWorkflow(p, idx), idx) }
        })
        .filter((x) => !x.stage?.is_done)
        .sort((a, b) => (a.p.due_date ?? '9999').localeCompare(b.p.due_date ?? '9999'))
        .slice(0, 6),
    [projects, items, idx],
  )

  if (loading) return <PageSkeleton />

  const firstName = settings.profile.name.split(' ')[0]
  const isEmpty = !projects.length && !ctx.docs.length && !ctx.expenses.length
  const goal = settings.goals.yearly_income
  const growth = d.prev.ingresos > 0 ? ((d.sum.ingresos - d.prev.ingresos) / d.prev.ingresos) * 100 : null
  const margin = d.sum.ingresos > 0 ? (d.sum.beneficio / d.sum.ingresos) * 100 : null
  const reserveNow = d.reserve.reserve
  const available = round2(d.balance - d.taxDue)
  const dlDays = d.dl ? (daysUntil(d.dl.date) ?? 0) : null

  const chartData = d.series.map((m, i) => ({
    label: format(new Date(year, i, 1), 'MMM', { locale: es }).replace('.', ''),
    full: format(new Date(year, i, 1), 'MMMM yyyy', { locale: es }),
    values: { ingresos: m.ingresos, gastos: m.gastos },
    extra: (
      <span className="flex justify-between gap-4">
        <span className="text-muted">Beneficio</span>
        <span className="amount font-semibold">{money(m.ingresos - m.gastos)}</span>
      </span>
    ),
  }))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">{capFirst(format(new Date(), "EEEE, d 'de' MMMM", { locale: es }))}</div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight">
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
        </div>
        {deliveries.length > 0 && (
          <p className="text-[13px] text-muted">
            {deliveries.filter((x) => (daysUntil(x.date) ?? 99) <= 7).length
              ? `${deliveries.filter((x) => (daysUntil(x.date) ?? 99) <= 7).length} entregas en los próximos 7 días`
              : `${deliveries.length} entregas en las próximas 3 semanas`}
          </p>
        )}
      </div>

      {isEmpty && (
        <Card className="p-6">
          <div className="flex flex-wrap items-start gap-5">
            <span className="inline-flex size-11 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Sparkles className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-semibold">Bienvenido a scorentia.</h2>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
                Tus proyectos, cues, versiones, facturas e impuestos en un solo sitio. Empieza por aquí — o carga datos de ejemplo desde Ajustes para explorar con calma.
              </p>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { icon: <Check className="size-4" />, label: 'Completa tu perfil fiscal', to: '/ajustes', done: !!settings.profile.tax_id },
                  { icon: <UserPlus className="size-4" />, label: 'Añade tu primer cliente', to: '/contactos?nuevo=1', done: ctx.contacts.length > 0 },
                  { icon: <FolderKanban className="size-4" />, label: 'Crea un proyecto', to: '/proyectos?nuevo=1', done: projects.length > 0 },
                  { icon: <Wallet className="size-4" />, label: 'Añade tu cuenta bancaria', to: '/tesoreria', done: accounts.length > 0 },
                ].map((s) => (
                  <Link key={s.label} to={s.to} className={cn('flex items-center gap-2.5 rounded-btn border border-border-soft px-3 py-2.5 text-[13px] transition-colors hover:bg-hover', s.done && 'text-faint line-through')}>
                    <span className={cn('text-muted', s.done && 'text-success')}>{s.done ? <Check className="size-4" /> : s.icon}</span>
                    {s.label}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label={`Ingresos ${year}`}
          value={money(d.sum.ingresos, 'EUR', { decimals: 0 })}
          hint={
            goal ? (
              <span className="block">
                <Progress value={d.sum.ingresos / goal} className="mb-1 mt-1.5" />
                {num((d.sum.ingresos / goal) * 100, 0)} % del objetivo de {money(goal, 'EUR', { decimals: 0 })}
              </span>
            ) : growth != null ? (
              <span className={growth >= 0 ? 'text-success' : 'text-danger'}>
                {growth >= 0 ? '+' : ''}
                {num(growth, 0)} % vs. mismo periodo {year - 1}
              </span>
            ) : (
              'Base imponible, sin IVA'
            )
          }
          onClick={() => nav('/facturas')}
          icon={<Banknote />}
        />
        <Tile icon={<Receipt />} iconTone="info" label={`Gastos ${year}`} value={money(d.sum.gastos, 'EUR', { decimals: 0 })} hint="Deducibles, incluida amortización" onClick={() => nav('/gastos')} />
        <Tile icon={<TrendingUp />} iconTone="success" label="Beneficio neto" value={money(d.sum.beneficio, 'EUR', { decimals: 0 })} hint={margin != null ? `Margen del ${num(margin, 0)} %` : 'Antes de IRPF'} />
        <Tile
          label="Disponible tras impuestos"
          value={accounts.length ? money(available, 'EUR', { decimals: 0 }) : '—'}
          hint={accounts.length ? `Saldo ${money(d.balance, 'EUR', { decimals: 0 })} − impuestos ${money(d.taxDue, 'EUR', { decimals: 0 })}` : 'Añade tus cuentas en Tesorería'}
          tone={accounts.length && available < 0 ? 'danger' : undefined}
          onClick={() => nav('/tesoreria')}
          icon={<Wallet />}
          iconTone="neutral"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Ingresos y gastos" subtitle={`${year} · por mes, sin IVA`} />
          <div className="px-4 pb-4">
            <ColumnChart
              data={chartData}
              highlight={curMonth}
              ariaLabel={`Ingresos y gastos por mes de ${year}`}
              series={[
                { key: 'ingresos', label: 'Ingresos', color: 'var(--chart-1)' },
                { key: 'gastos', label: 'Gastos', color: 'var(--chart-2)' },
              ]}
            />
          </div>
        </Card>

        <Card className="flex flex-col">
          <CardHeader
            title="Próximos impuestos"
            subtitle={d.dl ? `${d.dl.period} · hasta el ${fmtDate(d.dl.date, "d 'de' MMMM")}` : undefined}
            action={
              dlDays != null && (
                <Badge tone={dlDays <= 10 ? 'warning' : 'neutral'}>
                  <CalendarClock className="size-3" /> {dlDays === 0 ? 'hoy' : `${dlDays} días`}
                </Badge>
              )
            }
          />
          <div className="flex-1 space-y-2.5 px-4 text-[13px]">
            <Line label="IVA · 303" value={d.m303.resultadoFinal} note={d.m303.resultadoFinal < 0 ? 'a compensar' : undefined} />
            <Line label="IRPF · 130" value={d.m130.aIngresar} />
            {d.ret > 0 && <Line label="Retenciones · 111/115" value={d.ret} />}
            <div className="flex items-baseline justify-between border-t border-border-soft pt-2.5 font-semibold">
              <span>Total estimado</span>
              <span className="amount text-[18px]">{money(d.taxDue)}</span>
            </div>
            {reserveNow > 0 && (
              <div className="rounded-control bg-warning-soft px-3 py-2 text-[12px] leading-relaxed">
                <span className="font-medium text-text">Aparta {money(reserveNow)}</span>
                <span className="text-muted">
                  {' '}
                  — el {settings.taxes.foreign_reserve_rate} % de {money(d.reserve.base, 'EUR', { decimals: 0 })} facturados sin retención este trimestre (EE. UU. y otros).
                </span>
              </div>
            )}
          </div>
          <div className="p-4 pt-3">
            <Button variant="subtle" className="w-full justify-center" onClick={() => nav('/impuestos')}>
              Ver modelos <ArrowRight className="size-4" />
            </Button>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader title="Próximas entregas" subtitle="Cues y proyectos con fecha en las próximas 3 semanas" action={<Button variant="ghost" size="sm" onClick={() => nav('/calendario')}>Calendario</Button>} />
          {deliveries.length ? (
            <ul className="divide-y divide-border-soft border-t border-border-soft">
              {deliveries.slice(0, 7).map((x) => {
                const days = daysUntil(x.date) ?? 0
                return (
                  <li key={x.kind + x.id}>
                    <Link to={x.href} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-hover">
                      <span className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-full', x.kind === 'item' ? 'bg-raised text-muted' : 'bg-accent-soft text-accent')}>
                        {x.kind === 'item' ? <Music2 className="size-3.5" /> : <FolderKanban className="size-3.5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium">{x.title}</div>
                        <div className="truncate text-[12px] text-faint">{x.sub}</div>
                      </div>
                      <span className={cn('whitespace-nowrap text-[12px]', days < 0 ? 'text-danger' : days <= 2 ? 'text-warning' : 'text-muted')}>{relativeDue(x.date)}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState className="py-8" title="Nada urgente" description="No hay entregas con fecha en las próximas semanas." />
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader
            title="Pendiente de cobro"
            subtitle={d.receivables.length ? `${money(d.receivableTotal)} en ${d.receivables.length} documentos` : undefined}
            action={<Button variant="ghost" size="sm" onClick={() => nav('/facturas')}>Ingresos</Button>}
          />
          {d.receivables.length ? (
            <ul className="divide-y divide-border-soft border-t border-border-soft">
              {d.receivables.slice(0, 7).map(({ doc, pay, c }) => (
                <li key={doc.id}>
                  <Link to={doc.doc_type === 'royalty' ? `/facturas?ver=${doc.id}` : `/ventas/${doc.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-hover">
                    <Avatar name={c?.name ?? '?'} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{c?.name ?? 'Sin cliente'}</div>
                      <div className="truncate text-[12px] text-faint">
                        <span className="mono">{doc.code}</span> · {doc.due_date ? `vence ${fmtShort(doc.due_date)}` : `emitida ${fmtShort(doc.issue_date)}`}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="amount text-[13px] font-medium">{money(pay.pending, doc.currency)}</div>
                      {pay.state === 'overdue' && <div className="text-[11px] text-danger">Vencida</div>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState className="py-8" title="Todo cobrado" description="No tienes facturas pendientes de cobro." />
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader title="Proyectos en curso" action={<Button variant="ghost" size="sm" onClick={() => nav('/proyectos')}>Ver tablero</Button>} />
          {activeProjects.length ? (
            <ul className="divide-y divide-border-soft border-t border-border-soft">
              {activeProjects.map(({ p, its, stage, progress }) => (
                <li key={p.id}>
                  <Link to={`/proyectos/${p.id}`} className="block px-4 py-3 transition-colors hover:bg-hover">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-[13px] font-medium">{p.name}</span>
                      {stage && <Badge tone={toneOf(stage.color)}>{stage.name}</Badge>}
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <Progress value={progress} className="flex-1" />
                      <span className="tabular text-[11px] text-faint">
                        {its.length} {its.length === 1 ? 'cue' : 'cues'}
                        {p.due_date ? ` · ${fmtShort(p.due_date)}` : ''}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              className="py-8"
              title="Sin proyectos activos"
              action={
                <Button size="sm" onClick={() => nav('/proyectos?nuevo=1')}>
                  Nuevo proyecto
                </Button>
              }
            />
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Actividad reciente" />
          {activity.length ? (
            <ul className="divide-y divide-border-soft border-t border-border-soft">
              {[...activity]
                .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
                .slice(0, 8)
                .map((a) => {
                  const p = projects.find((x) => x.id === a.project_id)
                  return (
                    <li key={a.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                      <div className="min-w-0 flex-1 text-[13px]">
                        <span>{a.message}</span>
                        {p && (
                          <Link to={`/proyectos/${p.id}`} className="ml-1 text-faint hover:text-text">
                            · {p.name}
                          </Link>
                        )}
                      </div>
                      <span className="whitespace-nowrap text-[11px] text-faint">{a.created_at ? fmtShort(a.created_at.slice(0, 10)) : ''}</span>
                    </li>
                  )
                })}
            </ul>
          ) : (
            <EmptyState className="py-8" title="Sin actividad todavía" />
          )}
        </Card>
      </div>
    </div>
  )
}

function Tile({ label, value, hint, onClick, tone, icon, iconTone = 'accent' }: { label: string; value: string; hint?: React.ReactNode; onClick?: () => void; tone?: 'danger'; icon?: React.ReactNode; iconTone?: Tone }) {
  const Comp = onClick ? 'button' : 'div'
  return (
    <Comp onClick={onClick} className={cn('card p-4 text-left', onClick && 'transition-colors hover:border-border')}>
      <div className="flex items-center gap-2.5">
        {icon && <IconTile icon={icon} tone={iconTone} size="sm" />}
        <div className="text-[12px] text-muted">{label}</div>
      </div>
      <div className={cn('mt-1 text-[26px] font-semibold tracking-tight', tone === 'danger' && 'text-danger')}>{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-faint">{hint}</div>}
    </Comp>
  )
}

function Line({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className={cn('amount', value < 0 && 'text-success')}>
        {money(value)}
        {note && <span className="ml-1 text-[11px] text-faint">{note}</span>}
      </span>
    </div>
  )
}
