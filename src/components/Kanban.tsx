import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowRight } from 'lucide-react'
import { cn } from '@/lib/format'
import { between } from '@/lib/projects'
import { toneBg, type Tone } from './ui'

export interface KanbanColumn {
  id: string
  title: ReactNode
  tone?: Tone
  subtitle?: ReactNode
  footer?: ReactNode
}
export interface KanbanCard {
  id: string
  columnId: string
  position: number
}

/** Hacia dónde apunta la flecha que une un paso con el siguiente. */
type Link = 'right' | 'down' | null

function Column({ col, ids, step, link, children }: { col: KanbanColumn; ids: string[]; step: number; link: Link; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${col.id}` })
  const tone = col.tone ?? 'neutral'
  return (
    <section
      ref={setNodeRef}
      className={cn('relative flex min-w-0 flex-col rounded-card border border-border-soft bg-panel/60 transition-colors duration-150', isOver && 'border-border bg-hover/60')}
      aria-label={typeof col.title === 'string' ? `Paso ${step}: ${col.title}` : undefined}
    >
      <div className={cn('mx-3.5 mt-0 h-1 rounded-b-full', toneBg[tone])} aria-hidden />
      <header className="flex items-center gap-2 px-3.5 pt-3 pb-2.5">
        <span className={cn('flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold tabular text-panel', toneBg[tone])} aria-hidden>
          {step}
        </span>
        <h3 className="flex-1 truncate text-[13px] font-semibold">{col.title}</h3>
        <span className="text-[12px] text-faint tabular">{ids.length}</span>
      </header>
      {col.subtitle && <div className="px-3.5 -mt-1 pb-2 text-[12px] text-faint">{col.subtitle}</div>}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div className="flex min-h-16 flex-1 flex-col gap-2 px-2.5 pb-2.5">{children}</div>
      </SortableContext>
      {col.footer && <div className="px-2.5 pb-2.5">{col.footer}</div>}
      {link === 'right' && (
        <span className="pointer-events-none absolute top-3 -right-[23px] flex size-[18px] items-center justify-center rounded-full border border-border-soft bg-panel text-faint" aria-hidden>
          <ArrowRight className="size-3" />
        </span>
      )}
      {link === 'down' && (
        <span className="pointer-events-none absolute -bottom-[19px] left-1/2 flex size-[18px] -translate-x-1/2 items-center justify-center rounded-full border border-border-soft bg-panel text-faint" aria-hidden>
          <ArrowDown className="size-3" />
        </span>
      )}
    </section>
  )
}

function SortableCard({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('touch-manipulation', isDragging && 'opacity-30')}
      {...attributes}
      {...listeners}
    >
      {children}
    </div>
  )
}

const MIN_COL = 240
const GAP_X = 28

/** Tablero en galería: cada columna es un paso del flujo, numerado y unido al siguiente con una flecha. */
export function KanbanBoard<T extends KanbanCard>({
  columns,
  cards,
  renderCard,
  onMove,
  className,
}: {
  columns: KanbanColumn[]
  cards: T[]
  renderCard: (card: T, dragging?: boolean) => ReactNode
  onMove: (cardId: string, columnId: string, position: number) => void
  className?: string
}) {
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
  const computeOrder = () => {
    const o: Record<string, string[]> = Object.fromEntries(columns.map((c) => [c.id, [] as string[]]))
    ;[...cards].sort((a, b) => a.position - b.position).forEach((c) => (o[c.columnId] ??= []).push(c.id))
    return o
  }
  const [order, setOrder] = useState(computeOrder)
  const [active, setActive] = useState<string | null>(null)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active) setOrder(computeOrder())
  }, [cards, columns, active])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const findCol = (id: string) => {
    if (id.startsWith('col:')) return id.slice(4)
    return Object.keys(order).find((k) => order[k].includes(id))
  }

  const onDragStart = (e: DragStartEvent) => setActive(String(e.active.id))

  const onDragOver = (e: DragOverEvent) => {
    const { active: a, over } = e
    if (!over) return
    const from = findCol(String(a.id))
    const to = findCol(String(over.id))
    if (!from || !to || from === to) return
    setOrder((o) => {
      const fromList = o[from].filter((x) => x !== a.id)
      const toList = [...o[to]]
      const overIdx = toList.indexOf(String(over.id))
      toList.splice(overIdx >= 0 ? overIdx : toList.length, 0, String(a.id))
      return { ...o, [from]: fromList, [to]: toList }
    })
  }

  const onDragEnd = (e: DragEndEvent) => {
    const { active: a, over } = e
    const id = String(a.id)
    setActive(null)
    if (!over) return
    const col = findCol(id)
    if (!col) return
    let list = order[col]
    const overId = String(over.id)
    if (!overId.startsWith('col:') && list.includes(overId)) {
      list = arrayMove(list, list.indexOf(id), list.indexOf(overId))
    }
    setOrder((o) => ({ ...o, [col]: list }))
    const idx = list.indexOf(id)
    const prev = list[idx - 1] ? byId.get(list[idx - 1])?.position : undefined
    const next = list[idx + 1] ? byId.get(list[idx + 1])?.position : undefined
    const card = byId.get(id)
    const pos = between(prev, next)
    if (card && (card.columnId !== col || card.position !== pos)) onMove(id, col, pos)
  }

  const activeCard = active ? byId.get(active) : undefined

  // Galería de pasos: tantos por fila como quepan, repartidos por igual entre filas.
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const n = columns.length
  const fit = width ? Math.max(1, Math.floor((width + GAP_X) / (MIN_COL + GAP_X))) : Math.min(n, 4)
  const rows = Math.ceil(n / Math.max(1, Math.min(fit, n)))
  const perRow = Math.max(1, Math.ceil(n / rows))
  const linkOf = (i: number): Link => (i === n - 1 ? null : perRow === 1 ? 'down' : (i + 1) % perRow === 0 ? null : 'right')

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
      {rows > 1 && (
        <ol className="mb-4 flex items-start gap-1" aria-label="Orden de los pasos">
          {columns.map((col, i) => (
            <li key={col.id} className="flex min-w-0 flex-1 items-start gap-1">
              <div className="min-w-0 flex-1" title={typeof col.title === 'string' ? `${i + 1}. ${col.title}: ${(order[col.id] ?? []).length}` : undefined}>
                <div className={cn('h-1.5 rounded-full transition-colors', (order[col.id] ?? []).length ? toneBg[col.tone ?? 'neutral'] : 'bg-raised')} />
                <div className="mt-1 hidden items-center gap-1 text-[11px] text-faint sm:flex">
                  <span className="tabular">{i + 1}</span>
                  <span className="truncate">{col.title}</span>
                </div>
              </div>
              {i < n - 1 && <ArrowRight className="mt-[-3px] size-3 shrink-0 text-faint" aria-hidden />}
            </li>
          ))}
        </ol>
      )}
      <div
        ref={wrap}
        className={cn('grid pb-4', className)}
        style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))`, columnGap: perRow === 1 ? 0 : GAP_X, rowGap: perRow === 1 ? 22 : 18 }}
      >
        {columns.map((col, i) => (
          <Column key={col.id} col={col} ids={order[col.id] ?? []} step={i + 1} link={linkOf(i)}>
            {(order[col.id] ?? []).map((id) => {
              const card = byId.get(id)
              return card ? (
                <SortableCard key={id} id={id}>
                  {renderCard(card)}
                </SortableCard>
              ) : null
            })}
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 160, easing: 'ease-out' }}>{activeCard ? <div className="rotate-[1.5deg]">{renderCard(activeCard, true)}</div> : null}</DragOverlay>
    </DndContext>
  )
}
