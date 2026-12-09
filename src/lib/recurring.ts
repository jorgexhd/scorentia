import { addMonths, addQuarters, addYears, format, parseISO } from 'date-fns'
import { db } from './db'
import { todayISO } from './format'
import type { Expense, Recurrence } from './types'

export function advance(date: string, freq: Recurrence['freq']) {
  const d = parseISO(date)
  const n = freq === 'monthly' ? addMonths(d, 1) : freq === 'quarterly' ? addQuarters(d, 1) : addYears(d, 1)
  return format(n, 'yyyy-MM-dd')
}

export const FREQ_LABEL: Record<Recurrence['freq'], string> = {
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  yearly: 'Anual',
}

/** Genera los gastos de las plantillas recurrentes que ya han vencido. Devuelve cuántos ha creado. */
export async function generateRecurring(): Promise<number> {
  const all = await db.list('expenses')
  const today = todayISO()
  let created = 0
  for (const t of all.filter((e) => e.recurrence?.active)) {
    const r = t.recurrence!
    let next = r.next
    const rows: Partial<Expense>[] = []
    let guard = 0
    while (next <= today && (!r.until || next <= r.until) && guard++ < 60) {
      const { id: _id, created_at: _c, updated_at: _u, user_id: _uid, ...rest } = t
      void _id
      void _c
      void _u
      void _uid
      rows.push({ ...rest, date: next, due_date: null, recurrence: null, template_id: t.id })
      next = advance(next, r.freq)
    }
    if (rows.length) {
      await db.insertMany('expenses', rows)
      await db.update('expenses', t.id, { recurrence: { ...r, next, active: r.until ? next <= r.until : true } })
      created += rows.length
    }
  }
  return created
}
