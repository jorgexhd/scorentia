import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  AlertOctagon,
  Archive,
  ArrowLeft,
  ChevronDown,
  Download,
  ExternalLink,
  File as FileIcon,
  FileText,
  Forward,
  Image as ImageIcon,
  Inbox,
  Loader2,
  LogOut,
  Mail as MailIcon,
  MailOpen,
  MoreHorizontal,
  PenSquare,
  Receipt,
  RefreshCw,
  Reply,
  ReplyAll,
  Send,
  Star,
  Tag,
  Trash2,
  Undo2,
  UserRound,
  X,
  Banknote,
  FolderInput,
  Files,
  Clock,
} from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { useGmailConnect, useGmailReady, useInboxUnread, useLabels, useThread, useThreadActions, useThreadList } from '@/hooks/useGmail'
import { attachmentFile, gmailWebUrl, type GmailLabel, type ThreadSummary } from '@/lib/gmail/api'
import { displayName, quoteBlock, replyRecipients, replySubject, type Attachment, type ParsedMessage } from '@/lib/gmail/mime'
import { handFiles } from '@/lib/gmail/handoff'
import { cn } from '@/lib/format'
import type { Contact } from '@/lib/types'
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, Select, Skeleton } from '@/components/ui'
import { Menu, Pop, useConfirm } from '@/components/ui/overlay'
import { useFileActions } from '@/components/files'
import { useCompose } from '@/components/mail/Compose'
import { GmailConnectPanel } from '@/components/mail/GmailSetup'
import { MailFrame } from '@/components/mail/MailFrame'
import { contactsIn, fmtBytes, mailDate, ThreadRow, useContactIndex } from '@/components/mail/parts'

const FOLDERS: { id: string; label: string; icon: ReactNode }[] = [
  { id: 'INBOX', label: 'Recibidos', icon: <Inbox /> },
  { id: 'STARRED', label: 'Destacados', icon: <Star /> },
  { id: 'IMPORTANT', label: 'Importantes', icon: <Clock /> },
  { id: 'SENT', label: 'Enviados', icon: <Send /> },
  { id: 'DRAFT', label: 'Borradores', icon: <FileIcon /> },
  { id: 'ALL', label: 'Todos', icon: <Files /> },
  { id: 'SPAM', label: 'Spam', icon: <AlertOctagon /> },
  { id: 'TRASH', label: 'Papelera', icon: <Trash2 /> },
]

const CATEGORIES = [
  { id: '', label: 'Todos' },
  { id: 'primary', label: 'Principal' },
  { id: 'promotions', label: 'Promociones' },
  { id: 'social', label: 'Social' },
  { id: 'updates', label: 'Notificaciones' },
]

/** Lo que se ve en cada carpeta después de un cambio hecho aquí (sin esperar a Gmail). */
function inFolder(t: ThreadSummary, folder: string, searching: boolean) {
  const l = new Set(t.labelIds)
  if (folder === 'TRASH') return l.has('TRASH')
  if (folder === 'SPAM') return l.has('SPAM')
  if (l.has('TRASH') || l.has('SPAM')) return false
  if (searching || folder === 'ALL') return true
  return l.has(folder)
}

export default function MailPage() {
  const [params, setParams] = useSearchParams()
  const folder = params.get('c') ?? 'INBOX'
  const q = params.get('q') ?? ''
  const cat = params.get('cat') ?? ''
  const threadId = params.get('t')
  const { ready, status, loading } = useGmailReady()
  const { disconnect } = useGmailConnect()
  const compose = useCompose()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const labels = useLabels(ready)
  const userLabels = useMemo(() => (labels.data ?? []).filter((l) => l.type === 'user' && l.labelListVisibility !== 'labelHide').sort((a, b) => a.name.localeCompare(b.name, 'es')), [labels.data])

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k))
    setParams(next)
  }

  const header = (
    <PageHeader
      title="Correo"
      subtitle={status?.email ?? 'Tu Gmail dentro de la app'}
      icon={<MailIcon />}
      tone="info"
      actions={
        ready && (
          <>
            <Button variant="ghost" size="icon" aria-label="Actualizar" title="Actualizar" onClick={() => qc.invalidateQueries({ queryKey: ['gmail'] })}>
              <RefreshCw className="size-4" />
            </Button>
            <Menu
              trigger={
                <Button variant="ghost" size="icon" aria-label="Más opciones">
                  <MoreHorizontal className="size-4" />
                </Button>
              }
              items={[
                { label: 'Abrir Gmail', icon: <ExternalLink />, onSelect: () => window.open(`https://mail.google.com/mail/${status?.email ? `?authuser=${encodeURIComponent(status.email)}` : ''}`, '_blank', 'noopener') },
                { separator: true, label: '' },
                {
                  label: 'Desconectar Gmail',
                  icon: <LogOut />,
                  danger: true,
                  onSelect: async () => {
                    if (await confirm({ title: '¿Desconectar Gmail?', description: 'La app dejará de ver tu correo hasta que vuelvas a conectarlo. Tu correo no se toca.', confirmLabel: 'Desconectar', danger: true })) disconnect()
                  },
                },
              ]}
            />
            <Button variant="primary" icon={<PenSquare className="size-4" />} onClick={() => compose({})}>
              Redactar
            </Button>
          </>
        )
      }
    />
  )

  if (loading)
    return (
      <div>
        {header}
        <Skeleton className="h-[480px] w-full" />
      </div>
    )
  if (!ready)
    return (
      <div>
        {header}
        <Card className="mx-auto max-w-3xl p-6">
          <GmailConnectPanel status={status} />
        </Card>
      </div>
    )

  return (
    <div>
      {header}
      <Card className="overflow-hidden lg:grid lg:h-[calc(100dvh-13.5rem)] lg:min-h-[560px] lg:grid-cols-[200px_minmax(300px,380px)_minmax(0,1fr)]">
        <FolderNav folder={q ? '' : folder} labels={userLabels} onPick={(c) => set({ c, q: null, cat: null, t: null })} />
        <ThreadListPane
          className={cn(threadId && 'hidden lg:flex')}
          folder={folder}
          q={q}
          cat={cat}
          active={threadId}
          me={status?.email}
          labels={labels.data ?? []}
          userLabels={userLabels}
          onFolder={(c) => set({ c, q: null, cat: null, t: null })}
          onSearch={(v) => set({ q: v || null, t: null })}
          onCat={(v) => set({ cat: v || null, t: null })}
          onOpen={(id) => set({ t: id })}
        />
        <section className={cn('min-w-0 border-border-soft lg:flex lg:flex-col lg:border-l', !threadId && 'hidden lg:flex')}>
          {threadId ? (
            <ThreadView key={threadId} id={threadId} folder={folder} me={status?.email ?? null} labels={labels.data ?? []} userLabels={userLabels} onBack={() => set({ t: null })} />
          ) : (
            <div className="hidden flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-faint lg:flex">
              <MailOpen className="size-8" />
              <p className="text-[13px]">Elige una conversación para leerla</p>
            </div>
          )}
        </section>
      </Card>
    </div>
  )
}

function FolderNav({ folder, labels, onPick }: { folder: string; labels: GmailLabel[]; onPick: (id: string) => void }) {
  const unread = useInboxUnread(true)
  const item = (id: string, label: string, icon: ReactNode, count?: number) => (
    <button
      key={id}
      onClick={() => onPick(id)}
      aria-current={folder === id ? 'page' : undefined}
      className={cn(
        'flex h-8 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
        folder === id ? 'bg-raised font-semibold text-text' : 'text-muted hover:bg-hover hover:text-text',
      )}
    >
      <span className={folder === id ? 'text-accent' : 'text-faint'}>{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className="text-[12px] font-semibold tabular text-text">{count}</span>}
    </button>
  )
  return (
    <nav className="hidden overflow-y-auto border-r border-border-soft p-2 lg:block" aria-label="Carpetas de correo">
      <div className="space-y-0.5">{FOLDERS.map((f) => item(f.id, f.label, f.icon, f.id === 'INBOX' ? unread.data : undefined))}</div>
      {labels.length > 0 && (
        <>
          <div className="eyebrow mb-1.5 mt-5 px-2.5">Etiquetas</div>
          <div className="space-y-0.5">{labels.map((l) => item(l.id, l.name, <Tag style={l.color?.backgroundColor ? { color: l.color.backgroundColor } : undefined} />))}</div>
        </>
      )}
    </nav>
  )
}

function ThreadListPane({
  className,
  folder,
  q,
  cat,
  active,
  me,
  labels,
  userLabels,
  onFolder,
  onSearch,
  onCat,
  onOpen,
}: {
  className?: string
  folder: string
  q: string
  cat: string
  active: string | null
  me?: string | null
  labels: GmailLabel[]
  userLabels: GmailLabel[]
  onFolder: (id: string) => void
  onSearch: (q: string) => void
  onCat: (c: string) => void
  onOpen: (id: string) => void
}) {
  const searching = !!q
  const query = [q, !searching && folder === 'INBOX' && cat ? `category:${cat}` : ''].filter(Boolean).join(' ')
  const list = useThreadList({ label: searching ? null : folder, q: query, enabled: true })
  const actions = useThreadActions()
  const [text, setText] = useState(q)
  const [sel, setSel] = useState<Set<string>>(new Set())
  useEffect(() => setText(q), [q])
  useEffect(() => setSel(new Set()), [folder, q, cat])
  const labelName = useMemo(() => new Map(labels.map((l) => [l.id, l.name])), [labels])
  const threads = useMemo(() => {
    const seen = new Set<string>()
    return (list.data?.pages ?? []).flatMap((p) => p.threads).filter((t) => !seen.has(t.id) && seen.add(t.id) && inFolder(t, folder, searching))
  }, [list.data, folder, searching])
  const ids = [...sel].filter((id) => threads.some((t) => t.id === id))
  const allSel = threads.length > 0 && ids.length === threads.length
  const anyUnread = threads.some((t) => sel.has(t.id) && t.unread)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(text.trim())
  }
  const bulk = (fn: (ids: string[]) => void) => {
    fn(ids)
    setSel(new Set())
  }

  return (
    <section className={cn('flex min-w-0 flex-col lg:min-h-0', className)}>
      <div className="space-y-2 border-b border-border-soft p-3">
        <div className="lg:hidden">
          <Select
            aria-label="Carpeta"
            value={searching ? '' : folder}
            onChange={(e) => onFolder(e.target.value)}
            options={[...(searching ? [{ value: '', label: 'Resultados de la búsqueda' }] : []), ...FOLDERS.map((f) => ({ value: f.id, label: f.label })), ...userLabels.map((l) => ({ value: l.id, label: l.name, group: 'Etiquetas' }))]}
          />
        </div>
        <form onSubmit={submit} className="relative">
          <svg className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input value={text} onChange={(e) => setText(e.target.value)} type="search" placeholder="Buscar en el correo" aria-label="Buscar en el correo" className="field-input pl-8 pr-8" enterKeyHint="search" />
          {q && (
            <button type="button" onClick={() => onSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-faint hover:text-text" aria-label="Quitar búsqueda">
              <X className="size-4" />
            </button>
          )}
        </form>
        {searching ? (
          <p className="text-[12px] text-faint">Buscando en todo el correo · admite lo mismo que Gmail (from:, has:attachment, after:2026/01/01…)</p>
        ) : (
          folder === 'INBOX' && (
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1">
              {CATEGORIES.map((c) => (
                <button key={c.id} onClick={() => onCat(c.id)} className={cn('h-7 shrink-0 rounded-full px-2.5 text-[12px] transition-colors', cat === c.id ? 'bg-ink font-medium text-on-ink' : 'bg-raised text-muted hover:text-text')}>
                  {c.label}
                </button>
              ))}
            </div>
          )
        )}
      </div>

      {threads.length > 0 && (
        <div className="flex h-10 items-center gap-1 border-b border-border-soft px-3 text-[12px]">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={allSel} ref={(el) => {
              if (el) el.indeterminate = ids.length > 0 && !allSel
            }} onChange={(e) => setSel(e.target.checked ? new Set(threads.map((t) => t.id)) : new Set())} aria-label="Seleccionar todo" />
          {ids.length ? (
            <>
              <span className="ml-1.5 mr-auto text-muted">{ids.length} seleccionadas</span>
              {folder === 'TRASH' ? (
                <IconBtn label="Sacar de la papelera" onClick={() => bulk(actions.restore)} icon={<Undo2 />} />
              ) : folder === 'SPAM' ? (
                <IconBtn label="No es spam" onClick={() => bulk(actions.toInbox)} icon={<Inbox />} />
              ) : (
                folder === 'INBOX' && !searching && <IconBtn label="Archivar" onClick={() => bulk(actions.archive)} icon={<Archive />} />
              )}
              <IconBtn label={anyUnread ? 'Marcar como leídas' : 'Marcar como no leídas'} onClick={() => bulk((x) => actions.read(x, anyUnread))} icon={anyUnread ? <MailOpen /> : <MailIcon />} />
              {folder !== 'TRASH' && <IconBtn label="Papelera" onClick={() => bulk(actions.trash)} icon={<Trash2 />} />}
            </>
          ) : (
            <span className="ml-1.5 text-faint">{list.data?.pages[0]?.estimate && list.data.pages[0].estimate > threads.length ? `${threads.length} de unas ${list.data.pages[0].estimate}` : `${threads.length} conversaciones`}</span>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isLoading ? (
          <div className="space-y-px">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="space-y-1.5 border-b border-border-soft px-4 py-3">
                <Skeleton className="h-3.5 w-1/3" />
                <Skeleton className="h-3.5 w-4/5" />
              </div>
            ))}
          </div>
        ) : list.isError ? (
          <div className="p-6 text-center text-[13px] text-muted">
            <p>{list.error instanceof Error ? list.error.message : 'No se ha podido cargar el correo'}</p>
            <Button size="sm" className="mt-3" onClick={() => list.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : !threads.length ? (
          <EmptyState icon={<Inbox className="size-6" />} title={searching ? 'Nada coincide con la búsqueda' : 'No hay correos aquí'} className="py-16" />
        ) : (
          <>
            {threads.map((t) => (
              <ThreadRow
                key={t.id}
                t={t}
                me={me}
                active={t.id === active}
                selected={sel.has(t.id)}
                onSelect={(on) =>
                  setSel((s) => {
                    const n = new Set(s)
                    if (on) n.add(t.id)
                    else n.delete(t.id)
                    return n
                  })
                }
                onStar={() => actions.star([t.id], !t.starred)}
                onOpen={() => onOpen(t.id)}
                labels={t.labelIds.filter((l) => l !== folder && labelName.has(l) && userLabels.some((u) => u.id === l)).map((l) => ({ id: l, name: labelName.get(l)! }))}
              />
            ))}
            {list.hasNextPage && (
              <div className="p-3 text-center">
                <Button size="sm" variant="ghost" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                  Cargar más
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function IconBtn({ label, icon, onClick, active }: { label: string; icon: ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={onClick} className={cn('[&_svg]:size-4', active && 'text-warning')}>
      {icon}
    </Button>
  )
}

/* ───────────── Conversación ───────────── */

function ThreadView({ id, folder, me, labels, userLabels, onBack }: { id: string; folder: string; me: string | null; labels: GmailLabel[]; userLabels: GmailLabel[]; onBack: () => void }) {
  const t = useThread(id, true)
  const actions = useThreadActions()
  const compose = useCompose()
  const index = useContactIndex()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const markedRead = useRef(false)
  const msgs = t.data?.messages ?? []
  const labelIds = useMemo(() => [...new Set(msgs.flatMap((m) => m.labelIds))], [msgs])
  const labelName = useMemo(() => new Map(labels.map((l) => [l.id, l.name])), [labels])
  const last = msgs[msgs.length - 1]
  const related = useMemo(() => contactsIn(msgs.flatMap((m) => [m.from, ...m.to, ...m.cc]), index, me), [msgs, index, me])

  useEffect(() => {
    if (!t.data || markedRead.current) return
    markedRead.current = true
    const unread = t.data.messages.filter((m) => m.unread)
    setOpen(new Set([...unread.map((m) => m.id), t.data.messages[t.data.messages.length - 1]?.id].filter(Boolean) as string[]))
    if (unread.length) actions.read([id])
  }, [t.data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (t.isLoading)
    return (
      <div className="space-y-3 p-5">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  if (t.isError || !t.data)
    return (
      <div className="p-6 text-[13px] text-muted">
        <Button size="sm" variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack} className="mb-3 lg:hidden">
          Volver
        </Button>
        <p>{t.error instanceof Error ? t.error.message : 'No se ha podido abrir la conversación.'}</p>
      </div>
    )

  const subject = msgs[0]?.subject || '(sin asunto)'
  const inInbox = labelIds.includes('INBOX')
  const inTrash = labelIds.includes('TRASH')
  const starred = labelIds.includes('STARRED')
  const visibleLabels = labelIds.filter((l) => userLabels.some((u) => u.id === l))

  const reply = (m: ParsedMessage, kind: 'reply' | 'all' | 'forward') => {
    if (kind === 'forward') {
      compose({
        title: 'Reenviar',
        subject: replySubject(m.subject, 'forward'),
        reply: { threadId: id, quote: quoteBlock(m, 'forward') },
        forwardFrom: { messageId: m.id, attachments: m.attachments.filter((a) => !a.inline) },
      })
      return
    }
    const r = replyRecipients(m, me ?? '', kind === 'all')
    compose({
      title: kind === 'all' ? 'Responder a todos' : 'Responder',
      to: r.to,
      cc: r.cc,
      subject: replySubject(m.subject, 'reply'),
      reply: { threadId: id, inReplyTo: m.messageId, references: m.references, quote: quoteBlock(m, 'reply') },
    })
  }

  // Con muchos mensajes, los del medio se agrupan como en Gmail
  const collapsedMiddle = !showAll && msgs.length > 4 ? msgs.slice(1, -2).filter((m) => !open.has(m.id)) : []
  const shown = msgs.filter((m) => !collapsedMiddle.includes(m))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-border-soft px-3 py-2">
        <Button variant="ghost" size="icon-sm" aria-label="Volver" onClick={onBack} className="lg:hidden">
          <ArrowLeft className="size-4" />
        </Button>
        {inTrash ? (
          <IconBtn label="Sacar de la papelera" icon={<Undo2 />} onClick={() => actions.restore([id])} />
        ) : inInbox ? (
          <IconBtn
            label="Archivar"
            icon={<Archive />}
            onClick={() => {
              actions.archive([id])
              if (folder === 'INBOX') onBack()
            }}
          />
        ) : (
          <IconBtn label="Mover a Recibidos" icon={<FolderInput />} onClick={() => actions.toInbox([id])} />
        )}
        {!inTrash && (
          <IconBtn
            label="Papelera"
            icon={<Trash2 />}
            onClick={() => {
              actions.trash([id])
              onBack()
            }}
          />
        )}
        <IconBtn
          label="Marcar como no leído"
          icon={<MailIcon />}
          onClick={() => {
            actions.read([id], false)
            onBack()
          }}
        />
        <IconBtn label={starred ? 'Quitar estrella' : 'Destacar'} icon={<Star className={cn(starred && 'fill-current')} />} active={starred} onClick={() => actions.star([id], !starred)} />
        {userLabels.length > 0 && (
          <Pop
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label="Etiquetas" title="Etiquetas" className="[&_svg]:size-4">
                <Tag />
              </Button>
            }
            className="w-60 p-1"
          >
            <div className="max-h-72 overflow-y-auto">
              {userLabels.map((l) => {
                const on = labelIds.includes(l.id)
                return (
                  <label key={l.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-hover">
                    <input type="checkbox" checked={on} onChange={() => actions.label([id], l.id, !on)} className="size-4 accent-[var(--accent)]" />
                    <span className="truncate">{l.name}</span>
                  </label>
                )
              })}
            </div>
          </Pop>
        )}
        <span className="flex-1" />
        <Menu
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label="Más acciones">
              <MoreHorizontal className="size-4" />
            </Button>
          }
          items={[
            { label: 'Abrir en Gmail', icon: <ExternalLink />, onSelect: () => window.open(gmailWebUrl(id, me), '_blank', 'noopener') },
            ...(labelIds.includes('SPAM')
              ? [{ label: 'No es spam', icon: <Inbox />, onSelect: () => actions.toInbox([id]) }]
              : [
                  {
                    label: 'Marcar como spam',
                    icon: <AlertOctagon />,
                    onSelect: () => {
                      actions.spam([id])
                      onBack()
                    },
                  },
                ]),
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
        <h2 className="text-[19px] font-semibold leading-snug tracking-tight">{subject}</h2>
        {(visibleLabels.length > 0 || related.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {visibleLabels.map((l) => (
              <span key={l} className="inline-flex items-center gap-1 rounded bg-raised py-px pl-1.5 pr-0.5 text-[11px] text-muted">
                {labelName.get(l)}
                <button className="rounded p-px hover:bg-hover hover:text-text" aria-label={`Quitar etiqueta ${labelName.get(l)}`} onClick={() => actions.label([id], l, false)}>
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {related.map((c) => (
              <Link key={c.id} to={`/contactos/${c.id}`} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent hover:underline">
                <UserRound className="size-3" /> {c.name}
              </Link>
            ))}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {shown.map((m, i) => (
            <div key={m.id}>
              {i === 1 && collapsedMiddle.length > 0 && (
                <button onClick={() => setShowAll(true)} className="mb-3 flex w-full items-center gap-3 text-[12px] text-muted hover:text-text">
                  <span className="h-px flex-1 bg-border" />
                  <span className="rounded-full border border-border px-2.5 py-0.5">{collapsedMiddle.length} mensajes más</span>
                  <span className="h-px flex-1 bg-border" />
                </button>
              )}
              <MessageCard
                m={m}
                me={me}
                open={open.has(m.id)}
                onToggle={() =>
                  setOpen((s) => {
                    const n = new Set(s)
                    if (n.has(m.id)) n.delete(m.id)
                    else n.add(m.id)
                    return n
                  })
                }
                onReply={(k) => reply(m, k)}
                contacts={contactsIn([m.from, ...m.to, ...m.cc], index, me)}
              />
            </div>
          ))}
        </div>

        {last && (
          <div className="mt-5 flex flex-wrap gap-2 pb-2">
            <Button icon={<Reply className="size-4" />} onClick={() => reply(last, 'reply')}>
              Responder
            </Button>
            {last.to.length + last.cc.length > 1 && (
              <Button icon={<ReplyAll className="size-4" />} onClick={() => reply(last, 'all')}>
                Responder a todos
              </Button>
            )}
            <Button icon={<Forward className="size-4" />} onClick={() => reply(last, 'forward')}>
              Reenviar
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

function recipientsLine(m: ParsedMessage, me: string | null) {
  const name = (a: { name: string; email: string }) => (me && a.email.toLowerCase() === me.toLowerCase() ? 'mí' : displayName(a))
  const to = m.to.map(name).join(', ')
  const cc = m.cc.map(name).join(', ')
  return `para ${to || '(sin destinatario)'}${cc ? ` · cc ${cc}` : ''}`
}

function MessageCard({ m, me, open, onToggle, onReply, contacts }: { m: ParsedMessage; me: string | null; open: boolean; onToggle: () => void; onReply: (k: 'reply' | 'all' | 'forward') => void; contacts: Contact[] }) {
  const files = m.attachments.filter((a) => !a.inline || !(m.html ?? '').includes(`cid:${a.contentId}`))
  const fromMe = !!me && m.from?.email.toLowerCase() === me.toLowerCase()
  if (!open)
    return (
      <button onClick={onToggle} className="flex w-full items-center gap-3 rounded-tile border border-border-soft bg-panel px-3 py-2.5 text-left hover:bg-hover">
        <Avatar name={displayName(m.from)} size="sm" />
        <span className={cn('w-32 shrink-0 truncate text-[13px] sm:w-40', m.unread ? 'font-semibold' : 'font-medium')}>{fromMe ? 'Yo' : displayName(m.from)}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-faint">{m.snippet}</span>
        {files.length > 0 && <Badge dot={false}>{files.length}</Badge>}
        <span className="shrink-0 text-[12px] text-faint">{mailDate(m.date)}</span>
      </button>
    )
  return (
    <article className="rounded-tile border border-border-soft bg-panel p-3 md:p-4">
      <header className="flex items-start gap-3">
        <Avatar name={displayName(m.from)} />
        <button onClick={onToggle} className="min-w-0 flex-1 text-left">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{fromMe ? 'Yo' : displayName(m.from)}</span>
            {m.from && <span className="truncate text-[12px] text-faint">{m.from.email}</span>}
          </span>
          <span className="block truncate text-[12px] text-muted">{recipientsLine(m, me)}</span>
        </button>
        <span className="hidden shrink-0 text-[12px] text-faint sm:block">{mailDate(m.date, true)}</span>
        <div className="flex shrink-0">
          <IconBtn label="Responder" icon={<Reply />} onClick={() => onReply('reply')} />
          <Menu
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label="Más">
                <ChevronDown className="size-4" />
              </Button>
            }
            items={[
              { label: 'Responder a todos', icon: <ReplyAll />, onSelect: () => onReply('all') },
              { label: 'Reenviar', icon: <Forward />, onSelect: () => onReply('forward') },
            ]}
          />
        </div>
      </header>
      <p className="mt-1 pl-11 text-[12px] text-faint sm:hidden">{mailDate(m.date, true)}</p>
      <MailFrame msg={m} className="mt-3" />
      {files.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {files.map((a, i) => (
            <AttachmentCard key={`${a.attachmentId ?? a.filename}-${i}`} msg={m} a={a} contacts={contacts} />
          ))}
        </div>
      )}
    </article>
  )
}

/* ───────────── Adjuntos ───────────── */

function attIcon(a: Attachment) {
  if (a.mimeType.startsWith('image/')) return <ImageIcon className="size-4" />
  if (a.mimeType === 'application/pdf') return <FileText className="size-4" />
  return <FileIcon className="size-4" />
}

function AttachmentCard({ msg, a, contacts }: { msg: ParsedMessage; a: Attachment; contacts: Contact[] }) {
  const nav = useNavigate()
  const { upload } = useFileActions()
  const [busy, setBusy] = useState(false)
  const date = msg.date ? new Date(msg.date).toISOString().slice(0, 10) : undefined
  const usable = a.mimeType === 'application/pdf' || a.mimeType.startsWith('image/')
  const client = contacts.find((c) => c.kind !== 'supplier') ?? contacts[0]
  const supplier = contacts.find((c) => c.kind !== 'client') ?? contacts[0]

  async function withFile<T>(fn: (f: File) => Promise<T> | T) {
    setBusy(true)
    try {
      return await fn(await attachmentFile(msg.id, a))
    } catch (e) {
      toast.error('No se ha podido descargar el adjunto', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  const open = () =>
    withFile((f) => {
      const url = URL.createObjectURL(f)
      if (usable) window.open(url, '_blank', 'noopener')
      else {
        const link = document.createElement('a')
        link.href = url
        link.download = a.filename
        link.click()
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    })

  const items = [
    {
      label: 'Descargar',
      icon: <Download />,
      onSelect: () =>
        withFile((f) => {
          const url = URL.createObjectURL(f)
          const link = document.createElement('a')
          link.href = url
          link.download = a.filename
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 60_000)
        }),
    },
    ...contacts.map((c) => ({
      label: `Guardar en la ficha de ${c.name}`,
      icon: <UserRound />,
      onSelect: () => withFile((f) => upload(f, { entity_type: 'contact', entity_id: c.id, kind: 'other', notes: `Correo: ${msg.subject}`.slice(0, 200) })),
    })),
    ...(usable
      ? [
          {
            label: 'Crear gasto con este archivo',
            icon: <Receipt />,
            onSelect: () =>
              withFile((f) => {
                handFiles({ files: [f], concept: msg.subject, date })
                nav(`/gastos?nuevo=1&correo=1${supplier ? `&proveedor=${supplier.id}` : ''}`)
              }),
          },
          {
            label: 'Crear ingreso con este archivo',
            icon: <Banknote />,
            onSelect: () =>
              withFile((f) => {
                handFiles({ files: [f], concept: msg.subject, date })
                nav(`/ventas/nuevo?tipo=royalty&correo=1${client ? `&cliente=${client.id}` : ''}`)
              }),
          },
        ]
      : []),
  ]

  return (
    <div className="flex items-center gap-2.5 rounded-md border border-border-soft bg-raised/60 py-1.5 pl-2.5 pr-1">
      <span className="text-faint">{busy ? <Loader2 className="size-4 animate-spin" /> : attIcon(a)}</span>
      <button onClick={open} className="min-w-0 flex-1 text-left" title={`Abrir ${a.filename}`}>
        <span className="block truncate text-[13px] font-medium">{a.filename}</span>
        <span className="block text-[11px] text-faint">{fmtBytes(a.size)}</span>
      </button>
      <Menu
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Opciones de ${a.filename}`}>
            <MoreHorizontal className="size-4" />
          </Button>
        }
        items={items}
      />
    </div>
  )
}
