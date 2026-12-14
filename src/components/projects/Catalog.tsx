import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Clapperboard, ExternalLink, FileSignature, Film, Gamepad2, Globe, Headphones, Link2, Megaphone, Pencil, Plus, Radio, Sparkles, Trash2, Tv } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { uid } from '@/lib/db'
import { isStreamingLink, listenTarget, MEDIUM_LABEL, normalizeUrl, PLACEMENT_MEDIA, type ContractState, type IncomeEntry } from '@/lib/catalog'
import { cn, fmtDate, fmtShort, money, todayISO } from '@/lib/format'
import { docTotals, isIncomeDoc } from '@/lib/tax'
import type { ContractInfo, EntityType, FileRow, ListenLink, Placement, PlacementMedium } from '@/lib/types'
import { Button, Input, Segmented, Select, Textarea } from '../ui'
import { Modal, useConfirm } from '../ui/overlay'
import { DropZone, FileLine, FilePreview, useFileActions } from '../files'

/* ───────────── Contrato ───────────── */

const CHIP = 'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold whitespace-nowrap transition-[filter,background] duration-150'

/** Chip del contrato en la cabecera del proyecto: se pulsa para editarlo. */
export function ContractChip({ state, signed, total, date, onClick }: { state: ContractState; signed: number; total: number; date?: string | null; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'span'
  if (!state)
    return (
      <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={cn(CHIP, 'border border-dashed border-border text-muted', onClick && 'hover:border-text hover:text-text')}>
        <FileSignature className="size-3.5" /> Sin contrato
      </Tag>
    )
  const text = state === 'signed' ? `Contrato firmado${date ? ` · ${fmtShort(date)}` : ''}` : state === 'partial' ? `Contratos ${signed}/${total} firmados` : 'Contrato pendiente de firma'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={cn(CHIP, state === 'signed' ? 'bg-success-soft text-success' : state === 'partial' ? 'bg-info-soft text-info' : 'bg-warning-soft text-warning', onClick && 'hover:brightness-95 dark:hover:brightness-125')}>
      <FileSignature className="size-3.5" /> {text}
    </Tag>
  )
}

/** Chip pequeño para tarjetas (galería y tablero). */
export function ContractMini({ state, signed, total }: { state: ContractState; signed?: number; total?: number }) {
  if (!state) return null
  const text = state === 'signed' ? 'Firmado' : state === 'partial' ? `${signed}/${total} firmados` : 'Por firmar'
  return (
    <span
      className={cn('inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold', state === 'signed' ? 'bg-success-soft text-success' : state === 'partial' ? 'bg-info-soft text-info' : 'bg-warning-soft text-warning')}
      title={state === 'partial' ? `${signed} de ${total} con contrato firmado` : state === 'signed' ? 'Contrato firmado' : 'Contrato pendiente de firma'}
    >
      <FileSignature className="size-3" />
      {text}
    </span>
  )
}

type ContractChoice = 'none' | 'pending' | 'signed'

/** Editor del contrato (de un proyecto o de una canción), con sus documentos. */
export function ContractModal({
  open,
  onOpenChange,
  title,
  value,
  inheritedHint,
  onSave,
  files,
  target,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  value: ContractInfo | null | undefined
  /** Texto si la canción hereda el contrato del proyecto. */
  inheritedHint?: string
  onSave: (c: ContractInfo | null) => void
  files: FileRow[]
  target: { entity_type: EntityType; entity_id: string; project_id: string }
}) {
  const { upload } = useFileActions()
  const [preview, setPreview] = useState<FileRow | null>(null)
  const [choice, setChoice] = useState<ContractChoice>(value?.status ?? 'none')
  const [date, setDate] = useState(value?.date ?? '')
  const [party, setParty] = useState(value?.party ?? '')
  const [note, setNote] = useState(value?.note ?? '')
  const [seen, setSeen] = useState(open)
  if (open && !seen) {
    setSeen(true)
    setChoice(value?.status ?? 'none')
    setDate(value?.date ?? '')
    setParty(value?.party ?? '')
    setNote(value?.note ?? '')
  } else if (!open && seen) setSeen(false)
  const docs = files.filter((f) => f.entity_type === target.entity_type && f.entity_id === target.entity_id && f.kind === 'contract')
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="Marca si está firmado y guarda aquí el PDF del contrato."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(choice === 'none' ? null : { status: choice, date: choice === 'signed' ? date || todayISO() : date || null, party: party.trim() || null, note: note.trim() || null })
              onOpenChange(false)
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Segmented
          value={choice}
          onChange={setChoice}
          options={[
            { value: 'none', label: inheritedHint ? 'Como el proyecto' : 'Sin contrato' },
            { value: 'pending', label: 'Pendiente de firma' },
            { value: 'signed', label: 'Firmado' },
          ]}
        />
        {choice === 'none' && inheritedHint && <p className="text-[13px] text-muted">{inheritedHint}</p>}
        {choice !== 'none' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={choice === 'signed' ? 'Fecha de firma' : 'Enviado para firmar el'} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <Input label="Con" placeholder="Publisher, sello, productora…" value={party} onChange={(e) => setParty(e.target.value)} />
            <Textarea label="Notas" wrapClass="sm:col-span-2" rows={2} placeholder="Split, territorio, exclusividad, duración…" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
        <div className="space-y-2">
          <div className="text-[13px] font-semibold">Documentos del contrato</div>
          {docs.map((f) => (
            <FileLine key={f.id} file={f} onPreview={setPreview} />
          ))}
          <DropZone compact accept="application/pdf,image/*,.pdf,.doc,.docx" label="Añadir contrato" hint="PDF o imagen" onFiles={(fs) => fs.forEach((f) => upload(f, { ...target, kind: 'contract' }))} />
        </div>
      </div>
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </Modal>
  )
}

/* ───────────── Placements ───────────── */

const MEDIUM_ICON: Record<PlacementMedium, ReactNode> = {
  tv: <Tv />,
  online: <Globe />,
  film: <Clapperboard />,
  trailer: <Film />,
  ad: <Megaphone />,
  game: <Gamepad2 />,
  radio: <Radio />,
  other: <Sparkles />,
}

export function MediumIcon({ medium, className }: { medium: PlacementMedium; className?: string }) {
  return <span className={cn('inline-flex [&_svg]:size-full', className)}>{MEDIUM_ICON[medium] ?? MEDIUM_ICON.other}</span>
}

/** Distintivo «Placement» para tarjetas: se combina con cualquier estado. */
export function PlacementMini({ count, size = 'sm' }: { count: number; size?: 'sm' | 'md' }) {
  if (!count) return null
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full bg-violet-soft font-semibold text-violet', size === 'md' ? 'h-7 px-3 text-[12.5px]' : 'h-5 px-1.5 text-[11px]')}
      title={`${count} placement${count === 1 ? '' : 's'}`}
    >
      <Tv className={size === 'md' ? 'size-3.5' : 'size-3'} />
      {count === 1 ? 'Placement' : `${count} placements`}
    </span>
  )
}

function useIncomeDocOptions() {
  const { rows: docs } = useRows('sales_docs')
  const { rows: contacts } = useRows('contacts')
  return useMemo(() => {
    const name = new Map(contacts.map((c) => [c.id, c.name]))
    return docs
      .filter(isIncomeDoc)
      .sort((a, b) => b.issue_date.localeCompare(a.issue_date))
      .map((d) => ({ value: d.id, label: `${d.code ?? 'Sin número'} · ${name.get(d.contact_id ?? '') ?? 'Sin cliente'} · ${fmtShort(d.issue_date)} · ${money(docTotals(d).base, d.currency)}` }))
  }, [docs, contacts])
}

export function PlacementModal({ open, onOpenChange, initial, onSave, songTitle }: { open: boolean; onOpenChange: (o: boolean) => void; initial: Placement | null; onSave: (p: Placement) => void; songTitle: string }) {
  const docOptions = useIncomeDocOptions()
  const blank = (): Placement => ({ id: uid(), medium: 'tv', production: '', outlet: '', date: '', territory: '', url: '', note: '', doc_id: null })
  const [p, setP] = useState<Placement>(initial ?? blank())
  const [seen, setSeen] = useState(open)
  if (open && !seen) {
    setSeen(true)
    setP(initial ?? blank())
  } else if (!open && seen) setSeen(false)
  const set = (patch: Partial<Placement>) => setP((x) => ({ ...x, ...patch }))
  const ok = p.production.trim().length > 0
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={initial ? 'Editar placement' : 'Nuevo placement'}
      description={`Dónde ha sonado «${songTitle}».`}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!ok}
            onClick={() => {
              onSave({
                ...p,
                production: p.production.trim(),
                outlet: p.outlet?.trim() || null,
                date: p.date || null,
                territory: p.territory?.trim() || null,
                url: p.url?.trim() ? normalizeUrl(p.url) : null,
                note: p.note?.trim() || null,
                doc_id: p.doc_id || null,
              })
              onOpenChange(false)
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Medio">
          {PLACEMENT_MEDIA.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={p.medium === m.value}
              onClick={() => set({ medium: m.value })}
              className={cn('press inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium', p.medium === m.value ? 'bg-ink text-on-ink' : 'bg-raised text-muted hover:text-text')}
            >
              <MediumIcon medium={m.value} className="size-3.5" />
              {m.label}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Producción" autoFocus placeholder="Serie, programa, película, anuncio…" value={p.production} onChange={(e) => set({ production: e.target.value })} wrapClass="sm:col-span-2" />
          <Input label="Cadena o plataforma" placeholder="Netflix, Antena 3, YouTube…" value={p.outlet ?? ''} onChange={(e) => set({ outlet: e.target.value })} />
          <Input label="Fecha de emisión" type="date" value={p.date ?? ''} onChange={(e) => set({ date: e.target.value })} />
          <Input label="Territorio" placeholder="España, EE. UU., mundial…" value={p.territory ?? ''} onChange={(e) => set({ territory: e.target.value })} />
          <Input label="Enlace" placeholder="https://…" inputMode="url" value={p.url ?? ''} onChange={(e) => set({ url: e.target.value })} />
          <Select
            label="Factura o liquidación"
            hint="Si la eliges, ese ingreso cuenta para esta canción."
            wrapClass="sm:col-span-2"
            value={p.doc_id ?? ''}
            onChange={(e) => set({ doc_id: e.target.value || null })}
            options={docOptions}
            placeholder="Sin vincular"
          />
          <Textarea label="Notas" wrapClass="sm:col-span-2" rows={2} placeholder="Minuto, escena, versión usada, cue sheet…" value={p.note ?? ''} onChange={(e) => set({ note: e.target.value })} />
        </div>
      </div>
    </Modal>
  )
}

/** Lista de placements de una canción, con alta y edición. */
export function PlacementList({ placements, onChange, songTitle }: { placements: Placement[]; onChange: (p: Placement[]) => void; songTitle: string }) {
  const confirm = useConfirm()
  const { rows: docs } = useRows('sales_docs')
  const [editing, setEditing] = useState<Placement | null>(null)
  const [open, setOpen] = useState(false)
  const sorted = [...placements].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  return (
    <div className="space-y-2">
      {sorted.map((p) => {
        const d = p.doc_id ? docs.find((x) => x.id === p.doc_id) : undefined
        return (
          <div key={p.id} className="group flex items-start gap-3 rounded-tile border border-border-soft bg-raised/60 p-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-violet-soft text-violet">
              <MediumIcon medium={p.medium} className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-semibold leading-snug">{p.production}</div>
              <div className="text-[12px] text-muted">{[MEDIUM_LABEL[p.medium], p.outlet, p.territory, p.date ? fmtDate(p.date) : null].filter(Boolean).join(' · ')}</div>
              {p.note && <div className="mt-1 text-[12px] text-faint">{p.note}</div>}
              {d && (
                <Link to={`/ventas/${d.id}`} className="mt-1 inline-flex items-center gap-1 text-[12px] text-accent hover:underline">
                  <Link2 className="size-3" /> {d.code ?? 'Factura'} · {money(docTotals(d).base, d.currency)}
                </Link>
              )}
            </div>
            <div className="flex opacity-60 transition-opacity group-hover:opacity-100">
              {p.url && (
                <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex size-8 items-center justify-center rounded-btn text-muted hover:bg-hover hover:text-text" aria-label="Abrir enlace">
                  <ExternalLink className="size-4" />
                </a>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Editar placement"
                onClick={() => {
                  setEditing(p)
                  setOpen(true)
                }}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Eliminar placement"
                onClick={async () => {
                  if (await confirm({ title: `¿Quitar el placement en «${p.production}»?`, confirmLabel: 'Quitar', danger: true })) onChange(placements.filter((x) => x.id !== p.id))
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
        )
      })}
      <Button
        size="sm"
        icon={<Plus className="size-4" />}
        onClick={() => {
          setEditing(null)
          setOpen(true)
        }}
      >
        Añadir placement
      </Button>
      <PlacementModal
        open={open}
        onOpenChange={setOpen}
        initial={editing}
        songTitle={songTitle}
        onSave={(p) => onChange(editing ? placements.map((x) => (x.id === p.id ? p : x)) : [...placements, p])}
      />
    </div>
  )
}

/* ───────────── Ingresos vinculados ───────────── */

export function IncomeLines({ entries, empty, showItem }: { entries: IncomeEntry[]; empty: ReactNode; showItem?: (id: string | null) => string | null }) {
  const { rows: contacts } = useRows('contacts')
  if (!entries.length) return <>{empty}</>
  const name = new Map(contacts.map((c) => [c.id, c.name]))
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <div className="divide-y divide-border-soft">
      {sorted.map((e) => (
        <Link key={`${e.doc.id}-${e.lineId}`} to={`/ventas/${e.doc.id}`} className="flex items-center gap-3 px-1 py-2 text-[13px] hover:bg-hover">
          <span className="w-14 shrink-0 text-faint tabular">{fmtShort(e.date)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{e.concept || e.doc.code || 'Factura'}</span>
            <span className="block truncate text-[12px] text-faint">
              {[e.doc.code, name.get(e.doc.contact_id ?? ''), showItem?.(e.itemId), e.royalty ? 'Royalties' : 'Licencia o trabajo'].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className={cn('amount shrink-0 font-semibold', e.amount < 0 && 'text-danger')}>{money(e.amount)}</span>
        </Link>
      ))}
    </div>
  )
}

/* ───────────── Escucha ───────────── */

export function ListenPanel({ links, onChange, projectName }: { links: ListenLink[]; onChange: (l: ListenLink[]) => void; projectName: string }) {
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const confirm = useConfirm()
  const streaming = links.filter(isStreamingLink)
  const industry = links.filter((l) => !isStreamingLink(l))
  const add = () => {
    const u = normalizeUrl(url)
    if (!u) return
    onChange([...links, { id: uid(), url: u, label: label.trim() || null }])
    setUrl('')
    setLabel('')
  }
  const update = (id: string, patch: Partial<ListenLink>) => onChange(links.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const remove = async (l: ListenLink) => {
    if (await confirm({ title: '¿Quitar este enlace?', description: l.url, confirmLabel: 'Quitar', danger: true })) onChange(links.filter((x) => x.id !== l.id))
  }
  return (
    <div className="space-y-6">
      <form
        className="card grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Input label="Enlace" placeholder="Spotify, Apple Music, YouTube, catálogo del publisher, Disco…" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} />
        <Input label="Nombre (opcional)" placeholder={url ? listenTarget(url).platform : 'p. ej. Catálogo del publisher'} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button type="submit" variant="primary" icon={<Plus className="size-4" />} disabled={!url.trim()}>
          Añadir
        </Button>
      </form>
      {!links.length && (
        <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
          <span className="flex size-11 items-center justify-center rounded-tile bg-accent-soft text-accent">
            <Headphones className="size-5" />
          </span>
          <div className="text-[15px] font-semibold">Aún no hay enlaces de «{projectName}»</div>
          <p className="max-w-md text-[13px] text-muted">Pega el enlace del álbum cuando salga: el del catálogo del publisher para la industria y los de Spotify, Apple Music o YouTube cuando esté en plataformas. Los de plataformas se escuchan aquí mismo.</p>
        </div>
      )}
      {streaming.length > 0 && <LinkGroup title="Plataformas de streaming" links={streaming} onUpdate={update} onRemove={remove} />}
      {industry.length > 0 && <LinkGroup title="Para la industria" subtitle="Catálogo del publisher, Disco, enlaces privados…" links={industry} onUpdate={update} onRemove={remove} />}
    </div>
  )
}

function LinkGroup({ title, subtitle, links, onUpdate, onRemove }: { title: string; subtitle?: string; links: ListenLink[]; onUpdate: (id: string, p: Partial<ListenLink>) => void; onRemove: (l: ListenLink) => void }) {
  return (
    <section>
      <h2 className="mb-1 text-[15px] font-semibold">{title}</h2>
      {subtitle && <p className="mb-3 text-[13px] text-muted">{subtitle}</p>}
      <div className={cn('grid gap-4 lg:grid-cols-2', !subtitle && 'mt-3')}>
        {links.map((l) => (
          <ListenCard key={l.id} link={l} onUpdate={(p) => onUpdate(l.id, p)} onRemove={() => onRemove(l)} />
        ))}
      </div>
    </section>
  )
}

function ListenCard({ link, onUpdate, onRemove }: { link: ListenLink; onUpdate: (p: Partial<ListenLink>) => void; onRemove: () => void }) {
  const t = listenTarget(link.url)
  const [play, setPlay] = useState(false)
  const streaming = isStreamingLink(link)
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 p-4">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-[10px]', streaming ? 'bg-accent-soft text-accent' : 'bg-raised text-muted')}>
          {streaming ? <Headphones className="size-4" /> : <Link2 className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">{link.label || t.platform}</div>
          <div className="truncate text-[12px] text-faint">{link.url.replace(/^https?:\/\//, '')}</div>
        </div>
        <a href={link.url} target="_blank" rel="noreferrer" className="press inline-flex h-8 items-center gap-1.5 rounded-btn border border-border bg-panel px-3 text-[13px] font-medium hover:bg-hover">
          Abrir <ExternalLink className="size-3.5" />
        </a>
        <Button variant="ghost" size="icon-sm" aria-label="Quitar enlace" onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
      {t.embed &&
        (play ? (
          <div className="px-4 pb-4">
            <iframe
              title={`${t.platform}: ${link.label || link.url}`}
              src={t.embed.src}
              className={cn('w-full rounded-tile border-0 bg-raised', t.embed.video && 'aspect-video')}
              style={t.embed.video ? undefined : { height: t.embed.height }}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            />
          </div>
        ) : (
          <div className="px-4 pb-4">
            <button type="button" onClick={() => setPlay(true)} className="press flex h-11 w-full items-center justify-center gap-2 rounded-tile bg-raised text-[13px] font-semibold text-text hover:bg-hover">
              <Headphones className="size-4 text-accent" /> Escuchar aquí
            </button>
          </div>
        ))}
      <div className="flex items-center gap-2 border-t border-border-soft px-4 py-2 text-[12px] text-faint">
        <span>Sale en</span>
        <Segmented
          size="sm"
          value={streaming ? 'streaming' : 'industry'}
          onChange={(k) => onUpdate({ kind: k })}
          options={[
            { value: 'streaming', label: 'Plataformas' },
            { value: 'industry', label: 'Industria' },
          ]}
        />
      </div>
    </div>
  )
}
