// Función de Vercel para conectar tu Gmail a la app (OAuth de Google).
//
//   GET  /api/google?start=1[&hint=correo]   → te lleva a Google para dar permiso (se abre en una ventana emergente)
//   GET  /api/google?code=…&state=…          → vuelta de Google: guarda el permiso y cierra la ventana
//   POST /api/google { action: 'status' }     → ¿está configurado? ¿hay una cuenta conectada?
//   POST /api/google { action: 'token' }      → token de acceso de una hora para la API de Gmail
//   POST /api/google { action: 'disconnect' } → revoca el permiso y borra la cookie
//
// Variables de entorno en Vercel: GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET (cliente OAuth «Aplicación web»
// con la URI de redirección https://tu-dominio/api/google). El permiso de larga duración (refresh token)
// se guarda cifrado (AES-256-GCM) en una cookie httpOnly: el navegador nunca lo ve en claro y no pasa por
// Supabase. Los tokens solo se entregan a usuarios con sesión iniciada en Supabase (si está configurado).
// Archivo autónomo (sin imports relativos) para que Vercel lo despliegue tal cual.

import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

interface Req {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
  body?: unknown
}
interface Res {
  status(code: number): Res
  json(body: unknown): void
  setHeader(name: string, value: string | string[]): void
  end(chunk?: string): void
}

const env = (k: string) => process.env[k] || ''
export const SCOPES = ['https://www.googleapis.com/auth/gmail.modify']
const RT_COOKIE = 'sc_gmail'
const STATE_COOKIE = 'sc_gmail_state'

/* ───────────── Utilidades ───────────── */

function header(req: Req, name: string) {
  const v = req.headers[name.toLowerCase()]
  return Array.isArray(v) ? v[0] ?? '' : v ?? ''
}

function query(req: Req): Record<string, string> {
  const out: Record<string, string> = {}
  const u = new URL(req.url ?? '/', 'http://x')
  u.searchParams.forEach((v, k) => (out[k] = v))
  for (const [k, v] of Object.entries(req.query ?? {})) if (v !== undefined) out[k] = Array.isArray(v) ? v[0] : v
  return out
}

export function parseCookies(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of raw.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function cookie(name: string, value: string, maxAge: number) {
  return `${name}=${encodeURIComponent(value)}; Path=/api/google; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
}

function origin(req: Req) {
  const host = header(req, 'x-forwarded-host') || header(req, 'host')
  const proto = header(req, 'x-forwarded-proto') || (/^(localhost|127\.)/.test(host) ? 'http' : 'https')
  return `${proto.split(',')[0]}://${host.split(',')[0]}`
}

export function redirectUri(req: Req) {
  return env('GOOGLE_REDIRECT_URI') || `${origin(req)}/api/google`
}

function key() {
  return createHash('sha256').update(`scorentia-gmail:${env('GOOGLE_COOKIE_SECRET') || env('GOOGLE_CLIENT_SECRET')}`).digest()
}

interface Grant {
  rt: string
  email: string
}

export function seal(g: Grant): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([c.update(JSON.stringify(g), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url')
}

export function unseal(s: string | undefined): Grant | null {
  if (!s) return null
  try {
    const buf = Buffer.from(s, 'base64url')
    const d = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12))
    d.setAuthTag(buf.subarray(12, 28))
    const g = JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'))
    return typeof g?.rt === 'string' ? g : null
  } catch {
    return null
  }
}

function sameState(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Página que ve la ventana emergente al volver de Google: avisa a la app y se cierra. */
function popupPage(res: Res, ok: boolean, message: string) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  const payload = JSON.stringify({ type: 'scorentia-gmail', ok, error: ok ? undefined : message })
  res.status(200).end(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Gmail · scorentia.</title>
<body style="font:15px/1.5 system-ui,sans-serif;padding:32px;color:#18181b">
<p>${escapeHtml(message)}</p><p style="color:#71717a">Puedes cerrar esta ventana.</p>
<script>try{window.opener&&window.opener.postMessage(${payload.replace(/</g, '\\u003c')},location.origin)}catch(e){}setTimeout(function(){window.close()},${ok ? 400 : 4000})</script>
</body></html>`)
}

/* ───────────── Autenticación (Supabase) ───────────── */

async function authorized(req: Req): Promise<boolean> {
  const url = env('SUPABASE_URL') || env('VITE_SUPABASE_URL')
  const anon = env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY')
  if (!url || !anon) return true // modo local: la cookie ya solo existe en tu navegador
  const h = header(req, 'authorization')
  const token = h.startsWith('Bearer ') ? h.slice(7) : ''
  if (!token) return false
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } })
    return r.ok
  } catch {
    return false
  }
}

/* ───────────── Google ───────────── */

async function tokenRequest(params: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...params }).toString(),
  })
  const json = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string; error_description?: string }
  return { ok: r.ok, status: r.status, ...json }
}

async function profileEmail(accessToken: string) {
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!r.ok) return ''
  const j = (await r.json().catch(() => ({}))) as { emailAddress?: string }
  return j.emailAddress ?? ''
}

/* ───────────── Handler ───────────── */

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  const configured = Boolean(env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET'))
  const cookies = parseCookies(header(req, 'cookie'))

  if (req.method === 'GET') {
    const q = query(req)
    if (!configured) return popupPage(res, false, 'Falta configurar GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Vercel.')

    // 1) Inicio: a la pantalla de permisos de Google
    if (q.start) {
      const state = randomBytes(24).toString('base64url')
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      auth.search = new URLSearchParams({
        client_id: env('GOOGLE_CLIENT_ID'),
        redirect_uri: redirectUri(req),
        response_type: 'code',
        scope: SCOPES.join(' '),
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
        ...(q.hint && /^[^\s@<>]+@[^\s@<>]+$/.test(q.hint) ? { login_hint: q.hint } : {}),
      }).toString()
      res.setHeader('Set-Cookie', cookie(STATE_COOKIE, state, 600))
      res.setHeader('Location', auth.toString())
      return res.status(302).end()
    }

    // 2) Vuelta de Google
    if (q.error) return popupPage(res, false, q.error === 'access_denied' ? 'No has dado permiso. Puedes volver a intentarlo cuando quieras.' : `Google ha devuelto un error: ${q.error}`)
    if (q.code) {
      if (!sameState(q.state ?? '', cookies[STATE_COOKIE] ?? '')) return popupPage(res, false, 'La petición ha caducado o no viene de la app. Vuelve a pulsar «Conectar Gmail».')
      const t = await tokenRequest({ code: q.code, grant_type: 'authorization_code', redirect_uri: redirectUri(req) })
      if (!t.ok || !t.access_token) return popupPage(res, false, `No se ha podido completar la conexión: ${t.error_description || t.error || t.status}`)
      if (!t.refresh_token) return popupPage(res, false, 'Google no ha dado un permiso duradero. Quita el acceso de la app en myaccount.google.com/permissions y vuelve a conectar.')
      if (t.scope && !SCOPES.every((s) => t.scope!.split(' ').includes(s))) return popupPage(res, false, 'Hace falta marcar la casilla de permiso de Gmail en la pantalla de Google. Vuelve a conectar y márcala.')
      const email = await profileEmail(t.access_token)
      res.setHeader('Set-Cookie', [cookie(RT_COOKIE, seal({ rt: t.refresh_token, email }), 60 * 60 * 24 * 400), cookie(STATE_COOKIE, '', 0)])
      return popupPage(res, true, `Gmail conectado${email ? ` (${email})` : ''}.`)
    }
    return res.status(400).json({ error: 'Petición no válida' })
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!(await authorized(req))) return res.status(401).json({ error: 'Inicia sesión en la app para usar Gmail.' })
  const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}) as { action?: string }
  const grant = configured ? unseal(cookies[RT_COOKIE]) : null

  if (body.action === 'status') return res.status(200).json({ configured, connected: !!grant, email: grant?.email || null })

  if (body.action === 'token') {
    if (!configured) return res.status(503).json({ error: 'Gmail no está configurado en Vercel.', code: 'not_configured' })
    if (!grant) return res.status(401).json({ error: 'Gmail no está conectado.', code: 'reconnect' })
    const t = await tokenRequest({ refresh_token: grant.rt, grant_type: 'refresh_token' })
    if (!t.ok || !t.access_token) {
      if (t.error === 'invalid_grant') {
        res.setHeader('Set-Cookie', cookie(RT_COOKIE, '', 0))
        return res.status(401).json({ error: 'Google ha retirado el permiso (caduca o lo quitaste). Vuelve a conectar Gmail.', code: 'reconnect' })
      }
      return res.status(502).json({ error: `Google no ha dado acceso: ${t.error_description || t.error || t.status}` })
    }
    return res.status(200).json({ access_token: t.access_token, expires_in: t.expires_in ?? 3600, email: grant.email || null })
  }

  if (body.action === 'disconnect') {
    if (grant) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(grant.rt)}`, { method: 'POST' }).catch(() => {})
    res.setHeader('Set-Cookie', cookie(RT_COOKIE, '', 0))
    return res.status(200).json({ ok: true })
  }

  return res.status(400).json({ error: 'Acción desconocida' })
}
