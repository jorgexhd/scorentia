// Paquete de migración: un .zip con un JSON (datos ya preparados) y los PDF de cada registro.
// Se importa en Ajustes → Datos. Es idempotente: si se vuelve a importar, se saltan los registros
// y archivos que ya existen (mismo id / mismo nombre en el mismo registro). Un paquete de
// corrección puede además reescribir (`replace`) o quitar (`remove`) registros de uno anterior.
import { strFromU8, unzipSync } from 'fflate'
import { db, storagePath } from './db'
import { applyHome } from './home'
import { mergeSettings } from './defaults'
import type { EntityType, Expense, FileKind, Filing, SettingsData, TableName } from './types'

export const MIGRATION_TABLES = ['contacts', 'sales_docs', 'expenses', 'payrolls', 'movements'] as const
export type MigrationTable = (typeof MIGRATION_TABLES)[number]

export const MIGRATION_TABLE_LABEL: Record<MigrationTable, string> = {
  contacts: 'Contactos',
  sales_docs: 'Facturas e ingresos',
  expenses: 'Gastos',
  payrolls: 'Nóminas',
  movements: 'Cobros y pagos',
}

export interface MigrationFile {
  entity_type: EntityType
  entity_id: string
  kind: FileKind
  /** Nombre con el que se verá en la app. */
  name: string
  /** Ruta dentro del zip. */
  zip_path: string
  project_id?: string | null
  notes?: string | null
}

export interface MigrationPackage {
  app: 'scorentia'
  kind: 'migration'
  version: 1 | 2
  created_at: string
  title?: string
  /** Líneas de resumen para mostrar antes de importar. */
  summary?: string[]
  settings_patch?: Partial<SettingsData>
  tables: Partial<Record<MigrationTable, Record<string, unknown>[]>>
  files?: MigrationFile[]
  /** Registros de un paquete anterior que este corrige: si ya existen, se reescriben. */
  replace?: Partial<Record<MigrationTable, string[]>>
  /** Registros de un paquete anterior que ya no deben existir. */
  remove?: Partial<Record<MigrationTable, string[]>>
}

export interface MigrationPlan {
  tables: { table: MigrationTable; total: number; fresh: number; replaced: number; removed: number }[]
  files: { total: number; fresh: number; missing: number }
  settings: string[]
}

export interface ParsedMigration {
  pkg: MigrationPackage
  entries: Record<string, Uint8Array>
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export function mimeFor(name: string) {
  return MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'
}

/** Lee un zip de migración (o un JSON suelto, sin archivos). */
export function parseMigration(bytes: Uint8Array, fileName = ''): ParsedMigration {
  let entries: Record<string, Uint8Array> = {}
  let json: string | null = null
  if (/\.json$/i.test(fileName) || bytes[0] === 0x7b) {
    json = strFromU8(bytes)
  } else {
    entries = unzipSync(bytes)
    const key = Object.keys(entries).find((k) => /(^|\/)scorentia-migracion\.json$/i.test(k)) ?? Object.keys(entries).find((k) => /\.json$/i.test(k) && !k.includes('/'))
    if (!key) throw new Error('El zip no contiene el archivo scorentia-migracion.json.')
    json = strFromU8(entries[key])
  }
  const pkg = JSON.parse(json) as MigrationPackage
  if (pkg?.app !== 'scorentia' || pkg.kind !== 'migration' || !pkg.tables) throw new Error('El archivo no es un paquete de migración de scorentia.')
  return { pkg, entries }
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)

/** Combina los ajustes actuales con los del paquete. */
export function mergeSettingsPatch(current: SettingsData, patch: Partial<SettingsData> = {}): { data: SettingsData; changes: string[] } {
  const data = mergeSettings(structuredClone(current))
  const changes: string[] = []
  if (patch.profile) {
    // Los datos fiscales solo rellenan lo que esté vacío: no pisan lo que hayas escrito.
    let n = 0
    for (const [k, v] of Object.entries(patch.profile)) {
      const key = k as keyof SettingsData['profile']
      if (!isEmpty(v) && isEmpty(data.profile[key])) {
        ;(data.profile as Record<string, unknown>)[key] = v
        n++
      }
    }
    if (n) changes.push(`Datos fiscales: ${n} campo${n === 1 ? '' : 's'} vacío${n === 1 ? '' : 's'} completado${n === 1 ? '' : 's'}`)
  }
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (patch.taxes) {
    const next = { ...data.taxes, ...patch.taxes }
    if (!same(next, data.taxes)) changes.push('Impuestos: comunidad, fecha de alta, retención y reducciones')
    data.taxes = next
  }
  if (patch.reta) {
    const next = { ...data.reta, ...patch.reta }
    if (!same(next, data.reta)) changes.push('Cuota de autónomos')
    data.reta = next
  }
  if (patch.home?.periods?.length) {
    const next = { periods: patch.home.periods.map((p) => ({ ...p })) }
    if (!same(next, data.home)) changes.push(`Vivienda afecta: ${patch.home.periods.length} periodo${patch.home.periods.length === 1 ? '' : 's'}`)
    data.home = next
  }
  if (patch.accounts?.length) {
    const before = data.accounts.length
    data.accounts = Array.from(new Set([...data.accounts, ...patch.accounts]))
    if (data.accounts.length > before) changes.push(`Cuentas internas: ${data.accounts.length - before} nueva${data.accounts.length - before === 1 ? '' : 's'}`)
  }
  if (patch.debts?.length) {
    // Los plazos se identifican por id: los nuevos se añaden y los que cambian se corrigen,
    // pero si ya marcaste uno como pagado, sigue pagado.
    let added = 0
    let fixed = 0
    for (const d of patch.debts) {
      const i = data.debts.findIndex((x) => x.id === d.id)
      if (i < 0) {
        data.debts.push({ ...d })
        added++
        continue
      }
      const cur = data.debts[i]
      const next = { ...cur, ...d, paid: cur.paid || d.paid }
      if (JSON.stringify(next) !== JSON.stringify(cur)) {
        data.debts[i] = next
        fixed++
      }
    }
    if (added) changes.push(`Aplazamientos: ${added} plazo${added === 1 ? '' : 's'} nuevo${added === 1 ? '' : 's'}`)
    if (fixed) changes.push(`Aplazamientos: ${fixed} plazo${fixed === 1 ? '' : 's'} corregido${fixed === 1 ? '' : 's'}`)
  }
  if (patch.filings) {
    // Los modelos ya marcados se respetan (fecha, pago, movimiento); solo se completan
    // las casillas presentadas, el resultado y quién lo presentó si aún no estaban.
    let n = 0
    let boxes = 0
    for (const [k, f] of Object.entries(patch.filings)) {
      const cur = data.filings[k]
      if (!cur) {
        data.filings[k] = f
        n++
        continue
      }
      const add: Partial<Filing> = {}
      if (f.boxes && Object.keys(f.boxes).length && !(cur.boxes && Object.keys(cur.boxes).length)) add.boxes = f.boxes
      if (f.result != null && cur.result == null) add.result = f.result
      if (f.by && !cur.by) add.by = f.by
      if (Object.keys(add).length) {
        data.filings[k] = { ...cur, ...add }
        if (add.boxes) boxes++
      }
    }
    if (n) changes.push(`Modelos presentados: ${n}`)
    if (boxes) changes.push(`Casillas de la gestoría añadidas a ${boxes} modelo${boxes === 1 ? '' : 's'} ya presentado${boxes === 1 ? '' : 's'}`)
  }
  if (patch.income_categories?.length || patch.expense_categories?.length) {
    const add = <T extends { id: string }>(cur: T[], extra: T[] = []) => [...cur, ...extra.filter((c) => !cur.some((x) => x.id === c.id))]
    data.income_categories = add(data.income_categories, patch.income_categories)
    data.expense_categories = add(data.expense_categories, patch.expense_categories)
  }
  return { data, changes }
}

type Row = Record<string, unknown>

async function existingRows(table: TableName) {
  return new Map((await db.list(table)).map((r) => [(r as { id: string }).id, r as unknown as Row]))
}

/** Compara dos valores sin depender del orden de las claves ni de 1 frente a 1.00. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a == null || b == null) return (a ?? null) === (b ?? null) || (isEmpty(a) && isEmpty(b))
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b)
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]))
  if (typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a as Row), ...Object.keys(b as Row)])
    return [...keys].every((k) => sameValue((a as Row)[k], (b as Row)[k]))
  }
  return false
}

/** ¿La fila guardada ya tiene lo que trae el paquete? (solo se miran los campos del paquete) */
function upToDate(current: Row, next: Row) {
  return Object.keys(next).every((k) => sameValue(current[k], next[k]))
}

/** Qué hacer con cada fila del paquete según lo que ya hay en la base de datos. */
function classify(pkg: MigrationPackage, t: MigrationTable, existing: Map<string, Row>, prepare: (r: Row) => Row = (r) => r) {
  const rows = (pkg.tables[t] ?? []).filter((r) => r.id)
  const replace = new Set(pkg.replace?.[t] ?? [])
  return {
    fresh: rows.filter((r) => !existing.has(String(r.id))),
    replaced: rows.filter((r) => {
      const cur = existing.get(String(r.id))
      return !!cur && replace.has(String(r.id)) && !upToDate(cur, prepare(r))
    }),
    removed: (pkg.remove?.[t] ?? []).filter((id) => existing.has(id)),
  }
}

/** Prepara una fila para guardarla: columnas sin null y gastos de la vivienda con tus periodos. */
function preparer(t: MigrationTable, settings: SettingsData) {
  return (r: Row) => {
    const row = normalizeRow(r)
    return t === 'expenses' ? (applyHome(settings, row as unknown as Expense) as unknown as Row) : row
  }
}

/** Columnas que no admiten null (en Supabase tienen valor por defecto). */
function normalizeRow(row: Record<string, unknown>) {
  const out = { ...row }
  if ('meta' in out && out.meta == null) out.meta = {}
  if ('tags' in out && out.tags == null) out.tags = []
  if ('lines' in out && out.lines == null) out.lines = []
  return out
}

/** Cuenta lo que se añadiría, sin tocar nada. */
export async function planMigration({ pkg, entries }: ParsedMigration, current: SettingsData): Promise<MigrationPlan> {
  const tables: MigrationPlan['tables'] = []
  for (const t of MIGRATION_TABLES) {
    const total = (pkg.tables[t] ?? []).length
    if (!total && !pkg.remove?.[t]?.length) continue
    const c = classify(pkg, t, await existingRows(t), preparer(t, mergeSettingsPatch(current, pkg.settings_patch).data))
    tables.push({ table: t, total, fresh: c.fresh.length, replaced: c.replaced.length, removed: c.removed.length })
  }
  const existing = await db.list('files')
  const has = new Set(existing.map((f) => `${f.entity_id}|${f.name}`))
  const files = pkg.files ?? []
  return {
    tables,
    files: {
      total: files.length,
      fresh: files.filter((f) => !has.has(`${f.entity_id}|${f.name}`) && entries[f.zip_path]).length,
      missing: files.filter((f) => !entries[f.zip_path]).length,
    },
    settings: mergeSettingsPatch(current, pkg.settings_patch).changes,
  }
}

export interface MigrationProgress {
  step: string
  done: number
  total: number
}

export interface MigrationResult {
  inserted: Partial<Record<MigrationTable, number>>
  replaced: number
  removed: number
  files: number
  failedFiles: string[]
  /** Filas que la base de datos rechazó (el resto se importa igualmente). */
  failedRows: { table: MigrationTable; id: string; error: string }[]
}

/** Importa el paquete: ajustes, registros y archivos. */
export async function runMigration({ pkg, entries }: ParsedMigration, onProgress: (p: MigrationProgress) => void = () => {}): Promise<MigrationResult> {
  const result: MigrationResult = { inserted: {}, replaced: 0, removed: 0, files: 0, failedFiles: [], failedRows: [] }

  // 1. Ajustes (antes que los gastos: el reparto de la vivienda depende de ellos)
  onProgress({ step: 'Ajustes', done: 0, total: 1 })
  const settingsRows = await db.list('settings')
  const { data: settings } = mergeSettingsPatch(mergeSettings(settingsRows[0]?.data), pkg.settings_patch)
  if (settingsRows[0]) await db.update('settings', settingsRows[0].id, { data: settings })
  else await db.insert('settings', { data: settings })

  const errorOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

  // 2. Lo que sobra de un paquete anterior (primero los hijos: cobros antes que facturas)
  for (const t of [...MIGRATION_TABLES].reverse()) {
    const gone = classify(pkg, t, await existingRows(t)).removed
    for (const id of gone) {
      try {
        await db.remove(t, id)
        result.removed++
      } catch (e) {
        result.failedRows.push({ table: t, id, error: errorOf(e) })
      }
    }
  }

  // 3. Registros, en orden de dependencias
  for (const t of MIGRATION_TABLES) {
    if (!(pkg.tables[t] ?? []).length) continue
    const prepare = preparer(t, settings)
    const c = classify(pkg, t, await existingRows(t), prepare)
    const fresh = c.fresh.map(prepare)
    let inserted = 0
    for (let i = 0; i < fresh.length; i += 100) {
      onProgress({ step: MIGRATION_TABLE_LABEL[t], done: i, total: fresh.length })
      const chunk = fresh.slice(i, i + 100)
      try {
        await db.insertMany(t, chunk as never[])
        inserted += chunk.length
      } catch {
        // Si un bloque falla, se prueba fila a fila para importar todo lo posible y decir qué falló.
        for (const row of chunk) {
          try {
            await db.insert(t, row as never)
            inserted++
          } catch (e) {
            result.failedRows.push({ table: t, id: String(row.id), error: errorOf(e) })
          }
        }
      }
    }
    result.inserted[t] = inserted
    for (const r of c.replaced) {
      try {
        await db.update(t, String(r.id), prepare(r) as never)
        result.replaced++
      } catch (e) {
        result.failedRows.push({ table: t, id: String(r.id), error: errorOf(e) })
      }
    }
  }

  // 4. Archivos (solo de registros que existen)
  const present = new Set<string>()
  for (const t of MIGRATION_TABLES) for (const id of (await existingRows(t)).keys()) present.add(id)
  const files = (pkg.files ?? []).filter((f) => present.has(f.entity_id))
  if (files.length) {
    const existing = await db.list('files')
    const has = new Set(existing.map((f) => `${f.entity_id}|${f.name}`))
    const todo = files.filter((f) => !has.has(`${f.entity_id}|${f.name}`))
    for (let i = 0; i < todo.length; i++) {
      const f = todo[i]
      onProgress({ step: 'Archivos', done: i, total: todo.length })
      const bytes = entries[f.zip_path]
      if (!bytes) {
        result.failedFiles.push(f.name)
        continue
      }
      try {
        const mime = mimeFor(f.name)
        const path = storagePath(f.entity_type, f.name)
        await db.storage.upload(path, new Blob([bytes as BlobPart], { type: mime }), mime)
        await db.insert('files', {
          entity_type: f.entity_type,
          entity_id: f.entity_id,
          project_id: f.project_id ?? null,
          kind: f.kind,
          name: f.name,
          path,
          mime,
          size: bytes.byteLength,
          version: null,
          notes: f.notes ?? null,
        })
        result.files++
      } catch (e) {
        console.error(e)
        result.failedFiles.push(f.name)
      }
    }
  }
  onProgress({ step: 'Listo', done: 1, total: 1 })
  return result
}
