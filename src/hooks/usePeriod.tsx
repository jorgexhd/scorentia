import { useSyncExternalStore } from 'react'
import { Select } from '@/components/ui'
import { quarterRange, yearRange, type Quarter } from '@/lib/tax'

export interface Period {
  year: number
  q: Quarter | 0 // 0 = año completo
}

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
  const range: [string, string] = period.q ? quarterRange(period.year, period.q) : yearRange(period.year)
  const label = period.q ? `${period.q}T ${period.year}` : String(period.year)
  return { period, range, label, setPeriod }
}

export function PeriodPicker({ allowYearOnly = true }: { allowYearOnly?: boolean }) {
  const { period, setPeriod } = usePeriod()
  const thisYear = new Date().getFullYear()
  const years = Array.from({ length: 8 }, (_, i) => thisYear + 1 - i)
  return (
    <div className="flex gap-2">
      <Select value={String(period.year)} onChange={(e) => setPeriod({ ...period, year: Number(e.target.value) })} options={years.map((y) => ({ value: String(y), label: String(y) }))} className="w-24" aria-label="Año" />
      <Select
        value={String(period.q)}
        onChange={(e) => setPeriod({ ...period, q: Number(e.target.value) as Period['q'] })}
        options={[...(allowYearOnly ? [{ value: '0', label: 'Año completo' }] : []), ...[1, 2, 3, 4].map((q) => ({ value: String(q), label: `${q}.º trimestre` }))]}
        className="w-40"
        aria-label="Trimestre"
      />
    </div>
  )
}
