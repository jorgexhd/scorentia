import { useSyncExternalStore } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Select } from '@/components/ui'
import { capFirst } from '@/lib/format'
import { monthName, periodLabel, periodRange, stepPeriod, type Period } from '@/lib/period'
import type { Quarter } from '@/lib/tax'

export type { Period } from '@/lib/period'

const KEY = 'scorentia.period'
const listeners = new Set<() => void>()
let current: Period = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved?.year) return saved
  } catch {
    /* noop */
  }
  return { year: new Date().getFullYear(), q: 0 }
})()

export function setPeriod(p: Period) {
  current = p
  localStorage.setItem(KEY, JSON.stringify(p))
  listeners.forEach((l) => l())
}

export function usePeriod() {
  const period = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
  )
  return { period, range: periodRange(period), label: periodLabel(period), setPeriod }
}

export function PeriodPicker({ allowYearOnly = true }: { allowYearOnly?: boolean }) {
  const { period, setPeriod } = usePeriod()
  const thisYear = new Date().getFullYear()
  const years = [...new Set([...Array.from({ length: 8 }, (_, i) => thisYear + 1 - i), period.year])].sort((a, b) => b - a)
  const value = period.m ? `m${period.m}` : period.q ? `q${period.q}` : '0'
  const pick = (v: string) => {
    if (v.startsWith('m')) setPeriod({ year: period.year, q: 0, m: Number(v.slice(1)) })
    else if (v.startsWith('q')) setPeriod({ year: period.year, q: Number(v.slice(1)) as Quarter })
    else setPeriod({ year: period.year, q: 0 })
  }
  const unit = period.m ? 'mes' : period.q ? 'trimestre' : 'año'
  return (
    <div className="flex items-center gap-1.5">
      <Button size="icon" variant="ghost" aria-label={`${capFirst(unit)} anterior`} title={`${capFirst(unit)} anterior`} onClick={() => setPeriod(stepPeriod(period, -1))}>
        <ChevronLeft className="size-4" />
      </Button>
      <Select value={String(period.year)} onChange={(e) => setPeriod({ ...period, year: Number(e.target.value) })} options={years.map((y) => ({ value: String(y), label: String(y) }))} className="w-24" aria-label="Año" />
      <Select
        value={value}
        onChange={(e) => pick(e.target.value)}
        options={[
          ...(allowYearOnly ? [{ value: '0', label: 'Año completo' }] : []),
          ...[1, 2, 3, 4].map((q) => ({ value: `q${q}`, label: `${q}.º trimestre`, group: 'Trimestres' })),
          ...Array.from({ length: 12 }, (_, i) => ({ value: `m${i + 1}`, label: capFirst(monthName(i + 1)), group: 'Meses' })),
        ]}
        className="w-40"
        aria-label="Periodo"
      />
      <Button size="icon" variant="ghost" aria-label={`${capFirst(unit)} siguiente`} title={`${capFirst(unit)} siguiente`} onClick={() => setPeriod(stepPeriod(period, 1))}>
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}
