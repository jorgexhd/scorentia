// Recomendaciones fiscales basadas en reglas (sin IA): avisos y acciones legales
// para pagar lo justo. Cada una explica el porqué y, si se puede, el ahorro.
import { countryZone } from './countries'
import type { Forecast } from './forecast'
import { fmtDate, money, round2 } from './format'
import { PENSION_LIMIT, reducedRetentionUntil } from './irpf'
import { nextBaseChangeDate } from './reta'
import { activityTotals, docTotals, incomeDocsIn, type FinanceCtx } from './tax'

export interface Advice {
  id: string
  tone: 'warning' | 'info' | 'success'
  title: string
  body: string
  saving?: number
  link?: { to: string; label: string }
}

export function buildAdvice(ctx: FinanceCtx, f: Forecast): Advice[] {
  const out: Advice[] = []
  const s = ctx.settings
  const { today, year } = f
  const marginal = f.renta.tipoMarginal / 100

  // 1. Retención reducida del 7 %
  const until = reducedRetentionUntil(s.taxes.activity_start)
  if (!s.taxes.activity_start)
    out.push({
      id: 'activity-start',
      tone: 'info',
      title: 'Indica tu fecha de alta como autónomo',
      body: 'Con ella sé hasta cuándo puedes aplicar la retención reducida del 7 % (año de alta y los dos siguientes) y calculo los meses de cotización.',
      link: { to: '/ajustes?s=impuestos', label: 'Ir a Ajustes' },
    })
  else if (until && today > until && s.taxes.irpf_retention < 15)
    out.push({
      id: 'retention-15',
      tone: 'warning',
      title: 'Ya no te corresponde la retención del 7 %',
      body: `El 7 % se aplica el año de alta y los dos siguientes (hasta el ${fmtDate(until)}). Desde entonces tus facturas a clientes españoles deben llevar un 15 % de retención. Cámbialo en Ajustes → Impuestos.`,
      link: { to: '/ajustes?s=impuestos', label: 'Cambiar retención' },
    })
  else if (until && today <= until) {
    const monthsLeft = (new Date(until).getTime() - new Date(today).getTime()) / (30.44 * 86400000)
    out.push({
      id: 'retention-7',
      tone: monthsLeft < 3 ? 'warning' : 'info',
      title: `Retención del 7 % hasta el ${fmtDate(until)}`,
      body:
        monthsLeft < 3
          ? 'Te quedan menos de tres meses: a partir de esa fecha tendrás que facturar con un 15 % y tu cliente retendrá más. Recuerda comunicárselo.'
          : 'Recuerda que el 7 % hay que comunicarlo por escrito a cada cliente español. Retener menos no es pagar menos: la diferencia se ajusta en la renta.',
    })
  }

  // 2. Cuota de autónomos
  const r = f.reta
  if (!r.currentBase)
    out.push({
      id: 'reta-config',
      tone: 'info',
      title: 'Indica tu cuota de autónomos',
      body: `Con tus rendimientos previstos te corresponde el tramo ${r.bracket.n} de la tabla ${r.bracket.table} (${money(r.computableMonthly)} al mes). La cuota mínima de ese tramo es ${money(r.recommendedQuota)}/mes. Añade tu cuota actual en Ajustes para calcular la regularización.`,
      link: { to: '/ajustes?s=impuestos', label: 'Añadir cuota' },
    })
  else if (r.regularization > 50)
    out.push({
      id: 'reta-low',
      tone: 'warning',
      title: 'Tu cuota de autónomos se queda corta',
      body: `Cotizas por una base de ${money(r.currentBase)} y tus rendimientos previstos (${money(r.computableMonthly)}/mes) están en el tramo ${r.bracket.n}, cuya base mínima es ${money(r.bracket.min)}. Si no la subes, la Seguridad Social te reclamará unos ${money(r.regularization)} de golpe. Puedes cambiar la base en Import@ss; un cambio pedido hoy tendría efecto el ${fmtDate(nextBaseChangeDate(today))}.`,
    })
  else if (r.regularization < -50)
    out.push({
      id: 'reta-high',
      tone: 'info',
      title: 'Estás cotizando por encima de tu tramo',
      body: `Tu base (${money(r.currentBase)}) supera la máxima de tu tramo previsto (${money(r.bracket.max)}). La Seguridad Social te devolverá unos ${money(-r.regularization)}. Si prefieres liquidez ahora, puedes bajar la base; cotizar más mejora tu futura pensión.`,
    })
  else
    out.push({
      id: 'reta-ok',
      tone: 'success',
      title: 'Tu cuota de autónomos encaja con tu tramo',
      body: `Tramo ${r.bracket.n} (${r.bracket.table}): base entre ${money(r.bracket.min)} y ${money(r.bracket.max)}. No se espera regularización.`,
    })

  // 3. Plan de pensiones
  const room = Math.max(0, Math.min(PENSION_LIMIT, 0.3 * Math.max(0, f.renta.actividad.rendimiento + f.renta.trabajo.rendimiento)) - f.renta.pension)
  if (marginal >= 0.3 && room > 500 && today.slice(5) >= '09-01' && Number(today.slice(0, 4)) === year)
    out.push({
      id: 'pension',
      tone: 'info',
      title: 'Aportar a un plan de pensiones reduce la base de este año',
      body: `Tu tipo marginal previsto es del ${Math.round(marginal * 100)} %. Las aportaciones hechas antes del 31 de diciembre reducen la base imponible (hasta 1.500 € a planes individuales y 4.250 € más a planes de empleo o PPES para autónomos). Ojo: es un aplazamiento, tributarás cuando lo rescates.`,
      saving: round2(Math.min(room, 1500) * marginal),
    })

  // 4. Gastos de difícil justificación
  if (!s.taxes.hard_to_justify && f.renta.actividad.rendimiento > 0)
    out.push({
      id: 'hard-to-justify',
      tone: 'info',
      title: 'Activa la provisión de gastos de difícil justificación',
      body: 'En estimación directa simplificada puedes deducir un porcentaje del rendimiento neto (5 %, máximo 2.000 €) sin justificarlo. Confirma el porcentaje vigente con tu gestoría.',
      saving: round2(Math.min(f.renta.actividad.rendimiento * 0.05, 2000) * Math.max(0.2, marginal)),
      link: { to: '/ajustes?s=impuestos', label: 'Activar' },
    })

  // 5. ¿Obligado al 130? (70 % con retención el año anterior)
  const prev = activityTotals(ctx, [`${year - 1}-01-01`, `${year - 1}-12-31`])
  if (prev.ingresos > 0) {
    const share = prev.conRetencion / prev.ingresos
    if (share >= 0.7)
      out.push({
        id: '130-exempt',
        tone: 'success',
        title: 'Podrías no tener que presentar el modelo 130',
        body: `En ${year - 1} el ${Math.round(share * 100)} % de tus ingresos tuvo retención. Si es al menos el 70 %, no estás obligado a los pagos fraccionados. Coméntalo con tu gestoría.`,
      })
  }

  // 6. Clientes de EE. UU.: formulario W-8BEN
  const usDocs = incomeDocsIn(ctx, [`${year}-01-01`, `${year}-12-31`]).filter((d) => {
    const c = ctx.contacts.find((x) => x.id === d.contact_id)
    return c?.country === 'US'
  })
  if (usDocs.length) {
    const withheld = usDocs.reduce((sum, d) => sum + docTotals(d).withholdingEur, 0)
    out.push({
      id: 'w8ben',
      tone: withheld > 0 ? 'warning' : 'info',
      title: withheld > 0 ? 'Te han retenido impuestos en EE. UU.' : 'Clientes de EE. UU.: ten el W-8BEN al día',
      body:
        withheld > 0
          ? `Llevas ${money(withheld)} retenidos en origen. Guarda los certificados (formulario 1042-S): se descuentan en la renta como deducción por doble imposición internacional. Con el W-8BEN y el convenio España–EE. UU. la retención suele reducirse o eliminarse.`
          : 'Con el formulario W-8BEN (y el convenio de doble imposición) evitas la retención del 30 % en origen. Estos ingresos no llevan retención española: aparta tú el dinero para el 130 y la renta.',
    })
  }

  // 7. Operador intracomunitario
  const euPurchases = ctx.expenses.some((e) => e.tax_regime === 'eu_reverse' && e.date?.startsWith(String(year)))
  const euSales = ctx.docs.some((d) => d.tax_regime === 'eu_reverse' && d.issue_date?.startsWith(String(year)))
  if ((euPurchases || euSales) && !s.taxes.roi)
    out.push({
      id: 'roi',
      tone: 'warning',
      title: 'Operaciones con la UE sin estar marcado como operador intracomunitario',
      body: 'Para comprar o facturar sin IVA a empresas de la UE necesitas estar dado de alta en el ROI (modelo 036) y en el VIES. Si ya lo estás, márcalo en Ajustes → Impuestos.',
      link: { to: '/ajustes?s=impuestos', label: 'Ajustes' },
    })
  else if (euPurchases || euSales)
    out.push({
      id: '349',
      tone: 'info',
      title: 'Presenta el 349 en los trimestres con operaciones con la UE',
      body: 'Las compras sin IVA a proveedores de la UE (y las ventas a clientes de la UE) se declaran en el 303 y también en el 349. En scorentia. lo tienes en Impuestos → 349.',
    })

  // 8. Suministros de casa
  const hasSupplies = ctx.expenses.some((e) => e.category === 'suministros' && e.date?.startsWith(String(year)))
  if (!hasSupplies && f.renta.actividad.ingresos > 0)
    out.push({
      id: 'supplies',
      tone: 'info',
      title: '¿Trabajas desde casa?',
      body: 'Si tienes el estudio en tu vivienda y lo has comunicado (modelo 036), puedes deducir el 30 % de la parte proporcional de luz, agua, gas e internet según los metros afectos a la actividad.',
    })

  // 9. Compras antes de fin de año
  if (Number(today.slice(5, 7)) >= 10 && Number(today.slice(0, 4)) === year && f.renta.tipoMarginal >= 30)
    out.push({
      id: 'year-end',
      tone: 'info',
      title: 'Si vas a comprar equipo, mejor antes del 31 de diciembre',
      body: 'Las compras necesarias para la actividad reducen el rendimiento de este año (y con ello el IRPF y el tramo de autónomos). Los elementos de menos de 300 € se pueden deducir enteros en el año.',
    })

  // 10. VeriFactu
  const hasSpanishInvoices = ctx.docs.some((d) => d.doc_type === 'invoice' && countryZone(ctx.contacts.find((c) => c.id === d.contact_id)?.country ?? 'ES') === 'ES')
  if (hasSpanishInvoices)
    out.push({
      id: 'verifactu',
      tone: 'info',
      title: 'VeriFactu: facturación verificable',
      body: 'Los programas de facturación tendrán que cumplir VeriFactu. Para autónomos la fecha vigente es el 1 de julio de 2027, aunque se habla de nuevos aplazamientos. Cuando llegue, las facturas a clientes españoles deberán emitirse con un sistema adaptado. scorentia. no lo está, así que entonces usa la aplicación gratuita de la AEAT o la de tu gestoría.',
    })

  // 11. Ingresos de EE. UU. / sin retención: recordatorio de reserva
  if (f.projected.ingresos > f.projected.conRetencion)
    out.push({
      id: 'reserve',
      tone: 'info',
      title: `Aparta un ${Math.round(f.reserveRates.noRetention)} % de cada cobro sin retención`,
      body: `El 130 adelanta un 20 % del beneficio, pero tu tipo marginal previsto es del ${Math.round(f.renta.tipoMarginal)} %: la diferencia llega en la renta de junio. De los cobros con retención del ${s.taxes.irpf_retention} %, aparta un ${Math.round(f.reserveRates.withRetention)} % más.`,
    })

  return out
}
