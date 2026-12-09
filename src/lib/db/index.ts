import type { DataAdapter } from './adapter'
import { localAdapter } from './local'
import { createSupabaseAdapter, supabase, supabaseConfigured } from './supabase'

export { uid } from './adapter'
export { supabase, supabaseConfigured }

export const db: DataAdapter = supabaseConfigured ? createSupabaseAdapter(supabase!) : localAdapter

/** Prefijo de rutas de archivos: en Supabase debe ser el id del usuario (RLS de Storage). */
let storagePrefix = 'local'
export function setStoragePrefix(p: string) {
  storagePrefix = p
}
export function storagePath(folder: string, fileName: string) {
  const safe = fileName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .slice(-80)
  return `${storagePrefix}/${folder}/${crypto.randomUUID().slice(0, 8)}-${safe}`
}
