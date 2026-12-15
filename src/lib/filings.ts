// Lo que se presentó de verdad (normalmente la gestoría), casilla a casilla, frente al cálculo propio.
// Las casillas de la gestoría mandan: se usan para encadenar trimestres y en la previsión.
import { round2 } from './format'
import type { Filing, SettingsData } from './types'
import type { RentaResult } from './irpf'
import type { Model130, Model303, model390 } from './tax'

export type FilingModel = '303' | '130' | '111' | '115' | '349' | '347' | '390' | '100'

export interface BoxDef {
  n: string
  label: string
  /** Se pide por defecto al introducir lo presentado; el resto, en «Más casillas». */
  key?: boolean
}

export const MODEL_BOXES: Record<FilingModel, BoxDef[]> = {
  '303': [
    { n: '01', label: 'Base imponible al 4 %' },
    { n: '03', label: 'Cuota al 4 %' },
    { n: '04', label: 'Base imponible al 10 %' },
    { n: '06', label: 'Cuota al 10 %' },
    { n: '07', label: 'Base imponible al 21 %', key: true },
    { n: '09', label: 'Cuota al 21 %', key: true },
    { n: '10', label: 'Adquisiciones intracomunitarias · base' },
    { n: '11', label: 'Adquisiciones intracomunitarias · cuota' },
    {
      n: '12',
      label: 'Otras operaciones con inversión del sujeto pasivo · base',
    },
    {
      n: '13',
      label: 'Otras operaciones con inversión del sujeto pasivo · cuota',
    },
    { n: '27', label: 'Total cuota devengada', key: true },
    { n: '28', label: 'Operaciones interiores corrientes · base' },
    { n: '29', label: 'Operaciones interiores corrientes · cuota', key: true },
    { n: '30', label: 'Bienes de inversión interiores · base' },
    { n: '31', label: 'Bienes de inversión interiores · cuota' },
    { n: '32', label: 'Importaciones corrientes · base' },
    { n: '33', label: 'Importaciones corrientes · cuota' },
    { n: '36', label: 'Adquisiciones intracomunitarias corrientes · base' },
    { n: '37', label: 'Adquisiciones intracomunitarias corrientes · cuota' },
    { n: '38', label: 'Adquisiciones intracomunitarias de inversión · base' },
    { n: '39', label: 'Adquisiciones intracomunitarias de inversión · cuota' },
    { n: '40', label: 'Rectificación de deducciones · base' },
    { n: '41', label: 'Rectificación de deducciones · cuota' },
    { n: '45', label: 'Total a deducir', key: true },
    { n: '46', label: 'Resultado régimen general (27 − 45)', key: true },
    { n: '59', label: 'Entregas intracomunitarias de bienes y servicios' },
    { n: '60', label: 'Exportaciones y operaciones asimiladas' },
    { n: '120', label: 'Operaciones no sujetas por reglas de localización' },
    { n: '110', label: 'Cuotas a compensar de periodos anteriores' },
    {
      n: '78',
      label: 'Cuotas a compensar aplicadas en este periodo',
      key: true,
    },
    { n: '87', label: 'Cuotas pendientes para periodos posteriores' },
    { n: '69', label: 'Resultado de la autoliquidación' },
    { n: '71', label: 'Resultado', key: true },
  ],
  '130': [
    { n: '01', label: 'Ingresos computables', key: true },
    { n: '02', label: 'Gastos fiscalmente deducibles', key: true },
    { n: '03', label: 'Rendimiento neto (01 − 02)', key: true },
    { n: '04', label: '20 % de la casilla 03', key: true },
    {
      n: '05',
      label: 'Pagos fraccionados de trimestres anteriores',
      key: true,
    },
    { n: '06', label: 'Retenciones e ingresos a cuenta', key: true },
    { n: '07', label: 'Pago fraccionado previo (04 − 05 − 06)', key: true },
    { n: '13', label: 'Deducción art. 110.3.c) del Reglamento' },
    { n: '15', label: 'Resultados negativos de trimestres anteriores' },
    { n: '19', label: 'Resultado de la autoliquidación', key: true },
  ],
  '111': [
    { n: '07', label: 'Nº de perceptores (actividades económicas)', key: true },
    { n: '08', label: 'Importe de las percepciones', key: true },
    { n: '09', label: 'Importe de las retenciones', key: true },
    { n: '28', label: 'Total retenciones' },
    { n: '30', label: 'Resultado a ingresar', key: true },
  ],
  '115': [
    { n: '01', label: 'Nº de perceptores', key: true },
    { n: '02', label: 'Base de las retenciones', key: true },
    { n: '03', label: 'Retenciones practicadas', key: true },
    { n: '05', label: 'Resultado a ingresar', key: true },
  ],
  '349': [],
  '347': [],
  '390': [
    { n: '47', label: 'Total cuotas devengadas', key: true },
    { n: '64', label: 'Suma de deducciones', key: true },
    { n: '65', label: 'Resultado régimen general (47 − 64)', key: true },
    { n: '84', label: 'Suma de resultados' },
    { n: '86', label: 'Resultado de la liquidación', key: true },
    { n: '95', label: 'Total ingresado en las autoliquidaciones del año' },
    { n: '99', label: 'Operaciones en régimen general' },
    { n: '103', label: 'Entregas intracomunitarias exentas' },
    {
      n: '104',
      label: 'Exportaciones y otras operaciones exentas con derecho a deducción',
    },
    { n: '108', label: 'Volumen total de operaciones', key: true },
  ],
  '100': [
    { n: '0012', label: 'Trabajo · ingresos íntegros' },
    { n: '0013', label: 'Trabajo · cotizaciones a la Seguridad Social' },
    { n: '0019', label: 'Trabajo · otros gastos deducibles' },
    { n: '0022', label: 'Trabajo · rendimiento neto' },
    { n: '0025', label: 'Trabajo · rendimiento neto reducido' },
    { n: '0180', label: 'Actividad · ingresos computables', key: true },
    { n: '0218', label: 'Actividad · gastos deducibles' },
    { n: '0222', label: 'Actividad · gastos de difícil justificación' },
    { n: '0223', label: 'Actividad · total gastos deducibles', key: true },
    { n: '0224', label: 'Actividad · rendimiento neto', key: true },
    { n: '0233', label: 'Reducción por rentas bajas (art. 32.2)' },
    { n: '0234', label: 'Reducción por inicio de actividad' },
    { n: '0235', label: 'Actividad · rendimiento neto reducido', key: true },
    { n: '0435', label: 'Base imponible general', key: true },
    { n: '0500', label: 'Base liquidable general' },
    { n: '0545', label: 'Cuota íntegra estatal' },
    { n: '0546', label: 'Cuota íntegra autonómica' },
    { n: '0587', label: 'Cuota líquida total', key: true },
    { n: '0596', label: 'Retenciones del trabajo' },
    { n: '0599', label: 'Retenciones de la actividad' },
    { n: '0604', label: 'Pagos fraccionados (130)', key: true },
    { n: '0609', label: 'Total pagos a cuenta' },
    { n: '0610', label: 'Cuota diferencial' },
    { n: '0670', label: 'Resultado de la declaración', key: true },
  ],
}

/** Casilla con el resultado final de cada modelo. */
export const RESULT_BOX: Partial<Record<FilingModel, string>> = {
  '303': '71',
  '130': '19',
  '111': '30',
  '115': '05',
  '390': '86',
  '100': '0670',
}

/** Ordena números de casilla como en el modelo (las desconocidas al final). */
export function sortBoxes(model: FilingModel, ns: string[]) {
  const order = (n: string) => {
    const i = MODEL_BOXES[model].findIndex((b) => b.n === n)
    return i < 0 ? 999 : i
  }
  return [...ns].sort((a, b) => order(a) - order(b))
}

export function boxLabel(model: FilingModel, n: string) {
  return MODEL_BOXES[model].find((b) => b.n === n)?.label ?? `Casilla ${n}`
}

export function modelOf(key: string): FilingModel {
  return key.split('-')[0] as FilingModel
}

export function filedBy(f: Filing | undefined) {
  return f ? (f.by ?? 'gestoria') : null
}

/** Resultado presentado (con signo), si se sabe. */
export function filingResult(model: FilingModel, f: Filing | undefined): number | null {
  if (!f) return null
  const rb = RESULT_BOX[model]
  if (rb && f.boxes?.[rb] != null) return Number(f.boxes[rb])
  if (f.result != null) return Number(f.result)
  return Number(f.amount) || 0
}

/** IVA pendiente de compensar tras un 303 presentado (110 − 78 + lo que salió a compensar). */
export function pendingAfter303(f: Filing | undefined): number | null {
  const b = f?.boxes
  if (b && (b['87'] != null || b['71'] != null)) return round2(Number(b['87'] ?? 0) + Math.max(0, -Number(b['71'] ?? 0)))
  if (f?.result != null && f.result < 0) return round2(-f.result)
  return null
}

/**
 * Gastos del 130 de la gestoría sin la provisión de difícil justificación, que la app calcula aparte.
 * Casilla 02 = gastos + provisión (un % de 01 − gastos, con su tope anual).
 */
export function gastosSinProvision(box02: number, box01: number, taxes: SettingsData['taxes']) {
  if (!taxes.hard_to_justify) return round2(box02)
  const r = (taxes.hard_to_justify_rate ?? 5) / 100
  const cap = taxes.hard_to_justify_cap ?? 2000
  let g = (box02 - r * box01) / (1 - r)
  if (r * (box01 - g) > cap + 0.005) g = box02 - cap
  return round2(g)
}

/* ───────────── Mis casillas, con la misma numeración ───────────── */

export function myBoxes303(m: Model303): Record<string, number> {
  const rate = (r: number) => m.devengado.find((d) => d.rate === r) ?? { base: 0, vat: 0 }
  // 110: lo que venía de antes; 87: lo que queda de eso sin aplicar (sin contar el negativo de este trimestre)
  const before = m.resultado < 0 ? round2(m.pendienteCompensar + m.resultado) : round2(m.pendienteCompensar + m.compensadoAnterior)
  return {
    '01': rate(4).base,
    '03': rate(4).vat,
    '04': rate(10).base,
    '06': rate(10).vat,
    '07': rate(21).base,
    '09': rate(21).vat,
    '10': m.intraAdq.base,
    '11': m.intraAdq.vat,
    '12': m.ispOther.base,
    '13': m.ispOther.vat,
    '27': m.totalDevengado,
    '28': m.interiorCorriente.base,
    '29': m.interiorCorriente.vat,
    '30': m.interiorInversion.base,
    '31': m.interiorInversion.vat,
    '36': m.intraCorriente.base,
    '37': m.intraCorriente.vat,
    '38': m.intraInversion.base,
    '39': m.intraInversion.vat,
    '40': m.rectificacion.base,
    '41': m.rectificacion.vat,
    '45': m.totalDeducible,
    '46': m.resultado,
    '59': m.entregasUE,
    '120': m.noSujetas,
    '110': before,
    '78': m.compensadoAnterior,
    '87': round2(before - m.compensadoAnterior),
    '69': m.resultadoFinal,
    '71': m.resultadoFinal,
  }
}

export function myBoxes130(m: Model130): Record<string, number> {
  return {
    '01': m.ingresos,
    '02': m.gastos,
    '03': m.rendimiento,
    '04': m.cuota,
    '05': m.anteriores,
    '06': m.retenciones,
    '07': m.resultado07,
    '13': m.deduccion110,
    '19': round2(Math.max(0, m.resultado07) - m.deduccion110),
  }
}

export function myBoxesWithholding(kind: '111' | '115', m: { perceptores: number; base: number; retenciones: number }): Record<string, number> {
  return kind === '111'
    ? {
        '07': m.perceptores,
        '08': m.base,
        '09': m.retenciones,
        '28': m.retenciones,
        '30': m.retenciones,
      }
    : {
        '01': m.perceptores,
        '02': m.base,
        '03': m.retenciones,
        '05': m.retenciones,
      }
}

export function myBoxes390(m: ReturnType<typeof model390>): Record<string, number> {
  return {
    '47': m.totalDevengado,
    '64': m.totalDeducible,
    '65': round2(m.totalDevengado - m.totalDeducible),
    '86': m.resultado,
    '99': round2(m.devengado.reduce((s, d) => s + d.base, 0)),
    '103': m.entregasUE,
    '108': m.volumen,
  }
}

export function myBoxes100(r: RentaResult): Record<string, number> {
  const a = r.actividad
  const t = r.trabajo
  const out: Record<string, number> = {
    '0180': a.ingresos,
    '0218': a.gastos,
    '0222': a.dificilJustificacion,
    '0223': round2(a.gastos + a.dificilJustificacion),
    '0224': a.rendimiento,
    '0233': a.reduccion,
    '0234': a.reduccionInicio,
    '0235': a.neto,
    '0435': round2(r.baseLiquidable + r.pension),
    '0500': r.baseLiquidable,
    '0545': r.cuotaEstatal,
    '0546': r.cuotaAutonomica,
    '0587': r.cuotaLiquida,
    '0599': r.retencionesActividad,
    '0604': r.pagos130,
    '0609': round2(r.retencionesActividad + r.retencionesTrabajo + r.pagos130),
    '0610': r.resultado,
    '0670': r.resultado,
  }
  if (t.ingresos > 0)
    Object.assign(out, {
      '0012': t.ingresos,
      '0013': t.cotizaciones,
      '0019': t.otrosGastos,
      '0022': t.rendimiento,
      '0025': t.neto,
      '0596': r.retencionesTrabajo,
    })
  return out
}

/* ───────────── Comparación ───────────── */

export interface BoxDiff {
  n: string
  label: string
  mine: number | null
  theirs: number
  delta: number | null
}

/** Casillas presentadas que la app también calcula, comparadas con las mías (difieren si es más de 1 céntimo). */
export function compareBoxes(model: FilingModel, mine: Record<string, number>, theirs: Record<string, number> | undefined): { diffs: BoxDiff[]; checked: number } {
  if (!theirs) return { diffs: [], checked: 0 }
  const diffs: BoxDiff[] = []
  let checked = 0
  for (const [n, raw] of Object.entries(theirs)) {
    const v = Number(raw)
    const m = mine[n]
    // Las casillas que la app no calcula se listan aparte (ExtraBoxes), no cuentan como diferencia
    if (m == null) continue
    checked++
    if (Math.abs(m - v) > 0.01)
      diffs.push({
        n,
        label: boxLabel(model, n),
        mine: m,
        theirs: v,
        delta: round2(v - m),
      })
  }
  const order = (n: string) => {
    const i = MODEL_BOXES[model].findIndex((b) => b.n === n)
    return i < 0 ? 999 : i
  }
  diffs.sort((a, b) => order(a.n) - order(b.n))
  return { diffs, checked }
}
