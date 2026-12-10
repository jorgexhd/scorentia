// Feedback del publisher por rondas: cada punto se marca como hecho.
import { useState } from 'react'
import { MessageSquareText, Plus, Trash2, X } from 'lucide-react'
import { fmtDate, todayISO, cn } from '@/lib/format'
import { feedbackRound, splitFeedback, togglePoint } from '@/lib/feedback'
import type { FeedbackRound } from '@/lib/types'
import { Button, Input, Textarea } from '../ui'

export function FeedbackSection({ rounds, onChange }: { rounds: FeedbackRound[]; onChange: (next: FeedbackRound[]) => void }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [date, setDate] = useState(todayISO())
  const sorted = [...rounds].sort((a, b) => b.date.localeCompare(a.date))
  const pending = rounds.reduce((s, r) => s + r.points.filter((p) => !p.done).length, 0)
  const preview = splitFeedback(text)

  const add = () => {
    if (!preview.length) return
    onChange([...rounds, feedbackRound(text, date)])
    setText('')
    setDate(todayISO())
    setAdding(false)
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h4 className="flex flex-1 items-center gap-2 text-[13px] font-semibold [&_svg]:size-4 [&_svg]:text-faint">
          <MessageSquareText />
          Feedback
          {pending > 0 ? <span className="font-normal text-warning tabular">{pending} pendiente{pending === 1 ? '' : 's'}</span> : rounds.length > 0 ? <span className="font-normal text-success">todo hecho</span> : null}
        </h4>
        {!adding && (
          <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>
            Añadir feedback
          </Button>
        )}
      </div>

      {adding && (
        <div className="space-y-2.5 rounded-card border border-border-soft p-3">
          <Textarea
            autoFocus
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'Pega el feedback tal cual te llega. Cada viñeta, número o párrafo será un punto:\n\n1. 0:45 — subir la percusión\n2. Final más épico'}
          />
          <div className="flex flex-wrap items-end gap-2">
            <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} wrapClass="w-40" />
            <span className="flex-1 pb-2 text-[12px] text-faint">{preview.length ? `${preview.length} punto${preview.length === 1 ? '' : 's'}` : ''}</span>
            <Button size="sm" onClick={() => (setAdding(false), setText(''))}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" disabled={!preview.length} onClick={add}>
              Añadir
            </Button>
          </div>
        </div>
      )}

      {sorted.map((r) => {
        const done = r.points.filter((p) => p.done).length
        return (
          <div key={r.id} className="overflow-hidden rounded-card border border-border-soft">
            <div className="group flex items-center gap-2 border-b border-border-soft bg-raised/50 px-3 py-1.5 text-[12px]">
              <span className="font-medium">{fmtDate(r.date, "d 'de' MMMM yyyy")}</span>
              <span className={cn('tabular', done === r.points.length ? 'text-success' : 'text-faint')}>
                {done}/{r.points.length} hechos
              </span>
              <span className="flex-1" />
              <button
                className="text-faint opacity-0 transition-opacity hover:text-danger group-hover:opacity-100 focus-visible:opacity-100"
                aria-label="Eliminar esta ronda de feedback"
                onClick={() => onChange(rounds.filter((x) => x.id !== r.id))}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
            <ul className="divide-y divide-border-soft">
              {r.points.map((p) => (
                <li key={p.id} className="group flex items-start gap-2.5 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={p.done}
                    onChange={() => onChange(togglePoint(rounds, r.id, p.id))}
                    className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--accent)]"
                    aria-label={p.done ? 'Marcar como pendiente' : 'Marcar como hecho'}
                  />
                  <span className={cn('min-w-0 flex-1 text-[13px] leading-relaxed', p.done && 'text-faint line-through decoration-border')}>{p.text}</span>
                  <button
                    className="mt-0.5 text-faint opacity-0 transition-opacity hover:text-danger group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label="Quitar este punto"
                    onClick={() => onChange(rounds.map((x) => (x.id === r.id ? { ...x, points: x.points.filter((y) => y.id !== p.id) } : x)).filter((x) => x.points.length))}
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      })}

      {!rounds.length && !adding && <p className="text-[13px] text-faint">Cuando el publisher te pida cambios, pégalos aquí y ve marcando cada punto.</p>}
    </section>
  )
}
