import type { CSSProperties } from 'react'
import { useFileUrl } from '@/components/files'
import { cn } from '@/lib/format'
import type { FileRow, Project } from '@/lib/types'
import { paintOf, waveform } from '@/lib/projectLook'

type Variant = 'thumb' | 'card' | 'hero'

/** Tamaño del título según su longitud, en unidades del contenedor: escala con la tarjeta. */
function titleSize(t: string) {
  const n = t.length
  return n <= 10 ? 14 : n <= 18 ? 11.5 : n <= 30 ? 9.5 : n <= 48 ? 8 : 6.8
}

/**
 * Portada generada para los proyectos sin portada: el color del publisher, el título en grande
 * y una forma de onda propia de cada proyecto. Al subir la portada real, la sustituye.
 */
export function Sleeve({ title, seed, colorKey, subtitle, variant = 'card', className }: { title: string; seed: string; colorKey: string; subtitle?: string | null; variant?: Variant; className?: string }) {
  const c = paintOf(colorKey)
  const bars = waveform(seed, variant === 'thumb' ? 14 : 36)
  const style: CSSProperties = {
    containerType: 'inline-size',
    background: `radial-gradient(130% 90% at 0% 0%, color-mix(in oklab, ${c} 70%, white) 0%, transparent 55%), linear-gradient(155deg, ${c} 10%, color-mix(in oklab, ${c} 58%, black) 100%)`,
  }
  return (
    <div className={cn('relative isolate overflow-hidden text-white select-none', className)} style={style} aria-hidden>
      {/* surcos de vinilo asomando por la esquina */}
      <div
        className="absolute -right-[38%] -bottom-[38%] size-[95%] rounded-full opacity-25"
        style={{ background: 'repeating-radial-gradient(circle, rgba(255,255,255,.55) 0 1px, transparent 1px 7px)' }}
      />
      {variant !== 'thumb' && (
        <div
          className="absolute left-[9%] right-[9%] top-[8%] line-clamp-4 font-extrabold uppercase leading-[0.98] tracking-[-0.025em] [overflow-wrap:anywhere] drop-shadow-[0_1px_8px_rgba(0,0,0,.18)]"
          style={{ fontSize: `${titleSize(title)}cqw` }}
        >
          {title}
        </div>
      )}
      <svg viewBox={`0 0 ${bars.length} 20`} preserveAspectRatio="none" className={cn('absolute left-[9%] right-[9%] text-white', variant === 'thumb' ? 'top-[28%] h-[44%]' : 'bottom-[16%] h-[20%]')}>
        {bars.map((h, i) => (
          <rect key={i} x={i + 0.18} width={0.64} y={10 - h * 9.5} height={h * 19} rx={0.32} fill="currentColor" opacity={0.42 + h * 0.4} />
        ))}
      </svg>
      {variant !== 'thumb' && subtitle && <div className="absolute bottom-[6%] left-[9%] right-[9%] truncate text-[5.2cqw] font-medium text-white/85">{subtitle}</div>}
    </div>
  )
}

/** La portada subida o, si no hay, la generada. */
export function ProjectArt({ project, covers, variant = 'card', subtitle, className }: { project: Pick<Project, 'id' | 'name' | 'client_id'>; covers: FileRow[]; variant?: 'thumb' | 'card'; subtitle?: string | null; className?: string }) {
  const cover = [...covers].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]
  const url = useFileUrl(cover?.path)
  return (
    <div className={cn('relative overflow-hidden', className)}>
      {url ? (
        <img src={url} alt="" className="size-full object-cover" loading="lazy" />
      ) : (
        <Sleeve title={project.name} seed={project.id} colorKey={project.client_id ?? project.id} variant={variant} subtitle={subtitle} className="size-full" />
      )}
    </div>
  )
}
