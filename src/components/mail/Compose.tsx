import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, Paperclip, Send, X } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { useGmailReady, useSendAs } from '@/hooks/useGmail'
import { attachmentFile, sendRaw } from '@/lib/gmail/api'
import { buildMime, formatAddress, htmlToText, parseAddressList, textToHtml, type Address, type Attachment, type GmailMessage, type OutAttachment } from '@/lib/gmail/mime'
import { cn } from '@/lib/format'
import { Button, Checkbox } from '@/components/ui'
import { Modal, useConfirm } from '@/components/ui/overlay'
import { GmailConnectPanel } from './GmailSetup'

export interface ComposeInit {
  title?: string
  to?: Address[]
  cc?: Address[]
  bcc?: Address[]
  subject?: string
  body?: string
  attachments?: OutAttachment[]
  /** Adjuntos que se generan al abrir (p. ej. el PDF de una factura). */
  loadAttachments?: () => Promise<OutAttachment[]>
  /** Adjuntos de un correo que se reenvía (se descargan de Gmail al abrir). */
  forwardFrom?: { messageId: string; attachments: Attachment[] }
  reply?: { threadId: string; inReplyTo?: string; references?: string; quote: { text: string; html: string } }
  onSent?: (m: GmailMessage) => void
}

const ComposeCtx = createContext<(init: ComposeInit) => void>(() => {})

/** Abre la ventana de redactar desde cualquier parte de la app. */
export function useCompose() {
  return useContext(ComposeCtx)
}

export function ComposeProvider({ children }: { children: ReactNode }) {
  const [init, setInit] = useState<ComposeInit | null>(null)
  const [key, setKey] = useState(0)
  const open = useCallback((i: ComposeInit) => {
    setInit(i)
    setKey((k) => k + 1)
  }, [])
  return (
    <ComposeCtx.Provider value={open}>
      {children}
      {init && <ComposeModal key={key} init={init} onClose={() => setInit(null)} />}
    </ComposeCtx.Provider>
  )
}

interface Att {
  id: string
  filename: string
  mimeType: string
  size: number
  data: Uint8Array | null
}

const MAX_BYTES = 24 * 1024 * 1024
const isEmail = (s: string) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(s)
const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function toAtt(a: OutAttachment): Att {
  return { id: crypto.randomUUID(), filename: a.filename, mimeType: a.mimeType, size: a.data.byteLength, data: a.data }
}

function ComposeModal({ init, onClose }: { init: ComposeInit; onClose: () => void }) {
  const { ready, status, loading } = useGmailReady()
  const sendAs = useSendAs(ready)
  const { settings } = useSettings()
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [to, setTo] = useState<Address[]>(init.to ?? [])
  const [cc, setCc] = useState<Address[]>(init.cc ?? [])
  const [bcc, setBcc] = useState<Address[]>(init.bcc ?? [])
  const [showCc, setShowCc] = useState(!!(init.cc?.length || init.bcc?.length))
  const [subject, setSubject] = useState(init.subject ?? '')
  const [body, setBody] = useState(init.body ?? '')
  const [atts, setAtts] = useState<Att[]>(() => (init.attachments ?? []).map(toAtt))
  const [loadingAtts, setLoadingAtts] = useState(0)
  const [signature, setSignature] = useState(true)
  const [sending, setSending] = useState(false)
  const [drag, setDrag] = useState(false)
  const pendingText = useRef<Record<string, string>>({})
  const fileInput = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  // Adjuntos generados o reenviados
  useEffect(() => {
    let alive = true
    const jobs: Promise<OutAttachment[]>[] = []
    if (init.loadAttachments) jobs.push(init.loadAttachments())
    if (init.forwardFrom?.attachments.length)
      jobs.push(
        Promise.all(
          init.forwardFrom.attachments.map(async (a) => {
            const f = await attachmentFile(init.forwardFrom!.messageId, a)
            return { filename: f.name, mimeType: f.type || a.mimeType, data: new Uint8Array(await f.arrayBuffer()) }
          }),
        ),
      )
    if (!jobs.length) return
    setLoadingAtts(jobs.length)
    for (const j of jobs)
      j.then((list) => alive && setAtts((x) => [...x, ...list.map(toAtt)]))
        .catch((e) => alive && toast.error('No se ha podido preparar un adjunto', { description: e instanceof Error ? e.message : String(e) }))
        .finally(() => alive && setLoadingAtts((n) => n - 1))
    return () => {
      alive = false
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // El cursor al principio del mensaje (antes de la cita o la firma)
    const t = bodyRef.current
    if (t && ready) {
      t.focus()
      t.setSelectionRange(0, 0)
    }
  }, [ready])

  const from = useMemo(() => {
    const list = sendAs.data ?? []
    return list.find((s) => s.isDefault) ?? list.find((s) => s.isPrimary) ?? list[0] ?? null
  }, [sendAs.data])
  const sigHtml = from?.signature?.trim() || ''
  const total = atts.reduce((s, a) => s + a.size, 0)
  const dirty = body.trim() !== (init.body ?? '').trim() || subject !== (init.subject ?? '') || atts.length !== (init.attachments?.length ?? 0) + (init.forwardFrom?.attachments.length ?? 0)

  async function addFiles(list: FileList | File[]) {
    const files = [...list]
    const next: Att[] = []
    for (const f of files) next.push({ id: crypto.randomUUID(), filename: f.name, mimeType: f.type || 'application/octet-stream', size: f.size, data: new Uint8Array(await f.arrayBuffer()) })
    setAtts((x) => [...x, ...next])
  }

  async function close() {
    if (!sending && dirty && !(await confirm({ title: '¿Descartar este correo?', description: 'No se ha enviado. Lo que has escrito se perderá.', confirmLabel: 'Descartar', danger: true }))) return
    onClose()
  }

  async function send() {
    const take = (field: string, list: Address[]) => {
      const extra = parseAddressList(pendingText.current[field] ?? '')
      return [...list, ...extra]
    }
    const T = take('to', to)
    const C = take('cc', cc)
    const B = take('bcc', bcc)
    const bad = [...T, ...C, ...B].filter((a) => !isEmail(a.email))
    if (bad.length) return toast.error(`Dirección no válida: ${bad[0].email}`)
    if (!T.length && !C.length && !B.length) return toast.error('Añade al menos un destinatario')
    if (total > MAX_BYTES) return toast.error('Los adjuntos pasan de 24 MB', { description: 'Gmail no deja enviar más de 25 MB. Comparte los archivos grandes con un enlace.' })
    if (!subject.trim() && !(await confirm({ title: '¿Enviar sin asunto?', confirmLabel: 'Enviar' }))) return
    setSending(true)
    try {
      const sig = signature && sigHtml ? sigHtml : ''
      const quote = init.reply?.quote
      const text = [body.trimEnd(), sig ? `-- \n${htmlToText(sig)}` : '', quote?.text ?? ''].filter(Boolean).join('\n\n')
      const html = [`<div dir="ltr">${textToHtml(body.trimEnd())}</div>`, sig ? `<br><div class="gmail_signature">${sig}</div>` : '', quote ? `<br><div class="gmail_quote">${quote.html}</div>` : ''].join('')
      const raw = buildMime({
        from: from ? formatAddress({ name: from.displayName || settings.profile.name || '', email: from.sendAsEmail }) : undefined,
        to: T,
        cc: C,
        bcc: B,
        subject: subject.trim(),
        text,
        html,
        inReplyTo: init.reply?.inReplyTo,
        references: init.reply ? [init.reply.references, init.reply.inReplyTo].filter(Boolean).join(' ') : undefined,
        attachments: atts.filter((a) => a.data).map((a) => ({ filename: a.filename, mimeType: a.mimeType, data: a.data! })),
      })
      const sent = await sendRaw(raw, init.reply?.threadId)
      toast.success('Correo enviado')
      qc.invalidateQueries({ queryKey: ['gmail', 'threads'] })
      if (init.reply?.threadId) qc.invalidateQueries({ queryKey: ['gmail', 'thread', init.reply.threadId] })
      init.onSent?.(sent)
      onClose()
    } catch (e) {
      toast.error('No se ha podido enviar', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && close()}
      title={init.title ?? (init.reply ? 'Responder' : 'Nuevo correo')}
      size="lg"
      footer={
        ready ? (
          <>
            <Button variant="ghost" icon={<Paperclip className="size-4" />} onClick={() => fileInput.current?.click()} className="mr-auto">
              Adjuntar
            </Button>
            <Button onClick={close}>Cancelar</Button>
            <Button variant="primary" icon={<Send className="size-4" />} onClick={send} loading={sending} disabled={loadingAtts > 0}>
              Enviar
            </Button>
          </>
        ) : undefined
      }
    >
      {!ready ? (
        loading ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-faint" />
          </div>
        ) : (
          <GmailConnectPanel status={status} />
        )
      ) : (
        <div
          className={cn('space-y-3', drag && 'rounded-tile outline-2 outline-dashed outline-accent')}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              setDrag(true)
            }
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
          }}
        >
          {from && (
            <div className="flex items-baseline gap-3 text-[13px]">
              <span className="w-12 shrink-0 text-faint">De</span>
              <span className="truncate text-muted">{from.displayName ? `${from.displayName} <${from.sendAsEmail}>` : from.sendAsEmail}</span>
            </div>
          )}
          <RecipientField label="Para" value={to} onChange={setTo} onText={(t) => (pendingText.current.to = t)} autoFocus={!to.length} action={!showCc && <button className="text-[12px] text-muted hover:text-text" onClick={() => setShowCc(true)}>Cc / Cco</button>} />
          {showCc && (
            <>
              <RecipientField label="Cc" value={cc} onChange={setCc} onText={(t) => (pendingText.current.cc = t)} />
              <RecipientField label="Cco" value={bcc} onChange={setBcc} onText={(t) => (pendingText.current.bcc = t)} />
            </>
          )}
          <div className="flex items-center gap-3 border-b border-border-soft pb-2">
            <span className="w-12 shrink-0 text-[13px] text-faint">Asunto</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className="min-w-0 flex-1 bg-transparent py-1 text-[14px] font-medium outline-none" aria-label="Asunto" />
          </div>
          <textarea
            ref={bodyRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={10}
            className="block min-h-[180px] w-full resize-y rounded-md bg-transparent text-[14px] leading-relaxed outline-none"
            placeholder="Escribe tu mensaje…"
            aria-label="Mensaje"
          />
          {sigHtml && <Checkbox checked={signature} onChange={setSignature} label="Añadir mi firma de Gmail" />}
          {init.reply && <p className="text-[12px] text-faint">Se incluye el mensaje original debajo, como en Gmail.</p>}
          {(atts.length > 0 || loadingAtts > 0) && (
            <div className="flex flex-wrap gap-2">
              {atts.map((a) => (
                <span key={a.id} className="inline-flex max-w-full items-center gap-2 rounded-md border border-border-soft bg-raised py-1 pl-2.5 pr-1 text-[12px]">
                  <Paperclip className="size-3.5 shrink-0 text-faint" />
                  <span className="truncate">{a.filename}</span>
                  <span className="shrink-0 text-faint">{fmtSize(a.size)}</span>
                  <button className="rounded p-0.5 text-faint hover:bg-hover hover:text-text" aria-label={`Quitar ${a.filename}`} onClick={() => setAtts((x) => x.filter((y) => y.id !== a.id))}>
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
              {loadingAtts > 0 && (
                <span className="inline-flex items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-1 text-[12px] text-faint">
                  <Loader2 className="size-3.5 animate-spin" /> Preparando adjunto…
                </span>
              )}
            </div>
          )}
          {total > MAX_BYTES && <p className="text-[12px] text-danger">Los adjuntos suman {fmtSize(total)}: Gmail no envía más de 25 MB.</p>}
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files).then(() => (e.target.value = ''))} />
        </div>
      )}
    </Modal>
  )
}

/** Campo de destinatarios con fichas y sugerencias de tus contactos. */
function RecipientField({ label, value, onChange, onText, autoFocus, action }: { label: string; value: Address[]; onChange: (v: Address[]) => void; onText: (t: string) => void; autoFocus?: boolean; action?: ReactNode }) {
  const { rows: contacts } = useRows('contacts')
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [hi, setHi] = useState(0)
  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase()
    if (!q) return []
    const taken = new Set(value.map((a) => a.email.toLowerCase()))
    return contacts
      .flatMap((c) => parseAddressList(c.email ?? '').map((a) => ({ name: a.name || c.name, email: a.email })))
      .filter((a) => !taken.has(a.email.toLowerCase()) && (a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)))
      .slice(0, 6)
  }, [text, contacts, value])

  const update = (t: string) => {
    setText(t)
    onText(t)
    setHi(0)
  }
  const commit = (raw = text) => {
    const list = parseAddressList(raw)
    if (!list.length) return
    const seen = new Set(value.map((a) => a.email.toLowerCase()))
    onChange([...value, ...list.filter((a) => !seen.has(a.email.toLowerCase()))])
    update('')
  }
  const pick = (a: Address) => {
    onChange([...value, a])
    update('')
  }

  return (
    <div className="relative flex items-start gap-3 border-b border-border-soft pb-2">
      <span className="w-12 shrink-0 pt-1.5 text-[13px] text-faint">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {value.map((a) => (
          <span key={a.email} className={cn('inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-[12px]', isEmail(a.email) ? 'bg-raised' : 'bg-danger-soft text-danger')} title={a.email}>
            <span className="truncate">{a.name || a.email}</span>
            <button className="rounded-full p-0.5 text-faint hover:bg-hover hover:text-text" aria-label={`Quitar ${a.email}`} onClick={() => onChange(value.filter((x) => x !== a))}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => (/[,;]\s*$/.test(e.target.value) ? commit(e.target.value) : update(e.target.value))}
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false)
            commit()
          }}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text')
            if (/[,;\n]/.test(t)) {
              e.preventDefault()
              commit(text + t.replace(/\n/g, ','))
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && suggestions.length) {
              e.preventDefault()
              setHi((h) => (h + 1) % suggestions.length)
            } else if (e.key === 'ArrowUp' && suggestions.length) {
              e.preventDefault()
              setHi((h) => (h - 1 + suggestions.length) % suggestions.length)
            } else if ((e.key === 'Enter' || e.key === 'Tab') && (text.trim() || suggestions.length)) {
              if (suggestions[hi] && !isEmail(text.trim())) {
                e.preventDefault()
                pick(suggestions[hi])
              } else if (text.trim()) {
                e.preventDefault()
                commit()
              }
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }}
          className="min-w-[160px] flex-1 bg-transparent py-1 text-[14px] outline-none"
          aria-label={label}
          type="text"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      {action && <span className="shrink-0 pt-1.5">{action}</span>}
      {focus && suggestions.length > 0 && (
        <div className="absolute left-14 right-0 top-full z-10 mt-1 overflow-hidden rounded-md border border-border bg-panel py-1 shadow-[var(--shadow)]">
          {suggestions.map((a, i) => (
            <button
              key={a.email}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(a)
              }}
              className={cn('flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-[13px]', i === hi ? 'bg-hover' : 'hover:bg-hover')}
            >
              <span className="truncate font-medium">{a.name}</span>
              <span className="truncate text-faint">{a.email}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
