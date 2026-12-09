// Función de Vercel para el asesor fiscal con IA (Gemini, plan gratuito) y las novedades del BOE.
//
//   GET  /api/advisor → novedades recientes del BOE que pueden afectar a un autónomo
//   POST /api/advisor → análisis de la situación con Gemini { summary, question? }
//
// La clave de Gemini viene de GEMINI_API_KEY (variables de entorno de Vercel) o, si no
// está, de la cabecera X-Gemini-Key que manda la app con la clave guardada en tus ajustes.
// Solo responde a usuarios con sesión iniciada en Supabase. El archivo es autónomo
// (sin imports relativos) para que Vercel lo despliegue tal cual.

interface Req {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
}
interface Res {
  status(code: number): Res
  json(body: unknown): void
  setHeader(name: string, value: string): void
}

const env = (k: string) => process.env[k] || ''

/* ───────────── Autenticación (Supabase) ───────────── */

async function authorized(req: Req): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const url = env('SUPABASE_URL') || env('VITE_SUPABASE_URL')
  const key = env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY')
  if (!url || !key) {
    if (env('ADVISOR_ALLOW_NO_AUTH') === '1') return { ok: true }
    return { ok: false, status: 503, error: 'El asesor necesita Supabase configurado para comprobar tu sesión.' }
  }
  const header = String(req.headers.authorization ?? '')
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return { ok: false, status: 401, error: 'Inicia sesión para usar el asesor.' }
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } })
    if (!r.ok) return { ok: false, status: 401, error: 'Tu sesión ha caducado. Vuelve a entrar.' }
    return { ok: true }
  } catch {
    return { ok: false, status: 502, error: 'No se ha podido comprobar la sesión con Supabase.' }
  }
}

/* ───────────── BOE (datos abiertos) ───────────── */

export interface BoeItem {
  id: string
  date: string
  title: string
  section: string
  department: string
  url: string
  pdf: string | null
}

const KEYWORDS = [
  'impuesto sobre la renta',
  'irpf',
  'impuesto sobre el valor añadido',
  'iva',
  'tributari',
  'fiscal',
  'autonom',
  'cuenta propia',
  'seguridad social',
  'cotizacion',
  'agencia estatal de administracion tributaria',
  'facturacion',
  'factura',
  'verifactu',
  'propiedad intelectual',
  'derechos de autor',
  'gestion colectiva',
  'actividades economicas',
  'retencion',
  'intracomunitari',
  'pagos fraccionados',
  'declaracion',
]
const DEPARTMENTS = ['hacienda', 'seguridad social', 'jefatura del estado', 'trabajo', 'cultura']

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

export function relevant(item: BoeItem) {
  const t = plain(item.title)
  const dep = plain(item.department)
  const sectionOk = item.section.startsWith('I.') || item.section.startsWith('III.')
  if (!sectionOk) return false
  if (!DEPARTMENTS.some((d) => dep.includes(d))) return false
  return KEYWORDS.some((k) => new RegExp(`\\b${k}`).test(t))
}

export function collect(node: unknown, date: string, ctx: { section: string; department: string }, out: BoeItem[]) {
  if (Array.isArray(node)) {
    for (const n of node) collect(n, date, ctx, out)
    return
  }
  if (!node || typeof node !== 'object') return
  const o = node as Record<string, unknown>
  const next = { ...ctx }
  // sección: { codigo, nombre, departamento } · departamento: { codigo, nombre, epigrafe | item } · epígrafe: { nombre, item }
  if (typeof o.nombre === 'string' && 'departamento' in o) next.section = o.nombre
  else if (typeof o.nombre === 'string' && 'codigo' in o && ('epigrafe' in o || 'item' in o)) next.department = o.nombre
  if (typeof o.identificador === 'string' && typeof o.titulo === 'string' && o.identificador.startsWith('BOE-A')) {
    const pdf = o.url_pdf && typeof o.url_pdf === 'object' ? (o.url_pdf as Record<string, unknown>).texto : o.url_pdf
    out.push({
      id: o.identificador,
      date,
      title: o.titulo,
      section: next.section,
      department: next.department,
      url: typeof o.url_html === 'string' ? o.url_html : `https://www.boe.es/diario_boe/txt.php?id=${o.identificador}`,
      pdf: typeof pdf === 'string' ? pdf : null,
    })
    return
  }
  for (const v of Object.values(o)) if (v && typeof v === 'object') collect(v, date, next, out)
}

let boeCache: { at: number; items: BoeItem[] } | null = null

async function boeNews(days = 12): Promise<BoeItem[]> {
  if (boeCache && Date.now() - boeCache.at < 6 * 3600_000) return boeCache.items
  const dates: string[] = []
  const d = new Date()
  for (let i = 0; i < days; i++) {
    const x = new Date(d.getTime() - i * 86400_000)
    if (x.getUTCDay() === 0) continue // el BOE no se publica en domingo
    dates.push(x.toISOString().slice(0, 10).replace(/-/g, ''))
  }
  const results = await Promise.allSettled(
    dates.map(async (ymd) => {
      const r = await fetch(`https://www.boe.es/datosabiertos/api/boe/sumario/${ymd}`, { headers: { Accept: 'application/json' } })
      if (!r.ok) return []
      const json = (await r.json()) as unknown
      const out: BoeItem[] = []
      collect(json, `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`, { section: '', department: '' }, out)
      return out.filter(relevant)
    }),
  )
  const items = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const unique = [...new Map(items.map((i) => [i.id, i])).values()].sort((a, b) => b.date.localeCompare(a.date))
  boeCache = { at: Date.now(), items: unique }
  return unique
}

/* ───────────── Gemini ───────────── */

const SYSTEM = `Eres un asesor fiscal experto en autónomos en España (IRPF en estimación directa simplificada, IVA, Seguridad Social/RETA) que trabaja para un compositor de música para tráilers, televisión, cine y videojuegos.

Tu objetivo: decirle qué le conviene hacer ahora para pagar lo justo, siempre de forma legal, y avisarle de novedades normativas que le afecten.

Reglas:
- Responde en español de España, con frases cortas y sin jerga innecesaria. Explica cada término técnico en pocas palabras.
- Usa solo los datos del resumen; no inventes cifras. Si falta un dato, dilo y explica qué cambiaría.
- Solo acciones legales y realistas. Cita la norma cuando ayude (p. ej. «art. 30.2.5.ª LIRPF»).
- La normativa cambia: si buscas en internet, prioriza fuentes oficiales (BOE, AEAT, Seguridad Social) y di la fecha de la información. Si no puedes confirmar algo vigente en el año del resumen, dilo.
- Ten en cuenta su caso: clientes de EE. UU. que no retienen (no factura IVA, el 130 adelanta el 20 %), clientes españoles con retención, SGAE que emite las facturas por él, compras intracomunitarias sin IVA si es operador intracomunitario, y posibles nóminas por cuenta ajena.
- Termina recordando en una línea que confirme con su gestoría antes de decidir.

Formato (Markdown, máximo unas 600 palabras):
## Tu situación en 3 líneas
## Qué hacer ahora
(lista numerada por prioridad, con importes aproximados y fechas)
## Para pagar menos, de forma legal
## Novedades que te afectan
(solo si hay algo relevante en el BOE o en la normativa reciente; si no, dilo en una línea)
## Ojo con`

interface GeminiPart {
  text?: string
  thought?: boolean
}
interface GeminiResponse {
  candidates?: {
    content?: { parts?: GeminiPart[] }
    finishReason?: string
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[]; webSearchQueries?: string[] }
  }[]
  error?: { code?: number; message?: string; status?: string }
}

let modelCache: { at: number; models: string[] } | null = null

/** Modelos «flash» disponibles para esta clave, del más nuevo al más antiguo. */
async function candidateModels(key: string): Promise<string[]> {
  if (env('GEMINI_MODEL')) return [env('GEMINI_MODEL')]
  if (modelCache && Date.now() - modelCache.at < 12 * 3600_000) return modelCache.models
  const fallback = ['gemini-flash-latest', 'gemini-flash-lite-latest']
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } })
    if (!r.ok) return fallback
    const json = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }
    const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0)
    const names = (json.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .filter((n) => /^gemini-\d/.test(n) && n.includes('flash') && !/(image|tts|audio|live|embedding|exp|thinking|-\d{3,})/.test(n))
      .sort((a, b) => {
        const score = (n: string) => version(n) * 10 - (n.includes('lite') ? 3 : 0) - (n.includes('preview') ? 1 : 0)
        return score(b) - score(a)
      })
    const models = [...new Set(['gemini-flash-latest', ...names.slice(0, 4), 'gemini-flash-lite-latest'])]
    modelCache = { at: Date.now(), models }
    return models
  } catch {
    return fallback
  }
}

async function generate(key: string, model: string, prompt: string, grounded: boolean) {
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    ...(grounded ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: { temperature: 0.4, maxOutputTokens: 8192 },
  }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  })
  const json = (await r.json().catch(() => ({}))) as GeminiResponse
  if (!r.ok) return { ok: false as const, status: r.status, message: json.error?.message ?? `HTTP ${r.status}` }
  const cand = json.candidates?.[0]
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && p.text)
    .map((p) => p.text)
    .join('')
    .trim()
  if (!text) return { ok: false as const, status: 502, message: `Respuesta vacía (${cand?.finishReason ?? 'sin motivo'})` }
  const sources = (cand?.groundingMetadata?.groundingChunks ?? [])
    .map((c) => ({ title: c.web?.title ?? '', url: c.web?.uri ?? '' }))
    .filter((s) => s.url)
  return { ok: true as const, text, sources: [...new Map(sources.map((s) => [s.url, s])).values()].slice(0, 12), grounded: grounded && sources.length > 0 }
}

function buildPrompt(summary: unknown, question: string, boe: BoeItem[]) {
  const news = boe.length
    ? boe
        .slice(0, 25)
        .map((b) => `- ${b.date} · ${b.department}: ${b.title} (${b.url})`)
        .join('\n')
    : '- (no se han podido consultar o no hay novedades relevantes)'
  return `Fecha de hoy: ${new Date().toISOString().slice(0, 10)}.

Resumen de mi situación fiscal (datos agregados de mi app de gestión, en euros):
\`\`\`json
${JSON.stringify(summary, null, 1)}
\`\`\`

Disposiciones del BOE de los últimos días que podrían ser relevantes:
${news}

${question ? `Mi pregunta concreta: ${question}` : 'Analiza mi situación y dime qué me conviene hacer ahora.'}`
}

/* ───────────── Handler ───────────── */

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  const auth = await authorized(req)
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error })

  if (req.method === 'GET') {
    try {
      return res.status(200).json({ items: await boeNews() })
    } catch (e) {
      return res.status(502).json({ error: `No se ha podido consultar el BOE: ${e instanceof Error ? e.message : String(e)}` })
    }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  const sent = String(req.headers['x-gemini-key'] ?? '').trim()
  const key = env('GEMINI_API_KEY') || (/^[\w-]{20,200}$/.test(sent) ? sent : '')
  if (!key) return res.status(503).json({ error: 'Falta la clave de Gemini.', code: 'no_key' })

  const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}) as { summary?: unknown; question?: string }
  if (!body.summary || typeof body.summary !== 'object') return res.status(400).json({ error: 'Falta el resumen' })
  const question = String(body.question ?? '').slice(0, 1500)
  if (JSON.stringify(body.summary).length > 60_000) return res.status(413).json({ error: 'Resumen demasiado grande' })

  const boe = await boeNews().catch(() => [] as BoeItem[])
  const prompt = buildPrompt(body.summary, question, boe)
  const models = await candidateModels(key)
  const errors: string[] = []
  const started = Date.now()
  // 1.º con búsqueda en Google (si el plan gratuito lo permite), después sin ella
  const attempts: [string, boolean][] = [...models.slice(0, 2).map((m): [string, boolean] => [m, true]), ...models.map((m): [string, boolean] => [m, false])]
  for (const [model, grounded] of attempts) {
    if (Date.now() - started > 45_000) break
    const out = await generate(key, model, prompt, grounded)
    if (out.ok) return res.status(200).json({ text: out.text, sources: out.sources, grounded: out.grounded, model, boe: boe.slice(0, 10) })
    errors.push(`${model}${grounded ? ' + búsqueda' : ''}: ${out.message}`)
    if ((out.status === 400 || out.status === 401 || out.status === 403) && /api key/i.test(out.message))
      return res.status(401).json({ error: 'La clave de Gemini no es válida.', detail: out.message })
  }
  return res.status(502).json({ error: 'Gemini no ha respondido. Puede que hayas agotado el límite gratuito de hoy.', detail: errors.slice(-4).join(' | ') })
}
