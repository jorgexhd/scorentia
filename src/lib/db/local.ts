// Adaptador local: guarda los datos en IndexedDB del navegador. Se usa cuando no
// hay Supabase configurado (modo local / prueba). Mismo contrato que Supabase.
import { createStore, get, set, del, keys } from 'idb-keyval'
import { ALL_TABLES, RELATIONS, type TableName, type Tables } from '../types'
import { uid, type DataAdapter } from './adapter'

const dataStore = createStore('scorentia-data', 'tables')
const fileStore = createStore('scorentia-files', 'blobs')

const cache = new Map<TableName, any[]>()
let queue: Promise<unknown> = Promise.resolve()

async function load<T extends TableName>(table: T): Promise<Tables[T][]> {
  if (!cache.has(table)) cache.set(table, ((await get(table, dataStore)) as any[]) ?? [])
  return cache.get(table) as Tables[T][]
}

function persist(table: TableName) {
  const rows = cache.get(table) ?? []
  queue = queue.then(() => set(table, rows, dataStore))
  return queue
}

const now = () => new Date().toISOString()
const clone = <T>(v: T): T => structuredClone(v)

async function cascadeDelete(table: TableName, id: string) {
  for (const rel of RELATIONS.filter((r) => r.ref === table)) {
    const rows = await load(rel.table)
    const affected = rows.filter((r: any) => r[rel.fk] === id)
    if (!affected.length) continue
    if (rel.onDelete === 'cascade') {
      for (const r of affected) await removeRow(rel.table, (r as any).id)
    } else {
      for (const r of affected) (r as any)[rel.fk] = null
      await persist(rel.table)
    }
  }
}

async function removeRow(table: TableName, id: string) {
  const rows = await load(table)
  const idx = rows.findIndex((r: any) => r.id === id)
  if (idx === -1) return
  rows.splice(idx, 1)
  await persist(table)
  await cascadeDelete(table, id)
}

const blobUrls = new Map<string, string>()

export const localAdapter: DataAdapter = {
  mode: 'local',
  async list(table) {
    return clone(await load(table))
  },
  async insert(table, row) {
    const rows = await load(table)
    const full = { id: uid(), created_at: now(), updated_at: now(), ...row } as any
    rows.push(full)
    await persist(table)
    return clone(full)
  },
  async insertMany(table, input) {
    const rows = await load(table)
    const created = input.map((row) => ({ id: uid(), created_at: now(), updated_at: now(), ...row }) as any)
    rows.push(...created)
    await persist(table)
    return clone(created)
  },
  async update(table, id, patch) {
    const rows = await load(table)
    const row = rows.find((r: any) => r.id === id) as any
    if (!row) throw new Error('Registro no encontrado')
    Object.assign(row, patch, { updated_at: now() })
    await persist(table)
    return clone(row)
  },
  async remove(table, id) {
    await removeRow(table, id)
  },
  async wipe() {
    for (const t of ALL_TABLES) {
      cache.set(t, [])
      await persist(t)
    }
    for (const k of await keys(fileStore)) await del(k, fileStore)
  },
  storage: {
    async upload(path, file) {
      await set(path, file, fileStore)
    },
    async url(path) {
      if (blobUrls.has(path)) return blobUrls.get(path)!
      const blob = (await get(path, fileStore)) as Blob | undefined
      if (!blob) throw new Error('Archivo no encontrado en este navegador')
      const url = URL.createObjectURL(blob)
      blobUrls.set(path, url)
      return url
    },
    async remove(paths) {
      for (const p of paths) {
        await del(p, fileStore)
        const u = blobUrls.get(p)
        if (u) URL.revokeObjectURL(u)
        blobUrls.delete(p)
      }
    },
  },
}
