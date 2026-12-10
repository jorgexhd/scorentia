import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { ArrowLeftRight, Landmark, Pencil, Plus, Trash2, Wallet } from 'lucide-react'
import { addMonths, format } from 'date-fns'
import { es } from 'date-fns/locale'
import { useMutations, useRows } from '@/hooks/useData'
import { useFinance } from '@/hooks/useDomain'
import { uid } from '@/lib/db'
import { cn, fmtShort, money, round2, todayISO } from '@/lib/format'
import { ACCOUNT_KINDS } from '@/lib/labels'
import { docPayState, expensePayState, isIncomeDoc, isRealExpense, model130, model303, currentQuarter, withholdingModel } from '@/lib/tax'
import type { Account, Movement } from '@/lib/types'
import { AmountInput, Badge, Button, Card, CardHeader, EmptyState, Input, Money, PageHeader, PageSkeleton, Segmented, Select, Stat, Table } from '@/components/ui'
import { Menu, Modal, useConfirm } from '@/components/ui/overlay'

export default function Treasury() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const { rows: accounts, loading } = useRows('accounts')
  const { rows: movements } = useRows('movements')
  const { ctx } = useFinance()
  const am = useMutations('accounts')
  const mm = useMutations('movements')
  const confirm = useConfirm()
  const [accFilter, setAccFilter] = useState('')
  const [editAcc, setEditAcc] = useState<Partial<Account> | null>(null)
  const [mov, setMov] = useState<'manual' | 'transfer' | null>(params.get('nuevo') === '1' ? 'manual' : null)
  const today = todayISO()

  useEffect(() => {
    if (params.get('nuevo') === '1') setMov('manual')
  }, [params])

  const balances = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of accounts) map.set(a.id, Number(a.initial_balance || 0))
    for (const m of movements) if (m.account_id && map.has(m.account_id)) {
      const a = accounts.find((x) => x.id === m.account_id)!
      if (m.date >= a.initial_date) map.set(m.account_id, round2(map.get(m.account_id)! + Number(m.amount)))
    }
    return map
  }, [accounts, movements])
  const total = [...balances.entries()].filter(([id]) => !accounts.find((a) => a.id === id)?.archived).reduce((s, [, v]) => s + v, 0)

  // Previsión: cobros y pagos pendientes por mes + impuestos del trimestre en curso
  const forecast = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = addMonths(new Date(), i)
      return { key: format(d, 'yyyy-MM'), label: format(d, 'MMM', { locale: es }), in: 0, out: 0, tax: 0 }
    })
    const bucket = (date: string | null) => {
      const key = (date && date > today ? date : today).slice(0, 7)
      return months.find((m) => m.key === key) ?? null
    }
    for (const d of ctx.docs.filter(isIncomeDoc)) {
      const p = docPayState(d, ctx.movements, today)
      if (p.pending > 0.01 && !['paid', 'cancelled'].includes(p.state)) {
        const b = bucket(d.due_date)
        if (b) b.in += p.pending * Number(d.exchange_rate || 1)
      }
    }
    for (const e of ctx.expenses.filter(isRealExpense)) {
      const p = expensePayState(e, ctx.movements, today)
      if (p.pending > 0.01) {
        const b = bucket(e.due_date ?? e.date)
        if (b) b.out += p.pending * Number(e.exchange_rate || 1)
      }
    }
    const { year, q } = currentQuarter()
    const due = q === 4 ? `${year + 1}-01-30` : `${year}-${String(q * 3 + 1).padStart(2, '0')}-20`
    const taxes = Math.max(0, model303(ctx, year, q).resultadoFinal) + model130(ctx, year, q).aIngresar + withholdingModel(ctx, year, q, '111').retenciones + withholdingModel(ctx, year, q, '115').retenciones
    const b = bucket(due)
    if (b) b.tax += taxes
    let running = total
    return months.map((m) => {
      running = running + m.in - m.out - m.tax
      return { ...m, balance: round2(running) }
    })
  }, [ctx, today, total])

  const list = movements
    .filter((m) => !accFilter || m.account_id === accFilter)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''))
    .slice(0, 300)

  if (loading) return <PageSkeleton />
  const accName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? 'Sin cuenta'
  const docCode = (m: Movement) => (m.invoice_id ? ctx.docs.find((d) => d.id === m.invoice_id)?.code : null)

  return (
    <div>
      <PageHeader icon={<Wallet />} tone="info"
        title="Tesorería"
        subtitle="Saldos, movimientos y previsión de liquidez"
        actions={
          <>
            <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => setMov('transfer')} disabled={accounts.length < 2}>
              Transferencia
            </Button>
            <Button icon={<Plus className="size-4" />} onClick={() => setMov('manual')} disabled={!accounts.length}>
              Movimiento
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditAcc({ name: '', kind: 'bank', currency: 'EUR', initial_balance: 0, initial_date: `${new Date().getFullYear()}-01-01`, archived: false })}>
              Nueva cuenta
            </Button>
          </>
        }
      />

      {!accounts.length ? (
        <Card>
          <EmptyState
            icon={<Landmark className="size-5" />}
            title="Añade tus cuentas"
            description="Banco, PayPal, Wise… Indica el saldo inicial y scorentia. irá sumando los cobros y pagos que registres para saber cuánto dinero tienes realmente disponible."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditAcc({ name: '', kind: 'bank', currency: 'EUR', initial_balance: 0, initial_date: `${new Date().getFullYear()}-01-01`, archived: false })}>
                Nueva cuenta
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Saldo total" value={money(total)} hint={`${accounts.filter((a) => !a.archived).length} cuentas`} />
            {accounts
              .filter((a) => !a.archived)
              .slice(0, 3)
              .map((a) => (
                <div key={a.id} className="card group relative p-4">
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    <Wallet className="size-3.5" /> {a.name}
                    <span className="text-faint">· {ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label}</span>
                  </div>
                  <div className="mt-1 text-[22px] font-semibold amount">{money(balances.get(a.id) ?? 0, a.currency)}</div>
                  {a.iban && <div className="mono mt-0.5 truncate text-[11px] text-faint">{a.iban}</div>}
                  <button className="absolute right-3 top-3 opacity-0 transition-opacity group-hover:opacity-100 text-faint hover:text-text" onClick={() => setEditAcc(a)} aria-label={`Editar ${a.name}`}>
                    <Pencil className="size-3.5" />
                  </button>
                </div>
              ))}
          </div>

          <Card className="mb-5">
            <CardHeader title="Previsión a 6 meses" subtitle="Saldo actual + cobros pendientes − pagos pendientes − impuestos del trimestre en curso (303, 130, 111 y 115)" />
            <div className="overflow-x-auto px-4 pb-4">
              <table className="data-table compact min-w-[640px]">
                <thead>
                  <tr>
                    <th />
                    {forecast.map((m) => (
                      <th key={m.key} className="num capitalize">
                        {m.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="text-muted">Cobros previstos</td>
                    {forecast.map((m) => (
                      <td key={m.key} className="num text-success">
                        {m.in ? `+${money(m.in, 'EUR', { decimals: 0 })}` : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-muted">Pagos previstos</td>
                    {forecast.map((m) => (
                      <td key={m.key} className="num">
                        {m.out ? `−${money(m.out, 'EUR', { decimals: 0 })}` : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="text-muted">Impuestos del trimestre</td>
                    {forecast.map((m) => (
                      <td key={m.key} className="num text-warning">
                        {m.tax ? `−${money(m.tax, 'EUR', { decimals: 0 })}` : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="font-medium">Saldo estimado</td>
                    {forecast.map((m) => (
                      <td key={m.key} className={cn('num font-semibold', m.balance < 0 && 'text-danger')}>
                        {money(m.balance, 'EUR', { decimals: 0 })}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <h3 className="text-[14px] font-semibold">Movimientos</h3>
              <div className="flex gap-2">
                <Select value={accFilter} onChange={(e) => setAccFilter(e.target.value)} options={accounts.map((a) => ({ value: a.id, label: a.name }))} placeholder="Todas las cuentas" className="w-48" aria-label="Cuenta" />
                <Menu
                  trigger={<Button size="icon" aria-label="Cuentas"><Pencil className="size-4" /></Button>}
                  items={accounts.map((a) => ({ label: `Editar ${a.name}${a.archived ? ' (archivada)' : ''}`, onSelect: () => setEditAcc(a) }))}
                />
              </div>
            </div>
            {list.length ? (
              <Table>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Concepto</th>
                    <th>Cuenta</th>
                    <th>Tipo</th>
                    <th className="num">Importe</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {list.map((m) => (
                    <tr key={m.id} className={cn((m.invoice_id || m.expense_id) && 'cursor-pointer')} onClick={() => (m.invoice_id ? nav(ctx.docs.find((d) => d.id === m.invoice_id)?.doc_type === 'royalty' ? `/facturas?ver=${m.invoice_id}` : `/ventas/${m.invoice_id}`) : m.expense_id ? nav(`/gastos?ver=${m.expense_id}`) : undefined)}>
                      <td className="text-muted whitespace-nowrap">{fmtShort(m.date)}</td>
                      <td className="max-w-96 truncate">
                        {m.concept || '—'} {docCode(m) && !m.concept?.includes(docCode(m)!) && <span className="mono text-faint text-[12px]">{docCode(m)}</span>}
                      </td>
                      <td className="text-muted">{accName(m.account_id)}</td>
                      <td>
                        <Badge tone={m.kind === 'payment' || m.kind === 'payroll' ? (m.amount >= 0 ? 'success' : 'neutral') : m.kind === 'transfer' ? 'info' : m.kind === 'tax' ? 'warning' : 'neutral'} dot={false}>
                          {m.kind === 'payment' ? (m.amount >= 0 ? 'Cobro' : 'Pago') : m.kind === 'payroll' ? 'Nómina' : m.kind === 'transfer' ? 'Transferencia' : m.kind === 'tax' ? 'Impuestos' : 'Manual'}
                        </Badge>
                      </td>
                      <td className="num font-medium">
                        <Money value={Number(m.amount)} sign colored />
                      </td>
                      <td>
                        {!m.invoice_id && !m.expense_id && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Eliminar movimiento"
                            onClick={async (e) => {
                              e.stopPropagation()
                              if (!(await confirm({ title: '¿Eliminar movimiento?', confirmLabel: 'Eliminar', danger: true }))) return
                              const pair = m.transfer_id ? movements.filter((x) => x.transfer_id === m.transfer_id) : [m]
                              for (const x of pair) await mm.remove(x.id)
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <EmptyState title="Sin movimientos" description="Los cobros y pagos que registres en facturas y gastos aparecerán aquí automáticamente." />
            )}
          </Card>
        </>
      )}

      <AccountModal account={editAcc} onClose={() => setEditAcc(null)} onSave={async (a) => (a.id ? am.update(a.id, a) : am.create(a))} onDelete={async (a) => {
        if (await confirm({ title: `¿Eliminar la cuenta «${a.name}»?`, description: 'Los movimientos se conservarán sin cuenta asignada.', confirmLabel: 'Eliminar', danger: true })) {
          await am.remove(a.id!)
          setEditAcc(null)
        }
      }} />
      <MovementModal
        mode={mov}
        accounts={accounts.filter((a) => !a.archived)}
        onClose={() => {
          setMov(null)
          if (params.get('nuevo')) setParams({})
        }}
        onSave={async (rows) => {
          for (const r of rows) await mm.create(r)
        }}
      />
    </div>
  )
}

function AccountModal({ account, onClose, onSave, onDelete }: { account: Partial<Account> | null; onClose: () => void; onSave: (a: Partial<Account>) => Promise<unknown>; onDelete: (a: Partial<Account>) => void }) {
  const [a, setA] = useState<Partial<Account>>(account ?? {})
  useEffect(() => setA(account ?? {}), [account])
  return (
    <Modal
      open={!!account}
      onOpenChange={(o) => !o && onClose()}
      title={a.id ? 'Editar cuenta' : 'Nueva cuenta'}
      size="sm"
      footer={
        <>
          {a.id && (
            <Button variant="danger" className="mr-auto" onClick={() => onDelete(a)}>
              Eliminar
            </Button>
          )}
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!a.name?.trim()}
            onClick={async () => {
              await onSave(a)
              onClose()
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Nombre" value={a.name ?? ''} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder="p. ej. Cuenta negocio" autoFocus />
        <Select label="Tipo" value={a.kind ?? 'bank'} onChange={(e) => setA({ ...a, kind: e.target.value as Account['kind'] })} options={ACCOUNT_KINDS} />
        <Input label="IBAN / identificador" value={a.iban ?? ''} onChange={(e) => setA({ ...a, iban: e.target.value || null })} className="mono" />
        <div className="grid grid-cols-2 gap-3">
          <AmountInput label="Saldo inicial" value={a.initial_balance ?? 0} onChange={(n) => setA({ ...a, initial_balance: n })} currency="EUR" />
          <Input label="A fecha de" type="date" value={a.initial_date ?? todayISO()} onChange={(e) => setA({ ...a, initial_date: e.target.value })} />
        </div>
        {a.id && (
          <Segmented
            size="sm"
            value={a.archived ? 'archived' : 'active'}
            onChange={(v) => setA({ ...a, archived: v === 'archived' })}
            options={[
              { value: 'active', label: 'Activa' },
              { value: 'archived', label: 'Archivada' },
            ]}
          />
        )}
      </div>
    </Modal>
  )
}

function MovementModal({ mode, accounts, onClose, onSave }: { mode: 'manual' | 'transfer' | null; accounts: Account[]; onClose: () => void; onSave: (rows: Partial<Movement>[]) => Promise<void> }) {
  const [date, setDate] = useState(todayISO())
  const [amount, setAmount] = useState(0)
  const [sign, setSign] = useState<'in' | 'out'>('out')
  const [concept, setConcept] = useState('')
  const [kind, setKind] = useState<'manual' | 'tax'>('manual')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  useEffect(() => {
    if (mode) {
      setDate(todayISO())
      setAmount(0)
      setConcept('')
      setFrom(accounts[0]?.id ?? '')
      setTo(accounts[1]?.id ?? '')
      setKind('manual')
    }
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!amount) return
    if (mode === 'transfer') {
      const tid = uid()
      await onSave([
        { account_id: from, date, amount: -Math.abs(amount), concept: concept || 'Transferencia', kind: 'transfer', transfer_id: tid, invoice_id: null, expense_id: null, doc_amount: null, notes: null },
        { account_id: to, date, amount: Math.abs(amount), concept: concept || 'Transferencia', kind: 'transfer', transfer_id: tid, invoice_id: null, expense_id: null, doc_amount: null, notes: null },
      ])
    } else {
      await onSave([{ account_id: from, date, amount: sign === 'in' ? Math.abs(amount) : -Math.abs(amount), concept, kind, transfer_id: null, invoice_id: null, expense_id: null, doc_amount: null, notes: null }])
    }
    onClose()
  }
  return (
    <Modal
      open={!!mode}
      onOpenChange={(o) => !o && onClose()}
      title={mode === 'transfer' ? 'Transferencia entre cuentas' : 'Movimiento manual'}
      description={mode === 'manual' ? 'Para pagos de impuestos, aportaciones o retiradas personales. Los cobros y pagos de facturas se registran desde cada documento.' : undefined}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!amount || !from || (mode === 'transfer' && (!to || to === from))}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {mode === 'manual' && (
          <Segmented
            value={sign}
            onChange={setSign}
            options={[
              { value: 'out', label: 'Salida' },
              { value: 'in', label: 'Entrada' },
            ]}
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <AmountInput label="Importe" value={amount} onChange={setAmount} currency="EUR" autoFocus />
        </div>
        <Select label={mode === 'transfer' ? 'Desde' : 'Cuenta'} value={from} onChange={(e) => setFrom(e.target.value)} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        {mode === 'transfer' && <Select label="Hacia" value={to} onChange={(e) => setTo(e.target.value)} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />}
        <Input label="Concepto" value={concept} onChange={(e) => setConcept(e.target.value)} placeholder={mode === 'transfer' ? 'Transferencia' : 'p. ej. Pago modelo 303 1T'} />
        {mode === 'manual' && (
          <Select
            label="Tipo"
            value={kind}
            onChange={(e) => setKind(e.target.value as 'manual' | 'tax')}
            options={[
              { value: 'manual', label: 'Otro movimiento' },
              { value: 'tax', label: 'Pago de impuestos (303, 130…)' },
            ]}
          />
        )}
      </div>
    </Modal>
  )
}
