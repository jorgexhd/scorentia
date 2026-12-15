// Catálogo: contratos, placements, ingresos por canción/álbum y enlaces de escucha.
import { round2 } from './format'
import { docRate, isIncomeDoc, lineBase } from './tax'
import type { ContactMeta, ContractInfo, Item, ItemMeta, ListenLink, Placement, PlacementMedium, Project, ProjectMeta, SalesDoc } from './types'

/** Categorías de ingreso que son royalties o derechos (el resto: trabajos y licencias). */
export const ROYALTY_CATS = new Set(['royalties_editoriales', 'derechos_autor', 'streaming'])

export const projectMeta = (p: Pick<Project, 'meta'> | null | undefined): ProjectMeta => p?.meta ?? {}
export const itemMeta = (i: Pick<Item, 'meta'> | null | undefined): ItemMeta => i?.meta ?? {}
export const contactMeta = (c: { meta?: ContactMeta | null } | null | undefined): ContactMeta => c?.meta ?? {}

/* ───────────── Contratos ───────────── */

export const CONTRACT_LABEL: Record<ContractInfo['status'], string> = { pending: 'Pendiente de firma', signed: 'Contrato firmado' }

/** El contrato que vale para una canción: el suyo o, si no tiene, el del proyecto. */
export function contractOf(item: Pick<Item, 'meta'>, project?: Pick<Project, 'meta'> | null): { contract: ContractInfo | null; inherited: boolean } {
  const own = itemMeta(item).contract
  if (own) return { contract: own, inherited: false }
  const p = projectMeta(project).contract ?? null
  return { contract: p, inherited: !!p }
}

export type ContractState = 'signed' | 'partial' | 'pending' | null

export function contractSummary(project: Pick<Project, 'meta'>, items: Pick<Item, 'meta'>[]) {
  const own = projectMeta(project).contract ?? null
  let signed = 0
  let pending = 0
  for (const i of items) {
    const c = contractOf(i, project).contract
    if (c?.status === 'signed') signed++
    else if (c?.status === 'pending') pending++
  }
  let state: ContractState = null
  if (own?.status === 'signed' || (items.length > 0 && signed === items.length)) state = 'signed'
  else if (signed > 0) state = 'partial'
  else if (own?.status === 'pending' || pending > 0) state = 'pending'
  return { state, own, signed, pending, total: items.length }
}

/* ───────────── Placements ───────────── */

export const PLACEMENT_MEDIA: { value: PlacementMedium; label: string }[] = [
  { value: 'tv', label: 'Televisión' },
  { value: 'online', label: 'Internet / redes' },
  { value: 'film', label: 'Cine' },
  { value: 'trailer', label: 'Tráiler / promo' },
  { value: 'ad', label: 'Publicidad' },
  { value: 'game', label: 'Videojuego' },
  { value: 'radio', label: 'Radio / pódcast' },
  { value: 'other', label: 'Otro' },
]
export const MEDIUM_LABEL = Object.fromEntries(PLACEMENT_MEDIA.map((m) => [m.value, m.label])) as Record<PlacementMedium, string>

export const placementsOf = (i: Pick<Item, 'meta'>): Placement[] => itemMeta(i).placements ?? []

export interface PlacementRow {
  placement: Placement
  item: Item
  project: Project | undefined
}

/** Todos los placements, del más reciente al más antiguo (los que no tienen fecha, al final). */
export function allPlacements(items: Item[], projects: Project[]): PlacementRow[] {
  const byId = new Map(projects.map((p) => [p.id, p]))
  return items
    .flatMap((item) => placementsOf(item).map((placement) => ({ placement, item, project: byId.get(item.project_id) })))
    .sort((a, b) => (b.placement.date ?? '').localeCompare(a.placement.date ?? ''))
}

/* ───────────── Ingresos por canción y álbum ───────────── */

export interface IncomeEntry {
  doc: SalesDoc
  lineId: string
  concept: string
  date: string
  /** Base imponible en euros (negativa en rectificativas). */
  amount: number
  projectId: string
  itemId: string | null
  royalty: boolean
  /** Cómo se ha vinculado: en la línea, por un placement o por el proyecto de la factura. */
  via: 'line' | 'placement' | 'doc'
}

/**
 * Reparte cada línea de las facturas emitidas entre proyectos y canciones.
 * Prioridad: la canción o el proyecto de la línea → el placement que apunta a la factura → el proyecto de la factura.
 */
export function attributeIncome(docs: SalesDoc[], items: Pick<Item, 'id' | 'project_id' | 'meta'>[]): IncomeEntry[] {
  const itemProject = new Map(items.map((i) => [i.id, i.project_id]))
  const byPlacement = new Map<string, string>()
  for (const i of items) for (const p of placementsOf(i)) if (p.doc_id && !byPlacement.has(p.doc_id)) byPlacement.set(p.doc_id, i.id)
  const out: IncomeEntry[] = []
  for (const d of docs) {
    if (!isIncomeDoc(d)) continue
    const rate = docRate(d)
    const royalty = ROYALTY_CATS.has(d.category ?? '')
    for (const l of d.lines ?? []) {
      const amount = round2(lineBase(l) * rate)
      if (!amount) continue
      let itemId: string | null = l.item_id && itemProject.has(l.item_id) ? l.item_id : null
      let projectId: string | null = itemId ? itemProject.get(itemId)! : (l.project_id ?? null)
      let via: IncomeEntry['via'] = 'line'
      if (!projectId) {
        const pi = byPlacement.get(d.id)
        if (pi && itemProject.has(pi)) {
          itemId = pi
          projectId = itemProject.get(pi)!
          via = 'placement'
        } else if (d.project_id) {
          projectId = d.project_id
          via = 'doc'
        }
      }
      if (!projectId) continue
      out.push({ doc: d, lineId: l.id, concept: l.concept, date: d.issue_date, amount, projectId, itemId, royalty, via })
    }
  }
  return out
}

export interface IncomeTotals {
  total: number
  licenses: number
  royalties: number
  count: number
}

export function sumIncome(entries: IncomeEntry[]): IncomeTotals {
  const t = { total: 0, licenses: 0, royalties: 0, count: 0 }
  const docs = new Set<string>()
  for (const e of entries) {
    t.total += e.amount
    if (e.royalty) t.royalties += e.amount
    else t.licenses += e.amount
    docs.add(e.doc.id)
  }
  return { total: round2(t.total), licenses: round2(t.licenses), royalties: round2(t.royalties), count: docs.size }
}

export function incomeBy<K extends 'projectId' | 'itemId'>(entries: IncomeEntry[], key: K) {
  const m = new Map<string, IncomeEntry[]>()
  for (const e of entries) {
    const k = e[key]
    if (k) m.set(k, [...(m.get(k) ?? []), e])
  }
  return m
}

/* ───────────── W-8BEN ───────────── */

/** El W-8BEN vale hasta el 31 de diciembre del tercer año siguiente al de la firma. */
export function w8benExpiry(signed: string | null | undefined) {
  if (!signed || !/^\d{4}-/.test(signed)) return null
  return `${Number(signed.slice(0, 4)) + 3}-12-31`
}

/* ───────────── Enlaces de escucha ───────────── */

export interface ListenTarget {
  platform: string
  /** Streaming público (true) o catálogo para la industria (false). */
  streaming: boolean
  embed?: { src: string; height?: number; video?: boolean }
}

const STREAMING_HOSTS: [RegExp, string][] = [
  [/(^|\.)spotify\.com$/, 'Spotify'],
  [/(^|\.)music\.apple\.com$/, 'Apple Music'],
  [/^music\.youtube\.com$/, 'YouTube Music'],
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'],
  [/(^|\.)soundcloud\.com$/, 'SoundCloud'],
  [/(^|\.)deezer\.com$/, 'Deezer'],
  [/(^|\.)tidal\.com$/, 'Tidal'],
  [/(^|\.)bandcamp\.com$/, 'Bandcamp'],
  [/^music\.amazon\.[a-z.]+$/, 'Amazon Music'],
]
const INDUSTRY_HOSTS: [RegExp, string][] = [
  [/(^|\.)disco\.ac$/, 'Disco'],
  [/(^|\.)dropbox\.com$/, 'Dropbox'],
  [/^drive\.google\.com$/, 'Google Drive'],
  [/(^|\.)wetransfer\.com$|^we\.tl$/, 'WeTransfer'],
  [/(^|\.)box\.com$/, 'Box'],
  [/(^|\.)sourceaudio\.com$/, 'SourceAudio'],
]

export function normalizeUrl(raw: string) {
  const t = raw.trim()
  if (!t) return ''
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}

/** El enlace listo para abrir, o null si no es una dirección web válida. */
export function safeLink(raw: string | null | undefined): string | null {
  const t = normalizeUrl(raw ?? '')
  if (!t) return null
  try {
    const u = new URL(t)
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null
  } catch {
    return null
  }
}

function prettyHost(host: string) {
  const h = host.replace(/^www\./, '')
  return h
}

export function listenTarget(raw: string): ListenTarget {
  let u: URL
  try {
    u = new URL(normalizeUrl(raw))
  } catch {
    return { platform: raw, streaming: false }
  }
  const host = u.hostname.toLowerCase()
  const path = u.pathname
  const stream = STREAMING_HOSTS.find(([re]) => re.test(host))
  if (stream) {
    const platform = stream[1]
    const t: ListenTarget = { platform, streaming: true }
    if (platform === 'Spotify') {
      const m = path.match(/^\/(?:intl-[a-z-]+\/)?(album|track|playlist|artist|episode|show)\/([A-Za-z0-9]+)/)
      if (m) t.embed = { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}`, height: m[1] === 'track' || m[1] === 'episode' ? 152 : 352 }
    } else if (platform === 'Apple Music') {
      if (/^\/[a-z]{2}\/(album|playlist|song|music-video)\//.test(path)) {
        const single = path.includes('/song/') || u.searchParams.has('i')
        t.embed = { src: `https://embed.music.apple.com${path}${u.search}`, height: single ? 175 : 450 }
      }
    } else if (platform === 'YouTube' || platform === 'YouTube Music') {
      const list = u.searchParams.get('list')
      const id = host === 'youtu.be' ? path.slice(1).split('/')[0] : path.startsWith('/watch') ? u.searchParams.get('v') : path.match(/^\/(?:embed|shorts|live)\/([\w-]+)/)?.[1]
      if (id) t.embed = { src: `https://www.youtube-nocookie.com/embed/${id}${list ? `?list=${list}` : ''}`, video: true }
      else if (list) t.embed = { src: `https://www.youtube-nocookie.com/embed/videoseries?list=${list}`, video: true }
    } else if (platform === 'SoundCloud') {
      if (path.split('/').filter(Boolean).length >= 2)
        t.embed = { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com${path}`)}&color=%232f5bff&visual=false&show_comments=false`, height: path.includes('/sets/') ? 450 : 166 }
    } else if (platform === 'Deezer') {
      const m = path.match(/^\/(?:[a-z]{2}\/)?(album|track|playlist)\/(\d+)/)
      if (m) t.embed = { src: `https://widget.deezer.com/widget/auto/${m[1]}/${m[2]}`, height: m[1] === 'track' ? 150 : 300 }
    }
    return t
  }
  const ind = INDUSTRY_HOSTS.find(([re]) => re.test(host))
  return { platform: ind ? ind[1] : prettyHost(host), streaming: false }
}

/** Si el enlace va en «Plataformas» o en «Para la industria» (lo puedes cambiar a mano). */
export function isStreamingLink(l: Pick<ListenLink, 'url' | 'kind'>) {
  if (l.kind) return l.kind === 'streaming'
  return listenTarget(l.url).streaming
}
