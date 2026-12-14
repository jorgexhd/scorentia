// Ajustes de datos que se aplican solos al abrir la app.
import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { useRows } from './useData'
import { useSettings } from './useSettings'

/**
 * 1. Las antiguas liquidaciones de royalties pasan a ser facturas: fiscalmente ya contaban igual.
 * 2. Las notas que traían los documentos importados eran apuntes internos (tipo de cambio, libro de la
 *    gestoría…): pasan a «nota interna» para que no salgan en el PDF. Se hace una sola vez.
 */
export function useDataUpgrades() {
  const { rows: docs, loading } = useRows('sales_docs')
  const { rows: settingsRows, loading: settingsLoading } = useRows('settings')
  const { settings, save } = useSettings()
  const qc = useQueryClient()
  const busy = useRef(false)
  useEffect(() => {
    if (loading || settingsLoading || busy.current) return
    const done = new Set(settings.upgrades ?? [])
    const royalties = docs.filter((d) => d.doc_type === 'royalty')
    const moveNotes = !done.has('internal-notes') && settingsRows.length > 0
    if (!royalties.length && !moveNotes) return
    busy.current = true
    ;(async () => {
      for (const d of royalties) await db.update('sales_docs', d.id, { doc_type: 'invoice', status: d.status === 'draft' ? 'issued' : d.status })
      if (moveNotes) {
        for (const d of docs.filter((x) => x.notes?.trim())) {
          const prev = d.meta?.internal_note
          await db.update('sales_docs', d.id, { notes: null, meta: { ...(d.meta ?? {}), internal_note: prev ? `${prev}\n${d.notes}` : d.notes! } })
        }
        await save((s) => ({ upgrades: [...(s.upgrades ?? []), 'internal-notes'] }))
      }
    })()
      .catch(() => {})
      .finally(() => qc.invalidateQueries({ queryKey: ['sales_docs'] }))
  }, [docs, loading, settingsRows, settingsLoading]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Columnas que añadió una versión reciente: si faltan, hay que volver a ejecutar schema.sql en Supabase. */
const NEW_COLUMNS: { table: 'projects' | 'items' | 'contacts'; col: string }[] = [
  { table: 'projects', col: 'meta' },
  { table: 'items', col: 'meta' },
  { table: 'contacts', col: 'meta' },
]

export function useSchemaOutdated() {
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: contacts } = useRows('contacts')
  if (db.mode !== 'supabase') return false
  const first = { projects: projects[0], items: items[0], contacts: contacts[0] }
  return NEW_COLUMNS.some(({ table, col }) => first[table] && !(col in (first[table] as object)))
}
