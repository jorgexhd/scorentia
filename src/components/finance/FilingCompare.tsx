// Comparación «tu cálculo / gestoría» en Impuestos y el formulario para registrar lo presentado.
import { createContext, useContext, useState, type ReactNode } from 'react'
import { AlertTriangle, Building2, CheckCircle2, CircleDollarSign, Copy, Pencil, UserRound } from 'lucide-react'
import { cn, fmtDate, money, num, parseAmount, round2, todayISO } from '@/lib/format'
import { boxLabel, compareBoxes, sortBoxes, filedBy, filingResult, MODEL_BOXES, RESULT_BOX, type FilingModel } from '@/lib/filings'
import type { Filing } from '@/lib/types'
import { Badge, Button, Card, Input, Segmented, Select } from '@/components/ui'
import { Modal } from '@/components/ui/overlay'

export interface Compare {
  model: FilingModel
  mine: Record<string, number>
  theirs: Record<string, number>
  by: 'gestoria' | 'self'
}

export const CompareCtx = createContext<Compare | null>(null)
export const useCompare = () => useContext(CompareCtx)

export const whoLabel = (by: 'gestoria' | 'self' | null | undefined) => (by === 'self' ? 'Presentado' : 'Gestoría')

/** Cabecera de las dos columnas cuando hay casillas presentadas. */
export function CompareHeader() {
  const c = useCompare()
  if (!c) return null
  return (
    <div className="flex items-center gap-2 border-b border-border-soft bg-raised/40 px-3 py-1.5 text-[11px] font-medium text-faint sm:gap-3 sm:px-4">
      <span className="min-w-9" />
      <span className="flex-1" />
      <span className="w-[4.75rem] shrink-0 text-right sm:w-28">Tu cálculo</span>
      <span className="w-[4.75rem] shrink-0 text-right sm:w-28 text-text">{whoLabel(c.by)}</span>
      <span className="w-3.5" />
    </div>
  )
}

/** Casillas presentadas que la app no calcula (o no muestra en este modelo). */
export function ExtraBoxes({ shown }: { shown: string[] }) {
  const c = useCompare()
  if (!c) return null
  const extra = sortBoxes(
    c.model,
    Object.keys(c.theirs).filter((n) => !shown.includes(n) && Math.abs(Number(c.theirs[n])) > 0.005),
  )
  if (!extra.length) return null
  return (
    <Card className="overflow-hidden">
      <div className="px-4 pb-2 pt-4">
        <h3 className="text-[14px] font-semibold">Otras casillas que presentó {c.by === 'self' ? 'tu declaración' : 'la gestoría'}</h3>
        <p className="mt-0.5 text-[12px] text-muted">
          No salen arriba. Si «Tu cálculo» está vacío, la app no la calcula así: suele ser un criterio distinto (por ejemplo, exportaciones frente a operaciones no sujetas).
        </p>
      </div>
      <div className="border-t border-border-soft">
        {extra.map((n) => (
          <div key={n} className="flex items-center gap-2 border-b border-border-soft px-3 py-2.5 last:border-b-0 sm:gap-3 sm:px-4">
            <span className="mono inline-flex h-6 min-w-9 items-center justify-center rounded-[6px] border border-border-soft px-1.5 text-[11px] text-faint">{n}</span>
            <span className="min-w-0 flex-1 text-[13px]">{boxLabel(c.model, n)}</span>
            <span className="amount w-[4.75rem] shrink-0 text-right sm:w-28 text-[13px] text-faint">{c.mine[n] != null ? num(c.mine[n]) : '—'}</span>
            <span className="amount w-[4.75rem] shrink-0 text-right sm:w-28 text-[13px] font-medium">{num(Number(c.theirs[n]))}</span>
            <span className="w-3.5" />
          </div>
        ))}
      </div>
    </Card>
  )
}

/** Aviso arriba de cada modelo: coincide, difiere o falta meter las casillas. */
export function FiledBanner({ model, filing, mine, onEdit }: { model: FilingModel; filing: Filing | undefined; mine: Record<string, number>; onEdit: () => void }) {
  if (!filing) return null
  const by = filedBy(filing)
  const who = by === 'self' ? 'Lo presentaste tú' : 'Presentado por la gestoría'
  const rb = RESULT_BOX[model]
  const theirsResult = filingResult(model, filing)
  const mineResult = rb ? mine[rb] : undefined
  const icon = by === 'self' ? <UserRound className="size-4" /> : <Building2 className="size-4" />
  if (!filing.boxes || !Object.keys(filing.boxes).length) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-card border border-border-soft bg-raised/50 px-4 py-3 text-[13px]">
        <span className="text-muted">{icon}</span>
        <span className="min-w-0 flex-1">
          <strong className="font-medium">{who}</strong> el {fmtDate(filing.filed_at)}
          {theirsResult != null && rb ? <> · resultado {money(theirsResult)}</> : null}
          <span className="block text-[12px] text-faint">Añade sus casillas para compararlas con tu cálculo, casilla a casilla.</span>
        </span>
        <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={onEdit}>
          Añadir casillas
        </Button>
      </div>
    )
  }
  const { diffs, checked } = compareBoxes(model, mine, filing.boxes)
  const ok = diffs.length === 0
  return (
    <div className={cn('flex flex-wrap items-start gap-3 rounded-card px-4 py-3 text-[13px]', ok ? 'bg-success-soft' : 'bg-warning-soft')}>
      <span className={cn('mt-0.5', ok ? 'text-success' : 'text-warning')}>{ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}</span>
      <div className="min-w-0 flex-1">
        <div>
          <strong className="font-medium">{who}</strong> el {fmtDate(filing.filed_at)}
          {checked === 0 ? ' · casillas guardadas (ninguna se puede comparar con tu cálculo).' : ok ? ` · tu cálculo coincide en las ${checked} casillas.` : ` · ${diffs.length} de ${checked} casillas no coinciden con tu cálculo.`}
        </div>
        {rb && theirsResult != null && mineResult != null && Math.abs(theirsResult - mineResult) > 0.01 && (
          <div className="mt-0.5 text-[12px] text-muted">
            Resultado: {by === 'self' ? 'presentado' : 'gestoría'} <strong className="amount text-text">{money(theirsResult)}</strong> · tú <span className="amount">{money(mineResult)}</span> ·
            diferencia{' '}
            <span className="amount">
              {money(round2(theirsResult - mineResult), 'EUR', {
                sign: true,
              })}
            </span>
            . Se usa lo presentado.
          </div>
        )}
        {!ok && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {diffs.slice(0, 6).map((d) => (
              <span
                key={d.n}
                className="inline-flex items-center gap-1 rounded-full bg-panel/70 px-2 py-0.5 text-[11px]"
                title={`${d.label}: tú ${d.mine != null ? num(d.mine) : '—'} · presentado ${num(d.theirs)}`}
              >
                <span className="mono text-faint">{d.n}</span>
                <span className="amount">{d.delta != null ? (d.delta > 0 ? '+' : '') + num(d.delta) : num(d.theirs)}</span>
              </span>
            ))}
            {diffs.length > 6 && <span className="text-[11px] text-faint">y {diffs.length - 6} más</span>}
          </div>
        )}
      </div>
      <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={onEdit}>
        Editar
      </Button>
    </div>
  )
}

export interface FilingTarget {
  key: string
  label: string
  model: FilingModel
  /** Importe a pagar según tu cálculo (para proponerlo). */
  amount: number
  mine: Record<string, number>
}

/** Registrar o editar lo presentado: quién, cuándo, casillas, pago y notas. */
export function FilingModal({
  target,
  existing,
  accounts,
  onClose,
  onSave,
  onUnmark,
}: {
  target: FilingTarget | null
  existing: Filing | undefined
  accounts: { id: string; name: string }[]
  onClose: () => void
  onSave: (f: Filing, accountId: string | null) => Promise<void>
  /** Devuelve false si se canceló. */
  onUnmark: () => Promise<boolean>
}) {
  const [lastKey, setLastKey] = useState<string | null>(null)
  const [by, setBy] = useState<'gestoria' | 'self'>('gestoria')
  const [date, setDate] = useState(todayISO())
  const [values, setValues] = useState<Record<string, string>>({})
  const [amount, setAmount] = useState('')
  const [amountTouched, setAmountTouched] = useState(false)
  const [note, setNote] = useState('')
  const [refund, setRefund] = useState(false)
  const [accountId, setAccountId] = useState('')
  const [showAll, setShowAll] = useState(false)
  if (target && target.key !== lastKey) {
    setLastKey(target.key)
    setBy(existing?.by ?? 'gestoria')
    setDate(existing?.filed_at ?? todayISO())
    setValues(Object.fromEntries(Object.entries(existing?.boxes ?? {}).map(([k, v]) => [k, num(Number(v))])))
    setAmount(num(existing ? Number(existing.amount) || 0 : round2(Math.max(0, target.amount))))
    setAmountTouched(!!existing)
    setNote(existing?.note ?? '')
    setRefund(!!existing?.refund)
    setAccountId(existing ? '' : (accounts[0]?.id ?? ''))
    setShowAll(false)
  }
  const close = () => {
    onClose()
    setLastKey(null)
  }
  if (!target) return <Modal open={false} onOpenChange={() => undefined} title="" />
  const defs = MODEL_BOXES[target.model]
  const rb = RESULT_BOX[target.model]
  const visible = defs.filter((d) => showAll || d.key || (values[d.n] ?? '') !== '')
  const setBox = (n: string, v: string) => {
    setValues((s) => ({ ...s, [n]: v }))
    if (n === rb && !amountTouched) setAmount(v.trim() ? num(Math.max(0, parseAmount(v))) : '')
  }
  const copyMine = () => {
    const next = { ...values }
    for (const d of visible) if (!(next[d.n] ?? '').trim() && target.mine[d.n] != null) next[d.n] = num(target.mine[d.n])
    setValues(next)
    if (rb && !amountTouched && next[rb]) setAmount(num(Math.max(0, parseAmount(next[rb]))))
  }
  const resultTyped = rb && (values[rb] ?? '').trim() ? parseAmount(values[rb]) : null
  const negative303Q4 = /^303-\d{4}-4$/.test(target.key) && (resultTyped ?? target.amount) < 0
  const paid = parseAmount(amount)

  async function save() {
    const boxes: Record<string, number> = {}
    for (const [k, v] of Object.entries(values)) if (v.trim()) boxes[k] = round2(parseAmount(v))
    const f: Filing = {
      filed_at: date,
      amount: round2(Math.max(0, paid)),
      movement_id: existing?.movement_id ?? null,
      by,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(negative303Q4 && refund ? { refund: true } : {}),
      ...(Object.keys(boxes).length ? { boxes } : {}),
      ...(rb && boxes[rb] != null ? { result: boxes[rb] } : existing?.result != null ? { result: existing.result } : {}),
    }
    await onSave(f, !existing && accountId && f.amount > 0 ? accountId : null)
    close()
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && close()}
      title={existing ? `${target.label} · presentado` : `Presentar ${target.label}`}
      description="Mete las casillas tal y como salen en el modelo presentado: se comparan con tu cálculo y mandan en la previsión."
      size="md"
      footer={
        <>
          {existing && (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={async () => {
                if (await onUnmark()) close()
              }}
            >
              Marcar como pendiente
            </Button>
          )}
          <Button onClick={close}>Cancelar</Button>
          <Button variant="primary" icon={<CircleDollarSign className="size-4" />} onClick={save}>
            {existing ? 'Guardar' : 'Marcar presentado'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 text-[13px] font-medium">Lo presentó</div>
            <Segmented
              value={by}
              onChange={setBy}
              options={[
                {
                  value: 'gestoria',
                  label: 'La gestoría',
                  icon: <Building2 className="size-3.5" />,
                },
                {
                  value: 'self',
                  label: 'Yo',
                  icon: <UserRound className="size-3.5" />,
                },
              ]}
              size="sm"
            />
          </div>
          <Input label="Fecha de presentación" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        {defs.length > 0 && (
          <div className="rounded-card border border-border-soft">
            <div className="flex items-center justify-between gap-2 border-b border-border-soft px-3 py-2">
              <span className="text-[13px] font-medium">Casillas presentadas</span>
              <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={copyMine} title="Rellena las vacías con tu cálculo">
                Copiar mis cifras
              </Button>
            </div>
            <div className="max-h-[42vh] divide-y divide-border-soft overflow-y-auto">
              {visible.map((d) => {
                const v = values[d.n] ?? ''
                const mine = target.mine[d.n]
                const differs = v.trim() && mine != null && Math.abs(parseAmount(v) - mine) > 0.01
                return (
                  <label key={d.n} className="flex items-center gap-3 px-3 py-1.5">
                    <span className="mono inline-flex h-6 min-w-10 items-center justify-center rounded-[6px] border border-border-soft px-1.5 text-[11px] text-faint">{d.n}</span>
                    <span className="min-w-0 flex-1 text-[13px]">
                      {d.label}
                      {differs && <span className="block text-[11px] text-warning">Tu cálculo: {num(mine)}</span>}
                    </span>
                    <input
                      inputMode="decimal"
                      value={v}
                      onChange={(e) => setBox(d.n, e.target.value)}
                      placeholder={mine != null ? num(mine) : '—'}
                      className={cn('field-input amount h-8 w-32 text-right placeholder:text-faint/60', d.n === rb && 'font-semibold')}
                      aria-label={`Casilla ${d.n}`}
                    />
                  </label>
                )
              })}
            </div>
            {defs.length > visible.length || showAll ? (
              <button className="w-full border-t border-border-soft px-3 py-2 text-left text-[12px] text-accent hover:bg-hover" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Ver solo las principales' : `Más casillas (${defs.length - visible.length})`}
              </button>
            ) : null}
          </div>
        )}

        {negative303Q4 && (
          <div className="space-y-2">
            <p className="text-[12px] text-muted">El 4T sale a tu favor. ¿Qué se eligió en el 303?</p>
            <Segmented
              value={refund ? 'refund' : 'carry'}
              onChange={(v) => setRefund(v === 'refund')}
              options={[
                { value: 'carry', label: 'Compensar el año siguiente' },
                { value: 'refund', label: 'Pedir la devolución' },
              ]}
              size="sm"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Importe pagado"
            inputMode="decimal"
            className="amount text-right"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              setAmountTouched(true)
            }}
            hint="0 si salió a compensar o a devolver"
          />
          <Input label="Nota" placeholder="Aplazado, domiciliado, fraccionado…" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {!existing && paid > 0 && (
          <Select
            label="Pagado desde"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            options={[{ value: '', label: 'No registrar el pago en tesorería' }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
          />
        )}
      </div>
    </Modal>
  )
}

/** Etiqueta pequeña para marcar una cifra que viene de lo presentado. */
export function FiledTag({ by, title }: { by: 'gestoria' | 'self' | null; title?: string }) {
  if (!by) return null
  return (
    <span title={title}>
      <Badge tone="info" dot={false} className="!px-1.5 !py-0 text-[10px]">
        {by === 'self' ? 'Presentado' : 'Gestoría'}
      </Badge>
    </span>
  )
}

export function Who({ children }: { children: ReactNode }) {
  return <span className="text-[11px] text-faint">{children}</span>
}
