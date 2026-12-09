import { useMemo } from 'react'
import { mergeSettings } from '@/lib/defaults'
import type { SettingsData } from '@/lib/types'
import { useMutations, useRows } from './useData'

export function useSettings() {
  const { rows, loading } = useRows('settings')
  const m = useMutations('settings')
  const row = rows[0]
  const settings = useMemo(() => mergeSettings(row?.data), [row])

  async function save(patch: Partial<SettingsData> | ((s: SettingsData) => Partial<SettingsData>)) {
    const p = typeof patch === 'function' ? patch(settings) : patch
    const data = { ...settings, ...p }
    if (row) await m.update(row.id, { data })
    else await m.create({ data })
  }

  return { settings, loading, save }
}
