import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, KeyRound, Loader2, PencilLine, ScanLine, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { useMutations, useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { supabase } from '@/lib/db'
import { round2, todayISO, money } from '@/lib/format'
import { eurRate } from '@/lib/fx'
import { applyHome } from '@/lib/home'
import { EXPENSE_REGIME } from '@/lib/labels'
import { expenseTotals } from '@/lib/tax'
import { normName, normTaxId, retryDelay, scanToProposal, type ScannedInvoice, type ScanProposal } from '@/lib/invoiceScan'
import type { Contact, Expense } from '@/lib/types'
import { AmountInput, Badge, Button, Checkbox, Input, Select } from '../ui'
import { Modal } from '../ui/overlay'
import { DropZone, useFileActions } from '../files'
import { blankExpense, ExpenseDrawer } from './ExpenseForm'
// La lectura con Gemini es la misma que usa la función de Vercel (solo código de navegador y fetch)
import { readInvoice } from '../../../api/scan'

type Status = 'queued' | 'reading' | 'waiting' | 'ready' | 'error' | 'saved'

interface ScanItem {
  id: string
  file: File
  status: Status
  /** Cuándo empezó a leerse (para enseñar los segundos que lleva). */
  startedAt?: number
  /** Qué está pasando mientras lee o espera (otro modelo, reintento…). */
  note?: string
  /** Hasta cuándo espera antes de reintentar. */
  until?: number
  error?: string
  /** Detalle técnico del error (qué respondió cada modelo). */
  detail?: string
  proposal?: ScanProposal
  /** Crear el proveedor nuevo al aprobar (si no, se queda sin proveedor o con el que elijas). */
  useNew: boolean
  approved: boolean
  paid: boolean
}

const NEW = '__nuevo__'
/** Directo a Gemini: la petición admite unos 20 MB (el base64 ocupa un tercio más). */
const MAX_DIRECT = 14_000_000
/** Por la función de Vercel: 4,5 MB por petición. */
const MAX_SERVER = 3_200_000
const VALID_KEY = /^[\w-]{20,200}$/
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif'

function mimeOf(file: File) {
  if (file.type) return file.type
  const ext = file.name.split('.').pop()?.toLowerCase()
  return ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' } as Record<string, string>)[ext ?? ''] ?? ''
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

const fail = (message: string, code?: string, detail?: string) => Object.assign(new Error(message), { code, detail })

/** Las fotos grandes se reducen (2200 px, JPEG) para que quepan y se lean igual de bien. */
async function prepare(file: File, max: number): Promise<{ mime: string; data: string }> {
  let mime = mimeOf(file)
  let blob: Blob = file
  if (/^image\/(jpeg|png|webp)$/.test(mime) && file.size > 1_500_000) {
    try {
      const bmp = await createImageBitmap(file)
      const scale = Math.min(1, 2200 / Math.max(bmp.width, bmp.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bmp.width * scale)
      canvas.height = Math.round(bmp.height * scale)
      canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('canvas'))), 'image/jpeg', 0.85))
      mime = 'image/jpeg'
    } catch {
      /* se manda tal cual */
    }
  }
  if (blob.size > max) throw fail(`Pasa de ${Math.floor(max / 1_000_000)} MB: no se puede leer, créalo a mano.`, 'too_big')
  return { mime, data: await toBase64(blob) }
}

/**
 * Con la clave guardada en la app, el navegador habla directamente con Gemini: sin el límite de
 * 60 s ni de 4,5 MB de Vercel y sin un salto de más. Si la clave solo está en Vercel, va por /api/scan.
 */
async function scanFile(file: File, categories: { id: string; name: string }[], apiKey?: string, onStep?: (model: string, index: number) => void): Promise<ScannedInvoice> {
  const direct = !!apiKey && VALID_KEY.test(apiKey)
  const payload = await prepare(file, direct ? MAX_DIRECT : MAX_SERVER)
  if (direct) {
    try {
      // Si el primer modelo no ha contestado en 12 s, se prueba a la vez con otro (vale el primero que llegue)
      const out = await readInvoice(apiKey!, payload, categories, { budgetMs: 60_000, hedgeMs: 12_000, onStep })
      if (out.ok) return out.data
      throw fail(out.error, out.code, out.detail)
    } catch (e) {
      if ((e as { code?: string }).code) throw e
      // No se ha podido conectar con Google desde el navegador: se intenta por el servidor si cabe
      if (payload.data.length > MAX_SERVER * 1.34) throw fail('No se ha podido conectar con Gemini. Revisa la conexión y vuelve a intentarlo.')
    }
  }
  return scanViaServer(payload, categories, apiKey)
}

async function scanViaServer(payload: { mime: string; data: string }, categories: { id: string; name: string }[], apiKey?: string): Promise<ScannedInvoice> {
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined
  let r: Response
  try {
    r = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(apiKey ? { 'X-Gemini-Key': apiKey } : {}) },
      body: JSON.stringify({ file: payload, categories }),
    })
  } catch {
    throw fail('No se ha podido conectar con el servidor. Revisa la conexión.')
  }
  const text = await r.text()
  let json: { data?: ScannedInvoice; error?: string; code?: string; detail?: string } = {}
  try {
    json = JSON.parse(text)
  } catch {
    // Vercel responde con texto cuando corta la función (tiempo o tamaño); la app estática, con HTML
    if (r.status === 504 || /TIMEOUT/i.test(text)) throw fail('Gemini ha tardado más de lo que permite el servidor. Vuelve a intentarlo.', 'timeout')
    if (r.status === 413 || /TOO_LARGE/i.test(text)) throw fail('El archivo es demasiado grande para enviarlo por el servidor.', 'too_big')
    if (r.status === 404 || /^\s*</.test(text)) throw fail('Aquí no está la función /api. Guarda tu clave de Gemini en la app y se leerán directamente con Google.', 'no_api')
    throw fail(`Error ${r.status} del servidor${text.trim() ? `: ${text.trim().slice(0, 120)}` : ''}`)
  }
  if (!r.ok) throw fail(json.error ?? `Error ${r.status}`, json.code, json.detail)
  return json.data ?? {}
}

/** Segundos que lleva leyendo, para que se vea que avanza. */
function Elapsed({ since }: { since?: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const s = since ? Math.floor((Date.now() - since) / 1000) : 0
  return s >= 2 ? <span className="tabular"> {s} s</span> : null
}

/** Segundos que faltan para reintentar. */
function Countdown({ until }: { until?: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const s = until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0
  return s > 0 ? <span className="tabular"> en {s} s</span> : null
}

function waitNote(code: string | undefined, attempt: number) {
  const n = `${attempt + 1} de ${code === 'rate_limit' ? 3 : code === 'busy' || code === 'timeout' ? 3 : 2}`
  if (code === 'rate_limit') return `Límite de Gemini por minuto: reintento ${n}`
  if (code === 'busy') return `Gemini está saturado: reintento ${n}`
  if (code === 'timeout') return `Gemini no responde: reintento ${n}`
  return `No ha salido bien: reintento ${n}`
}

const STATUS_LABEL: Record<Status, string> = { queued: 'En cola', reading: 'Leyendo…', waiting: 'Esperando para reintentar…', ready: 'Listo para revisar', error: 'No se ha podido leer', saved: 'Creado' }

export function ScanInvoicesModal({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { rows: contacts } = useRows('contacts')
  const { rows: expenses } = useRows('expenses')
  const { rows: accounts } = useRows('accounts')
  const { settings, save: saveSettings } = useSettings()
  const mExp = useMutations('expenses')
  const mCon = useMutations('contacts')
  const mMov = useMutations('movements')
  const { upload } = useFileActions()
  const qc = useQueryClient()
  const [items, setItems] = useState<ScanItem[]>([])
  /** Falta la clave (o la guardada no vale): se pide antes de seguir con la cola. */
  const [needKey, setNeedKey] = useState<false | 'missing' | 'invalid' | 'no_api'>(false)
  const [key, setKey] = useState('')
  const [account, setAccount] = useState('')
  const [creating, setCreating] = useState(false)
  const [detail, setDetail] = useState<{ itemId: string; expense: Expense } | null>(null)
  const busy = useRef(false)
  /** Proveedores creados en esta sesión del escáner (clave NIF o nombre → id): dos facturas del mismo proveedor nuevo no lo duplican. */
  const createdContacts = useRef(new Map<string, string>())
  const urls = useRef(new Map<string, string>())

  const categories = useMemo(() => settings.expense_categories.map((c) => ({ id: c.id, name: c.name })), [settings.expense_categories])
  const activeAccounts = accounts.filter((a) => !a.archived)
  useEffect(() => {
    if (!account && activeAccounts[0]) setAccount(activeAccounts[0].id)
  }, [activeAccounts, account])
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const patch = (id: string, p: Partial<ScanItem>) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const patchExpense = (id: string, p: Partial<Expense>) =>
    setItems((list) => list.map((x) => (x.id === id && x.proposal ? { ...x, proposal: { ...x.proposal, expense: { ...x.proposal.expense, ...p } } } : x)))

  // Cola: de una en una para no pasar el límite por minuto del plan gratuito
  useEffect(() => {
    if (busy.current || needKey) return
    const next = items.find((x) => x.status === 'queued')
    if (!next) return
    busy.current = true
    patch(next.id, { status: 'reading', startedAt: Date.now(), note: undefined, until: undefined })
    const onStep = (_model: string, index: number) => index > 0 && patch(next.id, { note: index === 1 ? 'Va lento: probando también con otro modelo' : 'Probando con otro modelo' })
    ;(async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          const data = await scanFile(next.file, categories, settings.ai.api_key, onStep)
          const proposal = scanToProposal(data, next.file.name, blankExpense(settings.taxes.vat_default), {
            contacts,
            expenses,
            categories,
            ownTaxIds: [settings.profile.tax_id, settings.profile.vat_number],
            today: todayISO(),
            vatDefault: settings.taxes.vat_default,
          })
          let e = proposal.expense
          if (e.meta?.home) e = applyHome(settings, e)
          if (e.currency !== 'EUR') {
            const r = await eurRate(e.currency, e.date).catch(() => null)
            if (r) e = { ...e, exchange_rate: round2(r * 10000) / 10000 }
            else proposal.warnings.push(`No se ha podido traer el cambio ${e.currency}/EUR: ponlo en detalle.`)
          }
          e = { ...e, meta: { ...(e.meta ?? {}), scanned: true } }
          const ok = !proposal.duplicateOf && !proposal.warnings.some((w) => /No parece una factura/.test(w))
          patch(next.id, { status: 'ready', note: undefined, proposal: { ...proposal, expense: e }, useNew: !!proposal.newContact, approved: ok, paid: proposal.paid })
          break
        } catch (err) {
          const { code, detail } = err as { code?: string; detail?: string }
          if (code === 'no_key' || code === 'invalid_key' || code === 'no_api') {
            patch(next.id, { status: 'queued', startedAt: undefined, note: undefined })
            setNeedKey(code === 'no_key' ? 'missing' : code === 'invalid_key' ? 'invalid' : 'no_api')
            break
          }
          const wait = retryDelay(code, attempt)
          if (wait) {
            patch(next.id, { status: 'waiting', note: waitNote(code, attempt), until: Date.now() + wait })
            await new Promise((r) => setTimeout(r, wait))
            patch(next.id, { status: 'reading', startedAt: Date.now(), note: undefined, until: undefined })
            continue
          }
          const tried = attempt > 1 ? ` Lo he intentado ${attempt} veces: pulsa Reintentar en unos minutos.` : ''
          patch(next.id, { status: 'error', note: undefined, until: undefined, error: (err instanceof Error ? err.message : String(err)) + tried, detail })
          break
        }
      }
      busy.current = false
      setItems((l) => [...l]) // sigue con la siguiente
    })()
  }, [items, needKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const add = (files: File[]) => {
    const readable = files.filter((f) => mimeOf(f))
    if (readable.length < files.length) toast.error('Solo se leen PDF e imágenes (JPG, PNG, WebP, HEIC).')
    const ok = readable.filter((f) => !items.some((x) => x.file.name === f.name && x.file.size === f.size))
    if (ok.length < readable.length) toast.info('Algún archivo ya estaba en la lista y no se ha añadido otra vez.')
    setItems((l) => [...l, ...ok.map((file) => ({ id: crypto.randomUUID(), file, status: 'queued' as Status, useNew: false, approved: false, paid: true }))])
  }
  const fileUrl = (x: ScanItem) => {
    let u = urls.current.get(x.id)
    if (!u) {
      u = URL.createObjectURL(x.file)
      urls.current.set(x.id, u)
    }
    return u
  }

  /** Proveedores nuevos de esta tanda: si dos facturas son del mismo, se crea una vez. */
  async function supplierFor(x: ScanItem, created = createdContacts.current) {
    const nc = x.proposal?.newContact
    if (!x.useNew || !nc?.name) return x.proposal?.expense.contact_id ?? null
    const k = normTaxId(nc.tax_id) || normName(nc.name)
    if (created.has(k)) return created.get(k)!
    const c = await mCon.create(nc as Contact)
    created.set(k, c.id)
    return c.id
  }

  async function createOne(x: ScanItem) {
    const contact_id = await supplierFor(x)
    const e = { ...x.proposal!.expense, contact_id }
    const saved = await mExp.create(e)
    await upload(x.file, { entity_type: 'expense', entity_id: saved.id, project_id: e.project_id, kind: 'receipt' })
    if (x.paid) {
      const t = expenseTotals(e)
      await mMov.create({ account_id: account || null, date: e.date, amount: -t.totalEur, doc_amount: t.total, concept: e.concept, invoice_id: null, expense_id: saved.id, kind: 'payment', transfer_id: null, payroll_id: null, notes: null })
    }
  }

  const ready = items.filter((x) => x.status === 'ready')
  const approved = ready.filter((x) => x.approved && x.proposal?.expense.concept.trim())
  const pending = items.filter((x) => ['queued', 'reading', 'waiting'].includes(x.status)).length
  const failed = items.filter((x) => x.status === 'error')

  async function createApproved() {
    setCreating(true)
    const before = createdContacts.current.size
    let n = 0
    try {
      for (const x of approved) {
        await createOne(x)
        patch(x.id, { status: 'saved' })
        n++
      }
      const nc = createdContacts.current.size - before
      toast.success(`${n} gasto${n === 1 ? '' : 's'} creado${n === 1 ? '' : 's'}`, { description: nc ? `Y ${nc} proveedor${nc === 1 ? '' : 'es'} nuevo${nc === 1 ? '' : 's'} en Contactos.` : undefined })
    } catch (err) {
      toast.error('No se han podido crear todos', { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setCreating(false)
      await qc.invalidateQueries()
    }
  }

  async function openDetail(x: ScanItem) {
    const contact_id = await supplierFor(x)
    if (x.useNew && contact_id) patch(x.id, { useNew: false, proposal: { ...x.proposal!, newContact: null, expense: { ...x.proposal!.expense, contact_id } } })
    setDetail({ itemId: x.id, expense: { ...x.proposal!.expense, contact_id } })
  }

  const close = (o: boolean) => {
    if (o) return onOpenChange(true)
    if (creating) return
    onOpenChange(false)
    setItems([])
    setNeedKey(false)
    createdContacts.current = new Map()
  }

  return (
    <>
      <Modal
        // Mientras se revisa una en detalle, el escáner se oculta (el panel lateral va por debajo de los modales) y vuelve al cerrarlo
        open={open && !detail}
        onOpenChange={close}
        size="xl"
        title={
          <span className="flex items-center gap-2">
            <ScanLine className="size-5 text-accent" />
            Escanear facturas
          </span>
        }
        description="Sube tus facturas de gasto: la IA las lee y rellena los datos. Tú los revisas y apruebas antes de crear nada."
        footer={
          <div className="flex w-full flex-wrap items-center gap-3">
            <span className="text-[13px] text-muted">
              {pending ? `Leyendo ${items.length - pending} de ${items.length}…` : ready.length ? `${approved.length} de ${ready.length} aprobadas` : ''}
            </span>
            {approved.some((x) => x.paid) && activeAccounts.length > 0 && (
              <Select value={account} onChange={(e) => setAccount(e.target.value)} options={activeAccounts.map((a) => ({ value: a.id, label: `Pagadas desde ${a.name}` }))} className="h-9 w-auto max-w-64" aria-label="Cuenta de pago" />
            )}
            <span className="flex-1" />
            {failed.length > 1 && (
              <Button variant="ghost" onClick={() => setItems((l) => l.map((x) => (x.status === 'error' ? { ...x, status: 'queued', error: undefined, detail: undefined } : x)))}>
                Reintentar las {failed.length} que han fallado
              </Button>
            )}
            <Button variant="ghost" onClick={() => close(false)} disabled={creating}>
              {items.some((x) => x.status === 'saved') ? 'Cerrar' : 'Cancelar'}
            </Button>
            <Button variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={createApproved} loading={creating} disabled={!approved.length}>
              {approved.length ? `Crear ${approved.length} gasto${approved.length === 1 ? '' : 's'}` : 'Crear gastos'}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {needKey && (
            <div className="rounded-tile border border-warning/30 bg-warning-soft p-4">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                <KeyRound className="size-4" /> {needKey === 'invalid' ? 'La clave de Gemini guardada no es válida' : needKey === 'no_api' ? 'Guarda tu clave de Gemini en la app' : 'Falta la clave gratuita de Gemini'}
              </div>
              <p className="mt-1 text-[13px] text-muted">
                {needKey === 'no_api' ? 'Aquí no hay función de servidor: con la clave guardada en la app, las facturas se leen directamente con Google. ' : ''}
                Créala en{' '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="font-medium text-accent hover:underline">
                  Google AI Studio
                </a>{' '}
                (botón «Create API key», sin tarjeta) y pégala aquí. Es la misma que usa el Asesor IA.
              </p>
              <form
                className="mt-3 flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (!key.trim()) return
                  await saveSettings({ ...settings, ai: { ...settings.ai, api_key: key.trim() } })
                  setKey('')
                  setNeedKey(false)
                }}
              >
                <Input wrapClass="flex-1" type="password" autoComplete="off" placeholder="AIza…" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Clave de Gemini" />
                <Button type="submit" variant="primary" disabled={!key.trim()}>
                  Guardar y seguir
                </Button>
              </form>
            </div>
          )}

          <DropZone
            compact={items.length > 0}
            accept={ACCEPT}
            label={items.length ? 'Añadir más facturas' : 'Arrastra aquí tus facturas o pulsa para elegirlas'}
            hint={`PDF o foto (JPG, PNG, HEIC) · hasta ${VALID_KEY.test(settings.ai.api_key ?? '') ? 14 : 3} MB cada una · el concepto será el nombre del archivo`}
            onFiles={add}
          />
          {!items.length && (
            <p className="flex items-start gap-2 text-[12px] text-faint">
              <Sparkles className="mt-0.5 size-3.5 shrink-0" />
              Las lee Gemini, la IA de Google, con tu clave. Con una clave gratuita, Google puede usar lo que le envías para mejorar sus productos, y las facturas llevan tu nombre y tu NIF; con una clave de pago (por ejemplo, con los créditos mensuales de Google AI Pro) no lo hace. No se guarda nada hasta que pulsas «Crear».
            </p>
          )}

          <div className="space-y-3">
            {items.map((x) => (
              <ScanRow
                key={x.id}
                item={x}
                contacts={contacts}
                categories={categories}
                url={() => fileUrl(x)}
                onPatch={(p) => patch(x.id, p)}
                onExpense={(p) => patchExpense(x.id, p)}
                onRemove={() => setItems((l) => l.filter((y) => y.id !== x.id))}
                onRetry={() => patch(x.id, { status: 'queued', error: undefined, detail: undefined })}
                onDetail={() => openDetail(x)}
              />
            ))}
          </div>
        </div>
      </Modal>
      <ExpenseDrawer
        expense={detail?.expense ?? null}
        initialFiles={detail ? [items.find((x) => x.id === detail.itemId)!.file] : undefined}
        onClose={async () => {
          const d = detail
          setDetail(null)
          if (!d) return
          await qc.invalidateQueries({ queryKey: ['expenses'] })
          const saved = (qc.getQueryData(['expenses']) as Expense[] | undefined)?.some((e) => e.id === d.expense.id)
          if (saved) patch(d.itemId, { status: 'saved' })
        }}
      />
    </>
  )
}

function ScanRow({
  item: x,
  contacts,
  categories,
  url,
  onPatch,
  onExpense,
  onRemove,
  onRetry,
  onDetail,
}: {
  item: ScanItem
  contacts: Contact[]
  categories: { id: string; name: string }[]
  url: () => string
  onPatch: (p: Partial<ScanItem>) => void
  onExpense: (p: Partial<Expense>) => void
  onRemove: () => void
  onRetry: () => void
  onDetail: () => void
}) {
  const p = x.proposal
  const e = p?.expense
  const t = e ? expenseTotals(e) : null
  const suppliers = useMemo(() => contacts.filter((c) => c.kind !== 'client' || c.id === e?.contact_id).sort((a, b) => a.name.localeCompare(b.name)), [contacts, e?.contact_id])
  const head = (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-raised text-muted">
        {x.status === 'reading' || x.status === 'waiting' ? <Loader2 className="size-4 animate-spin" /> : x.status === 'saved' ? <CheckCircle2 className="size-4 text-success" /> : <FileText className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{x.file.name}</div>
        <div className={cn2('text-[12px]', x.status === 'error' ? 'text-danger' : 'text-faint')} title={x.status === 'error' ? x.detail : undefined}>
          {x.status === 'error' ? x.error : (x.note ?? STATUS_LABEL[x.status])}
          {x.status === 'reading' && <Elapsed since={x.startedAt} />}
          {x.status === 'waiting' && <Countdown until={x.until} />}
        </div>
      </div>
      <a href={url()} target="_blank" rel="noopener noreferrer" className="press inline-flex h-8 shrink-0 items-center gap-1 rounded-btn px-2 text-[12.5px] text-muted hover:bg-hover hover:text-text">
        Ver <ExternalLink className="size-3.5" />
      </a>
      {x.status === 'error' && (
        <Button size="sm" onClick={onRetry}>
          Reintentar
        </Button>
      )}
      {x.status !== 'saved' && x.status !== 'reading' && (
        <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${x.file.name}`} onClick={onRemove}>
          <X className="size-4" />
        </Button>
      )}
    </div>
  )
  if (x.status !== 'ready' || !p || !e || !t) return <div className="rounded-tile border border-border-soft bg-panel p-3">{head}</div>

  return (
    <div className={cn2('rounded-tile border bg-panel p-3', x.approved ? 'border-accent/40' : 'border-border-soft')} data-scan-row>
      <div className="flex items-start gap-3">
        <div className="pt-2">
          <input type="checkbox" checked={x.approved} onChange={(ev) => onPatch({ approved: ev.target.checked })} className="size-4 accent-[var(--accent)]" aria-label={`Aprobar ${x.file.name}`} />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          {head}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Input label="Concepto" value={e.concept} onChange={(ev) => onExpense({ concept: ev.target.value })} wrapClass="col-span-2" />
            <Select
              label="Proveedor"
              value={x.useNew ? NEW : (e.contact_id ?? '')}
              onChange={(ev) => (ev.target.value === NEW ? onPatch({ useNew: true }) : (onPatch({ useNew: false }), onExpense({ contact_id: ev.target.value || null })))}
              options={[
                ...(p.newContact?.name ? [{ value: NEW, label: `Nuevo: ${p.newContact.name}` }] : []),
                { value: '', label: 'Sin proveedor' },
                ...suppliers.map((c) => ({ value: c.id, label: c.name })),
              ]}
              hint={x.useNew ? [p.newContact?.tax_id, p.newContact?.country].filter(Boolean).join(' · ') + ' · se añadirá a Contactos' : p.matchedBy ? `Encontrado por ${p.matchedBy === 'tax_id' ? 'NIF' : 'nombre'}` : undefined}
              wrapClass="col-span-2"
            />
            <Input label="Fecha" type="date" value={e.date} onChange={(ev) => ev.target.value && onExpense({ date: ev.target.value })} />
            <Input label="Nº de factura" value={e.number ?? ''} onChange={(ev) => onExpense({ number: ev.target.value || null })} className="mono" />
            <Select label="Categoría" value={e.category} onChange={(ev) => onExpense({ category: ev.target.value })} options={categories.map((c) => ({ value: c.id, label: c.name }))} wrapClass="col-span-2" />
            <AmountInput label="Base" value={e.base} onChange={(n) => onExpense({ base: n })} currency={e.currency} />
            <Input
              label={e.tax_regime === 'national' ? 'IVA %' : 'IVA autoliquidado %'}
              type="number"
              min={0}
              step="any"
              value={e.vat_rate}
              onChange={(ev) => onExpense({ vat_rate: Number(ev.target.value) || 0 })}
              disabled={e.tax_regime === 'no_vat'}
            />
            <Input label="Retención %" type="number" min={0} step="any" value={e.irpf_rate} onChange={(ev) => onExpense({ irpf_rate: Number(ev.target.value) || 0 })} />
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-muted">Total</span>
              <span className="flex h-10 items-center text-[15px] font-semibold tabular">
                {money(t.total, e.currency)}
                {e.currency !== 'EUR' && <span className="ml-1.5 text-[12px] font-normal text-faint">≈ {money(t.totalEur)}</span>}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
            <span title={EXPENSE_REGIME[e.tax_regime].hint}>
              <Badge tone="neutral">{EXPENSE_REGIME[e.tax_regime].label}</Badge>
            </span>
            <Checkbox checked={x.paid} onChange={(v) => onPatch({ paid: v })} label="Ya está pagada" />
            <span className="flex-1" />
            <Button size="sm" variant="ghost" icon={<PencilLine className="size-4" />} onClick={onDetail}>
              Revisar en detalle
            </Button>
          </div>
          {p.warnings.length > 0 && (
            <ul className="space-y-1 rounded-[10px] bg-warning-soft px-3 py-2 text-[12.5px]">
              {p.warnings.map((w) => (
                <li key={w} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  {w}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

const cn2 = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')
