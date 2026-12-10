// Aspecto de los proyectos en la galería: color por publisher, color por etiqueta,
// forma de onda de la portada generada y año del proyecto. Todo determinista: el mismo
// proyecto se ve siempre igual, y todos los de un publisher comparten color.
import type { Project } from './types'

export const PAINTS = 12

export function hashStr(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Variable CSS de la pintura n (1…12), definida en theme.css. */
export const paint = (n: number) => `var(--paint-${(((n - 1) % PAINTS) + PAINTS) % PAINTS + 1})`

/** Color del proyecto: el de su publisher (o el suyo propio si no tiene). */
export function paintOf(key: string) {
  return paint((hashStr(key) % PAINTS) + 1)
}

/** Etiquetas fijas con color reconocible; el resto, por hash. */
const LABEL_PAINT: Record<string, number> = { álbum: 1, album: 1, custom: 2, placement: 7, 'no placement': 6, 'contratos firmados': 5 }
export function labelPaint(label: string) {
  const k = label.trim().toLowerCase()
  return LABEL_PAINT[k] ? paint(LABEL_PAINT[k]) : paintOf(`label:${k}`)
}

/** Alturas (0…1) de una forma de onda pseudoaleatoria, suavizada para que parezca audio. */
export function waveform(seed: string, n = 40) {
  let x = hashStr(seed) || 1
  const rand = () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return ((x >>> 0) % 1000) / 1000
  }
  const raw = Array.from({ length: n }, () => rand())
  const env = (i: number) => 0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / n) ** 0.6
  return raw.map((v, i) => {
    const prev = raw[i - 1] ?? v
    const next = raw[i + 1] ?? v
    return Math.max(0.08, Math.min(1, ((v * 2 + prev + next) / 4) * env(i) * 1.25))
  })
}

/** Año del proyecto: el de la entrega; si no hay, el de inicio; si no, el de alta. */
export function projectYear(p: Pick<Project, 'due_date' | 'start_date' | 'created_at'>): number | null {
  const d = p.due_date || p.start_date || p.created_at
  const y = d ? Number(d.slice(0, 4)) : NaN
  return Number.isFinite(y) && y > 1900 ? y : null
}
