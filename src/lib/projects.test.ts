import { describe, expect, it } from 'vitest'
import { isDeliveredStage } from './projects'
import type { Stage } from './types'

const stage = (id: string, position: number, is_done = false) => ({ id, name: id, color: 'neutral', position, is_done }) as Stage

describe('isDeliveredStage', () => {
  const stages = [stage('todo', 0), stage('prod', 1), stage('review', 2), stage('done', 3, true)]
  it('en revisión y terminado ya está entregado; antes no', () => {
    expect(stages.map((s) => isDeliveredStage(s, { stages }))).toEqual([false, false, true, true])
    expect(isDeliveredStage(undefined, { stages })).toBe(false)
  })
  it('con una sola etapa abierta solo cuenta la terminada', () => {
    const two = [stage('todo', 0), stage('done', 1, true)]
    expect(two.map((s) => isDeliveredStage(s, { stages: two }))).toEqual([false, true])
  })
})
