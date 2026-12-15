import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, Maximize2, Minimize2, Minus, Paperclip, PenLine, Trash2, X } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { useGmailReady, useSendAs } from '@/hooks/useGmail'
import { attachmentFile, sendRaw } from '@/lib/gmail/api'
import { buildMime, formatAddress, htmlToText, parseAddressList, textToHtml, type Address, type Attachment, type GmailMessage, type OutAttachment } from '@/lib/gmail/mime'
import { cn } from '@/lib/format'
import { useConfirm } from '@/components/ui/overlay'
import { GmailConnectPanel } from './GmailSetup'
import { GmAvatar, GmIcon, GmPill, useMedia } from './gm'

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
      {init && <ComposeWindow key={key} init={init} onClose={() => setInit(null)} />}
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

/** Ventana de redactar como la de Gmail: flotante abajo a la derecha, se puede minimizar o ampliar. */
function ComposeWindow({ init, onClose }: { init: ComposeInit; onClose: () => void }) {
  const { ready, status, loading } = useGmailReady()
  const sendAs = useSendAs(ready)
  const { settings } = useSettings()
  const qc = useQueryClient()
  const confirm = useConfirm()
  const small = useMedia('(max-width: 639px)')
  const [mode, setMode] = useState<'normal' | 'min' | 'max'>('normal')
  const [to, setTo] = useState<Address[]>(init.to ?? [])
  const [cc, setCc] = useState<Address[]>(init.cc ?? [])
  const [bcc, setBcc] = useState<Address[]>(init.bcc ?? [])
  const [showCc, setShowCc] = useState(!!init.cc?.length)
  const [showBcc, setShowBcc] = useState(!!init.bcc?.length)
  const [subject, setSubject] = useState(init.subject ?? '')
  const [body, setBody] = useState(init.body ?? '')
  const [atts, setAtts] = useState<Att[]>(() => (init.attachments ?? []).map(toAtt))
  const [loadingAtts, setLoadingAtts] = useState(0)
  const [signature, setSignature] = useState(true)
  const [showQuote, setShowQuote] = useState(false)
  const [fromEmail, setFromEmail] = useState<string | null>(null)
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
    // Si ya hay destinatario, el cursor va al principio del mensaje (antes de la cita o la firma)
    const t = bodyRef.current
    if (t && ready && init.to?.length) {
      t.focus()
      t.setSelectionRange(0, 0)
    }
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // El cuadro del mensaje crece con el texto; la ventana hace scroll
  useEffect(() => {
    const t = bodyRef.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${t.scrollHeight}px`
  }, [body, mode, ready])

  const accounts = sendAs.data ?? []
  const from = useMemo(() => accounts.find((s) => s.sendAsEmail === fromEmail) ?? accounts.find((s) => s.isDefault) ?? accounts.find((s) => s.isPrimary) ?? accounts[0] ?? null, [accounts, fromEmail])
  const sigHtml = from?.signature?.trim() || ''
  const sigText = useMemo(() => (sigHtml ? htmlToText(sigHtml).trim() : ''), [sigHtml])
  const total = atts.reduce((s, a) => s + a.size, 0)
  const dirty = body.trim() !== (init.body ?? '').trim() || subject !== (init.subject ?? '') || atts.length !== (init.attachments?.length ?? 0) + (init.forwardFrom?.attachments.length ?? 0)
  const title = subject.trim() || init.title || 'Mensaje nuevo'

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
      toast.success('Mensaje enviado')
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

  const min = mode === 'min' && !small
  const max = mode === 'max' && !small
  const head = (label: string, icon: ReactNode, onClick: () => void) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className="flex size-7 items-center justify-center rounded-full text-[var(--gm-icon)] hover:bg-[var(--gm-hover)] [&>svg]:size-4"
    >
      {icon}
    </button>
  )

  return (
    <>
      {max && <div className="fixed inset-0 z-40 bg-[var(--gm-scrim)] anim-fade" onClick={() => setMode('normal')} />}
      <div
        data-gm-compose
        role="dialog"
        aria-label={title}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && ready && !sending && !loadingAtts) {
            e.preventDefault()
            send()
          } else if (e.key === 'Escape' && !e.defaultPrevented) {
            e.preventDefault()
            if (max) setMode('normal')
            else close()
          }
        }}
        onDragOver={(e) => {
          if (ready && e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            setDrag(true)
            if (min) setMode('normal')
          }
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
        }}
        className={cn(
          'gm gm-rise fixed z-40 flex flex-col overflow-hidden bg-[var(--gm-surface)] shadow-[var(--gm-elev)]',
          small
            ? 'inset-0'
            : max
              ? 'left-1/2 top-1/2 h-[min(90dvh,860px)] w-[min(92vw,1180px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl'
              : min
                ? 'bottom-0 right-6 w-[280px] rounded-t-2xl'
                : 'bottom-0 right-6 h-[min(600px,calc(100dvh-72px))] w-[min(560px,calc(100vw-3rem))] rounded-t-2xl',
        )}
      >
        <div
          onClick={() => !small && setMode(min ? 'normal' : 'min')}
          className={cn('flex shrink-0 cursor-pointer select-none items-center gap-0.5 bg-[var(--gm-head)] pl-4 pr-2', small ? 'h-14 pl-1' : 'h-10')}
        >
          {small && (
            <GmIcon label="Cerrar" onClick={close}>
              <X />
            </GmIcon>
          )}
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{title}</span>
          {!small && (
            <>
              {head(min ? 'Maximizar' : 'Minimizar', <Minus />, () => setMode(min ? 'normal' : 'min'))}
              {head(max ? 'Salir de pantalla completa' : 'Pantalla completa', max ? <Minimize2 /> : <Maximize2 />, () => setMode(max ? 'normal' : 'max'))}
              {head('Cerrar', <X />, close)}
            </>
          )}
        </div>

        {!min &&
          (!ready ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {loading ? (
                <div className="flex h-40 items-center justify-center">
                  <Loader2 className="size-5 animate-spin text-[var(--gm-text-3)]" />
                </div>
              ) : (
                <GmailConnectPanel status={status} />
              )}
            </div>
          ) : (
            <>
              <div className="gm-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
                {accounts.length > 1 && from && (
                  <label className="mx-4 flex h-10 shrink-0 items-center gap-2 border-b border-[var(--gm-divider)] text-[14px]">
                    <span className="text-[var(--gm-text-2)]">De</span>
                    <select value={from.sendAsEmail} onChange={(e) => setFromEmail(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[14px] outline-none">
                      {accounts.map((a) => (
                        <option key={a.sendAsEmail} value={a.sendAsEmail}>
                          {a.displayName ? `${a.displayName} <${a.sendAsEmail}>` : a.sendAsEmail}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <RecipientField
                  label="Para"
                  value={to}
                  onChange={setTo}
                  onText={(t) => (pendingText.current.to = t)}
                  autoFocus={!to.length}
                  action={
                    <span className="flex gap-2 text-[14px] text-[var(--gm-text-2)]">
                      {!showCc && (
                        <button type="button" className="hover:underline" onClick={() => setShowCc(true)} title="Añadir destinatarios en Cc">
                          Cc
                        </button>
                      )}
                      {!showBcc && (
                        <button type="button" className="hover:underline" onClick={() => setShowBcc(true)} title="Añadir destinatarios en Cco">
                          Cco
                        </button>
                      )}
                    </span>
                  }
                />
                {showCc && <RecipientField label="Cc" value={cc} onChange={setCc} onText={(t) => (pendingText.current.cc = t)} autoFocus={!cc.length} />}
                {showBcc && <RecipientField label="Cco" value={bcc} onChange={setBcc} onText={(t) => (pendingText.current.bcc = t)} autoFocus={!bcc.length} />}
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Asunto"
                  aria-label="Asunto"
                  className="mx-4 h-10 shrink-0 border-b border-[var(--gm-divider)] bg-transparent text-[14px] text-[var(--gm-text)] outline-none placeholder:text-[var(--gm-text-2)]"
                />
                <div className="flex flex-1 cursor-text flex-col px-4 pb-3 pt-2" onClick={(e) => e.target === e.currentTarget && bodyRef.current?.focus()}>
                  <textarea
                    ref={bodyRef}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    rows={6}
                    className="block min-h-[120px] w-full resize-none overflow-hidden bg-transparent text-[14px] leading-[1.45] text-[var(--gm-text)] outline-none"
                    aria-label="Mensaje"
                  />
                  {sigText && signature && <div className="mt-1 whitespace-pre-wrap text-[13px] leading-snug text-[var(--gm-text-2)]">{`-- \n${sigText}`}</div>}
                  {init.reply && (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => setShowQuote((v) => !v)}
                        className="inline-flex h-3.5 w-6 items-center justify-center rounded-full bg-[var(--gm-quote)] text-[10px] leading-none tracking-[-1px] text-[var(--gm-text-2)]"
                        aria-label={showQuote ? 'Ocultar el texto citado' : 'Mostrar el texto citado'}
                        title={showQuote ? 'Ocultar el texto citado' : 'Mostrar contenido recortado'}
                      >
                        •••
                      </button>
                      {showQuote && <div className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap border-l border-[var(--gm-outline)] pl-3 text-[13px] text-[var(--gm-text-2)]">{init.reply.quote.text}</div>}
                    </div>
                  )}
                  {(atts.length > 0 || loadingAtts > 0) && (
                    <div className="mt-4 space-y-1">
                      {atts.map((a) => (
                        <div key={a.id} className="flex h-8 items-center gap-2 rounded bg-[var(--gm-head)] pl-2.5 pr-1 text-[13px]">
                          <span className="min-w-0 truncate font-medium text-[var(--gm-primary)]">{a.filename}</span>
                          <span className="shrink-0 text-[var(--gm-text-2)]">({fmtSize(a.size)})</span>
                          <span className="flex-1" />
                          <button type="button" className="rounded-full p-1 text-[var(--gm-icon)] hover:bg-[var(--gm-hover)]" aria-label={`Quitar ${a.filename}`} title="Quitar" onClick={() => setAtts((x) => x.filter((y) => y.id !== a.id))}>
                            <X className="size-4" />
                          </button>
                        </div>
                      ))}
                      {loadingAtts > 0 && (
                        <div className="flex h-8 items-center gap-2 rounded bg-[var(--gm-head)] px-2.5 text-[13px] text-[var(--gm-text-2)]">
                          <Loader2 className="size-3.5 animate-spin" /> Preparando adjunto…
                        </div>
                      )}
                    </div>
                  )}
                  {total > MAX_BYTES && <p className="mt-2 text-[12px] text-[var(--gm-danger)]">Los adjuntos suman {fmtSize(total)}: Gmail no envía más de 25 MB.</p>}
                </div>
              </div>
              <div className="flex h-14 shrink-0 items-center gap-1 pl-4 pr-3 pb-[env(safe-area-inset-bottom)]">
                <GmPill primary onClick={send} disabled={sending || loadingAtts > 0} title="Enviar (Ctrl + Intro)" className="mr-2">
                  {sending ? <Loader2 className="size-4 animate-spin" /> : 'Enviar'}
                </GmPill>
                <GmIcon label="Adjuntar archivos" onClick={() => fileInput.current?.click()}>
                  <Paperclip />
                </GmIcon>
                {sigText && (
                  <GmIcon label={signature ? 'Quitar la firma' : 'Insertar firma'} onClick={() => setSignature(!signature)} className={cn(signature && 'bg-[var(--gm-nav-active)] text-[var(--gm-nav-active-text)]')} aria-pressed={signature}>
                    <PenLine />
                  </GmIcon>
                )}
                <span className="flex-1" />
                <GmIcon label="Descartar borrador" onClick={close}>
                  <Trash2 />
                </GmIcon>
              </div>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files).then(() => (e.target.value = ''))} />
            </>
          ))}
        {drag && (
          <div className="pointer-events-none absolute inset-2 top-12 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-[var(--gm-primary)] bg-[var(--gm-surface)]/90 text-[16px] font-medium text-[var(--gm-primary)]">
            Suelta los archivos aquí
          </div>
        )}
      </div>
    </>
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
    <div className="relative mx-4 flex min-h-10 shrink-0 items-center gap-2 border-b border-[var(--gm-divider)] py-1">
      <span className="shrink-0 text-[14px] text-[var(--gm-text-2)]">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {value.map((a) => (
          <span
            key={a.email}
            className={cn('inline-flex h-6 max-w-full items-center gap-1 rounded-full border pl-0.5 pr-1 text-[13px]', isEmail(a.email) ? 'border-[var(--gm-divider)] bg-[var(--gm-head)]' : 'border-[var(--gm-danger)] text-[var(--gm-danger)]')}
            title={a.email}
          >
            <GmAvatar name={a.name || a.email} size={20} />
            <span className="truncate">{a.name || a.email}</span>
            <button type="button" className="rounded-full p-0.5 text-[var(--gm-icon)] hover:bg-[var(--gm-hover)]" aria-label={`Quitar ${a.email}`} onClick={() => onChange(value.filter((x) => x !== a))}>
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
            else if (e.key === 'Escape' && suggestions.length && focus) {
              e.preventDefault()
              update('')
            }
          }}
          className="h-8 min-w-[120px] flex-1 bg-transparent text-[14px] text-[var(--gm-text)] outline-none"
          aria-label={label}
          type="text"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      {action && <span className="shrink-0">{action}</span>}
      {focus && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-10 overflow-hidden rounded-lg bg-[var(--gm-surface)] py-2 shadow-[var(--gm-elev)]">
          {suggestions.map((a, i) => (
            <button
              key={a.email}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                pick(a)
              }}
              className={cn('flex w-full items-center gap-3 px-4 py-1.5 text-left', i === hi ? 'bg-[var(--gm-hover)]' : 'hover:bg-[var(--gm-hover)]')}
            >
              <GmAvatar name={a.name || a.email} size={32} />
              <span className="min-w-0">
                <span className="block truncate text-[14px]">{a.name}</span>
                <span className="block truncate text-[12px] text-[var(--gm-text-2)]">{a.email}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
