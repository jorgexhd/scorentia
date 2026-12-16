import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { clean, readInvoice, thinkingFor } from '../../api/scan'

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

  it('pensamiento al mínimo según el modelo', () => {
    expect(thinkingFor('gemini-flash-latest')).toEqual({ thinkingLevel: 'low' })
    expect(thinkingFor('gemini-flash-lite-latest')).toEqual({ thinkingLevel: 'minimal' })
    expect(thinkingFor('gemini-3.8-flash')).toEqual({ thinkingLevel: 'low' })
    expect(thinkingFor('gemini-3.5-flash-lite')).toEqual({ thinkingLevel: 'minimal' })
    expect(thinkingFor('gemini-2.5-flash')).toEqual({ thinkingBudget: 0 })
    expect(thinkingFor('gemini-2.5-flash-lite')).toBeNull()
    expect(thinkingFor('gemini-2.0-flash')).toBeNull()
  })

  it('si el modelo no admite ese nivel de pensamiento, repite sin él', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-3.8-flash')
    const sent: any[] = []
    vi.stubGlobal('fetch', async (_url: string, init: any) => {
      const body = JSON.parse(init.body)
      sent.push(body.generationConfig.thinkingConfig)
      if (body.generationConfig.thinkingConfig) return new Response(JSON.stringify({ error: { message: 'Thinking level LOW is not supported for this model.' } }), { status: 400 })
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"supplier_name":"Splice"}' }] } }] }), { status: 200 })
    })
    const r = await readInvoice('k'.repeat(39), { mime: 'application/pdf', data: 'JVBERi0xLjQK' }, [], { budgetMs: 30_000, perCallMs: 10_000 })
    expect(r).toMatchObject({ ok: true, model: 'gemini-3.8-flash', data: { supplier_name: 'Splice' } })
    expect(sent).toEqual([{ thinkingLevel: 'low' }, undefined])
  })

  it('no se queda esperando: corta la llamada y lo dice', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-test-flash')
    vi.stubGlobal('fetch', (_url: string, init: any) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))))
    const r = await readInvoice('k'.repeat(39), { mime: 'application/pdf', data: 'JVBERi0xLjQK' }, [], { budgetMs: 5_200, perCallMs: 150 })
    expect(r).toMatchObject({ ok: false, code: 'timeout' })
  })

  it('clave no válida', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-test-flash')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 }))
    const r = await readInvoice('k'.repeat(39), { mime: 'application/pdf', data: 'JVBERi0xLjQK' }, [], { budgetMs: 30_000, perCallMs: 10_000 })
    expect(r).toMatchObject({ ok: false, code: 'invalid_key' })
  })

  it('clean descarta tipos incorrectos', () => {
    expect(clean({ kind: 'otra', issue_date: '13/03/2026', currency: 'eur', supplier_country: 'es' }, [])).toMatchObject({ kind: null, issue_date: null, currency: 'EUR', supplier_country: 'ES' })
  })
})
