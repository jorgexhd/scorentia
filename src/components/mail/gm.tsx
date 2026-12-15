import { useCallback, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { DropdownMenu, Popover } from 'radix-ui'
import { cn } from '@/lib/format'
import './gmail.css'

/** Piezas con el aspecto de Gmail (iconos redondos, avatares de letra, menús). */

export function GmIcon({ label, small, active, className, children, ...rest }: ComponentProps<'button'> & { label: string; small?: boolean; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn('gm-icon', small && 'sm', active && 'text-[var(--gm-star)]', className)} {...rest}>
      {children}
    </button>
  )
}

/** Botón de pastilla: con borde (Responder, Reenviar) o relleno azul (Enviar, Buscar). */
export function GmPill({ icon, primary, className, children, ...rest }: ComponentProps<'button'> & { icon?: ReactNode; primary?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'gm-sans inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-medium transition-[background-color,box-shadow] disabled:opacity-50 [&>svg]:size-[18px]',
        primary ? 'bg-[var(--gm-primary)] px-6 text-[var(--gm-on-primary)] hover:shadow-[var(--gm-elev)]' : 'border border-[var(--gm-outline)] text-[var(--gm-text-2)] hover:bg-[var(--gm-hover)]',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

/** Un sí/no que se recuerda en este navegador. */
export function useLocalFlag(key: string, init: boolean) {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(key)
      return s === null ? init : s === '1'
    } catch {
      return init
    }
  })
  const set = useCallback(
    (x: boolean) => {
      setV(x)
      try {
        localStorage.setItem(key, x ? '1' : '0')
      } catch {
        /* sin almacenamiento local */
      }
    },
    [key],
  )
  return [v, set] as const
}

const AVATAR_COLORS = ['#1a73e8', '#e8710a', '#188038', '#d93025', '#a142f4', '#12b5cb', '#e52592', '#f29900', '#5f6368', '#7cb342']

/** Círculo de color con la inicial, como los avatares de Gmail. */
export function GmAvatar({ name, size = 40, className }: { name: string; size?: number; className?: string }) {
  const n = name.trim() || '?'
  let h = 0
  for (const ch of n.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const letter = (n.match(/\p{L}|\p{N}/u)?.[0] ?? '?').toUpperCase()
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 select-none items-center justify-center rounded-full font-medium text-white', className)}
      style={{ width: size, height: size, background: AVATAR_COLORS[h % AVATAR_COLORS.length], fontSize: Math.round(size * 0.45) }}
    >
      {letter}
    </span>
  )
}

export interface GmMenuItem {
  label?: ReactNode
  icon?: ReactNode
  onSelect?: () => void
  danger?: boolean
  separator?: boolean
  checked?: boolean
}

export function GmMenu({ trigger, items, align = 'end' }: { trigger: ReactNode; items: GmMenuItem[]; align?: 'start' | 'end' | 'center' }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} sideOffset={4} className="gm z-50 min-w-[220px] rounded-lg bg-[var(--gm-surface)] py-2 shadow-[var(--gm-elev)] anim-menu">
          {items.map((it, i) =>
            it.separator ? (
              <DropdownMenu.Separator key={i} className="my-2 h-px bg-[var(--gm-divider)]" />
            ) : (
              <DropdownMenu.Item
                key={i}
                onSelect={it.onSelect}
                className={cn('flex h-9 cursor-pointer items-center gap-3 px-4 text-[14px] outline-none data-[highlighted]:bg-[var(--gm-hover)]', it.danger ? 'text-[var(--gm-danger)]' : 'text-[var(--gm-text)]')}
              >
                {it.icon && <span className="text-[var(--gm-icon)] [&>svg]:size-[18px]">{it.icon}</span>}
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.checked && <span className="text-[var(--gm-primary)]">✓</span>}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function GmPop({ trigger, children, align = 'start', className, open, onOpenChange }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string; open?: boolean; onOpenChange?: (o: boolean) => void }) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} sideOffset={4} className={cn('gm z-50 rounded-lg bg-[var(--gm-surface)] shadow-[var(--gm-elev)] anim-menu', className)}>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Si se cumple una media query (se actualiza al cambiar el tamaño de la ventana). */
export function useMedia(q: string) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const f = () => setOn(m.matches)
    f()
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [q])
  return on
}

/** true en pantallas de ordenador (≥ 1024 px). */
export const useDesktop = () => useMedia('(min-width: 1024px)')

/** «15 dic 2026, 10:15 (hace 2 horas)», como la fecha de un mensaje abierto en Gmail. */
export function gmLongDate(ms: number) {
  if (!ms) return ''
  const d = new Date(ms)
  const now = Date.now()
  const base = d.toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace('.', '')
  const diff = now - ms
  if (diff < 0 || diff > 7 * 86_400_000) return base
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' })
  const mins = Math.round(diff / 60_000)
  const rel = mins < 60 ? rtf.format(-mins, 'minute') : mins < 1440 ? rtf.format(-Math.round(mins / 60), 'hour') : rtf.format(-Math.round(mins / 1440), 'day')
  return `${base} (${rel})`
}
