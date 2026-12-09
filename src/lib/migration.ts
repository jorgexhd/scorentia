// Paquete de migración: un .zip con un JSON (datos ya preparados) y los PDF de cada registro.
// Se importa en Ajustes → Datos. Es idempotente: si se vuelve a importar, se saltan los registros
// y archivos que ya existen (mismo id / mismo nombre en el mismo registro).
import { strFromU8, unzipSync } from 'fflate'
import { db, storagePath } from './db'
import { applyHome } from './home'
import { mergeSettings } from './defaults'
import type { EntityType, Expense, FileKind, SettingsData, TableName } from './types'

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
  version: 1
  created_at: string
  title?: string
  /** Líneas de resumen para mostrar antes de importar. */
  summary?: string[]
  settings_patch?: Partial<SettingsData>
  tables: Partial<Record<MigrationTable, Record<string, unknown>[]>>
  files?: MigrationFile[]
}

export interface MigrationPlan {
  tables: { table: MigrationTable; total: number; fresh: number }[]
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
  if (patch.taxes) {
    data.taxes = { ...data.taxes, ...patch.taxes }
    changes.push('Impuestos: comunidad, fecha de alta, retención y reducciones')
  }
  if (patch.reta) {
    data.reta = { ...data.reta, ...patch.reta }
    changes.push('Cuota de autónomos')
  }
  if (patch.home?.periods?.length) {
    data.home = { periods: patch.home.periods.map((p) => ({ ...p })) }
    changes.push(`Vivienda afecta: ${patch.home.periods.length} periodo${patch.home.periods.length === 1 ? '' : 's'}`)
  }
  if (patch.accounts?.length) {
    const before = data.accounts.length
    data.accounts = Array.from(new Set([...data.accounts, ...patch.accounts]))
    if (data.accounts.length > before) changes.push(`Cuentas internas: ${data.accounts.length - before} nueva${data.accounts.length - before === 1 ? '' : 's'}`)
  }
  if (patch.debts?.length) {
    const ids = new Set(data.debts.map((d) => d.id))
    const fresh = patch.debts.filter((d) => !ids.has(d.id))
    data.debts = [...data.debts, ...fresh]
    if (fresh.length) changes.push(`Aplazamientos: ${fresh.length} plazo${fresh.length === 1 ? '' : 's'}`)
  }
  if (patch.filings) {
    let n = 0
    for (const [k, f] of Object.entries(patch.filings)) {
      if (data.filings[k]) continue
      data.filings[k] = f
      n++
    }
    if (n) changes.push(`Modelos presentados: ${n}`)
  }
  if (patch.income_categories?.length || patch.expense_categories?.length) {
    const add = <T extends { id: string }>(cur: T[], extra: T[] = []) => [...cur, ...extra.filter((c) => !cur.some((x) => x.id === c.id))]
    data.income_categories = add(data.income_categories, patch.income_categories)
    data.expense_categories = add(data.expense_categories, patch.expense_categories)
  }
  return { data, changes }
}

async function existingIds(table: TableName) {
  return new Set((await db.list(table)).map((r) => (r as { id: string }).id))
}

/** Cuenta lo que se añadiría, sin tocar nada. */
export async function planMigration({ pkg, entries }: ParsedMigration, current: SettingsData): Promise<MigrationPlan> {
  const tables: MigrationPlan['tables'] = []
  for (const t of MIGRATION_TABLES) {
    const rows = pkg.tables[t] ?? []
    if (!rows.length) continue
    const ids = await existingIds(t)
    tables.push({ table: t, total: rows.length, fresh: rows.filter((r) => !ids.has(String(r.id))).length })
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
  files: number
  failedFiles: string[]
}

/** Importa el paquete: ajustes, registros y archivos. */
export async function runMigration({ pkg, entries }: ParsedMigration, onProgress: (p: MigrationProgress) => void = () => {}): Promise<MigrationResult> {
  const result: MigrationResult = { inserted: {}, files: 0, failedFiles: [] }

  // 1. Ajustes (antes que los gastos: el reparto de la vivienda depende de ellos)
  onProgress({ step: 'Ajustes', done: 0, total: 1 })
  const settingsRows = await db.list('settings')
  const { data: settings } = mergeSettingsPatch(mergeSettings(settingsRows[0]?.data), pkg.settings_patch)
  if (settingsRows[0]) await db.update('settings', settingsRows[0].id, { data: settings })
  else await db.insert('settings', { data: settings })

  // 2. Registros, en orden de dependencias
  for (const t of MIGRATION_TABLES) {
    const rows = pkg.tables[t] ?? []
    if (!rows.length) continue
    const ids = await existingIds(t)
    let fresh = rows.filter((r) => r.id && !ids.has(String(r.id)))
    if (t === 'expenses') fresh = fresh.map((r) => applyHome(settings, r as unknown as Expense) as unknown as Record<string, unknown>)
    for (let i = 0; i < fresh.length; i += 100) {
      onProgress({ step: MIGRATION_TABLE_LABEL[t], done: i, total: fresh.length })
      await db.insertMany(t, fresh.slice(i, i + 100) as never[])
    }
    result.inserted[t] = fresh.length
  }

  // 3. Archivos
  const files = pkg.files ?? []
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
