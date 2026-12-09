import type { TableName, Tables } from '../types'

export interface StorageApi {
  upload(path: string, file: Blob, contentType?: string): Promise<void>
  /** URL temporal para reproducir / descargar el archivo. */
  url(path: string): Promise<string>
  remove(paths: string[]): Promise<void>
}

export interface DataAdapter {
  mode: 'supabase' | 'local'
  list<T extends TableName>(table: T): Promise<Tables[T][]>
  insert<T extends TableName>(table: T, row: Partial<Tables[T]>): Promise<Tables[T]>
  insertMany<T extends TableName>(table: T, rows: Partial<Tables[T]>[]): Promise<Tables[T][]>
  update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>): Promise<Tables[T]>
  remove<T extends TableName>(table: T, id: string): Promise<void>
  /** Borra todos los datos del usuario (tablas). */
  wipe(): Promise<void>
  storage: StorageApi
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}
