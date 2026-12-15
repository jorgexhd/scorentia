import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { clean } from '../../api/scan'

// La función de /api/scan con Gemini simulado: qué se le envía y qué devuelve a la app.
function run(body: unknown, headers: Record<string, string> = {}) {
  const out: { status: number; body: any } = { status: 0, body: null }
  const res = {
    status(c: number) {
      out.status = c
      return res
    },
    json(b: unknown) {
      out.body = b
    },
    setHeader() {},
  }
  return handler({ method: 'POST', headers: { 'x-gemini-key': 'k'.repeat(39), ...headers }, body }, res).then(() => out)
}

describe('/api/scan', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('envía el PDF a Gemini con el esquema y limpia la respuesta', async () => {
    vi.stubEnv('ADVISOR_ALLOW_NO_AUTH', '1')
    vi.stubEnv('SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('GEMINI_MODEL', 'gemini-test-flash')
    vi.stubEnv('GEMINI_API_KEY', '')
    const calls: { url: string; body: any }[] = []
    vi.stubGlobal('fetch', async (url: string, init: any) => {
      calls.push({ url, body: JSON.parse(init.body) })
      const text = JSON.stringify({ supplier_name: ' Orange ', issue_date: '2026-03-13', base: 35.004, vat_rate: 21, total: 42.35, category: 'inventada', paid: 'sí', extra: 1 })
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 })
    })
    const r = await run({ file: { mime: 'application/pdf', data: 'JVBERi0xLjQK' }, categories: [{ id: 'telecomunicaciones', name: 'Internet' }] })
    expect(r.status).toBe(200)
    expect(r.body.model).toBe('gemini-test-flash')
    expect(r.body.data).toMatchObject({ supplier_name: 'Orange', issue_date: '2026-03-13', base: 35, total: 42.35, category: null, paid: null })
    expect(r.body.data.extra).toBeUndefined()
    const sent = calls[0].body
    expect(calls[0].url).toContain('/models/gemini-test-flash:generateContent')
    expect(sent.contents[0].parts[0].inline_data).toEqual({ mime_type: 'application/pdf', data: 'JVBERi0xLjQK' })
    expect(sent.generationConfig.responseMimeType).toBe('application/json')
    expect(sent.generationConfig.responseSchema.properties.category.enum).toEqual(['telecomunicaciones'])
    expect(sent.contents[0].parts[1].text).toContain('telecomunicaciones → Internet')
  })

  it('rechaza tipos de archivo y avisa del límite de Gemini', async () => {
    vi.stubEnv('ADVISOR_ALLOW_NO_AUTH', '1')
    vi.stubEnv('SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('GEMINI_MODEL', 'gemini-test-flash')
    expect((await run({ file: { mime: 'text/html', data: 'PGh0bWw+' } })).status).toBe(415)
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 }))
    const r = await run({ file: { mime: 'image/png', data: 'iVBORw0KGgo=' } })
    expect(r.status).toBe(429)
    expect(r.body.code).toBe('rate_limit')
  })

  it('sin clave', async () => {
    vi.stubEnv('ADVISOR_ALLOW_NO_AUTH', '1')
    vi.stubEnv('SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('GEMINI_API_KEY', '')
    const r = await run({ file: { mime: 'application/pdf', data: 'JVBERi0xLjQK' } }, { 'x-gemini-key': '' })
    expect(r.status).toBe(503)
    expect(r.body.code).toBe('no_key')
  })

  it('clean descarta tipos incorrectos', () => {
    expect(clean({ kind: 'otra', issue_date: '13/03/2026', currency: 'eur', supplier_country: 'es' }, [])).toMatchObject({ kind: null, issue_date: null, currency: 'EUR', supplier_country: 'ES' })
  })
})
