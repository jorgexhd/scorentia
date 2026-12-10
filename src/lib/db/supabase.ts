import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ALL_TABLES, TABLE_COLUMNS, type TableName } from '../types'
import type { DataAdapter } from './adapter'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigured = Boolean(url && key)
export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url!, key!, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

const BUCKET = 'files'

/** Columnas obligatorias con valor por defecto: un null explícito las rompería. */
const NOT_NULL_EMPTY: Record<string, () => unknown> = { meta: () => ({}), tags: () => [], lines: () => [], feedback: () => [] }

/** Solo columnas conocidas; '' → null para no romper fechas / números. */
function clean(table: TableName, row: Record<string, any>) {
  const out: Record<string, any> = {}
  for (const col of TABLE_COLUMNS[table]) {
    if (!(col in row)) continue
    if (col === 'user_id' || col === 'created_at' || col === 'updated_at') continue
    const v = row[col]
    out[col] = v === '' || v === undefined ? null : v
    if (out[col] === null && NOT_NULL_EMPTY[col]) out[col] = NOT_NULL_EMPTY[col]()
  }
  return out
}

const OUTDATED =
  'Tu base de datos de Supabase está desactualizada o sin permisos. Abre Supabase → SQL Editor, pega el ' +
  'archivo supabase/schema.sql actual y ejecútalo (no borra tus datos).'

/** Traduce los errores típicos de una base de datos sin actualizar a algo accionable. */
export function friendlyDbError(message: string) {
  if (/permission denied for (table|schema|relation)/i.test(message)) return `${OUTDATED} (${message})`
  if (/could not find the .* (column|table)|column .* does not exist|relation .* does not exist|schema cache/i.test(message))
    return `${OUTDATED} (${message})`
  return message
}

function fail(error: { message: string } | null) {
  if (error) throw new Error(friendlyDbError(error.message))
}

const signedCache = new Map<string, { url: string; exp: number }>()

export function createSupabaseAdapter(client: SupabaseClient): DataAdapter {
  return {
    mode: 'supabase',
    async list(table) {
      const pageSize = 1000
      let from = 0
      const all: any[] = []
      for (;;) {
        const { data, error } = await client
          .from(table)
          .select('*')
          .order('created_at', { ascending: true })
          .range(from, from + pageSize - 1)
        fail(error)
        all.push(...(data ?? []))
        if (!data || data.length < pageSize) break
        from += pageSize
      }
      return all
    },
    async insert(table, row) {
      const { data, error } = await client.from(table).insert(clean(table, row)).select().single()
      fail(error)
      return data as any
    },
    async insertMany(table, rows) {
      if (!rows.length) return []
      const out: any[] = []
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500).map((r) => clean(table, r))
        const { data, error } = await client.from(table).insert(chunk).select()
        fail(error)
        out.push(...(data ?? []))
      }
      return out
    },
    async update(table, id, patch) {
      const body = clean(table, patch)
      delete body.id
      const { data, error } = await client.from(table).update(body).eq('id', id).select().single()
      fail(error)
      return data as any
    },
    async remove(table, id) {
      const { error } = await client.from(table).delete().eq('id', id)
      fail(error)
    },
    async wipe() {
      // Orden: primero hijos, luego padres (las FK en cascada hacen el resto).
      const order: TableName[] = ['movements', 'activity', 'files', 'items', 'sales_docs', 'expenses', 'projects',
        'workflow_statuses', 'workflows', 'stages', 'contacts', 'accounts', 'settings']
      for (const t of order.filter((t) => ALL_TABLES.includes(t))) {
        const { error } = await client.from(t).delete().not('id', 'is', null)
        fail(error)
      }
      const { data: user } = await client.auth.getUser()
      if (user.user) {
        // Borra los archivos de la carpeta del usuario (recursivo, un nivel por tipo).
        const root = user.user.id
        const { data: folders } = await client.storage.from(BUCKET).list(root, { limit: 1000 })
        for (const f of folders ?? []) {
          const { data: files } = await client.storage.from(BUCKET).list(`${root}/${f.name}`, { limit: 1000 })
          const paths = (files ?? []).map((x) => `${root}/${f.name}/${x.name}`)
          if (paths.length) await client.storage.from(BUCKET).remove(paths)
        }
      }
    },
    storage: {
      async upload(path, file, contentType) {
        const { error } = await client.storage.from(BUCKET).upload(path, file, { contentType, upsert: false })
        fail(error)
      },
      async url(path) {
        const hit = signedCache.get(path)
        if (hit && hit.exp > Date.now()) return hit.url
        const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 60 * 60)
        fail(error)
        signedCache.set(path, { url: data!.signedUrl, exp: Date.now() + 55 * 60 * 1000 })
        return data!.signedUrl
      },
      async remove(paths) {
        if (!paths.length) return
        const { error } = await client.storage.from(BUCKET).remove(paths)
        fail(error)
        paths.forEach((p) => signedCache.delete(p))
      },
    },
  }
}
