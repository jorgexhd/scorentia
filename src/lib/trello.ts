// Importa un tablero de Trello (Menú del tablero → Imprimir, exportar y compartir → Exportar como JSON).
// Cada lista es un álbum o un custom; su primera tarjeta, «Brief», trae la descripción y la entrega;
// el resto son las canciones, con su estado en las etiquetas y el feedback en los comentarios.
// Los ids se derivan de los de Trello: volver a importar el mismo tablero no duplica nada.
import { splitFeedback } from './feedback'
import type { Contact, FeedbackRound, Item, Project, Stage, Workflow, WorkflowStatus } from './types'

export interface TrelloList {
  id: string
  name: string
  closed: boolean
  pos: number
}
export interface TrelloCard {
  id: string
  name: string
  desc?: string
  closed: boolean
  idList: string
  idLabels: string[]
  due?: string | null
  pos: number
  dateLastActivity?: string
  attachments?: unknown[]
}
export interface TrelloAction {
  id: string
  type: string
  date: string
  data: { text?: string; card?: { id: string } }
}
export interface TrelloBoard {
  name?: string
  lists: TrelloList[]
  cards: TrelloCard[]
  labels: { id: string; name: string }[]
  actions?: TrelloAction[]
}

export function isTrelloBoard(x: unknown): x is TrelloBoard {
  const b = x as TrelloBoard
  return !!b && Array.isArray(b.lists) && Array.isArray(b.cards) && Array.isArray(b.labels)
}

/* ───────────── Ids estables ───────────── */

/** UUID determinista a partir de un texto (FNV-1a, cuatro pasadas). */
export function stableId(seed: string) {
  const part = (salt: number) => {
    let h = (0x811c9dc5 ^ Math.imul(salt, 0x9e3779b1)) >>> 0
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    h ^= h >>> 15
    h = Math.imul(h, 0x2c1b3c6d)
    h ^= h >>> 12
    return (h >>> 0).toString(16).padStart(8, '0')
  }
  const x = part(1) + part(2) + part(3) + part(4)
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-5${x.slice(13, 16)}-${((parseInt(x[16], 16) & 3) | 8).toString(16)}${x.slice(17, 20)}-${x.slice(20, 32)}`
}

/* ───────────── Flujo «Publisher» ───────────── */

/** Estados del flujo, en orden. stage: 0 por hacer · 1 en producción · 2 en revisión · 3 entregado. */
export const PUBLISHER_FLOW: { name: string; stage: 0 | 1 | 2 | 3 }[] = [
  { name: 'Por empezar', stage: 0 },
  { name: 'En proceso', stage: 1 },
  { name: 'Necesita cambios', stage: 1 },
  { name: 'No revisado', stage: 2 },
  { name: 'Pendiente de revisión', stage: 2 },
  { name: 'Aprobado', stage: 2 },
  { name: 'Stems hechos', stage: 2 },
  { name: 'Stems enviados', stage: 2 },
  { name: 'Stems aprobados', stage: 3 },
  { name: 'Finalizado', stage: 3 },
  { name: 'Rechazado', stage: 3 },
]
export const PUBLISHER_WORKFLOW_ID = stableId('scorentia:workflow:publisher')
const statusId = (name: string) => stableId(`scorentia:workflow:publisher:${name}`)

/** Etiquetas de Trello que no son estados: van como etiquetas de la canción. */
const LABEL_TAGS: Record<string, string> = { contratosfirmados: 'Contratos firmados', placement: 'Placement', noplacement: 'No placement' }

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const STATUS_BY_LABEL = new Map(PUBLISHER_FLOW.map((s, i) => [norm(s.name), i]))

/* ───────────── Nombres ───────────── */

/** «POWER-HAUS CREATIVE» → «Power-Haus Creative». Respeta lo que ya viene en mayúsculas y minúsculas. */
export function titleCase(s: string) {
  if (s !== s.toUpperCase()) return s.trim()
  return s
    .toLowerCase()
    .replace(/(^|[\s\-/(])([a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toUpperCase())
    .trim()
}

/** Publishers abreviados en el tablero → nombre del contacto. */
export const PUBLISHER_ALIASES: Record<string, string> = {
  ph: 'Pitch Hammer',
  gs: 'Gothic Storm',
  reallyslowmotion: 'RSM',
  epicenter: 'Epicenter Music',
}

export interface ParsedList {
  publisher: string | null
  sublabel: string | null
  name: string
  type: 'Álbum' | 'Custom'
  tags: string[]
}

/** «(VANGUARD - PH) "DARK EDM" - Album» → Pitch Hammer · etiqueta Vanguard · «DARK EDM» · Álbum */
export function parseListName(raw: string): ParsedList {
  const m = raw.match(/^\s*\(([^)]+)\)\s*(.*)$/)
  let rest = (m ? m[2] : raw).trim()
  let publisher: string | null = null
  let sublabel: string | null = null
  if (m) {
    const parts = m[1].split(/\s+[-–]\s+/).map((x) => x.trim())
    publisher = parts[parts.length - 1]
    if (parts.length > 1) sublabel = titleCase(parts.slice(0, -1).join(' '))
  }
  const tags: string[] = []
  if (sublabel) tags.push(sublabel)
  rest = rest.replace(/\(\s*collab\s+([^)]+)\)/i, (_, who: string) => {
    tags.push(`Collab ${titleCase(who.trim())}`)
    return ''
  })
  rest = rest.replace(/^[-–]\s*/, '').trim()
  const type = /\bcustom\b|trailerized/i.test(rest) ? 'Custom' : 'Álbum'
  let catalog: string | null = null
  rest = rest.replace(/\s+[-–]\s+([A-Z]{2,6}\d{2,4})\s*$/, (_, c: string) => {
    catalog = c
    return ''
  })
  const quoted = rest.includes('"')
  rest = rest.replace(/\s*[-–]?\s*\(?\b(album|custom)\b\)?\s*$/i, (all: string, w: string) => (w.toLowerCase() === 'custom' || /[-–(]/.test(all) || quoted ? '' : all))
  rest = rest.replace(/"/g, '').replace(/\s+[-–]\s*$/, '').replace(/\s+/g, ' ').trim()
  return { publisher, sublabel, name: (catalog ? `${rest} (${catalog})` : rest) || raw.trim(), type, tags }
}

/** Condiciones del brief: «Brief (60£/track)» → 60 GBP por canción. */
export function parseBriefTerms(name: string): { terms: string | null; fee: number | null; currency: string | null } {
  const terms = name.match(/\(([^)]*)\)/)?.[1]?.trim() || null
  if (!terms) return { terms: null, fee: null, currency: null }
  const m = terms.match(/([£$€])\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*([£$€])/)
  if (!m || /no\s+pagan/i.test(terms)) return { terms, fee: null, currency: null }
  const sym = m[1] ?? m[4]
  const fee = Number((m[2] ?? m[3]).replace(',', '.'))
  return { terms, fee, currency: sym === '£' ? 'GBP' : sym === '$' ? 'USD' : 'EUR' }
}

/** Enlaces de Trello en markdown → texto plano con la URL. */
export function cleanTrelloText(s: string) {
  return s
    .replace(/\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_, text: string, url: string) => (!text || text === url ? url : `${text} (${url})`))
    .replace(/ /g, ' ')
    .trim()
}

const dateOfId = (id: string) => {
  const t = parseInt(id.slice(0, 8), 16)
  return Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString().slice(0, 10) : null
}

const isBrief = (c: TrelloCard) => /^\s*brief\b/i.test(c.name)
const isYearList = (l: TrelloList) => /achievement/i.test(l.name) || /^\s*(19|20)\d{2}\b\D*$/.test(l.name)

/* ───────────── Plan ───────────── */

type New<T> = Omit<T, 'user_id' | 'created_at' | 'updated_at'>

export interface TrelloPlanProject {
  project: Partial<Project> & { id: string }
  items: (Partial<Item> & { id: string })[]
  clientName: string | null
  newClient: boolean
  exists: boolean
}

export interface TrelloPlan {
  workflow: New<Workflow> | null
  statuses: New<WorkflowStatus>[]
  contacts: (Partial<Contact> & { id: string })[]
  projects: TrelloPlanProject[]
  feedback: { points: number; done: number }
  skipped: { archivedLists: number; archivedCards: number; yearLists: number; attachments: number }
}

export interface TrelloCtx {
  stages: Stage[]
  contacts: Contact[]
  workflows: Workflow[]
  statuses: WorkflowStatus[]
  projectIds: Set<string>
  itemIds: Set<string>
  nextProjectPosition: number
}

export function planTrello(board: TrelloBoard, ctx: TrelloCtx): TrelloPlan {
  const labels = new Map(board.labels.map((l) => [l.id, l.name]))
  const stages = [...ctx.stages].sort((a, b) => a.position - b.position)
  const stageFor = (i: 0 | 1 | 2 | 3) => (i === 3 ? (stages.find((s) => s.is_done) ?? stages[stages.length - 1]) : stages[Math.min(i, stages.length - 1)])

  // Flujo «Publisher» (si no existe ya)
  const hasWorkflow = ctx.workflows.some((w) => w.id === PUBLISHER_WORKFLOW_ID)
  const workflow: New<Workflow> | null = hasWorkflow
    ? null
    : {
        id: PUBLISHER_WORKFLOW_ID,
        name: 'Publisher',
        description: 'Álbumes y customs para publishers: canción → revisión → stems → finalizado.',
        item_label: 'Canción',
        item_label_plural: 'Canciones',
        is_default: true,
        position: Math.max(-1, ...ctx.workflows.map((w) => w.position)) + 1,
      }
  // Si el flujo ya existe se respetan sus estados (aunque hayas borrado o renombrado alguno).
  const statuses: New<WorkflowStatus>[] = hasWorkflow
    ? []
    : PUBLISHER_FLOW.map((s, i) => ({ id: statusId(s.name), workflow_id: PUBLISHER_WORKFLOW_ID, stage_id: stageFor(s.stage)?.id ?? '', name: s.name, position: i }))
  const ownStatuses = ctx.statuses.filter((s) => s.workflow_id === PUBLISHER_WORKFLOW_ID).sort((a, b) => a.position - b.position)
  const resolveStatus = (name: string) => {
    if (!hasWorkflow) return statusId(name)
    const own = ownStatuses.find((s) => s.id === statusId(name)) ?? ownStatuses.find((s) => norm(s.name) === norm(name))
    return own?.id ?? ownStatuses[0]?.id ?? null
  }

  // Contactos
  const contacts: TrelloPlan['contacts'] = []
  const byNorm = new Map(ctx.contacts.map((c) => [norm(c.name), c]))
  const resolveClient = (pub: string | null): { id: string | null; name: string | null; isNew: boolean; currency: string | null } => {
    if (!pub) return { id: null, name: null, isNew: false, currency: null }
    const key = norm(pub)
    const alias = PUBLISHER_ALIASES[key]
    const target = norm(alias ?? pub)
    let c = byNorm.get(target)
    if (!c && target.length >= 4) c = ctx.contacts.find((x) => norm(x.name).startsWith(target) || (norm(x.name).length >= 4 && target.startsWith(norm(x.name))))
    if (c) return { id: c.id, name: c.name, isNew: false, currency: c.currency }
    const id = stableId(`trello:contact:${target}`)
    const before = ctx.contacts.find((x) => x.id === id)
    if (before) return { id, name: before.name, isNew: false, currency: before.currency }
    let fresh = contacts.find((x) => x.id === id)
    if (!fresh) {
      fresh = {
        id,
        kind: 'client',
        name: alias ?? titleCase(pub),
        country: 'US',
        is_company: true,
        currency: 'USD',
        language: 'en',
        tax_regime: 'auto',
        tags: ['Publisher'],
        active: true,
        notes: 'Creado al importar Trello: revisa el país y los datos fiscales antes de facturar.',
      }
      contacts.push(fresh)
    }
    return { id, name: fresh.name ?? pub, isNew: true, currency: fresh.currency ?? null }
  }

  // Comentarios por tarjeta (más antiguos primero)
  const comments = new Map<string, TrelloAction[]>()
  for (const a of board.actions ?? [])
    if (a.type === 'commentCard' && a.data?.card?.id && a.data.text) comments.set(a.data.card.id, [...(comments.get(a.data.card.id) ?? []), a])
  for (const list of comments.values()) list.sort((a, b) => a.date.localeCompare(b.date))

  const skipped = { archivedLists: 0, archivedCards: 0, yearLists: 0, attachments: 0 }
  const feedback = { points: 0, done: 0 }
  const projects: TrelloPlanProject[] = []
  const lists = [...board.lists].sort((a, b) => a.pos - b.pos)
  let position = ctx.nextProjectPosition

  for (const list of lists) {
    if (list.closed) {
      skipped.archivedLists++
      continue
    }
    if (isYearList(list)) {
      skipped.yearLists++
      continue
    }
    const all = board.cards.filter((c) => c.idList === list.id).sort((a, b) => a.pos - b.pos)
    skipped.archivedCards += all.filter((c) => c.closed).length
    const cards = all.filter((c) => !c.closed)
    if (!cards.length) continue
    skipped.attachments += cards.reduce((s, c) => s + (c.attachments?.length ?? 0), 0)
    const parsed = parseListName(list.name)
    const brief = cards.find(isBrief)
    const songs = cards.filter((c) => c !== brief)
    const terms = brief ? parseBriefTerms(brief.name) : { terms: null, fee: null, currency: null }
    const client = resolveClient(parsed.publisher)

    // Descripción: condiciones + brief + comentarios del brief
    const parts: string[] = []
    if (terms.terms) parts.push(`Condiciones: ${terms.terms}`)
    if (brief?.desc?.trim()) parts.push(cleanTrelloText(brief.desc))
    for (const a of brief ? (comments.get(brief.id) ?? []) : []) parts.push(`Comentario del ${a.date.slice(0, 10)}:\n${cleanTrelloText(a.data.text ?? '')}`)

    // Una lista con solo el brief etiquetado: el propio brief es la canción
    const songCards = songs.length ? songs : brief && brief.idLabels.some((l) => STATUS_BY_LABEL.has(norm(labels.get(l) ?? ''))) ? [brief] : []

    const projectId = stableId(`trello:list:${list.id}`)
    const items: TrelloPlanProject['items'] = songCards.map((card, i) => {
      let best = -1
      const tags: string[] = []
      for (const l of card.idLabels) {
        const n = norm(labels.get(l) ?? '')
        const s = STATUS_BY_LABEL.get(n)
        if (s != null) {
          if (PUBLISHER_FLOW[s].name === 'Rechazado') best = s
          else if (best < 0 || (PUBLISHER_FLOW[best].name !== 'Rechazado' && s > best)) best = s
        } else if (LABEL_TAGS[n]) tags.push(LABEL_TAGS[n])
      }
      const flow = PUBLISHER_FLOW[best < 0 ? 0 : best]
      const rounds: FeedbackRound[] = card === brief ? [] : (comments.get(card.id) ?? []).map((a) => ({
        id: stableId(`trello:action:${a.id}`),
        date: a.date.slice(0, 10),
        points: splitFeedback(cleanTrelloText(a.data.text ?? '')).map((p, k) => ({ id: `${a.id}-${k}`, ...p })),
      })).filter((r) => r.points.length)
      for (const r of rounds)
        for (const p of r.points) {
          feedback.points++
          if (p.done) feedback.done++
        }
      const id = stableId(`trello:card:${card.id}`)
      return {
        id,
        project_id: projectId,
        status_id: resolveStatus(flow.name),
        title: card === brief ? parsed.name : card.name.trim(),
        number: i + 1,
        position: i,
        due_date: null,
        duration: null,
        bpm: null,
        musical_key: null,
        fee: terms.fee,
        notes: card === brief ? null : cleanTrelloText(card.desc ?? '') || null,
        isrc: null,
        iswc: null,
        tags,
        completed_at: flow.stage === 3 ? (card.dateLastActivity ?? null) : null,
        feedback: rounds,
      }
    })

    projects.push({
      project: {
        id: projectId,
        name: parsed.name,
        client_id: client.id,
        workflow_id: PUBLISHER_WORKFLOW_ID,
        type: parsed.type,
        stage_override: null,
        archived: false,
        budget: terms.fee != null ? terms.fee * Math.max(1, items.length) : null,
        currency: terms.currency ?? client.currency ?? 'EUR',
        start_date: brief ? dateOfId(brief.id) : dateOfId(list.id),
        due_date: brief?.due ? brief.due.slice(0, 10) : null,
        description: parts.join('\n\n') || null,
        color: null,
        tags: parsed.tags,
        position: position++,
      },
      items,
      clientName: client.name,
      newClient: client.isNew,
      exists: ctx.projectIds.has(projectId),
    })
  }

  return { workflow, statuses, contacts, projects, feedback, skipped }
}

/* ───────────── Aplicar ───────────── */

export interface TrelloResult {
  contacts: number
  projects: number
  items: number
  workflow: boolean
}

/** Qué se va a crear de verdad: los proyectos y canciones que ya existen (de una importación anterior) se saltan. */
export function pendingOf(plan: TrelloPlan, itemIds: Set<string>) {
  const projects = plan.projects.filter((p) => !p.exists).map((p) => p.project)
  const items = plan.projects.flatMap((p) => p.items.filter((i) => !itemIds.has(i.id)))
  return { projects, items }
}

/**
 * Guarda el plan en orden (contactos → flujo → estados → proyectos → canciones) para que las claves
 * ajenas de Supabase siempre apunten a algo que ya existe.
 */
export async function applyTrello(
  plan: TrelloPlan,
  deps: {
    itemIds: Set<string>
    workflows: Workflow[]
    insertMany: <T extends 'contacts' | 'workflows' | 'workflow_statuses' | 'projects' | 'items'>(table: T, rows: unknown[]) => Promise<unknown>
    update: (table: 'workflows', id: string, patch: Partial<Workflow>) => Promise<unknown>
  },
): Promise<TrelloResult> {
  if (plan.statuses.some((s) => !s.stage_id)) throw new Error('No hay etapas de proyecto configuradas.')
  const { projects, items } = pendingOf(plan, deps.itemIds)
  if (plan.contacts.length) await deps.insertMany('contacts', plan.contacts)
  if (plan.workflow) {
    for (const w of deps.workflows.filter((w) => w.is_default)) await deps.update('workflows', w.id, { is_default: false })
    await deps.insertMany('workflows', [plan.workflow])
    await deps.insertMany('workflow_statuses', plan.statuses)
  }
  if (projects.length) await deps.insertMany('projects', projects)
  if (items.length) await deps.insertMany('items', items)
  return { contacts: plan.contacts.length, projects: projects.length, items: items.length, workflow: !!plan.workflow }
}
