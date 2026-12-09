import { format, parseISO, isValid, differenceInCalendarDays } from 'date-fns'
import { es } from 'date-fns/locale'

const moneyFmt = new Map<string, Intl.NumberFormat>()
export function money(value: number | null | undefined, currency = 'EUR', opts: { sign?: boolean; decimals?: number } = {}) {
  const v = Number(value ?? 0)
  const key = `${currency}-${opts.decimals ?? 2}-${opts.sign ? 's' : ''}`
  if (!moneyFmt.has(key))
    moneyFmt.set(
      key,
      new Intl.NumberFormat('es-ES', {
        style: 'currency',
        currency,
        minimumFractionDigits: opts.decimals ?? 2,
        maximumFractionDigits: opts.decimals ?? 2,
        signDisplay: opts.sign ? 'exceptZero' : 'auto',
        useGrouping: 'always' as any,
      }),
    )
  return moneyFmt.get(key)!.format(Math.abs(v) < 0.005 ? 0 : v)
}

export function num(value: number | null | undefined, decimals = 2) {
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: 'always' as any,
  }).format(Number(value ?? 0))
}

export function pct(value: number | null | undefined, decimals = 0) {
  return `${num(value, decimals)} %`
}

export function toDate(d: string | Date | null | undefined): Date | null {
  if (!d) return null
  if (d instanceof Date) return d
  const p = parseISO(d)
  return isValid(p) ? p : null
}

export function fmtDate(d: string | Date | null | undefined, pattern = 'd MMM yyyy') {
  const date = toDate(d)
  return date ? format(date, pattern, { locale: es }) : '—'
}

export function fmtShort(d: string | Date | null | undefined) {
  const date = toDate(d)
  if (!date) return '—'
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return format(date, sameYear ? 'd MMM' : 'd MMM yy', { locale: es })
}

export function todayISO() {
  return format(new Date(), 'yyyy-MM-dd')
}

export function isoDate(d: Date) {
  return format(d, 'yyyy-MM-dd')
}

export function daysUntil(d: string | null | undefined) {
  const date = toDate(d)
  if (!date) return null
  return differenceInCalendarDays(date, new Date())
}

export function relativeDue(d: string | null | undefined) {
  const n = daysUntil(d)
  if (n === null) return ''
  if (n === 0) return 'hoy'
  if (n === 1) return 'mañana'
  if (n === -1) return 'ayer'
  if (n < 0) return `hace ${-n} días`
  if (n < 14) return `en ${n} días`
  return fmtShort(d)
}

export function fileSize(bytes: number | null | undefined) {
  const b = Number(bytes ?? 0)
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

export function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Parsea importes escritos a la española ("1.234,56") o con punto decimal. */
export function parseAmount(input: string): number {
  let s = input.trim().replace(/\s|€|\$|£/g, '')
  if (!s) return 0
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (s.includes(',')) s = s.replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? n : 0
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

export function cn(...parts: (string | false | null | undefined | 0)[]) {
  return parts.filter(Boolean).join(' ')
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

/** «miércoles, 9 de diciembre» → «Miércoles, 9 de diciembre». */
export function capFirst(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
