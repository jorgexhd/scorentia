import { useMemo } from 'react'
import { buildWorkflowIndex } from '@/lib/projects'
import type { FinanceCtx } from '@/lib/tax'
import type { Activity } from '@/lib/types'
import { useMutations, useRows } from './useData'
import { useSettings } from './useSettings'

export function useWorkflowIndex() {
  const { rows: stages, loading: l1 } = useRows('stages')
  const { rows: workflows, loading: l2 } = useRows('workflows')
  const { rows: statuses, loading: l3 } = useRows('workflow_statuses')
  const idx = useMemo(() => buildWorkflowIndex(stages, workflows, statuses), [stages, workflows, statuses])
  return { idx, loading: l1 || l2 || l3 }
}

export function useFinance(): { ctx: FinanceCtx; loading: boolean } {
  const { rows: docs, loading: l1 } = useRows('sales_docs')
  const { rows: expenses, loading: l2 } = useRows('expenses')
  const { rows: movements, loading: l3 } = useRows('movements')
  const { rows: contacts, loading: l4 } = useRows('contacts')
  const { rows: payrolls, loading: l6 } = useRows('payrolls')
  const { settings, loading: l5 } = useSettings()
  const ctx = useMemo(() => ({ docs, expenses, movements, contacts, settings, payrolls }), [docs, expenses, movements, contacts, settings, payrolls])
  return { ctx, loading: l1 || l2 || l3 || l4 || l5 || l6 }
}

/** Registro de actividad para proyectos y cues. */
export function useLog() {
  const m = useMutations('activity')
  return (
    message: string,
    ref: { project_id?: string | null; item_id?: string | null; entity_type?: Activity['entity_type']; entity_id?: string | null } = {},
  ) =>
    m
      .create({
        message,
        project_id: ref.project_id ?? null,
        item_id: ref.item_id ?? null,
        entity_type: ref.entity_type ?? null,
        entity_id: ref.entity_id ?? null,
      })
      .catch(() => {})
}
