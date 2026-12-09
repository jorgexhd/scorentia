// IRPF (modelo 100): escalas estatal y autonómicas, rendimientos del trabajo (nóminas)
// y cálculo de la cuota. Todo es orientativo: la declaración real puede incluir
// deducciones autonómicas, otras rentas o situaciones personales que aquí no se ven.
import { round2 } from './format'
import type { Payroll, RegionId, SettingsData } from './types'

export type Scale = [number, number][] // [hasta (€), tipo %], el último tramo con Infinity

/** Escala estatal (art. 63 LIRPF), sin cambios desde 2015. */
export const STATE_SCALE: Scale = [
  [12450, 9.5],
  [20200, 12],
  [35200, 15],
  [60000, 18.5],
  [300000, 22.5],
  [Infinity, 24.5],
]

/**
 * Escalas autonómicas (tarifas vigentes en 2025; revisa cada año en la web de la AEAT
 * o en la normativa de tu comunidad, porque cambian con frecuencia).
 */
export const REGION_SCALES: Record<Exclude<RegionId, 'custom'>, { label: string; scale: Scale; /** Mínimo personal y familiar autonómico respecto al estatal. */ minFactor?: number }> = {
  generic: {
    label: 'General (aproximación media)',
    scale: [
      [12450, 9.5],
      [20200, 12],
      [35200, 15],
      [60000, 18.5],
      [Infinity, 22.5],
    ],
  },
  madrid: {
    label: 'Comunidad de Madrid',
    scale: [
      [13362.22, 8.5],
      [19004.63, 10.7],
      [35425.68, 12.8],
      [57320.4, 17.4],
      [Infinity, 20.5],
    ],
  },
  cataluna: {
    label: 'Cataluña',
    scale: [
      [12450, 10.5],
      [17707.2, 12],
      [21000, 14],
      [33007.2, 15],
      [53407.2, 18.8],
      [90000, 21.5],
      [120000, 23.5],
      [175000, 24.5],
      [Infinity, 25.5],
    ],
  },
  andalucia: {
    label: 'Andalucía',
    scale: [
      [13000, 9.5],
      [21100, 12],
      [35200, 15],
      [60000, 18.5],
      [Infinity, 22.5],
    ],
  },
  valencia: {
    label: 'Comunitat Valenciana',
    minFactor: 1.1, // 6.105 € para el contribuyente (renta 2024 y 2025)
    scale: [
      [12000, 9],
      [22000, 12],
      [32000, 15],
      [42000, 17.5],
      [52000, 20],
      [62000, 22.5],
      [72000, 25],
      [100000, 26.5],
      [150000, 27.5],
      [200000, 28.5],
      [Infinity, 29.5],
    ],
  },
}

export const REGION_OPTIONS: { value: RegionId; label: string }[] = [
  ...Object.entries(REGION_SCALES).map(([value, r]) => ({ value: value as RegionId, label: r.label })),
  { value: 'custom', label: 'Otra comunidad (escala personalizada)' },
]

/** Escala autonómica a usar según los ajustes. */
export function regionScale(taxes: SettingsData['taxes']): Scale {
  if (taxes.region === 'custom') {
    const rows = (taxes.region_scale ?? [])
      .filter(([, rate]) => Number.isFinite(Number(rate)))
      .map(([limit, rate]) => [limit && limit > 0 ? Number(limit) : Infinity, Number(rate)] as [number, number])
      .sort((a, b) => a[0] - b[0])
    if (rows.length) {
      if (rows[rows.length - 1][0] !== Infinity) rows.push([Infinity, rows[rows.length - 1][1]])
      return rows
    }
  }
  return REGION_SCALES[taxes.region === 'custom' ? 'generic' : (taxes.region ?? 'generic')]?.scale ?? REGION_SCALES.generic.scale
}

export function applyScale(base: number, scale: Scale) {
  let tax = 0
  let prev = 0
  for (const [limit, rate] of scale) {
    if (base <= prev) break
    tax += ((Math.min(base, limit) - prev) * rate) / 100
    prev = limit
  }
  return round2(tax)
}

export function marginalRate(base: number, scale: Scale) {
  for (const [limit, rate] of scale) if (base < limit) return rate
  return scale[scale.length - 1][1]
}

/** Mínimo personal y familiar (estatal). */
export function personalMinimum(taxes: SettingsData['taxes']) {
  const per = [2400, 2700, 4000, 4500]
  let min = 5550
  const n = Math.max(0, Math.floor(Number(taxes.descendants || 0)))
  for (let i = 0; i < n; i++) min += per[Math.min(i, 3)]
  min += 2800 * Math.max(0, Math.min(n, Math.floor(Number(taxes.descendants_under3 || 0))))
  return min
}

/* ───────────── Rendimientos del trabajo (nóminas) ───────────── */

export function payrollYear(p: Payroll) {
  return Number((p.period_end ?? p.date).slice(0, 4))
}

const employerKey = (p: Payroll) => (p.employer_tax_id || p.employer_name || p.employer_id || 'sin-empresa').trim().toLowerCase()

export interface WorkIncome {
  rows: Payroll[]
  employers: number
  ingresos: number // dinerario + especie
  especie: number
  exentas: number
  cotizaciones: number // Seguridad Social del trabajador (deducible)
  otrosGastos: number // 2.000 € (art. 19.2.f)
  rendimientoNeto: number // antes de la reducción del art. 20
  retenciones: number
  neto: number // líquido cobrado
}

/**
 * Suma las nóminas de un año. Si para una empresa hay un certificado anual de
 * retenciones, se usa el certificado en lugar de las nóminas sueltas.
 */
export function workIncome(payrolls: Payroll[], year: number): WorkIncome {
  const all = payrolls.filter((p) => payrollYear(p) === year)
  const withCert = new Set(all.filter((p) => p.kind === 'certificate').map(employerKey))
  const rows = all.filter((p) => p.kind === 'certificate' || !withCert.has(employerKey(p)))
  const sum = (f: (p: Payroll) => number) => round2(rows.reduce((s, p) => s + Number(f(p) || 0), 0))
  const dinerario = sum((p) => p.gross)
  const especie = sum((p) => p.in_kind)
  const ingresos = round2(dinerario + especie)
  const cotizaciones = sum((p) => p.ss_employee)
  const previo = Math.max(0, ingresos - cotizaciones)
  const otrosGastos = rows.length ? round2(Math.min(2000, previo)) : 0
  return {
    rows,
    employers: new Set(rows.map(employerKey)).size,
    ingresos,
    especie,
    exentas: sum((p) => p.exempt),
    cotizaciones,
    otrosGastos,
    rendimientoNeto: round2(Math.max(0, previo - otrosGastos)),
    retenciones: sum((p) => p.irpf_withheld),
    neto: sum((p) => p.net),
  }
}

/** Reducción por obtención de rendimientos del trabajo (art. 20 LIRPF, importes desde 2024). */
export function workReduction(rnt: number) {
  if (rnt <= 0) return 0
  let r = 0
  if (rnt <= 14852) r = 7302
  else if (rnt <= 17673.52) r = 7302 - 1.75 * (rnt - 14852)
  else if (rnt <= 19747.5) r = 2364.34 - 1.5 * (rnt - 17673.52)
  return round2(Math.min(rnt, Math.max(0, r)))
}

/** Reducción para rentas bajas con actividad económica (art. 32.2.3.º LIRPF). */
export function lowIncomeActivityReduction(totalRentas: number, activityNet: number) {
  if (activityNet <= 0 || totalRentas > 12000) return 0
  const r = totalRentas <= 8000 ? 1620 : 1620 - 0.405 * (totalRentas - 8000)
  return round2(Math.min(activityNet, Math.max(0, r)))
}

/* ───────────── Cálculo de la renta ───────────── */

export interface RentaInput {
  activity: {
    ingresos: number
    gastos: number // gastos deducibles + amortizaciones
    dificilJustificacion: number
    retenciones: number
    extranjeras: number // impuestos pagados en el extranjero
  }
  work: WorkIncome
  pagos130: number
  pension: number // aportaciones a planes de pensiones
  taxes: SettingsData['taxes']
  /** Aplica la reducción del 20 % por inicio de actividad (art. 32.3 LIRPF). */
  startReduction?: boolean
}

export interface RentaResult {
  actividad: { ingresos: number; gastos: number; dificilJustificacion: number; rendimiento: number; reduccionInicio: number; reduccion: number; neto: number }
  trabajo: { ingresos: number; cotizaciones: number; otrosGastos: number; rendimiento: number; reduccion: number; neto: number }
  pension: number
  baseLiquidable: number
  minimo: number
  minimoAutonomico: number
  cuotaEstatal: number
  cuotaAutonomica: number
  cuotaIntegra: number
  dobleImposicion: number
  cuotaLiquida: number
  retencionesActividad: number
  retencionesTrabajo: number
  pagos130: number
  resultado: number // > 0 a pagar · < 0 a devolver
  tipoMedio: number
  tipoMarginal: number
  regionLabel: string
}

export const PENSION_LIMIT = 5750 // 1.500 € generales + 4.250 € en planes de empleo o PPES de autónomos

export function rentaCalc(input: RentaInput): RentaResult {
  const { activity, work, taxes } = input
  const rna = round2(activity.ingresos - activity.gastos - activity.dificilJustificacion)
  const rnt = work.rendimientoNeto
  // Art. 20: solo si las demás rentas no superan 6.500 €
  const redTrabajo = rnt > 0 && Math.max(0, rna) <= 6500 ? workReduction(rnt) : 0
  // Art. 32.3: 20 % del rendimiento neto positivo (máx. 100.000 €) el primer año con beneficio y el siguiente
  const redInicio = input.startReduction && rna > 0 ? round2(Math.min(rna, 100000) * 0.2) : 0
  const rnaReducido = round2(rna - redInicio)
  const redActividad = lowIncomeActivityReduction(Math.max(0, rnaReducido) + rnt, rnaReducido)
  const actividadNeto = round2(rnaReducido - redActividad)
  const trabajoNeto = round2(rnt - redTrabajo)
  const general = Math.max(0, actividadNeto + trabajoNeto)
  const pension = round2(Math.min(Math.max(0, input.pension || 0), PENSION_LIMIT, 0.3 * Math.max(0, rna + rnt)))
  const base = round2(Math.max(0, general - pension))
  const minimo = personalMinimum(taxes)
  const minimoAutonomico = round2(minimo * (taxes.region === 'custom' ? 1 : (REGION_SCALES[taxes.region ?? 'generic']?.minFactor ?? 1)))
  const reg = regionScale(taxes)
  const half = (scale: Scale, min: number) => round2(Math.max(0, applyScale(base, scale) - applyScale(Math.min(min, base), scale)))
  const cuotaEstatal = half(STATE_SCALE, minimo)
  const cuotaAutonomica = half(reg, minimoAutonomico)
  const cuotaIntegra = round2(cuotaEstatal + cuotaAutonomica)
  const dobleImposicion = round2(Math.min(activity.extranjeras, cuotaIntegra))
  const cuotaLiquida = round2(cuotaIntegra - dobleImposicion)
  const resultado = round2(cuotaLiquida - activity.retenciones - work.retenciones - input.pagos130)
  const label =
    taxes.region === 'custom' ? taxes.region_note || 'Escala personalizada' : REGION_SCALES[taxes.region ?? 'generic']?.label ?? ''
  return {
    actividad: {
      ingresos: round2(activity.ingresos),
      gastos: round2(activity.gastos),
      dificilJustificacion: round2(activity.dificilJustificacion),
      rendimiento: rna,
      reduccionInicio: redInicio,
      reduccion: redActividad,
      neto: actividadNeto,
    },
    trabajo: {
      ingresos: work.ingresos,
      cotizaciones: work.cotizaciones,
      otrosGastos: work.otrosGastos,
      rendimiento: rnt,
      reduccion: redTrabajo,
      neto: trabajoNeto,
    },
    pension,
    baseLiquidable: base,
    minimo,
    minimoAutonomico,
    cuotaEstatal,
    cuotaAutonomica,
    cuotaIntegra,
    dobleImposicion,
    cuotaLiquida,
    retencionesActividad: round2(activity.retenciones),
    retencionesTrabajo: work.retenciones,
    pagos130: round2(input.pagos130),
    resultado,
    tipoMedio: base > 0 ? round2((cuotaLiquida / Math.max(1, rna + rnt)) * 100) : 0,
    tipoMarginal: base > minimo ? round2(marginalRate(base, STATE_SCALE) + marginalRate(base, reg)) : 0,
    regionLabel: label,
  }
}

/** Hasta cuándo se puede aplicar la retención reducida del 7 % (año de alta y los dos siguientes). */
export function reducedRetentionUntil(activityStart: string | null | undefined) {
  if (!activityStart) return null
  const y = Number(activityStart.slice(0, 4))
  return Number.isFinite(y) ? `${y + 2}-12-31` : null
}
