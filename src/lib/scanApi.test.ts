import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { clean, readInvoice, thinkingFor, thinkingSteps } from '../../api/scan'
import { retryDelay } from './invoiceScan'

const KEY = 'k'.repeat(39)
const PDF = { mime: 'application/pdf', data: 'JVBERi0xLjQK' }
const ok = (data: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] }), { status: 200 })

/** Gemini simulado: la lista de modelos y una respuesta por modelo. */
function gemini({ list = [], answer }: { list?: string[]; answer: (model: string, init: any) => Response | Promise<Response> }) {
  return async (url: string, init: any) => {
    if (url.includes('/models?')) return new Response(JSON.stringify({ models: list.map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) }), { status: 200 })
    return answer(decodeURIComponent(url.match(/models\/([^:]+):/)![1]), init)
  }
}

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
    expect(thinkingSteps('gemini-flash-latest')).toEqual([{ thinkingLevel: 'minimal' }, { thinkingLevel: 'low' }, null])
    expect(thinkingFor('gemini-flash-lite-latest')).toEqual({ thinkingLevel: 'minimal' })
    expect(thinkingSteps('gemini-2.5-flash')).toEqual([{ thinkingBudget: 0 }, null])
    expect(thinkingSteps('gemini-2.5-flash-lite')).toEqual([null])
    expect(thinkingSteps('gemini-2.0-flash')).toEqual([null])
  })

  it('si el modelo no admite «minimal», prueba «low» y lo recuerda', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-3.8-flash')
    const sent: any[] = []
    vi.stubGlobal('fetch', async (_url: string, init: any) => {
      const body = JSON.parse(init.body)
      sent.push(body.generationConfig.thinkingConfig)
      if (body.generationConfig.thinkingConfig?.thinkingLevel === 'minimal') return new Response(JSON.stringify({ error: { message: 'Thinking level MINIMAL is not supported for this model.' } }), { status: 400 })
      return ok({ supplier_name: 'Splice' })
    })
    const r = await readInvoice(KEY, PDF, [], { budgetMs: 30_000 })
    expect(r).toMatchObject({ ok: true, model: 'gemini-3.8-flash', data: { supplier_name: 'Splice' } })
    expect(sent).toEqual([{ thinkingLevel: 'minimal' }, { thinkingLevel: 'low' }])
    await readInvoice(KEY, PDF, [], { budgetMs: 30_000 })
    expect(sent.slice(2)).toEqual([{ thinkingLevel: 'low' }])
    expect(thinkingFor('gemini-3.8-flash')).toEqual({ thinkingLevel: 'low' })
  })

  it('primero el Flash y luego el Flash-Lite, sin repetir el mismo Flash dos veces seguidas', async () => {
    const tried: string[] = []
    vi.stubGlobal(
      'fetch',
      gemini({
        list: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash'],
        answer: (model) => (tried.push(model), new Response(JSON.stringify({ error: { message: 'The model is overloaded.' } }), { status: 503 })),
      }),
    )
    const r = await readInvoice('a'.repeat(39), PDF, [], { budgetMs: 30_000 })
    expect(tried).toEqual(['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'])
    expect(r).toMatchObject({ ok: false, code: 'busy' })
  })

  it('si el Flash no contesta, lanza también el Lite y se queda con el primero que llega', async () => {
    let flashAborted = false
    vi.stubGlobal(
      'fetch',
      gemini({
        answer: (model, init) =>
          model === 'gemini-flash-latest'
            ? new Promise((_, reject) => init.signal.addEventListener('abort', () => ((flashAborted = true), reject(init.signal.reason))))
            : ok({ supplier_name: 'Adobe' }),
      }),
    )
    const t0 = Date.now()
    const steps: number[] = []
    const r = await readInvoice('b'.repeat(39), PDF, [], { budgetMs: 10_000, hedgeMs: 100, onStep: (_m, i) => steps.push(i) })
    expect(r).toMatchObject({ ok: true, model: 'gemini-flash-lite-latest', data: { supplier_name: 'Adobe' } })
    expect(Date.now() - t0).toBeLessThan(2000)
    expect(steps).toEqual([0, 1])
    expect(flashAborted).toBe(true)
  })

  it('si el Flash falla al momento (503), pasa al Lite sin esperar', async () => {
    vi.stubGlobal('fetch', gemini({ answer: (model) => (model === 'gemini-flash-latest' ? new Response('{}', { status: 503 }) : ok({ total: 10 })) }))
    const t0 = Date.now()
    const r = await readInvoice('c'.repeat(39), PDF, [], { budgetMs: 10_000, hedgeMs: 5_000 })
    expect(r).toMatchObject({ ok: true, model: 'gemini-flash-lite-latest' })
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  it('no se queda esperando: corta a tiempo y lo dice', async () => {
    vi.stubGlobal('fetch', gemini({ answer: (_m, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))) }))
    const t0 = Date.now()
    const r = await readInvoice('d'.repeat(39), PDF, [], { budgetMs: 300, hedgeMs: 50 })
    expect(r).toMatchObject({ ok: false, code: 'timeout' })
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  it('cuota diaria agotada: lo dice y no vuelve a probar ese modelo', async () => {
    const tried: string[] = []
    const quota = () => new Response(JSON.stringify({ error: { message: 'Quota exceeded for metric: generate_content_free_tier_requests, quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier' } }), { status: 429 })
    vi.stubGlobal('fetch', gemini({ answer: (model) => (tried.push(model), quota()) }))
    const r = await readInvoice('e'.repeat(39), PDF, [], { budgetMs: 10_000 })
    expect(r).toMatchObject({ ok: false, code: 'quota' })
    tried.length = 0
    expect(await readInvoice('e'.repeat(39), PDF, [], { budgetMs: 10_000 })).toMatchObject({ ok: false, code: 'quota' })
    expect(tried).toEqual([])
  })

  it('límite por minuto', async () => {
    vi.stubGlobal('fetch', gemini({ answer: () => new Response(JSON.stringify({ error: { message: 'Resource has been exhausted (e.g. check quota).' } }), { status: 429 }) }))
    expect(await readInvoice('f'.repeat(39), PDF, [], { budgetMs: 10_000 })).toMatchObject({ ok: false, code: 'rate_limit' })
  })

  it('sin conexión con Google: lo deja en manos de quien llama (para ir por el servidor)', async () => {
    vi.stubGlobal('fetch', gemini({ answer: () => Promise.reject(new TypeError('Failed to fetch')) }))
    await expect(readInvoice('g'.repeat(39), PDF, [], { budgetMs: 10_000 })).rejects.toThrow('Failed to fetch')
  })

  it('clave no válida', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-test-flash')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 }))
    const r = await readInvoice(KEY, PDF, [], { budgetMs: 30_000 })
    expect(r).toMatchObject({ ok: false, code: 'invalid_key' })
  })

  it('reintentos espaciados según el error', () => {
    expect([1, 2, 3].map((a) => retryDelay('busy', a))).toEqual([8_000, 25_000, 0])
    expect([1, 2, 3].map((a) => retryDelay('timeout', a))).toEqual([8_000, 25_000, 0])
    expect([1, 2, 3].map((a) => retryDelay('rate_limit', a))).toEqual([30_000, 30_000, 0])
    expect(retryDelay('quota', 1)).toBe(0)
    expect(retryDelay('too_big', 1)).toBe(0)
    expect([1, 2].map((a) => retryDelay(undefined, a))).toEqual([5_000, 0])
  })

  it('clean descarta tipos incorrectos', () => {
    expect(clean({ kind: 'otra', issue_date: '13/03/2026', currency: 'eur', supplier_country: 'es' }, [])).toMatchObject({ kind: null, issue_date: null, currency: 'EUR', supplier_country: 'ES' })
  })
})
