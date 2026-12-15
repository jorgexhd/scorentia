import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import handler, { parseCookies, seal, unseal } from '../../../api/google'

interface Out {
  status: number
  headers: Record<string, string | string[]>
  body: string
  json: any
}

function call(req: { method: string; url?: string; cookie?: string; body?: unknown; auth?: string }) {
  const out: Out = { status: 200, headers: {}, body: '', json: null }
  const res = {
    status(c: number) {
      out.status = c
      return res
    },
    json(b: unknown) {
      out.json = b
    },
    setHeader(n: string, v: string | string[]) {
      out.headers[n.toLowerCase()] = v
    },
    end(chunk?: string) {
      out.body = chunk ?? ''
    },
  }
  return handler(
    { method: req.method, url: req.url ?? '/api/google', headers: { host: 'app.example.test', 'x-forwarded-proto': 'https', cookie: req.cookie ?? '', ...(req.auth ? { authorization: req.auth } : {}) }, body: req.body },
    res,
  ).then(() => out)
}

const cookiesOf = (o: Out) => ([] as string[]).concat(o.headers['set-cookie'] ?? [])

describe('/api/google', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'cid.apps.googleusercontent.com')
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secreto-de-prueba')
    vi.stubEnv('SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('cifra el permiso y rechaza cookies manipuladas', () => {
    const s = seal({ rt: 'refresh-1', email: 'yo@ejemplo.test' })
    expect(unseal(s)).toEqual({ rt: 'refresh-1', email: 'yo@ejemplo.test' })
    expect(unseal(s.slice(0, -2) + (s.endsWith('A') ? 'BB' : 'AA'))).toBeNull()
    expect(unseal('basura')).toBeNull()
    expect(parseCookies('a=1; sc_gmail=x%3Dy')).toEqual({ a: '1', sc_gmail: 'x=y' })
  })

  it('inicio: redirige a Google con estado y permiso offline', async () => {
    const o = await call({ method: 'GET', url: '/api/google?start=1&hint=yo@ejemplo.test' })
    expect(o.status).toBe(302)
    const loc = new URL(String(o.headers.location))
    expect(loc.host).toBe('accounts.google.com')
    expect(loc.searchParams.get('redirect_uri')).toBe('https://app.example.test/api/google')
    expect(loc.searchParams.get('access_type')).toBe('offline')
    expect(loc.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/gmail.modify')
    expect(loc.searchParams.get('login_hint')).toBe('yo@ejemplo.test')
    const state = loc.searchParams.get('state')!
    expect(cookiesOf(o)[0]).toContain(`sc_gmail_state=${state}`)
    expect(cookiesOf(o)[0]).toContain('HttpOnly')
  })

  it('vuelta de Google: comprueba el estado', async () => {
    const o = await call({ method: 'GET', url: '/api/google?code=abc&state=otro', cookie: 'sc_gmail_state=bueno' })
    expect(o.body).toContain('"ok":false')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('vuelta de Google: guarda el permiso cifrado y avisa a la app', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        expect(String(init?.body)).toContain('grant_type=authorization_code')
        return new Response(JSON.stringify({ access_token: 'at', expires_in: 3599, refresh_token: 'rt-secreto', scope: 'https://www.googleapis.com/auth/gmail.modify' }))
      }
      return new Response(JSON.stringify({ emailAddress: 'yo@ejemplo.test' }))
    })
    const o = await call({ method: 'GET', url: '/api/google?code=abc&state=bueno', cookie: 'sc_gmail_state=bueno' })
    expect(o.body).toContain('"ok":true')
    expect(o.body).not.toContain('rt-secreto')
    const c = cookiesOf(o).find((x) => x.startsWith('sc_gmail='))!
    expect(c).toContain('HttpOnly')
    expect(unseal(decodeURIComponent(c.split(';')[0].slice('sc_gmail='.length)))).toEqual({ rt: 'rt-secreto', email: 'yo@ejemplo.test' })
  })

  it('token: renueva con el permiso guardado', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ access_token: 'nuevo', expires_in: 3599 })))
    const cookie = `sc_gmail=${encodeURIComponent(seal({ rt: 'rt', email: 'yo@ejemplo.test' }))}`
    const st = await call({ method: 'POST', cookie, body: { action: 'status' } })
    expect(st.json).toEqual({ configured: true, connected: true, email: 'yo@ejemplo.test' })
    const o = await call({ method: 'POST', cookie, body: { action: 'token' } })
    expect(o.json.access_token).toBe('nuevo')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('grant_type=refresh_token')
  })

  it('token: si Google retira el permiso, pide reconectar y borra la cookie', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }))
    const cookie = `sc_gmail=${encodeURIComponent(seal({ rt: 'rt', email: '' }))}`
    const o = await call({ method: 'POST', cookie, body: { action: 'token' } })
    expect(o.status).toBe(401)
    expect(o.json.code).toBe('reconnect')
    expect(cookiesOf(o)[0]).toContain('Max-Age=0')
  })

  it('con Supabase configurado exige sesión', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://proyecto.supabase.test')
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon')
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    expect((await call({ method: 'POST', body: { action: 'status' } })).status).toBe(401)
    expect((await call({ method: 'POST', body: { action: 'status' }, auth: 'Bearer malo' })).status).toBe(401)
  })

  it('sin variables de entorno avisa de que falta configurarlo', async () => {
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '')
    const o = await call({ method: 'POST', body: { action: 'status' } })
    expect(o.json).toEqual({ configured: false, connected: false, email: null })
  })
})
