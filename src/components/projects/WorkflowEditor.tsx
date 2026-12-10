import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Flag, Plus, Star, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useMutations, useRows } from '@/hooks/useData'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { uid } from '@/lib/db'
import { STAGE_COLORS } from '@/lib/defaults'
import { cn } from '@/lib/format'
import type { Stage, Workflow, WorkflowStatus } from '@/lib/types'
import { Badge, Button, Card, CardHeader, Dot, Input, toneOf, type Tone } from '@/components/ui'
import { Menu, useConfirm } from '@/components/ui/overlay'

const COLOR_LABEL: Record<(typeof STAGE_COLORS)[number], string> = {
  violet: 'Violeta',
  neutral: 'Gris',
  info: 'Azul',
  warning: 'Ámbar',
  accent: 'Dorado',
  success: 'Verde',
  danger: 'Rojo',
}

/** Input que guarda al salir del campo o pulsar Enter. */
function InlineInput({ value, onCommit, className, placeholder, ariaLabel }: { value: string; onCommit: (v: string) => void; className?: string; placeholder?: string; ariaLabel: string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = () => {
    const t = v.trim()
    if (t && t !== value) onCommit(t)
    else setV(value)
  }
  return (
    <input
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          setV(value)
          ;(e.target as HTMLInputElement).blur()
        }
      }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={cn('h-8 w-full min-w-0 rounded-control border border-transparent bg-transparent px-2 text-[13px] transition-colors hover:border-border-soft focus:border-accent focus:bg-panel focus:outline-none', className)}
    />
  )
}

export function WorkflowEditor() {
  const { idx } = useWorkflowIndex()
  const { rows: items } = useRows('items')
  const { rows: projects } = useRows('projects')
  const sm = useMutations('stages')
  const wm = useMutations('workflows')
  const stm = useMutations('workflow_statuses')
  const pm = useMutations('projects')
  const im = useMutations('items')
  const confirm = useConfirm()
  const workflows = useMemo(() => [...idx.workflowById.values()].sort((a, b) => a.position - b.position), [idx])
  const [selId, setSelId] = useState<string | null>(null)
  const wf = workflows.find((w) => w.id === selId) ?? idx.defaultWorkflow ?? workflows[0]
  const statuses = wf ? (idx.statusesByWorkflow.get(wf.id) ?? []) : []
  const stages = idx.stages

  const itemsByStatus = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of items) if (i.status_id) m.set(i.status_id, (m.get(i.status_id) ?? 0) + 1)
    return m
  }, [items])

  /* ── Etapas ── */
  const moveStage = async (s: Stage, dir: -1 | 1) => {
    const i = stages.findIndex((x) => x.id === s.id)
    const other = stages[i + dir]
    if (!other) return
    await Promise.all([sm.update(s.id, { position: other.position }), sm.update(other.id, { position: s.position })])
  }
  const addStage = async () => {
    const last = stages[stages.length - 1]
    // Se inserta antes de la etapa final si existe
    const doneIdx = stages.findIndex((s) => s.is_done)
    if (doneIdx >= 0) {
      const done = stages[doneIdx]
      await sm.update(done.id, { position: done.position + 1 })
      await sm.create({ name: 'Nueva etapa', color: 'info', position: done.position, is_done: false })
    } else await sm.create({ name: 'Nueva etapa', color: 'info', position: (last?.position ?? -1) + 1, is_done: false })
  }
  const removeStage = async (s: Stage) => {
    if (stages.length <= 2) return toast.error('Necesitas al menos dos etapas')
    const i = stages.findIndex((x) => x.id === s.id)
    const target = stages[i - 1] ?? stages[i + 1]
    const affected = [...idx.statusById.values()].filter((st) => st.stage_id === s.id)
    const ok = await confirm({
      title: `¿Eliminar la etapa «${s.name}»?`,
      description: affected.length ? `Sus ${affected.length} estados (en todas las plantillas) pasarán a «${target.name}». Las canciones y cues no pierden su estado.` : 'No tiene estados asociados.',
      confirmLabel: 'Eliminar etapa',
      danger: true,
    })
    if (!ok) return
    for (const st of affected) await stm.update(st.id, { stage_id: target.id })
    for (const p of projects.filter((p) => p.stage_override === s.id)) await pm.update(p.id, { stage_override: null })
    await sm.remove(s.id)
  }
  const setDone = async (s: Stage) => {
    for (const x of stages) if (x.is_done !== (x.id === s.id)) await sm.update(x.id, { is_done: x.id === s.id })
  }

  /* ── Plantillas ── */
  const createWorkflow = async (from?: Workflow) => {
    const id = uid()
    await wm.create({
      id,
      name: from ? `${from.name} (copia)` : 'Nueva plantilla',
      description: from?.description ?? null,
      item_label: from?.item_label ?? 'Tarea',
      item_label_plural: from?.item_label_plural ?? 'Tareas',
      is_default: false,
      position: (workflows[workflows.length - 1]?.position ?? 0) + 1,
    })
    const src = from ? (idx.statusesByWorkflow.get(from.id) ?? []) : stages.map((s, i) => ({ stage_id: s.id, name: s.name, position: i }))
    for (const st of src) await stm.create({ workflow_id: id, stage_id: st.stage_id, name: st.name, position: st.position })
    setSelId(id)
    toast.success(from ? 'Plantilla duplicada' : 'Plantilla creada')
  }
  const removeWorkflow = async (w: Workflow) => {
    if (workflows.length <= 1) return toast.error('Debe existir al menos una plantilla')
    const used = projects.filter((p) => p.workflow_id === w.id)
    const fallback = workflows.find((x) => x.id !== w.id && x.is_default) ?? workflows.find((x) => x.id !== w.id)!
    const ok = await confirm({
      title: `¿Eliminar la plantilla «${w.name}»?`,
      description: used.length ? `${used.length} proyectos la usan: pasarán a «${fallback.name}» y sus elementos tendrán que reasignar estado.` : 'Ningún proyecto la usa.',
      confirmLabel: 'Eliminar plantilla',
      danger: true,
    })
    if (!ok) return
    const fbStatuses = idx.statusesByWorkflow.get(fallback.id) ?? []
    for (const p of used) {
      await pm.update(p.id, { workflow_id: fallback.id })
      // Reasignar cada elemento al primer estado de la misma etapa en la plantilla de destino
      for (const it of items.filter((i) => i.project_id === p.id)) {
        const st = it.status_id ? idx.statusById.get(it.status_id) : undefined
        const target = fbStatuses.find((x) => x.stage_id === st?.stage_id) ?? fbStatuses[0]
        await im.update(it.id, { status_id: target?.id ?? null })
      }
    }
    if (w.is_default) await wm.update(fallback.id, { is_default: true })
    await wm.remove(w.id)
    setSelId(fallback.id)
  }
  const makeDefault = async (w: Workflow) => {
    for (const x of workflows) if (x.is_default !== (x.id === w.id)) await wm.update(x.id, { is_default: x.id === w.id })
  }

  /* ── Estados ── */
  const addStatus = async (stage: Stage) => {
    if (!wf) return
    const inStage = statuses.filter((s) => s.stage_id === stage.id)
    await stm.create({ workflow_id: wf.id, stage_id: stage.id, name: 'Nuevo estado', position: (inStage[inStage.length - 1]?.position ?? -1) + 1 })
  }
  const moveStatus = async (st: WorkflowStatus, dir: -1 | 1) => {
    const inStage = statuses.filter((s) => s.stage_id === st.stage_id)
    const i = inStage.findIndex((x) => x.id === st.id)
    const other = inStage[i + dir]
    if (other) {
      const a = st.position === other.position ? i : st.position
      const b = st.position === other.position ? i + dir : other.position
      await Promise.all([stm.update(st.id, { position: b }), stm.update(other.id, { position: a })])
      return
    }
    // En el borde: pasa a la etapa contigua
    const si = stages.findIndex((s) => s.id === st.stage_id)
    const next = stages[si + dir]
    if (!next) return
    const target = statuses.filter((s) => s.stage_id === next.id)
    const pos = dir === 1 ? (target[0]?.position ?? 0) - 1 : (target[target.length - 1]?.position ?? 0) + 1
    await stm.update(st.id, { stage_id: next.id, position: pos })
  }
  const removeStatus = async (st: WorkflowStatus) => {
    const count = itemsByStatus.get(st.id) ?? 0
    const siblings = statuses.filter((s) => s.id !== st.id)
    if (!siblings.length) return toast.error('La plantilla necesita al menos un estado')
    const replacement = siblings.find((s) => s.stage_id === st.stage_id) ?? siblings[0]
    const ok = await confirm({
      title: `¿Eliminar el estado «${st.name}»?`,
      description: count ? `${count} elementos están en este estado: pasarán a «${replacement.name}».` : undefined,
      confirmLabel: 'Eliminar',
      danger: true,
    })
    if (!ok) return
    if (count) {
      for (const it of items.filter((i) => i.status_id === st.id)) await im.update(it.id, { status_id: replacement.id })
    }
    await stm.remove(st.id)
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Etapas generales"
          subtitle="Comunes a todos los proyectos: son las columnas del tablero de proyectos. Cada estado detallado de una plantilla pertenece a una etapa."
          action={
            <Button size="sm" icon={<Plus className="size-4" />} onClick={addStage}>
              Etapa
            </Button>
          }
        />
        <div className="space-y-1 px-3 pb-3">
          {stages.map((s, i) => (
            <div key={s.id} className="group flex items-center gap-2 rounded-btn px-1 py-1 hover:bg-hover/60">
              <Menu
                trigger={
                  <button className="inline-flex size-8 shrink-0 items-center justify-center rounded-control hover:bg-raised" aria-label={`Color de ${s.name}`}>
                    <Dot tone={toneOf(s.color)} className="size-3" />
                  </button>
                }
                align="start"
                items={STAGE_COLORS.map((c) => ({ label: <span className="inline-flex items-center gap-2"><Dot tone={c as Tone} />{COLOR_LABEL[c]}</span>, onSelect: () => sm.update(s.id, { color: c }) }))}
              />
              <span className="mono w-5 text-center text-[11px] text-faint">{i + 1}</span>
              <InlineInput value={s.name} onCommit={(name) => sm.update(s.id, { name })} ariaLabel="Nombre de la etapa" className="max-w-72 font-medium" />
              {s.is_done ? (
                <Badge tone="success" dot={false} className="shrink-0">
                  <Flag className="size-3" /> Final
                </Badge>
              ) : (
                <button onClick={() => setDone(s)} className="shrink-0 text-[11px] text-faint opacity-0 transition-opacity hover:text-text group-hover:opacity-100 focus-visible:opacity-100">
                  Marcar como final
                </button>
              )}
              <div className="ml-auto flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                <Button variant="ghost" size="icon-sm" aria-label="Subir" disabled={i === 0} onClick={() => moveStage(s, -1)}>
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Bajar" disabled={i === stages.length - 1} onClick={() => moveStage(s, 1)}>
                  <ArrowDown className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${s.name}`} onClick={() => removeStage(s)}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Plantillas de flujo"
          subtitle="Cada proyecto usa una plantilla. Al cambiar el estado de una canción o cue, el proyecto se coloca solo en la etapa general que corresponda."
          action={
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => createWorkflow()}>
              Plantilla
            </Button>
          }
        />
        <div className="flex flex-wrap gap-2 px-4 pb-4">
          {workflows.map((w) => (
            <button
              key={w.id}
              onClick={() => setSelId(w.id)}
              className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition-colors', w.id === wf?.id ? 'border-accent bg-accent-soft font-medium' : 'border-border-soft text-muted hover:text-text')}
            >
              {w.is_default && <Star className="size-3 fill-current text-accent" />}
              {w.name}
              <span className="text-[11px] text-faint">{projects.filter((p) => (p.workflow_id ?? idx.defaultWorkflow?.id) === w.id).length}</span>
            </button>
          ))}
        </div>

        {wf && (
          <div className="border-t border-border-soft p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <WfField label="Nombre" value={wf.name} onCommit={(name) => wm.update(wf.id, { name })} className="md:col-span-2" />
              <WfField label="Elemento (singular)" value={wf.item_label} onCommit={(item_label) => wm.update(wf.id, { item_label })} placeholder="Cue, Canción…" />
              <WfField label="Elemento (plural)" value={wf.item_label_plural} onCommit={(item_label_plural) => wm.update(wf.id, { item_label_plural })} placeholder="Cues, Canciones…" />
              <WfField label="Descripción" value={wf.description ?? ''} onCommit={(description) => wm.update(wf.id, { description })} className="md:col-span-4" allowEmpty />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {wf.is_default ? (
                <Badge tone="accent" dot={false}>
                  <Star className="size-3" /> Plantilla por defecto
                </Badge>
              ) : (
                <Button size="sm" variant="ghost" icon={<Star className="size-3.5" />} onClick={() => makeDefault(wf)}>
                  Usar por defecto
                </Button>
              )}
              <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => createWorkflow(wf)}>
                Duplicar
              </Button>
              <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => removeWorkflow(wf)} disabled={workflows.length <= 1}>
                Eliminar
              </Button>
            </div>

            <div className="mt-5 overflow-x-auto pb-1">
              <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(176px, 1fr))` }}>
                {stages.map((stage) => {
                  const list = statuses.filter((s) => s.stage_id === stage.id)
                  return (
                    <div key={stage.id} className="min-w-0 rounded-card border border-border-soft bg-canvas/40">
                      <div className="flex items-center gap-2 border-b border-border-soft px-3 py-2.5">
                        <Dot tone={toneOf(stage.color)} />
                        <span className="text-[13px] font-semibold">{stage.name}</span>
                        <span className="ml-auto text-[11px] text-faint">{list.length}</span>
                      </div>
                      <div className="space-y-1 p-2">
                        {list.map((st, i) => {
                          const count = itemsByStatus.get(st.id) ?? 0
                          const si = stages.findIndex((x) => x.id === stage.id)
                          return (
                            <div key={st.id} className="group rounded-btn border border-border-soft bg-panel">
                              <InlineInput value={st.name} onCommit={(name) => stm.update(st.id, { name })} ariaLabel="Nombre del estado" />
                              <div className="flex items-center gap-0.5 px-1 pb-1">
                                <span className="truncate px-1 text-[11px] text-faint" title={count ? `${count} elementos en este estado` : undefined}>{count ? `${count} en uso` : ''}</span>
                                <div className="ml-auto flex opacity-50 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                                  <Button variant="ghost" size="icon-sm" aria-label="Subir" disabled={i === 0 && si === 0} onClick={() => moveStatus(st, -1)}>
                                    <ArrowUp className="size-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon-sm" aria-label="Bajar" disabled={i === list.length - 1 && si === stages.length - 1} onClick={() => moveStatus(st, 1)}>
                                    <ArrowDown className="size-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${st.name}`} onClick={() => removeStatus(st)}>
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              </div>
                            </div>
                          )
                        })}
                        <button onClick={() => addStatus(stage)} className="flex w-full items-center gap-1.5 rounded-btn px-2 py-1.5 text-[12px] text-faint transition-colors hover:bg-hover hover:text-text">
                          <Plus className="size-3.5" /> Añadir estado
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
            <p className="mt-3 text-[12px] text-faint">
              Usa las flechas para ordenar los estados o moverlos a la etapa contigua. Los cambios se guardan al momento y se aplican a todos los proyectos que usan esta plantilla. El orden de los estados es el que verás al cambiar el estado de un {wf.item_label.toLowerCase()}.
            </p>
          </div>
        )}
      </Card>
    </div>
  )
}

function WfField({ label, value, onCommit, className, placeholder, allowEmpty }: { label: string; value: string; onCommit: (v: string) => void; className?: string; placeholder?: string; allowEmpty?: boolean }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <Input
      label={label}
      value={v}
      placeholder={placeholder}
      wrapClass={className}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        const t = v.trim()
        if (t === value.trim()) return
        if (!t && !allowEmpty) return setV(value)
        onCommit(t)
      }}
    />
  )
}
