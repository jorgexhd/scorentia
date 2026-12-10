import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Archive, CalendarDays, Check, FolderKanban, LayoutGrid, List, MessageSquareText, Plus, SlidersHorizontal } from 'lucide-react'
import { useMutations, useRows } from '@/hooks/useData'
import { useWorkflowIndex } from '@/hooks/useDomain'
import { cn, daysUntil, fmtShort, money, relativeDue } from '@/lib/format'
import { feedbackCounts } from '@/lib/feedback'
import { projectProgress, projectStage, projectWorkflow } from '@/lib/projects'
import { labelPaint, projectYear } from '@/lib/projectLook'
import type { FileRow, Item, Project, Stage } from '@/lib/types'
import { Badge, Button, Checkbox, EmptyState, PageHeader, PageSkeleton, Progress, SearchInput, Segmented, Select, Table, toneBg, toneOf, type Tone } from '@/components/ui'
import { ProjectFormModal } from '@/components/projects/ProjectForm'
import { ProjectArt } from '@/components/projects/Sleeve'
import { TrelloImport } from '@/components/projects/TrelloImport'

type View = 'gallery' | 'list'
type YearSel = number | 'all'

const SOLID: Record<Tone, string> = {
  neutral: 'bg-muted text-panel',
  success: 'bg-success text-panel',
  warning: 'bg-warning text-panel',
  danger: 'bg-danger text-panel',
  info: 'bg-info text-panel',
  accent: 'bg-accent text-panel',
  violet: 'bg-violet text-panel',
}
const SOFT: Record<Tone, string> = {
  neutral: 'bg-raised text-muted',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  accent: 'bg-accent-soft text-accent',
  violet: 'bg-violet-soft text-violet',
}

/** Filtros de la sesión: al entrar en un proyecto y volver, siguen como los dejaste. */
function useSessionState<T>(key: string, initial: T | (() => T)) {
  const [v, setV] = useState<T>(() => {
    const raw = sessionStorage.getItem(key)
    if (raw != null)
      try {
        return JSON.parse(raw) as T
      } catch {
        /* valor antiguo: se ignora */
      }
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  const set = (x: T) => {
    setV(x)
    sessionStorage.setItem(key, JSON.stringify(x))
  }
  return [v, set] as const
}

interface Row {
  p: Project
  its: Item[]
  stage: Stage | undefined
  manual: boolean
  progress: number
  done: number
  year: number | null
  feedback: number
  itemLabel: string
}

export default function Projects() {
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const { rows: projects, loading } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: contacts } = useRows('contacts')
  const { rows: files } = useRows('files')
  const { idx, loading: wfLoading } = useWorkflowIndex()
  const stagesM = useMutations('stages')
  const [view, setView] = useState<View>(() => (localStorage.getItem('scorentia.projects.view') === 'list' ? 'list' : 'gallery'))
  const [q, setQ] = useState('')
  const [client, setClient] = useState('')
  const [type, setType] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [moreFilters, setMoreFilters] = useState(false)
  const [yearSel, setYearSel] = useSessionState<YearSel | null>('scorentia.projects.year', null)
  const [stageSel, setStageSel] = useSessionState<string[] | null>('scorentia.projects.stages', null)
  const creating = params.get('nuevo') === '1'

  // «Por hacer» venía en gris: pasa al violeta del nuevo diseño si nunca lo has cambiado.
  const upgraded = useRef(false)
  useEffect(() => {
    const first = idx.stages[0]
    if (upgraded.current || !first || first.color !== 'neutral' || first.name.trim().toLowerCase() !== 'por hacer') return
    upgraded.current = true
    stagesM.update(first.id, { color: 'violet' }).catch(() => {})
  }, [idx.stages, stagesM])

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

  // Todo lo que no es año ni etapa
  const base = useMemo<Row[]>(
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
          const done = its.filter((i) => {
            const st = i.status_id ? idx.statusById.get(i.status_id) : undefined
            return st && idx.stageById.get(st.stage_id)?.is_done
          }).length
          const feedback = its.reduce((s, i) => s + feedbackCounts(i).pending, 0)
          return { p, its, stage, manual, progress: projectProgress(its, wf, idx), done, year: projectYear(p), feedback, itemLabel: (wf?.item_label_plural ?? 'Cues').toLowerCase() }
        }),
    [projects, showArchived, client, type, q, contactName, itemsByProject, idx],
  )

  const yearCounts = useMemo(() => {
    const m = new Map<number, number>()
    for (const r of base) if (r.year) m.set(r.year, (m.get(r.year) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[0] - a[0])
  }, [base])
  const thisYear = new Date().getFullYear()
  const year: YearSel = yearSel ?? (yearCounts.some(([y]) => y === thisYear) ? thisYear : (yearCounts[0]?.[0] ?? 'all'))
  const stageIds = stageSel?.filter((id) => idx.stageById.has(id)) ?? []
  const selected = stageIds.length ? stageIds : idx.stages[0] ? [idx.stages[0].id] : []
  const inYear = base.filter((r) => year === 'all' || r.year === year)
  const stageCount = (id: string) => inYear.filter((r) => r.stage?.id === id).length
  const shown = inYear.filter((r) => r.stage && selected.includes(r.stage.id))
  const elsewhere = year === 'all' ? 0 : base.filter((r) => r.year !== year && r.stage && !r.stage.is_done && selected.includes(r.stage.id)).length

  const toggleStage = (id: string) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
    if (next.length) setStageSel(idx.stages.filter((s) => next.includes(s.id)).map((s) => s.id))
  }
  const allStages = selected.length === idx.stages.length
  // La última etapa abierta (En revisión): está en manos del cliente.
  const open = idx.stages.filter((s) => !s.is_done)
  const waitingStage = open.length > 1 ? open[open.length - 1].id : null

  const sortRows = (rows: Row[], done: boolean) =>
    [...rows].sort((a, b) => {
      const da = a.p.due_date ?? (done ? '' : '9999')
      const db = b.p.due_date ?? (done ? '' : '9999')
      return (done ? db.localeCompare(da) : da.localeCompare(db)) || a.p.position - b.p.position
    })
  const groups = idx.stages.filter((s) => selected.includes(s.id)).map((s) => ({ stage: s, rows: sortRows(shown.filter((r) => r.stage?.id === s.id), s.is_done) }))

  const setView2 = (v: View) => {
    setView(v)
    localStorage.setItem('scorentia.projects.view', v)
  }

  const types = [...new Set(projects.map((p) => p.type).filter(Boolean))] as string[]
  const clientsWithProjects = contacts.filter((c) => projects.some((p) => p.client_id === c.id))
  const inProgress = inYear.filter((r) => r.stage && !r.stage.is_done).length

  if (loading || wfLoading) return <PageSkeleton />

  return (
    <div>
      <PageHeader
        icon={<FolderKanban />}
        tone="violet"
        title="Proyectos"
        subtitle={`${inYear.length} proyecto${inYear.length === 1 ? '' : 's'}${year === 'all' ? '' : ` en ${year}`} · ${inProgress} en curso`}
        actions={
          <>
            <TrelloImport />
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nuevo proyecto
            </Button>
          </>
        }
      />

      {projects.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<FolderKanban className="size-5" />}
            title="Tu primer proyecto"
            description="Crea un proyecto por encargo (un tráiler, una serie, un álbum para un publisher) y añade dentro sus cues o canciones, o trae tu tablero con «Importar de Trello»."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                Nuevo proyecto
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {/* Año + filtros secundarios */}
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 py-0.5" role="radiogroup" aria-label="Año">
              {[...yearCounts.map(([y, n]) => ({ v: y as YearSel, label: String(y), n })), { v: 'all' as YearSel, label: 'Todos', n: base.length }].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={year === o.v}
                  onClick={() => setYearSel(o.v)}
                  className={cn(
                    'inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[14px] font-semibold tabular transition-colors',
                    year === o.v ? 'bg-text text-panel' : 'bg-raised text-muted hover:text-text',
                  )}
                >
                  {o.label}
                  <span className={cn('text-[12px] font-medium', year === o.v ? 'opacity-70' : 'text-faint')}>{o.n}</span>
                </button>
              ))}
            </div>
            <div className="hidden flex-1 lg:block" />
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <SearchInput value={q} onChange={setQ} placeholder="Buscar proyecto…" className="min-w-0 flex-1 sm:w-56 sm:flex-none" />
              <Button
                size="icon"
                className={cn('sm:hidden', (moreFilters || client || type || showArchived) && 'text-accent')}
                aria-label="Más filtros"
                aria-expanded={moreFilters}
                onClick={() => setMoreFilters(!moreFilters)}
              >
                <SlidersHorizontal className="size-4" />
              </Button>
            </div>
            <div className={cn('flex-wrap items-center gap-2 sm:flex', moreFilters ? 'flex' : 'hidden')}>
              <Select value={client} onChange={(e) => setClient(e.target.value)} options={clientsWithProjects.map((c) => ({ value: c.id, label: c.name }))} placeholder="Todos los clientes" className="w-44" aria-label="Cliente" />
              {types.length > 0 && <Select value={type} onChange={(e) => setType(e.target.value)} options={types.map((t) => ({ value: t, label: t }))} placeholder="Todos los tipos" className="w-36" aria-label="Tipo" />}
              <Checkbox checked={showArchived} onChange={setShowArchived} label={<span className="text-[13px] text-muted">Archivados</span>} />
            </div>
          </div>

          {/* Etapas */}
          <div className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-3">
            <div className="-mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label="Etapas">
              {idx.stages.map((s) => {
                const on = selected.includes(s.id)
                const tone = toneOf(s.color)
                const n = stageCount(s.id)
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleStage(s.id)}
                    className={cn(
                      'inline-flex h-10 shrink-0 items-center gap-2 rounded-full pl-3 pr-2 text-[14px] font-semibold transition-[background,color,box-shadow] duration-150',
                      on ? cn(SOLID[tone], 'shadow-[0_6px_18px_-8px_currentColor]') : cn(SOFT[tone], 'hover:brightness-95 dark:hover:brightness-125'),
                    )}
                  >
                    {on ? <Check className="size-4" strokeWidth={3} /> : <span className={cn('size-2.5 rounded-full', toneBg[tone])} />}
                    {s.name}
                    <span className={cn('min-w-6 rounded-full px-1.5 py-0.5 text-center text-[12px] tabular', on ? 'bg-panel/25' : 'bg-panel/70')}>{n}</span>
                  </button>
                )
              })}
              {!allStages && idx.stages.length > 1 && (
                <button type="button" onClick={() => setStageSel(idx.stages.map((s) => s.id))} className="h-10 shrink-0 rounded-full px-3 text-[13px] font-medium text-muted hover:bg-hover hover:text-text">
                  Ver todas
                </button>
              )}
            </div>
            <div className="hidden flex-1 sm:block" />
            <Link to="/calendario" className="inline-flex h-9 items-center gap-1.5 rounded-btn px-3 text-[13px] text-muted hover:bg-hover hover:text-text">
              <CalendarDays className="size-3.5" /> Calendario
            </Link>
            <Segmented
              value={view}
              onChange={setView2}
              options={[
                { value: 'gallery', label: 'Galería', icon: <LayoutGrid className="size-3.5" /> },
                { value: 'list', label: 'Lista', icon: <List className="size-3.5" /> },
              ]}
            />
          </div>

          {elsewhere > 0 && (
            <button type="button" onClick={() => setYearSel('all')} className="-mt-3 mb-5 text-left text-[13px] text-muted hover:text-text hover:underline">
              Hay {elsewhere} proyecto{elsewhere === 1 ? '' : 's'} sin terminar de otros años en estas etapas. Ver todos los años
            </button>
          )}

          {shown.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<FolderKanban className="size-5" />}
                title={`Nada ${selected.length === 1 ? `en «${idx.stageById.get(selected[0])?.name}»` : 'en estas etapas'}${year === 'all' ? '' : ` en ${year}`}`}
                description="Marca otras etapas o cambia de año para ver más proyectos."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {!allStages && <Button onClick={() => setStageSel(idx.stages.map((s) => s.id))}>Ver todas las etapas</Button>}
                    {year !== 'all' && <Button onClick={() => setYearSel('all')}>Ver todos los años</Button>}
                  </div>
                }
              />
            </div>
          ) : view === 'gallery' ? (
            <div className="space-y-8">
              {groups
                .filter((g) => g.rows.length)
                .map((g) => (
                  <section key={g.stage.id} aria-label={g.stage.name}>
                    {groups.filter((x) => x.rows.length).length > 1 && (
                      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
                        <span className={cn('size-2.5 rounded-full', toneBg[toneOf(g.stage.color)])} />
                        {g.stage.name}
                        <span className="text-[13px] font-medium text-faint tabular">{g.rows.length}</span>
                      </h2>
                    )}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                      {g.rows.map((r) => (
                        <ProjectCard key={r.p.id} row={r} client={contactName.get(r.p.client_id ?? '') ?? null} covers={coversByProject.get(r.p.id) ?? []} waiting={r.stage?.id === waitingStage} />
                      ))}
                    </div>
                  </section>
                ))}
            </div>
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
                  {groups
                    .flatMap((g) => g.rows)
                    .map(({ p, its, stage, progress, manual }) => (
                      <tr key={p.id} className="cursor-pointer" onClick={() => nav(`/proyectos/${p.id}`)}>
                        <td className="font-medium">
                          <span className="flex items-center gap-2.5">
                            <ProjectArt project={p} covers={coversByProject.get(p.id) ?? []} variant="thumb" className="size-9 shrink-0 rounded-md" />
                            <span>
                              {p.name} {p.archived && <span className="text-[12px] text-faint">· archivado</span>}
                            </span>
                          </span>
                        </td>
                        <td className="text-muted">{contactName.get(p.client_id ?? '') ?? '—'}</td>
                        <td>{p.type ? <Label text={p.type} /> : <span className="text-faint">—</span>}</td>
                        <td>
                          {stage && (
                            <Badge tone={toneOf(stage.color)}>
                              {stage.name}
                              {manual ? ' ·' : ''}
                            </Badge>
                          )}
                        </td>
                        <td>
                          <Progress value={progress} tone={toneOf(stage?.color)} />
                        </td>
                        <td className="num">{its.length}</td>
                        <td className="whitespace-nowrap text-muted">{p.due_date ? `${fmtShort(p.due_date)} · ${relativeDue(p.due_date)}` : '—'}</td>
                        <td className="num">{p.budget ? money(p.budget, p.currency) : '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </Table>
            </div>
          )}
        </>
      )}

      <ProjectFormModal open={creating} onOpenChange={(o) => !o && setParams({})} defaults={{ client_id: params.get('cliente') }} />
    </div>
  )
}

/** Etiqueta de color, como las de Trello. */
function Label({ text }: { text: string }) {
  return (
    <span className="inline-flex h-5 max-w-full items-center truncate rounded-[5px] px-1.5 text-[11px] font-semibold text-white" style={{ background: labelPaint(text) }}>
      {text}
    </span>
  )
}

function DueChip({ due, done, waiting }: { due: string | null; done: boolean; waiting: boolean }) {
  if (!due || done) return null
  const n = daysUntil(due)
  // En revisión ya lo has entregado: la fecha pasada no es un retraso tuyo.
  const late = n !== null && n < 0 && !waiting
  const soon = n !== null && n >= 0 && n <= 7
  const text = late ? `Vencido · ${fmtShort(due)}` : soon && !waiting ? relativeDue(due).replace(/^./, (c) => c.toUpperCase()) : fmtShort(due)
  return (
    <span
      className={cn(
        'absolute bottom-2 left-2 inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] font-semibold shadow-sm',
        late ? 'bg-danger text-panel' : soon && !waiting ? 'bg-warning text-panel' : 'bg-black/45 text-white backdrop-blur-sm',
      )}
      title={`Entrega: ${fmtShort(due)} (${relativeDue(due)})`}
    >
      <CalendarDays className="size-3" />
      {text}
    </span>
  )
}

function ProjectCard({ row, client, covers, waiting }: { row: Row; client: string | null; covers: FileRow[]; waiting: boolean }) {
  const { p, its, stage, progress, done, feedback, itemLabel } = row
  const tone = toneOf(stage?.color)
  const labels = [p.type, ...(p.tags ?? [])].filter(Boolean) as string[]
  return (
    <Link
      to={`/proyectos/${p.id}`}
      className={cn(
        'group flex flex-col overflow-hidden rounded-card border border-border-soft bg-panel transition-[border-color,box-shadow] duration-150 hover:border-border hover:shadow-[var(--shadow)] focus-visible:outline-2 focus-visible:outline-offset-2',
        p.archived && 'opacity-60',
      )}
    >
      <div className="relative aspect-square">
        <ProjectArt project={p} covers={covers} className="size-full" />
        <DueChip due={p.due_date} done={!!stage?.is_done} waiting={waiting} />
        {p.archived && (
          <span className="absolute right-2 top-2 inline-flex size-6 items-center justify-center rounded-full bg-black/45 text-white" title="Archivado">
            <Archive className="size-3.5" />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        {labels.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {labels.slice(0, 3).map((l) => (
              <Label key={l} text={l} />
            ))}
          </div>
        )}
        <div className="line-clamp-2 text-[14px] font-semibold leading-snug">{p.name}</div>
        <div className="truncate text-[12.5px] text-muted">{client ?? 'Sin cliente'}</div>
        <div className="mt-auto pt-1.5">
          <Progress value={progress} tone={tone} />
          <div className="mt-1.5 flex items-center gap-2 text-[12px] text-muted">
            <span className="tabular">{its.length ? `${done}/${its.length} ${itemLabel}` : `Sin ${itemLabel}`}</span>
            {feedback > 0 && (
              <span className="ml-auto inline-flex items-center gap-1 font-medium text-warning tabular" title={`${feedback} puntos de feedback pendientes`}>
                <MessageSquareText className="size-3.5" />
                {feedback}
              </span>
            )}
          </div>
        </div>
      </div>
    </Link>
  )
}

export type { Project }
