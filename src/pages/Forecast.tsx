import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { AlertCircle, Building2, CalendarClock, Check, CheckCircle2, HandCoins, Info, Landmark, Lightbulb, PiggyBank, Plus, TrendingUp, Trash2, UserRound } from 'lucide-react'
import { useFinance } from '@/hooks/useDomain'
import { useSettings } from '@/hooks/useSettings'
import { buildAdvice, type Advice } from '@/lib/advice'
import { forecastYear, type PaymentStatus } from '@/lib/forecast'
import { reserveYear } from '@/lib/reserve'
import { ReserveCard } from '@/components/finance/ReserveCard'
import { FiledTag } from '@/components/finance/FilingCompare'
import { filingResult } from '@/lib/filings'
import { cn, fmtDate, money, num, todayISO } from '@/lib/format'
import { nextBaseChangeDate } from '@/lib/reta'
import { uid } from '@/lib/db'
import type { SettingsData, TaxDebt } from '@/lib/types'
import { AmountInput, Badge, Button, Card, CardHeader, Input, PageHeader, PageSkeleton, Segmented, Select, Stat, Table, type Tone } from '@/components/ui'

const STATUS: Record<PaymentStatus, { label: string; tone: Tone }> = {
  filed: { label: 'Presentado', tone: 'success' },
  overdue: { label: 'Fuera de plazo', tone: 'danger' },
  due: { label: 'Por presentar', tone: 'warning' },
  accruing: { label: 'En curso', tone: 'info' },
  estimated: { label: 'Previsto', tone: 'neutral' },
}

export default function Forecast() {
  const nav = useNavigate()
  const today = todayISO()
  const { ctx, loading } = useFinance()
  const { settings, save } = useSettings()
  const thisYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const [assumptions, setAssumptions] = useState<SettingsData['forecast']>(settings.forecast)
  const source = JSON.stringify(settings.forecast)
  useEffect(() => setAssumptions(JSON.parse(source)), [source])

  // Los supuestos se aplican al instante y se guardan al cabo de un momento.
  useEffect(() => {
    if (JSON.stringify(assumptions) === source) return
    const t = setTimeout(() => save({ forecast: assumptions }).catch(() => {}), 800)
    return () => clearTimeout(t)
  }, [assumptions]) // eslint-disable-line react-hooks/exhaustive-deps

  const liveCtx = useMemo(() => ({ ...ctx, settings: { ...ctx.settings, forecast: assumptions } }), [ctx, assumptions])
  const f = useMemo(() => forecastYear(liveCtx, year, today), [liveCtx, year, today])
  const advice = useMemo(() => buildAdvice(liveCtx, f), [liveCtx, f])
  const hucha = useMemo(() => reserveYear(liveCtx, year, today, f.quarters.map((q) => q.m130)), [liveCtx, year, today, f])

  if (loading) return <PageSkeleton />

  const r = f.renta
  const reta = f.reta
  const rentaFiled = settings.filings[`100-${year}`] ? filingResult('100', settings.filings[`100-${year}`]) : null
  const set = (p: Partial<SettingsData['forecast']>) => setAssumptions((a) => ({ ...a, ...p }))
  const basisText =
    f.method === 'registered'
      ? 'Solo lo registrado y los importes previstos que indiques.'
      : f.runRateBasis === 'last12'
        ? 'Para lo que queda de año se usa tu media mensual de los últimos 12 meses.'
        : f.runRateBasis === 'ytd'
          ? 'Para lo que queda de año se usa tu media mensual de este año.'
          : 'Aún no hay datos suficientes para calcular un ritmo: solo cuenta lo registrado.'

  return (
    <div>
      <PageHeader
        title="Previsión fiscal"
        icon={<TrendingUp />}
        subtitle={`Lo que te queda por pagar, tu renta ${year} y tu cuota de autónomos`}
        actions={
          <Select
            value={String(year)}
            onChange={(e) => setYear(Number(e.target.value))}
            options={[thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }))}
            className="w-28"
            aria-label="Año"
          />
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pendiente con Hacienda" value={money(f.pendingTotal)} hint={`Hasta la renta de junio ${year + 1}`} tone={f.pendingTotal ? 'warning' : undefined} icon={<Landmark />} iconTone="warning" />
        <Stat
          label="Ya generado · apártalo"
          value={money(f.accruedNow)}
          hint={hucha.balance > 0 ? (hucha.balance >= f.accruedNow ? `Cubierto: tienes ${money(hucha.balance)} en la hucha` : `En la hucha ${money(hucha.balance)} · faltan ${money(f.accruedNow - hucha.balance)}`) : 'Lo que deberías tener reservado hoy'}
          tone={hucha.balance > 0 ? (hucha.balance >= f.accruedNow ? 'success' : 'warning') : undefined}
          icon={<PiggyBank />}
        />
        <Stat
          icon={<HandCoins />}
          iconTone={r.resultado >= 0 ? 'warning' : 'success'}
          label={`Renta ${year} prevista`}
          value={money(Math.abs(r.resultado))}
          hint={r.resultado >= 0 ? 'A pagar en junio' : 'A devolver'}
          tone={r.resultado >= 0 ? 'warning' : 'success'}
        />
        <Stat
          icon={<UserRound />}
          iconTone="info"
          label="Cuota de autónomos recomendada"
          value={`${money(reta.recommendedQuota)}/mes`}
          hint={`Tramo ${reta.bracket.n} · tabla ${reta.bracket.table}`}
          tone={reta.regularization > 50 ? 'warning' : undefined}
        />
      </div>

      <div className="mb-5">
        <ReserveCard data={hucha} year={year} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0 space-y-5">
          <Card className="overflow-hidden">
            <CardHeader title={<span className="flex items-center gap-2"><CalendarClock className="size-4 text-faint" /> Calendario de pagos</span>} subtitle="Importes estimados con lo registrado y tu ritmo actual" />
            <Table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Concepto</th>
                  <th>Estado</th>
                  <th className="num">Importe</th>
                </tr>
              </thead>
              <tbody>
                {f.payments.map((p) => (
                  <tr key={p.key} className={cn(p.status === 'filed' && 'opacity-60')}>
                    <td className="whitespace-nowrap text-muted">{p.date ? fmtDate(p.date, 'd MMM yyyy') : 'Sin fecha'}</td>
                    <td className="min-w-0">
                      <div className="font-medium">{p.title}</div>
                      <div className="text-[12px] text-faint">{p.detail}</div>
                    </td>
                    <td>
                      <Badge tone={STATUS[p.status].tone}>{p.models.includes('Aplazamiento') && p.status === 'due' ? 'Por pagar' : STATUS[p.status].label}</Badge>
                    </td>
                    <td className={cn('num font-medium', p.amount < 0 && 'text-success')}>{p.amount < 0 ? `−${money(-p.amount)}` : money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="px-4 py-3 text-[12px] text-faint">
              Marca cada modelo como presentado en <button className="text-accent hover:underline" onClick={() => nav('/impuestos')}>Impuestos</button> para que deje de contar como pendiente.
            </p>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title={`Proyección de ${year}`} subtitle={basisText} />
            <Table>
              <thead>
                <tr>
                  <th>Trimestre</th>
                  <th className="num">Ingresos</th>
                  <th className="num">Gastos</th>
                  <th className="num">Rendimiento</th>
                  <th className="num">IVA</th>
                  <th className="num">130</th>
                </tr>
              </thead>
              <tbody>
                {f.quarters.map((q) => (
                  <tr key={q.q}>
                    <td>
                      <span className="flex items-center gap-2">
                        {q.q}T
                        {q.filed.by ? (
                          <FiledTag by={q.filed.by} title="Las cifras resaltadas salen del modelo presentado" />
                        ) : (
                          <span className="text-[11px] text-faint">{q.status === 'past' ? 'cerrado' : q.status === 'current' ? 'en curso' : 'previsto'}</span>
                        )}
                      </span>
                    </td>
                    <QCell value={q.totals.ingresos} mine={q.filed.mine.ingresos} filed={q.filed.totals} by={q.filed.by} />
                    <QCell value={q.totals.gastos} mine={q.filed.mine.gastos} filed={q.filed.totals} by={q.filed.by} muted />
                    <QCell value={q.totals.ingresos - q.totals.gastos} mine={q.filed.mine.ingresos - q.filed.mine.gastos} filed={q.filed.totals} by={q.filed.by} />
                    <QCell value={q.vatFinal} mine={q.filed.mine.vatFinal} filed={q.filed.vat} by={q.filed.by} signed />
                    <QCell value={q.m130} mine={q.filed.mine.m130} filed={q.filed.m130} by={q.filed.by} />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Año</td>
                  <td className="num">{money(f.projected.ingresos)}</td>
                  <td className="num">{money(f.projected.gastos)}</td>
                  <td className="num">{money(f.projected.ingresos - f.projected.gastos)}</td>
                  <td className="num">{money(f.quarters.reduce((s, q) => s + Math.max(0, q.vatFinal), 0))}</td>
                  <td className="num">{money(f.quarters.reduce((s, q) => s + q.m130, 0))}</td>
                </tr>
              </tfoot>
            </Table>
            {f.quarters.some((q) => q.filed.by) && (
              <p className="flex items-start gap-1.5 px-4 pt-3 text-[12px] text-faint">
                <Building2 className="mt-0.5 size-3.5 shrink-0 text-accent" />
                <span>
                  Las cifras resaltadas son las del modelo presentado (gestoría): mandan sobre tu estimación y son las que se usan para la renta. Debajo, en gris, tu cálculo cuando no coincide. Los ingresos y gastos salen del 130 acumulado, sin la provisión de difícil justificación.
                </span>
              </p>
            )}
            {f.usesQuotaFromSettings && <p className="px-4 pb-3 text-[12px] text-faint">Incluye tu cuota de autónomos de Ajustes como gasto, porque no hay gastos registrados en «Cuota de autónomos».</p>}
          </Card>

          <Card>
            <CardHeader title={`Renta ${year} prevista`} subtitle={`Con la proyección a 31 de diciembre · escala ${r.regionLabel}`} />
            {rentaFiled != null && (
              <div className="mx-4 mb-3 flex items-center gap-2 rounded-card bg-accent-soft/50 px-3 py-2 text-[13px]">
                <Building2 className="size-4 shrink-0 text-accent" />
                <span className="min-w-0 flex-1">
                  {settings.filings[`100-${year}`]?.by === 'self' ? 'Presentada por ti' : 'Presentada por la gestoría'}: <strong className="amount">{money(rentaFiled)}</strong> {rentaFiled >= 0 ? 'a pagar' : 'a devolver'}
                  {Math.abs(rentaFiled - r.resultado) > 0.01 && <span className="text-faint"> · tu estimación {money(r.resultado)}</span>}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-x-8 px-4 pb-4 md:grid-cols-2">
              <div>
                <Line label="Rendimiento de la actividad" value={r.actividad.rendimiento} />
                {r.actividad.reduccionInicio > 0 && <Line label="Reducción por inicio de actividad" value={-r.actividad.reduccionInicio} />}
                {r.actividad.reduccion > 0 && <Line label="Reducción por rentas bajas" value={-r.actividad.reduccion} />}
                {r.trabajo.ingresos > 0 && <Line label="Rendimiento neto del trabajo (nóminas)" value={r.trabajo.neto} />}
                {r.pension > 0 && <Line label="Plan de pensiones" value={-r.pension} />}
                <Line label="Base liquidable" value={r.baseLiquidable} strong />
                <Line label="Cuota estatal + autonómica" value={r.cuotaIntegra} />
                {r.dobleImposicion > 0 && <Line label="Doble imposición internacional" value={-r.dobleImposicion} />}
              </div>
              <div>
                <Line label="Cuota líquida" value={r.cuotaLiquida} />
                <Line label="Retenciones de clientes" value={-r.retencionesActividad} />
                {r.retencionesTrabajo > 0 && <Line label="Retenciones de nóminas" value={-r.retencionesTrabajo} />}
                <Line label="Pagos del 130 (hechos y previstos)" value={-r.pagos130} />
                <Line label={r.resultado >= 0 ? 'A pagar en junio' : 'A devolver'} value={r.resultado} strong />
                <div className="mt-2 flex gap-4 text-[12px] text-faint">
                  <span>Tipo medio {num(r.tipoMedio, 1)} %</span>
                  <span>Tipo marginal {num(r.tipoMarginal, 1)} %</span>
                </div>
              </div>
            </div>
          </Card>
        </div>

        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader title="Supuestos" subtitle="Ajusta la previsión a lo que esperas" />
            <div className="space-y-4 px-4 pb-4">
              <Segmented
                value={assumptions.method}
                onChange={(v) => set({ method: v })}
                options={[
                  { value: 'run_rate', label: 'Con mi ritmo actual' },
                  { value: 'registered', label: 'Solo lo registrado' },
                ]}
                size="sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <AmountInput label="Ingresos extra previstos" value={assumptions.extra_income} onChange={(n) => set({ extra_income: n })} />
                <AmountInput label="Gastos extra previstos" value={assumptions.extra_expenses} onChange={(n) => set({ extra_expenses: n })} />
              </div>
              <AmountInput label="Aportación a plan de pensiones este año" value={assumptions.pension} onChange={(n) => set({ pension: n })} />
              <p className="text-[12px] leading-relaxed text-faint">
                Los importes extra se reparten en lo que queda de año. Por ejemplo, un proyecto confirmado que cobrarás en noviembre.
              </p>
            </div>
          </Card>

          <DebtsCard settings={settings} save={save} today={today} />

          <Card>
            <CardHeader title="Cuota de autónomos" subtitle={reta.tableNote} action={<Button size="sm" variant="ghost" onClick={() => nav('/ajustes?s=impuestos')}>Ajustes</Button>} />
            <div className="space-y-3 px-4 pb-4 text-[13px]">
              <Line label="Rendimiento previsto + cuotas" value={reta.activityNet + reta.cuotas} />
              <Line label="Rendimiento computable (−7 %)" value={reta.computableYear} />
              <Line label={`Media mensual (${reta.months} meses)`} value={reta.computableMonthly} strong />
              <div className="rounded-md bg-raised/60 p-3">
                <div className="text-[12px] text-muted">
                  Tramo {reta.bracket.n} de la tabla {reta.bracket.table}: rendimientos entre {money(reta.bracket.from, 'EUR', { decimals: 0 })} y{' '}
                  {Number.isFinite(reta.bracket.to) ? money(reta.bracket.to, 'EUR', { decimals: 0 }) : 'más'} al mes
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span>
                    Base mínima <strong className="amount">{money(reta.bracket.min)}</strong>
                  </span>
                  <span>
                    Cuota mínima <strong className="amount">{money(reta.recommendedQuota)}</strong>
                  </span>
                </div>
              </div>
              {reta.currentBase ? (
                <>
                  <Line label="Tu base actual" value={reta.currentBase} />
                  <Line label="Tu cuota actual" value={reta.currentQuota ?? 0} />
                  <div className={cn('flex items-start gap-2 rounded-md p-3', reta.regularization > 50 ? 'bg-warning-soft' : reta.regularization < -50 ? 'bg-success-soft' : 'bg-raised/60')}>
                    {reta.regularization > 50 ? <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />}
                    <div className="text-[12px] leading-relaxed">
                      {reta.regularization > 50
                        ? `Regularización estimada: te reclamarán unos ${money(reta.regularization)}. Si subes la base a ${money(reta.bracket.min)}, el cambio tendría efecto el ${fmtDate(nextBaseChangeDate(today))}.`
                        : reta.regularization < -50
                          ? `Te devolverán unos ${money(-reta.regularization)} porque cotizas por encima de tu tramo.`
                          : 'Tu base está dentro de tu tramo: no se espera regularización.'}
                      {reta.flatMonths > 0 && ` ${reta.flatMonths} meses con tarifa plana no se regularizan.`}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-[12px] text-faint">Añade tu cuota o tu base actual en Ajustes → Impuestos para calcular la regularización.</p>
              )}
              <details className="group">
                <summary className="cursor-pointer select-none text-[12px] text-muted hover:text-text">Ver todos los tramos</summary>
                <Table compact className="mt-2">
                  <thead>
                    <tr>
                      <th>Tramo</th>
                      <th className="num">Rendimiento/mes</th>
                      <th className="num">Base mín.</th>
                      <th className="num">Cuota mín.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reta.brackets.map((b) => (
                      <tr key={`${b.table}-${b.n}`} className={cn(b === reta.bracket && 'bg-accent-soft/50 font-medium')}>
                        <td className="whitespace-nowrap">
                          {b.table === 'reducida' ? 'R' : 'G'}
                          {b.n}
                        </td>
                        <td className="num whitespace-nowrap text-muted">
                          {Number.isFinite(b.to) ? `≤ ${num(b.to, 0)}` : `> ${num(b.from, 0)}`}
                        </td>
                        <td className="num">{num(b.min)}</td>
                        <td className="num">{num((b.min * reta.rate) / 100)}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </details>
            </div>
          </Card>

          <Card>
            <CardHeader title="Cuánto apartar" />
            <div className="space-y-2 px-4 pb-4 text-[13px]">
              <Rule pct={f.reserveRates.noRetention} text="de cada cobro sin retención (EE. UU., UE…)" />
              <Rule pct={f.reserveRates.withRetention} text={`de cada cobro con retención del ${settings.taxes.irpf_retention} %`} />
              <Rule pct={settings.taxes.vat_default} text="el IVA que cobras: nunca es tuyo" />
              {f.monthlySaving > 0 && (
                <p className="pt-1 text-[12px] text-faint">
                  Para cubrir lo que aún no has generado, aparta unos <strong className="text-text">{money(f.monthlySaving)} al mes</strong> hasta junio de {year + 1}.
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>

      <div className="mt-6">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
          <Lightbulb className="size-4 text-accent" /> Recomendaciones
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {advice.map((a) => (
            <AdviceCard key={a.id} a={a} onLink={(to) => nav(to)} />
          ))}
        </div>
        <p className="mt-4 text-[12px] text-faint">
          Previsión orientativa con los datos registrados. No sustituye a tu gestoría: confírmale cualquier decisión antes de tomarla.{' '}
          <button className="text-accent hover:underline" onClick={() => nav('/asesor')}>
            Pregunta al asesor IA
          </button>
        </p>
      </div>
    </div>
  )
}

function DebtsCard({ settings, save, today }: { settings: SettingsData; save: (p: Partial<SettingsData>) => Promise<unknown>; today: string }) {
  const debts = [...(settings.debts ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<TaxDebt>({ id: '', concept: '', date: today, amount: 0, paid: false })
  const pending = debts.filter((d) => !d.paid)
  const total = pending.reduce((s, d) => s + (Number(d.amount) || 0), 0)
  const write = (list: TaxDebt[]) => save({ debts: list }).catch(() => {})
  const update = (id: string, p: Partial<TaxDebt>) => write(debts.map((d) => (d.id === id ? { ...d, ...p } : d)))
  function add() {
    if (!draft.amount || !draft.date) return
    write([...debts, { ...draft, id: uid(), concept: draft.concept.trim() || 'Plazo de aplazamiento' }])
    setDraft({ id: '', concept: draft.concept, date: draft.date, amount: 0, paid: false })
  }
  return (
    <Card>
      <CardHeader
        title="Aplazamientos y fraccionamientos"
        subtitle={pending.length ? `${pending.length} plazo${pending.length === 1 ? '' : 's'} pendiente${pending.length === 1 ? '' : 's'} · ${money(total)}` : 'Plazos con Hacienda que te quedan por pagar'}
        action={
          <Button size="sm" variant="ghost" onClick={() => setAdding((v) => !v)}>
            <Plus className="size-3.5" /> Añadir
          </Button>
        }
      />
      <div className="space-y-2 px-4 pb-4 text-[13px]">
        {debts.length === 0 && !adding && <p className="text-[12px] text-faint">Si aplazas un modelo, añade aquí cada plazo para que entre en lo que tienes que apartar.</p>}
        {debts.map((d) => (
          <div key={d.id} className={cn('group flex items-center gap-3', d.paid && 'text-faint')}>
            <button
              onClick={() => update(d.id, { paid: !d.paid })}
              className={cn('flex size-4.5 shrink-0 items-center justify-center rounded border', d.paid ? 'border-success bg-success text-white' : 'border-border hover:border-accent')}
              aria-label={d.paid ? 'Marcar como pendiente' : 'Marcar como pagado'}
              title={d.paid ? 'Pagado' : 'Marcar como pagado'}
            >
              {d.paid && <Check className="size-3" />}
            </button>
            <span className={cn('w-24 shrink-0 whitespace-nowrap tabular', !d.paid && d.date < today && 'text-danger')}>{fmtDate(d.date, 'd MMM yyyy')}</span>
            <span className={cn('min-w-0 flex-1 truncate', d.paid && 'line-through')}>{d.concept}</span>
            <span className="amount">{money(d.amount)}</span>
            <button className="text-faint opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => write(debts.filter((x) => x.id !== d.id))} aria-label="Eliminar plazo">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        {adding && (
          <div className="space-y-2 rounded-md bg-raised/60 p-3">
            <Input label="Concepto" value={draft.concept} onChange={(e) => setDraft({ ...draft, concept: e.target.value })} placeholder="p. ej. Fraccionamiento 130 1T 2026 · plazo 6/12" />
            <div className="grid grid-cols-2 gap-2">
              <Input label="Vencimiento" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
              <AmountInput label="Importe" value={draft.amount} onChange={(n) => setDraft({ ...draft, amount: n })} />
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" onClick={() => setAdding(false)}>
                Cerrar
              </Button>
              <Button size="sm" variant="primary" onClick={add} disabled={!draft.amount || !draft.date}>
                Añadir plazo
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

function Line({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 py-1 text-[13px]', strong && 'border-t border-border-soft pt-2 font-semibold')}>
      <span className={strong ? '' : 'text-muted'}>{label}</span>
      <span className={cn('amount', value < 0 && !strong && 'text-muted')}>{value < 0 ? `−${money(-value)}` : money(value)}</span>
    </div>
  )
}

function Rule({ pct, text }: { pct: number; text: string }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="amount w-14 shrink-0 text-right text-[18px] font-semibold">{Math.round(pct)} %</span>
      <span className="text-muted">{text}</span>
    </div>
  )
}

export function AdviceCard({ a, onLink }: { a: Advice; onLink?: (to: string) => void }) {
  const icon: Record<Advice['tone'], ReactNode> = {
    warning: <AlertCircle className="size-4 text-warning" />,
    info: <Info className="size-4 text-info" />,
    success: <CheckCircle2 className="size-4 text-success" />,
  }
  return (
    <div className="card flex gap-3 p-4">
      <span className="mt-0.5 shrink-0">{icon[a.tone]}</span>
      <div className="min-w-0 space-y-1">
        <div className="text-[13px] font-semibold">{a.title}</div>
        <p className="text-[13px] leading-relaxed text-muted">{a.body}</p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {a.saving ? <Badge tone="success">Ahorro aprox. {money(a.saving, 'EUR', { decimals: 0 })}</Badge> : null}
          {a.link && onLink && (
            <button className="text-[12px] font-medium text-accent hover:underline" onClick={() => onLink(a.link!.to)}>
              {a.link.label}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Celda de la proyección: resalta lo que sale del modelo presentado y deja tu cálculo debajo. */
function QCell({ value, mine, filed, by, muted, signed }: { value: number; mine: number; filed: boolean; by: 'gestoria' | 'self' | null; muted?: boolean; signed?: boolean }) {
  const differs = filed && Math.abs(value - mine) > 0.01
  return (
    <td className={cn('num', filed && 'bg-accent-soft/40', muted && !filed && 'text-muted', signed && value < 0 && 'text-success')} title={filed ? `${by === 'self' ? 'Presentado por ti' : 'Presentado por la gestoría'}${differs ? ` · tu cálculo ${money(mine)}` : ' · coincide con tu cálculo'}` : undefined}>
      <span className={cn(filed && 'font-semibold')}>{money(value)}</span>
      {differs && <span className="block text-[11px] font-normal text-faint">tú {money(mine)}</span>}
    </td>
  )
}
