// Cliente de la API de Gmail desde el navegador. El permiso duradero vive en una cookie cifrada que solo
// lee /api/google; aquí solo se guarda el token de acceso de una hora (sessionStorage de esta pestaña).
import { supabase } from '@/lib/db'
import { parseAddressList, decodeMimeWords, b64urlToBytes, type Address, type GmailMessage, type GmailThread } from './mime'

export class GmailError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message)
  }
}

/* ───────────── Sesión con Google ───────────── */

const TOKEN_KEY = 'scorentia.gmail.token'
type Token = { value: string; exp: number; email: string | null }
let token: Token | null = (() => {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null
    return t && t.exp > Date.now() + 60_000 ? t : null
  } catch {
    return null
  }
})()

function setToken(t: Token | null) {
  token = t
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t))
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* modo privado */
  }
}

async function server<T>(action: 'status' | 'token' | 'disconnect'): Promise<T> {
  const sb = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined
  let r: Response
  try {
    r = await fetch('/api/google', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(sb ? { Authorization: `Bearer ${sb}` } : {}) },
      body: JSON.stringify({ action }),
    })
  } catch {
    throw new GmailError('Sin conexión con el servidor de la app.', 0, 'offline')
  }
  const text = await r.text()
  let json: { error?: string; code?: string } & Record<string, unknown>
  try {
    json = JSON.parse(text)
  } catch {
    throw new GmailError('La conexión con Gmail funciona en la versión publicada en Vercel (o con «npm run dev»).', 503, 'no_server')
  }
  if (!r.ok) throw new GmailError(json.error ?? `Error ${r.status}`, r.status, json.code)
  return json as T
}

export interface GmailStatus {
  /** La app tiene la función /api/google (Vercel o npm run dev). */
  server: boolean
  /** GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET puestos en Vercel. */
  configured: boolean
  connected: boolean
  email: string | null
}

export async function gmailStatus(): Promise<GmailStatus> {
  try {
    const s = await server<Omit<GmailStatus, 'server'>>('status')
    return { ...s, server: true }
  } catch (e) {
    if (e instanceof GmailError && (e.code === 'no_server' || e.status === 404)) return { server: false, configured: false, connected: false, email: null }
    throw e
  }
}

let inflight: Promise<string> | null = null

/** Token de acceso válido (lo renueva el servidor con el permiso guardado). */
export async function accessToken(force = false): Promise<string> {
  if (!force && token && token.exp - 60_000 > Date.now()) return token.value
  inflight ??= server<{ access_token: string; expires_in: number; email: string | null }>('token')
    .then((j) => {
      setToken({ value: j.access_token, exp: Date.now() + Number(j.expires_in || 3600) * 1000, email: j.email })
      return j.access_token
    })
    .catch((e) => {
      if (e instanceof GmailError && e.code === 'reconnect') setToken(null)
      throw e
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Abre la ventana de permisos de Google; se resuelve cuando vuelve conectada. */
export function connectGmail(hint?: string | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = `/api/google?start=1${hint ? `&hint=${encodeURIComponent(hint)}` : ''}`
    const w = window.open(url, 'scorentia-gmail', 'popup,width=520,height=700')
    if (!w) {
      reject(new GmailError('El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes de esta web y vuelve a pulsar.', 0, 'popup_blocked'))
      return
    }
    let done = false
    const finish = (err?: GmailError) => {
      if (done) return
      done = true
      clearInterval(timer)
      window.removeEventListener('message', onMsg)
      if (err) reject(err)
      else resolve()
    }
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'scorentia-gmail') return
      setToken(null)
      finish(e.data.ok ? undefined : new GmailError(String(e.data.error ?? 'No se ha podido conectar'), 0, 'denied'))
    }
    // Si la ventana se cierra sin avisar, esperamos un poco por si el mensaje llega tarde.
    const timer = setInterval(() => {
      if (w.closed) setTimeout(() => finish(new GmailError('Se ha cerrado la ventana de Google antes de terminar.', 0, 'closed')), 800)
    }, 500)
    window.addEventListener('message', onMsg)
  })
}

export async function disconnectGmail() {
  await server('disconnect')
  setToken(null)
}

/* ───────────── API REST ───────────── */

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me'
type Query = Record<string, string | number | boolean | string[] | undefined | null>
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function gmail<T>(path: string, init: RequestInit & { query?: Query } = {}, tries = 0, refreshed = false): Promise<T> {
  const url = new URL(path.startsWith('https://') ? path : BASE + path)
  for (const [k, v] of Object.entries(init.query ?? {})) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x))
    else url.searchParams.set(k, String(v))
  }
  const t = await accessToken(refreshed && tries === 0)
  const { query: _q, ...rest } = init
  const r = await fetch(url, { ...rest, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${t}` } })
  // Token caducado o revocado: se pide uno nuevo una sola vez
  if (r.status === 401 && !refreshed) return gmail(path, init, 0, true)
  let err: { error?: { message?: string; errors?: { reason?: string }[] } } | null = null
  if (!r.ok) err = await r.json().catch(() => null)
  const rate = r.status === 429 || (r.status === 403 && !!err?.error?.errors?.some((x) => /rateLimit/i.test(x.reason ?? '')))
  if ((rate || r.status >= 500) && tries < 3) {
    await sleep(400 * 2 ** tries + Math.random() * 300)
    return gmail(path, init, tries + 1, refreshed)
  }
  if (!r.ok) {
    const msg = err?.error?.message ?? `Gmail ha respondido ${r.status}`
    throw new GmailError(r.status === 403 && /insufficient/i.test(msg) ? 'Falta el permiso de Gmail. Desconecta y vuelve a conectar marcando la casilla de Gmail.' : msg, r.status)
  }
  if (r.status === 204) return undefined as T
  const text = await r.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export interface GmailLabel {
  id: string
  name: string
  type: 'system' | 'user'
  messagesUnread?: number
  threadsUnread?: number
  threadsTotal?: number
  color?: { backgroundColor?: string; textColor?: string }
  labelListVisibility?: string
}

export const listLabels = () => gmail<{ labels: GmailLabel[] }>('/labels').then((r) => r.labels ?? [])
export const getLabel = (id: string) => gmail<GmailLabel>(`/labels/${encodeURIComponent(id)}`)

export interface SendAs {
  sendAsEmail: string
  displayName?: string
  signature?: string
  isDefault?: boolean
  isPrimary?: boolean
}
export const listSendAs = () => gmail<{ sendAs: SendAs[] }>('/settings/sendAs').then((r) => r.sendAs ?? [])

export const getThread = (id: string) => gmail<GmailThread>(`/threads/${id}`, { query: { format: 'full' } })

export const modifyThread = (id: string, add: string[], remove: string[]) =>
  gmail<GmailThread>(`/threads/${id}/modify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }) })
export const trashThread = (id: string) => gmail<GmailThread>(`/threads/${id}/trash`, { method: 'POST' })
export const untrashThread = (id: string) => gmail<GmailThread>(`/threads/${id}/untrash`, { method: 'POST' })

export const getAttachment = (messageId: string, attachmentId: string) =>
  gmail<{ data: string; size: number }>(`/messages/${messageId}/attachments/${encodeURIComponent(attachmentId)}`).then((r) => r.data)

/** Envía un mensaje MIME (solo ASCII: buildMime lo codifica todo). Con threadId queda en la misma conversación. */
export async function sendRaw(raw: string, threadId?: string | null) {
  const b = `sc${Math.random().toString(36).slice(2)}`
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(threadId ? { threadId } : {})}\r\n--${b}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${b}--`
  return gmail<GmailMessage>('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send', {
    method: 'POST',
    query: { uploadType: 'multipart' },
    headers: { 'Content-Type': `multipart/related; boundary=${b}` },
    body,
  })
}

/* ───────────── Listas de conversaciones ───────────── */

export interface ThreadSummary {
  id: string
  historyId: string
  subject: string
  snippet: string
  date: number
  /** Remitentes en orden, sin repetir. */
  people: Address[]
  count: number
  labelIds: string[]
  unread: boolean
  starred: boolean
  attachments: boolean
  draft: boolean
}

const summaryCache = new Map<string, ThreadSummary>()

function summarize(t: GmailThread): ThreadSummary {
  const msgs = t.messages ?? []
  const h = (m: GmailMessage, n: string) => decodeMimeWords(m.payload?.headers?.find((x) => x.name.toLowerCase() === n.toLowerCase())?.value ?? '')
  const labels = new Set<string>()
  const people: Address[] = []
  for (const m of msgs) {
    m.labelIds?.forEach((l) => labels.add(l))
    const from = parseAddressList(h(m, 'From'))[0]
    if (from && !people.some((p) => p.email.toLowerCase() === from.email.toLowerCase())) people.push(from)
  }
  const last = msgs[msgs.length - 1]
  const first = msgs[0]
  return {
    id: t.id,
    historyId: t.historyId ?? '',
    subject: first ? h(first, 'Subject') : '',
    snippet: last?.snippet ?? t.snippet ?? '',
    date: Number(last?.internalDate ?? 0),
    people,
    count: msgs.length,
    labelIds: [...labels],
    unread: labels.has('UNREAD'),
    starred: labels.has('STARRED'),
    attachments: msgs.some((m) => /multipart\/mixed/i.test(m.payload?.mimeType ?? '')),
    draft: msgs.some((m) => m.labelIds?.includes('DRAFT')),
  }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++
        out[k] = await fn(items[k])
      }
    }),
  )
  return out
}

export interface ThreadPage {
  threads: ThreadSummary[]
  nextPageToken?: string
  estimate: number
}

/** Una página de conversaciones con remitente, asunto y fecha (6 peticiones a la vez para no saturar la cuota). */
export async function listThreads(opts: { labelIds?: string[]; q?: string; pageToken?: string; max?: number }): Promise<ThreadPage> {
  const r = await gmail<{ threads?: { id: string; historyId: string; snippet: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>('/threads', {
    query: { labelIds: opts.labelIds, q: opts.q, pageToken: opts.pageToken, maxResults: opts.max ?? 30 },
  })
  const list = r.threads ?? []
  const threads = await pool(list, 6, async (t) => {
    const key = `${t.id}:${t.historyId}`
    const hit = summaryCache.get(key)
    if (hit) return hit
    const full = await gmail<GmailThread>(`/threads/${t.id}`, { query: { format: 'metadata', metadataHeaders: ['From', 'To', 'Subject', 'Date'] } })
    const s = summarize(full)
    summaryCache.set(key, s)
    return s
  })
  return { threads, nextPageToken: r.nextPageToken, estimate: r.resultSizeEstimate ?? threads.length }
}

/** Enlace para abrir la conversación en Gmail. */
export const gmailWebUrl = (threadId: string, email?: string | null) => `https://mail.google.com/mail/${email ? `?authuser=${encodeURIComponent(email)}` : 'u/0/'}#all/${threadId}`

/** Bytes de un adjunto (base64url → Uint8Array) como File. */
export async function attachmentFile(messageId: string, a: { attachmentId?: string; data?: string; filename: string; mimeType: string }): Promise<File> {
  const data = a.data ?? (a.attachmentId ? await getAttachment(messageId, a.attachmentId) : '')
  return new File([b64urlToBytes(data) as BlobPart], a.filename, { type: a.mimeType })
}
