import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Dialog, Popover } from 'radix-ui'
import {
  AlertOctagon,
  Archive,
  ArrowLeft,
  Banknote,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  EllipsisVertical,
  ExternalLink,
  File as FileIcon,
  FileText,
  FolderInput,
  Forward,
  Image as ImageIcon,
  Inbox,
  Info,
  Keyboard,
  Loader2,
  LogOut,
  Mail as MailIcon,
  MailOpen,
  Mails,
  Menu as MenuIcon,
  Paperclip,
  Pencil,
  Receipt,
  Reply,
  ReplyAll,
  RotateCw,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Star,
  Tag,
  Trash2,
  Undo2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { useGmailConnect, useGmailReady, useInboxUnread, useLabels, useThread, useThreadActions, useThreadList } from '@/hooks/useGmail'
import { attachmentFile, gmailWebUrl, type GmailLabel, type ThreadSummary } from '@/lib/gmail/api'
import { displayName, quoteBlock, replyRecipients, replySubject, type Address, type Attachment, type ParsedMessage } from '@/lib/gmail/mime'
import { handFiles } from '@/lib/gmail/handoff'
import { cn } from '@/lib/format'
import type { Contact } from '@/lib/types'
import { Card, PageHeader } from '@/components/ui'
import { Modal, useConfirm } from '@/components/ui/overlay'
import { useFileActions } from '@/components/files'
import { useCompose } from '@/components/mail/Compose'
import { GmailConnectPanel } from '@/components/mail/GmailSetup'
import { MailFrame } from '@/components/mail/MailFrame'
import { GmAvatar, GmIcon, GmMenu, GmPill, GmPop, gmLongDate, useDesktop, useLocalFlag, type GmMenuItem } from '@/components/mail/gm'
import { contactsIn, fmtBytes, mailDate, peopleLabel, useContactIndex } from '@/components/mail/parts'

/* ───────────── Carpetas, pestañas y utilidades ───────────── */

interface Folder {
  id: string
  label: string
  icon: ReactNode
  /** Solo se ve al pulsar «Más», como en Gmail. */
  more?: boolean
}

const FOLDERS: Folder[] = [
  { id: 'INBOX', label: 'Recibidos', icon: <Inbox /> },
  { id: 'STARRED', label: 'Destacados', icon: <Star /> },
  { id: 'SENT', label: 'Enviados', icon: <Send /> },
  { id: 'DRAFT', label: 'Borradores', icon: <FileIcon /> },
  { id: 'IMPORTANT', label: 'Importantes', icon: <Bookmark />, more: true },
  { id: 'ALL', label: 'Todos', icon: <Mails />, more: true },
  { id: 'SPAM', label: 'Spam', icon: <AlertOctagon />, more: true },
  { id: 'TRASH', label: 'Papelera', icon: <Trash2 />, more: true },
]

const TABS = [
  { id: 'primary', label: 'Principal', icon: <Inbox />, color: 'var(--gm-tab-primary)' },
  { id: 'promotions', label: 'Promociones', icon: <Tag />, color: 'var(--gm-tab-promotions)' },
  { id: 'social', label: 'Social', icon: <Users />, color: 'var(--gm-tab-social)' },
  { id: 'updates', label: 'Notificaciones', icon: <Info />, color: 'var(--gm-tab-updates)' },
]

/** Filtros rápidos que aparecen al buscar (como las fichas de Gmail). */
const SEARCH_CHIPS = [
  { token: 'has:attachment', label: 'Tiene archivo adjunto' },
  { token: 'newer_than:7d', label: 'Últimos 7 días' },
  { token: 'is:unread', label: 'No leídos' },
  { token: 'is:starred', label: 'Destacados' },
]

const PAGE = 50
const EMPTY = new Set<string>()
type ReplyKind = 'reply' | 'all' | 'forward'

/** Lo que se ve en cada carpeta después de un cambio hecho aquí (sin esperar a Gmail). */
function inFolder(t: ThreadSummary, folder: string, searching: boolean) {
  const l = new Set(t.labelIds)
  if (folder === 'TRASH') return l.has('TRASH')
  if (folder === 'SPAM') return l.has('SPAM')
  if (l.has('TRASH') || l.has('SPAM')) return false
  if (searching || folder === 'ALL') return true
  return l.has(folder)
}

const shortLabel = (name: string) => name.split('/').pop() || name
const labelDepth = (name: string) => name.split('/').length - 1
const fmtInt = (n: number) => n.toLocaleString('es-ES')

function hasToken(q: string, token: string) {
  return q.split(/\s+/).includes(token)
}
function toggleToken(q: string, token: string) {
  const parts = q.split(/\s+/).filter(Boolean)
  return (parts.includes(token) ? parts.filter((p) => p !== token) : [...parts, token]).join(' ')
}

/** Si la tecla viene de un campo de texto o hay una ventana encima, los atajos no actúan. */
function typingOrDialog(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null
  if (el?.closest('input, textarea, select, [contenteditable="true"], [role="menu"], [data-gm-compose]')) return true
  return !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
}

/* ───────────── Página ───────────── */

export default function MailPage() {
  const { ready, status, loading } = useGmailReady()
  if (loading)
    return (
      <div className="gm -mx-[1rem] -my-[1.5rem] flex h-[calc(100dvh-3.5rem)] items-center justify-center bg-[var(--gm-bg)] md:-mx-[2rem] md:-my-[2rem]">
        <Loader2 className="size-6 animate-spin text-[var(--gm-text-3)]" aria-label="Cargando el correo" />
      </div>
    )
  if (!ready)
    return (
      <div>
        <PageHeader title="Correo" subtitle="Tu Gmail dentro de la app" icon={<MailIcon />} tone="info" />
        <Card className="mx-auto max-w-3xl p-6">
          <GmailConnectPanel status={status} />
        </Card>
      </div>
    )
  return <GmailApp me={status?.email ?? null} />
}

function GmailApp({ me }: { me: string | null }) {
  const desktop = useDesktop()
  const [params, setParams] = useSearchParams()
  const folder = params.get('c') ?? 'INBOX'
  const q = params.get('q') ?? ''
  const searching = !!q
  const tabs = !searching && folder === 'INBOX'
  const cat = tabs ? (params.get('cat') ?? 'primary') : ''
  const threadId = params.get('t')
  const compose = useCompose()
  const actions = useThreadActions()
  const qc = useQueryClient()
  const unread = useInboxUnread(true)
  const labelsQ = useLabels(true)
  const userLabels = useMemo(
    () => (labelsQ.data ?? []).filter((l) => l.type === 'user' && l.labelListVisibility !== 'labelHide').sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [labelsQ.data],
  )
  const labelById = useMemo(() => new Map((labelsQ.data ?? []).map((l) => [l.id, l])), [labelsQ.data])

  const query = [q, cat ? `category:${cat}` : ''].filter(Boolean).join(' ')
  const list = useThreadList({ label: searching ? null : folder, q: query, enabled: true, max: PAGE })
  const listKey = `${folder}|${q}|${cat}`
  const [pageAt, setPageAt] = useState({ key: listKey, i: 0 })
  const pages = list.data?.pages
  const pageIdx = pageAt.key === listKey ? Math.min(pageAt.i, Math.max(0, (pages?.length ?? 1) - 1)) : 0

  // En el ordenador se ve una página de 50 (como Gmail); en el móvil, todo lo cargado seguido.
  const threads = useMemo(() => {
    const all = pages ?? []
    const src = desktop ? (all[pageIdx]?.threads ?? []) : all.flatMap((p) => p.threads)
    const seen = new Set<string>()
    return src.filter((t) => !seen.has(t.id) && !!seen.add(t.id) && inFolder(t, folder, searching))
  }, [pages, pageIdx, desktop, folder, searching])

  const selKey = `${listKey}|${desktop ? pageIdx : 'm'}`
  const [selAt, setSelAt] = useState<{ key: string; ids: Set<string> }>({ key: selKey, ids: EMPTY })
  const sel = selAt.key === selKey ? selAt.ids : EMPTY
  const setSel = (ids: Set<string>) => setSelAt({ key: selKey, ids })
  const selected = threads.filter((t) => sel.has(t.id))

  const estimate = pages?.[0]?.estimate ?? 0
  const start = desktop ? pageIdx * PAGE : 0
  const pageLen = desktop ? (pages?.[pageIdx]?.threads.length ?? 0) : threads.length
  const canNext = !!pages && (pageIdx + 1 < pages.length || !!list.hasNextPage)
  const range = pageLen ? `${fmtInt(start + 1)}–${fmtInt(start + pageLen)} de ${estimate > start + pageLen ? fmtInt(estimate) : canNext ? 'muchas' : fmtInt(start + pageLen)}` : ''

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k))
    setParams(next)
  }
  const goFolder = (c: string, category?: string) => set({ c: c === 'INBOX' ? null : c, q: null, cat: category && category !== 'primary' ? category : null, t: null })
  const search = (v: string) => set({ q: v.trim() || null, t: null })

  // Volver del correo a la lista en el móvil deja la lista donde estaba
  const scrollY = useRef(0)
  const open = (id: string) => {
    if (!desktop) scrollY.current = window.scrollY
    set({ t: id })
  }
  const back = () => set({ t: null })
  useEffect(() => {
    if (desktop) return
    if (threadId) window.scrollTo(0, 0)
    else requestAnimationFrame(() => window.scrollTo(0, scrollY.current))
  }, [threadId, desktop])

  const nextPage = async () => {
    if (!pages) return
    if (pageIdx + 1 >= pages.length) {
      if (!list.hasNextPage) return
      await list.fetchNextPage()
    }
    setPageAt({ key: listKey, i: pageIdx + 1 })
  }
  const prevPage = () => setPageAt({ key: listKey, i: Math.max(0, pageIdx - 1) })
  const refresh = () => {
    list.refetch()
    qc.invalidateQueries({ queryKey: ['gmail', 'unread'] })
    qc.invalidateQueries({ queryKey: ['gmail', 'labels'] })
  }

  const ids = threads.map((t) => t.id)
  const at = threadId ? ids.indexOf(threadId) : -1
  const pos = at >= 0 ? { label: `${fmtInt(start + at + 1)} de ${fmtInt(Math.max(estimate, start + ids.length))}`, newer: ids[at - 1], older: ids[at + 1] } : null

  // Atajos de teclado de Gmail
  const [keysOpen, setKeysOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const replyRef = useRef<((k: ReplyKind) => void) | null>(null)
  const keyState = useRef({ threadId, pos, selected, desktop })
  keyState.current = { threadId, pos, selected, desktop }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typingOrDialog(e)) return
      const s = keyState.current
      const targets = s.threadId ? [s.threadId] : s.selected.map((t) => t.id)
      const run = (fn: () => void) => {
        e.preventDefault()
        fn()
      }
      switch (e.key) {
        case 'c':
          return run(() => compose({}))
        case '/':
          return run(() => searchRef.current?.focus())
        case '?':
          return run(() => setKeysOpen(true))
        case 'u':
          if (s.threadId) run(back)
          return
        case 'j':
          if (s.pos?.older) run(() => set({ t: s.pos!.older! }))
          return
        case 'k':
          if (s.pos?.newer) run(() => set({ t: s.pos!.newer! }))
          return
        case 'e':
          if (targets.length)
            run(() => {
              actions.archive(targets)
              if (s.threadId) back()
            })
          return
        case '#':
          if (targets.length)
            run(() => {
              actions.trash(targets)
              if (s.threadId) back()
            })
          return
        case 'I':
          if (targets.length) run(() => actions.read(targets, true))
          return
        case 'U':
          if (targets.length)
            run(() => {
              actions.read(targets, false)
              if (s.threadId) back()
            })
          return
        case 'r':
        case 'a':
        case 'f':
          if (s.threadId && replyRef.current) run(() => replyRef.current!(e.key === 'r' ? 'reply' : e.key === 'a' ? 'all' : 'forward'))
          return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // se vuelve a enganchar en cada render para usar los valores actuales

  const [navOpen, setNavOpen] = useLocalFlag('gm-nav-open', true)
  const [drawer, setDrawer] = useState(false)

  const listProps: ListProps = {
    me,
    folder,
    q,
    cat,
    tabs,
    searching,
    threads,
    loading: list.isLoading,
    error: list.isError ? (list.error instanceof Error ? list.error.message : 'No se ha podido cargar el correo') : null,
    refetching: list.isFetching && !list.isLoading,
    onRetry: () => list.refetch(),
    sel,
    setSel,
    selected,
    userLabels,
    labelById,
    onOpen: open,
    onCat: (c) => set({ cat: c === 'primary' ? null : c, t: null }),
    onSearch: search,
  }

  const thread = threadId && (
    <ThreadView
      key={threadId}
      id={threadId}
      folder={folder}
      me={me}
      desktop={desktop}
      userLabels={userLabels}
      labelById={labelById}
      pos={pos}
      onGo={(id) => set({ t: id })}
      onBack={back}
      replyRef={replyRef}
    />
  )

  const navProps = {
    folder: searching ? '' : folder,
    cat,
    labels: userLabels,
    unread: unread.data ?? 0,
    onPick: (c: string, category?: string) => {
      goFolder(c, category)
      setDrawer(false)
    },
    onCompose: () => {
      compose({})
      setDrawer(false)
    },
  }

  const keysModal = <ShortcutsModal open={keysOpen} onOpenChange={setKeysOpen} />

  if (!desktop)
    return (
      <div className="gm -mx-[1rem] -my-[1.5rem] min-h-[calc(100dvh-3.5rem)] bg-[var(--gm-surface)] md:-mx-[2rem] md:-my-[2rem]">
        {thread}
        <div className={cn(threadId && 'hidden')}>
          <MobileList {...listProps} onMenu={() => setDrawer(true)} hasMore={!!list.hasNextPage} loadingMore={list.isFetchingNextPage} onMore={() => list.fetchNextPage()} searchRef={searchRef} />
        </div>
        {!threadId && (
          <button
            onClick={() => compose({})}
            className="gm-sans fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-30 flex h-14 items-center gap-3 rounded-2xl bg-[var(--gm-compose-bg)] pl-4 pr-5 text-[14px] font-medium text-[var(--gm-compose-text)] shadow-[var(--gm-elev)]"
          >
            <Pencil className="size-6" strokeWidth={1.75} />
            Redactar
          </button>
        )}
        <Dialog.Root open={drawer} onOpenChange={setDrawer}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-[var(--gm-scrim)] anim-fade" />
            <Dialog.Content aria-describedby={undefined} className="gm gm-drawer fixed inset-y-0 left-0 z-40 flex w-[min(320px,86vw)] flex-col overflow-y-auto bg-[var(--gm-surface)] pb-4 pt-[max(0.75rem,env(safe-area-inset-top))] shadow-[var(--gm-elev)] focus:outline-none">
              <Dialog.Title className="gm-sans px-5 pb-3 pt-2 text-[20px] text-[var(--gm-text-2)]">Correo</Dialog.Title>
              <Nav {...navProps} mobile />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        {keysModal}
      </div>
    )

  return (
    <div className="gm -mx-[1rem] -my-[1.5rem] flex h-[calc(100dvh-3.5rem)] min-h-[520px] flex-col bg-[var(--gm-bg)] md:-mx-[2rem] md:-my-[2rem]">
      <TopBar me={me} q={q} onSearch={search} onMenu={() => setNavOpen(!navOpen)} searchRef={searchRef} onKeys={() => setKeysOpen(true)} onRefresh={refresh} />
      <div className="flex min-h-0 flex-1">
        <Nav {...navProps} collapsed={!navOpen} />
        <section className="mb-4 mr-4 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[var(--gm-surface)]">
          {thread}
          <div className={cn('flex min-h-0 flex-1 flex-col', threadId && 'hidden')}>
            <DesktopList {...listProps} range={range} canPrev={pageIdx > 0} canNext={canNext} onPrev={prevPage} onNext={nextPage} onRefresh={refresh} />
          </div>
        </section>
      </div>
      {keysModal}
    </div>
  )
}

/* ───────────── Barra superior y búsqueda ───────────── */

function TopBar({ me, q, onSearch, onMenu, searchRef, onKeys, onRefresh }: { me: string | null; q: string; onSearch: (q: string) => void; onMenu: () => void; searchRef: RefObject<HTMLInputElement | null>; onKeys: () => void; onRefresh: () => void }) {
  const { disconnect } = useGmailConnect()
  const confirm = useConfirm()
  const gmailHome = `https://mail.google.com/mail/${me ? `?authuser=${encodeURIComponent(me)}` : ''}`
  const leave = async () => {
    if (await confirm({ title: '¿Desconectar Gmail?', description: 'La app dejará de ver tu correo hasta que vuelvas a conectarlo. Tu correo no se toca.', confirmLabel: 'Desconectar', danger: true })) disconnect()
  }
  return (
    <header className="flex h-16 shrink-0 items-center gap-1 pl-2 pr-4">
      <GmIcon label="Menú principal" onClick={onMenu} className="ml-1 size-12">
        <MenuIcon />
      </GmIcon>
      <div className="mr-2 flex w-[196px] shrink-0 items-center gap-2 pl-1 max-xl:w-[150px]">
        <MailIcon className="size-7 text-[var(--gm-primary)]" strokeWidth={1.75} aria-hidden />
        <span className="gm-sans text-[22px] text-[var(--gm-text-2)]">Correo</span>
      </div>
      <SearchBox q={q} onSearch={onSearch} inputRef={searchRef} />
      <span className="min-w-4 flex-1 basis-0" />
      <GmMenu
        trigger={
          <GmIcon label="Configuración">
            <Settings />
          </GmIcon>
        }
        items={[
          { label: 'Actualizar', icon: <RotateCw />, onSelect: onRefresh },
          { label: 'Atajos de teclado', icon: <Keyboard />, onSelect: onKeys },
          { label: 'Abrir Gmail', icon: <ExternalLink />, onSelect: () => window.open(gmailHome, '_blank', 'noopener') },
          { separator: true },
          { label: 'Desconectar Gmail', icon: <LogOut />, danger: true, onSelect: leave },
        ]}
      />
      <GmPop
        align="end"
        className="w-[320px] p-5 text-center"
        trigger={
          <button className="ml-2 rounded-full p-1 hover:bg-[var(--gm-hover)]" aria-label={`Cuenta de Gmail${me ? `: ${me}` : ''}`} title={me ?? 'Cuenta de Gmail'}>
            <GmAvatar name={me ?? '?'} size={32} />
          </button>
        }
      >
        <p className="truncate text-[14px] font-medium">{me}</p>
        <GmAvatar name={me ?? '?'} size={72} className="mx-auto my-4" />
        <div className="flex justify-center gap-2">
          <GmPill icon={<ExternalLink />} onClick={() => window.open(gmailHome, '_blank', 'noopener')}>
            Abrir Gmail
          </GmPill>
          <GmPill icon={<LogOut />} onClick={leave}>
            Desconectar
          </GmPill>
        </div>
      </GmPop>
    </header>
  )
}

function SearchBox({ q, onSearch, inputRef }: { q: string; onSearch: (q: string) => void; inputRef: RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState(q)
  const [adv, setAdv] = useState(false)
  useEffect(() => {
    setText(q)
  }, [q])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(text)
    inputRef.current?.blur()
  }
  // El panel de búsqueda avanzada sale debajo del buscador y con su mismo ancho, como en Gmail
  return (
    <Popover.Root open={adv} onOpenChange={setAdv}>
      <Popover.Anchor asChild>
        <form
          onSubmit={submit}
          role="search"
          className={cn(
            'flex h-12 min-w-0 max-w-[720px] flex-[100_1_720px] items-center rounded-full bg-[var(--gm-search)] pl-1 pr-1 transition-[background-color,box-shadow] focus-within:bg-[var(--gm-search-focus)] focus-within:shadow-[var(--gm-elev)]',
            adv && 'rounded-b-none bg-[var(--gm-search-focus)] shadow-[var(--gm-elev)]',
          )}
        >
          <GmIcon label="Buscar" type="submit">
            <Search />
          </GmIcon>
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.currentTarget.blur()
                setText(q)
              }
            }}
            placeholder="Buscar en el correo"
            aria-label="Buscar en el correo"
            enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent px-1 text-[16px] text-[var(--gm-text)] outline-none placeholder:text-[var(--gm-text-2)]"
          />
          {(text || q) && (
            <GmIcon
              label="Borrar búsqueda"
              onClick={() => {
                setText('')
                if (q) onSearch('')
              }}
            >
              <X />
            </GmIcon>
          )}
          <Popover.Trigger asChild>
            <GmIcon label="Mostrar opciones de búsqueda">
              <SlidersHorizontal />
            </GmIcon>
          </Popover.Trigger>
        </form>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={0}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            ;(e.currentTarget as HTMLElement | null)?.querySelector('input')?.focus()
          }}
          className="gm z-50 rounded-b-2xl bg-[var(--gm-search-focus)] shadow-[var(--gm-elev)] [clip-path:inset(0_-12px_-12px_-12px)]"
          style={{ width: 'max(var(--radix-popper-anchor-width), 560px)' }}
        >
          <AdvancedSearch
            onSearch={(v) => {
              setAdv(false)
              onSearch(v)
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function AdvancedSearch({ onSearch }: { onSearch: (q: string) => void }) {
  const [f, setF] = useState({ from: '', to: '', subject: '', has: '', not: '', after: '', before: '', att: false })
  const field = (k: 'from' | 'to' | 'subject' | 'has' | 'not', label: string) => (
    <label className="flex items-end gap-4">
      <span className="w-36 shrink-0 pb-1.5 text-[14px] text-[var(--gm-text-2)]">{label}</span>
      <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="min-w-0 flex-1 border-b border-[var(--gm-outline)] bg-transparent py-1 text-[14px] outline-none focus:border-b-2 focus:border-[var(--gm-primary)]" />
    </label>
  )
  const go = (e: FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const wrap = (v: string) => (/\s/.test(v.trim()) ? `(${v.trim()})` : v.trim())
    const parts = [
      f.from && `from:${wrap(f.from)}`,
      f.to && `to:${wrap(f.to)}`,
      f.subject && `subject:${wrap(f.subject)}`,
      f.has.trim(),
      f.not.trim() && `-{${f.not.trim()}}`,
      f.att && 'has:attachment',
      f.after && `after:${f.after.replace(/-/g, '/')}`,
      f.before && `before:${f.before.replace(/-/g, '/')}`,
    ].filter(Boolean)
    if (parts.length) onSearch(parts.join(' '))
  }
  return (
    <form onSubmit={go} className="space-y-4 px-6 pb-5 pt-6">
      {field('from', 'De')}
      {field('to', 'Para')}
      {field('subject', 'Asunto')}
      {field('has', 'Contiene las palabras')}
      {field('not', 'No contiene')}
      <div className="flex items-end gap-4">
        <span className="w-36 shrink-0 pb-1.5 text-[14px] text-[var(--gm-text-2)]">Fecha</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-x-6 gap-y-3">
          <label className="flex items-center gap-2 text-[13px] text-[var(--gm-text-2)]">
            después del
            <input type="date" value={f.after} onChange={(e) => setF({ ...f, after: e.target.value })} className="border-b border-[var(--gm-outline)] bg-transparent py-1 text-[14px] text-[var(--gm-text)] outline-none" />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-[var(--gm-text-2)]">
            antes del
            <input type="date" value={f.before} onChange={(e) => setF({ ...f, before: e.target.value })} className="border-b border-[var(--gm-outline)] bg-transparent py-1 text-[14px] text-[var(--gm-text)] outline-none" />
          </label>
        </div>
      </div>
      <label className="flex items-center gap-3 pt-1 text-[14px]">
        <input type="checkbox" className="gm-check" checked={f.att} onChange={(e) => setF({ ...f, att: e.target.checked })} />
        Tiene archivos adjuntos
      </label>
      <div className="flex justify-end pt-2">
        <GmPill primary type="submit">
          Buscar
        </GmPill>
      </div>
    </form>
  )
}

/* ───────────── Menú lateral ───────────── */

function Nav({
  folder,
  cat,
  labels,
  unread,
  collapsed,
  mobile,
  onPick,
  onCompose,
}: {
  folder: string
  cat: string
  labels: GmailLabel[]
  unread: number
  collapsed?: boolean
  mobile?: boolean
  onPick: (c: string, category?: string) => void
  onCompose: () => void
}) {
  const [more, setMore] = useLocalFlag('gm-nav-more', false)
  const item = (key: string, label: string, icon: ReactNode, active: boolean, onClick: () => void, count?: number, indent = 0) => (
    <button
      key={key}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={cn(
        'relative flex h-8 shrink-0 items-center text-[14px] transition-colors [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]',
        collapsed ? 'mx-auto w-14 justify-center rounded-full' : 'mr-4 gap-[18px] rounded-r-full pr-3',
        active ? 'bg-[var(--gm-nav-active)] font-bold text-[var(--gm-nav-active-text)]' : 'text-[var(--gm-text)] hover:bg-[var(--gm-hover)]',
        !active && !!count && 'font-bold',
      )}
      style={collapsed ? undefined : { paddingLeft: 26 + indent * 12 }}
    >
      {icon}
      {!collapsed && <span className="min-w-0 flex-1 truncate text-left">{label}</span>}
      {!!count &&
        (collapsed ? (
          <span className="absolute right-1.5 top-0 min-w-4 rounded-full bg-[var(--gm-danger)] px-1 text-center text-[10px] font-bold leading-4 text-white">{count > 99 ? '99+' : count}</span>
        ) : (
          <span className="text-[12px] tabular-nums">{fmtInt(count)}</span>
        ))}
    </button>
  )

  const shown = FOLDERS.filter((f) => (mobile ? f.id !== 'INBOX' : true) && (!f.more || more || f.id === folder || mobile))
  return (
    <nav aria-label="Carpetas de correo" className={cn('flex shrink-0 flex-col', !mobile && 'gm-scroll overflow-y-auto pb-4', !mobile && (collapsed ? 'w-[72px]' : 'w-[256px]'))}>
      {!mobile && (
        <button
          onClick={onCompose}
          className={cn(
            'gm-sans mb-4 ml-2 mt-2 flex h-14 shrink-0 items-center rounded-2xl bg-[var(--gm-compose-bg)] text-[14px] font-medium text-[var(--gm-compose-text)] transition-shadow hover:shadow-[var(--gm-elev)]',
            collapsed ? 'w-14 justify-center' : 'gap-3 self-start pl-4 pr-6',
          )}
          title={collapsed ? 'Redactar' : undefined}
          aria-label="Redactar"
        >
          <Pencil className="size-6" strokeWidth={1.75} />
          {!collapsed && 'Redactar'}
        </button>
      )}
      {mobile && TABS.map((t) => item(`tab-${t.id}`, t.label, t.icon, folder === 'INBOX' && cat === t.id, () => onPick('INBOX', t.id), t.id === 'primary' ? unread : undefined))}
      {mobile && <div className="my-2 ml-[26px] mr-4 h-px bg-[var(--gm-divider)]" />}
      {shown.map((f) => item(f.id, f.label, f.icon, folder === f.id, () => onPick(f.id), f.id === 'INBOX' ? unread : undefined))}
      {!mobile && (
        <button
          onClick={() => setMore(!more)}
          title={collapsed ? (more ? 'Menos' : 'Más') : undefined}
          aria-label={collapsed ? (more ? 'Menos' : 'Más') : undefined}
          aria-expanded={more}
          className={cn('flex h-8 shrink-0 items-center text-[14px] text-[var(--gm-text)] hover:bg-[var(--gm-hover)] [&_svg]:size-5', collapsed ? 'mx-auto w-14 justify-center rounded-full' : 'mr-4 gap-[18px] rounded-r-full pl-[26px]')}
        >
          <ChevronDown className={cn('transition-transform', more && 'rotate-180')} strokeWidth={1.75} />
          {!collapsed && (more ? 'Menos' : 'Más')}
        </button>
      )}
      {labels.length > 0 &&
        (collapsed ? (
          <div className="mx-auto my-3 h-px w-8 bg-[var(--gm-divider)]" />
        ) : (
          <div className="gm-sans mt-4 flex h-10 shrink-0 items-center pl-[26px] pr-4 text-[16px] font-medium">Etiquetas</div>
        ))}
      {labels.map((l) =>
        item(
          l.id,
          shortLabel(l.name),
          <Tag style={l.color?.backgroundColor ? { color: l.color.backgroundColor, fill: l.color.backgroundColor } : undefined} />,
          folder === l.id,
          () => onPick(l.id),
          undefined,
          labelDepth(l.name),
        ),
      )}
    </nav>
  )
}

/* ───────────── Lista de conversaciones ───────────── */

interface ListProps {
  me: string | null
  folder: string
  q: string
  cat: string
  tabs: boolean
  searching: boolean
  threads: ThreadSummary[]
  loading: boolean
  error: string | null
  refetching: boolean
  onRetry: () => void
  sel: Set<string>
  setSel: (ids: Set<string>) => void
  selected: ThreadSummary[]
  userLabels: GmailLabel[]
  labelById: Map<string, GmailLabel>
  onOpen: (id: string) => void
  onCat: (c: string) => void
  onSearch: (q: string) => void
}

function folderName(folder: string, labelById: Map<string, GmailLabel>) {
  return FOLDERS.find((f) => f.id === folder)?.label ?? shortLabel(labelById.get(folder)?.name ?? 'esta carpeta')
}

function emptyText(p: Pick<ListProps, 'searching' | 'tabs' | 'cat' | 'folder' | 'labelById'>) {
  if (p.searching) return 'No hay mensajes que coincidan con tu búsqueda.'
  if (p.tabs) return `No hay conversaciones en ${TABS.find((t) => t.id === p.cat)?.label ?? 'Recibidos'}.`
  return `No hay conversaciones en ${folderName(p.folder, p.labelById)}.`
}

/** Etiquetas que se ven en una fila (sin repetir la carpeta en la que estás). */
function rowChips(t: ThreadSummary, p: Pick<ListProps, 'folder' | 'searching' | 'userLabels' | 'labelById'>) {
  const out: { id: string; name: string; color?: GmailLabel['color'] }[] = []
  if ((p.searching || ['ALL', 'STARRED', 'IMPORTANT'].includes(p.folder) || p.userLabels.some((l) => l.id === p.folder)) && t.labelIds.includes('INBOX')) out.push({ id: 'INBOX', name: 'Recibidos' })
  for (const id of t.labelIds) {
    const l = p.labelById.get(id)
    if (id !== p.folder && l && p.userLabels.includes(l)) out.push({ id, name: shortLabel(l.name), color: l.color })
  }
  return out
}

/** Negro o blanco según lo claro que sea el color de fondo de la etiqueta. */
function inkFor(bg: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(bg.trim())
  if (!m) return '#fff'
  const n = parseInt(m[1], 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1f1f1f' : '#fff'
}

function LabelChip({ name, color, onRemove }: { name: string; color?: GmailLabel['color']; onRemove?: () => void }) {
  const bg = color?.backgroundColor
  return (
    <span
      className="group/chip inline-flex h-5 max-w-[160px] shrink-0 items-center rounded px-1 align-middle text-[12px] font-normal leading-none"
      style={{ background: bg ?? 'var(--gm-chip)', color: color?.textColor ?? (bg ? inkFor(bg) : 'var(--gm-chip-text)') }}
    >
      <span className="truncate">{name}</span>
      {onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          className="-mr-0.5 ml-0.5 hidden rounded-sm p-px hover:bg-black/10 group-hover/chip:inline-flex"
          aria-label={`Quitar la etiqueta ${name}`}
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  )
}

/** Casilla con menú «Todos / Ninguno / Leídos…» como la de Gmail. */
function SelectAll({ threads, sel, setSel }: { threads: ThreadSummary[]; sel: Set<string>; setSel: (s: Set<string>) => void }) {
  const n = threads.filter((t) => sel.has(t.id)).length
  const all = threads.length > 0 && n === threads.length
  const pick = (fn: (t: ThreadSummary) => boolean) => setSel(new Set(threads.filter(fn).map((t) => t.id)))
  return (
    <span className="flex items-center rounded hover:bg-[var(--gm-hover)]">
      <label className="flex h-10 w-8 cursor-pointer items-center justify-end">
        <input
          type="checkbox"
          className="gm-check"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = n > 0 && !all
          }}
          onChange={() => setSel(n ? new Set() : new Set(threads.map((t) => t.id)))}
          aria-label="Seleccionar"
        />
      </label>
      <GmMenu
        align="start"
        trigger={
          <button className="flex h-10 w-5 items-center justify-center text-[var(--gm-icon)]" aria-label="Opciones de selección">
            <ChevronDown className="size-3.5" />
          </button>
        }
        items={[
          { label: 'Todos', onSelect: () => pick(() => true) },
          { label: 'Ninguno', onSelect: () => pick(() => false) },
          { label: 'Leídos', onSelect: () => pick((t) => !t.unread) },
          { label: 'No leídos', onSelect: () => pick((t) => t.unread) },
          { label: 'Destacados', onSelect: () => pick((t) => t.starred) },
          { label: 'Sin destacar', onSelect: () => pick((t) => !t.starred) },
        ]}
      />
    </span>
  )
}

/** Selector de etiquetas con casillas (marcada, sin marcar o a medias). */
function LabelPicker({ labels, threads, trigger }: { labels: GmailLabel[]; threads: { id: string; labelIds: string[] }[]; trigger: ReactNode }) {
  const actions = useThreadActions()
  const ids = threads.map((t) => t.id)
  // Lo marcado aquí se ve al momento, sin esperar a que se actualice la lista
  const [over, setOver] = useState<Record<string, boolean>>({})
  return (
    <GmPop trigger={trigger} className="w-64 py-2" onOpenChange={() => setOver({})}>
      <div className="px-4 pb-2 pt-1 text-[14px]">Etiquetar como:</div>
      <div className="gm-scroll max-h-72 overflow-y-auto">
        {labels.map((l) => {
          const n = threads.filter((t) => t.labelIds.includes(l.id)).length
          const all = over[l.id] ?? (n > 0 && n === threads.length)
          const some = over[l.id] === undefined && n > 0 && !all
          return (
            <label key={l.id} className="flex h-8 cursor-pointer items-center gap-3 px-4 text-[14px] hover:bg-[var(--gm-hover)]">
              <input
                type="checkbox"
                className="gm-check"
                checked={all}
                ref={(el) => {
                  if (el) el.indeterminate = some
                }}
                onChange={() => {
                  setOver((o) => ({ ...o, [l.id]: !all }))
                  actions.label(ids, l.id, !all)
                }}
              />
              <span className="truncate">{l.name}</span>
            </label>
          )
        })}
      </div>
    </GmPop>
  )
}

const Divider = () => <span className="mx-1.5 h-5 w-px shrink-0 bg-[var(--gm-divider)]" />

/** Acciones sobre las conversaciones marcadas (archivar, spam, papelera, leído, etiquetas…). */
function bulkItems(selected: ThreadSummary[], folder: string, actions: ReturnType<typeof useThreadActions>, done: () => void) {
  const ids = selected.map((t) => t.id)
  const anyInbox = selected.some((t) => t.labelIds.includes('INBOX'))
  const anyUnread = selected.some((t) => t.unread)
  const anyUnstarred = selected.some((t) => !t.starred)
  const go = (fn: () => void) => () => {
    fn()
    done()
  }
  const primary: ({ key: string; label: string; icon: ReactNode; onClick: () => void } | null)[] = [
    folder === 'TRASH'
      ? { key: 'restore', label: 'Sacar de la papelera', icon: <Undo2 />, onClick: go(() => actions.restore(ids)) }
      : anyInbox
        ? { key: 'archive', label: 'Archivar', icon: <Archive />, onClick: go(() => actions.archive(ids)) }
        : folder !== 'SENT' && folder !== 'DRAFT'
          ? { key: 'inbox', label: 'Mover a Recibidos', icon: <FolderInput />, onClick: go(() => actions.toInbox(ids)) }
          : null,
    folder === 'SPAM'
      ? { key: 'notspam', label: 'No es spam', icon: <Inbox />, onClick: go(() => actions.toInbox(ids)) }
      : folder !== 'TRASH'
        ? { key: 'spam', label: 'Marcar como spam', icon: <AlertOctagon />, onClick: go(() => actions.spam(ids)) }
        : null,
    folder !== 'TRASH' ? { key: 'trash', label: 'Eliminar', icon: <Trash2 />, onClick: go(() => actions.trash(ids)) } : null,
  ]
  return {
    primary: primary.filter((x) => x !== null),
    read: anyUnread
      ? { label: 'Marcar como leído', icon: <MailOpen />, onClick: () => actions.read(ids, true) }
      : { label: 'Marcar como no leído', icon: <MailIcon />, onClick: () => actions.read(ids, false) },
    more: [
      anyUnstarred ? { label: 'Destacar', icon: <Star />, onSelect: () => actions.star(ids, true) } : { label: 'Quitar estrella', icon: <Star />, onSelect: () => actions.star(ids, false) },
      anyUnread ? { label: 'Marcar como leído', icon: <MailOpen />, onSelect: () => actions.read(ids, true) } : { label: 'Marcar como no leído', icon: <MailIcon />, onSelect: () => actions.read(ids, false) },
    ] as GmMenuItem[],
  }
}

function DesktopList(p: ListProps & { range: string; canPrev: boolean; canNext: boolean; onPrev: () => void; onNext: () => void; onRefresh: () => void }) {
  const { threads, sel, setSel, selected, folder, tabs, cat, searching, q } = p
  const actions = useThreadActions()
  const scroller = useRef<HTMLDivElement>(null)
  const b = bulkItems(selected, folder, actions, () => setSel(new Set()))
  useEffect(() => {
    scroller.current?.scrollTo(0, 0)
  }, [p.range, folder, q, cat])

  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-0.5 pl-2 pr-4">
        <SelectAll threads={threads} sel={sel} setSel={setSel} />
        {selected.length ? (
          <>
            <span className="w-2" />
            {b.primary.map((a) => (
              <GmIcon key={a.key} label={a.label} onClick={a.onClick}>
                {a.icon}
              </GmIcon>
            ))}
            <Divider />
            <GmIcon label={b.read.label} onClick={b.read.onClick}>
              {b.read.icon}
            </GmIcon>
            {p.userLabels.length > 0 && (
              <LabelPicker
                labels={p.userLabels}
                threads={selected}
                trigger={
                  <GmIcon label="Etiquetas">
                    <Tag />
                  </GmIcon>
                }
              />
            )}
            <GmMenu
              align="start"
              trigger={
                <GmIcon label="Más">
                  <EllipsisVertical />
                </GmIcon>
              }
              items={b.more}
            />
          </>
        ) : (
          <>
            <GmIcon label="Actualizar" onClick={p.onRefresh}>
              <RotateCw className={cn(p.refetching && 'animate-spin')} />
            </GmIcon>
            <GmMenu
              align="start"
              trigger={
                <GmIcon label="Más">
                  <EllipsisVertical />
                </GmIcon>
              }
              items={[{ label: 'Marcar todos como leídos', icon: <MailOpen />, onSelect: () => actions.read(threads.filter((t) => t.unread).map((t) => t.id), true) }]}
            />
          </>
        )}
        <span className="flex-1" />
        {p.range && <span className="mr-2 whitespace-nowrap text-[12px] text-[var(--gm-text-2)]">{p.range}</span>}
        <GmIcon small label="Más recientes" onClick={p.onPrev} disabled={!p.canPrev}>
          <ChevronLeft />
        </GmIcon>
        <GmIcon small label="Más antiguos" onClick={p.onNext} disabled={!p.canNext}>
          <ChevronRight />
        </GmIcon>
      </div>

      {tabs && (
        <div role="tablist" aria-label="Categorías" className="flex shrink-0 border-b border-[var(--gm-divider)]">
          {TABS.map((t) => {
            const on = cat === t.id
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => p.onCat(t.id)}
                className="flex h-14 min-w-0 max-w-[256px] flex-1 items-center gap-4 pl-4 pr-2 text-left text-[14px] font-medium transition-colors hover:bg-[var(--gm-hover)] [&_svg]:size-5 [&_svg]:shrink-0"
                style={{ color: on ? t.color : 'var(--gm-text-2)', boxShadow: on ? `inset 0 -3px 0 ${t.color}` : undefined }}
              >
                {t.icon}
                <span className="truncate">{t.label}</span>
              </button>
            )
          })}
        </div>
      )}

      {searching && (
        <div className="flex shrink-0 flex-wrap gap-2 border-b border-[var(--gm-divider)] px-4 pb-3 pt-1">
          {SEARCH_CHIPS.map((c) => {
            const on = hasToken(q, c.token)
            return (
              <button
                key={c.token}
                onClick={() => p.onSearch(toggleToken(q, c.token))}
                aria-pressed={on}
                className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[14px] transition-colors', on ? 'bg-[var(--gm-nav-active)] text-[var(--gm-nav-active-text)]' : 'border border-[var(--gm-outline)] text-[var(--gm-text-2)] hover:bg-[var(--gm-hover)]')}
              >
                {on && <Check className="size-4" />}
                {c.label}
              </button>
            )
          })}
        </div>
      )}

      <div ref={scroller} className="gm-scroll min-h-0 flex-1 overflow-y-auto" role="list" aria-label="Conversaciones">
        {p.loading ? (
          <RowsSkeleton />
        ) : p.error ? (
          <ListError message={p.error} onRetry={p.onRetry} />
        ) : !threads.length ? (
          <p className="px-6 pt-6 text-center text-[14px] text-[var(--gm-text-2)]">{emptyText(p)}</p>
        ) : (
          threads.map((t) => <DesktopRow key={t.id} t={t} {...p} />)
        )}
      </div>
    </>
  )
}

function RowsSkeleton() {
  return (
    <div aria-label="Cargando" className="animate-pulse">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-4 border-b border-[var(--gm-divider)] px-4">
          <span className="h-3 w-4 rounded bg-[var(--gm-chip)]" />
          <span className="h-3 w-32 rounded bg-[var(--gm-chip)]" />
          <span className="h-3 flex-1 rounded bg-[var(--gm-chip)] opacity-60" style={{ maxWidth: `${50 + ((i * 37) % 40)}%` }} />
        </div>
      ))}
    </div>
  )
}

function ListError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="px-6 pt-8 text-center text-[14px] text-[var(--gm-text-2)]">
      <p>{message}</p>
      <GmPill className="mt-4" onClick={onRetry}>
        Reintentar
      </GmPill>
    </div>
  )
}

/** Remitentes como en Gmail: el nombre completo si es uno; si son varios, los nombres de pila. */
function people(t: ThreadSummary, me: string | null) {
  if (t.people.length === 1) {
    const p = t.people[0]
    return me && p.email.toLowerCase() === me.toLowerCase() ? 'yo' : displayName(p) || p.email
  }
  return peopleLabel(t, me)
}

function senderLine(t: ThreadSummary, me: string | null, folder: string) {
  if (folder === 'DRAFT' || (t.draft && t.count === 1)) return <span className="text-[var(--gm-danger)]">Borrador</span>
  return (
    <>
      {people(t, me)}
      {t.count > 1 && <span className="ml-1 font-normal text-[var(--gm-text-2)]">{t.count}</span>}
      {t.draft && <span className="ml-1 font-normal text-[var(--gm-danger)]">, Borrador</span>}
    </>
  )
}

function DesktopRow({ t, me, folder, sel, setSel, onOpen, ...p }: ListProps & { t: ThreadSummary }) {
  const actions = useThreadActions()
  const selected = sel.has(t.id)
  const chips = rowChips(t, { folder, ...p })
  const toggle = () => {
    const n = new Set(sel)
    if (selected) n.delete(t.id)
    else n.add(t.id)
    setSel(n)
  }
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation()
    fn()
  }
  return (
    <div
      role="listitem"
      tabIndex={0}
      onClick={() => onOpen(t.id)}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen(t.id)}
      className={cn('gm-row relative flex h-10 cursor-pointer items-center pr-4 text-[14px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--gm-primary)]', t.unread && 'unread', selected && 'selected')}
      aria-label={`${t.unread ? 'No leído. ' : ''}${people(t, me)}: ${t.subject || '(sin asunto)'}`}
    >
      <label className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-end pr-1" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" className="gm-check" checked={selected} onChange={toggle} aria-label="Seleccionar conversación" />
      </label>
      <GmIcon small label={t.starred ? 'Destacado' : 'No destacado'} active={t.starred} onClick={stop(() => actions.star([t.id], !t.starred))}>
        <Star className={cn(t.starred && 'fill-current')} />
      </GmIcon>
      <span className={cn('w-[168px] shrink-0 truncate pl-2 pr-6 text-[var(--gm-text)] xl:w-[200px]', t.unread && 'font-bold')}>{senderLine(t, me, folder)}</span>
      <span className="flex min-w-0 flex-1 items-center gap-1">
        {chips.map((c) => (
          <LabelChip key={c.id} name={c.name} color={c.color} />
        ))}
        <span className="min-w-0 flex-1 truncate">
          <span className={cn('text-[var(--gm-text)]', t.unread && 'font-bold')}>{t.subject || '(sin asunto)'}</span>
          {t.snippet && <span className="text-[var(--gm-text-2)]"> - {t.snippet}</span>}
        </span>
      </span>
      {t.attachments && <Paperclip className="ml-3 size-4 shrink-0 text-[var(--gm-text-2)]" aria-label="Con adjuntos" />}
      <span className={cn('gm-date w-[76px] shrink-0 text-right text-[12px] tabular-nums', t.unread ? 'font-bold text-[var(--gm-text)]' : 'text-[var(--gm-text-2)]')}>{mailDate(t.date)}</span>
      <span className="gm-hover-actions -mr-2 ml-3 shrink-0 items-center">
        {t.labelIds.includes('TRASH') ? (
          <GmIcon small label="Sacar de la papelera" onClick={stop(() => actions.restore([t.id]))}>
            <Undo2 />
          </GmIcon>
        ) : (
          <>
            {t.labelIds.includes('INBOX') ? (
              <GmIcon small label="Archivar" onClick={stop(() => actions.archive([t.id]))}>
                <Archive />
              </GmIcon>
            ) : (
              <GmIcon small label="Mover a Recibidos" onClick={stop(() => actions.toInbox([t.id]))}>
                <FolderInput />
              </GmIcon>
            )}
            <GmIcon small label="Eliminar" onClick={stop(() => actions.trash([t.id]))}>
              <Trash2 />
            </GmIcon>
          </>
        )}
        <GmIcon small label={t.unread ? 'Marcar como leído' : 'Marcar como no leído'} onClick={stop(() => actions.read([t.id], t.unread))}>
          {t.unread ? <MailOpen /> : <MailIcon />}
        </GmIcon>
      </span>
    </div>
  )
}

/* ───────────── Lista en el móvil ───────────── */

function MobileList(p: ListProps & { onMenu: () => void; hasMore: boolean; loadingMore: boolean; onMore: () => void; searchRef: RefObject<HTMLInputElement | null> }) {
  const { threads, sel, setSel, selected, folder, searching, tabs, cat, q, me } = p
  const actions = useThreadActions()
  const [text, setText] = useState(q)
  useEffect(() => {
    setText(q)
  }, [q])
  const sentinel = useRef<HTMLDivElement>(null)
  const more = useRef(p.onMore)
  more.current = p.onMore
  const b = bulkItems(selected, folder, actions, () => setSel(new Set()))

  useEffect(() => {
    const el = sentinel.current
    if (!el || !p.hasMore || p.loadingMore) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && more.current(), { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [p.hasMore, p.loadingMore, threads.length])

  const title = searching ? 'Resultados de la búsqueda' : tabs ? (TABS.find((t) => t.id === cat)?.label ?? 'Recibidos') : folderName(folder, p.labelById)
  const toggle = (id: string) => {
    const n = new Set(sel)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setSel(n)
  }

  return (
    <div className="pb-24">
      <div className="sticky top-14 z-20 bg-[var(--gm-surface)] px-4 pb-1 pt-2">
        {selected.length ? (
          <div className="flex h-12 items-center gap-0.5 rounded-full bg-[var(--gm-search)] px-1">
            <GmIcon label="Quitar selección" onClick={() => setSel(new Set())}>
              <X />
            </GmIcon>
            <span className="min-w-0 flex-1 truncate px-1 text-[16px] font-medium">{selected.length}</span>
            {b.primary.map((a) => (
              <GmIcon key={a.key} label={a.label} onClick={a.onClick}>
                {a.icon}
              </GmIcon>
            ))}
            <GmIcon label={b.read.label} onClick={b.read.onClick}>
              {b.read.icon}
            </GmIcon>
            <GmMenu
              trigger={
                <GmIcon label="Más">
                  <EllipsisVertical />
                </GmIcon>
              }
              items={[
                ...b.more,
                { label: 'Seleccionar todo', icon: <Check />, onSelect: () => setSel(new Set(threads.map((t) => t.id))) },
                ...(p.userLabels.length
                  ? [
                      { separator: true },
                      ...p.userLabels.map((l) => {
                        const on = selected.every((t) => t.labelIds.includes(l.id))
                        return { label: shortLabel(l.name), icon: <Tag />, checked: on, onSelect: () => actions.label(selected.map((t) => t.id), l.id, !on) }
                      }),
                    ]
                  : []),
              ]}
            />
          </div>
        ) : (
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              p.onSearch(text)
              p.searchRef.current?.blur()
            }}
            className="flex h-12 items-center rounded-full bg-[var(--gm-search)] pl-1 pr-2"
          >
            <GmIcon label="Abrir el menú" onClick={p.onMenu}>
              <MenuIcon />
            </GmIcon>
            <input ref={p.searchRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar en el correo" aria-label="Buscar en el correo" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none placeholder:text-[var(--gm-text-2)]" />
            {q || text ? (
              <GmIcon
                label="Borrar búsqueda"
                onClick={() => {
                  setText('')
                  p.onSearch('')
                }}
              >
                <X />
              </GmIcon>
            ) : (
              <GmAvatar name={me ?? '?'} size={32} />
            )}
          </form>
        )}
      </div>
      <div className="flex items-center justify-between px-4 pb-1 pt-3 text-[12px] font-medium text-[var(--gm-text-2)]">
        <span>{title}</span>
        {p.refetching && <Loader2 className="size-3.5 animate-spin" aria-label="Actualizando" />}
      </div>
      {p.loading ? (
        <RowsSkeleton />
      ) : p.error ? (
        <ListError message={p.error} onRetry={p.onRetry} />
      ) : !threads.length ? (
        <p className="px-6 pt-10 text-center text-[14px] text-[var(--gm-text-2)]">{emptyText(p)}</p>
      ) : (
        <div role="list" aria-label="Conversaciones">
          {threads.map((t) => {
            const on = sel.has(t.id)
            const chips = rowChips(t, p)
            const who = t.people[0] ? displayName(t.people[0]) : '?'
            return (
              <div
                key={t.id}
                role="listitem"
                onClick={() => (selected.length ? toggle(t.id) : p.onOpen(t.id))}
                className={cn('flex cursor-pointer gap-3 px-4 py-2.5 transition-colors active:bg-[var(--gm-hover)]', on && 'bg-[var(--gm-row-selected)]')}
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    toggle(t.id)
                  }}
                  aria-label={on ? 'Quitar de la selección' : 'Seleccionar'}
                  aria-pressed={on}
                  className="mt-0.5 shrink-0 self-start rounded-full"
                >
                  {on ? (
                    <span className="flex size-10 items-center justify-center rounded-full bg-[var(--gm-primary)] text-[var(--gm-on-primary)]">
                      <Check className="size-5" />
                    </span>
                  ) : (
                    <GmAvatar name={who} />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className={cn('min-w-0 flex-1 truncate text-[16px]', t.unread ? 'font-bold text-[var(--gm-text)]' : 'text-[var(--gm-text-2)]')}>{senderLine(t, me, folder)}</span>
                    <span className={cn('shrink-0 text-[12px]', t.unread ? 'font-bold text-[var(--gm-text)]' : 'text-[var(--gm-text-2)]')}>{mailDate(t.date)}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {chips.slice(0, 2).map((c) => (
                      <LabelChip key={c.id} name={c.name} color={c.color} />
                    ))}
                    <span className={cn('min-w-0 flex-1 truncate text-[14px]', t.unread ? 'font-bold text-[var(--gm-text)]' : 'text-[var(--gm-text-2)]')}>{t.subject || '(sin asunto)'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--gm-text-2)]">{t.snippet}</span>
                    {t.attachments && <Paperclip className="size-4 shrink-0 text-[var(--gm-text-2)]" aria-label="Con adjuntos" />}
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        actions.star([t.id], !t.starred)
                      }}
                      aria-label={t.starred ? 'Quitar estrella' : 'Destacar'}
                      className={cn('-m-1 shrink-0 p-1', t.starred ? 'text-[var(--gm-star)]' : 'text-[var(--gm-text-3)]')}
                    >
                      <Star className={cn('size-5', t.starred && 'fill-current')} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
          <div ref={sentinel} className="flex h-16 items-center justify-center">
            {p.loadingMore && <Loader2 className="size-5 animate-spin text-[var(--gm-text-3)]" aria-label="Cargando más" />}
          </div>
        </div>
      )}
    </div>
  )
}

/* ───────────── Conversación ───────────── */

function ThreadView({
  id,
  folder,
  me,
  desktop,
  userLabels,
  labelById,
  pos,
  onGo,
  onBack,
  replyRef,
}: {
  id: string
  folder: string
  me: string | null
  desktop: boolean
  userLabels: GmailLabel[]
  labelById: Map<string, GmailLabel>
  pos: { label: string; newer?: string; older?: string } | null
  onGo: (id: string) => void
  onBack: () => void
  replyRef: { current: ((k: ReplyKind) => void) | null }
}) {
  const t = useThread(id, true)
  const actions = useThreadActions()
  const compose = useCompose()
  const index = useContactIndex()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const markedRead = useRef(false)
  const msgs = useMemo(() => t.data?.messages ?? [], [t.data])
  const labelIds = useMemo(() => [...new Set(msgs.flatMap((m) => m.labelIds))], [msgs])
  const last = msgs[msgs.length - 1]
  const related = useMemo(() => contactsIn(msgs.flatMap((m) => [m.from, ...m.to, ...m.cc]), index, me), [msgs, index, me])

  useEffect(() => {
    if (!t.data || markedRead.current) return
    markedRead.current = true
    const unread = t.data.messages.filter((m) => m.unread)
    setOpen(new Set([...unread.map((m) => m.id), t.data.messages[t.data.messages.length - 1]?.id].filter(Boolean) as string[]))
    if (unread.length) actions.read([id])
  }, [t.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const reply = (m: ParsedMessage, kind: ReplyKind) => {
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
  useEffect(() => {
    replyRef.current = last ? (k) => reply(last, k) : null
    return () => {
      replyRef.current = null
    }
  })

  const inInbox = labelIds.includes('INBOX')
  const inTrash = labelIds.includes('TRASH')
  const inSpam = labelIds.includes('SPAM')
  const starred = labelIds.includes('STARRED')
  const leave = (fn: () => void) => () => {
    fn()
    onBack()
  }
  const openGmail = () => window.open(gmailWebUrl(id, me), '_blank', 'noopener')
  const backLabel = `Volver a ${folderName(folder, labelById)}`
  const archiveBtn = inTrash ? (
    <GmIcon label="Sacar de la papelera" onClick={() => actions.restore([id])}>
      <Undo2 />
    </GmIcon>
  ) : inInbox ? (
    <GmIcon label="Archivar" onClick={leave(() => actions.archive([id]))}>
      <Archive />
    </GmIcon>
  ) : (
    <GmIcon label="Mover a Recibidos" onClick={() => actions.toInbox([id])}>
      <FolderInput />
    </GmIcon>
  )
  const trashBtn = !inTrash && (
    <GmIcon label="Eliminar" onClick={leave(() => actions.trash([id]))}>
      <Trash2 />
    </GmIcon>
  )
  const unreadBtn = (
    <GmIcon label="Marcar como no leído" onClick={leave(() => actions.read([id], false))}>
      <MailIcon />
    </GmIcon>
  )
  const moreItems: GmMenuItem[] = [
    { label: starred ? 'Quitar estrella' : 'Destacar', icon: <Star />, onSelect: () => actions.star([id], !starred) },
    inSpam ? { label: 'No es spam', icon: <Inbox />, onSelect: () => actions.toInbox([id]) } : { label: 'Marcar como spam', icon: <AlertOctagon />, onSelect: leave(() => actions.spam([id])) },
    { label: 'Abrir en Gmail', icon: <ExternalLink />, onSelect: openGmail },
  ]

  const toolbar = desktop ? (
    <div className="flex h-12 shrink-0 items-center gap-0.5 pl-2 pr-4">
      <GmIcon label={backLabel} onClick={onBack}>
        <ArrowLeft />
      </GmIcon>
      <span className="w-2" />
      {archiveBtn}
      {!inTrash &&
        (inSpam ? (
          <GmIcon label="No es spam" onClick={() => actions.toInbox([id])}>
            <Inbox />
          </GmIcon>
        ) : (
          <GmIcon label="Marcar como spam" onClick={leave(() => actions.spam([id]))}>
            <AlertOctagon />
          </GmIcon>
        ))}
      {trashBtn}
      <Divider />
      {unreadBtn}
      {userLabels.length > 0 && (
        <LabelPicker
          labels={userLabels}
          threads={[{ id, labelIds }]}
          trigger={
            <GmIcon label="Etiquetas">
              <Tag />
            </GmIcon>
          }
        />
      )}
      <GmMenu
        align="start"
        trigger={
          <GmIcon label="Más">
            <EllipsisVertical />
          </GmIcon>
        }
        items={moreItems}
      />
      <span className="flex-1" />
      {pos && (
        <>
          <span className="mr-2 whitespace-nowrap text-[12px] text-[var(--gm-text-2)]">{pos.label}</span>
          <GmIcon small label="Más reciente" disabled={!pos.newer} onClick={() => pos.newer && onGo(pos.newer)}>
            <ChevronLeft />
          </GmIcon>
          <GmIcon small label="Más antiguo" disabled={!pos.older} onClick={() => pos.older && onGo(pos.older)}>
            <ChevronRight />
          </GmIcon>
        </>
      )}
    </div>
  ) : (
    <div className="sticky top-14 z-20 flex h-14 items-center gap-0.5 bg-[var(--gm-surface)] px-1">
      <GmIcon label={backLabel} onClick={onBack}>
        <ArrowLeft />
      </GmIcon>
      <span className="flex-1" />
      {archiveBtn}
      {trashBtn}
      {unreadBtn}
      <GmMenu
        trigger={
          <GmIcon label="Más">
            <EllipsisVertical />
          </GmIcon>
        }
        items={[
          ...moreItems,
          ...(userLabels.length
            ? [
                { separator: true },
                ...userLabels.map((l) => ({ label: shortLabel(l.name), icon: <Tag />, checked: labelIds.includes(l.id), onSelect: () => actions.label([id], l.id, !labelIds.includes(l.id)) })),
              ]
            : []),
        ]}
      />
    </div>
  )

  let body: ReactNode
  if (t.isLoading)
    body = (
      <div className={cn('animate-pulse space-y-4 pt-5', desktop ? 'pl-[72px] pr-6' : 'px-4')}>
        <div className="h-6 w-2/3 rounded bg-[var(--gm-chip)]" />
        <div className="h-40 rounded-lg bg-[var(--gm-chip)] opacity-60" />
      </div>
    )
  else if (t.isError || !t.data) body = <p className={cn('pt-6 text-[14px] text-[var(--gm-text-2)]', desktop ? 'pl-[72px] pr-6' : 'px-4')}>{t.error instanceof Error ? t.error.message : 'No se ha podido abrir la conversación.'}</p>
  else {
    const subject = msgs[0]?.subject || '(sin asunto)'
    const chips: { id: string; name: string; color?: GmailLabel['color']; remove: () => void }[] = [
      ...(inInbox ? [{ id: 'INBOX', name: 'Recibidos', remove: () => actions.archive([id]) }] : []),
      ...labelIds
        .filter((l) => userLabels.some((u) => u.id === l))
        .map((l) => ({ id: l, name: shortLabel(labelById.get(l)?.name ?? l), color: labelById.get(l)?.color, remove: () => actions.label([id], l, false) })),
    ]
    // Con muchos mensajes, los del medio se agrupan como en Gmail
    const middle = !showAll && msgs.length > 4 ? msgs.slice(1, -2).filter((m) => !open.has(m.id)) : []
    const shown = msgs.filter((m) => !middle.includes(m))
    body = (
      <>
        <div className={cn('flex items-start gap-2', desktop ? 'pl-[72px] pr-4 pt-5' : 'px-4 pt-2')}>
          <h2 className="gm-sans min-w-0 flex-1 text-[22px] leading-8 text-[var(--gm-text)]">
            <span className="mr-2">{subject}</span>
            {chips.map((c) => (
              <span key={c.id} className="mr-1 inline-block align-[3px]">
                <LabelChip name={c.name} color={c.color} onRemove={c.remove} />
              </span>
            ))}
          </h2>
          {desktop && (
            <GmIcon label="Abrir en Gmail" onClick={openGmail}>
              <ExternalLink />
            </GmIcon>
          )}
        </div>
        {related.length > 0 && (
          <div className={cn('mt-2 flex flex-wrap gap-1.5', desktop ? 'pl-[72px] pr-4' : 'px-4')}>
            {related.map((c) => (
              <Link
                key={c.id}
                to={`/contactos/${c.id}`}
                title={`Abrir la ficha de ${c.name}`}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--gm-outline)] px-2.5 text-[13px] text-[var(--gm-text-2)] hover:bg-[var(--gm-hover)]"
              >
                <UserRound className="size-4" /> {c.name}
              </Link>
            ))}
          </div>
        )}
        <div className="mt-3">
          {shown.map((m, i) => (
            <div key={m.id}>
              {i === 1 && middle.length > 0 && (
                <div className="relative h-10 border-t border-[var(--gm-divider)]">
                  <div className="absolute inset-x-0 top-1/2 border-t border-[var(--gm-divider)]" />
                  <button
                    onClick={() => setShowAll(true)}
                    className="absolute left-4 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--gm-outline)] bg-[var(--gm-surface)] text-[14px] font-medium text-[var(--gm-text-2)] hover:bg-[var(--gm-search)]"
                    aria-label={`Mostrar ${middle.length} mensajes más`}
                    title={`${middle.length} mensajes más`}
                  >
                    {middle.length}
                  </button>
                </div>
              )}
              <MessageItem
                m={m}
                me={me}
                first={i === 0}
                desktop={desktop}
                starred={starred}
                onStar={() => actions.star([id], !starred)}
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
                onOpenGmail={openGmail}
                contacts={contactsIn([m.from, ...m.to, ...m.cc], index, me)}
              />
            </div>
          ))}
        </div>
        {last && (
          <div className={cn('flex gap-3 pb-8 pt-4', desktop ? 'flex-wrap pl-[72px] pr-4' : 'px-4 [&>button]:flex-1 [&>button]:px-2')}>
            <GmPill icon={<Reply />} onClick={() => reply(last, 'reply')}>
              Responder
            </GmPill>
            {last.to.length + last.cc.length > 1 && (
              <GmPill icon={<ReplyAll />} onClick={() => reply(last, 'all')}>
                {desktop ? 'Responder a todos' : 'A todos'}
              </GmPill>
            )}
            <GmPill icon={<Forward />} onClick={() => reply(last, 'forward')}>
              Reenviar
            </GmPill>
          </div>
        )}
      </>
    )
  }

  return (
    <div className={cn('flex flex-col', desktop && 'min-h-0 flex-1')}>
      {toolbar}
      <div className={cn(desktop && 'gm-scroll min-h-0 flex-1 overflow-y-auto')}>{body}</div>
    </div>
  )
}

function nameOf(a: Address | null | undefined, me: string | null, self = 'mí') {
  if (!a) return '(desconocido)'
  return me && a.email.toLowerCase() === me.toLowerCase() ? self : displayName(a)
}

const fullAddress = (a: Address) => (a.name ? `${a.name} <${a.email}>` : a.email)

function MessageItem({
  m,
  me,
  first,
  desktop,
  starred,
  onStar,
  open,
  onToggle,
  onReply,
  onOpenGmail,
  contacts,
}: {
  m: ParsedMessage
  me: string | null
  first: boolean
  desktop: boolean
  starred: boolean
  onStar: () => void
  open: boolean
  onToggle: () => void
  onReply: (k: ReplyKind) => void
  onOpenGmail: () => void
  contacts: Contact[]
}) {
  const files = m.attachments.filter((a) => !a.inline || !(m.html ?? '').includes(`cid:${a.contentId}`))
  const who = m.from ? displayName(m.from) || m.from.email : '(desconocido)'
  const avatarName = m.from ? displayName(m.from) : '?'
  const border = !first && 'border-t border-[var(--gm-divider)]'

  if (!open)
    return (
      <button onClick={onToggle} className={cn('flex w-full items-start py-3 pr-4 text-left', border, !desktop && 'gap-3 pl-4')}>
        <span className={cn('shrink-0', desktop && 'w-[72px] pl-4')}>
          <GmAvatar name={avatarName} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{who}</span>
            {files.length > 0 && <Paperclip className="size-4 shrink-0 self-center text-[var(--gm-text-2)]" aria-label="Con adjuntos" />}
            <span className="shrink-0 text-[12px] text-[var(--gm-text-2)]">{mailDate(m.date)}</span>
          </span>
          <span className="block truncate text-[14px] text-[var(--gm-text-2)]">{m.snippet}</span>
        </span>
      </button>
    )

  const recipients = [...m.to, ...m.cc, ...m.bcc].map((a) => nameOf(a, me)).join(', ') || '(sin destinatario)'
  const row = (label: string, value: ReactNode) => (
    <tr>
      <th className="py-0.5 pr-3 text-right align-top font-normal text-[var(--gm-text-2)]">{label}</th>
      <td className="py-0.5 align-top">{value}</td>
    </tr>
  )
  const details = (
    <GmPop
      className="max-w-[min(480px,calc(100vw-2rem))] px-4 py-3"
      trigger={
        <button className="flex max-w-full items-center gap-0.5 text-[12px] text-[var(--gm-text-2)] hover:text-[var(--gm-text)]" aria-label="Mostrar detalles">
          <span className="truncate">para {recipients}</span>
          <ChevronDown className="size-4 shrink-0" />
        </button>
      }
    >
      <table className="text-[12px]">
        <tbody>
          {row(
            'de:',
            <>
              <b className="font-bold">{m.from ? displayName(m.from) : ''}</b> {m.from && <span className="text-[var(--gm-text-2)]">&lt;{m.from.email}&gt;</span>}
            </>,
          )}
          {m.replyTo.length > 0 && row('responder a:', m.replyTo.map((a) => a.email).join(', '))}
          {row('para:', m.to.map(fullAddress).join(', ') || '—')}
          {m.cc.length > 0 && row('cc:', m.cc.map(fullAddress).join(', '))}
          {m.bcc.length > 0 && row('cco:', m.bcc.map((a) => a.email).join(', '))}
          {row('fecha:', mailDate(m.date, true))}
          {row('asunto:', m.subject || '(sin asunto)')}
        </tbody>
      </table>
    </GmPop>
  )
  const tools = (
    <span className="-mr-2 -mt-1.5 flex shrink-0 items-center">
      {desktop && (
        <GmIcon small label={starred ? 'Destacado' : 'No destacado'} active={starred} onClick={onStar}>
          <Star className={cn(starred && 'fill-current')} />
        </GmIcon>
      )}
      <GmIcon small label="Responder" onClick={() => onReply('reply')}>
        <Reply />
      </GmIcon>
      <GmMenu
        trigger={
          <GmIcon small label="Más">
            <EllipsisVertical />
          </GmIcon>
        }
        items={[
          { label: 'Responder', icon: <Reply />, onSelect: () => onReply('reply') },
          { label: 'Responder a todos', icon: <ReplyAll />, onSelect: () => onReply('all') },
          { label: 'Reenviar', icon: <Forward />, onSelect: () => onReply('forward') },
          { separator: true },
          { label: 'Abrir en Gmail', icon: <ExternalLink />, onSelect: onOpenGmail },
        ]}
      />
    </span>
  )

  return (
    <article className={cn('pb-2 pt-4', border, desktop ? 'flex pr-4' : 'px-4')}>
      {desktop && (
        <span className="w-[72px] shrink-0 pl-4">
          <GmAvatar name={avatarName} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <header className={cn('flex items-start', desktop ? 'gap-2' : 'gap-3')}>
          {!desktop && <GmAvatar name={avatarName} />}
          <div className="min-w-0 flex-1">
            <div onClick={onToggle} className="flex cursor-pointer flex-wrap items-baseline gap-x-1">
              <span className="text-[14px] font-bold">{who}</span>
              {m.from && desktop && <span className="truncate text-[12px] text-[var(--gm-text-2)]">&lt;{m.from.email}&gt;</span>}
              {!desktop && <span className="ml-1 text-[12px] text-[var(--gm-text-2)]">{mailDate(m.date)}</span>}
            </div>
            {details}
          </div>
          {desktop && <span className="shrink-0 whitespace-nowrap pt-0.5 text-[12px] text-[var(--gm-text-2)]">{gmLongDate(m.date)}</span>}
          {tools}
        </header>
        <MailFrame msg={m} bare className="mt-4" />
        {files.length > 0 && (
          <div className="mt-4 border-t border-[var(--gm-divider)] pt-4">
            <div className="mb-3 text-[14px] font-medium">{files.length === 1 ? 'Un archivo adjunto' : `${files.length} archivos adjuntos`}</div>
            <div className="flex flex-wrap gap-3">
              {files.map((a, i) => (
                <AttachmentTile key={`${a.attachmentId ?? a.filename}-${i}`} msg={m} a={a} contacts={contacts} />
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  )
}

/* ───────────── Adjuntos ───────────── */

function attKind(a: Attachment): { icon: ReactNode; color: string } {
  if (a.mimeType.startsWith('image/')) return { icon: <ImageIcon />, color: '#d93025' }
  if (a.mimeType === 'application/pdf') return { icon: <FileText />, color: '#ea4335' }
  if (/sheet|excel|csv/.test(a.mimeType)) return { icon: <FileText />, color: '#188038' }
  if (/word|document/.test(a.mimeType)) return { icon: <FileText />, color: '#1a73e8' }
  if (a.mimeType.startsWith('audio/')) return { icon: <FileIcon />, color: '#a142f4' }
  return { icon: <FileIcon />, color: '#5f6368' }
}

function AttachmentTile({ msg, a, contacts }: { msg: ParsedMessage; a: Attachment; contacts: Contact[] }) {
  const nav = useNavigate()
  const { upload } = useFileActions()
  const [busy, setBusy] = useState(false)
  const date = msg.date ? new Date(msg.date).toISOString().slice(0, 10) : undefined
  const usable = a.mimeType === 'application/pdf' || a.mimeType.startsWith('image/')
  const client = contacts.find((c) => c.kind !== 'supplier') ?? contacts[0]
  const supplier = contacts.find((c) => c.kind !== 'client') ?? contacts[0]
  const kind = attKind(a)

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
  const download = () =>
    withFile((f) => {
      const url = URL.createObjectURL(f)
      const link = document.createElement('a')
      link.href = url
      link.download = a.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    })
  const open = () =>
    usable
      ? withFile((f) => {
          const url = URL.createObjectURL(f)
          window.open(url, '_blank', 'noopener')
          setTimeout(() => URL.revokeObjectURL(url), 60_000)
        })
      : download()

  const items: GmMenuItem[] = [
    { label: 'Descargar', icon: <Download />, onSelect: download },
    ...(usable
      ? [
          {
            label: 'Crear gasto con este archivo',
            icon: <Receipt />,
            onSelect: () =>
              withFile((f) => {
                const key = handFiles({ files: [f], concept: msg.subject, date })
                nav(`/gastos?nuevo=1&correo=${key}${supplier ? `&proveedor=${supplier.id}` : ''}`)
              }),
          },
          {
            label: 'Crear ingreso con este archivo',
            icon: <Banknote />,
            onSelect: () =>
              withFile((f) => {
                const key = handFiles({ files: [f], concept: msg.subject, date })
                nav(`/ventas/nuevo?tipo=royalty&correo=${key}${client ? `&cliente=${client.id}` : ''}`)
              }),
          },
        ]
      : []),
    ...contacts.map((c) => ({
      label: `Guardar en la ficha de ${c.name}`,
      icon: <UserRound />,
      onSelect: () => withFile((f) => upload(f, { entity_type: 'contact', entity_id: c.id, kind: 'other', notes: `Correo: ${msg.subject}`.slice(0, 200) })),
    })),
  ]

  return (
    <div className="group relative h-[120px] w-[180px] overflow-hidden rounded-lg border border-[var(--gm-divider)] bg-[var(--gm-head)]">
      <button onClick={open} className="flex h-full w-full flex-col text-left" title={`Abrir ${a.filename}`}>
        <span className="flex w-full flex-1 items-center justify-center [&>svg]:size-10 [&>svg]:stroke-[1.25]" style={{ color: kind.color }}>
          {kind.icon}
        </span>
        <span className="flex h-10 w-full items-center gap-2 border-t border-[var(--gm-divider)] bg-[var(--gm-surface)] pl-2 pr-9 text-[12px] font-medium">
          <span style={{ color: kind.color }} className="[&>svg]:size-4 [&>svg]:shrink-0">
            {kind.icon}
          </span>
          <span className="min-w-0 truncate">{a.filename}</span>
        </span>
      </button>
      {/* Al pasar el ratón: nombre, tamaño y descargar, como en Gmail */}
      <div className="pointer-events-none absolute inset-x-0 bottom-10 top-0 hidden flex-col bg-black/60 p-2 text-white opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:hover)]:flex">
        <span className="truncate text-[13px] font-medium">{a.filename}</span>
        <span className="text-[12px] opacity-80">{fmtBytes(a.size)}</span>
        <button
          onClick={download}
          className="pointer-events-auto mx-auto mt-auto flex size-8 items-center justify-center rounded-full border border-white/70 hover:bg-white/20"
          aria-label={`Descargar ${a.filename}`}
          title="Descargar"
        >
          <Download className="size-4" />
        </button>
      </div>
      <span className="absolute bottom-1 right-0.5">
        <GmMenu
          trigger={
            <GmIcon small label={`Opciones de ${a.filename}`}>
              <EllipsisVertical />
            </GmIcon>
          }
          items={items}
        />
      </span>
      {busy && (
        <span className="absolute inset-0 flex items-center justify-center bg-[var(--gm-surface)]/70">
          <Loader2 className="size-6 animate-spin text-[var(--gm-primary)]" />
        </span>
      )}
    </div>
  )
}

/* ───────────── Atajos ───────────── */

const SHORTCUTS: [string, string][] = [
  ['c', 'Redactar'],
  ['/', 'Buscar'],
  ['e', 'Archivar'],
  ['#', 'Eliminar'],
  ['Mayús + i', 'Marcar como leído'],
  ['Mayús + u', 'Marcar como no leído'],
  ['r', 'Responder'],
  ['a', 'Responder a todos'],
  ['f', 'Reenviar'],
  ['j / k', 'Conversación más antigua / más reciente'],
  ['u', 'Volver a la lista'],
  ['?', 'Ver estos atajos'],
]

function ShortcutsModal({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Atajos de teclado">
      <table className="w-full text-[14px]">
        <tbody>
          {SHORTCUTS.map(([k, v]) => (
            <tr key={k} className="border-b border-border-soft last:border-0">
              <td className="w-32 py-2">
                <kbd className="rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-[12px]">{k}</kbd>
              </td>
              <td className="py-2 text-muted">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
