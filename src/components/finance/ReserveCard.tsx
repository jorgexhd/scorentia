// Hucha para el 130: un botón por mes para marcar lo apartado y, por trimestre, si cubre el pago.
import { useState } from 'react'
import { Check, PiggyBank, Plus } from 'lucide-react'
import { useSettings } from '@/hooks/useSettings'
import { cn, money, todayISO } from '@/lib/format'
import type { ReserveMonth, ReserveQuarter, ReserveYear } from '@/lib/reserve'
import { AmountInput, Badge, Button, Card, IconTile, Progress, Select } from '@/components/ui'
import { Pop } from '@/components/ui/overlay'

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export function useReserveActions() {
  const { settings, save } = useSettings()
  const months = settings.reserve?.months ?? {}
  const write = (next: typeof months) => save({ reserve: { ...settings.reserve, months: next } })
  return {
    mark: (key: string, amount: number) => write({ ...months, [key]: { amount, at: todayISO() } }),
    unmark: (key: string) => {
      const next = { ...months }
      delete next[key]
      return write(next)
    },
    setRate: (rate: number) => save({ reserve: { ...settings.reserve, rate } }),
  }
}

/** Botón de un mes: «Apartar X €» o «✓ X €» (con opción de cambiar el importe o desmarcarlo). */
export function MonthButton({ m, compact, tight }: { m: ReserveMonth; compact?: boolean; tight?: boolean }) {
  const { mark, unmark } = useReserveActions()
  const [amount, setAmount] = useState(m.saved?.amount ?? m.suggested)
  if (m.status === 'future' && !m.saved) return <span className="text-[12px] text-faint">—</span>
  if (!m.saved) {
    return (
      <button
        onClick={() => mark(m.key, m.suggested)}
        disabled={m.suggested <= 0}
        title={`Marcar como apartado: ${money(m.suggested)} (el ${m.suggested && m.income ? Math.round((m.suggested / m.income) * 100) : 0} % de ${money(m.income)})`}
        className={cn(
          'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-accent/50 px-2.5 text-[12px] font-medium text-accent transition-colors hover:border-solid hover:bg-accent-soft disabled:border-border disabled:text-faint',
          compact && 'h-8 px-3 text-[13px]',
        )}
      >
        <Plus className="size-3.5" /> {tight ? '' : 'Apartar '}
        {money(m.suggested)}
      </button>
    )
  }
  return (
    <Pop
      align="end"
      className="w-64 space-y-3"
      trigger={
        <button className={cn('inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-success-soft px-2.5 text-[12px] font-medium text-success transition-colors hover:brightness-110', compact && 'h-8 px-3 text-[13px]')}>
          <Check className="size-3.5" /> {money(m.saved.amount)}
        </button>
      }
    >
      <div className="text-[13px] font-medium">{MONTHS[m.month - 1]}: apartado</div>
      <AmountInput label="Importe apartado" value={amount} onChange={setAmount} currency="EUR" />
      <div className="flex justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => unmark(m.key)}>
          Desmarcar
        </Button>
        <Button size="sm" variant="primary" onClick={() => mark(m.key, amount)}>
          Guardar
        </Button>
      </div>
      <p className="text-[11px] leading-relaxed text-faint">Sugerido: {money(m.suggested)} (el {Math.round((m.suggested / Math.max(1, m.income)) * 100)} % de {money(m.income)}).</p>
    </Pop>
  )
}

function QuarterState({ q, current }: { q: ReserveQuarter; current: boolean }) {
  if (q.filed && q.due === 0) return <Badge tone="success">Sin pago</Badge>
  if (q.filed) return <Badge tone="success">{q.saved > 0 && q.diff >= -0.005 ? 'Pagado con la hucha' : 'Pagado'}</Badge>
  if (q.months.every((m) => m.status === 'future')) return <Badge>Previsto</Badge>
  if (q.due > 0 && q.diff >= -0.005) return <Badge tone="success">Cubierto</Badge>
  return <Badge tone={current ? 'info' : 'warning'}>{current ? 'En curso' : `Faltan ${money(-q.diff)}`}</Badge>
}

export function ReserveCard({ data, year }: { data: ReserveYear; year: number }) {
  const { setRate } = useReserveActions()
  const nowQ = data.quarters.find((q) => q.months.some((m) => m.status === 'current'))?.q
  const maxIncome = Math.max(1, ...data.months.map((m) => m.income))
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-soft bg-gradient-to-r from-accent-soft/60 to-transparent px-4 py-4">
        <div className="flex items-center gap-3">
          <IconTile icon={<PiggyBank />} tone="accent" size="lg" />
          <div>
            <h3 className="text-[15px] font-semibold">Hucha para el 130 · {year}</h3>
            <p className="text-[12px] text-muted">Marca cada mes lo que apartas y paga el trimestre de golpe, sin fraccionar.</p>
          </div>
        </div>
        <div className="flex items-center gap-5">
          <div className="text-right">
            <div className="text-[11px] text-faint">En la hucha ahora</div>
            <div className="amount text-[22px] font-semibold tracking-tight">{money(data.balance)}</div>
          </div>
          <Select
            aria-label="Porcentaje que apartas"
            value={String(data.rate)}
            onChange={(e) => setRate(Number(e.target.value))}
            options={[15, 20, 25, 30].map((r) => ({ value: String(r), label: `${r} % al mes` }))}
            className="w-36"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-px bg-border-soft sm:grid-cols-2 xl:grid-cols-4">
        {data.quarters.map((q) => {
          const current = q.q === nowQ
          // Trimestre ya pagado sin usar la hucha: no tiene sentido pedir que se marque.
          const locked = q.filed && q.saved === 0
          return (
            <div key={q.q} className={cn('flex flex-col gap-3 bg-panel p-4', current && 'bg-raised/30')}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold">{q.q}.º trimestre</span>
                <QuarterState q={q} current={current} />
              </div>
              <div className="space-y-2">
                {q.months.map((m) => (
                  <div key={m.key} className={cn('flex items-center gap-2', m.status === 'future' && 'opacity-50')}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 text-[12px]">
                        <span className={cn('truncate', m.status === 'current' ? 'font-medium text-text' : 'text-muted')}>{MONTHS[m.month - 1]}</span>
                        <span className="amount text-faint">{m.income ? money(m.income, 'EUR', { decimals: 0 }) : ''}</span>
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-raised">
                        <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${(Math.max(0, m.income) / maxIncome) * 100}%` }} />
                      </div>
                    </div>
                    {!locked && (
                      <div className="w-[104px] text-right">
                        <MonthButton m={m} tight />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-auto space-y-1.5 border-t border-border-soft pt-3">
                {!locked && <Progress value={q.due > 0 ? q.saved / q.due : q.saved > 0 ? 1 : 0} tone={q.due > 0 && q.saved + 0.005 >= q.due ? 'success' : 'accent'} />}
                <div className="flex justify-between gap-2 text-[12px]">
                  <span className="text-muted">
                    {locked ? 'Sin usar la hucha' : <>Apartado <strong className="amount text-text">{money(q.saved)}</strong></>}
                  </span>
                  <span className="text-faint">
                    130 {q.filed ? 'pagado' : q.months.some((m) => m.status !== 'past') ? 'estimado' : 'a pagar'} <span className="amount">{money(q.due)}</span>
                  </span>
                </div>
                {q.saved > 0 && q.diff > 0.005 && (q.filed || q.months.every((m) => m.status === 'past')) && (
                  <div className="text-[11px] text-success">Sobran {money(q.diff)}: guárdalos para la renta.</div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
