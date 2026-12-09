import { cn } from '@/lib/format'

/** Símbolo de pulso: cinco barras verticales (pulso y partitura). */
export function PulseMark({ className, animated }: { className?: string; animated?: boolean }) {
  const bars = [
    [4, 9, 15],
    [8, 6, 18],
    [12, 3, 21],
    [16, 6, 18],
    [20, 9.5, 14.5],
  ]
  return (
    <svg viewBox="0 0 24 24" className={cn('text-accent', className)} aria-hidden>
      {bars.map(([x, y1, y2], i) => (
        <line
          key={i}
          x1={x}
          x2={x}
          y1={y1}
          y2={y2}
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          style={animated ? { transformOrigin: `${x}px 12px`, animation: `pulse-bar 1.1s ${i * 0.12}s ease-in-out infinite alternate` } : undefined}
        />
      ))}
      {animated && <style>{`@keyframes pulse-bar { from { transform: scaleY(.45) } to { transform: scaleY(1) } }`}</style>}
    </svg>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-light tracking-[-0.01em] leading-none select-none', className)} style={{ fontWeight: 300 }}>
      scorentia<span className="text-accent">.</span>
    </span>
  )
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span className="flex size-7 items-center justify-center rounded-lg bg-raised border border-border-soft">
        <PulseMark className="size-5" />
      </span>
      {!compact && <Wordmark className="text-[22px]" />}
    </span>
  )
}
