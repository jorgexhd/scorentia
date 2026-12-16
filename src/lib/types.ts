// Modelo de datos de scorentia. Los nombres de campo coinciden con las columnas
// de supabase/schema.sql (snake_case). TABLE_COLUMNS es la fuente de verdad que
// usa el adaptador de Supabase para no enviar campos desconocidos.

export type UUID = string
export type ISODate = string // YYYY-MM-DD

export interface BaseRow {
  id: UUID
  user_id?: UUID
  created_at?: string
  updated_at?: string
}

/* ───────────── Ajustes ───────────── */

export interface Category {
  id: string
  name: string
  account: string // cuenta PGC
}

export interface SettingsData {
  profile: {
    name: string
    legal_name: string
    tax_id: string
    /** NIF-IVA (ES + NIF) para operaciones intracomunitarias. */
    vat_number: string
    address: string
    city: string
    postal_code: string
    province: string
    country: string
    email: string
    phone: string
    website: string
    iban: string
    swift: string
    logo_path: string | null
  }
  invoicing: {
    series: { invoice: string; credit_note: string; quote: string; proforma: string }
    number_format: string // {S} serie · {YYYY} año · {YY} · {N} número con relleno
    number_padding: number
    default_due_days: number
    default_language: 'es' | 'en'
    default_notes: string
    footer: string
  }
  taxes: {
    vat_default: number
    irpf_retention: number // retención que te practican clientes españoles (7 los tres primeros años, luego 15)
    /** Fecha de alta en la actividad (para saber hasta cuándo aplica el 7 %). */
    activity_start: string | null
    model130_rate: number // 20 %
    foreign_reserve_rate: number // reserva por ingresos sin retención (clientes EE. UU., etc.)
    hard_to_justify: boolean
    hard_to_justify_rate: number
    hard_to_justify_cap: number
    art110_deduction: boolean
    region_note: string
    /** Inscrito en el Registro de Operadores Intracomunitarios (ROI / VIES). */
    roi: boolean
    /** Comunidad autónoma para la escala autonómica del IRPF. */
    region: RegionId
    /** Escala autonómica personalizada: [hasta, tipo %]. */
    region_scale: [number | null, number][]
    descendants: number
    descendants_under3: number
    /** Años con la reducción del 20 % por inicio de actividad (art. 32.3 LIRPF): el primero con rendimiento positivo y el siguiente. */
    start_reduction_years: number[]
  }
  /** Vivienda afecta parcialmente a la actividad (m² del espacio de trabajo por periodos). */
  home: { periods: HomePeriod[] }
  /** Aplazamientos y fraccionamientos con Hacienda pendientes de pago. */
  debts: TaxDebt[]
  /** Cuentas internas de cobro y pago (banco, PayPal…). Solo para ti: no salen en las facturas. */
  accounts: string[]
  /** Cotización al RETA (autónomos). */
  reta: {
    /** Base de cotización elegida (€/mes). Si es null se deduce de la cuota. */
    base: number | null
    /** Cuota mensual que pagas ahora. */
    monthly_quota: number | null
    /** Fin de la tarifa plana, si la tienes. */
    flat_rate_until: string | null
  }
  /** Hucha para Hacienda: lo que apartas cada mes para pagar el 130 de golpe. */
  reserve: {
    /** Porcentaje de los ingresos del mes que apartas. */
    rate: number
    /** Meses marcados como apartados ('2026-03' → importe y fecha). */
    months: Record<string, { amount: number; at: string }>
  }
  /** Supuestos de la previsión fiscal. */
  forecast: {
    method: 'run_rate' | 'registered'
    extra_income: number
    extra_expenses: number
    pension: number
  }
  /** Asesor con IA (opcional). */
  ai: {
    enabled: boolean
    /** Clave de Gemini guardada en tu base de datos (alternativa a GEMINI_API_KEY en Vercel). */
    api_key?: string
    last: { at: string; text: string; sources: { title: string; url: string }[]; grounded: boolean } | null
  }
  income_categories: Category[]
  expense_categories: Category[]
  project_types: string[]
  goals: { yearly_income: number | null }
  /** Modelos presentados: clave «303-2026-1», «390-2026»… */
  filings: Record<string, Filing>
  onboarded: boolean
  /** Ajustes de datos ya aplicados (ver hooks/useUpgrades). */
  upgrades?: string[]
}

export interface HomePeriod {
  /** Desde esta fecha (incluida) rige este reparto. */
  from: ISODate
  work_m2: number
  total_m2: number
}

export interface TaxDebt {
  id: string
  concept: string
  date: ISODate
  amount: number
  paid: boolean
}

export interface Filing {
  filed_at: string
  amount: number
  movement_id: string | null
  /** Observaciones: «aplazado», «fraccionado en 12 plazos»… */
  note?: string
  /** 303 del 4T con resultado negativo: true = se pidió devolución (no se arrastra al año siguiente). */
  refund?: boolean
  /** Resultado tal y como se presentó, con signo (negativo = a compensar o a devolver). */
  result?: number
  /** Casillas presentadas, por número ('01', '27', '0435'…). Mandan sobre el cálculo de la app. */
  boxes?: Record<string, number>
  /** Quién lo presentó (por defecto, la gestoría). */
  by?: 'gestoria' | 'self'
}

export type RegionId = 'generic' | 'madrid' | 'cataluna' | 'andalucia' | 'valencia' | 'custom'

export interface SettingsRow extends BaseRow {
  data: SettingsData
}

/* ───────────── Contactos ───────────── */

export type ContactKind = 'client' | 'supplier' | 'both'
export type TaxRegime = 'national' | 'eu_reverse' | 'export' | 'exempt'

export interface Contact extends BaseRow {
  kind: ContactKind
  name: string
  legal_name: string | null
  tax_id: string | null
  vat_number: string | null
  country: string // ISO-2
  is_company: boolean
  address: string | null
  city: string | null
  postal_code: string | null
  province: string | null
  email: string | null
  phone: string | null
  website: string | null
  contact_person: string | null
  currency: string
  language: 'es' | 'en'
  payment_days: number | null
  iban: string | null
  tax_regime: TaxRegime | 'auto'
  default_irpf: number | null
  notes: string | null
  tags: string[]
  active: boolean
  /** Puede faltar si la base de datos aún no tiene la columna. */
  meta?: ContactMeta | null
}

/** Resumen anual de retenciones de EE. UU. (formulario 1042-S, copia B). */
export interface Form1042 {
  id: string
  year: number
  /** Casilla 2: ingreso bruto de fuente estadounidense, en USD. */
  gross: number
  /** Casilla 7a: impuesto federal retenido, en USD. */
  withheld: number
  /** Casilla 3b: tipo aplicado (%). */
  rate?: number | null
  /** Casilla 1: código de ingreso (12 = otros royalties). */
  income_code?: string | null
}

export interface ContactMeta {
  /** Fecha de firma del W-8BEN vigente. */
  w8ben_signed?: ISODate | null
  forms_1042?: Form1042[]
}

/* ───────────── Proyectos ───────────── */

export interface Stage extends BaseRow {
  name: string
  color: string // token semántico: neutral | info | warning | success | accent | danger
  position: number
  is_done: boolean
}

export interface Workflow extends BaseRow {
  name: string
  description: string | null
  item_label: string
  item_label_plural: string
  is_default: boolean
  position: number
}

export interface WorkflowStatus extends BaseRow {
  workflow_id: UUID
  stage_id: UUID
  name: string
  position: number
}

export interface Project extends BaseRow {
  name: string
  client_id: UUID | null
  workflow_id: UUID | null
  type: string | null
  stage_override: UUID | null
  archived: boolean
  budget: number | null
  currency: string
  start_date: ISODate | null
  due_date: ISODate | null
  description: string | null
  color: string | null
  tags: string[]
  position: number
  meta?: ProjectMeta | null
}

export type ContractStatus = 'pending' | 'signed'

export interface ContractInfo {
  status: ContractStatus
  /** Fecha de firma. */
  date?: ISODate | null
  /** Con quién (publisher, sello, productora…), si no es el cliente. */
  party?: string | null
  note?: string | null
}

export interface ListenLink {
  id: string
  url: string
  label?: string | null
  /** Plataforma de streaming pública o catálogo para la industria (se deduce del enlace si falta). */
  kind?: 'streaming' | 'industry' | null
}

export interface ProjectMeta {
  contract?: ContractInfo | null
  listen?: ListenLink[]
}

export type PlacementMedium = 'tv' | 'online' | 'film' | 'trailer' | 'ad' | 'game' | 'radio' | 'other'

export interface Placement {
  id: string
  medium: PlacementMedium
  /** Programa, serie, película, anuncio, vídeo… */
  production: string
  /** Cadena o plataforma (Netflix, Antena 3, YouTube…). */
  outlet?: string | null
  /** Fecha de emisión o publicación. */
  date?: ISODate | null
  territory?: string | null
  url?: string | null
  note?: string | null
  /** Factura o liquidación que lo cobra. */
  doc_id?: UUID | null
}

export interface ItemMeta {
  /** Contrato propio de la canción (si no, vale el del proyecto). */
  contract?: ContractInfo | null
  placements?: Placement[]
  /** Enlace a los stems (Dropbox, Drive, WeTransfer…): no se suben a la app. */
  stems_url?: string | null
}

export interface Item extends BaseRow {
  project_id: UUID
  status_id: UUID | null
  title: string
  number: number | null
  position: number
  /** Fecha en que se entregó (la fecha límite es la del proyecto). La columna conserva su nombre antiguo. */
  due_date: ISODate | null
  duration: string | null
  bpm: number | null
  musical_key: string | null
  fee: number | null
  notes: string | null
  isrc: string | null
  iswc: string | null
  tags: string[]
  completed_at: string | null
  /** Rondas de feedback del cliente/publisher, con sus puntos marcables. */
  feedback?: FeedbackRound[] | null
  meta?: ItemMeta | null
}

export interface FeedbackPoint {
  id: string
  text: string
  done: boolean
}

export interface FeedbackRound {
  id: string
  /** Fecha (ISO) en que llegó el feedback. */
  date: string
  points: FeedbackPoint[]
}

export type FileKind = 'brief' | 'cover' | 'version' | 'stem' | 'reference' | 'contract' | 'receipt' | 'statement' | 'other'
export type EntityType = 'project' | 'item' | 'invoice' | 'expense' | 'contact' | 'settings' | 'payroll'

export interface FileRow extends BaseRow {
  entity_type: EntityType
  entity_id: UUID
  project_id: UUID | null
  kind: FileKind
  name: string
  path: string
  mime: string | null
  size: number | null
  version: number | null
  notes: string | null
}

export interface Activity extends BaseRow {
  project_id: UUID | null
  item_id: UUID | null
  entity_type: EntityType | null
  entity_id: UUID | null
  message: string
}

/* ───────────── Ventas / ingresos ───────────── */

export type DocType = 'invoice' | 'credit_note' | 'quote' | 'proforma' | 'royalty'
export type DocStatus = 'draft' | 'issued' | 'cancelled' | 'sent' | 'accepted' | 'rejected' | 'invoiced'

export interface DocLine {
  id: string
  concept: string
  description?: string
  qty: number
  price: number
  discount: number // %
  vat: number // %
  irpf: number // %
  /** Proyecto o canción que genera este ingreso (si no, vale el proyecto de la factura). */
  project_id?: UUID | null
  item_id?: UUID | null
}

export interface DocMeta {
  period?: string
  territory?: string
  works?: string
  gross?: number
  commission?: number
  payment_method?: string
  right_type?: string
  /** Cuenta interna donde se cobró (no sale en la factura). */
  account?: string
  /** De dónde sale el tipo de cambio (Banco de España, PayPal, Wise…). */
  fx_source?: string
  /** 'manual': manda lo que cobraste en euros (fx_eur), no el tipo oficial del BCE. */
  fx_mode?: 'official' | 'manual'
  /** Euros que te llegaron por la factura (total menos la retención en origen). */
  fx_eur?: number
  /** Poner la conversión a euros en las observaciones del PDF. Sin valor: sí, salvo cambios aproximados o del libro de la gestoría. */
  fx_note?: boolean
  /** Oculto en las listas; sigue contando en impuestos. */
  archived?: boolean
  /** Mostrar tu IBAN en el PDF (por defecto: solo clientes nacionales). */
  show_iban?: boolean
  /** Apunte interno: se ve en la app, nunca en el PDF. */
  internal_note?: string
  /** Última vez que se envió por correo desde la app (AAAA-MM-DD). */
  emailed_at?: string
  /** Cuenta contable de ingresos (PGC) elegida a mano; si no, la de la categoría (705 por defecto). */
  ledger_account?: string
}

export interface SalesDoc extends BaseRow {
  doc_type: DocType
  series: string | null
  number: number | null
  code: string | null
  contact_id: UUID | null
  project_id: UUID | null
  issue_date: ISODate
  due_date: ISODate | null
  status: DocStatus
  currency: string
  exchange_rate: number // EUR por 1 unidad de la divisa
  language: 'es' | 'en'
  tax_regime: TaxRegime
  category: string | null
  lines: DocLine[]
  notes: string | null
  footer: string | null
  rectifies_id: UUID | null
  converted_from_id: UUID | null
  foreign_withholding: number // retención en origen (divisa del documento)
  meta: DocMeta
}

/* ───────────── Gastos ───────────── */

export type ExpenseRegime = 'national' | 'eu_reverse' | 'import_reverse' | 'no_vat'
export type AssetType = 'computer' | 'software' | 'equipment' | 'furniture' | 'installation' | 'vehicle' | 'other'

export interface Recurrence {
  freq: 'monthly' | 'quarterly' | 'yearly'
  next: ISODate
  until: ISODate | null
  active: boolean
}

export interface ExpenseMeta {
  /** Compra intracomunitaria: bienes (349 clave A) o servicios (349 clave I). */
  eu_kind?: 'goods' | 'services'
  /** Gasto de la vivienda afecta: suministros (30 % × proporción en IRPF) o titularidad/alquiler (proporción). */
  home?: 'supplies' | 'property'
  /** % de IVA deducible si difiere de la afectación en IRPF (p. ej. suministros de la vivienda). */
  vat_pct?: number
  /** Cuenta interna con la que se pagó. */
  account?: string
  fx_source?: string
  /** Oculto en las listas; sigue contando en impuestos. */
  archived?: boolean
  /** Trimestre del 303 en el que se declara su IVA ('2026-4'), si no es el de su fecha (p. ej. una factura que llegó tarde). */
  vat_period?: string
  /** Cuenta contable (PGC) elegida a mano; si no, la de la categoría. */
  ledger_account?: string
  /** Creado a partir de la lectura automática de la factura (Escanear facturas). */
  scanned?: boolean
}

export interface Expense extends BaseRow {
  contact_id: UUID | null
  project_id: UUID | null
  date: ISODate
  due_date: ISODate | null
  number: string | null
  concept: string
  category: string
  base: number
  vat_rate: number
  irpf_rate: number
  tax_regime: ExpenseRegime
  deductible_pct: number
  vat_deductible: boolean
  currency: string
  exchange_rate: number
  is_asset: boolean
  asset_type: AssetType | null
  asset_rate: number | null // % amortización anual
  notes: string | null
  tags: string[]
  recurrence: Recurrence | null
  template_id: UUID | null
  meta: ExpenseMeta | null
}

/* ───────────── Nóminas ───────────── */

export type PayrollKind = 'payslip' | 'extra' | 'settlement' | 'certificate'

export interface Payroll extends BaseRow {
  employer_id: UUID | null
  employer_name: string | null
  employer_tax_id: string | null
  kind: PayrollKind
  date: ISODate // fecha de cobro
  period_start: ISODate | null
  period_end: ISODate | null
  gross: number // devengos dinerarios sujetos
  in_kind: number // retribución en especie
  exempt: number // dietas e indemnizaciones exentas
  ss_employee: number // cotización a cargo del trabajador
  irpf_withheld: number
  irpf_rate: number | null
  net: number
  notes: string | null
}

/* ───────────── Tesorería ───────────── */

export interface Account extends BaseRow {
  name: string
  kind: 'bank' | 'cash' | 'paypal' | 'wise' | 'stripe' | 'other'
  iban: string | null
  currency: string
  initial_balance: number
  initial_date: ISODate
  color: string | null
  archived: boolean
}

export interface Movement extends BaseRow {
  account_id: UUID | null
  date: ISODate
  amount: number // con signo, en la divisa de la cuenta (EUR)
  concept: string
  invoice_id: UUID | null
  expense_id: UUID | null
  doc_amount: number | null // importe aplicado al documento en su divisa
  kind: 'payment' | 'manual' | 'transfer' | 'tax' | 'payroll'
  transfer_id: UUID | null
  payroll_id: UUID | null
  notes: string | null
}

/* ───────────── Registro de tablas ───────────── */

export interface Tables {
  settings: SettingsRow
  contacts: Contact
  stages: Stage
  workflows: Workflow
  workflow_statuses: WorkflowStatus
  projects: Project
  items: Item
  files: FileRow
  activity: Activity
  sales_docs: SalesDoc
  expenses: Expense
  accounts: Account
  movements: Movement
  payrolls: Payroll
}
export type TableName = keyof Tables

const base = ['id', 'user_id', 'created_at', 'updated_at'] as const

export const TABLE_COLUMNS: Record<TableName, readonly string[]> = {
  settings: [...base, 'data'],
  contacts: [
    ...base, 'kind', 'name', 'legal_name', 'tax_id', 'vat_number', 'country', 'is_company', 'address', 'city',
    'postal_code', 'province', 'email', 'phone', 'website', 'contact_person', 'currency', 'language', 'payment_days',
    'iban', 'tax_regime', 'default_irpf', 'notes', 'tags', 'active', 'meta',
  ],
  stages: [...base, 'name', 'color', 'position', 'is_done'],
  workflows: [...base, 'name', 'description', 'item_label', 'item_label_plural', 'is_default', 'position'],
  workflow_statuses: [...base, 'workflow_id', 'stage_id', 'name', 'position'],
  projects: [
    ...base, 'name', 'client_id', 'workflow_id', 'type', 'stage_override', 'archived', 'budget', 'currency',
    'start_date', 'due_date', 'description', 'color', 'tags', 'position', 'meta',
  ],
  items: [
    ...base, 'project_id', 'status_id', 'title', 'number', 'position', 'due_date', 'duration', 'bpm', 'musical_key',
    'fee', 'notes', 'isrc', 'iswc', 'tags', 'completed_at', 'feedback', 'meta',
  ],
  files: [...base, 'entity_type', 'entity_id', 'project_id', 'kind', 'name', 'path', 'mime', 'size', 'version', 'notes'],
  activity: [...base, 'project_id', 'item_id', 'entity_type', 'entity_id', 'message'],
  sales_docs: [
    ...base, 'doc_type', 'series', 'number', 'code', 'contact_id', 'project_id', 'issue_date', 'due_date', 'status',
    'currency', 'exchange_rate', 'language', 'tax_regime', 'category', 'lines', 'notes', 'footer', 'rectifies_id',
    'converted_from_id', 'foreign_withholding', 'meta',
  ],
  expenses: [
    ...base, 'contact_id', 'project_id', 'date', 'due_date', 'number', 'concept', 'category', 'base', 'vat_rate',
    'irpf_rate', 'tax_regime', 'deductible_pct', 'vat_deductible', 'currency', 'exchange_rate', 'is_asset',
    'asset_type', 'asset_rate', 'notes', 'tags', 'recurrence', 'template_id', 'meta',
  ],
  accounts: [...base, 'name', 'kind', 'iban', 'currency', 'initial_balance', 'initial_date', 'color', 'archived'],
  movements: [
    ...base, 'account_id', 'date', 'amount', 'concept', 'invoice_id', 'expense_id', 'doc_amount', 'kind',
    'transfer_id', 'payroll_id', 'notes',
  ],
  payrolls: [
    ...base, 'employer_id', 'employer_name', 'employer_tax_id', 'kind', 'date', 'period_start', 'period_end', 'gross',
    'in_kind', 'exempt', 'ss_employee', 'irpf_withheld', 'irpf_rate', 'net', 'notes',
  ],
}

/** Relaciones para borrar en cascada / anular referencias (espejo de las FK del SQL). */
export const RELATIONS: { table: TableName; fk: string; ref: TableName; onDelete: 'cascade' | 'set null' }[] = [
  { table: 'workflow_statuses', fk: 'workflow_id', ref: 'workflows', onDelete: 'cascade' },
  { table: 'workflow_statuses', fk: 'stage_id', ref: 'stages', onDelete: 'cascade' },
  { table: 'projects', fk: 'client_id', ref: 'contacts', onDelete: 'set null' },
  { table: 'projects', fk: 'workflow_id', ref: 'workflows', onDelete: 'set null' },
  { table: 'projects', fk: 'stage_override', ref: 'stages', onDelete: 'set null' },
  { table: 'items', fk: 'project_id', ref: 'projects', onDelete: 'cascade' },
  { table: 'items', fk: 'status_id', ref: 'workflow_statuses', onDelete: 'set null' },
  { table: 'files', fk: 'project_id', ref: 'projects', onDelete: 'cascade' },
  { table: 'activity', fk: 'project_id', ref: 'projects', onDelete: 'cascade' },
  { table: 'activity', fk: 'item_id', ref: 'items', onDelete: 'cascade' },
  { table: 'sales_docs', fk: 'contact_id', ref: 'contacts', onDelete: 'set null' },
  { table: 'sales_docs', fk: 'project_id', ref: 'projects', onDelete: 'set null' },
  { table: 'sales_docs', fk: 'rectifies_id', ref: 'sales_docs', onDelete: 'set null' },
  { table: 'sales_docs', fk: 'converted_from_id', ref: 'sales_docs', onDelete: 'set null' },
  { table: 'expenses', fk: 'contact_id', ref: 'contacts', onDelete: 'set null' },
  { table: 'expenses', fk: 'project_id', ref: 'projects', onDelete: 'set null' },
  { table: 'expenses', fk: 'template_id', ref: 'expenses', onDelete: 'set null' },
  { table: 'movements', fk: 'account_id', ref: 'accounts', onDelete: 'set null' },
  { table: 'movements', fk: 'invoice_id', ref: 'sales_docs', onDelete: 'cascade' },
  { table: 'movements', fk: 'expense_id', ref: 'expenses', onDelete: 'cascade' },
  { table: 'movements', fk: 'payroll_id', ref: 'payrolls', onDelete: 'cascade' },
  { table: 'payrolls', fk: 'employer_id', ref: 'contacts', onDelete: 'set null' },
]

export const ALL_TABLES = Object.keys(TABLE_COLUMNS) as TableName[]
