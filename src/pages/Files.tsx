import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Download, ExternalLink, Files as FilesIcon, MoreHorizontal, Play, Trash2 } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { cn, fileSize, fmtShort } from '@/lib/format'
import { FILE_KIND } from '@/lib/labels'
import type { FileKind, FileRow } from '@/lib/types'
import { Button, Card, EmptyState, PageHeader, PageSkeleton, Progress, SearchInput, Segmented, Select, Table } from '@/components/ui'
import { Menu } from '@/components/ui/overlay'
import { FilePreview, FileTypeIcon, isAudio, isPdf, useFileActions } from '@/components/files'

const FREE_STORAGE = 1024 * 1024 * 1024 // 1 GB del plan gratuito de Supabase

type TypeFilter = 'all' | 'audio' | 'pdf' | 'other'

export default function Files() {
  const nav = useNavigate()
  const { rows: files, loading } = useRows('files')
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: docs } = useRows('sales_docs')
  const { rows: expenses } = useRows('expenses')
  const actions = useFileActions()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [project, setProject] = useState('')
  const [type, setType] = useState<TypeFilter>('all')
  const [preview, setPreview] = useState<FileRow | null>(null)

  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])

  const where = (f: FileRow): { label: string; href: string | null } => {
    if (f.entity_type === 'item') {
      const it = itemById.get(f.entity_id)
      return { label: [projectName.get(f.project_id ?? it?.project_id ?? ''), it?.title].filter(Boolean).join(' · ') || 'Cue eliminado', href: it ? `/proyectos/${it.project_id}?cue=${it.id}` : null }
    }
    if (f.entity_type === 'project') return { label: projectName.get(f.entity_id) ?? 'Proyecto', href: `/proyectos/${f.entity_id}` }
    if (f.entity_type === 'invoice') {
      const d = docs.find((x) => x.id === f.entity_id)
      return { label: d?.code ? `Documento ${d.code}` : 'Documento', href: d ? (d.doc_type === 'royalty' ? `/facturas?ver=${d.id}` : `/ventas/${d.id}`) : null }
    }
    if (f.entity_type === 'expense') {
      const e = expenses.find((x) => x.id === f.entity_id)
      return { label: e ? `Gasto · ${e.concept}` : 'Gasto', href: e ? `/gastos?ver=${e.id}` : null }
    }
    if (f.entity_type === 'contact') return { label: 'Contacto', href: `/contactos/${f.entity_id}` }
    if (f.entity_type === 'payroll') return { label: 'Nómina', href: `/nominas?ver=${f.entity_id}` }
    return { label: 'Ajustes', href: '/ajustes' }
  }

  const list = files
    .filter((f) => !kind || f.kind === kind)
    .filter((f) => !project || f.project_id === project || itemById.get(f.entity_id)?.project_id === project)
    .filter((f) => (type === 'audio' ? isAudio(f) : type === 'pdf' ? isPdf(f) : type === 'other' ? !isAudio(f) && !isPdf(f) : true))
    .filter((f) => !q || `${f.name} ${f.notes ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))

  if (loading) return <PageSkeleton />

  const used = files.reduce((s, f) => s + Number(f.size || 0), 0)
  const usedPct = used / FREE_STORAGE
  const audioBytes = files.filter(isAudio).reduce((s, f) => s + Number(f.size || 0), 0)

  return (
    <div>
      <PageHeader icon={<FilesIcon />} tone="neutral" title="Archivos" subtitle="Briefs, versiones, stems, contratos y justificantes de todos tus proyectos" />

      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        <Card className="p-4 md:col-span-2">
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-[12px] text-muted">Almacenamiento usado</div>
            <div className="text-[12px] text-faint">
              <span className="amount text-[15px] font-semibold text-text">{fileSize(used)}</span> de 1 GB gratis
            </div>
          </div>
          <Progress value={usedPct} className="mt-2 h-1.5" tone={usedPct > 0.9 ? 'danger' : usedPct > 0.7 ? 'warning' : 'accent'} />
          <div className="mt-2 text-[12px] text-faint">
            Audio: {fileSize(audioBytes)} · Consejo: sube las versiones de trabajo en MP3 (320 kbps) y guarda los WAV finales en tu disco o Drive.
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[12px] text-muted">Archivos</div>
          <div className="mt-1 text-[24px] font-semibold">{files.length}</div>
          <div className="text-[12px] text-faint">
            {files.filter((f) => f.kind === 'version').length} versiones · {files.filter((f) => f.kind === 'brief').length} briefs
          </div>
        </Card>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented
          value={type}
          onChange={setType}
          options={[
            { value: 'all', label: 'Todos' },
            { value: 'audio', label: 'Audio' },
            { value: 'pdf', label: 'PDF' },
            { value: 'other', label: 'Otros' },
          ]}
        />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} options={(Object.keys(FILE_KIND) as FileKind[]).map((k) => ({ value: k, label: FILE_KIND[k] }))} placeholder="Cualquier tipo" className="w-40" aria-label="Tipo de archivo" />
        <Select value={project} onChange={(e) => setProject(e.target.value)} options={projects.map((p) => ({ value: p.id, label: p.name }))} placeholder="Todos los proyectos" className="w-52" aria-label="Proyecto" />
        <SearchInput value={q} onChange={setQ} placeholder="Buscar archivo…" className="ml-auto w-64" />
      </div>

      <Card className="overflow-hidden">
        {list.length ? (
          <Table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Tipo</th>
                <th>Dónde</th>
                <th className="num">Tamaño</th>
                <th>Subido</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {list.map((f) => {
                const w = where(f)
                return (
                  <tr key={f.id} className="cursor-pointer" onClick={() => setPreview(f)}>
                    <td>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-raised text-muted">
                          {isAudio(f) ? <Play className="size-3.5" /> : <FileTypeIcon file={f} className="size-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-medium">{f.name}</div>
                          {f.notes && <div className="truncate text-[12px] text-faint">{f.notes}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-muted">
                      {FILE_KIND[f.kind]}
                      {f.version ? <span className="mono ml-1.5 rounded-[5px] bg-accent-soft px-1.5 py-0.5 text-[11px] text-accent">v{f.version}</span> : null}
                    </td>
                    <td className="max-w-72">
                      {w.href ? (
                        <button
                          className={cn('max-w-full truncate text-left text-muted hover:text-text hover:underline')}
                          onClick={(e) => {
                            e.stopPropagation()
                            nav(w.href!)
                          }}
                        >
                          {w.label}
                        </button>
                      ) : (
                        <span className="text-faint">{w.label}</span>
                      )}
                    </td>
                    <td className="num text-muted">{fileSize(f.size)}</td>
                    <td className="whitespace-nowrap text-muted">{f.created_at ? fmtShort(f.created_at.slice(0, 10)) : '—'}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Menu
                        trigger={
                          <Button variant="ghost" size="icon-sm" aria-label={`Acciones de ${f.name}`}>
                            <MoreHorizontal className="size-4" />
                          </Button>
                        }
                        items={[
                          { label: 'Abrir en pestaña nueva', icon: <ExternalLink className="size-4" />, onSelect: () => actions.open(f) },
                          { label: 'Descargar', icon: <Download className="size-4" />, onSelect: () => actions.open(f, true) },
                          { label: 'Eliminar', icon: <Trash2 className="size-4" />, danger: true, separator: true, onSelect: () => actions.remove(f) },
                        ]}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        ) : (
          <EmptyState
            icon={<FilesIcon className="size-5" />}
            title={files.length ? 'Sin resultados' : 'Aún no hay archivos'}
            description={files.length ? 'Prueba con otros filtros.' : 'Sube briefs y versiones desde cada cue (en el tablero del proyecto) y justificantes desde cada gasto.'}
          />
        )}
      </Card>

      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}
