import { useEffect, useMemo, useState, type ReactNode } from 'react'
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
import { cn } from '@/lib/format'
import { between } from '@/lib/projects'
import { Dot, toneBg, type Tone } from './ui'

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

function Column({ col, ids, children }: { col: KanbanColumn; ids: string[]; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${col.id}` })
  return (
    <section
      ref={setNodeRef}
      className={cn(
        'flex min-w-[264px] max-w-[380px] flex-1 basis-0 shrink-0 flex-col rounded-card border border-border-soft bg-panel/60 transition-colors duration-150',
        isOver && 'border-border bg-hover/60',
      )}
      aria-label={typeof col.title === 'string' ? col.title : undefined}
    >
      <div className={cn('mx-3.5 mt-0 h-1 rounded-b-full', toneBg[col.tone ?? 'neutral'])} aria-hidden />
      <header className="flex items-center gap-2 px-3.5 pt-3 pb-2.5">
        <Dot tone={col.tone ?? 'neutral'} />
        <h3 className="flex-1 truncate text-[13px] font-semibold">{col.title}</h3>
        <span className="text-[12px] text-faint tabular">{ids.length}</span>
      </header>
      {col.subtitle && <div className="px-3.5 -mt-1 pb-2 text-[12px] text-faint">{col.subtitle}</div>}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div className="flex min-h-16 flex-1 flex-col gap-2 px-2.5 pb-2.5">{children}</div>
      </SortableContext>
      {col.footer && <div className="px-2.5 pb-2.5">{col.footer}</div>}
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

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
      <div className={cn('-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8', className)}>
        {columns.map((col) => (
          <Column key={col.id} col={col} ids={order[col.id] ?? []}>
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
