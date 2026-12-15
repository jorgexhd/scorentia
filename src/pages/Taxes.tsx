import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { AlertCircle, ArrowRight, Building2, CalendarClock, Check, Copy, Info as InfoIcon, Landmark, Undo2, UserRound } from 'lucide-react'
import { useMutations, useRows } from '@/hooks/useData'
import { useFinance } from '@/hooks/useDomain'
import { useSettings } from '@/hooks/useSettings'
import { countryName, flag } from '@/lib/countries'
import { cn, daysUntil, fmtDate, fmtShort, money, num, round2, todayISO } from '@/lib/format'
import {
  annualEstimate,
  model130,
  model303,
  model303Raw,
  model347,
  model349,
  KEY349_LABEL,
  model390,
  noWithholdingReserve,
  quarterRange,
  taxDeadlines,
  withholdingModel,
  expenseTotals,
  quarterOf,
  vatPeriodOf,
  VAT_INVESTMENT_MIN,
  type Quarter,
} from '@/lib/tax'
import { filedBy, filingResult, modelOf, myBoxes100, myBoxes130, myBoxes303, myBoxes390, myBoxesWithholding, RESULT_BOX, type FilingModel } from '@/lib/filings'
import { CompareCtx, CompareHeader, ExtraBoxes, FiledBanner, FilingModal, useCompare, whoLabel, type Compare, type FilingTarget } from '@/components/finance/FilingCompare'
import { workIncome } from '@/lib/irpf'
import type { Expense } from '@/lib/types'
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, PageSkeleton, Select, Segmented, Stat, Table, Tabs } from '@/components/ui'
import { useConfirm } from '@/components/ui/overlay'

type Tab = 'summary' | '303' | '130' | 'ret' | '349' | '347' | '390' | 'renta' | 'calendar'

/** Trimestre por defecto: el anterior mientras esté abierto su plazo; si no, el actual. */
function defaultPeriod(today: string): { year: number; q: Quarter } {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const d = Number(today.slice(8, 10))
  if (m === 1 && d <= 30) return { year: y - 1, q: 4 }
  if ([4, 7, 10].includes(m) && d <= 20) return { year: y, q: ((m - 1) / 3) as Quarter }
  return { year: y, q: Math.ceil(m / 3) as Quarter }
}

function copy(v: number) {
  navigator.clipboard?.writeText(num(v)).then(
    () => toast.success(`Copiado: ${num(v)}`),
    () => toast.error('No se pudo copiar'),
  )
}

function Casilla({ n, label, value, strong, muted, hint }: { n?: string; label: ReactNode; value: number | string; strong?: boolean; muted?: boolean; hint?: ReactNode }) {
  const c = useCompare()
  const isNum = typeof value === 'number'
  const theirsRaw = c && n ? c.theirs[n] : undefined
  const mineBox = c && n ? c.mine[n] : undefined
  // Algunas filas muestran en negativo lo que en el modelo va en positivo (deducciones de la renta)
  const sign = isNum && mineBox != null && mineBox !== 0 && (value as number) !== 0 && Math.sign(value as number) !== Math.sign(mineBox) ? -1 : 1
  const theirs = theirsRaw != null ? Number(theirsRaw) * sign : undefined
  const differs = theirsRaw != null && (mineBox != null ? Math.abs(mineBox - Number(theirsRaw)) > 0.01 : Math.abs(Number(theirsRaw)) > 0.005)
  return (
    <div className={cn('group flex items-center gap-2 border-b border-border-soft px-3 py-2.5 last:border-b-0 sm:gap-3 sm:px-4', strong && 'bg-raised/60', differs && 'bg-warning-soft/50')}>
      <span className={cn('mono inline-flex h-6 min-w-9 items-center justify-center rounded-[6px] border border-border-soft px-1.5 text-[11px] text-faint', !n && 'invisible')}>{n ?? '00'}</span>
      <div className="min-w-0 flex-1">
        <div className={cn('text-[13px]', strong ? 'font-semibold' : muted ? 'text-muted' : '')}>{label}</div>
        {hint && <div className="text-[11px] text-faint">{hint}</div>}
      </div>
      <span className={cn('amount text-[13px]', c && 'w-[4.75rem] shrink-0 text-right text-[12px] text-muted sm:w-28 sm:text-[13px]', strong && 'text-[14px] font-semibold', isNum && (value as number) < 0 && 'text-success')}>{isNum ? num(value as number) : value}</span>
      {c && (
        <span className={cn('amount w-[4.75rem] shrink-0 text-right text-[12px] sm:w-28 sm:text-[13px]', strong && 'text-[14px] font-semibold', theirs == null && 'text-faint')} title={differs && theirs != null && isNum ? `Diferencia: ${num(round2(theirs - (value as number)))}` : undefined}>
          {theirs != null ? num(theirs) : '—'}
          {differs && theirs != null && isNum && <span className="block text-[10px] font-normal text-warning">{theirs - (value as number) > 0 ? '+' : ''}{num(round2(theirs - (value as number)))}</span>}
        </span>
      )}
      {isNum ? (
        <button onClick={() => copy(theirs ?? (value as number))} className="text-faint opacity-0 transition-opacity hover:text-text group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Copiar ${typeof label === 'string' ? label : 'importe'}`}>
          <Copy className="size-3.5" />
        </button>
      ) : (
        <span className="w-3.5" />
      )}
    </div>
  )
}

function Section({ title, children, subtitle, action, compare }: { title: string; subtitle?: ReactNode; children: ReactNode; action?: ReactNode; compare?: Compare | null }) {
  return (
    <CompareCtx.Provider value={compare ?? null}>
      <Card className="overflow-hidden">
        <CardHeader title={title} subtitle={subtitle} action={action} />
        <div className="border-t border-border-soft">
          <CompareHeader />
          {children}
        </div>
      </Card>
    </CompareCtx.Provider>
  )
}

function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' }) {
  return (
    <div className={cn('flex gap-2.5 rounded-card px-4 py-3 text-[12px] leading-relaxed', tone === 'warning' ? 'bg-warning-soft' : 'bg-raised')}>
      {tone === 'warning' ? <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" /> : <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted" />}
      <div className="text-muted [&_strong]:text-text">{children}</div>
    </div>
  )
}

export default function Taxes() {
  const nav = useNavigate()
  const today = todayISO()
  const { ctx, loading } = useFinance()
  const { settings, save } = useSettings()
  const { rows: accounts } = useRows('accounts')
  const mm = useMutations('movements')
  const me = useMutations('expenses')
  const confirm = useConfirm()
  const [{ year, q }, setPeriod] = useState(() => defaultPeriod(today))
  const [tab, setTab] = useState<Tab>('summary')
  const [filingFor, setFilingFor] = useState<FilingTarget | null>(null)

  const data = useMemo(() => {
    const range = quarterRange(year, q)
    return {
      range,
      m303: model303(ctx, year, q),
      m130: model130(ctx, year, q),
      m111: withholdingModel(ctx, year, q, '111'),
      m115: withholdingModel(ctx, year, q, '115'),
      m349: model349(ctx, year, q),
      m347: model347(ctx, year),
      m390: model390(ctx, year),
      renta: annualEstimate(ctx, year),
      yearQ: ([1, 2, 3, 4] as Quarter[]).map((qq) => ({ q: qq, m303: model303(ctx, year, qq), m130: model130(ctx, year, qq) })),
      work: workIncome(ctx.payrolls ?? [], year),
      reserve: noWithholdingReserve(ctx, range),
      reserveYear: noWithholdingReserve(ctx, [`${year}-01-01`, `${year}-12-31`]),
      lateVat: lateVatFor(ctx, year, q),
    }
  }, [ctx, year, q])

  if (loading) return <PageSkeleton />

  const filings = settings.filings
  const fkey = (model: string, quarter = true) => (quarter ? `${model}-${year}-${q}` : `${model}-${year}`)
  const period = `${q}T ${year}`
  const deadline = taxDeadlines(year).find((d) => d.q === q)!
  const days = daysUntil(deadline.date) ?? 0
  const { m303, m130, m111, m115, m349, m347, m390, renta, reserve } = data
  const pay303 = Math.max(0, m303.resultadoFinal)

  // Mis casillas con la numeración oficial, para comparar con lo presentado
  const mineOf: Record<string, Record<string, number>> = {
    [fkey('303')]: myBoxes303(m303),
    [fkey('130')]: myBoxes130(m130),
    [fkey('111')]: myBoxesWithholding('111', m111),
    [fkey('115')]: myBoxesWithholding('115', m115),
    [fkey('390', false)]: myBoxes390(m390),
    [`100-${year}`]: myBoxes100(renta),
  }
  const compareFor = (k: string): Compare | null => {
    const f = filings[k]
    if (!f?.boxes || !Object.keys(f.boxes).length) return null
    return { model: modelOf(k), mine: mineOf[k] ?? {}, theirs: f.boxes, by: f.by ?? 'gestoria' }
  }
  const markFiled = (key: string, label: string, amount: number) => setFilingFor({ key, label, amount, model: modelOf(key), mine: mineOf[key] ?? {} })
  const unmark = async (key: string) => {
    const f = filings[key]
    if (!f) return false
    if (!(await confirm({ title: '¿Marcar como pendiente?', description: f.movement_id ? 'También se eliminará el pago registrado en tesorería.' : 'Se borran también las casillas guardadas.', confirmLabel: 'Marcar pendiente' }))) return false
    if (f.movement_id) await mm.remove(f.movement_id).catch(() => undefined)
    await save((cur) => {
      const next = { ...cur.filings }
      delete next[key]
      return { filings: next }
    })
    return true
  }

  const FilingStatus = ({ k, label, amount }: { k: string; label: string; amount: number }) => {
    const f = filings[k]
    const by = filedBy(f)
    return f ? (
      <button
        onClick={() => markFiled(k, label, amount)}
        className="inline-flex max-w-[18rem] items-center gap-1.5 whitespace-nowrap rounded-full bg-success-soft px-2.5 py-1 text-[12px] font-medium text-success transition hover:brightness-105"
        title={[`Importe pagado: ${money(Number(f.amount) || 0)}`, f.note, 'Pulsa para ver o editar lo presentado'].filter(Boolean).join('\n')}
      >
        {by === 'self' ? <UserRound className="size-3.5" /> : <Building2 className="size-3.5" />}
        {by === 'self' ? 'Presentado' : 'Gestoría'} · {fmtShort(f.filed_at)}
        {f.note && <span className="min-w-0 truncate font-normal opacity-80">· {f.note}</span>}
      </button>
    ) : (
      <Button size="sm" icon={<Check className="size-3.5" />} onClick={() => markFiled(k, label, amount)}>
        Marcar presentado
      </Button>
    )
  }
  const mine303 = mineOf[fkey('303')]
  const amount303 = q === 4 && m303.resultadoFinal < 0 ? -m303.pendienteCompensar : pay303
  const extra = (k: string, shownBoxes: string[]) => (
    <CompareCtx.Provider value={compareFor(k)}>
      <ExtraBoxes shown={shownBoxes} />
    </CompareCtx.Provider>
  )
  // Resumen: lo presentado manda; tu cálculo queda al lado
  const shown = (model: FilingModel, k: string, mineValue: number): Shown => {
    const f = filings[k]
    const rb = RESULT_BOX[model]
    const r = !f ? null : rb && f.boxes?.[rb] != null ? filingResult(model, f) : f.result != null ? Number(f.result) : (Number(f.amount) || 0) > 0 ? Number(f.amount) : null
    return { value: r ?? mineValue, mine: mineValue, by: filedBy(f), filed: !!f, known: r != null, differs: r != null && Math.abs(r - mineValue) > 0.01 }
  }
  const s303 = shown('303', fkey('303'), m303.resultadoFinal)
  const s130 = shown('130', fkey('130'), mineOf[fkey('130')]['19'])
  const s111 = shown('111', fkey('111'), m111.retenciones)
  const s115 = shown('115', fkey('115'), m115.retenciones)
  const sRenta = shown('100', `100-${year}`, renta.resultado)
  const anyFiledFigures = [s303, s130, s111, s115].some((x) => x.known)
  const totalQuarter = round2(Math.max(0, s303.value) + Math.max(0, s130.value) + s111.value + s115.value)
  const yearRows = data.yearQ.map(({ q: qq, m303: a, m130: b }) => ({
    q: qq,
    v303: shown('303', `303-${year}-${qq}`, a.resultadoFinal),
    v130: shown('130', `130-${year}-${qq}`, myBoxes130(b)['19']),
  }))
  const showYearCompare = yearRows.some((r) => r.v303.known || r.v130.known)

  const years = Array.from(new Set([Number(today.slice(0, 4)), ...ctx.docs.map((d) => Number(d.issue_date.slice(0, 4))), ...ctx.expenses.map((e) => Number(e.date.slice(0, 4)))]))
    .filter(Boolean)
    .sort((a, b) => b - a)
  if (!years.includes(year)) years.unshift(year)

  const annual = ['347', '390', 'renta', 'calendar'].includes(tab)

  return (
    <div>
      <PageHeader icon={<Landmark />} tone="accent"
        title="Impuestos"
        subtitle="Modelos trimestrales y anuales calculados a partir de tus facturas y gastos"
        actions={
          <div className="flex items-center gap-2">
            <Select value={String(year)} onChange={(e) => setPeriod({ year: Number(e.target.value), q })} options={years.map((y) => ({ value: String(y), label: String(y) }))} className="w-24" aria-label="Año" />
            {!annual && (
              <Segmented
                value={String(q) as '1' | '2' | '3' | '4'}
                onChange={(v) => setPeriod({ year, q: Number(v) as Quarter })}
                options={[
                  { value: '1', label: '1T' },
                  { value: '2', label: '2T' },
                  { value: '3', label: '3T' },
                  { value: '4', label: '4T' },
                ]}
              />
            )}
          </div>
        }
      />

      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'summary', label: 'Resumen' },
          { value: '303', label: '303 · IVA' },
          { value: '130', label: '130 · IRPF' },
          { value: 'ret', label: '111 / 115' },
          { value: '349', label: '349' },
          { value: '347', label: '347' },
          { value: '390', label: '390' },
          { value: 'renta', label: 'Renta' },
          { value: 'calendar', label: 'Calendario' },
        ]}
      />

      {tab === 'summary' && (
        <div className="space-y-5">
          <Card className="flex flex-wrap items-center gap-4 p-5">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-accent-soft text-accent">
              <CalendarClock className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="eyebrow">Presentación {period}</div>
              <div className="mt-0.5 text-[16px] font-semibold">
                Hasta el {fmtDate(deadline.date, "d 'de' MMMM yyyy")}{' '}
                <span className={cn('text-[13px] font-normal', days < 0 ? 'text-faint' : days <= 10 ? 'text-warning' : 'text-muted')}>
                  {days < 0 ? '· plazo cerrado' : days === 0 ? '· ¡hoy!' : `· quedan ${days} días`}
                </span>
              </div>
              <div className="mt-0.5 text-[12px] text-faint">Modelos {deadline.models.filter((m) => !['390', '190', '180'].includes(m)).join(', ')} · Si domicilias el pago, el plazo termina 5 días antes.</div>
            </div>
            <div className="text-right">
              <div className="eyebrow">{anyFiledFigures ? 'Total a pagar' : 'Total estimado a pagar'}</div>
              <div className="amount text-[26px] font-semibold">{money(totalQuarter)}</div>
              {anyFiledFigures && <div className="text-[11px] text-faint">Con lo presentado por {[s303, s130, s111, s115].some((x) => x.known && x.by === 'self') ? 'ti o la gestoría' : 'la gestoría'}</div>}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <ModelCard
              model="303"
              title="IVA"
              s={s303}
              note={s303.value < 0 ? (q === 4 ? 'A devolver o compensar' : 'A compensar en el siguiente trimestre') : `Devengado ${money(m303.totalDevengado)} − deducible ${money(m303.totalDeducible)}`}
              onClick={() => setTab('303')}
            />
            <ModelCard model="130" title="Pago fraccionado IRPF" s={s130} note={`${settings.taxes.model130_rate} % de ${money(m130.rendimiento)} acumulados − pagos y retenciones`} onClick={() => setTab('130')} />
            <ModelCard model="111" title="Retenciones a profesionales" s={s111} note={m111.perceptores ? `${m111.perceptores} perceptores` : 'Sin retenciones practicadas'} onClick={() => setTab('ret')} optional={!m111.retenciones} />
            <ModelCard model="115" title="Retenciones de alquiler" s={s115} note={m115.perceptores ? `${m115.perceptores} arrendadores` : 'Sin alquileres con retención'} onClick={() => setTab('ret')} optional={!m115.retenciones} />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader
                title={`Ingresos sin retención · reserva del ${settings.taxes.foreign_reserve_rate} %`}
                subtitle="Clientes de EE. UU. y otros extranjeros no retienen IRPF: ese impuesto lo adelantas tú en el modelo 130."
              />
              <div className="grid grid-cols-3 gap-4 px-4 pb-4">
                <Stat label={`Base ${period}`} value={money(reserve.base)} className="!p-0 !border-0 !shadow-none" />
                <Stat label="A reservar" value={money(reserve.reserve)} tone="warning" className="!p-0 !border-0 !shadow-none" />
                <Stat label={`Reserva ${year}`} value={money(data.reserveYear.reserve)} className="!p-0 !border-0 !shadow-none" />
              </div>
              {reserve.rows.length > 0 ? (
                <div className="border-t border-border-soft">
                  <Table compact>
                    <tbody>
                      {[...reserve.rows]
                        .sort((a, b) => b.baseEur - a.baseEur)
                        .slice(0, 6)
                        .map((r) => (
                          <tr key={r.doc.id} className="cursor-pointer" onClick={() => nav(`/ventas/${r.doc.id}`)}>
                            <td className="mono text-[12px] text-muted">{r.doc.code ?? '—'}</td>
                            <td className="truncate">
                              {flag(r.contact?.country)} {r.contact?.name ?? 'Sin cliente'}
                            </td>
                            <td className="num text-muted">{money(r.baseEur)}</td>
                            <td className="num font-medium text-warning">{money(r.reserve)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </Table>
                </div>
              ) : (
                <p className="px-4 pb-4 text-[13px] text-faint">No hay ingresos sin retención en este trimestre.</p>
              )}
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader title="De dónde sale el 130" />
              <div className="space-y-3 px-4 pb-4 text-[13px]">
                <Row label="Ingresos con retención (15 %/7 %)" value={money(m130.detalle.ingresosConRetencion)} />
                <Row label="Ingresos sin retención" value={money(m130.detalle.ingresosSinRetencion)} />
                <Row label="Gastos deducibles + amortización" value={`− ${money(m130.gastos)}`} />
                <Row label="Rendimiento neto acumulado" value={money(m130.rendimiento)} strong />
                <Row label={`${settings.taxes.model130_rate} % del rendimiento`} value={money(m130.cuota)} />
                <Row label="Retenciones ya practicadas" value={`− ${money(m130.retenciones)}`} />
                <Row label="Pagos de trimestres anteriores" value={`− ${money(m130.anteriores)}`} />
                <Row label="A ingresar este trimestre" value={money(m130.aIngresar)} strong />
                <p className="text-[12px] leading-relaxed text-faint">
                  Lo que te retienen los clientes españoles ya cuenta como pago adelantado. Por eso, cuanto más factures fuera, más pagas en el 130.
                </p>
              </div>
            </Card>
          </div>

          {showYearCompare && (
            <Card className="overflow-hidden">
              <CardHeader
                title={`Tú frente a lo presentado · ${year}`}
                subtitle="Resultado de cada trimestre según tu cálculo y según el modelo presentado. Donde hay modelo presentado, la app usa esa cifra."
              />
              <Table compact>
                <thead>
                  <tr>
                    <th>Trimestre</th>
                    <th className="num">303 · tú</th>
                    <th className="num">303 · presentado</th>
                    <th className="num">130 · tú</th>
                    <th className="num">130 · presentado</th>
                  </tr>
                </thead>
                <tbody>
                  {yearRows.map((r) => (
                    <tr key={r.q} className={cn('cursor-pointer', r.q === q && 'bg-raised/60')} onClick={() => setPeriod({ year, q: r.q })}>
                      <td className="font-medium">{r.q}T</td>
                      <td className="num text-muted">{money(r.v303.mine)}</td>
                      <FiledCell s={r.v303} />
                      <td className="num text-muted">{money(r.v130.mine)}</td>
                      <FiledCell s={r.v130} />
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}

          <Note>
            Cálculos orientativos en régimen de estimación directa simplificada, con criterio de devengo (fecha de factura). Revisa siempre los importes antes de presentar en la sede de la AEAT o con tu gestoría.
          </Note>
        </div>
      )}

      {tab === '303' && (
        <div className="space-y-5">
        <FiledBanner model="303" filing={filings[fkey('303')]} mine={mine303} onEdit={() => markFiled(fkey('303'), `Modelo 303 ${period}`, amount303)} />
        {data.lateVat && (
          <LateVatCard
            info={data.lateVat}
            q={q}
            year={year}
            filedNow={!!filings[fkey('303')]}
            onMove={(e, to) => {
              const meta = { ...(e.meta ?? {}) }
              if (to) meta.vat_period = to
              else delete meta.vat_period
              return me.update(e.id, { meta }).then(() => toast.success(to ? `El IVA de «${e.concept}» se declara en el ${q}T` : 'Vuelve a su trimestre'))
            }}
            onOpen={(e) => nav(`/gastos?ver=${e.id}`)}
          />
        )}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-5">
            <Section compare={compareFor(fkey('303'))} title="IVA devengado" subtitle={`Modelo 303 · ${period}`} action={<FilingStatus k={fkey('303')} label={`Modelo 303 ${period}`} amount={amount303} />}>
              {[4, 10, 21].map((rate, i) => {
                const d = m303.devengado.find((x) => x.rate === rate)
                return (
                  <div key={rate}>
                    <Casilla n={String(i * 3 + 1).padStart(2, '0')} label={`Base imponible al ${rate} %`} value={d?.base ?? 0} muted={!d} />
                    <Casilla n={String(i * 3 + 3).padStart(2, '0')} label={`Cuota al ${rate} %`} value={d?.vat ?? 0} muted={!d} />
                  </div>
                )
              })}
              {m303.devengado
                .filter((x) => ![4, 10, 21].includes(x.rate))
                .map((d) => (
                  <Casilla key={d.rate} label={`Base y cuota al ${d.rate} % (otro tipo)`} value={d.vat} hint={`Base ${num(d.base)}`} />
                ))}
              <Casilla n="10" label="Adquisiciones intracomunitarias · base" value={m303.intraAdq.base} hint="Compras a proveedores UE (inversión del sujeto pasivo)" />
              <Casilla n="11" label="Adquisiciones intracomunitarias · cuota" value={m303.intraAdq.vat} />
              <Casilla n="12" label="Otras operaciones con ISP · base" value={m303.ispOther.base} hint="Servicios de fuera de la UE (p. ej. software de EE. UU.)" />
              <Casilla n="13" label="Otras operaciones con ISP · cuota" value={m303.ispOther.vat} />
              <Casilla n="27" label="Total cuota devengada" value={m303.totalDevengado} strong />
            </Section>
            <Section compare={compareFor(fkey('303'))} title="Información adicional">
              <Casilla n="59" label="Entregas intracomunitarias de bienes y servicios" value={m303.entregasUE} hint="Clientes de la UE con NIF-IVA" />
              <Casilla n="120" label="Operaciones no sujetas por reglas de localización" value={m303.noSujetas} hint="Clientes fuera de la UE (EE. UU., Reino Unido…). Algunas gestorías lo ponen en la 60 (exportaciones); no cambia el resultado" />
              {m303.exentas > 0 && <Casilla label="Operaciones exentas" value={m303.exentas} />}
            </Section>
          </div>
          <div className="space-y-5">
            <Section compare={compareFor(fkey('303'))} title="IVA deducible">
              <Casilla n="28" label="Operaciones interiores corrientes · base" value={m303.interiorCorriente.base} />
              <Casilla n="29" label="Operaciones interiores corrientes · cuota" value={m303.interiorCorriente.vat} />
              <Casilla n="30" label="Bienes de inversión interiores · base" value={m303.interiorInversion.base} hint={`Solo bienes que se amortizan y cuestan ${num(VAT_INVESTMENT_MIN)} € o más; los demás van en la 28`} />
              <Casilla n="31" label="Bienes de inversión interiores · cuota" value={m303.interiorInversion.vat} />
              <Casilla n="36" label="Adquisiciones intracomunitarias corrientes · base" value={m303.intraCorriente.base} />
              <Casilla n="37" label="Adquisiciones intracomunitarias corrientes · cuota" value={m303.intraCorriente.vat} />
              <Casilla n="38" label="Adquisiciones intracomunitarias inversión · base" value={m303.intraInversion.base} />
              <Casilla n="39" label="Adquisiciones intracomunitarias inversión · cuota" value={m303.intraInversion.vat} />
              {(m303.rectificacion.base !== 0 || m303.rectificacion.vat !== 0) && (
                <>
                  <Casilla n="40" label="Rectificación de deducciones · base" value={m303.rectificacion.base} hint="Devoluciones y abonos de proveedores" />
                  <Casilla n="41" label="Rectificación de deducciones · cuota" value={m303.rectificacion.vat} />
                </>
              )}
              <Casilla n="45" label="Total a deducir" value={m303.totalDeducible} strong />
            </Section>
            <Section compare={compareFor(fkey('303'))} title="Resultado">
              <Casilla n="46" label="Resultado régimen general (27 − 45)" value={m303.resultado} />
              <Casilla n="110" label="Cuotas a compensar de periodos anteriores" value={mine303['110']} muted />
              <Casilla n="78" label="Cuotas a compensar de periodos anteriores aplicadas" value={m303.compensadoAnterior} />
              <Casilla n="87" label="Cuotas pendientes de compensar en periodos posteriores (110 − 78)" value={mine303['87']} muted />
              <Casilla n="71" label={m303.resultadoFinal < 0 ? (q === 4 ? 'Resultado · a devolver o compensar' : 'Resultado · a compensar') : 'Resultado · a ingresar'} value={m303.resultadoFinal} strong />
            </Section>
            <Note>
              Si un trimestre sale negativo, ese IVA se compensa en los siguientes, también en el año siguiente. Si el 4T sale negativo puedes pedir la devolución: indícalo al marcarlo como presentado y dejará de arrastrarse.
            </Note>
          </div>
        </div>
        {extra(fkey('303'), SHOWN_303)}
        </div>
      )}

      {tab === '130' && (
        <div className="space-y-5">
        <FiledBanner model="130" filing={filings[fkey('130')]} mine={mineOf[fkey('130')]} onEdit={() => markFiled(fkey('130'), `Modelo 130 ${period}`, m130.aIngresar)} />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-5">
          <Section compare={compareFor(fkey('130'))} title="Actividades económicas en estimación directa" subtitle={`Modelo 130 · ${period} · importes acumulados desde el 1 de enero`} action={<FilingStatus k={fkey('130')} label={`Modelo 130 ${period}`} amount={m130.aIngresar} />}>
            <Casilla n="01" label="Ingresos computables" value={m130.ingresos} />
            <Casilla n="02" label="Gastos fiscalmente deducibles" value={m130.gastos} hint={`Gastos ${num(m130.detalle.gastosReales)} · amortización ${num(m130.detalle.amortizaciones)} · difícil justificación ${num(m130.detalle.dificilJustificacion)}`} />
            <Casilla n="03" label="Rendimiento neto (01 − 02)" value={m130.rendimiento} />
            <Casilla n="04" label={`${settings.taxes.model130_rate} % del importe de la casilla 03`} value={m130.cuota} />
            <Casilla n="05" label="Pagos fraccionados de trimestres anteriores" value={m130.anteriores} />
            <Casilla n="06" label="Retenciones e ingresos a cuenta" value={m130.retenciones} />
            <Casilla n="07" label="Pago fraccionado previo (04 − 05 − 06)" value={m130.resultado07} strong />
            {settings.taxes.art110_deduction && <Casilla n="13" label="Deducción art. 110.3.c) del Reglamento" value={m130.deduccion110} />}
            <Casilla n="19" label={m130.aIngresar > 0 ? 'Resultado a ingresar' : 'Resultado (cero o negativo)'} value={m130.aIngresar} strong />
          </Section>
          {extra(fkey('130'), ['01', '02', '03', '04', '05', '06', '07', '13', '19'])}
          </div>
          <div className="space-y-5">
            <Card>
              <CardHeader title="¿Por qué pago tanto en el 130 si trabajo para EE. UU.?" />
              <div className="space-y-3 px-4 pb-4 text-[13px] leading-relaxed text-muted">
                <p>
                  Tus clientes españoles te retienen el <strong className="text-text">{settings.taxes.irpf_retention} %</strong> en cada factura y lo ingresan por ti. En el 130 ese importe se resta (casilla 06).
                </p>
                <p>
                  Los clientes de fuera no retienen nada, así que todo el <strong className="text-text">{settings.taxes.model130_rate} %</strong> de ese rendimiento lo pagas tú al presentar el trimestre. Este año llevas{' '}
                  <strong className="text-text">{money(m130.detalle.ingresosSinRetencion)}</strong> facturados sin retención.
                </p>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="rounded-card bg-raised p-3">
                    <div className="eyebrow">Con retención</div>
                    <div className="amount mt-1 text-[18px] font-semibold text-text">{money(m130.detalle.ingresosConRetencion)}</div>
                  </div>
                  <div className="rounded-card bg-warning-soft p-3">
                    <div className="eyebrow">Sin retención</div>
                    <div className="amount mt-1 text-[18px] font-semibold text-text">{money(m130.detalle.ingresosSinRetencion)}</div>
                  </div>
                </div>
              </div>
            </Card>
            <Note>
              {settings.taxes.hard_to_justify
                ? `Incluye el ${settings.taxes.hard_to_justify_rate} % de gastos de difícil justificación (máx. ${money(settings.taxes.hard_to_justify_cap, 'EUR', { decimals: 0 })}/año). `
                : ''}
              No estás obligado a presentar el 130 si en el año anterior al menos el 70 % de tus ingresos tuvo retención. Puedes ajustar todo esto en Ajustes → Impuestos.
            </Note>
          </div>
        </div>
        <QuarterByQuarter130 year={year} q={q} quarters={data.yearQ.map((x) => x.m130)} filed={data.yearQ.map((x) => shown('130', `130-${year}-${x.q}`, myBoxes130(x.m130)['19']))} rate={settings.taxes.model130_rate} reserve={data.reserveYear.reserve} taxes={settings.taxes} />
        </div>
      )}

      {tab === 'ret' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {([
            ['111', 'Retenciones a profesionales', m111, 'Colaboradores (músicos, mezcla, mastering…) que te facturan con IRPF.'],
            ['115', 'Retenciones por alquiler', m115, 'Alquiler de estudio o local con retención del 19 %.'],
          ] as const).map(([model, title, m, hint]) => (
            <Section key={model} compare={compareFor(fkey(model))} title={`${model} · ${title}`} subtitle={hint} action={<FilingStatus k={fkey(model)} label={`Modelo ${model} ${period}`} amount={m.retenciones} />}>
              <Casilla n={model === '111' ? '07' : '01'} label="Nº de perceptores" value={String(m.perceptores)} />
              <Casilla n={model === '111' ? '08' : '02'} label="Base de las retenciones" value={m.base} />
              <Casilla n={model === '111' ? '09' : '03'} label="Retenciones practicadas" value={m.retenciones} strong />
              <Casilla n={model === '111' ? '30' : '05'} label="Resultado a ingresar" value={m.retenciones} strong />
              {m.list.length > 0 ? (
                <Table compact>
                  <tbody>
                    {m.list.map((e) => {
                      const t = expenseTotals(e)
                      return (
                        <tr key={e.id} className="cursor-pointer" onClick={() => nav(`/gastos?ver=${e.id}`)}>
                          <td className="text-muted">{fmtShort(e.date)}</td>
                          <td className="max-w-56 truncate">{ctx.contacts.find((c) => c.id === e.contact_id)?.name ?? e.concept}</td>
                          <td className="num text-muted">{money(t.baseEur)}</td>
                          <td className="num">{money(t.irpfEur)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </Table>
              ) : (
                <p className="px-4 py-3 text-[12px] text-faint">Sin operaciones: no hace falta presentarlo si nunca has practicado retenciones.</p>
              )}
            </Section>
          ))}
        </div>
      )}

      {tab === '349' && (
        <Section title="Declaración recapitulativa de operaciones intracomunitarias" subtitle={`Modelo 349 · ${period} · S = servicios prestados, I = servicios adquiridos, A = bienes adquiridos`} action={m349.length ? <FilingStatus k={fkey('349')} label={`Modelo 349 ${period}`} amount={0} /> : undefined}>
          {m349.length ? (
            <Table>
              <thead>
                <tr>
                  <th>NIF-IVA</th>
                  <th>Operador</th>
                  <th>País</th>
                  <th>Clave</th>
                  <th className="num">Base imponible</th>
                </tr>
              </thead>
              <tbody>
                {m349.map((r, i) => (
                  <tr key={i}>
                    <td className="mono text-[12px]">{r.contact?.vat_number || <span className="text-danger">Falta NIF-IVA</span>}</td>
                    <td>{r.contact?.legal_name || r.contact?.name || '—'}</td>
                    <td className="text-muted">
                      {flag(r.contact?.country)} {countryName(r.contact?.country)}
                    </td>
                    <td>
                      <span title={KEY349_LABEL[r.key]}>
                        <Badge tone={r.key === 'S' ? 'success' : 'info'} dot={false}>
                          {r.key} · {KEY349_LABEL[r.key].toLowerCase()}
                        </Badge>
                      </span>
                    </td>
                    <td className="num font-medium">{money(r.base)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <EmptyState title="Sin operaciones intracomunitarias" description="Si este trimestre no has facturado ni comprado bienes o servicios a empresas de la UE, no tienes que presentarlo." />
          )}
        </Section>
      )}

      {tab === '347' && (
        <Section title="Declaración anual de operaciones con terceras personas" subtitle={`Modelo 347 · ${year} · Clientes y proveedores españoles con más de 3.005,06 € (IVA incluido) sin retención`} action={m347.length ? <FilingStatus k={fkey('347', false)} label={`Modelo 347 ${year}`} amount={0} /> : undefined}>
          {m347.length ? (
            <Table>
              <thead>
                <tr>
                  <th>NIF</th>
                  <th>Nombre</th>
                  <th>Clave</th>
                  <th className="num">1T</th>
                  <th className="num">2T</th>
                  <th className="num">3T</th>
                  <th className="num">4T</th>
                  <th className="num">Total anual</th>
                </tr>
              </thead>
              <tbody>
                {m347.map((r) => (
                  <tr key={`${r.key}-${r.contact.id}`} className="cursor-pointer" onClick={() => nav(`/contactos/${r.contact.id}`)}>
                    <td className="mono text-[12px]">{r.contact.tax_id || <span className="text-danger">Falta NIF</span>}</td>
                    <td>{r.contact.legal_name || r.contact.name}</td>
                    <td>
                      <Badge tone={r.key === 'B' ? 'success' : 'neutral'} dot={false}>
                        {r.key === 'B' ? 'B · ventas' : 'A · compras'}
                      </Badge>
                    </td>
                    {r.quarters.map((v, i) => (
                      <td key={i} className="num text-muted">
                        {v ? num(v) : '—'}
                      </td>
                    ))}
                    <td className="num font-medium">{money(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <EmptyState title="Nada que declarar" description="Ningún cliente o proveedor español supera los 3.005,06 € anuales en operaciones sin retención." />
          )}
        </Section>
      )}

      {tab === '390' && (
        <div className="space-y-5">
        <FiledBanner model="390" filing={filings[fkey('390', false)]} mine={mineOf[fkey('390', false)]} onEdit={() => markFiled(fkey('390', false), `Modelo 390 ${year}`, 0)} />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-5">
          <Section compare={compareFor(fkey('390', false))} title="Resumen anual de IVA" subtitle={`Modelo 390 · ${year}`} action={<FilingStatus k={fkey('390', false)} label={`Modelo 390 ${year}`} amount={0} />}>
            {m390.devengado.map((d) => (
              <Casilla key={d.rate} label={`Régimen general al ${d.rate} %`} value={d.vat} hint={`Base ${num(d.base)}`} />
            ))}
            <Casilla n="47" label="Total cuotas devengadas" value={m390.totalDevengado} strong />
            <Casilla n="64" label="Total cuotas deducibles" value={m390.totalDeducible} strong />
            <Casilla n="65" label="Resultado régimen general (47 − 64)" value={mineOf[fkey('390', false)]['65']} />
            <Casilla n="86" label="Resultado de la liquidación (suma de trimestres)" value={m390.resultado} strong />
            <Casilla n="99" label="Operaciones en régimen general" value={mineOf[fkey('390', false)]['99']} />
            <Casilla n="103" label="Entregas intracomunitarias" value={m390.entregasUE} />
            <Casilla label="Operaciones no sujetas por localización" value={m390.noSujetas} />
            <Casilla n="108" label="Volumen total de operaciones" value={m390.volumen} strong />
          </Section>
          {extra(fkey('390', false), ['47', '64', '65', '86', '99', '103', '108'])}
          </div>
          <Card className="overflow-hidden">
            <CardHeader title="Resultado por trimestre" />
            <Table>
              <thead>
                <tr>
                  <th>Trimestre</th>
                  <th className="num">Devengado</th>
                  <th className="num">Deducible</th>
                  <th className="num">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {m390.quarters.map((m, i) => (
                  <tr key={i}>
                    <td>{i + 1}T</td>
                    <td className="num">{money(m.totalDevengado)}</td>
                    <td className="num">{money(m.totalDeducible)}</td>
                    <td className={cn('num font-medium', m.resultado < 0 && 'text-success')}>{money(m.resultado)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
        </div>
      )}

      {tab === 'renta' && (
        <div className="space-y-5">
        <FiledBanner model="100" filing={filings[`100-${year}`]} mine={mineOf[`100-${year}`]} onEdit={() => markFiled(`100-${year}`, `Renta ${year}`, Math.max(0, renta.resultado))} />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-5">
            <Section compare={compareFor(`100-${year}`)} title={filings[`100-${year}`] ? `Renta ${year}` : `Estimación de la renta ${year}`} subtitle={filings[`100-${year}`] ? 'Tu cálculo con lo registrado · modelo 100' : 'Con lo registrado hasta hoy · modelo 100'} action={<FilingStatus k={`100-${year}`} label={`Renta ${year}`} amount={Math.max(0, renta.resultado)} />}>
              <Casilla n="0180" label="Ingresos de la actividad" value={renta.actividad.ingresos} />
              <Casilla n="0218" label="Gastos deducibles y amortizaciones" value={renta.actividad.gastos} />
              <Casilla n="0222" label="Provisión gastos de difícil justificación" value={renta.actividad.dificilJustificacion} />
              <Casilla n="0224" label="Rendimiento neto de la actividad" value={renta.actividad.rendimiento} strong />
              {renta.actividad.reduccionInicio > 0 && <Casilla n="0234" label="Reducción por inicio de actividad (art. 32.3)" value={-renta.actividad.reduccionInicio} hint="20 % el primer año con rendimiento positivo y el siguiente" />}
              {renta.actividad.reduccion > 0 && <Casilla n="0233" label="Reducción por rentas bajas (art. 32.2)" value={-renta.actividad.reduccion} />}
              {(renta.actividad.reduccion > 0 || renta.actividad.reduccionInicio > 0) && <Casilla n="0235" label="Rendimiento neto reducido" value={renta.actividad.neto} strong />}
              {renta.trabajo.ingresos > 0 && (
                <>
                  <Casilla n="0012" label="Nóminas · ingresos íntegros" value={renta.trabajo.ingresos} />
                  <Casilla n="0013" label="Cotizaciones a la Seguridad Social" value={-renta.trabajo.cotizaciones} />
                  <Casilla n="0019" label="Otros gastos del trabajo (art. 19.2.f)" value={-renta.trabajo.otrosGastos} />
                  {renta.trabajo.reduccion > 0 && <Casilla label="Reducción por rendimientos del trabajo" value={-renta.trabajo.reduccion} />}
                  <Casilla n={renta.trabajo.reduccion > 0 ? '0025' : '0022'} label="Rendimiento neto del trabajo" value={renta.trabajo.neto} strong />
                </>
              )}
              {renta.pension > 0 && <Casilla label="Aportaciones a planes de pensiones" value={-renta.pension} />}
              <Casilla n="0500" label="Base liquidable general" value={renta.baseLiquidable} strong />
              <Casilla n="0545" label="Cuota estatal" value={renta.cuotaEstatal} hint={`Mínimo personal y familiar: ${money(renta.minimo)}`} />
              <Casilla n="0546" label="Cuota autonómica" value={renta.cuotaAutonomica} hint={renta.minimoAutonomico !== renta.minimo ? `${renta.regionLabel} · mínimo ${money(renta.minimoAutonomico)}` : renta.regionLabel} />
              {renta.dobleImposicion > 0 && <Casilla label="Deducción por doble imposición internacional" value={-renta.dobleImposicion} hint="Impuestos retenidos en el extranjero" />}
              <Casilla n="0587" label="Cuota líquida" value={renta.cuotaLiquida} strong />
              <Casilla n="0599" label="Retenciones de clientes" value={-renta.retencionesActividad} />
              {renta.retencionesTrabajo > 0 && <Casilla n="0596" label="Retenciones de nóminas" value={-renta.retencionesTrabajo} />}
              <Casilla n="0604" label="Pagos fraccionados (130)" value={-renta.pagos130} />
              <Casilla n="0670" label={`Resultado${sRenta.filed ? '' : ' estimado'} · ${renta.resultado >= 0 ? 'a pagar' : 'a devolver'}`} value={renta.resultado} strong />
            </Section>
          </div>
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Tipo medio" value={`${num(renta.tipoMedio, 1)} %`} />
              <Stat label="Tipo marginal" value={`${num(renta.tipoMarginal, 1)} %`} hint="Lo que pagas por cada euro más" />
              {sRenta.known ? (
                <Stat label={sRenta.value >= 0 ? 'A pagar · presentada' : 'A devolver · presentada'} value={money(Math.abs(sRenta.value))} tone={sRenta.value >= 0 ? 'warning' : 'success'} hint={sRenta.differs ? `Tu cálculo: ${money(sRenta.mine)}` : 'Coincide con tu cálculo'} />
              ) : (
                <Stat label={renta.resultado >= 0 ? 'A pagar en junio' : 'A devolver'} value={money(Math.abs(renta.resultado))} tone={renta.resultado >= 0 ? 'warning' : 'success'} />
              )}
              <Stat label="Nóminas incluidas" value={String(data.work.rows.length)} hint={data.work.employers ? `${data.work.employers} empresa${data.work.employers === 1 ? '' : 's'}` : 'Sin nóminas este año'} onClick={() => nav('/nominas')} />
            </div>
            <Note>
              Esta es la renta si el año terminase hoy. La proyección hasta el 31 de diciembre, con la cuota de autónomos y lo que te queda por pagar, está en <button className="font-medium text-accent hover:underline" onClick={() => nav('/prevision')}>Previsión</button>.
            </Note>
            <Note tone="warning">
              Orientativo: no incluye rentas del ahorro, alquileres ni deducciones autonómicas. La escala autonómica se elige en Ajustes → Impuestos ({renta.regionLabel}).
            </Note>
            {extra(`100-${year}`, SHOWN_100)}
          </div>
        </div>
        </div>
      )}

      {tab === 'calendar' && (
        <Card className="overflow-hidden">
          <CardHeader title={`Calendario fiscal ${year}`} subtitle="Plazos para autónomos en estimación directa" />
          <Table>
            <thead>
              <tr>
                <th>Plazo</th>
                <th>Periodo</th>
                <th>Modelos</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {taxDeadlines(year).map((d) => {
                const keys = d.q ? ['303', '130'].map((m) => `${m}-${d.year}-${d.q}`) : d.models.includes('347') ? [`347-${d.year}`] : []
                const done = keys.length > 0 && keys.every((k) => filings[k])
                const left = daysUntil(d.date) ?? 0
                return (
                  <tr key={d.date + d.title} className={cn(d.q && 'cursor-pointer')} onClick={() => d.q && (setPeriod({ year: d.year, q: d.q }), setTab('summary'))}>
                    <td className="whitespace-nowrap">
                      <div className="font-medium">{fmtDate(d.date, "d 'de' MMMM")}</div>
                      <div className="text-[12px] text-faint">desde el {fmtShort(d.start)}</div>
                    </td>
                    <td>
                      {d.title} <span className="text-faint">· {d.period}</span>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {d.models.map((m) => (
                          <span key={m} className="mono rounded-[6px] border border-border-soft px-1.5 py-0.5 text-[11px] text-muted">
                            {m}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      {done ? (
                        <Badge tone="success">Presentado</Badge>
                      ) : left < 0 ? (
                        <Badge tone={keys.length ? 'danger' : 'neutral'}>{keys.length ? 'Sin marcar' : 'Cerrado'}</Badge>
                      ) : today >= d.start ? (
                        <Badge tone="warning">En plazo · {left} días</Badge>
                      ) : (
                        <Badge>Faltan {left} días</Badge>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        </Card>
      )}

      <FilingModal
        target={filingFor}
        existing={filingFor ? filings[filingFor.key] : undefined}
        accounts={accounts.filter((a) => !a.archived)}
        onClose={() => setFilingFor(null)}
        onSave={async (f, accountId) => {
          if (!filingFor) return
          const t = filingFor
          const was = filings[t.key]
          let movement_id = f.movement_id ?? null
          if (accountId && f.amount > 0) {
            const mv = await mm.create({ account_id: accountId, date: f.filed_at, amount: -Math.abs(f.amount), concept: t.label, kind: 'tax', invoice_id: null, expense_id: null, transfer_id: null, payroll_id: null, doc_amount: null, notes: null })
            movement_id = mv.id
          } else if (movement_id && was && (was.amount !== f.amount || was.filed_at !== f.filed_at) && f.amount > 0) {
            await mm.update(movement_id, { amount: -Math.abs(f.amount), date: f.filed_at }).catch(() => undefined)
          }
          await save((cur) => ({ filings: { ...cur.filings, [t.key]: { ...f, movement_id } } }))
          toast.success(was ? `${t.label} actualizado` : `${t.label} marcado como presentado`)
        }}
        onUnmark={async () => (filingFor ? unmark(filingFor.key) : false)}
      />
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3', strong && 'border-t border-border-soft pt-2 font-semibold')}>
      <span className={strong ? '' : 'text-muted'}>{label}</span>
      <span className="amount">{value}</span>
    </div>
  )
}

interface Shown {
  value: number
  mine: number
  by: 'gestoria' | 'self' | null
  filed: boolean
  /** Se sabe el resultado presentado (casillas, resultado o importe pagado). */
  known: boolean
  differs: boolean
}

const SHOWN_303 = ['01', '03', '04', '06', '07', '09', '10', '11', '12', '13', '27', '59', '120', '28', '29', '30', '31', '36', '37', '38', '39', '40', '41', '45', '46', '110', '78', '87', '69', '71']
const SHOWN_100 = ['0180', '0218', '0222', '0224', '0233', '0234', '0235', '0012', '0013', '0019', '0022', '0025', '0500', '0545', '0546', '0587', '0599', '0596', '0604', '0670']

function ModelCard({ model, title, s, note, onClick, optional }: { model: string; title: string; s: Shown; note: string; onClick: () => void; optional?: boolean }) {
  return (
    <button onClick={onClick} className={cn('card p-4 text-left transition-colors hover:border-border', optional && !s.filed && 'opacity-70')}>
      <div className="flex items-center justify-between gap-2">
        <span className="mono rounded-[6px] bg-raised px-2 py-0.5 text-[12px] font-medium">{model}</span>
        {s.filed ? (
          <Badge tone="success">{whoLabel(s.by)}</Badge>
        ) : optional ? (
          <span className="text-[11px] text-faint">Si aplica</span>
        ) : (
          <Badge tone="warning">Pendiente</Badge>
        )}
      </div>
      <div className="mt-3 text-[12px] text-muted">{title}</div>
      <div className={cn('amount mt-0.5 text-[22px] font-semibold', s.value < 0 && 'text-success')}>{money(s.value)}</div>
      {s.differs ? (
        <div className="mt-1 text-[11px] text-warning">
          Tu cálculo: <span className="amount">{money(s.mine)}</span>
        </div>
      ) : s.known ? (
        <div className="mt-1 text-[11px] text-success">Coincide con tu cálculo</div>
      ) : null}
      <div className="mt-1 line-clamp-2 text-[11px] text-faint">{note}</div>
    </button>
  )
}

function FiledCell({ s }: { s: Shown }) {
  if (!s.known) return <td className="num text-faint">{s.filed ? 'Presentado' : '—'}</td>
  const d = round2(s.value - s.mine)
  return (
    <td className="num">
      <span className="inline-flex items-center gap-1.5 font-medium">
        {s.by === 'self' ? <UserRound className="size-3 text-faint" /> : <Building2 className="size-3 text-faint" />}
        {money(s.value)}
      </span>
      {s.differs && <span className="block text-[11px] font-normal text-warning">{d > 0 ? '+' : ''}{money(d)}</span>}
    </td>
  )
}

/* ───────────── IVA de compras que no entró en los 303 ya presentados ───────────── */

interface LateVatQuarter {
  year: number
  q: Quarter
  filed: number
  mine: number
  gap: number
  candidates: Expense[]
}
interface LateVat {
  quarters: LateVatQuarter[]
  moved: Expense[]
}

/** Trimestres presentados del último año en los que tus gastos tienen más IVA deducible que lo que se dedujo. */
function lateVatFor(ctx: ReturnType<typeof useFinance>['ctx'], year: number, q: Quarter): LateVat | null {
  const here = `${year}-${q}`
  const back: { year: number; q: Quarter }[] = []
  let y = year
  let qq = q as number
  for (let i = 0; i < 4; i++) {
    qq -= 1
    if (qq < 1) {
      qq = 4
      y -= 1
    }
    back.push({ year: y, q: qq as Quarter })
  }
  const ownIn = (e: Expense, p: { year: number; q: Quarter }) => !!e.date && Number(e.date.slice(0, 4)) === p.year && quarterOf(e.date) === p.q
  const moved = ctx.expenses.filter((e) => e.meta?.vat_period === here && back.some((p) => ownIn(e, p)))
  const quarters: LateVatQuarter[] = []
  for (const p of back) {
    const filed45 = ctx.settings.filings?.[`303-${p.year}-${p.q}`]?.boxes?.['45']
    if (filed45 == null) continue
    const mine = model303Raw(ctx, p.year, p.q).totalDeducible
    const gap = round2(mine - Number(filed45))
    if (gap < 1) continue
    // Solo gastos cuyo IVA cabe en la diferencia: uno mayor no puede ser el que faltó
    const candidates = ctx.expenses
      .filter((e) => {
        if (e.recurrence || !ownIn(e, p) || vatPeriodOf(e) !== `${p.year}-${p.q}`) return false
        const vat = expenseTotals(e).deductibleVatEur
        return vat > 0 && vat <= gap + 1
      })
      .sort((a, b) => expenseTotals(b).deductibleVatEur - expenseTotals(a).deductibleVatEur)
      .slice(0, 5)
    quarters.push({ ...p, filed: Number(filed45), mine, gap, candidates })
  }
  return quarters.length || moved.length ? { quarters, moved } : null
}

function LateVatCard({
  info,
  q,
  year,
  filedNow,
  onMove,
  onOpen,
}: {
  info: LateVat
  q: Quarter
  year: number
  filedNow: boolean
  onMove: (e: Expense, to: string | null) => Promise<unknown>
  onOpen: (e: Expense) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const run = (e: Expense, to: string | null) => {
    setBusy(e.id)
    onMove(e, to).finally(() => setBusy(null))
  }
  const total = round2(info.quarters.reduce((s, x) => s + x.gap, 0))
  const Line = ({ e, moved }: { e: Expense; moved?: boolean }) => (
    <li className="flex items-center gap-3 py-2">
      <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(e)}>
        <div className="truncate text-[13px] font-medium text-text hover:underline">{e.concept || 'Gasto sin concepto'}</div>
        <div className="text-[12px] text-faint">
          {fmtDate(e.date)}
          {moved && ' · se deduce en este trimestre'}
        </div>
      </button>
      <span className="amount shrink-0 text-[13px] text-text">{money(expenseTotals(e).deductibleVatEur)}</span>
      {moved ? (
        <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} loading={busy === e.id} disabled={filedNow} onClick={() => run(e, null)}>
          Deshacer
        </Button>
      ) : (
        <Button size="sm" icon={<ArrowRight className="size-3.5" />} loading={busy === e.id} disabled={filedNow} onClick={() => run(e, `${year}-${q}`)}>
          Deducir en el {q}T
        </Button>
      )}
    </li>
  )
  return (
    <Card className="overflow-hidden">
      <div className="flex gap-3 px-4 pt-4">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="space-y-1 text-[13px] leading-relaxed text-muted [&_strong]:text-text">
          <div className="font-semibold text-text">{info.quarters.length ? `IVA sin deducir en trimestres ya presentados: ${money(total)}` : 'IVA de trimestres anteriores'}</div>
          {info.quarters.length > 0 && (
            <p>
              Tus gastos de estos trimestres tienen más IVA deducible del que se dedujo en el 303 presentado. Si a la gestoría le faltó alguna factura, su IVA se puede deducir en un
              trimestre posterior (hay 4 años de plazo): pásala a este trimestre y díselo a la gestoría. Si la gestoría lo dejó fuera a propósito (no era deducible), no hagas nada.
            </p>
          )}
          {filedNow && <p>Este trimestre ya está presentado: para mover facturas, elige un trimestre pendiente.</p>}
        </div>
      </div>
      <div className="mx-4 mt-2 pb-2">
        {info.moved.length > 0 && (
          <ul className="divide-y divide-border-soft border-t border-border-soft">
            {info.moved.map((e) => (
              <Line key={e.id} e={e} moved />
            ))}
          </ul>
        )}
        {info.quarters.map((x) => (
          <div key={`${x.year}-${x.q}`} className="border-t border-border-soft pt-2">
            <div className="text-[12px] text-faint">
              <span className="font-semibold text-muted">
                {x.q}T {x.year}
              </span>{' '}
              · presentado {money(x.filed)} · en tus gastos {money(x.mine)} · <span className="font-medium text-warning">{money(x.gap)} sin deducir</span>
            </div>
            <ul className="divide-y divide-border-soft">
              {x.candidates.map((e) => (
                <Line key={e.id} e={e} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  )
}

/* ───────────── 130 trimestre a trimestre ───────────── */

function QuarterByQuarter130({
  year,
  q,
  quarters,
  filed,
  rate,
  reserve,
  taxes,
}: {
  year: number
  q: Quarter
  quarters: ReturnType<typeof model130>[]
  filed: Shown[]
  rate: number
  reserve: number
  taxes: { hard_to_justify: boolean; hard_to_justify_rate: number; hard_to_justify_cap: number }
}) {
  const rows = quarters.slice(0, q).map((m, i) => {
    const p = i ? quarters[i - 1] : null
    const ingresos = round2(m.ingresos - (p?.ingresos ?? 0))
    const gastos = round2(m.gastos - (p?.gastos ?? 0))
    const rend = round2(ingresos - gastos)
    const ret = round2(m.retenciones - (p?.retenciones ?? 0))
    const s = filed[i]
    return { q: i + 1, ingresos, gastos, rend, cuota: round2((rend * rate) / 100), ret, pago: s.known ? Math.max(0, s.value) : Math.max(0, s.mine), presentado: s.known, by: s.by }
  })
  const total = rows.reduce(
    (a, r) => ({ ingresos: a.ingresos + r.ingresos, gastos: a.gastos + r.gastos, rend: a.rend + r.rend, cuota: a.cuota + r.cuota, ret: a.ret + r.ret, pago: a.pago + r.pago }),
    { ingresos: 0, gastos: 0, rend: 0, cuota: 0, ret: 0, pago: 0 },
  )
  const last = quarters[q - 1]
  const djFull = taxes.hard_to_justify && last.detalle.dificilJustificacion >= taxes.hard_to_justify_cap - 0.005
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={`Trimestre a trimestre · ${year}`}
        subtitle={`Lo que ganaste en cada trimestre y lo que pagas por él. El 130 es acumulado: cada trimestre pagas el ${rate} % de todo el año menos lo ya pagado y lo retenido.`}
      />
      <div className="overflow-x-auto">
        <Table compact>
          <thead>
            <tr>
              <th>Trimestre</th>
              <th className="num">Ingresos</th>
              <th className="num">Gastos</th>
              <th className="num">Rendimiento</th>
              <th className="num">{rate} %</th>
              <th className="num">Retenciones</th>
              <th className="num">A ingresar</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.q} className={cn(r.q === q && 'bg-raised/60')}>
                <td className="font-medium">
                  {r.q}T {r.presentado && <Badge tone="success">{r.by === 'self' ? 'presentado' : 'gestoría'}</Badge>}
                </td>
                <td className="num">{money(r.ingresos)}</td>
                <td className="num text-muted">− {money(r.gastos)}</td>
                <td className="num">{money(r.rend)}</td>
                <td className="num text-muted">{money(r.cuota)}</td>
                <td className="num text-muted">− {money(r.ret)}</td>
                <td className="num font-semibold">{money(r.pago)}</td>
              </tr>
            ))}
            <tr className="border-t border-border">
              <td className="font-semibold">Año</td>
              <td className="num font-semibold">{money(round2(total.ingresos))}</td>
              <td className="num text-muted">− {money(round2(total.gastos))}</td>
              <td className="num font-semibold">{money(round2(total.rend))}</td>
              <td className="num text-muted">{money(round2(total.cuota))}</td>
              <td className="num text-muted">− {money(round2(total.ret))}</td>
              <td className="num font-semibold">{money(round2(total.pago))}</td>
            </tr>
          </tbody>
        </Table>
      </div>
      <div className="space-y-1.5 border-t border-border-soft px-4 py-3 text-[12px] leading-relaxed text-faint">
        <p>
          «Gastos» incluye las amortizaciones
          {taxes.hard_to_justify
            ? ` y el ${taxes.hard_to_justify_rate} % de gastos de difícil justificación (máximo ${money(taxes.hard_to_justify_cap, 'EUR', { decimals: 0 })} al año${djFull ? ': este año ya está completo, así que a partir de ahora no baja más el 130' : ''})`
            : ''}
          . Un trimestre con pocas facturas o con compras grandes (equipo, cuota de autónomos) sale bajo aunque hayas facturado bastante en el año.
        </p>
        <p>
          «A ingresar» puede no ser exactamente el {rate} % menos las retenciones: si un trimestre salió negativo, se descuenta en el siguiente, y donde hay modelo presentado cuenta lo que se presentó.
          La reserva del año ({money(reserve)}) es sobre lo facturado sin retención y sin restar gastos, por eso suele ser mayor que el 130: la diferencia la recuperas en la renta o te sirve para pagarla.
        </p>
      </div>
    </Card>
  )
}
