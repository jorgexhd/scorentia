import { addDays, format } from 'date-fns'
import { db, uid } from './db'
import { formatCode } from './sales'
import { docTotals, expenseTotals } from './tax'
import { generateRecurring } from './recurring'
import { mergeSettings } from './defaults'
import type { Contact, DocLine, Expense, Item, Movement, Project, SalesDoc } from './types'

/** Datos de ejemplo (todos ficticios) con fechas relativas a hoy. */
export async function loadDemoData() {
  const today = new Date()
  const ago = (days: number) => format(addDays(today, -days), 'yyyy-MM-dd')
  const ahead = (days: number) => format(addDays(today, days), 'yyyy-MM-dd')

  const [settingsRows, stages, workflows, statuses] = await Promise.all([db.list('settings'), db.list('stages'), db.list('workflows'), db.list('workflow_statuses')])
  const settings = mergeSettings(settingsRows[0]?.data)
  const sortedStages = [...stages].sort((a, b) => a.position - b.position)
  const wfCues = workflows.find((w) => w.is_default) ?? workflows[0]
  const wfAlbum = workflows.find((w) => w.id !== wfCues?.id) ?? wfCues
  const statusList = (wfId: string | undefined) =>
    statuses
      .filter((s) => s.workflow_id === wfId)
      .sort((a, b) => sortedStages.findIndex((x) => x.id === a.stage_id) - sortedStages.findIndex((x) => x.id === b.stage_id) || a.position - b.position)

  /* ── Contactos ── */
  const c = (p: Partial<Contact>): Partial<Contact> => ({ id: uid(), kind: 'client', is_company: true, currency: 'EUR', language: 'es', tax_regime: 'auto', tags: [], active: true, ...p })
  const northbeam = c({ name: 'Northbeam Music Publishing', legal_name: 'Northbeam Music Publishing LLC', country: 'US', currency: 'USD', language: 'en', tax_id: '84-1234567', city: 'Los Angeles', province: 'CA', email: 'ar@northbeam.example', payment_days: 45, tags: ['publisher'] })
  const faro = c({ name: 'Faro Audiovisual', legal_name: 'Faro Audiovisual SL', country: 'ES', tax_id: 'B12345678', city: 'Madrid', province: 'Madrid', email: 'produccion@faro.example', payment_days: 30, tags: ['tráiler', 'agencia'] })
  const kraken = c({ name: 'Kraken Trailer House', legal_name: 'Kraken Trailers Ltd', country: 'GB', currency: 'GBP', language: 'en', tax_id: 'GB987654321', city: 'London', email: 'music@kraken.example', tags: ['tráiler'] })
  const pixel = c({ name: 'Pixelwald Games', legal_name: 'Pixelwald Games GmbH', country: 'DE', language: 'en', vat_number: 'DE123456789', city: 'Berlin', email: 'audio@pixelwald.example', tags: ['videojuegos'] })
  const sonora = c({ kind: 'supplier', name: 'Sonora Estudios', legal_name: 'Sonora Estudios SL', country: 'ES', tax_id: 'B87654321', city: 'Madrid' })
  const samples = c({ kind: 'supplier', name: 'Orchestral Samples Co.', legal_name: 'Orchestral Samples Ltd', country: 'GB', currency: 'GBP', language: 'en' })
  const mezcla = c({ kind: 'supplier', name: 'Laura Méndez · Mezcla', legal_name: 'Laura Méndez Ruiz', country: 'ES', tax_id: '12345678Z', is_company: true })
  const asesoria = c({ kind: 'supplier', name: 'Asesoría Lumen', legal_name: 'Lumen Asesores SL', country: 'ES', tax_id: 'B11223344' })
  const klang = c({ kind: 'supplier', name: 'Klangwerk Musikhaus', legal_name: 'Klangwerk Musikhaus GmbH', country: 'DE', vat_number: 'DE998877665', city: 'Hamburg' })
  const wellen = c({ kind: 'supplier', name: 'Wellenform Audio', legal_name: 'Wellenform Audio GmbH', country: 'DE', vat_number: 'DE112233445', city: 'Köln', language: 'en' })
  const contacts = [northbeam, faro, kraken, pixel, sonora, samples, mezcla, asesoria, klang, wellen]
  await db.insertMany('contacts', contacts)

  /* ── Cuenta ── */
  const account = { id: uid(), name: 'Cuenta negocio', kind: 'bank' as const, iban: 'ES00 0000 0000 0000 0000 0000', currency: 'EUR', initial_balance: 6500, initial_date: ago(330), archived: false, color: null }
  await db.insert('accounts', account)

  /* ── Proyectos y cues ── */
  const projects: Partial<Project>[] = []
  const items: Partial<Item>[] = []
  const mkProject = (p: Partial<Project>, wfId: string | undefined, titles: string[], progress: number[], extra: (i: number) => Partial<Item> = () => ({})) => {
    const id = uid()
    projects.push({ id, workflow_id: wfId ?? null, archived: false, tags: [], position: projects.length, currency: 'EUR', stage_override: null, color: null, ...p })
    const sl = statusList(wfId)
    titles.forEach((title, i) => {
      const st = sl[Math.min(sl.length - 1, Math.round(progress[i] * (sl.length - 1)))]
      items.push({ id: uid(), project_id: id, status_id: st?.id ?? null, title, number: i + 1, position: i + 1, tags: [], completed_at: progress[i] >= 1 ? new Date().toISOString() : null, ...extra(i) })
    })
    return id
  }
  const pAlbum = mkProject(
    { name: 'Epic Hybrid Vol. 3', client_id: northbeam.id!, type: 'Álbum de librería', budget: 6000, currency: 'USD', start_date: ago(40), due_date: ahead(24), description: 'Álbum de 10 temas híbridos (orquesta + sintes) para tráiler. Entregar máster, stems (4 grupos), versiones 30/60 y metadatos.' },
    wfAlbum?.id,
    ['Rise of the Ninth', 'Ashes Over Valor', 'Iron Requiem', 'The Long Dawn', 'Shatterpoint', 'Hollow Crown', 'Last Light Protocol', 'Echoes of Titans', 'Undertow', 'Kingdom Fall'],
    [1, 1, 1, 0.85, 0.7, 0.55, 0.45, 0.3, 0.15, 0],
    (i) => ({ bpm: [120, 90, 140, 76, 128, 100, 132, 84, 110, 95][i], musical_key: ['D min', 'C min', 'E min', 'F maj', 'G min', 'A min', 'C# min', 'Bb min', 'F min', 'D maj'][i], duration: ['2:31', '2:48', '2:15', '3:02', '2:22', '2:40', '2:19', '2:55', '2:33', '2:44'][i] }),
  )
  const pTrailer = mkProject(
    { name: 'Tráiler «Las horas quietas»', client_id: faro.id!, type: 'Tráiler', budget: 2400, start_date: ago(12), due_date: ahead(5), description: 'Tráiler teaser (1:10) y spot TV (0:30). Tono íntimo que crece a épico en el último tercio.' },
    wfCues?.id,
    ['1M1 · Teaser 1:10', '1M2 · Spot TV 0:30', '1M3 · Versión redes 0:15'],
    [0.75, 0.5, 0.1],
    (i) => ({ due_date: [ahead(2), ahead(5), ahead(9)][i], fee: [1400, 700, 300][i], duration: ['1:10', '0:30', '0:15'][i] }),
  )
  const pGame = mkProject(
    { name: 'OST «Moss & Iron»', client_id: pixel.id!, type: 'Videojuego', budget: 9000, start_date: ago(120), due_date: ahead(60), description: 'Banda sonora adaptativa: exploración, combate (3 capas de intensidad) y menús. Entrega en loops para Wwise.' },
    wfCues?.id,
    ['Main Theme', 'Forest Exploration (loop)', 'Combat · capa 1', 'Combat · capa 2', 'Boss · Iron Warden', 'Credits'],
    [1, 0.8, 0.6, 0.45, 0.2, 0],
    (i) => ({ due_date: i < 2 ? null : ahead(10 + i * 7), fee: 1500 }),
  )
  mkProject(
    { name: 'Trailer pack Kraken', client_id: kraken.id!, type: 'Tráiler', budget: 2500, currency: 'GBP', start_date: ago(230), due_date: ago(200) },
    wfCues?.id,
    ['Hit Me Like Thunder', 'Braams & Risers kit', 'Pulse Driver'],
    [1, 1, 1],
  )
  await db.insertMany('projects', projects)
  await db.insertMany('items', items)

  /* ── Ventas ── */
  const s = settings
  const counters = new Map<string, number>()
  const docs: SalesDoc[] = []
  const movements: Partial<Movement>[] = []
  const line = (concept: string, price: number, vat: number, irpf: number): DocLine => ({ id: uid(), concept, qty: 1, price, discount: 0, vat, irpf })
  const invoice = (o: { contact: Partial<Contact>; daysAgo: number; lines: DocLine[]; regime: SalesDoc['tax_regime']; currency?: string; rate?: number; paidAfter?: number | null; project?: string; type?: SalesDoc['doc_type']; status?: SalesDoc['status']; category?: string; meta?: SalesDoc['meta']; code?: string }) => {
    const issue = ago(o.daysAgo)
    const type = o.type ?? 'invoice'
    const year = Number(issue.slice(0, 4))
    const series = type === 'royalty' ? '' : s.invoicing.series[type as 'invoice' | 'quote']
    let number: number | null = null
    let code: string | null = o.code ?? null
    if (type !== 'royalty') {
      const k = `${type}-${year}`
      number = (counters.get(k) ?? 0) + 1
      counters.set(k, number)
      code = formatCode(s.invoicing.number_format, series, year, number, s.invoicing.number_padding)
    }
    const doc: SalesDoc = {
      id: uid(),
      doc_type: type,
      series,
      number,
      code,
      contact_id: o.contact.id!,
      project_id: o.project ?? null,
      issue_date: issue,
      due_date: type === 'royalty' ? null : format(addDays(new Date(issue), o.contact.payment_days ?? 30), 'yyyy-MM-dd'),
      status: o.status ?? 'issued',
      currency: o.currency ?? 'EUR',
      exchange_rate: o.rate ?? 1,
      language: (o.contact.language as 'es' | 'en') ?? 'es',
      tax_regime: o.regime,
      category: o.category ?? 'composicion',
      lines: o.lines,
      notes: null,
      footer: null,
      rectifies_id: null,
      converted_from_id: null,
      foreign_withholding: 0,
      meta: o.meta ?? {},
    } as SalesDoc
    docs.push(doc)
    if (o.paidAfter != null) {
      const t = docTotals(doc)
      movements.push({ id: uid(), account_id: account.id, date: ago(Math.max(0, o.daysAgo - o.paidAfter)), amount: Math.round(t.total * doc.exchange_rate * 100) / 100, concept: `Cobro ${code ?? 'liquidación'}`, invoice_id: doc.id, expense_id: null, doc_amount: t.total, kind: 'payment', transfer_id: null, notes: null })
    }
    return doc
  }
  const irpf = s.taxes.irpf_retention
  invoice({ contact: northbeam, daysAgo: 320, lines: [line('Epic Hybrid Vol. 2 — 50 % on delivery', 3000, 0, 0)], regime: 'export', currency: 'USD', rate: 0.92, paidAfter: 40, category: 'libreria' })
  invoice({ contact: faro, daysAgo: 290, lines: [line('Música original tráiler «Marea»', 1800, 21, irpf)], regime: 'national', paidAfter: 28 })
  invoice({ contact: kraken, daysAgo: 205, lines: [line('Trailer pack — 3 custom tracks', 2500, 0, 0)], regime: 'export', currency: 'GBP', rate: 1.17, paidAfter: 20 })
  invoice({ contact: pixel, daysAgo: 115, lines: [line('OST «Moss & Iron» — milestone 1 (main theme + exploration)', 4500, 0, 0)], regime: 'eu_reverse', paidAfter: 25, project: pGame })
  invoice({ contact: northbeam, daysAgo: 150, lines: [line('Epic Hybrid Vol. 2 — final 50 %', 3000, 0, 0)], regime: 'export', currency: 'USD', rate: 0.91, paidAfter: 45, category: 'libreria' })
  invoice({ contact: faro, daysAgo: 95, lines: [line('Adaptación spot TV 30"', 1200, 21, irpf)], regime: 'national', paidAfter: 30 })
  invoice({ contact: pixel, daysAgo: 48, lines: [line('OST «Moss & Iron» — milestone 2 (combat system)', 4500, 0, 0)], regime: 'eu_reverse', paidAfter: null, project: pGame })
  invoice({ contact: northbeam, daysAgo: 20, lines: [line('Epic Hybrid Vol. 3 — 50 % advance', 3000, 0, 0)], regime: 'export', currency: 'USD', rate: 0.86, paidAfter: null, project: pAlbum, category: 'libreria' })
  invoice({ contact: faro, daysAgo: 6, type: 'quote', status: 'sent', lines: [line('Tráiler «Las horas quietas» — teaser 1:10', 1400, 21, irpf), line('Spot TV 0:30', 700, 21, irpf), line('Versión redes 0:15', 300, 21, irpf)], regime: 'national', project: pTrailer })
  invoice({ contact: northbeam, daysAgo: 70, type: 'royalty', lines: [line('Royalties editoriales — sync placements', 640, 0, 0)], regime: 'export', currency: 'USD', rate: 0.9, paidAfter: 3, category: 'royalties_editoriales', code: 'NB-2H', meta: { period: '1.er semestre', right_type: 'sync', gross: 800, commission: 160, territory: 'Mundial', works: 'Rise of the Ninth, Iron Requiem' } })
  await db.insertMany('sales_docs', docs)

  /* ── Gastos ── */
  const expenses: Partial<Expense>[] = []
  const exp = (o: Partial<Expense> & { daysAgo: number; paid?: boolean }) => {
    const { daysAgo, paid = true, ...rest } = o
    const e = {
      id: uid(),
      contact_id: null,
      project_id: null,
      date: ago(daysAgo),
      due_date: null,
      number: null,
      category: 'software',
      vat_rate: 21,
      irpf_rate: 0,
      tax_regime: 'national',
      deductible_pct: 100,
      vat_deductible: true,
      currency: 'EUR',
      exchange_rate: 1,
      is_asset: false,
      asset_type: null,
      asset_rate: null,
      notes: null,
      tags: [],
      recurrence: null,
      template_id: null,
      meta: {},
      concept: '',
      base: 0,
      ...rest,
    } as Expense
    expenses.push(e)
    if (paid && !e.recurrence) {
      const t = expenseTotals(e)
      movements.push({ id: uid(), account_id: account.id, date: e.date, amount: -Math.round(t.total * e.exchange_rate * 100) / 100, concept: `Pago ${e.concept}`, invoice_id: null, expense_id: e.id, doc_amount: t.total, kind: 'payment', transfer_id: null, notes: null })
    }
  }
  exp({ daysAgo: 0, concept: 'Cuota de autónomos', category: 'seguridad_social', base: 310, vat_rate: 0, tax_regime: 'no_vat', recurrence: { freq: 'monthly', next: ago(300), until: null, active: true } })
  exp({ daysAgo: 0, concept: 'Alquiler estudio', contact_id: sonora.id!, category: 'alquiler', base: 350, irpf_rate: 19, recurrence: { freq: 'monthly', next: ago(290), until: null, active: true } })
  exp({ daysAgo: 0, concept: 'Gestoría trimestral', contact_id: asesoria.id!, category: 'gestoria', base: 90, recurrence: { freq: 'quarterly', next: ago(250), until: null, active: true } })
  exp({ daysAgo: 220, concept: 'Ordenador para el estudio', category: 'equipo_informatico', base: 2400, is_asset: true, asset_type: 'computer', asset_rate: 26, number: 'A-2231' })
  exp({ daysAgo: 240, concept: 'Librería orquestal (licencia)', contact_id: samples.id!, category: 'librerias', base: 449, currency: 'GBP', exchange_rate: 1.17, tax_regime: 'import_reverse' })
  exp({ daysAgo: 130, concept: 'Mezcla OST milestone 1', contact_id: mezcla.id!, category: 'colaboradores', base: 600, irpf_rate: 15, project_id: pGame })
  exp({ daysAgo: 60, concept: 'Monitores de estudio', category: 'equipo_musical', base: 980, is_asset: true, asset_type: 'equipment', asset_rate: 12 })
  exp({ daysAgo: 35, concept: 'Suscripción DAW (anual)', category: 'suscripciones', base: 199, tax_regime: 'import_reverse', currency: 'USD', exchange_rate: 0.87 })
  exp({ daysAgo: 95, concept: 'Sintetizador analógico', contact_id: klang.id!, category: 'equipo_musical', base: 1290, is_asset: true, asset_type: 'equipment', asset_rate: 12, tax_regime: 'eu_reverse', meta: { eu_kind: 'goods' }, number: 'KW-55102' })
  exp({ daysAgo: 70, concept: 'Plugin de reverb (licencia)', contact_id: wellen.id!, category: 'software', base: 149, tax_regime: 'eu_reverse', meta: { eu_kind: 'services' } })
  exp({ daysAgo: 8, concept: 'Mezcla álbum Epic Hybrid Vol. 3 (1/2)', contact_id: mezcla.id!, category: 'colaboradores', base: 900, irpf_rate: 15, project_id: pAlbum, paid: false, due_date: ahead(22) })
  await db.insertMany('expenses', expenses)
  await db.insertMany('movements', movements)
  await generateRecurring()

  // Pagar las cuotas recurrentes generadas
  const generated = (await db.list('expenses')).filter((e) => e.template_id && expenses.some((t) => t.id === e.template_id))
  const payMovs: Partial<Movement>[] = generated.map((e) => {
    const t = expenseTotals(e)
    return { id: uid(), account_id: account.id, date: e.date, amount: -Math.round(t.total * 100) / 100, concept: `Pago ${e.concept}`, invoice_id: null, expense_id: e.id, doc_amount: t.total, kind: 'payment', transfer_id: null, notes: null }
  })
  if (payMovs.length) await db.insertMany('movements', payMovs)

  /* ── Nóminas (trabajo por cuenta ajena, ficticio) ── */
  const slip = (daysAgo: number) => {
    const d = ago(daysAgo)
    return { id: uid(), employer_id: null, employer_name: 'Logística Norte SL', employer_tax_id: 'B55667788', kind: 'payslip' as const, date: d, period_start: `${d.slice(0, 7)}-01`, period_end: d, gross: 1400, in_kind: 0, exempt: 0, ss_employee: 91, irpf_withheld: 126, irpf_rate: 9, net: 1183, notes: null }
  }
  await db.insertMany('payrolls', [slip(160), slip(130), slip(100)])

  await db.insertMany('activity', [
    { id: uid(), project_id: pAlbum, item_id: null, entity_type: 'project', entity_id: pAlbum, message: 'Subida la versión 3 de «Rise of the Ninth»' },
    { id: uid(), project_id: pTrailer, item_id: null, entity_type: 'project', entity_id: pTrailer, message: 'Brief recibido para el teaser' },
    { id: uid(), project_id: pGame, item_id: null, entity_type: 'project', entity_id: pGame, message: '«Combat · capa 1» pasa a Mezcla' },
  ])
}
