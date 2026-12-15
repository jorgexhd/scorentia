import { useMemo } from 'react'
import { Paperclip, Star } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import type { ThreadSummary } from '@/lib/gmail/api'
import { displayName, parseAddressList, type Address } from '@/lib/gmail/mime'
import type { Contact } from '@/lib/types'
import { cn } from '@/lib/format'

/** Fecha corta como en Gmail: hora si es hoy, día y mes si es este año. */
export function mailDate(ms: number, long = false): string {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  if (long) return d.toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric', hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '')
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

export function fmtBytes(n: number) {
  if (!n) return ''
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

/** Direcciones de correo de tus contactos → contacto (admite varias separadas por comas). */
export function useContactIndex() {
  const { rows: contacts } = useRows('contacts')
  return useMemo(() => {
    const m = new Map<string, Contact>()
    for (const c of contacts) for (const a of parseAddressList(c.email ?? '')) m.set(a.email.toLowerCase(), c)
    return m
  }, [contacts])
}

export function contactsIn(addresses: (Address | null | undefined)[], index: Map<string, Contact>, me?: string | null): Contact[] {
  const out: Contact[] = []
  for (const a of addresses) {
    if (!a || (me && a.email.toLowerCase() === me.toLowerCase())) continue
    const c = index.get(a.email.toLowerCase())
    if (c && !out.includes(c)) out.push(c)
  }
  return out
}

/** «Ana, Luis, yo (3)» como en la lista de Gmail. */
export function peopleLabel(t: ThreadSummary, me?: string | null): string {
  const names = t.people.map((p) => (me && p.email.toLowerCase() === me.toLowerCase() ? 'yo' : displayName(p).split(' ')[0] || p.email))
  const shown = names.length > 3 ? [names[0], '…', ...names.slice(-2)] : names
  return shown.join(', ') || '(sin remitente)'
}

export function ThreadRow({
  t,
  me,
  active,
  selected,
  onSelect,
  onOpen,
  onStar,
  labels,
  compact,
}: {
  t: ThreadSummary
  me?: string | null
  active?: boolean
  selected?: boolean
  onSelect?: (on: boolean) => void
  onOpen: () => void
  onStar?: () => void
  labels?: { id: string; name: string }[]
  compact?: boolean
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className={cn(
        'group relative flex cursor-pointer gap-2.5 border-b border-border-soft px-3 py-2.5 text-left outline-none transition-colors focus-visible:bg-hover',
        active ? 'bg-accent-soft' : selected ? 'bg-raised' : 'hover:bg-hover',
      )}
      aria-current={active ? 'true' : undefined}
    >
      {t.unread && <span className="absolute left-1 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-accent" aria-label="Sin leer" />}
      {onSelect && (
        <span className="flex shrink-0 flex-col items-center gap-1.5 pt-0.5" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={!!selected} onChange={(e) => onSelect(e.target.checked)} className={cn('size-4 accent-[var(--accent)]', !selected && 'opacity-40 group-hover:opacity-100')} aria-label="Seleccionar" />
          {onStar && (
            <button onClick={onStar} aria-label={t.starred ? 'Quitar estrella' : 'Destacar'} className={cn('text-faint hover:text-warning', t.starred && 'text-warning')}>
              <Star className={cn('size-3.5', t.starred && 'fill-current')} />
            </button>
          )}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-[13px]', t.unread ? 'font-semibold text-text' : 'text-muted')}>
            {peopleLabel(t, me)}
            {t.count > 1 && <span className="ml-1 font-normal text-faint">{t.count}</span>}
            {t.draft && <span className="ml-1.5 font-normal text-danger">Borrador</span>}
          </span>
          {t.attachments && <Paperclip className="size-3 shrink-0 text-faint" aria-label="Con adjuntos" />}
          <span className={cn('shrink-0 text-[12px] tabular', t.unread ? 'font-semibold text-text' : 'text-faint')}>{mailDate(t.date)}</span>
        </span>
        <span className={cn('mt-0.5 block truncate text-[13px]', t.unread ? 'font-medium text-text' : 'text-text/90')}>{t.subject || '(sin asunto)'}</span>
        {!compact && <span className="mt-0.5 block truncate text-[12px] text-faint">{t.snippet}</span>}
        {labels && labels.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1">
            {labels.slice(0, 3).map((l) => (
              <span key={l.id} className="rounded bg-raised px-1.5 py-px text-[11px] text-muted">
                {l.name}
              </span>
            ))}
          </span>
        )}
      </span>
    </div>
  )
}
