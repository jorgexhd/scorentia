import type { Category, SettingsData, Stage, Workflow, WorkflowStatus } from './types'

export const DEFAULT_INCOME_CATEGORIES: Category[] = [
  { id: 'composicion', name: 'Composición por encargo', account: '705' },
  { id: 'produccion', name: 'Producción musical', account: '705' },
  { id: 'sincronizacion', name: 'Sincronización', account: '705' },
  { id: 'licencias', name: 'Licencias musicales', account: '705' },
  { id: 'libreria', name: 'Música de librería / publisher', account: '705' },
  { id: 'royalties_editoriales', name: 'Royalties editoriales', account: '705' },
  { id: 'derechos_autor', name: 'Derechos de autor (SGAE…)', account: '705' },
  { id: 'streaming', name: 'Streaming y distribución', account: '705' },
  { id: 'servicios', name: 'Servicios profesionales', account: '705' },
  { id: 'otros', name: 'Otros ingresos', account: '759' },
]

export const DEFAULT_EXPENSE_CATEGORIES: Category[] = [
  { id: 'equipo_informatico', name: 'Equipamiento informático', account: '629' },
  { id: 'equipo_musical', name: 'Equipamiento musical', account: '629' },
  { id: 'software', name: 'Software y plugins', account: '629' },
  { id: 'librerias', name: 'Librerías de sonido', account: '629' },
  { id: 'suscripciones', name: 'Suscripciones', account: '629' },
  { id: 'colaboradores', name: 'Colaboradores (músicos, mezcla, máster)', account: '607' },
  { id: 'seguridad_social', name: 'Cuota de autónomos', account: '642' },
  { id: 'gestoria', name: 'Gestoría y asesoría', account: '623' },
  { id: 'alquiler', name: 'Alquiler de estudio', account: '621' },
  { id: 'reparaciones', name: 'Reparaciones y mantenimiento', account: '622' },
  { id: 'telecomunicaciones', name: 'Internet y telefonía', account: '629' },
  { id: 'suministros', name: 'Suministros', account: '628' },
  { id: 'formacion', name: 'Formación', account: '629' },
  { id: 'viajes', name: 'Viajes y desplazamientos', account: '629' },
  { id: 'comisiones', name: 'Comisiones bancarias', account: '626' },
  { id: 'marketing', name: 'Marketing y publicidad', account: '627' },
  { id: 'seguros', name: 'Seguros', account: '625' },
  { id: 'cuotas', name: 'Cuotas y asociaciones', account: '629' },
  { id: 'tributos', name: 'Tributos y tasas', account: '631' },
  { id: 'otros', name: 'Otros gastos', account: '629' },
]

/** Tipos de proyecto. Además, al crear un proyecto se puede escribir otro («Otro…»). */
export const DEFAULT_PROJECT_TYPES = ['Álbum', 'Custom']

/** Lista que venía por defecto en versiones anteriores: si no se tocó, se cambia por la nueva. */
const OLD_DEFAULT_PROJECT_TYPES = ['Tráiler', 'Serie / TV', 'Película', 'Videojuego', 'Publicidad', 'Álbum / librería', 'Documental', 'Sound design', 'Otro']

export const DEFAULT_SETTINGS: SettingsData = {
  profile: {
    name: '',
    legal_name: '',
    tax_id: '',
    vat_number: '',
    address: '',
    city: '',
    postal_code: '',
    province: '',
    country: 'ES',
    email: '',
    phone: '',
    website: '',
    iban: '',
    swift: '',
    logo_path: null,
  },
  invoicing: {
    series: { invoice: 'F', credit_note: 'R', quote: 'P', proforma: 'PF' },
    number_format: '{S}{YYYY}-{N}',
    number_padding: 3,
    default_due_days: 30,
    default_language: 'es',
    default_notes: '',
    footer: '',
  },
  taxes: {
    vat_default: 21,
    irpf_retention: 7,
    activity_start: null,
    model130_rate: 20,
    foreign_reserve_rate: 20,
    hard_to_justify: true,
    hard_to_justify_rate: 5,
    hard_to_justify_cap: 2000,
    art110_deduction: false,
    region_note: '',
    roi: false,
    region: 'generic',
    region_scale: [],
    descendants: 0,
    descendants_under3: 0,
    start_reduction_years: [],
  },
  reta: { base: null, monthly_quota: null, flat_rate_until: null },
  forecast: { method: 'run_rate', extra_income: 0, extra_expenses: 0, pension: 0 },
  reserve: { rate: 20, months: {} },
  ai: { enabled: false, api_key: '', last: null },
  home: { periods: [] },
  debts: [],
  accounts: ['Banco', 'PayPal', 'Wise', 'Revolut'],
  filings: {},
  income_categories: DEFAULT_INCOME_CATEGORIES,
  expense_categories: DEFAULT_EXPENSE_CATEGORIES,
  project_types: DEFAULT_PROJECT_TYPES,
  goals: { yearly_income: null },
  onboarded: false,
}

/** Completa ajustes guardados con valores nuevos que hayan aparecido en versiones posteriores. */
export function mergeSettings(data: Partial<SettingsData> | null | undefined): SettingsData {
  const d = data ?? {}
  return {
    ...DEFAULT_SETTINGS,
    ...d,
    profile: { ...DEFAULT_SETTINGS.profile, ...(d.profile ?? {}) },
    invoicing: {
      ...DEFAULT_SETTINGS.invoicing,
      ...(d.invoicing ?? {}),
      series: { ...DEFAULT_SETTINGS.invoicing.series, ...(d.invoicing?.series ?? {}) },
    },
    taxes: { ...DEFAULT_SETTINGS.taxes, ...(d.taxes ?? {}) },
    goals: { ...DEFAULT_SETTINGS.goals, ...(d.goals ?? {}) },
    reta: { ...DEFAULT_SETTINGS.reta, ...(d.reta ?? {}) },
    forecast: { ...DEFAULT_SETTINGS.forecast, ...(d.forecast ?? {}) },
    reserve: { ...DEFAULT_SETTINGS.reserve, ...(d.reserve ?? {}), months: { ...(d.reserve?.months ?? {}) } },
    ai: { ...DEFAULT_SETTINGS.ai, ...(d.ai ?? {}) },
    home: { periods: [...(d.home?.periods ?? [])] },
    debts: [...(d.debts ?? [])],
    accounts: d.accounts?.length ? d.accounts : DEFAULT_SETTINGS.accounts,
    filings: { ...(d.filings ?? {}) },
    income_categories: d.income_categories?.length ? d.income_categories : DEFAULT_INCOME_CATEGORIES,
    expense_categories: d.expense_categories?.length ? d.expense_categories : DEFAULT_EXPENSE_CATEGORIES,
    project_types: d.project_types?.length && JSON.stringify(d.project_types) !== JSON.stringify(OLD_DEFAULT_PROJECT_TYPES) ? d.project_types : DEFAULT_PROJECT_TYPES,
  }
}

/** Estados generales y plantillas iniciales (editables en Ajustes → Flujo de trabajo). */
export function defaultWorkflowSeed(id: () => string) {
  const stages: Omit<Stage, 'user_id' | 'created_at' | 'updated_at'>[] = [
    { id: id(), name: 'Por hacer', color: 'violet', position: 0, is_done: false },
    { id: id(), name: 'En producción', color: 'warning', position: 1, is_done: false },
    { id: id(), name: 'En revisión', color: 'info', position: 2, is_done: false },
    { id: id(), name: 'Entregado', color: 'success', position: 3, is_done: true },
  ]
  const [todo, prod, review, done] = stages
  const cues: Omit<Workflow, 'user_id'> = {
    id: id(),
    name: 'Audiovisual (cues)',
    description: 'Tráiler, TV, cine, publicidad y videojuegos.',
    item_label: 'Cue',
    item_label_plural: 'Cues',
    is_default: true,
    position: 0,
  }
  const album: Omit<Workflow, 'user_id'> = {
    id: id(),
    name: 'Álbum / publisher',
    description: 'Álbumes de librería y encargos para publishers.',
    item_label: 'Canción',
    item_label_plural: 'Canciones',
    is_default: false,
    position: 1,
  }
  const mk = (workflow_id: string, list: [string, Stage['id']][]) =>
    list.map(([name, stage_id], i) => ({ id: id(), workflow_id, stage_id, name, position: i })) as Omit<
      WorkflowStatus,
      'user_id'
    >[]

  const statuses = [
    ...mk(cues.id, [
      ['Pendiente de brief', todo.id],
      ['Brief recibido', todo.id],
      ['Boceto / demo', prod.id],
      ['Composición', prod.id],
      ['Producción y orquestación', prod.id],
      ['Mezcla', prod.id],
      ['Cambios solicitados', prod.id],
      ['Enviado al cliente', review.id],
      ['Aprobado · pendiente de entrega', review.id],
      ['Máster y stems entregados', done.id],
    ]),
    ...mk(album.id, [
      ['Idea', todo.id],
      ['Composición', prod.id],
      ['Producción', prod.id],
      ['Mezcla', prod.id],
      ['Cambios solicitados', prod.id],
      ['Enviada al publisher', review.id],
      ['Aprobada', review.id],
      ['Máster, stems y metadatos entregados', done.id],
    ]),
  ]
  return { stages, workflows: [cues, album], statuses }
}

export const STAGE_COLORS = ['violet', 'info', 'warning', 'accent', 'success', 'danger', 'neutral'] as const
