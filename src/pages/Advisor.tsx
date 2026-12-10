import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { ExternalLink, Globe, KeyRound, Lock, Newspaper, RefreshCw, Sparkles } from 'lucide-react'
import { useFinance } from '@/hooks/useDomain'
import { useSettings } from '@/hooks/useSettings'
import { buildAdvice } from '@/lib/advice'
import { buildAiSummary } from '@/lib/aiSummary'
import { supabase, supabaseConfigured } from '@/lib/db'
import { forecastYear } from '@/lib/forecast'
import { fmtDate, todayISO } from '@/lib/format'
import { Badge, Button, Card, CardHeader, Input, PageHeader, PageSkeleton, Switch, Textarea } from '@/components/ui'
import { Markdown } from '@/components/Markdown'
import { AdviceCard } from './Forecast'

interface BoeItem {
  id: string
  date: string
  title: string
  department: string
  url: string
}

async function call(method: 'GET' | 'POST', body?: unknown, apiKey?: string) {
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined
  const r = await fetch('/api/advisor', {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(apiKey ? { 'X-Gemini-Key': apiKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  let json: any = {}
  try {
    json = JSON.parse(text)
  } catch {
    // En local (npm run dev sin Vercel) /api devuelve la app, no JSON
    throw new Error('El asesor necesita la función /api de Vercel (o npm run dev). Con «vite preview» no está disponible.')
  }
  if (!r.ok) throw Object.assign(new Error(json.error ?? `Error ${r.status}`), { detail: json.detail, code: json.code })
  return json
}

export default function Advisor() {
  const nav = useNavigate()
  const today = todayISO()
  const { ctx, loading } = useFinance()
  const { settings, save } = useSettings()
  const year = Number(today.slice(0, 4))
  const f = useMemo(() => forecastYear(ctx, year, today), [ctx, year, today])
  const advice = useMemo(() => buildAdvice(ctx, f), [ctx, f])
  const summary = useMemo(() => buildAiSummary(ctx, f, advice), [ctx, f, advice])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; detail?: string; code?: string } | null>(null)
  const [boe, setBoe] = useState<BoeItem[] | null>(null)
  const [boeError, setBoeError] = useState<string | null>(null)
  const enabled = settings.ai.enabled
  const last = settings.ai.last
  const apiKey = settings.ai.api_key?.trim() ?? ''
  const [keyDraft, setKeyDraft] = useState('')
  const [editingKey, setEditingKey] = useState(false)
  const keyValid = /^[\w-]{20,200}$/.test(keyDraft.trim())
  const saveKey = (enable: boolean) =>
    save((s) => ({ ai: { ...s.ai, api_key: keyDraft.trim(), ...(enable ? { enabled: true } : {}) } })).then(() => {
      setKeyDraft('')
      setEditingKey(false)
      toast.success('Clave guardada')
    })

  useEffect(() => {
    if (!enabled) return
    call('GET')
      .then((j) => setBoe(j.items ?? []))
      .catch((e) => setBoeError(e.message))
  }, [enabled])

  if (loading) return <PageSkeleton />

  const analyze = async () => {
    setBusy(true)
    setError(null)
    try {
      const j = await call('POST', { summary, question: question.trim() || undefined }, apiKey || undefined)
      await save((s) => ({ ai: { ...s.ai, last: { at: new Date().toISOString(), text: j.text, sources: j.sources ?? [], grounded: !!j.grounded } } }))
      if (j.boe && !boe) setBoe(j.boe)
      setQuestion('')
    } catch (e: any) {
      setError({ message: e.message, detail: e.detail, code: e.code })
      toast.error('El asesor no ha podido responder', { description: e.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader icon={<Sparkles />} tone="accent"
        title="Asesor IA"
        subtitle="Analiza tu situación, te dice qué te conviene y vigila el BOE"
        actions={
          enabled ? (
            <span className="flex items-center gap-2 text-[13px] text-muted">
              Activado
              <Switch checked={enabled} onChange={(v) => save((s) => ({ ai: { ...s.ai, enabled: v } }))} label="Asesor activado" />
            </span>
          ) : undefined
        }
      />

      {!enabled ? (
        <Card className="max-w-3xl p-6">
          <div className="flex items-start gap-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Sparkles className="size-5" />
            </span>
            <div className="min-w-0 space-y-4 text-[14px] leading-relaxed">
              <div>
                <h2 className="text-[16px] font-semibold">Un asesor que conoce tus números</h2>
                <p className="mt-1 text-muted">
                  Usa Gemini, la IA de Google, con su plan gratuito. Recibe un resumen de tu situación (sin nombres, NIF ni clientes) y las novedades del BOE de los últimos días, y te dice qué hacer ahora para pagar lo justo, siempre de forma legal.
                </p>
              </div>
              <div className="rounded-card border border-border p-4">
                <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
                  <Lock className="size-4 text-faint" /> Privacidad
                </div>
                <p className="text-[13px] text-muted">
                  En el plan gratuito, Google puede usar lo que envías para mejorar sus productos, y personas de su equipo pueden revisarlo. Por eso solo se envían importes agregados y ajustes fiscales. Puedes ver exactamente qué se envía abajo, antes de activarlo.
                </p>
              </div>
              <div className="rounded-card border border-border p-4">
                <div className="mb-2 text-[13px] font-semibold">Para activarlo (5 minutos, gratis)</div>
                <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted">
                  <li>
                    Crea una clave en{' '}
                    <a className="text-accent underline underline-offset-2" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                      Google AI Studio
                    </a>{' '}
                    (botón «Create API key», no hace falta tarjeta).
                  </li>
                  <li>Pégala aquí debajo y pulsa «Guardar y activar».</li>
                </ol>
                <KeyForm draft={keyDraft} setDraft={setKeyDraft} valid={keyValid} onSave={() => saveKey(true)} cta="Guardar y activar" />
                <p className="mt-3 text-[12px] text-faint">
                  Se guarda en tu base de datos, protegida con tu usuario, y no sale en las copias de seguridad. Si lo prefieres, puedes ponerla en Vercel → Settings → <b>Environment Variables</b> como <code className="rounded bg-raised px-1">GEMINI_API_KEY</code> (gratis en el plan Hobby; no la confundas con «Environments», que es de pago).
                </p>
                {!supabaseConfigured && <p className="mt-2 text-[12px] text-warning">Necesita la versión con Supabase (con inicio de sesión) para proteger tu clave.</p>}
              </div>
              <button className="text-[12px] text-muted hover:text-text hover:underline" onClick={() => save((s) => ({ ai: { ...s.ai, enabled: true } }))}>
                Ya tengo la clave en Vercel, activar sin pegarla
              </button>
            </div>
          </div>
          <DataPreview summary={summary} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.5fr_1fr]">
          <div className="min-w-0 space-y-5">
            <Card className="p-4">
              <Textarea
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                rows={2}
                placeholder="Pregunta algo concreto (opcional): «¿Me conviene subir la base de cotización?», «¿Puedo deducir el portátil nuevo?»…"
                aria-label="Pregunta al asesor"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-[12px] text-faint">Se envía un resumen anónimo de {year} y las novedades del BOE.</span>
                <Button variant="primary" icon={busy ? undefined : <Sparkles className="size-4" />} loading={busy} onClick={analyze}>
                  {question.trim() ? 'Preguntar' : last ? 'Volver a analizar' : 'Analizar mi situación'}
                </Button>
              </div>
              {error && (
                <div className="mt-3 rounded-md bg-danger-soft p-3 text-[13px] text-danger">
                  {error.message}
                  {error.code === 'no_key' && <span className="text-muted"> Pega tu clave de Gemini en el recuadro «Clave de Gemini».</span>}
                  {error.detail && <div className="mt-1 break-words text-[11px] opacity-80">{error.detail}</div>}
                </div>
              )}
            </Card>

            {last ? (
              <Card>
                <CardHeader
                  title="Análisis"
                  subtitle={`${fmtDate(last.at, "d MMM yyyy 'a las' HH:mm")}`}
                  action={
                    last.grounded ? (
                      <Badge tone="success">
                        <Globe className="size-3" /> Con búsqueda web
                      </Badge>
                    ) : (
                      <Badge tone="neutral">Sin búsqueda web</Badge>
                    )
                  }
                />
                <div className="px-5 pb-5">
                  <Markdown text={last.text} />
                  {last.sources.length > 0 && (
                    <div className="mt-5 border-t border-border-soft pt-3">
                      <div className="mb-1.5 text-[12px] font-medium text-muted">Fuentes consultadas</div>
                      <ul className="space-y-1">
                        {last.sources.map((s) => (
                          <li key={s.url}>
                            <a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-[12px] text-accent hover:underline">
                              <ExternalLink className="size-3" /> {s.title || s.url}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {!last.grounded && <p className="mt-4 text-[12px] text-faint">Esta respuesta no ha podido buscar en internet (el plan gratuito limita la búsqueda). Se basa en tus datos, las novedades del BOE y lo que la IA sabe.</p>}
                  <p className="mt-4 text-[12px] text-faint">La IA puede equivocarse. Confirma con tu gestoría antes de tomar decisiones.</p>
                </div>
              </Card>
            ) : (
              <Card className="p-6 text-[13px] text-muted">Pulsa «Analizar mi situación» para recibir tu primer análisis.</Card>
            )}
          </div>

          <div className="min-w-0 space-y-5">
            <Card>
              <CardHeader
                title="Novedades del BOE"
                subtitle="Últimos días · Hacienda, Seguridad Social y leyes"
                action={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Actualizar"
                    onClick={() => {
                      setBoe(null)
                      setBoeError(null)
                      call('GET')
                        .then((j) => setBoe(j.items ?? []))
                        .catch((e) => setBoeError(e.message))
                    }}
                  >
                    <RefreshCw className="size-4" />
                  </Button>
                }
              />
              <div className="px-4 pb-4">
                {boeError ? (
                  <p className="text-[13px] text-faint">{boeError}</p>
                ) : boe === null ? (
                  <p className="text-[13px] text-faint">Consultando el BOE…</p>
                ) : boe.length ? (
                  <ul className="space-y-3">
                    {boe.slice(0, 12).map((b) => (
                      <li key={b.id} className="flex gap-2.5">
                        <Newspaper className="mt-0.5 size-4 shrink-0 text-faint" />
                        <div className="min-w-0">
                          <a href={b.url} target="_blank" rel="noreferrer noopener" className="line-clamp-3 text-[13px] hover:text-accent">
                            {b.title}
                          </a>
                          <div className="mt-0.5 text-[11px] text-faint">
                            {fmtDate(b.date)} · {b.department}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-faint">Nada relevante para autónomos en los últimos días.</p>
                )}
              </div>
            </Card>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold">Avisos automáticos</h2>
                <button className="text-[12px] text-accent hover:underline" onClick={() => nav('/prevision')}>
                  Ver previsión
                </button>
              </div>
              {advice.slice(0, 4).map((a) => (
                <AdviceCard key={a.id} a={a} onLink={(to) => nav(to)} />
              ))}
            </div>
            <Card className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 text-[13px]">
                  <KeyRound className="size-4 shrink-0 text-faint" />
                  <span className="font-medium">Clave de Gemini</span>
                  <span className="truncate text-muted">{apiKey ? `guardada · …${apiKey.slice(-4)}` : 'no guardada (se usa la de Vercel si existe)'}</span>
                </div>
                {!editingKey && (
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEditingKey(true)}>
                      {apiKey ? 'Cambiar' : 'Añadir'}
                    </Button>
                    {apiKey && (
                      <Button size="sm" variant="ghost" onClick={() => save((s) => ({ ai: { ...s.ai, api_key: '' } })).then(() => toast.success('Clave borrada'))}>
                        Quitar
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {editingKey && <KeyForm draft={keyDraft} setDraft={setKeyDraft} valid={keyValid} onSave={() => saveKey(false)} onCancel={() => setEditingKey(false)} cta="Guardar" />}
              <DataPreview summary={summary} />
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}

function KeyForm({ draft, setDraft, valid, onSave, onCancel, cta }: { draft: string; setDraft: (v: string) => void; valid: boolean; onSave: () => void; onCancel?: () => void; cta: string }) {
  return (
    <form
      className="mt-3 flex flex-wrap items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onSave()
      }}
    >
      <Input
        className="min-w-[220px] flex-1"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder="Pega aquí tu clave (empieza por AIza…)"
        aria-label="Clave de Gemini"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <Button type="submit" variant="primary" disabled={!valid} icon={<KeyRound className="size-4" />}>
        {cta}
      </Button>
      {onCancel && (
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      )}
    </form>
  )
}

function DataPreview({ summary }: { summary: unknown }) {
  return (
    <details className="mt-4 group">
      <summary className="cursor-pointer select-none text-[12px] text-muted hover:text-text">Ver los datos que se envían</summary>
      <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-raised p-3 text-[11px] leading-relaxed text-muted">{JSON.stringify(summary, null, 2)}</pre>
    </details>
  )
}
