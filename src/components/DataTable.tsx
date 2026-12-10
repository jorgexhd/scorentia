// Tabla de datos con columnas a elegir, selección múltiple y barra de acciones en bloque.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Columns3, RotateCcw, X } from 'lucide-react'
import { cn } from '@/lib/format'
import { Button, Table } from '@/components/ui'
import { Pop } from '@/components/ui/overlay'

export interface Column<R> {
  id: string
  label: string
  /** Cabecera distinta del nombre en el selector de columnas. */
  header?: ReactNode
  cell: (row: R) => ReactNode
  footer?: ReactNode
  num?: boolean
  /** Visible al principio (se puede ocultar). */
  defaultVisible?: boolean
  /** Siempre visible: no aparece en el selector. */
  always?: boolean
  className?: string
}

/* ───────────── Columnas visibles (se recuerdan en este navegador) ───────────── */

export function useColumnPrefs<R>(key: string, columns: Column<R>[]) {
  const storageKey = `scorentia.columns.${key}`
  const defaults = useMemo(() => columns.filter((c) => c.always || c.defaultVisible !== false).map((c) => c.id), [columns])
  const [visible, setVisible] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      return Array.isArray(saved) ? saved : defaults
    } catch {
      return defaults
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(visible))
    } catch {
      /* sin almacenamiento: se queda en memoria */
    }
  }, [storageKey, visible])
  const isVisible = useCallback((c: Column<R>) => c.always || visible.includes(c.id), [visible])
  return {
    isVisible,
    toggle: (id: string) => setVisible((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id])),
    reset: () => setVisible(defaults),
  }
}

export type ColumnPrefs<R> = ReturnType<typeof useColumnPrefs<R>>

export function ColumnPicker<R>({ columns, prefs }: { columns: Column<R>[]; prefs: ColumnPrefs<R> }) {
  const options = columns.filter((c) => !c.always)
  return (
    <Pop
      align="end"
      className="w-60 p-1.5"
      trigger={
        <Button icon={<Columns3 className="size-4" />} aria-label="Elegir columnas">
          Columnas
        </Button>
      }
    >
      <div className="px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-faint">Mostrar columnas</div>
      <div className="max-h-80 overflow-y-auto">
        {options.map((c) => (
          <label key={c.id} className="flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-hover">
            <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={prefs.isVisible(c)} onChange={() => prefs.toggle(c.id)} />
            {c.label}
          </label>
        ))}
      </div>
      <div className="mt-1 border-t border-border-soft pt-1">
        <button className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-muted hover:bg-hover hover:text-text" onClick={prefs.reset}>
          <RotateCcw className="size-3.5" /> Columnas por defecto
        </button>
      </div>
    </Pop>
  )
}

/* ───────────── Selección ───────────── */

export function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const key = ids.join('|')
  // Si cambia la lista (filtros, periodo), solo quedan seleccionadas las que siguen visibles.
  useEffect(() => {
    setSelected((s) => {
      const keep = new Set([...s].filter((id) => ids.includes(id)))
      return keep.size === s.size ? s : keep
    })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const all = ids.length > 0 && ids.every((id) => selected.has(id))
  return {
    selected,
    size: selected.size,
    has: (id: string) => selected.has(id),
    all,
    some: selected.size > 0 && !all,
    toggle: (id: string) =>
      setSelected((s) => {
        const n = new Set(s)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      }),
    toggleAll: () => setSelected(all ? new Set() : new Set(ids)),
    clear: () => setSelected(new Set()),
  }
}

export type Selection = ReturnType<typeof useSelection>

function SelectBox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: () => void; label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      className="size-4 cursor-pointer align-middle accent-[var(--accent)]"
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = !!indeterminate
      }}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
    />
  )
}

/* ───────────── Tabla ───────────── */

export function DataTable<R>({
  rows,
  rowKey,
  columns,
  prefs,
  selection,
  onRowClick,
  rowClassName,
  footerLabel,
}: {
  rows: R[]
  rowKey: (row: R) => string
  columns: Column<R>[]
  prefs: ColumnPrefs<R>
  selection?: Selection
  onRowClick?: (row: R) => void
  rowClassName?: (row: R) => string | false | undefined
  footerLabel?: ReactNode
}) {
  const cols = columns.filter(prefs.isVisible)
  const hasFooter = cols.some((c) => c.footer !== undefined)
  const firstFooter = cols.findIndex((c) => c.footer !== undefined)
  return (
    <Table>
      <thead>
        <tr>
          {selection && (
            <th className="w-10 !pr-0">
              <SelectBox checked={selection.all} indeterminate={selection.some} onChange={selection.toggleAll} label="Seleccionar todas" />
            </th>
          )}
          {cols.map((c) => (
            <th key={c.id} className={cn(c.num && 'num', c.className)}>
              {c.header ?? c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const k = rowKey(r)
          const sel = selection?.has(k)
          return (
            <tr key={k} className={cn(onRowClick && 'cursor-pointer', sel && '!bg-accent-soft', rowClassName?.(r))} onClick={() => onRowClick?.(r)}>
              {selection && (
                <td className="w-10 !pr-0" onClick={(e) => e.stopPropagation()}>
                  <SelectBox checked={!!sel} onChange={() => selection.toggle(k)} label="Seleccionar fila" />
                </td>
              )}
              {cols.map((c) => (
                <td key={c.id} className={cn(c.num && 'num', c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
      {hasFooter && (
        <tfoot>
          <tr>
            {selection && <td />}
            {cols.map((c, i) =>
              i < firstFooter ? (
                i === 0 ? (
                  <td key={c.id} colSpan={firstFooter} className="text-muted font-normal">
                    {footerLabel}
                  </td>
                ) : null
              ) : (
                <td key={c.id} className={cn(c.num && 'num')}>
                  {c.footer}
                </td>
              ),
            )}
          </tr>
        </tfoot>
      )}
    </Table>
  )
}

/* ───────────── Barra de acciones en bloque ───────────── */

export interface BulkAction {
  label: string
  icon: ReactNode
  onClick: () => void
  danger?: boolean
  disabled?: boolean
}

/** Barra flotante, centrada abajo, mientras haya filas seleccionadas. */
export function BulkBar({ count, onClear, actions, noun = ['fila', 'filas'] }: { count: number; onClear: () => void; actions: BulkAction[]; noun?: [string, string] }) {
  if (!count) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-3">
      <div className="anim-pop pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-border bg-panel/95 p-1.5 pl-4 shadow-[var(--shadow)] backdrop-blur">
        <span className="mr-2 whitespace-nowrap text-[13px] font-medium">
          <span className="tabular">{count}</span> {count === 1 ? noun[0] : noun[1]}
        </span>
        {actions.map((a) => (
          <button
            key={a.label}
            onClick={a.onClick}
            disabled={a.disabled}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] transition-colors hover:bg-hover disabled:pointer-events-none disabled:opacity-40 [&>svg]:size-4',
              a.danger ? 'text-danger' : 'text-text',
            )}
          >
            {a.icon}
            {a.label}
          </button>
        ))}
        <button onClick={onClear} className="ml-1 inline-flex size-8 items-center justify-center rounded-full text-faint hover:bg-hover hover:text-text" aria-label="Quitar selección">
          <X className="size-4" />
        </button>
      </div>
    </div>
  )
}
