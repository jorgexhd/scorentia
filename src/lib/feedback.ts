// Feedback del publisher por puntos: se pega tal cual llega (email, Trello…) y se parte en puntos
// que se pueden marcar como hechos. Lo tachado con ~~ ~~ (como en Trello) entra ya hecho.
import type { FeedbackPoint, FeedbackRound, Item } from './types'

const BULLET = /^\s*(?:[-*•–]|\d{1,2}[.)])\s+(.*)$/

function cleanPoint(raw: string): { text: string; done: boolean } | null {
  let t = raw.replace(/ /g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return null
  const done = /^~~[\s\S]*~~$/.test(t)
  t = t.replace(/~~/g, '').trim()
  return t ? { text: t, done } : null
}

/**
 * Parte un texto en puntos: cada viñeta («-», «•», «1.», «2)»…) o cada párrafo es un punto.
 * Las líneas sueltas dentro de un párrafo o sangradas bajo una viñeta se unen al punto anterior.
 */
export function splitFeedback(text: string): { text: string; done: boolean }[] {
  const raw: string[] = []
  let cur: string | null = null
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line.replace(/ /g, ' ').trim()) {
      if (cur !== null) raw.push(cur)
      cur = null
      continue
    }
    const m = line.match(BULLET)
    if (m) {
      if (cur !== null) raw.push(cur)
      cur = m[1]
    } else if (cur !== null) cur += ' ' + line.trim()
    else cur = line
  }
  if (cur !== null) raw.push(cur)
  return raw.map(cleanPoint).filter((p): p is { text: string; done: boolean } => !!p)
}

let counter = 0
const localId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Crea una ronda de feedback a partir del texto pegado. */
export function feedbackRound(text: string, date: string, id: (i: number) => string = () => localId()): FeedbackRound {
  return { id: id(-1), date, points: splitFeedback(text).map((p, i) => ({ id: id(i), ...p })) }
}

export function feedbackOf(item: Pick<Item, 'feedback'>): FeedbackRound[] {
  return Array.isArray(item.feedback) ? item.feedback : []
}

export function feedbackCounts(item: Pick<Item, 'feedback'>) {
  let total = 0
  let pending = 0
  for (const r of feedbackOf(item))
    for (const p of r.points) {
      total++
      if (!p.done) pending++
    }
  return { total, pending }
}

export function togglePoint(rounds: FeedbackRound[], roundId: string, pointId: string): FeedbackRound[] {
  return rounds.map((r) => (r.id !== roundId ? r : { ...r, points: r.points.map((p): FeedbackPoint => (p.id === pointId ? { ...p, done: !p.done } : p)) }))
}
