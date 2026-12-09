// Vivienda afecta parcialmente a la actividad.
// IRPF (art. 30.2.5.ª b LIRPF): los suministros (agua, luz, gas, telefonía, internet) se deducen
// al 30 % de la proporción de m² dedicados a la actividad; los gastos de titularidad o alquiler
// (IBI, comunidad, seguro, alquiler, intereses) en la proporción completa.
// IVA: el Tribunal Supremo (STS 3487/2025, 15-7-2025) admite deducir el IVA de los suministros
// en la parte de la vivienda realmente afecta; aquí se usa la proporción de m².
import type { Expense, HomePeriod, SettingsData } from './types'
import { round2 } from './format'

export type HomeKind = NonNullable<NonNullable<Expense['meta']>['home']>

export const HOME_KIND_LABEL: Record<HomeKind, string> = {
  supplies: 'Suministros (luz, agua, gas, internet, teléfono)',
  property: 'Alquiler, IBI, comunidad o seguro de la vivienda',
}

export function sortedPeriods(periods: HomePeriod[]) {
  return [...periods].filter((p) => p.from && p.total_m2 > 0).sort((a, b) => a.from.localeCompare(b.from))
}

/** Proporción (0-1) de la vivienda dedicada a la actividad en una fecha, o null si no hay datos. */
export function homeRatio(settings: Pick<SettingsData, 'home'>, date: string): number | null {
  const periods = sortedPeriods(settings.home?.periods ?? [])
  let cur: HomePeriod | null = null
  for (const p of periods) if (p.from <= date) cur = p
  // Antes del primer periodo se usa el primero (p. ej. gastos anteriores a la fecha indicada)
  cur ??= periods[0] ?? null
  if (!cur) return null
  return Math.min(1, Math.max(0, cur.work_m2 / cur.total_m2))
}

/** Porcentajes deducibles (IRPF e IVA) de un gasto de la vivienda en una fecha. */
export function homePcts(settings: Pick<SettingsData, 'home'>, date: string, kind: HomeKind): { irpf: number; vat: number } | null {
  const r = homeRatio(settings, date)
  if (r === null) return null
  const share = round2(r * 100)
  return kind === 'supplies' ? { irpf: round2(r * 30), vat: share } : { irpf: share, vat: share }
}

/** Aplica el reparto de la vivienda a un gasto marcado como gasto de la vivienda. */
export function applyHome<T extends Pick<Expense, 'date' | 'deductible_pct' | 'meta'>>(settings: Pick<SettingsData, 'home'>, e: T): T {
  const kind = e.meta?.home
  if (!kind) return e
  const p = homePcts(settings, e.date, kind)
  if (!p) return e
  return { ...e, deductible_pct: p.irpf, meta: { ...(e.meta ?? {}), vat_pct: p.vat } }
}
