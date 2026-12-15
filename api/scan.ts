// Función de Vercel que lee una factura de gasto (PDF o imagen) con Gemini (plan gratuito)
// y devuelve sus datos en JSON. No guarda nada: la app te enseña lo leído y tú apruebas.
//
//   POST /api/scan { file: { mime, data (base64) }, categories: [{ id, name }] }
//
// Usa la misma clave que el asesor: GEMINI_API_KEY en Vercel o la cabecera X-Gemini-Key
// (la clave guardada en tus ajustes). Solo responde a usuarios con sesión en Supabase.
// El archivo es autónomo (sin imports relativos) para que Vercel lo despliegue tal cual.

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

async function authorized(req: Req): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const url = env('SUPABASE_URL') || env('VITE_SUPABASE_URL')
  const key = env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY')
  if (!url || !key) {
    if (env('ADVISOR_ALLOW_NO_AUTH') === '1') return { ok: true }
    return { ok: false, status: 503, error: 'Leer facturas necesita Supabase configurado para comprobar tu sesión.' }
  }
  const header = String(req.headers.authorization ?? '')
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return { ok: false, status: 401, error: 'Inicia sesión para leer facturas.' }
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } })
    if (!r.ok) return { ok: false, status: 401, error: 'Tu sesión ha caducado. Vuelve a entrar.' }
    return { ok: true }
  } catch {
    return { ok: false, status: 502, error: 'No se ha podido comprobar la sesión con Supabase.' }
  }
}

/* ───────────── Modelos ───────────── */

let modelCache: { at: number; models: string[] } | null = null

/** Modelos «flash» disponibles para esta clave, del más nuevo al más antiguo (todos leen PDF e imágenes). */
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
    const models = [...new Set(['gemini-flash-latest', ...names.slice(0, 3), 'gemini-flash-lite-latest'])]
    modelCache = { at: Date.now(), models }
    return models
  } catch {
    return fallback
  }
}

/* ───────────── Extracción ───────────── */

const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'STRING', nullable: true, description, ...extra })
const N = (description: string) => ({ type: 'NUMBER', nullable: true, description })
const B = (description: string) => ({ type: 'BOOLEAN', nullable: true, description })

export function schema(categoryIds: string[]) {
  return {
    type: 'OBJECT',
    properties: {
      kind: S('invoice (factura), receipt (ticket o factura simplificada), credit_note (abono o rectificativa) o not_invoice', { enum: ['invoice', 'receipt', 'credit_note', 'not_invoice'] }),
      supplier_name: S('Nombre comercial del EMISOR (quien vende), no del cliente'),
      supplier_tax_id: S('NIF/CIF/VAT del emisor tal como aparece'),
      supplier_country: S('País del emisor, ISO 3166-1 alfa-2 (ES, IE, DE, US…)'),
      supplier_email: S('Email del emisor si aparece'),
      invoice_number: S('Número de factura'),
      issue_date: S('Fecha de la factura, AAAA-MM-DD'),
      due_date: S('Fecha de vencimiento, AAAA-MM-DD'),
      currency: S('Moneda ISO 4217 (EUR, USD, GBP…)'),
      base: N('Base imponible total (sin IVA)'),
      vat_rate: N('Tipo de IVA en % (el de mayor base si hay varios); 0 si no lleva IVA'),
      vat_amount: N('Cuota de IVA total'),
      vat_rates_count: N('Cuántos tipos de IVA distintos tiene'),
      irpf_rate: N('Retención de IRPF en % si la aplica (7 o 15); 0 si no'),
      irpf_amount: N('Importe de la retención de IRPF'),
      total: N('Total a pagar'),
      reverse_charge: B('true si indica inversión del sujeto pasivo, reverse charge, exenta intracomunitaria o «VAT not applicable»'),
      goods: B('true si son bienes físicos; false si son servicios, software, suscripciones o licencias'),
      paid: B('true si consta como pagada (tarjeta, PayPal, «pagado»); false si está pendiente; null si no se sabe'),
      category: S('La categoría de gasto que mejor encaja', categoryIds.length ? { enum: categoryIds } : {}),
      description: S('Qué se ha comprado, en 8 palabras como mucho'),
    },
  }
}

export function prompt(categories: { id: string; name: string }[]) {
  return `Lee esta factura recibida por un autónomo de España (compositor de música). El autónomo es el CLIENTE: extrae los datos del EMISOR, que es el proveedor.

- Importes como números (punto decimal, sin símbolo de moneda). Fechas en AAAA-MM-DD.
- Si un dato no aparece, null. No inventes nada.
- base es la suma de las bases imponibles, sin IVA ni retención. total es lo que hay que pagar.
- supplier_country: deduce el país por la dirección o el prefijo del NIF-IVA (p. ej. IE para Irlanda).
- category: elige una de estas categorías (id → nombre):
${categories.map((c) => `  ${c.id} → ${c.name}`).join('\n')}`
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null)
const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null)
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null)

/** Solo los campos esperados y con el tipo correcto. */
export function clean(raw: Record<string, unknown>, categoryIds: string[]) {
  const kinds = ['invoice', 'receipt', 'credit_note', 'not_invoice']
  const cat = str(raw.category, 60)
  return {
    kind: kinds.includes(String(raw.kind)) ? String(raw.kind) : null,
    supplier_name: str(raw.supplier_name),
    supplier_tax_id: str(raw.supplier_tax_id, 40),
    supplier_country: str(raw.supplier_country, 2)?.toUpperCase() ?? null,
    supplier_email: str(raw.supplier_email, 120),
    invoice_number: str(raw.invoice_number, 60),
    issue_date: date(raw.issue_date),
    due_date: date(raw.due_date),
    currency: str(raw.currency, 3)?.toUpperCase() ?? null,
    base: num(raw.base),
    vat_rate: num(raw.vat_rate),
    vat_amount: num(raw.vat_amount),
    vat_rates_count: num(raw.vat_rates_count),
    irpf_rate: num(raw.irpf_rate),
    irpf_amount: num(raw.irpf_amount),
    total: num(raw.total),
    reverse_charge: bool(raw.reverse_charge),
    goods: bool(raw.goods),
    paid: bool(raw.paid),
    category: cat && (!categoryIds.length || categoryIds.includes(cat)) ? cat : null,
    description: str(raw.description, 120),
  }
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]
  error?: { code?: number; message?: string; status?: string }
}

async function extract(key: string, model: string, file: { mime: string; data: string }, categories: { id: string; name: string }[]) {
  const ids = categories.map((c) => c.id)
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: file.mime, data: file.data } }, { text: prompt(categories) }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json', responseSchema: schema(ids) },
    }),
  })
  const json = (await r.json().catch(() => ({}))) as GeminiResponse
  if (!r.ok) return { ok: false as const, status: r.status, message: json.error?.message ?? `HTTP ${r.status}` }
  const cand = json.candidates?.[0]
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && p.text)
    .map((p) => p.text)
    .join('')
    .trim()
  try {
    const raw = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as Record<string, unknown>
    return { ok: true as const, data: clean(raw, ids) }
  } catch {
    return { ok: false as const, status: 502, message: `Respuesta no válida (${cand?.finishReason ?? 'sin motivo'})` }
  }
}

const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
const MAX_B64 = 4_300_000 // Vercel admite 4,5 MB por petición

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  const auth = await authorized(req)
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error })

  const sent = String(req.headers['x-gemini-key'] ?? '').trim()
  const key = env('GEMINI_API_KEY') || (/^[\w-]{20,200}$/.test(sent) ? sent : '')
  if (!key) return res.status(503).json({ error: 'Falta la clave de Gemini.', code: 'no_key' })

  let body: { file?: { mime?: string; data?: string }; categories?: { id?: string; name?: string }[] }
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})) as typeof body
  } catch {
    return res.status(400).json({ error: 'Petición no válida' })
  }
  const mime = String(body.file?.mime ?? '')
  const data = String(body.file?.data ?? '')
  if (!MIMES.includes(mime)) return res.status(415).json({ error: 'Solo se leen PDF e imágenes (JPG, PNG, WebP, HEIC).' })
  if (!data || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) return res.status(400).json({ error: 'Falta el archivo' })
  if (data.length > MAX_B64) return res.status(413).json({ error: 'El archivo pasa de 3 MB: créalo a mano.', code: 'too_big' })
  const categories = (Array.isArray(body.categories) ? body.categories : [])
    .filter((c) => typeof c?.id === 'string' && typeof c?.name === 'string')
    .slice(0, 60)
    .map((c) => ({ id: c.id!.slice(0, 60), name: c.name!.slice(0, 80) }))

  const models = await candidateModels(key)
  const errors: string[] = []
  const started = Date.now()
  let limited = false
  for (const model of models) {
    if (Date.now() - started > 50_000) break
    const out = await extract(key, model, { mime, data }, categories)
    if (out.ok) return res.status(200).json({ data: out.data, model })
    errors.push(`${model}: ${out.message}`)
    if (out.status === 429) limited = true
    if ((out.status === 400 || out.status === 401 || out.status === 403) && /api key/i.test(out.message))
      return res.status(401).json({ error: 'La clave de Gemini no es válida.', detail: out.message })
  }
  if (limited) return res.status(429).json({ error: 'Has llegado al límite gratuito de Gemini por minuto. Espera un poco.', code: 'rate_limit', detail: errors.slice(-3).join(' | ') })
  return res.status(502).json({ error: 'Gemini no ha podido leer la factura.', detail: errors.slice(-3).join(' | ') })
}
