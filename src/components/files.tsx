import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Eye, FileAudio, FileText, File as FileIcon, Image as ImageIcon, ImagePlus, Pause, Play, Trash2, Upload, MoreHorizontal, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { db, storagePath } from '@/lib/db'
import { cn, fileSize, fmtDate } from '@/lib/format'
import { FILE_KIND } from '@/lib/labels'
import type { EntityType, FileKind, FileRow } from '@/lib/types'
import { useMutations } from '@/hooks/useData'
import { Button, Textarea } from './ui'
import { Menu, Modal, useConfirm } from './ui/overlay'

const MAX_MB = 50

export function isAudio(f: Pick<FileRow, 'mime' | 'name'>) {
  return (f.mime ?? '').startsWith('audio/') || /\.(wav|mp3|aif|aiff|flac|m4a|ogg)$/i.test(f.name)
}
export function isPdf(f: Pick<FileRow, 'mime' | 'name'>) {
  return f.mime === 'application/pdf' || /\.pdf$/i.test(f.name)
}
export function isImage(f: Pick<FileRow, 'mime' | 'name'>) {
  return (f.mime ?? '').startsWith('image/')
}

/* ───────────── Subida ───────────── */

export function useFileActions() {
  const m = useMutations('files')
  const confirm = useConfirm()

  const upload = useCallback(
    async (file: File, meta: { entity_type: EntityType; entity_id: string; project_id?: string | null; kind: FileKind; version?: number | null; notes?: string | null }) => {
      if (file.size > MAX_MB * 1024 * 1024) {
        toast.error(`«${file.name}» supera ${MAX_MB} MB`, { description: 'Sube un MP3 o una versión comprimida (límite del plan gratuito de Supabase).' })
        return null
      }
      const path = storagePath(meta.entity_type, file.name)
      const id = toast.loading(`Subiendo ${file.name}…`)
      try {
        await db.storage.upload(path, file, file.type || undefined)
        const row = await m.create({
          entity_type: meta.entity_type,
          entity_id: meta.entity_id,
          project_id: meta.project_id ?? null,
          kind: meta.kind,
          name: file.name,
          path,
          mime: file.type || null,
          size: file.size,
          version: meta.version ?? null,
          notes: meta.notes ?? null,
        })
        toast.success('Archivo subido', { id })
        return row
      } catch (e) {
        toast.error('No se ha podido subir', { id, description: e instanceof Error ? e.message : String(e) })
        return null
      }
    },
    [m],
  )

  const remove = useCallback(
    async (f: FileRow) => {
      const ok = await confirm({ title: `¿Eliminar «${f.name}»?`, description: 'El archivo se borrará definitivamente.', confirmLabel: 'Eliminar', danger: true })
      if (!ok) return
      await db.storage.remove([f.path]).catch(() => {})
      await m.remove(f.id)
    },
    [confirm, m],
  )

  const open = useCallback(async (f: FileRow, download = false) => {
    try {
      const url = await db.storage.url(f.path)
      if (download) {
        const a = document.createElement('a')
        a.href = url
        a.download = f.name
        a.target = '_blank'
        a.click()
      } else window.open(url, '_blank', 'noopener')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No disponible')
    }
  }, [])

  return { upload, remove, open, update: m.update }
}

export function DropZone({ onFiles, accept, label, hint, compact, multiple = true }: { onFiles: (f: File[]) => void; accept?: string; label?: ReactNode; hint?: ReactNode; compact?: boolean; multiple?: boolean }) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const files = [...e.dataTransfer.files]
        if (files.length) onFiles(multiple ? files : files.slice(0, 1))
      }}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      role="button"
      tabIndex={0}
      className={cn(
        'flex cursor-pointer items-center justify-center gap-3 rounded-card border border-dashed text-center transition-colors duration-150',
        compact ? 'px-3 py-3' : 'flex-col px-4 py-7',
        over ? 'border-accent bg-accent-soft' : 'border-border hover:border-faint hover:bg-hover',
      )}
    >
      <Upload className={cn('text-faint', compact ? 'size-4' : 'size-5')} />
      <div className={cn(compact && 'text-left')}>
        <div className="text-[13px] font-medium">{label ?? 'Arrastra archivos o haz clic para subir'}</div>
        {hint && <div className="text-[12px] text-faint mt-0.5">{hint}</div>}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          if (files.length) onFiles(files)
          e.target.value = ''
        }}
      />
    </div>
  )
}

/* ───────────── Reproductor con forma de onda ───────────── */

const peaksCache = new Map<string, number[]>()
let currentAudio: HTMLAudioElement | null = null

async function computePeaks(url: string, n: number): Promise<number[]> {
  const res = await fetch(url)
  const buf = await res.arrayBuffer()
  if (buf.byteLength > 60 * 1024 * 1024) throw new Error('too big')
  const AC = window.AudioContext || (window as any).webkitAudioContext
  const ctx = new AC()
  try {
    const audio = await ctx.decodeAudioData(buf)
    const data = audio.getChannelData(0)
    const block = Math.floor(data.length / n)
    const peaks: number[] = []
    for (let i = 0; i < n; i++) {
      let max = 0
      for (let j = 0; j < block; j += 16) max = Math.max(max, Math.abs(data[i * block + j] ?? 0))
      peaks.push(max)
    }
    const top = Math.max(...peaks, 0.01)
    return peaks.map((p) => p / top)
  } finally {
    ctx.close()
  }
}

const fmtTime = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00')

export function AudioPlayer({ file, className }: { file: FileRow; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [peaks, setPeaks] = useState<number[] | null>(peaksCache.get(file.path) ?? null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const audio = useRef<HTMLAudioElement>(null)
  const N = 96

  useEffect(() => {
    let alive = true
    db.storage
      .url(file.path)
      .then((u) => {
        if (!alive) return
        setUrl(u)
        if (!peaksCache.has(file.path) && (file.size ?? 0) < 40 * 1024 * 1024)
          computePeaks(u, N)
            .then((p) => {
              peaksCache.set(file.path, p)
              if (alive) setPeaks(p)
            })
            .catch(() => alive && setPeaks(Array.from({ length: N }, (_, i) => 0.25 + 0.2 * Math.abs(Math.sin(i * 0.7)))))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [file.path, file.size])

  const toggle = () => {
    const a = audio.current
    if (!a) return
    if (a.paused) {
      if (currentAudio && currentAudio !== a) currentAudio.pause()
      currentAudio = a
      a.play().catch((e) => toast.error('No se puede reproducir', { description: String(e) }))
    } else a.pause()
  }

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = audio.current
    if (!a || !duration) return
    const rect = e.currentTarget.getBoundingClientRect()
    a.currentTime = ((e.clientX - rect.left) / rect.width) * duration
  }

  const progress = duration ? time / duration : 0
  const bars = peaks ?? Array.from({ length: N }, () => 0.15)

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <button
        onClick={toggle}
        disabled={!url}
        aria-label={playing ? 'Pausar' : 'Reproducir'}
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-[filter] hover:brightness-110 disabled:opacity-40"
      >
        {playing ? <Pause className="size-4" fill="currentColor" /> : <Play className="size-4 translate-x-px" fill="currentColor" />}
      </button>
      <div
        className="relative h-9 flex-1 cursor-pointer"
        onClick={seek}
        role="slider"
        aria-label="Posición"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        tabIndex={0}
        onKeyDown={(e) => {
          const a = audio.current
          if (!a) return
          if (e.key === 'ArrowRight') a.currentTime = Math.min(duration, a.currentTime + 5)
          if (e.key === 'ArrowLeft') a.currentTime = Math.max(0, a.currentTime - 5)
          if (e.key === ' ') {
            e.preventDefault()
            toggle()
          }
        }}
      >
        <svg viewBox={`0 0 ${N * 4} 36`} preserveAspectRatio="none" className="h-full w-full">
          {bars.map((p, i) => {
            const h = Math.max(2, p * 32)
            return (
              <rect
                key={i}
                x={i * 4 + 0.75}
                y={18 - h / 2}
                width={2.2}
                height={h}
                rx={1.1}
                className={i / N <= progress ? 'fill-accent' : 'fill-border'}
              />
            )
          })}
        </svg>
      </div>
      <span className="w-[76px] shrink-0 text-right text-[12px] text-faint tabular">
        {fmtTime(time)} / {fmtTime(duration)}
      </span>
      {url && (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        />
      )}
    </div>
  )
}

/* ───────────── Portada ───────────── */

/** URL (firmada) de un archivo guardado. */
export function useFileUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setUrl(null)
    if (path)
      db.storage
        .url(path)
        .then((u) => alive && setUrl(u))
        .catch(() => {})
    return () => {
      alive = false
    }
  }, [path])
  return url
}

const COVER_SIZE = { sm: 'size-10 rounded-md', md: 'size-16 rounded-[12px]', xl: 'size-20 md:size-24 rounded-[14px]', lg: 'aspect-square w-full rounded-card' }

/** Portada del proyecto: la imagen o un hueco para subirla. Al subir otra, sustituye a la anterior. */
export function CoverSlot({
  projectId,
  covers,
  size = 'md',
  editable = true,
  className,
  fallback,
}: {
  projectId: string
  covers: FileRow[]
  size?: keyof typeof COVER_SIZE
  editable?: boolean
  className?: string
  /** Lo que se ve mientras no hay portada (p. ej. la portada generada). */
  fallback?: ReactNode
}) {
  const { upload } = useFileActions()
  const m = useMutations('files')
  const input = useRef<HTMLInputElement>(null)
  const cover = [...covers].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]
  const url = useFileUrl(cover?.path)
  const pick = async (f: File | undefined) => {
    if (!f) return
    const row = await upload(f, { entity_type: 'project', entity_id: projectId, project_id: projectId, kind: 'cover' })
    if (!row) return
    for (const old of covers) {
      await db.storage.remove([old.path]).catch(() => {})
      await m.remove(old.id).catch(() => {})
    }
  }
  const box = cn('relative shrink-0 overflow-hidden border border-border-soft bg-raised', COVER_SIZE[size], className)
  if (!editable)
    return (
      <span className={box}>
        {url ? <img src={url} alt="" className="size-full object-cover" /> : fallback ? <span className="absolute inset-0 [&>*]:size-full">{fallback}</span> : <ImageIcon className="absolute inset-0 m-auto size-4 text-faint" />}
      </span>
    )
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          input.current?.click()
        }}
        className={cn(box, 'group', !cover && !fallback && 'border-dashed hover:border-border', !!fallback && 'border-transparent')}
        title={cover ? 'Cambiar la portada' : 'Añadir portada'}
        aria-label={cover ? 'Cambiar la portada' : 'Añadir portada'}
      >
        {url ? (
          <img src={url} alt="Portada" className="size-full object-cover" />
        ) : fallback ? (
          <>
            <span className="absolute inset-0 [&>*]:size-full">{fallback}</span>
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <ImagePlus className={size === 'lg' ? 'size-6' : 'size-4'} />
              {size === 'lg' && <span className="text-[12px] font-medium">Subir la portada</span>}
            </span>
          </>
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-faint group-hover:text-text">
            <ImagePlus className={size === 'lg' ? 'size-6' : 'size-4'} />
            {size === 'lg' && <span className="text-[12px]">Añadir portada</span>}
          </span>
        )}
        {cover && <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition-opacity group-hover:opacity-100"><ImagePlus className="size-4" /></span>}
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
    </>
  )
}

/* ───────────── Visor PDF / imagen ───────────── */

export function FilePreview({ file, onClose }: { file: FileRow | null; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    setUrl(null)
    if (file) db.storage.url(file.path).then(setUrl).catch(() => toast.error('No se ha podido abrir el archivo'))
  }, [file])
  return (
    <Modal open={!!file} onOpenChange={(o) => !o && onClose()} title={file?.name ?? ''} description={file ? `${FILE_KIND[file.kind]} · ${fileSize(file.size)} · ${fmtDate(file.created_at)}` : undefined} size="xl">
      {file && url ? (
        isPdf(file) ? (
          <iframe src={url} title={file.name} className="h-[72vh] w-full rounded-card border border-border-soft bg-white" />
        ) : isImage(file) ? (
          <img src={url} alt={file.name} className="mx-auto max-h-[72vh] rounded-card" />
        ) : isAudio(file) ? (
          <AudioPlayer file={file} />
        ) : (
          <p className="text-muted">Vista previa no disponible para este tipo de archivo.</p>
        )
      ) : (
        <div className="skeleton h-[60vh]" />
      )}
    </Modal>
  )
}

export function FileTypeIcon({ file, className }: { file: Pick<FileRow, 'mime' | 'name'>; className?: string }) {
  const cls = cn('size-4 shrink-0', className)
  if (isAudio(file)) return <FileAudio className={cls} />
  if (isPdf(file)) return <FileText className={cls} />
  if (isImage(file)) return <ImageIcon className={cls} />
  return <FileIcon className={cls} />
}

/** Fila genérica de archivo con acciones. */
export function FileLine({ file, onPreview, extra }: { file: FileRow; onPreview: (f: FileRow) => void; extra?: ReactNode }) {
  const { remove, open } = useFileActions()
  return (
    <div className="group flex items-center gap-3 rounded-md px-2 py-2 hover:bg-hover">
      <span className="flex size-8 items-center justify-center rounded-md bg-raised text-muted">
        <FileTypeIcon file={file} />
      </span>
      <button className="min-w-0 flex-1 text-left" onClick={() => onPreview(file)}>
        <div className="truncate text-[13px] font-medium">{file.name}</div>
        <div className="text-[12px] text-faint">
          {FILE_KIND[file.kind]} · {fileSize(file.size)} · {fmtDate(file.created_at)}
        </div>
      </button>
      {extra}
      <div className="flex opacity-60 group-hover:opacity-100 transition-opacity">
        <Button variant="ghost" size="icon-sm" onClick={() => onPreview(file)} aria-label="Ver">
          <Eye className="size-4" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => open(file, true)} aria-label="Descargar">
          <Download className="size-4" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => remove(file)} aria-label="Eliminar">
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  )
}

/** Tarjeta de versión de audio (v1, v2…) con notas / feedback del cliente. */
export function VersionCard({ file, latest }: { file: FileRow; latest?: boolean }) {
  const { remove, open, update } = useFileActions()
  const [editing, setEditing] = useState(false)
  const [notes, setNotes] = useState(file.notes ?? '')
  return (
    <div className={cn('rounded-card border p-3', latest ? 'border-accent/40 bg-accent-soft/40' : 'border-border-soft bg-raised/40')}>
      <div className="mb-2 flex items-center gap-2">
        <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold tabular', latest ? 'bg-accent text-on-accent' : 'bg-raised text-muted')}>v{file.version ?? 1}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={file.name}>
          {file.name}
        </span>
        <span className="text-[12px] text-faint whitespace-nowrap">{fmtDate(file.created_at, 'd MMM, HH:mm')}</span>
        <Menu
          trigger={
            <Button variant="ghost" size="icon-sm" aria-label="Acciones de la versión">
              <MoreHorizontal className="size-4" />
            </Button>
          }
          items={[
            { label: 'Notas / feedback', icon: <Pencil />, onSelect: () => setEditing(true) },
            { label: 'Descargar', icon: <Download />, onSelect: () => open(file, true) },
            { separator: true, label: '' },
            { label: 'Eliminar versión', icon: <Trash2 />, danger: true, onSelect: () => remove(file) },
          ]}
        />
      </div>
      {isAudio(file) ? <AudioPlayer file={file} /> : <Button size="sm" onClick={() => open(file)}>Abrir archivo</Button>}
      {editing ? (
        <div className="mt-3 space-y-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Cambios pedidos, feedback del cliente, notas de mezcla…" autoFocus />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                await update(file.id, { notes })
                setEditing(false)
              }}
            >
              Guardar
            </Button>
          </div>
        </div>
      ) : (
        file.notes && <p className="mt-2.5 whitespace-pre-wrap text-[13px] text-muted leading-relaxed">{file.notes}</p>
      )}
    </div>
  )
}
