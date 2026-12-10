// Diálogos de acciones en bloque, compartidos por Ingresos y Gastos.
import { useState } from 'react'
import { CheckCheck } from 'lucide-react'
import { db, uid } from '@/lib/db'
import { cn, money, num, round2, todayISO } from '@/lib/format'
import { accountOptions } from '@/lib/labels'
import { Button, Checkbox, Input, Segmented, Select } from '@/components/ui'
import { Modal } from '@/components/ui/overlay'
import { ProjectSelect } from '@/components/ContactForm'

export interface BulkItem {
  id: string
  /** Fecha del documento (para «En su fecha»). */
  date: string
  /** Pendiente en la moneda del documento. */
  pending: number
  currency: string
  rate: number
  concept: string
  meta: Record<string, unknown> | null
}

type Run = (work: () => Promise<void>, done: string) => Promise<void>

/** Importe en su moneda y, si no es euro, la conversión debajo con la fuente del cambio. */
export function MoneyCell({ value, eur, currency, rate, source }: { value: number; eur: number; currency: string; rate: number; source?: string }) {
  if (currency === 'EUR') return <span className="amount">{money(value)}</span>
  return (
    <span className="inline-flex flex-col items-end leading-tight" title={`1 ${currency} = ${num(rate, 4)} €${source ? ` · ${source}` : ''}`}>
      <span className="amount">{money(value, currency)}</span>
      <span className="amount text-[11px] text-faint">{money(eur)}</span>
    </span>
  )
}

/** Marca como cobrados (in) o pagados (out) varios documentos de una vez. */
export function BulkPayModal({
  open,
  onOpenChange,
  direction,
  items,
  accounts,
  run,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  direction: 'in' | 'out'
  items: BulkItem[]
  accounts: string[]
  run: Run
}) {
  const [when, setWhen] = useState<'doc' | 'today' | 'date'>('doc')
  const [date, setDate] = useState(todayISO())
  const [account, setAccount] = useState('')
  const verb = direction === 'in' ? 'cobrado' : 'pagado'
  const n = items.length
  const total = round2(items.reduce((s, x) => s + x.pending * x.rate, 0))
  async function go() {
    onOpenChange(false)
    await run(async () => {
      const table = direction === 'in' ? 'sales_docs' : 'expenses'
      for (const x of items) {
        const eur = round2(x.pending * x.rate)
        await db.insert('movements', {
          id: uid(),
          account_id: null,
          date: when === 'doc' ? x.date : when === 'today' ? todayISO() : date,
          amount: direction === 'in' ? eur : -eur,
          doc_amount: x.pending,
          concept: `${direction === 'in' ? 'Cobro' : 'Pago'} ${x.concept}`.trim(),
          invoice_id: direction === 'in' ? x.id : null,
          expense_id: direction === 'out' ? x.id : null,
          payroll_id: null,
          kind: 'payment',
          transfer_id: null,
          notes: null,
        })
        if (account) await db.update(table, x.id, { meta: { ...(x.meta ?? {}), account } })
      }
    }, `${n} marcado${n === 1 ? '' : 's'} como ${verb}${n === 1 ? '' : 's'}`)
  }
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Marcar ${n} como ${verb}${n === 1 ? '' : 's'}`}
      description={`Se registra ${direction === 'in' ? 'el cobro' : 'el pago'} de lo pendiente: ${money(total)} en total.`}
      size="sm"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button variant="primary" icon={<CheckCheck className="size-4" />} onClick={go} disabled={!n}>
            Marcar {verb}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-[13px] font-medium">Fecha {direction === 'in' ? 'de cobro' : 'de pago'}</div>
          <Segmented
            value={when}
            onChange={setWhen}
            options={[
              { value: 'doc', label: 'La de cada documento' },
              { value: 'today', label: 'Hoy' },
              { value: 'date', label: 'Otra' },
            ]}
            size="sm"
          />
        </div>
        {when === 'date' && <Input type="date" label="Fecha" value={date} onChange={(e) => setDate(e.target.value)} />}
        <Select
          label={direction === 'in' ? 'Cobrado en' : 'Pagado desde'}
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          options={[{ value: '', label: 'Sin cambios' }, ...accountOptions(accounts)]}
          hint="Cuenta interna, solo para ti"
        />
      </div>
    </Modal>
  )
}

/** Cambia categoría, cuenta o proyecto de varios documentos a la vez. */
export function BulkEditModal({
  open,
  onOpenChange,
  table,
  items,
  categories,
  accounts,
  run,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  table: 'sales_docs' | 'expenses'
  items: BulkItem[]
  categories: { id: string; name: string }[]
  accounts: string[]
  run: Run
}) {
  const KEEP = '__keep'
  const [category, setCategory] = useState(KEEP)
  const [account, setAccount] = useState(KEEP)
  const [changeProject, setChangeProject] = useState(false)
  const [project, setProject] = useState<string | null>(null)
  const n = items.length
  const changes = [category !== KEEP, account !== KEEP, changeProject].filter(Boolean).length
  async function go() {
    onOpenChange(false)
    await run(async () => {
      for (const x of items) {
        const patch: Record<string, unknown> = {}
        if (category !== KEEP) patch.category = category || null
        if (account !== KEEP) patch.meta = { ...(x.meta ?? {}), account: account || undefined }
        if (changeProject) patch.project_id = project
        await db.update(table, x.id, patch)
      }
    }, `${n} actualizado${n === 1 ? '' : 's'}`)
    setCategory(KEEP)
    setAccount(KEEP)
    setChangeProject(false)
  }
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Editar ${n} ${table === 'expenses' ? (n === 1 ? 'gasto' : 'gastos') : n === 1 ? 'documento' : 'documentos'}`}
      description="Solo cambia lo que elijas; el resto se queda como está."
      size="sm"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button variant="primary" onClick={go} disabled={!changes}>
            Aplicar a {n}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select label="Categoría" value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: KEEP, label: 'Sin cambios' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
        <Select
          label={table === 'expenses' ? 'Pagado desde' : 'Cobrado en'}
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          options={[{ value: KEEP, label: 'Sin cambios' }, { value: '', label: 'Sin indicar' }, ...accountOptions(accounts)]}
        />
        <div className={cn('space-y-3 rounded-card border border-border-soft p-3', changeProject && 'border-border')}>
          <Checkbox checked={changeProject} onChange={setChangeProject} label="Cambiar el proyecto" />
          {changeProject && <ProjectSelect value={project} onChange={setProject} label="Proyecto" />}
        </div>
      </div>
    </Modal>
  )
}
