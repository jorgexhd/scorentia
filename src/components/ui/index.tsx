import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'
import { cn, money, num, parseAmount } from '@/lib/format'

/* ───────────── Botones ───────────── */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
type BtnSize = 'sm' | 'md' | 'icon' | 'icon-sm'

const variants: Record<BtnVariant, string> = {
  primary: 'bg-ink text-on-ink hover:opacity-[0.88] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.12)]',
  secondary: 'bg-panel border border-border text-text hover:bg-hover font-medium',
  ghost: 'text-muted hover:text-text hover:bg-hover',
  subtle: 'bg-raised text-text hover:bg-hover',
  danger: 'bg-panel border border-border text-danger hover:bg-danger-soft',
}
const sizes: Record<BtnSize, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-9 px-3.5 gap-2',
  icon: 'h-9 w-9 justify-center',
  'icon-sm': 'h-7 w-7 justify-center',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant
  size?: BtnSize
  loading?: boolean
  icon?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'press inline-flex items-center rounded-btn whitespace-nowrap select-none disabled:opacity-50 disabled:pointer-events-none',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
})

/* ───────────── Campos ───────────── */

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
}: {
  label?: ReactNode
  hint?: ReactNode
  error?: string | null
  children: ReactNode
  className?: string
  htmlFor?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5 min-w-0', className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-[12px] font-medium text-muted">
          {label}
        </label>
      )}
      {children}
      {error ? <p className="text-[12px] text-danger">{error}</p> : hint ? <p className="text-[12px] text-faint">{hint}</p> : null}
    </div>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode; wrapClass?: string }>(
  function Input({ label, hint, className, wrapClass, id, ...rest }, ref) {
    const auto = useId()
    const input = <input ref={ref} id={id ?? auto} className={cn('field-input', className)} {...rest} />
    if (!label && !hint) return input
    return (
      <Field label={label} hint={hint} className={wrapClass} htmlFor={id ?? auto}>
        {input}
      </Field>
    )
  },
)

export function Textarea({ label, hint, className, wrapClass, id, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: ReactNode; hint?: ReactNode; wrapClass?: string }) {
  const auto = useId()
  const el = <textarea id={id ?? auto} rows={3} className={cn('field-input', className)} {...rest} />
  if (!label) return el
  return (
    <Field label={label} hint={hint} className={wrapClass} htmlFor={id ?? auto}>
      {el}
    </Field>
  )
}

export interface Option {
  value: string
  label: string
  group?: string
}

export function Select({
  label,
  hint,
  options,
  placeholder,
  className,
  wrapClass,
  id,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: ReactNode; hint?: ReactNode; options: Option[]; placeholder?: string; wrapClass?: string }) {
  const auto = useId()
  const groups = [...new Set(options.map((o) => o.group ?? ''))]
  const el = (
    <select id={id ?? auto} className={cn('field-input', className)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {groups.map((g) =>
        g ? (
          <optgroup key={g} label={g}>
            {options
              .filter((o) => o.group === g)
              .map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        ) : (
          options
            .filter((o) => !o.group)
            .map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))
        ),
      )}
    </select>
  )
  if (!label) return el
  return (
    <Field label={label} hint={hint} className={wrapClass} htmlFor={id ?? auto}>
      {el}
    </Field>
  )
}

/** Campo de importe con formato es-ES; edita como texto y emite número. */
export function AmountInput({
  value,
  onChange,
  onCommit,
  label,
  hint,
  currency,
  className,
  wrapClass,
  decimals = 2,
  placeholder,
  ...rest
}: {
  value: number | null | undefined
  onChange: (n: number) => void
  /** Se llama al salir del campo (para guardar sin escribir en cada tecla). */
  onCommit?: (n: number) => void
  label?: ReactNode
  hint?: ReactNode
  currency?: string
  className?: string
  wrapClass?: string
  decimals?: number
  placeholder?: string
  disabled?: boolean
  autoFocus?: boolean
  'aria-label'?: string
}) {
  const [text, setText] = useState(value === null || value === undefined ? '' : num(value, decimals))
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (!focus) setText(value === null || value === undefined || (value === 0 && placeholder) ? '' : num(value, decimals))
  }, [value, focus, decimals, placeholder])
  const auto = useId()
  const el = (
    <div className="relative">
      <input
        id={auto}
        inputMode="decimal"
        className={cn('field-input text-right tabular pr-3', currency && (currency === 'EUR' ? 'pr-10' : 'pr-14'), className)}
        value={text}
        placeholder={placeholder ?? num(0, decimals)}
        onFocus={(e) => {
          setFocus(true)
          setTimeout(() => e.target.select(), 0)
        }}
        onBlur={() => {
          setFocus(false)
          onChange(parseAmount(text))
          onCommit?.(parseAmount(text))
        }}
        onChange={(e) => {
          setText(e.target.value)
          onChange(parseAmount(e.target.value))
        }}
        {...rest}
      />
      {currency && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-faint">{currency === 'EUR' ? '€' : currency}</span>}
    </div>
  )
  if (!label) return el
  return (
    <Field label={label} hint={hint} className={wrapClass} htmlFor={auto}>
      {el}
    </Field>
  )
}

export function Checkbox({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn('flex items-start gap-2.5 cursor-pointer select-none', disabled && 'opacity-50 pointer-events-none')}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
      <span className="flex flex-col">
        <span>{label}</span>
        {hint && <span className="text-[12px] text-faint">{hint}</span>}
      </span>
    </label>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn('relative h-5 w-9 rounded-full transition-colors duration-150 shrink-0', checked ? 'bg-accent' : 'bg-border')}
    >
      <span className={cn('absolute left-0 top-0.5 size-4 rounded-full bg-panel transition-transform duration-150 shadow-sm', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
    </button>
  )
}

/* ───────────── Presentación ───────────── */

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('card', className)} {...rest}>
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-4 pt-4 pb-3', className)}>
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h3>
        {subtitle && <p className="text-[12px] text-faint mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'violet'

const toneClass: Record<Tone, string> = {
  neutral: 'bg-raised text-muted',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  accent: 'bg-accent-soft text-accent',
  violet: 'bg-violet-soft text-violet',
}
export const toneBg: Record<Tone, string> = {
  neutral: 'bg-faint',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  accent: 'bg-accent',
  violet: 'bg-violet',
}

export const toneText: Record<Tone, string> = {
  neutral: 'text-muted',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
  accent: 'text-accent',
  violet: 'text-violet',
}

export function toneOf(color: string | null | undefined): Tone {
  return (['neutral', 'success', 'warning', 'danger', 'info', 'accent', 'violet'] as Tone[]).includes(color as Tone) ? (color as Tone) : 'neutral'
}

export function Badge({ tone = 'neutral', children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap', toneClass[tone], className)}>
      {dot && <span className={cn('size-1.5 rounded-full', toneBg[tone])} />}
      {children}
    </span>
  )
}

export function Dot({ tone = 'neutral', className }: { tone?: Tone; className?: string }) {
  return <span className={cn('inline-block size-2 rounded-full shrink-0', toneBg[tone], className)} />
}

export function Money({ value, currency = 'EUR', className, sign, colored }: { value: number; currency?: string; className?: string; sign?: boolean; colored?: boolean }) {
  return (
    <span className={cn('amount whitespace-nowrap', colored && value > 0 && 'text-success', colored && value < 0 && 'text-danger', className)}>
      {money(value, currency, { sign })}
    </span>
  )
}

export function Progress({ value, className, tone = 'accent' }: { value: number; className?: string; tone?: Tone }) {
  return (
    <div className={cn('h-1 rounded-full bg-raised overflow-hidden', className)} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-[width] duration-700 ease-[var(--ease-soft)]', toneBg[tone])} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  )
}

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center py-14 px-6', className)}>
      {icon && <div className="mb-4 flex size-11 items-center justify-center rounded-full bg-raised text-faint">{icon}</div>}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-muted text-[13px] leading-relaxed">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} />
}

export function PageSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  )
}

/** Mide el elemento seleccionado dentro de un contenedor para deslizar una píldora o subrayado hasta él. */
function useGlide(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ x: number; w: number; ready: boolean } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-selected="true"]')
      setBox((b) => (on ? { x: on.offsetLeft, w: on.offsetWidth, ready: !!b } : null))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [dep])
  return { ref, box }
}

export function Segmented<T extends string>({ value, onChange, options, className, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode }[]; className?: string; size?: 'sm' | 'md' }) {
  const { ref, box } = useGlide(`${value}|${options.length}`)
  return (
    <div ref={ref} className={cn('relative inline-flex rounded-full bg-raised p-[3px]', className)} role="tablist">
      {box && (
        <span
          aria-hidden
          className={cn('absolute top-[3px] bottom-[3px] left-0 rounded-full bg-panel shadow-[0_1px_2px_rgba(0,0,0,0.08),0_2px_8px_-2px_rgba(0,0,0,0.12)] ring-1 ring-border-soft', box.ready && 'glide')}
          style={{ width: box.w, transform: `translateX(${box.x}px)` }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'relative z-[1] inline-flex items-center gap-1.5 rounded-full px-3 transition-colors duration-200',
            size === 'sm' ? 'h-7 text-[12px]' : 'h-8 text-[13px]',
            value === o.value ? 'text-text font-medium' : 'text-muted hover:text-text',
            !box && value === o.value && 'bg-panel shadow-sm',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, tabs, className }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  const { ref, box } = useGlide(`${value}|${tabs.length}`)
  return (
    <div ref={ref} className={cn('relative flex gap-1 border-b border-border-soft overflow-x-auto', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn('relative h-10 px-3 text-[13px] whitespace-nowrap transition-colors duration-200', value === t.value ? 'text-text font-semibold' : 'text-muted hover:text-text')}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 text-faint tabular font-normal">{t.count}</span>}
        </button>
      ))}
      {box && <span aria-hidden className={cn('absolute bottom-0 left-0 h-[2px] rounded-full bg-ink', box.ready && 'glide')} style={{ width: Math.max(0, box.w - 16), transform: `translateX(${box.x + 8}px)` }} />}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-raised px-1 text-[11px] text-faint font-sans">{children}</kbd>
}

/* ───────────── Piezas ilustrativas ───────────── */

const tileClass: Record<Tone, string> = {
  neutral: 'from-raised to-hover text-muted ring-border-soft',
  success: 'from-success-soft to-success/5 text-success ring-success/15',
  warning: 'from-warning-soft to-warning/5 text-warning ring-warning/15',
  danger: 'from-danger-soft to-danger/5 text-danger ring-danger/15',
  info: 'from-info-soft to-info/5 text-info ring-info/15',
  accent: 'from-accent-soft to-accent/5 text-accent ring-accent/15',
  violet: 'from-violet-soft to-violet/5 text-violet ring-violet/15',
}

/** Icono en un cuadrado redondeado con degradado suave, al estilo de los iconos de app. */
export function IconTile({ icon, tone = 'accent', size = 'md', className }: { icon: ReactNode; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const s = { sm: 'size-7 rounded-lg [&>svg]:size-3.5', md: 'size-9 rounded-[10px] [&>svg]:size-[18px]', lg: 'size-12 rounded-[14px] [&>svg]:size-6' }[size]
  return <span className={cn('inline-flex shrink-0 items-center justify-center bg-gradient-to-br ring-1 ring-inset', tileClass[tone], s, className)}>{icon}</span>
}

const AVATAR_TONES: Tone[] = ['accent', 'info', 'neutral', 'success']

/** Iniciales de un contacto con un color estable (siempre el mismo para el mismo nombre). */
export function Avatar({ name, size = 'md', className }: { name: string | null | undefined; size?: 'sm' | 'md'; className?: string }) {
  const n = (name ?? '').trim()
  const words = n.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean)
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase()
  let h = 0
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const tone = AVATAR_TONES[h % AVATAR_TONES.length]
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight', toneClass[tone], size === 'sm' ? 'size-6 text-[10px]' : 'size-8 text-[11px]', className)} aria-hidden>
      {initials}
    </span>
  )
}

export function PageHeader({ title, subtitle, actions, children, icon, tone = 'accent' }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; icon?: ReactNode; tone?: Tone }) {
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          {icon && <IconTile icon={icon} tone={tone} size="lg" className="hidden sm:inline-flex" />}
          <div className="min-w-0">
            <h1 className="text-[26px] md:text-[32px] font-bold tracking-[-0.035em] leading-[1.1]">{title}</h1>
            {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

export function Stat({
  label,
  value,
  hint,
  tone,
  onClick,
  className,
  icon,
  iconTone = 'accent',
  children,
}: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
  tone?: Tone
  onClick?: () => void
  className?: string
  /** Icono ilustrativo arriba a la derecha. */
  icon?: ReactNode
  iconTone?: Tone
  /** Pieza visual debajo (barra de progreso, minigráfico…). */
  children?: ReactNode
}) {
  const Comp = onClick ? 'button' : 'div'
  return (
    <Comp onClick={onClick} className={cn('card p-[18px] text-left flex flex-col gap-1 min-w-0', onClick && 'press hover:border-border', className)}>
      <span className="flex items-start justify-between gap-2">
        <span className="text-[12px] text-muted">{label}</span>
        {icon && <IconTile icon={icon} tone={iconTone} size="sm" className="-mt-0.5 -mr-0.5" />}
      </span>
      <span className="text-[22px] md:text-[26px] font-bold tracking-[-0.03em] amount truncate">{value}</span>
      {hint && <span className={cn('text-[12px] truncate', tone ? toneText[tone] : 'text-faint')}>{hint}</span>}
      {children}
    </Comp>
  )
}

export function Table({ children, className, compact }: { children: ReactNode; className?: string; compact?: boolean }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className={cn('data-table', compact && 'compact')}>{children}</table>
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder = 'Buscar…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cn('relative', className)}>
      <svg className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="field-input pl-8" aria-label={placeholder} />
    </div>
  )
}
