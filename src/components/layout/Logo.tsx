import { cn } from '@/lib/format'

/** Barras del símbolo (rejilla de 24): un pulso simétrico con la central en azul. */
const BARS: [number, number, number][] = [
  [5.5, 9.5, 14.5],
  [8.75, 7, 17],
  [12, 4, 20],
  [15.25, 7, 17],
  [18.5, 9.5, 14.5],
]

/** Símbolo de pulso: cinco barras (pulso y partitura); la central lleva el azul de la marca. */
export function PulseMark({ className, animated }: { className?: string; animated?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {BARS.map(([x, y1, y2], i) => (
        <line
          key={i}
          x1={x}
          x2={x}
          y1={y1}
          y2={y2}
          stroke={i === 2 ? 'var(--color-accent)' : 'currentColor'}
          strokeWidth={2}
          strokeLinecap="round"
          style={animated ? { transformOrigin: `${x}px 12px`, animation: `pulse-bar 1.1s ${i * 0.12}s ease-in-out infinite alternate` } : undefined}
        />
      ))}
      {animated && <style>{`@keyframes pulse-bar { from { transform: scaleY(.45) } to { transform: scaleY(1) } } @media (prefers-reduced-motion: reduce) { line { animation: none !important } }`}</style>}
    </svg>
  )
}

/** El símbolo dentro de su pastilla de tinta (como el icono de la app). */
export function LogoTile({ className, size = 'md' }: { className?: string; size?: 'md' | 'lg' }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center bg-ink shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]', size === 'lg' ? 'size-12 rounded-[14px]' : 'size-7 rounded-[9px]', className)}>
      <PulseMark className={cn('text-on-ink', size === 'lg' ? 'size-8' : 'size-[19px]')} />
    </span>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('select-none font-bold leading-none tracking-[-0.045em]', className)}>
      scorentia<span className="text-accent">.</span>
    </span>
  )
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoTile />
      {!compact && <Wordmark className="text-[21px]" />}
    </span>
  )
}
