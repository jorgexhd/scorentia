import type { Item, Project, Stage, Workflow, WorkflowStatus } from './types'

export interface WorkflowIndex {
  stages: Stage[] // ordenadas
  stageById: Map<string, Stage>
  statusById: Map<string, WorkflowStatus>
  statusesByWorkflow: Map<string, WorkflowStatus[]> // ordenados por etapa y posición
  workflowById: Map<string, Workflow>
  defaultWorkflow: Workflow | undefined
}

export function buildWorkflowIndex(stages: Stage[], workflows: Workflow[], statuses: WorkflowStatus[]): WorkflowIndex {
  const sortedStages = [...stages].sort((a, b) => a.position - b.position)
  const stageOrder = new Map(sortedStages.map((s, i) => [s.id, i]))
  const byWf = new Map<string, WorkflowStatus[]>()
  for (const st of statuses) {
    const list = byWf.get(st.workflow_id) ?? []
    list.push(st)
    byWf.set(st.workflow_id, list)
  }
  for (const list of byWf.values())
    list.sort((a, b) => (stageOrder.get(a.stage_id) ?? 0) - (stageOrder.get(b.stage_id) ?? 0) || a.position - b.position)
  const sortedWf = [...workflows].sort((a, b) => a.position - b.position)
  return {
    stages: sortedStages,
    stageById: new Map(sortedStages.map((s) => [s.id, s])),
    statusById: new Map(statuses.map((s) => [s.id, s])),
    statusesByWorkflow: byWf,
    workflowById: new Map(workflows.map((w) => [w.id, w])),
    defaultWorkflow: sortedWf.find((w) => w.is_default) ?? sortedWf[0],
  }
}

export function projectWorkflow(p: Project, idx: WorkflowIndex) {
  return (p.workflow_id && idx.workflowById.get(p.workflow_id)) || idx.defaultWorkflow
}

export function itemStage(item: Item, idx: WorkflowIndex): Stage | undefined {
  const st = item.status_id ? idx.statusById.get(item.status_id) : undefined
  return st ? idx.stageById.get(st.stage_id) : idx.stages[0]
}

/**
 * ¿Ya lo has entregado? Sí en las etapas terminadas y en la última abierta (En revisión):
 * ahí la canción o el cue ya está en manos del cliente.
 */
export function isDeliveredStage(stage: Stage | undefined, idx: Pick<WorkflowIndex, 'stages'>): boolean {
  if (!stage) return false
  if (stage.is_done) return true
  const open = idx.stages.filter((s) => !s.is_done)
  return open.length > 1 && open[open.length - 1].id === stage.id
}

/**
 * Estado general del proyecto a partir de sus cues/canciones:
 *  - sin elementos o todos sin empezar → primera etapa
 *  - todos terminados → etapa final
 *  - si no, la etapa más temprana de lo pendiente (y como mínimo "en producción" si algo ha empezado)
 */
export function deriveProjectStage(items: Item[], idx: WorkflowIndex): Stage | undefined {
  const { stages } = idx
  if (!stages.length) return undefined
  const first = stages[0]
  if (!items.length) return first
  const positions = items.map((i) => stages.indexOf(itemStage(i, idx) ?? first))
  const doneIdx = stages.findIndex((s) => s.is_done)
  const isDone = (p: number) => stages[p]?.is_done
  if (positions.every(isDone)) return stages[doneIdx >= 0 ? doneIdx : stages.length - 1]
  const pending = positions.filter((p) => !isDone(p))
  let min = Math.min(...pending)
  const started = positions.some((p) => p > 0)
  if (min === 0 && started && stages.length > 1) min = 1
  return stages[min]
}

export function projectStage(p: Project, items: Item[], idx: WorkflowIndex) {
  if (p.stage_override) {
    const s = idx.stageById.get(p.stage_override)
    if (s) return { stage: s, manual: true }
  }
  return { stage: deriveProjectStage(items, idx), manual: false }
}

/** Progreso 0..1 según la posición del estado de cada elemento dentro de su plantilla. */
export function projectProgress(items: Item[], wf: Workflow | undefined, idx: WorkflowIndex) {
  if (!items.length || !wf) return 0
  const list = idx.statusesByWorkflow.get(wf.id) ?? []
  if (list.length < 2) return 0
  let sum = 0
  for (const it of items) {
    const st = it.status_id ? idx.statusById.get(it.status_id) : undefined
    const stage = st ? idx.stageById.get(st.stage_id) : undefined
    if (stage?.is_done) sum += 1
    else {
      const i = st ? list.findIndex((s) => s.id === st.id) : 0
      sum += Math.max(0, i) / (list.length - 1)
    }
  }
  return sum / items.length
}

/** Primer estado de una etapa en la plantilla (para mover tarjetas entre columnas). */
export function firstStatusOfStage(wfId: string | undefined, stageId: string, idx: WorkflowIndex) {
  if (!wfId) return undefined
  return (idx.statusesByWorkflow.get(wfId) ?? []).find((s) => s.stage_id === stageId)
}

export function nextPosition(list: { position: number }[]) {
  return list.length ? Math.max(...list.map((l) => l.position)) + 1 : 0
}

export function between(before: number | undefined, after: number | undefined) {
  if (before === undefined && after === undefined) return 0
  if (before === undefined) return (after as number) - 1
  if (after === undefined) return before + 1
  return (before + after) / 2
}
