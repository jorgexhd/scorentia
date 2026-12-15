import { useCallback } from 'react'
import { useMutations, useRows } from '@/hooks/useData'
import { useLog, useWorkflowIndex } from '@/hooks/useDomain'
import { db } from '@/lib/db'
import { isDeliveredStage, nextPosition, projectWorkflow } from '@/lib/projects'
import { todayISO } from '@/lib/format'
import type { Item, Project } from '@/lib/types'
import { useConfirm } from '../ui/overlay'

export function useItemActions(project: Project | undefined) {
  const m = useMutations('items')
  const { rows: items } = useRows('items')
  const { rows: files } = useRows('files')
  const { idx } = useWorkflowIndex()
  const log = useLog()
  const confirm = useConfirm()
  const wf = project ? projectWorkflow(project, idx) : undefined
  const statuses = wf ? (idx.statusesByWorkflow.get(wf.id) ?? []) : []

  const setStatus = useCallback(
    async (item: Item, statusId: string, extra: Partial<Item> = {}) => {
      if (item.status_id === statusId && !Object.keys(extra).length) return
      const st = idx.statusById.get(statusId)
      const stage = st ? idx.stageById.get(st.stage_id) : undefined
      const prevSt = item.status_id ? idx.statusById.get(item.status_id) : undefined
      const prev = item.status_id ? prevSt?.name : 'Sin estado'
      // Al pasar a revisión o a entregado se apunta hoy como fecha de entrega, si no tenía
      // (solo al entrar: reordenar una canción ya entregada no le pone fecha)
      const wasDelivered = isDeliveredStage(prevSt ? idx.stageById.get(prevSt.stage_id) : undefined, idx)
      const delivered = !item.due_date && !wasDelivered && isDeliveredStage(stage, idx) ? { due_date: todayISO() } : {}
      await m.update(item.id, {
        status_id: statusId,
        completed_at: stage?.is_done ? (item.completed_at ?? new Date().toISOString()) : null,
        ...delivered,
        ...extra,
      })
      if (item.status_id !== statusId) log(`«${item.title}»: ${prev} → ${st?.name}`, { project_id: item.project_id, item_id: item.id })
    },
    [idx, m, log],
  )

  const create = useCallback(
    async (titles: string[], statusId?: string) => {
      if (!project) return
      const siblings = items.filter((i) => i.project_id === project.id)
      let pos = nextPosition(siblings)
      let num = siblings.reduce((mx, i) => Math.max(mx, i.number ?? 0), 0)
      const status = statusId ?? statuses[0]?.id ?? null
      const created: Item[] = []
      for (const title of titles.map((t) => t.trim()).filter(Boolean)) {
        num += 1
        created.push(
          await m.create({
            project_id: project.id,
            title,
            number: num,
            position: pos++,
            status_id: status,
            tags: [],
          }),
        )
      }
      if (created.length) log(created.length === 1 ? `${wf?.item_label ?? 'Cue'} añadido: «${created[0].title}»` : `${created.length} ${(wf?.item_label_plural ?? 'cues').toLowerCase()} añadidos`, { project_id: project.id })
      return created
    },
    [project, items, statuses, m, log, wf],
  )

  const remove = useCallback(
    async (item: Item) => {
      const ok = await confirm({
        title: `¿Eliminar «${item.title}»?`,
        description: 'Se eliminarán también sus versiones y archivos adjuntos.',
        confirmLabel: 'Eliminar',
        danger: true,
      })
      if (!ok) return false
      const own = files.filter((f) => f.entity_type === 'item' && f.entity_id === item.id)
      await db.storage.remove(own.map((f) => f.path)).catch(() => {})
      for (const f of own) await db.remove('files', f.id)
      await m.remove(item.id)
      return true
    },
    [confirm, files, m],
  )

  return { setStatus, create, remove, update: m.update, statuses, wf }
}
