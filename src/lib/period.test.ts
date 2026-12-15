import { describe, expect, it } from 'vitest'
import { monthRange, periodLabel, periodRange, stepPeriod } from './period'

describe('periodo por meses', () => {
  it('rango y nombre de un mes', () => {
    expect(monthRange(2026, 2)).toEqual(['2026-02-01', '2026-02-28'])
    expect(monthRange(2028, 2)).toEqual(['2028-02-01', '2028-02-29'])
    expect(periodRange({ year: 2026, q: 0, m: 12 })).toEqual(['2026-12-01', '2026-12-31'])
    expect(periodLabel({ year: 2026, q: 0, m: 3 })).toBe('marzo 2026')
    expect(periodLabel({ year: 2026, q: 2 })).toBe('2T 2026')
    expect(periodRange({ year: 2026, q: 0 })).toEqual(['2026-01-01', '2026-12-31'])
  })
  it('las flechas avanzan del mismo tipo y cruzan de año', () => {
    expect(stepPeriod({ year: 2026, q: 0, m: 12 }, 1)).toEqual({ year: 2027, q: 0, m: 1 })
    expect(stepPeriod({ year: 2026, q: 0, m: 1 }, -1)).toEqual({ year: 2025, q: 0, m: 12 })
    expect(stepPeriod({ year: 2026, q: 1 }, -1)).toEqual({ year: 2025, q: 4 })
    expect(stepPeriod({ year: 2026, q: 0 }, 1)).toEqual({ year: 2027, q: 0 })
  })
})
