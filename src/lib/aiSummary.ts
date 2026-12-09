// Resumen anónimo y agregado de la situación fiscal para el asesor con IA.
// No incluye nombres, NIF, emails, IBAN ni nombres de clientes o proveedores:
// solo importes redondeados, porcentajes y ajustes fiscales.
import type { Advice } from './advice'
import { countryZone } from './countries'
import type { Forecast } from './forecast'
import { reducedRetentionUntil } from './irpf'
import { activityTotals, docTotals, expenseTotals, incomeDocsIn, expensesIn, type FinanceCtx } from './tax'

const r0 = (n: number) => Math.round(n)

export function buildAiSummary(ctx: FinanceCtx, f: Forecast, advice: Advice[]) {
  const s = ctx.settings
  const year = f.year
  const range: [string, string] = [`${year}-01-01`, `${year}-12-31`]
  const contacts = new Map(ctx.contacts.map((c) => [c.id, c]))

  // Ingresos por tipo de cliente y por categoría
  const byZone: Record<string, { base: number; withRetention: number; docs: number }> = {}
  const byCategory: Record<string, number> = {}
  const catName = new Map(s.income_categories.map((c) => [c.id, c.name]))
  let royaltyDocs = 0
  for (const d of incomeDocsIn(ctx, range)) {
    const t = docTotals(d)
    const c = d.contact_id ? contacts.get(d.contact_id) : undefined
    const zone = c?.country === 'US' ? 'EE. UU.' : countryZone(c?.country ?? 'ES') === 'ES' ? 'España' : countryZone(c?.country ?? 'ES') === 'EU' ? 'UE' : 'Resto del mundo'
    const z = (byZone[zone] ??= { base: 0, withRetention: 0, docs: 0 })
    z.base += t.baseEur
    if (t.irpfEur) z.withRetention += t.baseEur
    z.docs++
    const cat = catName.get(d.category ?? '') ?? 'Sin categoría'
    byCategory[cat] = (byCategory[cat] ?? 0) + t.baseEur
    if (d.doc_type === 'royalty') royaltyDocs++
  }
  const expCat = new Map(s.expense_categories.map((c) => [c.id, c.name]))
  const expensesByCategory: Record<string, number> = {}
  let euGoods = 0
  let euServices = 0
  let nonEuServices = 0
  let assets = 0
  for (const e of expensesIn(ctx, range)) {
    const t = expenseTotals(e)
    const name = expCat.get(e.category) ?? e.category
    expensesByCategory[name] = (expensesByCategory[name] ?? 0) + (e.is_asset ? t.baseEur : t.irpfExpenseEur)
    if (e.tax_regime === 'eu_reverse') e.meta?.eu_kind === 'goods' ? (euGoods += t.baseEur) : (euServices += t.baseEur)
    if (e.tax_regime === 'import_reverse') nonEuServices += t.baseEur
    if (e.is_asset) assets += t.baseEur
  }
  const prev = activityTotals(ctx, [`${year - 1}-01-01`, `${year - 1}-12-31`])
  const roundObj = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r0(v)]).sort((a, b) => Number(b[1]) - Number(a[1])))

  return {
    año: year,
    fecha: f.today,
    perfil: {
      actividad: 'Compositor de música para medios audiovisuales (tráiler, TV, cine, videojuegos). Autónomo en estimación directa simplificada.',
      añoDeAlta: s.taxes.activity_start ? Number(s.taxes.activity_start.slice(0, 4)) : 'desconocido',
      retencionQueAplica: `${s.taxes.irpf_retention} %`,
      retencionReducidaHasta: reducedRetentionUntil(s.taxes.activity_start) ?? 'desconocido',
      operadorIntracomunitario: s.taxes.roi,
      comunidadAutonoma: f.renta.regionLabel,
      hijos: s.taxes.descendants,
      gastosDificilJustificacion: s.taxes.hard_to_justify ? `${s.taxes.hard_to_justify_rate} % (máx. ${s.taxes.hard_to_justify_cap} €)` : 'no aplicados',
      notas:
        'Los clientes de EE. UU. pagan sin factura con IVA ni retención (la gestoría aplica el 20 % en el 130). SGAE emite las facturas por él. Algunas compras a la UE llegan con IVA 0 %.',
    },
    ingresos: {
      registradosEsteAño: r0(f.registered.ingresos),
      previstosAñoCompleto: r0(f.projected.ingresos),
      porTipoDeCliente: Object.fromEntries(
        Object.entries(byZone).map(([k, v]) => [k, { base: r0(v.base), conRetencion: r0(v.withRetention), documentos: v.docs }]),
      ),
      porCategoria: roundObj(byCategory),
      liquidacionesDeRoyalties: royaltyDocs,
      retencionesDeClientes: r0(f.projected.retenciones),
      impuestosRetenidosEnElExtranjero: r0(f.projected.extranjeras),
      añoAnterior: { ingresos: r0(prev.ingresos), gastos: r0(prev.gastos), conRetencion: r0(prev.conRetencion) },
    },
    gastos: {
      previstosAñoCompleto: r0(f.projected.gastos),
      porCategoria: roundObj(expensesByCategory),
      comprasUEBienes: r0(euGoods),
      comprasUEServicios: r0(euServices),
      serviciosFueraUE: r0(nonEuServices),
      inversionesAmortizables: r0(assets),
    },
    nominas: {
      ingresosBrutos: r0(f.renta.trabajo.ingresos),
      cotizaciones: r0(f.renta.trabajo.cotizaciones),
      retenciones: r0(f.renta.retencionesTrabajo),
      pagadores: (ctx.payrolls ?? []).length ? new Set((ctx.payrolls ?? []).filter((p) => (p.period_end ?? p.date).startsWith(String(year))).map((p) => p.employer_tax_id || p.employer_name)).size : 0,
    },
    iva: f.quarters.map((q) => ({ trimestre: `${q.q}T`, estado: q.status, resultado: r0(q.vatFinal) })),
    modelo130: f.quarters.map((q) => ({ trimestre: `${q.q}T`, estado: q.status, aIngresar: r0(q.m130) })),
    rentaPrevista: {
      rendimientoActividad: r0(f.renta.actividad.rendimiento),
      rendimientoTrabajo: r0(f.renta.trabajo.neto),
      planPensiones: r0(f.renta.pension),
      baseLiquidable: r0(f.renta.baseLiquidable),
      cuotaLiquida: r0(f.renta.cuotaLiquida),
      tipoMedio: f.renta.tipoMedio,
      tipoMarginal: f.renta.tipoMarginal,
      resultado: r0(f.renta.resultado),
    },
    cuotaAutonomos: {
      cuotaActual: f.reta.currentQuota,
      baseActual: f.reta.currentBase,
      tarifaPlanaHasta: s.reta.flat_rate_until,
      rendimientoMensualComputable: r0(f.reta.computableMonthly),
      tramo: `${f.reta.bracket.table} ${f.reta.bracket.n}`,
      baseMinimaTramo: f.reta.bracket.min,
      baseMaximaTramo: f.reta.bracket.max,
      regularizacionEstimada: r0(f.reta.regularization),
      tabla: f.reta.tableNote,
    },
    pendienteConHacienda: r0(f.pendingTotal),
    proximosPagos: f.payments.filter((p) => p.status !== 'filed').map((p) => ({ fecha: p.date, concepto: p.title, importe: r0(p.amount), estado: p.status })),
    avisosAutomaticos: advice.map((a) => a.title),
  }
}
