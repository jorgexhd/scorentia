import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { db, uid } from '@/lib/db'
import type { TableName, Tables } from '@/lib/types'

export function useRows<T extends TableName>(table: T) {
  const q = useQuery({ queryKey: [table], queryFn: () => db.list(table), staleTime: 60_000 })
  return { rows: (q.data ?? []) as Tables[T][], loading: q.isLoading, error: q.error, refetch: q.refetch }
}

export function useRow<T extends TableName>(table: T, id: string | null | undefined) {
  const { rows, loading } = useRows(table)
  return { row: useMemo(() => rows.find((r) => r.id === id), [rows, id]), loading }
}

export function useMap<T extends TableName>(table: T) {
  const { rows } = useRows(table)
  return useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])
}

type Patch<T extends TableName> = Partial<Tables[T]>

function setRows<T extends TableName>(qc: QueryClient, table: T, fn: (rows: Tables[T][]) => Tables[T][]) {
  qc.setQueryData<Tables[T][]>([table], (old) => fn(old ?? []))
}

/** Mutaciones con actualización optimista: la interfaz responde al instante. */
export function useMutations<T extends TableName>(table: T) {
  const qc = useQueryClient()
  const onError = (e: unknown) => {
    toast.error('No se ha podido guardar', { description: e instanceof Error ? e.message : String(e) })
    qc.invalidateQueries({ queryKey: [table] })
  }

  const insert = useMutation({
    mutationFn: (row: Patch<T>) => db.insert(table, row),
    onMutate: (row) => {
      setRows(qc, table, (rows) => [...rows, { created_at: new Date().toISOString(), ...row } as Tables[T]])
    },
    onSuccess: (saved) => setRows(qc, table, (rows) => rows.map((r) => (r.id === saved.id ? saved : r))),
    onError,
  })

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Patch<T> }) => db.update(table, id, patch),
    onMutate: ({ id, patch }) => {
      setRows(qc, table, (rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
    },
    onError,
  })

  const remove = useMutation({
    mutationFn: (id: string) => db.remove(table, id),
    onMutate: (id) => setRows(qc, table, (rows) => rows.filter((r) => r.id !== id)),
    onSuccess: () => qc.invalidateQueries(), // cascadas en otras tablas
    onError,
  })

  return {
    /** Inserta y devuelve la fila (con id asignado en cliente). */
    create: async (row: Patch<T>) => {
      const full = { id: uid(), ...row } as Patch<T>
      return insert.mutateAsync(full)
    },
    update: (id: string, patch: Patch<T>) => update.mutateAsync({ id, patch }),
    remove: (id: string) => remove.mutateAsync(id),
    saving: insert.isPending || update.isPending,
  }
}

export function useInvalidateAll() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries()
}
