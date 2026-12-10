import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Archive, CalendarDays, Columns3, FolderKanban, List, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useMutations, useRows } from '@/hooks/useData'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { cn, fmtShort, money, relativeDue, daysUntil } from '@/lib/format'
import { projectProgress, projectStage, projectWorkflow } from '@/lib/projects'
import type { Item, Project } from '@/lib/types'
import { Badge, Button, Checkbox, EmptyState, PageHeader, PageSkeleton, Progress, SearchInput, Segmented, Select, Table, toneOf } from '@/components/ui'
import { KanbanBoard } from '@/components/Kanban'
import { CoverSlot } from '@/components/files'
import type { FileRow } from '@/lib/types'
import { ProjectFormModal } from '@/components/projects/ProjectForm'
import { TrelloImport } from '@/components/projects/TrelloImport'

type View = 'board' | 'list'

export default function Projects() {
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const { rows: projects, loading } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: contacts } = useRows('contacts')
  const { rows: files } = useRows('files')
  const { idx } = useWorkflowIndex()
  const m = useMutations('projects')
  const [view, setView] = useState<View>(() => (localStorage.getItem('scorentia.projects.view') as View) || 'board')
  const [q, setQ] = useState('')
  const [client, setClient] = useState('')
  const [type, setType] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const creating = params.get('nuevo') === '1'

  const itemsByProject = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const it of items) map.set(it.project_id, [...(map.get(it.project_id) ?? []), it])
    return map
  }, [items])
  const contactName = useMemo(() => new Map(contacts.map((c) => [c.id, c.name])), [contacts])
  const coversByProject = useMemo(() => {
    const map = new Map<string, FileRow[]>()
    for (const f of files) if (f.entity_type === 'project' && f.kind === 'cover') map.set(f.entity_id, [...(map.get(f.entity_id) ?? []), f])
    return map
  }, [files])

  const enriched = useMemo(
    () =>
      projects
        .filter((p) => (showArchived ? true : !p.archived))
        .filter((p) => !client || p.client_id === client)
        .filter((p) => !type || p.type === type)
        .filter((p) => !q || `${p.name} ${contactName.get(p.client_id ?? '') ?? ''} ${p.type ?? ''} ${(p.tags ?? []).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
        .map((p) => {
          const its = itemsByProject.get(p.id) ?? []
          const wf = projectWorkflow(p, idx)
          const { stage, manual } = projectStage(p, its, idx)
          const doneCount = its.filter((i) => {
            const st = i.status_id ? idx.statusById.get(i.status_id) : undefined
            return st && idx.stageById.get(st.stage_id)?.is_done
          }).length
          return { p, its, wf, stage, manual, progress: projectProgress(its, wf, idx), doneCount }
        }),
    [projects, showArchived, client, type, q, contactName, itemsByProject, idx],
  )

  const cards = useMemo(
    () => enriched.map((e) => ({ id: e.p.id, columnId: e.stage?.id ?? '', position: e.p.position, e })),
    [enriched],
  )
  const columns = useMemo(() => idx.stages.map((s) => ({ id: s.id, title: s.name, tone: toneOf(s.color) })), [idx.stages])

  const setView2 = (v: View) => {
    setView(v)
    localStorage.setItem('scorentia.projects.view', v)
  }

  const types = [...new Set(projects.map((p) => p.type).filter(Boolean))] as string[]
  const clientsWithProjects = contacts.filter((c) => projects.some((p) => p.client_id === c.id))

  if (loading) return <PageSkeleton />

  return (
    <div>
      <PageHeader icon={<FolderKanban />} tone="accent"
        title="Proyectos"
        subtitle={`${enriched.filter((e) => !e.stage?.is_done).length} en curso · ${items.length} cues y canciones`}
        actions={
          <>
            <TrelloImport />
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nuevo proyecto
            </Button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Segmented
          value={view}
          onChange={setView2}
          options={[
            { value: 'board', label: 'Tablero', icon: <Columns3 className="size-3.5" /> },
            { value: 'list', label: 'Lista', icon: <List className="size-3.5" /> },
          ]}
        />
        <Link to="/calendario" className="inline-flex h-9 items-center gap-1.5 rounded-btn px-3 text-[13px] text-muted hover:bg-hover hover:text-text">
          <CalendarDays className="size-3.5" /> Calendario
        </Link>
        <div className="flex-1" />
        <SearchInput value={q} onChange={setQ} placeholder="Buscar proyecto…" className="w-full sm:w-56" />
        <Select value={client} onChange={(e) => setClient(e.target.value)} options={clientsWithProjects.map((c) => ({ value: c.id, label: c.name }))} placeholder="Todos los clientes" className="w-44" aria-label="Cliente" />
        {types.length > 0 && <Select value={type} onChange={(e) => setType(e.target.value)} options={types.map((t) => ({ value: t, label: t }))} placeholder="Todos los tipos" className="w-40" aria-label="Tipo" />}
        <Checkbox checked={showArchived} onChange={setShowArchived} label={<span className="text-[13px] text-muted">Archivados</span>} />
      </div>

      {projects.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<FolderKanban className="size-5" />}
            title="Tu primer proyecto"
            description="Crea un proyecto por encargo (un tráiler, una serie, un álbum para un publisher) y añade dentro sus cues o canciones. Todos comparten los mismos estados de tu plantilla."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                Nuevo proyecto
              </Button>
            }
          />
        </div>
      ) : view === 'board' ? (
        <KanbanBoard
          columns={columns}
          cards={cards}
          onMove={(id, col, position) => {
            const e = enriched.find((x) => x.p.id === id)
            const derived = e ? projectStage({ ...e.p, stage_override: null }, e.its, idx).stage : undefined
            const override = derived?.id === col ? null : col
            m.update(id, { position, stage_override: override })
            if (override) toast('Estado fijado manualmente', { description: 'Puedes volver al cálculo automático desde el proyecto.' })
          }}
          renderCard={(card, dragging) => {
            const { p, its, progress, manual, doneCount, wf } = card.e
            const due = daysUntil(p.due_date)
            return (
              <div
                onClick={() => !dragging && nav(`/proyectos/${p.id}`)}
                className={cn(
                  'cursor-pointer rounded-[10px] border border-border-soft bg-raised p-3.5 transition-[border-color,box-shadow] duration-150 hover:border-border',
                  dragging && 'shadow-[var(--shadow)] border-border',
                  p.archived && 'opacity-60',
                )}
              >
                <div className="flex items-start gap-2.5">
                  {coversByProject.has(p.id) && <CoverSlot projectId={p.id} covers={coversByProject.get(p.id)!} size="sm" editable={false} />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold">{p.name}</div>
                    <div className="mt-0.5 truncate text-[12px] text-faint">{[contactName.get(p.client_id ?? ''), p.type].filter(Boolean).join(' · ') || 'Sin cliente'}</div>
                  </div>
                  {p.archived && <Archive className="size-3.5 text-faint" />}
                </div>
                <div className="mt-3 flex items-center gap-2 text-[12px] text-muted">
                  <span className="tabular">
                    {its.length ? `${doneCount}/${its.length} ${(wf?.item_label_plural ?? 'cues').toLowerCase()}` : `Sin ${(wf?.item_label_plural ?? 'cues').toLowerCase()}`}
                  </span>
                  {p.due_date && (
                    <>
                      <span className="text-faint">·</span>
                      <span className={cn(due !== null && due < 0 && !card.e.stage?.is_done && 'text-danger', due !== null && due >= 0 && due <= 3 && 'text-warning')}>{fmtShort(p.due_date)}</span>
                    </>
                  )}
                  {manual && <span className="ml-auto text-[11px] text-faint" title="Estado fijado manualmente">manual</span>}
                </div>
                <Progress value={progress} className="mt-3" />
              </div>
            )
          }}
        />
      ) : (
        <div className="card overflow-hidden">
          <Table>
            <thead>
              <tr>
                <th>Proyecto</th>
                <th>Cliente</th>
                <th>Tipo</th>
                <th>Estado</th>
                <th className="w-40">Progreso</th>
                <th className="num">Elementos</th>
                <th>Entrega</th>
                <th className="num">Presupuesto</th>
              </tr>
            </thead>
            <tbody>
              {enriched
                .sort((a, b) => (a.stage?.position ?? 0) - (b.stage?.position ?? 0) || a.p.position - b.p.position)
                .map(({ p, its, stage, progress, manual }) => (
                  <tr key={p.id} className="cursor-pointer" onClick={() => nav(`/proyectos/${p.id}`)}>
                    <td className="font-medium">
                      <span className="flex items-center gap-2.5">
                        {coversByProject.has(p.id) && <CoverSlot projectId={p.id} covers={coversByProject.get(p.id)!} size="sm" editable={false} className="!size-8" />}
                        <span>
                          {p.name} {p.archived && <span className="text-faint text-[12px]">· archivado</span>}
                        </span>
                      </span>
                    </td>
                    <td className="text-muted">{contactName.get(p.client_id ?? '') ?? '—'}</td>
                    <td className="text-muted">{p.type ?? '—'}</td>
                    <td>{stage && <Badge tone={toneOf(stage.color)}>{stage.name}{manual ? ' ·' : ''}</Badge>}</td>
                    <td>
                      <Progress value={progress} />
                    </td>
                    <td className="num">{its.length}</td>
                    <td className="text-muted whitespace-nowrap">{p.due_date ? `${fmtShort(p.due_date)} · ${relativeDue(p.due_date)}` : '—'}</td>
                    <td className="num">{p.budget ? money(p.budget, p.currency) : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </Table>
          {enriched.length === 0 && <EmptyState title="Sin resultados" description="Ningún proyecto coincide con los filtros." />}
        </div>
      )}

      <ProjectFormModal open={creating} onOpenChange={(o) => !o && setParams({})} defaults={{ client_id: params.get('cliente') }} />
    </div>
  )
}

export type { Project }
