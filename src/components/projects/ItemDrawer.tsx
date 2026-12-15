import { useEffect, useMemo, useState } from 'react'
import { Banknote, Clock, Copy, ExternalLink, FileSignature, FileText, Link2, Music, Paperclip, Pencil, Trash2, Layers, Tv, X } from 'lucide-react'
import { toast } from 'sonner'
import { useRows } from '@/hooks/useData'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { attributeIncome, CONTRACT_LABEL, contractOf, itemMeta, listenTarget, placementsOf, safeLink, sumIncome } from '@/lib/catalog'
import { cn, fmtDate, fmtShort, money } from '@/lib/format'
import type { FileRow, Item, ItemMeta, Project } from '@/lib/types'
import { AmountInput, Button, Input, Select, Textarea } from '../ui'
import { Drawer } from '../ui/overlay'
import { DropZone, FileLine, FilePreview, useFileActions, VersionCard } from '../files'
import { useItemActions } from './itemActions'
import { FeedbackSection } from './Feedback'
import { feedbackOf } from '@/lib/feedback'
import { ContractModal, IncomeLines, PlacementList } from './Catalog'

const MUSICAL_KEYS = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'].flatMap((k) => [`${k} maj`, `${k} min`])

function Section({ title, icon, children, count }: { title: string; icon: React.ReactNode; children: React.ReactNode; count?: number }) {
  return (
    <section className="space-y-3">
      <h4 className="flex items-center gap-2 text-[13px] font-semibold [&_svg]:size-4 [&_svg]:text-faint">
        {icon}
        {title}
        {count !== undefined && count > 0 && <span className="text-faint font-normal tabular">{count}</span>}
      </h4>
      {children}
    </section>
  )
}

/** Enlace a la carpeta de stems (Dropbox, Drive, WeTransfer…). */
function StemsLink({ url, onChange }: { url: string | null | undefined; onChange: (url: string | null) => void }) {
  const [editing, setEditing] = useState(!url)
  const [text, setText] = useState(url ?? '')
  useEffect(() => {
    setText(url ?? '')
    setEditing(!url)
  }, [url])

  const commit = () => {
    if (!text.trim()) {
      if (url) onChange(null)
      return
    }
    const href = safeLink(text)
    if (!href) return toast.error('Eso no parece un enlace. Cópialo desde Dropbox con «Copiar enlace».')
    if (href === url) setEditing(false)
    else onChange(href)
  }

  if (url && !editing)
    return (
      <div className="flex items-center gap-3 rounded-tile border border-border-soft bg-panel p-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-raised text-muted">
          <Link2 className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">Stems en {listenTarget(url).platform}</div>
          <div className="truncate text-[12px] text-faint">{url.replace(/^https?:\/\//, '')}</div>
        </div>
        <a href={url} target="_blank" rel="noopener noreferrer" className="press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-btn border border-border bg-panel px-3 text-[13px] font-medium hover:bg-hover">
          Abrir <ExternalLink className="size-3.5" />
        </a>
        <div className="flex shrink-0">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copiar enlace"
            onClick={() => navigator.clipboard.writeText(url).then(() => toast.success('Enlace copiado'), () => toast.error('No se pudo copiar'))}
          >
            <Copy className="size-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Cambiar enlace" onClick={() => setEditing(true)}>
            <Pencil className="size-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Quitar enlace" onClick={() => onChange(null)}>
            <X className="size-4" />
          </Button>
        </div>
      </div>
    )

  return (
    <form
      className="flex items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        commit()
      }}
    >
      <Input
        wrapClass="min-w-0 flex-1"
        type="text"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        aria-label="Enlace a los stems"
        placeholder="Pega el enlace de Dropbox, Drive o WeTransfer"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          // Al salir del campo se guarda solo si es un enlace válido; el aviso sale al pulsar Guardar
          const href = safeLink(text)
          if (href && href !== url) onChange(href)
        }}
        autoFocus={!!url}
        hint={url ? undefined : 'Los stems no se suben aquí: guarda el enlace a la carpeta donde los tengas.'}
      />
      <Button type="submit" disabled={!text.trim()}>
        Guardar
      </Button>
      {url && (
        <Button
          variant="ghost"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setText(url)
            setEditing(false)
          }}
        >
          Cancelar
        </Button>
      )}
    </form>
  )
}

export function ItemDrawer({ item, project, onClose }: { item: Item | undefined; project: Project; onClose: () => void }) {
  const { idx } = useWorkflowIndex()
  const { rows: files } = useRows('files')
  const { rows: activity } = useRows('activity')
  const { rows: docs } = useRows('sales_docs')
  const { rows: allItems } = useRows('items')
  const { setStatus, update, remove, statuses, wf } = useItemActions(project)
  const { upload } = useFileActions()
  const [draft, setDraft] = useState<Item | undefined>(item)
  const [preview, setPreview] = useState<FileRow | null>(null)
  const [contractOpen, setContractOpen] = useState(false)

  useEffect(() => setDraft(item), [item])

  const own = useMemo(() => files.filter((f) => item && f.entity_type === 'item' && f.entity_id === item.id), [files, item])
  const versions = own.filter((f) => f.kind === 'version').sort((a, b) => (b.version ?? 0) - (a.version ?? 0))
  const briefs = own.filter((f) => f.kind === 'brief')
  const others = own.filter((f) => f.kind !== 'version' && f.kind !== 'brief')
  const income = useMemo(() => (item ? attributeIncome(docs, allItems).filter((e) => e.itemId === item.id) : []), [docs, allItems, item])
  const log = activity.filter((a) => item && a.item_id === item.id).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))

  if (!item || !draft) return <Drawer open={false} onOpenChange={() => {}} title="">{null}</Drawer>

  const save = (patch: Partial<Item>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d))
    update(item.id, patch)
  }
  const blurSave = (key: keyof Item) => () => {
    if ((draft as any)[key] !== (item as any)[key]) update(item.id, { [key]: (draft as any)[key] } as Partial<Item>)
  }

  const saveMeta = (patch: Partial<ItemMeta>) => save({ meta: { ...itemMeta(draft), ...patch } })
  const { contract, inherited } = contractOf(draft, project)
  const placements = placementsOf(draft)
  const incomeTotals = sumIncome(income)
  const statusOptions = statuses.map((s) => ({ value: s.id, label: s.name, group: idx.stageById.get(s.stage_id)?.name }))
  const label = wf?.item_label ?? 'Cue'

  return (
    <Drawer
      open={!!item}
      onOpenChange={(o) => !o && onClose()}
      title={
        <input
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          onBlur={blurSave('title')}
          className="w-full bg-transparent text-[16px] font-semibold outline-none focus:underline decoration-border underline-offset-4"
          aria-label={`Título del ${label.toLowerCase()}`}
        />
      }
      subtitle={`${label}${item.number ? ` #${item.number}` : ''} · ${project.name}`}
      width="max-w-2xl"
      actions={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Eliminar ${label.toLowerCase()}`}
          onClick={async () => {
            if (await remove(item)) onClose()
          }}
        >
          <Trash2 className="size-4" />
        </Button>
      }
    >
      <div className="space-y-7">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <Select label="Estado" value={draft.status_id ?? ''} onChange={(e) => e.target.value && (setDraft({ ...draft, status_id: e.target.value }), setStatus(item, e.target.value))} options={statusOptions} wrapClass="col-span-2 md:col-span-1" />
          <Input
            label="Entregada el"
            type="date"
            value={draft.due_date ?? ''}
            onChange={(e) => save({ due_date: e.target.value || null })}
            hint={project.due_date ? `Límite del proyecto: ${fmtShort(project.due_date)}` : 'Se pone sola al enviarla'}
          />
          <Input label="Nº" type="number" min={0} value={draft.number ?? ''} onChange={(e) => setDraft({ ...draft, number: e.target.value === '' ? null : Number(e.target.value) })} onBlur={blurSave('number')} />
          <Input label="Duración" placeholder="2:30" value={draft.duration ?? ''} onChange={(e) => setDraft({ ...draft, duration: e.target.value })} onBlur={blurSave('duration')} className="tabular" />
          <Input label="BPM" type="number" min={0} value={draft.bpm ?? ''} onChange={(e) => setDraft({ ...draft, bpm: e.target.value === '' ? null : Number(e.target.value) })} onBlur={blurSave('bpm')} />
          <Select label="Tonalidad" value={draft.musical_key ?? ''} onChange={(e) => save({ musical_key: e.target.value || null })} options={MUSICAL_KEYS.map((k) => ({ value: k, label: k }))} placeholder="—" />
          <AmountInput label="Fee" value={draft.fee} onChange={(n) => setDraft({ ...draft, fee: n || null })} onCommit={(n) => n !== (item.fee ?? 0) && update(item.id, { fee: n || null })} currency={project.currency} placeholder="—" />
          <Input label="ISRC" value={draft.isrc ?? ''} onChange={(e) => setDraft({ ...draft, isrc: e.target.value })} onBlur={blurSave('isrc')} className="mono" />
          <Input label="ISWC" value={draft.iswc ?? ''} onChange={(e) => setDraft({ ...draft, iswc: e.target.value })} onBlur={blurSave('iswc')} className="mono" />
          <div className="col-span-2 flex flex-col gap-1.5 md:col-span-3">
            <span className="text-[12px] font-medium text-muted">Contrato</span>
            <button
              type="button"
              onClick={() => setContractOpen(true)}
              className={cn(
                'press flex min-h-10 w-full items-center gap-2.5 rounded-control border px-3 py-1.5 text-left text-[13.5px]',
                contract?.status === 'signed' ? 'border-transparent bg-success-soft text-success' : contract?.status === 'pending' ? 'border-transparent bg-warning-soft text-warning' : 'border-border bg-panel text-muted hover:text-text',
              )}
            >
              <FileSignature className="size-4 shrink-0" />
              <span className="shrink-0 font-semibold">{contract ? CONTRACT_LABEL[contract.status] : 'Sin contrato'}</span>
              <span className="min-w-0 flex-1 truncate text-right text-[12px] font-medium opacity-80">
                {[contract?.date && contract.status === 'signed' ? fmtShort(contract.date) : null, contract?.party, inherited ? 'el del proyecto' : null].filter(Boolean).join(' · ') || 'Marcar'}
              </span>
            </button>
          </div>
        </div>

        <Textarea label="Notas" placeholder="Referencias, instrumentación, timecodes, indicaciones del director…" value={draft.notes ?? ''} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} onBlur={blurSave('notes')} rows={4} />

        <FeedbackSection rounds={feedbackOf(draft)} onChange={(feedback) => save({ feedback })} />

        <Section title="Placements" icon={<Tv />} count={placements.length}>
          {!placements.length && <p className="text-[13px] text-faint">¿Ha sonado en TV, en internet, en un anuncio…? Añádelo aquí: se combina con cualquier estado y se ve en el tablero y en Proyectos.</p>}
          <PlacementList placements={placements} songTitle={draft.title} onChange={(p) => saveMeta({ placements: p })} />
        </Section>

        <Section title="Ingresos" icon={<Banknote />}>
          {income.length > 0 && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
              <span>
                Total <b className="amount">{money(incomeTotals.total)}</b>
              </span>
              {incomeTotals.licenses !== 0 && <span className="text-muted">Licencias y trabajos {money(incomeTotals.licenses)}</span>}
              {incomeTotals.royalties !== 0 && <span className="text-muted">Royalties y derechos {money(incomeTotals.royalties)}</span>}
            </div>
          )}
          <IncomeLines entries={income} empty={<p className="text-[13px] text-faint">Nada vinculado todavía. En cada factura o liquidación puedes asignar una línea a esta canción, o elegir la factura en un placement.</p>} />
        </Section>

        <Section title="Versiones" icon={<Music />} count={versions.length}>
          <DropZone
            compact
            accept="audio/*,.wav,.mp3,.aif,.aiff,.flac,.m4a"
            label={versions.length ? `Subir v${(versions[0]?.version ?? 0) + 1}` : 'Sube la primera versión (v1)'}
            hint="MP3 o WAV · hasta 50 MB por archivo"
            onFiles={async (fs) => {
              let v = versions[0]?.version ?? 0
              for (const f of fs) await upload(f, { entity_type: 'item', entity_id: item.id, project_id: project.id, kind: 'version', version: ++v })
            }}
          />
          <div className="space-y-2.5">
            {versions.map((f, i) => (
              <VersionCard key={f.id} file={f} latest={i === 0} />
            ))}
          </div>
        </Section>

        <Section title="Brief" icon={<FileText />} count={briefs.length}>
          {briefs.map((f) => (
            <FileLine key={f.id} file={f} onPreview={setPreview} />
          ))}
          <DropZone compact accept="application/pdf,image/*,.pdf,.doc,.docx,.txt" label="Añadir brief" hint="PDF, imagen o documento" onFiles={(fs) => fs.forEach((f) => upload(f, { entity_type: 'item', entity_id: item.id, project_id: project.id, kind: 'brief' }))} />
        </Section>

        <Section title="Stems" icon={<Layers />}>
          <StemsLink url={itemMeta(draft).stems_url} onChange={(stems_url) => saveMeta({ stems_url })} />
        </Section>

        <Section title="Otros archivos" icon={<Paperclip />} count={others.length}>
          {others.map((f) => (
            <FileLine key={f.id} file={f} onPreview={setPreview} />
          ))}
          <DropZone compact label="Añadir referencias o partituras" onFiles={(fs) => fs.forEach((f) => upload(f, { entity_type: 'item', entity_id: item.id, project_id: project.id, kind: /stem/i.test(f.name) ? 'stem' : 'reference' }))} />
        </Section>

        <Section title="Actividad" icon={<Clock />}>
          {log.length ? (
            <ol className="space-y-2 border-l border-border-soft pl-4">
              {log.slice(0, 20).map((a) => (
                <li key={a.id} className="relative text-[13px]">
                  <span className="absolute -left-[19.5px] top-1.5 size-2 rounded-full bg-border" />
                  <span className="text-muted">{a.message}</span>
                  <span className="ml-2 text-[12px] text-faint">{fmtDate(a.created_at, "d MMM, HH:mm")}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[13px] text-faint">Sin actividad todavía.</p>
          )}
        </Section>
      </div>
      <FilePreview file={preview} onClose={() => setPreview(null)} />
      <ContractModal
        open={contractOpen}
        onOpenChange={setContractOpen}
        title={`Contrato de «${draft.title}»`}
        value={itemMeta(draft).contract}
        inheritedHint={project.meta?.contract ? `Vale el contrato del proyecto: ${CONTRACT_LABEL[project.meta.contract.status].toLowerCase()}.` : 'El proyecto no tiene contrato marcado.'}
        onSave={(c) => saveMeta({ contract: c })}
        files={files}
        target={{ entity_type: 'item', entity_id: item.id, project_id: project.id }}
      />
    </Drawer>
  )
}
