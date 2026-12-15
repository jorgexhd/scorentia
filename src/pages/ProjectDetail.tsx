import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Archive, ArchiveRestore, Check, ChevronLeft, Clock, FileText, Headphones, Layers, ListPlus, MessageSquareText, Music, MoreHorizontal, Pencil, Plus, Receipt, Trash2, Wand2, FileSignature, Paperclip } from 'lucide-react'
import { useMutations, useRows } from '@/hooks/useData'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { db } from '@/lib/db'
import { cn, fmtDate, fmtShort, money, relativeDue, daysUntil } from '@/lib/format'
import { firstStatusOfStage, isDeliveredStage, projectProgress, projectStage } from '@/lib/projects'
import { docPayState, docRate, docTotals, expenseTotals } from '@/lib/tax'
import { attributeIncome, contractOf, contractSummary, incomeBy, itemMeta, listenTarget, placementsOf, projectMeta, sumIncome, type IncomeEntry } from '@/lib/catalog'
import { DOC_TYPE, PAY_STATE, QUOTE_STATE } from '@/lib/labels'
import type { FileKind, FileRow, Item, Project, ProjectMeta } from '@/lib/types'
import { Badge, Button, Card, CardHeader, EmptyState, Input, Money, PageSkeleton, Progress, Segmented, Select, Stat, Table, Tabs, Textarea, toneBg, toneOf } from '@/components/ui'
import { Menu, Modal, useConfirm } from '@/components/ui/overlay'
import { KanbanBoard } from '@/components/Kanban'
import { CoverSlot, DropZone, FileLine, FilePreview, useFileActions } from '@/components/files'
import { feedbackCounts } from '@/lib/feedback'
import { Markdown } from '@/components/Markdown'
import { ItemDrawer } from '@/components/projects/ItemDrawer'
import { useItemActions } from '@/components/projects/itemActions'
import { ProjectFormModal } from '@/components/projects/ProjectForm'
import { Sleeve } from '@/components/projects/Sleeve'
import { ContractChip, ContractModal, IncomeLines, ListenPanel, PlacementMini } from '@/components/projects/Catalog'

type Tab = 'board' | 'brief' | 'list' | 'listen' | 'files' | 'finance' | 'activity'

export default function ProjectDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const { rows: projects, loading } = useRows('projects')
  const { rows: allItems } = useRows('items')
  const { rows: files } = useRows('files')
  const { rows: contacts } = useRows('contacts')
  const { rows: activity } = useRows('activity')
  const { rows: docs } = useRows('sales_docs')
  const { idx } = useWorkflowIndex()
  const pm = useMutations('projects')
  const confirm = useConfirm()
  const project = projects.find((p) => p.id === id)
  const actions = useItemActions(project)
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'board')
  const [group, setGroup] = useState<'stage' | 'status'>(() => (localStorage.getItem('scorentia.board.group') as 'stage' | 'status') || 'stage')
  const [editing, setEditing] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [contractOpen, setContractOpen] = useState(false)
  const openCue = params.get('cue')

  const items = useMemo(() => allItems.filter((i) => i.project_id === id).sort((a, b) => a.position - b.position), [allItems, id])
  const filesByItem = useMemo(() => {
    const m = new Map<string, FileRow[]>()
    for (const f of files) if (f.entity_type === 'item') m.set(f.entity_id, [...(m.get(f.entity_id) ?? []), f])
    return m
  }, [files])

  const income = useMemo(() => attributeIncome(docs, allItems).filter((e) => e.projectId === id), [docs, allItems, id])

  if (loading) return <PageSkeleton />
  if (!project)
    return (
      <EmptyState
        title="Proyecto no encontrado"
        description="Puede que se haya eliminado."
        action={
          <Button onClick={() => nav('/proyectos')} icon={<ChevronLeft className="size-4" />}>
            Volver a proyectos
          </Button>
        }
      />
    )

  const wf = actions.wf
  const label = wf?.item_label ?? 'Cue'
  const labelPlural = wf?.item_label_plural ?? 'Cues'
  const { stage, manual } = projectStage(project, items, idx)
  const progress = projectProgress(items, wf, idx)
  const client = contacts.find((c) => c.id === project.client_id)
  const covers = files.filter((f) => f.entity_type === 'project' && f.entity_id === project.id && f.kind === 'cover')
  const feedbackPending = items.reduce((s, i) => s + feedbackCounts(i).pending, 0)
  const statusesOfWf = actions.statuses
  const meta = projectMeta(project)
  const saveMeta = (patch: Partial<ProjectMeta>) => pm.update(project.id, { meta: { ...meta, ...patch } })
  const contract = contractSummary(project, items)
  const incomeTotals = sumIncome(income)
  const placementCount = items.reduce((s, i) => s + placementsOf(i).length, 0)
  const listen = meta.listen ?? []
  const openItem = items.find((i) => i.id === openCue)
  const setCue = (cueId: string | null) => {
    const p = new URLSearchParams(params)
    if (cueId) p.set('cue', cueId)
    else p.delete('cue')
    setParams(p, { replace: true })
  }

  function setTab2(t: Tab) {
    setTab(t)
    const p = new URLSearchParams(params)
    p.set('tab', t)
    setParams(p, { replace: true })
  }

  const columns =
    group === 'stage'
      ? idx.stages.map((s) => ({ id: s.id, title: s.name, tone: toneOf(s.color) }))
      : statusesOfWf.map((s) => ({ id: s.id, title: s.name, tone: toneOf(idx.stageById.get(s.stage_id)?.color) }))

  const cards = items.map((i) => {
    const st = i.status_id ? idx.statusById.get(i.status_id) : undefined
    return { id: i.id, position: i.position, columnId: group === 'stage' ? (st?.stage_id ?? idx.stages[0]?.id ?? '') : (i.status_id ?? statusesOfWf[0]?.id ?? ''), item: i }
  })

  const incomeByItem = incomeBy(income, 'itemId')
  const stageCounts = idx.stages.map((s) => ({ s, n: cards.filter((c) => idx.statusById.get(c.item.status_id ?? '')?.stage_id === s.id || (!c.item.status_id && s === idx.stages[0])).length }))

  async function deleteProject() {
    const ok = await confirm({
      title: `¿Eliminar «${project!.name}»?`,
      description: `Se eliminarán sus ${items.length} ${labelPlural.toLowerCase()}, versiones y archivos. Las facturas y gastos vinculados se conservan.`,
      confirmLabel: 'Eliminar proyecto',
      danger: true,
    })
    if (!ok) return
    const own = files.filter((f) => f.project_id === project!.id)
    await db.storage.remove(own.map((f) => f.path)).catch(() => {})
    await pm.remove(project!.id)
    nav('/proyectos')
  }

  return (
    <div>
      <Link to="/proyectos" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-text">
        <ChevronLeft className="size-4" /> Proyectos
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <CoverSlot projectId={project.id} covers={covers} size="xl" fallback={<Sleeve title={project.name} seed={project.id} colorKey={project.client_id ?? project.id} variant="thumb" />} />
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] md:text-[30px] font-semibold tracking-tight">{project.name}</h1>
            {stage && (
              <span className={cn('inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-panel', toneBg[toneOf(stage.color)])}>{stage.name}</span>
            )}
            {manual && <span className="text-[12px] text-faint">fijado manualmente</span>}
            {project.archived && <Badge>Archivado</Badge>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ContractChip state={contract.state} signed={contract.signed} total={contract.total} date={contract.own?.status === 'signed' ? contract.own.date : null} onClick={() => setContractOpen(true)} />
            {placementCount > 0 && (
              <button type="button" onClick={() => setTab2('list')} className="rounded-full" title="Ver las canciones con placement">
                <PlacementMini count={placementCount} size="md" />
              </button>
            )}
            {listen[0] && (
              <a href={listen[0].url} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-[12.5px] font-semibold text-accent hover:brightness-95 dark:hover:brightness-125">
                <Headphones className="size-3.5" /> Escuchar
              </a>
            )}
          </div>
          <p className="mt-1 text-muted">
            {client ? (
              <Link to={`/contactos/${client.id}`} className="hover:text-text hover:underline">
                {client.name}
              </Link>
            ) : (
              'Sin cliente'
            )}
            {project.type && ` · ${project.type}`}
            {wf && ` · ${wf.name}`}
          </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
            Editar
          </Button>
          <Menu
            trigger={
              <Button size="icon" aria-label="Más acciones">
                <MoreHorizontal className="size-4" />
              </Button>
            }
            items={[
              { label: 'Crear factura', icon: <FileText />, onSelect: () => nav(`/ventas/nuevo?tipo=invoice&proyecto=${project.id}`) },
              { label: 'Crear presupuesto', icon: <FileSignature />, onSelect: () => nav(`/ventas/nuevo?tipo=quote&proyecto=${project.id}`) },
              { label: 'Añadir gasto', icon: <Receipt />, onSelect: () => nav(`/gastos?nuevo=1&proyecto=${project.id}`) },
              { label: 'Contrato…', icon: <FileSignature />, onSelect: () => setContractOpen(true) },
              { separator: true, label: '' },
              ...idx.stages.map((s) => ({ label: `Fijar estado: ${s.name}`, icon: <span className="block size-2 rounded-full bg-current" />, onSelect: () => pm.update(project.id, { stage_override: s.id }) })),
              { label: 'Estado automático (según cues)', icon: <Wand2 />, onSelect: () => pm.update(project.id, { stage_override: null }), disabled: !project.stage_override },
              { separator: true, label: '' },
              project.archived
                ? { label: 'Desarchivar', icon: <ArchiveRestore />, onSelect: () => pm.update(project.id, { archived: false }) }
                : { label: 'Archivar', icon: <Archive />, onSelect: () => pm.update(project.id, { archived: true }) },
              { label: 'Eliminar proyecto', icon: <Trash2 />, danger: true, onSelect: deleteProject },
            ]}
          />
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4">
          <div className="text-[12px] text-muted">Progreso</div>
          <div className="mt-1 text-[22px] font-semibold tabular">{Math.round(progress * 100)} %</div>
          <Progress value={progress} tone={toneOf(stage?.color)} className="mt-2" />
        </div>
        <div className="card p-4">
          <div className="text-[12px] text-muted">{labelPlural}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular">{items.length}</span>
            {feedbackPending > 0 && <span className="text-[12px] text-warning">{feedbackPending} punto{feedbackPending === 1 ? '' : 's'} de feedback</span>}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] text-faint">
            {stageCounts
              .filter((x) => x.n)
              .map(({ s, n }) => (
                <span key={s.id}>
                  {n} {s.name.toLowerCase()}
                </span>
              ))}
          </div>
        </div>
        <Stat label="Fecha límite" value={project.due_date ? fmtShort(project.due_date) : '—'} hint={project.due_date ? ((daysUntil(project.due_date) ?? 0) >= 14 ? `en ${daysUntil(project.due_date)} días` : relativeDue(project.due_date)) : 'Sin fecha'} tone={daysUntil(project.due_date) !== null && daysUntil(project.due_date)! < 0 && !isDeliveredStage(stage, idx) ? 'danger' : undefined} />
        {incomeTotals.total !== 0 ? (
          <Stat
            label="Ingresos"
            value={money(incomeTotals.total)}
            hint={project.budget ? `Presupuesto ${money(project.budget, project.currency)}` : incomeTotals.royalties ? `${money(incomeTotals.royalties)} en royalties` : `${incomeTotals.count} factura${incomeTotals.count === 1 ? '' : 's'}`}
            onClick={() => setTab2('finance')}
          />
        ) : (
          <Stat label="Presupuesto" value={project.budget ? money(project.budget, project.currency) : '—'} hint={project.start_date ? `Inicio ${fmtShort(project.start_date)}` : undefined} />
        )}
      </div>

      <Tabs
        value={tab}
        onChange={setTab2}
        tabs={[
          { value: 'board', label: 'Tablero' },
          { value: 'brief', label: 'Brief' },
          { value: 'list', label: 'Lista', count: items.length },
          { value: 'listen', label: 'Escucha', count: listen.length },
          { value: 'files', label: 'Archivos', count: files.filter((f) => f.project_id === project.id).length },
          { value: 'finance', label: 'Finanzas' },
          { value: 'activity', label: 'Actividad' },
        ]}
        className="mb-5"
      />

      {tab === 'board' && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-faint">Agrupar por</span>
            <Segmented
              size="sm"
              value={group}
              onChange={(g) => {
                setGroup(g)
                localStorage.setItem('scorentia.board.group', g)
              }}
              options={[
                { value: 'stage', label: 'Estado general' },
                { value: 'status', label: 'Estado detallado' },
              ]}
            />
            <div className="flex-1" />
            <Button size="sm" variant="ghost" icon={<ListPlus className="size-4" />} onClick={() => setBulk(true)}>
              Añadir varios
            </Button>
          </div>
          {items.length === 0 && (
            <div className="card mb-4">
              <EmptyState
                icon={<Music className="size-5" />}
                title={`Añade los ${labelPlural.toLowerCase()} del proyecto`}
                description={`Cada ${label.toLowerCase()} avanza por los estados de la plantilla «${wf?.name ?? ''}». Puedes pegar una lista entera de títulos de una vez.`}
                action={
                  <Button variant="primary" icon={<ListPlus className="size-4" />} onClick={() => setBulk(true)}>
                    Añadir {labelPlural.toLowerCase()}
                  </Button>
                }
              />
            </div>
          )}
          <KanbanBoard
            columns={columns.map((c, i) => ({
              ...c,
              footer: <QuickAddItem label={label} onAdd={(t) => actions.create([t], group === 'status' ? c.id : firstStatusOfStage(wf?.id, c.id, idx)?.id)} autoShow={i === 0 && items.length === 0} />,
            }))}
            cards={cards}
            onMove={(cardId, col, position) => {
              const item = items.find((i) => i.id === cardId)
              if (!item) return
              if (group === 'status') actions.setStatus(item, col, { position })
              else {
                const cur = item.status_id ? idx.statusById.get(item.status_id) : undefined
                if (cur?.stage_id === col) actions.update(item.id, { position })
                else {
                  const st = firstStatusOfStage(wf?.id, col, idx)
                  if (st) actions.setStatus(item, st.id, { position })
                }
              }
            }}
            renderCard={(card, dragging) => <ItemCard item={card.item} project={project} files={filesByItem.get(card.item.id) ?? []} showStatus={group === 'stage'} dragging={dragging} onOpen={() => setCue(card.item.id)} currency={project.currency} />}
          />
        </>
      )}

      {tab === 'list' && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[13px] text-muted">
              {items.length} {labelPlural.toLowerCase()}
            </span>
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setBulk(true)}>
              Añadir
            </Button>
          </div>
          <Table>
            <thead>
              <tr>
                <th className="w-12">#</th>
                <th>Título</th>
                <th className="w-64">Estado</th>
                <th>Entregada</th>
                <th>Duración</th>
                <th className="num">Versiones</th>
                <th className="num">Feedback</th>
                <th>Contrato</th>
                <th>Placements</th>
                <th className="num">Fee</th>
                <th className="num">Ingresos</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const versions = (filesByItem.get(i.id) ?? []).filter((f) => f.kind === 'version')
                return (
                  <tr key={i.id}>
                    <td className="text-faint tabular">{i.number ?? ''}</td>
                    <td>
                      <button className="font-medium hover:underline text-left" onClick={() => setCue(i.id)}>
                        {i.title}
                      </button>
                      <StemsChip item={i} className="ml-2 align-middle text-[12px]" />
                    </td>
                    <td>
                      <Select
                        value={i.status_id ?? ''}
                        onChange={(e) => e.target.value && actions.setStatus(i, e.target.value)}
                        options={statusesOfWf.map((s) => ({ value: s.id, label: s.name, group: idx.stageById.get(s.stage_id)?.name }))}
                        className="h-8"
                        aria-label={`Estado de ${i.title}`}
                      />
                    </td>
                    <td className="text-muted whitespace-nowrap">{i.due_date ? fmtShort(i.due_date) : '—'}</td>
                    <td className="text-muted tabular">{i.duration ?? '—'}</td>
                    <td className="num">{versions.length ? `v${Math.max(...versions.map((v) => v.version ?? 1))}` : '—'}</td>
                    <td className="num">
                      <FeedbackChip item={i} empty="—" />
                    </td>
                    <td>
                      <SongContract item={i} project={project} />
                    </td>
                    <td>{placementsOf(i).length ? <PlacementMini count={placementsOf(i).length} /> : <span className="text-faint">—</span>}</td>
                    <td className="num">{i.fee ? money(i.fee, project.currency) : '—'}</td>
                    <td className="num">{incomeByItem.get(i.id) ? money(sumIncome(incomeByItem.get(i.id)!).total) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
          {!items.length && <EmptyState title={`Sin ${labelPlural.toLowerCase()}`} />}
        </Card>
      )}

      {tab === 'brief' && <ProjectBrief
          projectId={project.id}
          description={project.description}
          covers={covers}
          onSave={(description) => pm.update(project.id, { description })}
          coverFallback={<Sleeve title={project.name} seed={project.id} colorKey={project.client_id ?? project.id} subtitle={client?.name} />}
        />}
      {tab === 'listen' && <ListenPanel links={listen} projectName={project.name} onChange={(l) => saveMeta({ listen: l })} />}
      {tab === 'files' && <ProjectFiles projectId={project.id} items={items} />}
      {tab === 'finance' && <ProjectFinance project={project} items={items} income={income} onOpenCue={(cid) => setCue(cid)} />}
      {tab === 'activity' && (
        <Card className="p-5">
          {activity.filter((a) => a.project_id === project.id).length ? (
            <ol className="space-y-3 border-l border-border-soft pl-5">
              {activity
                .filter((a) => a.project_id === project.id)
                .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
                .slice(0, 100)
                .map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[24.5px] top-1.5 size-2 rounded-full bg-border" />
                    <div className="text-[13px]">{a.message}</div>
                    <div className="text-[12px] text-faint">{fmtDate(a.created_at, "EEEE d MMM yyyy, HH:mm")}</div>
                  </li>
                ))}
            </ol>
          ) : (
            <EmptyState icon={<Clock className="size-5" />} title="Sin actividad" description="Los cambios de estado, versiones y archivos aparecerán aquí." />
          )}
        </Card>
      )}

      <ItemDrawer item={openItem} project={project} onClose={() => setCue(null)} />
      <ProjectFormModal open={editing} onOpenChange={setEditing} initial={project} />
      <ContractModal
        open={contractOpen}
        onOpenChange={setContractOpen}
        title={`Contrato de «${project.name}»`}
        value={meta.contract}
        onSave={(c) => saveMeta({ contract: c })}
        files={files}
        target={{ entity_type: 'project', entity_id: project.id, project_id: project.id }}
      />
      <BulkAddModal open={bulk} onOpenChange={setBulk} labelPlural={labelPlural} onAdd={(titles) => actions.create(titles)} />
    </div>
  )
}

function SongContract({ item, project }: { item: Item; project: Project }) {
  const { contract, inherited } = contractOf(item, project)
  if (!contract) return <span className="text-faint">—</span>
  return (
    <Badge tone={contract.status === 'signed' ? 'success' : 'warning'} className={cn(inherited && 'opacity-70')}>
      {contract.status === 'signed' ? 'Firmado' : 'Por firmar'}
      {inherited ? ' (proyecto)' : ''}
    </Badge>
  )
}

/** Acceso directo a la carpeta de stems (no abre la ficha ni arrastra la tarjeta). */
function StemsChip({ item, className }: { item: Item; className?: string }) {
  const url = itemMeta(item).stems_url
  if (!url) return null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full text-faint hover:text-accent', className)}
      title={`Abrir los stems (${listenTarget(url).platform})`}
      aria-label={`Abrir los stems de «${item.title}»`}
    >
      <Layers className="size-3" />
      Stems
    </a>
  )
}

function ItemCard({ item, project, files, showStatus, dragging, onOpen, currency }: { item: Item; project: Project; files: FileRow[]; showStatus: boolean; dragging?: boolean; onOpen: () => void; currency: string }) {
  const { idx } = useWorkflowIndex()
  const st = item.status_id ? idx.statusById.get(item.status_id) : undefined
  const stage = st ? idx.stageById.get(st.stage_id) : undefined
  const versions = files.filter((f) => f.kind === 'version')
  const lastV = versions.length ? Math.max(...versions.map((v) => v.version ?? 1)) : 0
  const briefs = files.filter((f) => f.kind === 'brief').length
  const placements = placementsOf(item).length
  const own = contractOf(item, project)
  const songContract = own.inherited ? null : own.contract
  return (
    <div
      onClick={() => !dragging && onOpen()}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className={cn('cursor-pointer rounded-[10px] border border-border-soft bg-raised p-3 transition-[border-color,box-shadow] duration-150 hover:border-border', dragging && 'border-border shadow-[var(--shadow)]')}
    >
      <div className="flex items-start gap-2">
        {item.number != null && <span className="mt-px text-[12px] text-faint tabular">{String(item.number).padStart(2, '0')}</span>}
        <span className="flex-1 text-[13px] font-medium leading-snug">{item.title}</span>
      </div>
      {((showStatus && st) || placements > 0 || songContract) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {showStatus && st && (
            <Badge tone={toneOf(stage?.color)} className="h-5 max-w-full text-[11px]">
              <span className="min-w-0 truncate" title={st.name}>
                {st.name}
              </span>
            </Badge>
          )}
          <PlacementMini count={placements} />
          {songContract && (
            <span className={cn('inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold', songContract.status === 'signed' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')} title={songContract.status === 'signed' ? 'Contrato firmado' : 'Contrato pendiente de firma'}>
              <FileSignature className="size-3" />
              {songContract.status === 'signed' ? 'Firmado' : 'Por firmar'}
            </span>
          )}
        </div>
      )}
      {(item.due_date || lastV > 0 || briefs > 0 || item.fee || item.duration || feedbackCounts(item).total > 0 || itemMeta(item).stems_url) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-faint">
          {item.due_date && (
            <span className="inline-flex items-center gap-1" title={`Entregada el ${fmtDate(item.due_date, "d 'de' MMMM 'de' yyyy")}`}>
              <Check className="size-3" />
              {fmtShort(item.due_date)}
            </span>
          )}
          {item.duration && <span className="tabular">{item.duration}</span>}
          {lastV > 0 && (
            <span className="inline-flex items-center gap-1">
              <Music className="size-3" />v{lastV}
            </span>
          )}
          {briefs > 0 && (
            <span className="inline-flex items-center gap-1" title="Brief adjunto">
              <Paperclip className="size-3" />
              {briefs}
            </span>
          )}
          <FeedbackChip item={item} />
          <StemsChip item={item} />
          {item.fee ? <span className="ml-auto tabular">{money(item.fee, currency, { decimals: 0 })}</span> : null}
        </div>
      )}
    </div>
  )
}

function QuickAddItem({ label, onAdd, autoShow }: { label: string; onAdd: (title: string) => void; autoShow?: boolean }) {
  const [open, setOpen] = useState(!!autoShow)
  const [title, setTitle] = useState('')
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-[13px] text-faint hover:bg-hover hover:text-text">
        <Plus className="size-3.5" /> Añadir {label.toLowerCase()}
      </button>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (title.trim()) onAdd(title.trim())
        setTitle('')
      }}
    >
      <Input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title && setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        placeholder={`Título del ${label.toLowerCase()} y Enter`}
        className="h-8"
      />
    </form>
  )
}

function BulkAddModal({ open, onOpenChange, onAdd, labelPlural }: { open: boolean; onOpenChange: (o: boolean) => void; onAdd: (t: string[]) => void; labelPlural: string }) {
  const [text, setText] = useState('')
  const titles = text.split('\n').map((t) => t.replace(/^\s*\d+[.)-]?\s+/, '').trim()).filter(Boolean)
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Añadir ${labelPlural.toLowerCase()}`}
      description="Un título por línea. Si pegas una tracklist numerada, se quitan los números."
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!titles.length}
            onClick={() => {
              onAdd(titles)
              setText('')
              onOpenChange(false)
            }}
          >
            Añadir {titles.length || ''}
          </Button>
        </>
      }
    >
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} autoFocus placeholder={'1. Main Title\n2. Rise of the Fallen\n3. Last Stand'} />
    </Modal>
  )
}

function ProjectFiles({ projectId, items }: { projectId: string; items: Item[] }) {
  const { rows: files } = useRows('files')
  const { upload } = useFileActions()
  const [kind, setKind] = useState<FileKind>('brief')
  const [preview, setPreview] = useState<FileRow | null>(null)
  const projectFiles = files.filter((f) => f.entity_type === 'project' && f.entity_id === projectId).sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  const itemFiles = files.filter((f) => f.entity_type === 'item' && f.project_id === projectId)
  const itemTitle = new Map(items.map((i) => [i.id, i.title]))
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Documentos del proyecto" subtitle="Brief general, contrato, referencias, cue sheet…" />
        <div className="space-y-3 px-4 pb-4">
          <div className="flex items-center gap-2">
            <Select
              value={kind}
              onChange={(e) => setKind(e.target.value as FileKind)}
              options={[
                { value: 'brief', label: 'Brief' },
                { value: 'contract', label: 'Contrato' },
                { value: 'reference', label: 'Referencia' },
                { value: 'other', label: 'Otro' },
              ]}
              className="w-40"
              aria-label="Tipo de archivo"
            />
            <div className="flex-1">
              <DropZone compact onFiles={(fs) => fs.forEach((f) => upload(f, { entity_type: 'project', entity_id: projectId, project_id: projectId, kind }))} />
            </div>
          </div>
          {projectFiles.map((f) => (
            <FileLine key={f.id} file={f} onPreview={setPreview} />
          ))}
          {!projectFiles.length && <p className="py-4 text-center text-[13px] text-faint">Aún no hay documentos.</p>}
        </div>
      </Card>
      <Card>
        <CardHeader title="Archivos de los cues" subtitle="Versiones, briefs y otros archivos subidos en cada cue o canción" />
        <div className="px-4 pb-4">
          {itemFiles
            .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
            .map((f) => (
              <FileLine key={f.id} file={f} onPreview={setPreview} extra={<span className="hidden text-[12px] text-faint md:block truncate max-w-36">{itemTitle.get(f.entity_id)}</span>} />
            ))}
          {!itemFiles.length && <p className="py-4 text-center text-[13px] text-faint">Sin archivos en los cues.</p>}
        </div>
      </Card>
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}

function ProjectFinance({ project, items, income, onOpenCue }: { project: Project; items: Item[]; income: IncomeEntry[]; onOpenCue: (id: string) => void }) {
  const nav = useNavigate()
  const { rows: docs } = useRows('sales_docs')
  const { rows: expenses } = useRows('expenses')
  const { rows: movements } = useRows('movements')
  const projectId = project.id
  const { budget, currency } = project
  const today = new Date().toISOString().slice(0, 10)
  const totals = sumIncome(income)
  // Facturas del proyecto: las suyas (presupuestos incluidos) y las que tienen alguna línea vinculada.
  const linked = new Set(income.map((e) => e.doc.id))
  const pdocs = docs.filter((d) => d.project_id === projectId || linked.has(d.id)).sort((a, b) => b.issue_date.localeCompare(a.issue_date))
  const shareOf = (docId: string) => income.filter((e) => e.doc.id === docId).reduce((s, e) => s + e.amount, 0)
  // Cobrado: la parte cobrada de cada factura, en proporción a lo que corresponde a este proyecto.
  const collected = pdocs.reduce((s, d) => {
    const base = docTotals(d).baseEur
    const share = shareOf(d.id)
    if (!base || !share) return s
    return s + docPayState(d, movements, today).paid * docRate(d) * (share / base)
  }, 0)
  const pexp = expenses.filter((e) => e.project_id === projectId && !e.recurrence)
  const spent = pexp.reduce((s, e) => s + expenseTotals(e).baseEur, 0)
  const fees = items.reduce((s, i) => s + Number(i.fee || 0), 0)
  const byItem = incomeBy(income, 'itemId')
  const songRows = items
    .map((i) => ({ i, t: sumIncome(byItem.get(i.id) ?? []), placements: placementsOf(i).length }))
    .filter((r) => r.t.total !== 0 || r.placements > 0)
    .sort((a, b) => b.t.total - a.t.total)
  const albumOnly = sumIncome(income.filter((e) => !e.itemId))
  const title = new Map(items.map((i) => [i.id, i.title]))
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Presupuesto" value={money(budget || fees, currency)} hint={budget ? 'Acordado' : fees ? 'Suma de fees de cues' : 'Sin presupuesto'} />
        <Stat label="Ingresos (base)" value={money(totals.total)} hint={totals.total ? `Licencias ${money(totals.licenses)} · royalties ${money(totals.royalties)}` : budget ? undefined : 'Nada vinculado todavía'} />
        <Stat label="Cobrado" value={money(collected)} hint={totals.total ? `Pendiente ${money(Math.max(0, totals.total - collected))}` : undefined} />
        <Stat label="Rentabilidad" value={money(totals.total - spent)} hint={`Gastos vinculados ${money(spent)}`} tone={totals.total - spent >= 0 ? 'success' : 'danger'} />
      </div>
      <Card>
        <CardHeader title="Ingresos por canción" subtitle="Licencias, sincronizaciones y royalties que has vinculado a cada canción o al álbum entero" />
        {songRows.length || albumOnly.total ? (
          <Table compact>
            <thead>
              <tr>
                <th>Canción</th>
                <th>Placements</th>
                <th className="num">Licencias y trabajos</th>
                <th className="num">Royalties y derechos</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {songRows.map(({ i, t, placements }) => (
                <tr key={i.id} className="cursor-pointer" onClick={() => onOpenCue(i.id)}>
                  <td className="font-medium">{i.title}</td>
                  <td>{placements ? <PlacementMini count={placements} /> : <span className="text-faint">—</span>}</td>
                  <td className="num">{t.licenses ? money(t.licenses) : '—'}</td>
                  <td className="num">{t.royalties ? money(t.royalties) : '—'}</td>
                  <td className="num font-semibold">{money(t.total)}</td>
                </tr>
              ))}
              {albumOnly.total !== 0 && (
                <tr>
                  <td className="text-muted">Todo el proyecto (sin canción concreta)</td>
                  <td />
                  <td className="num">{albumOnly.licenses ? money(albumOnly.licenses) : '—'}</td>
                  <td className="num">{albumOnly.royalties ? money(albumOnly.royalties) : '—'}</td>
                  <td className="num font-semibold">{money(albumOnly.total)}</td>
                </tr>
              )}
            </tbody>
          </Table>
        ) : (
          <p className="px-4 pb-5 text-[13px] text-faint">
            Aún no hay ingresos vinculados. Al crear una factura o liquidación, elige este proyecto o asigna cada línea a su canción (útil para repartir una liquidación de royalties entre varios álbumes). También puedes elegir la factura dentro de un placement.
          </p>
        )}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Facturas y presupuestos"
            action={
              <div className="flex gap-2">
                <Button size="sm" onClick={() => nav(`/ventas/nuevo?tipo=quote&proyecto=${projectId}`)}>
                  Presupuesto
                </Button>
                <Button size="sm" variant="primary" onClick={() => nav(`/ventas/nuevo?tipo=invoice&proyecto=${projectId}`)}>
                  Facturar
                </Button>
              </div>
            }
          />
          {pdocs.length ? (
            <Table compact>
              <tbody>
                {pdocs.map((d) => {
                  const ps = docPayState(d, movements, today)
                  const st = d.doc_type === 'quote' || d.doc_type === 'proforma' ? QUOTE_STATE[d.status] : PAY_STATE[ps.state]
                  const share = shareOf(d.id)
                  const partial = share !== 0 && Math.abs(share - docTotals(d).baseEur) > 0.01
                  return (
                    <tr key={d.id} className="cursor-pointer" onClick={() => nav(`/ventas/${d.id}`)}>
                      <td className="mono">{d.code ?? 'Borrador'}</td>
                      <td className="text-muted">{DOC_TYPE[d.doc_type].label}</td>
                      <td>{st && <Badge tone={st.tone}>{st.label}</Badge>}</td>
                      <td className="num">
                        {partial ? (
                          <span title={`De esta factura, ${money(share)} corresponden a este proyecto`}>
                            {money(share)} <span className="text-[11px] text-faint">de {money(docTotals(d).baseEur)}</span>
                          </span>
                        ) : (
                          <Money value={docTotals(d).total} currency={d.currency} />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </Table>
          ) : (
            <p className="px-4 pb-5 text-[13px] text-faint">Nada facturado todavía.</p>
          )}
        </Card>
        <Card>
          <CardHeader
            title="Gastos del proyecto"
            subtitle="Colaboradores, librerías, músicos…"
            action={
              <Button size="sm" onClick={() => nav(`/gastos?nuevo=1&proyecto=${projectId}`)}>
                Añadir gasto
              </Button>
            }
          />
          {pexp.length ? (
            <Table compact>
              <tbody>
                {pexp.map((e) => (
                  <tr key={e.id} className="cursor-pointer" onClick={() => nav(`/gastos?ver=${e.id}`)}>
                    <td>{e.concept}</td>
                    <td className="text-muted">{fmtShort(e.date)}</td>
                    <td className="num">
                      <Money value={expenseTotals(e).base} currency={e.currency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="px-4 pb-5 text-[13px] text-faint">Sin gastos vinculados.</p>
          )}
        </Card>
      </div>
      {income.length > 0 && (
        <Card>
          <CardHeader title="Detalle de ingresos" subtitle="Cada línea de factura que cuenta para este proyecto" />
          <div className="px-3 pb-3">
            <IncomeLines entries={income} empty={null} showItem={(iid) => (iid ? (title.get(iid) ?? null) : null)} />
          </div>
        </Card>
      )}
    </div>
  )
}

/** Puntos de feedback: pendientes en ámbar o todo hecho. */
function FeedbackChip({ item, empty = null }: { item: Item; empty?: ReactNode }) {
  const { total, pending } = feedbackCounts(item)
  if (!total) return <>{empty}</>
  return (
    <span className={cn('inline-flex items-center gap-1 tabular', pending ? 'text-warning' : 'text-success')} title={pending ? `${pending} de ${total} puntos de feedback pendientes` : 'Feedback hecho'}>
      <MessageSquareText className="size-3" />
      {pending ? `${pending}/${total}` : total}
    </span>
  )
}

function ProjectBrief({
  projectId,
  description,
  covers,
  onSave,
  coverFallback,
}: {
  projectId: string
  description: string | null
  covers: FileRow[]
  onSave: (d: string | null) => void
  coverFallback: ReactNode
}) {
  const { rows: files } = useRows('files')
  const { upload } = useFileActions()
  const [preview, setPreview] = useState<FileRow | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(description ?? '')
  const docs = files.filter((f) => f.entity_type === 'project' && f.entity_id === projectId && f.kind === 'brief')
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Card>
        <CardHeader
          title="Brief"
          subtitle="Lo que pide el publisher: estilo, referencias, duración, entrega…"
          action={
            editing ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onSave(draft.trim() || null)
                  setEditing(false)
                }}
              >
                Guardar
              </Button>
            ) : (
              <Button
                size="sm"
                icon={<Pencil className="size-3.5" />}
                onClick={() => {
                  setDraft(description ?? '')
                  setEditing(true)
                }}
              >
                Editar
              </Button>
            )
          }
        />
        <div className="px-4 pb-4">
          {editing ? (
            <Textarea autoFocus rows={16} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Pega aquí el brief" />
          ) : description ? (
            <Markdown text={description} breaks className="[overflow-wrap:anywhere]" />
          ) : (
            <p className="py-6 text-center text-[13px] text-faint">Sin brief todavía. Pulsa «Editar» para pegarlo o sube el documento.</p>
          )}
        </div>
      </Card>
      <div className="space-y-5">
        <Card className="p-4">
          <div className="mb-3 text-[13px] font-semibold">Portada</div>
          <CoverSlot projectId={projectId} covers={covers} size="lg" fallback={coverFallback} />
          <p className="mt-2 text-[12px] text-faint">Hasta que subas la real, se usa una generada con el color del publisher. Pulsa encima para subirla.</p>
        </Card>
        <Card className="p-4">
          <div className="mb-3 text-[13px] font-semibold">Documento del brief</div>
          <div className="space-y-2">
            {docs.map((f) => (
              <FileLine key={f.id} file={f} onPreview={setPreview} />
            ))}
            <DropZone compact accept="application/pdf,image/*,.pdf,.doc,.docx,.txt" label="Añadir brief" hint="PDF, imagen o documento" onFiles={(fs) => fs.forEach((f) => upload(f, { entity_type: 'project', entity_id: projectId, project_id: projectId, kind: 'brief' }))} />
          </div>
        </Card>
      </div>
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}
