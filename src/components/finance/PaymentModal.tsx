import { useEffect, useState } from 'react'
import { useMutations, useRows } from '@/hooks/useData'
import { todayISO, round2 } from '@/lib/format'
import { AmountInput, Button, Input, Select } from '../ui'
import { Modal } from '../ui/overlay'

/** Registrar cobro (factura) o pago (gasto). Crea un movimiento de tesorería vinculado. */
export function PaymentModal({
  open,
  onOpenChange,
  direction,
  docId,
  pending,
  currency,
  rate,
  concept,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  direction: 'in' | 'out'
  docId: string
  pending: number
  currency: string
  rate: number
  concept: string
}) {
  const { rows: accounts } = useRows('accounts')
  const m = useMutations('movements')
  const [date, setDate] = useState(todayISO())
  const [amount, setAmount] = useState(pending)
  const [eur, setEur] = useState(round2(pending * rate))
  const [account, setAccount] = useState('')
  const [notes, setNotes] = useState('')
  useEffect(() => {
    if (open) {
      setDate(todayISO())
      setAmount(pending)
      setEur(round2(pending * rate))
      setAccount(accounts.find((a) => !a.archived)?.id ?? '')
      setNotes('')
    }
  }, [open, pending, rate, accounts])

  async function save() {
    const eurAmount = currency === 'EUR' ? amount : eur
    await m.create({
      account_id: account || null,
      date,
      amount: direction === 'in' ? eurAmount : -eurAmount,
      doc_amount: amount,
      concept,
      invoice_id: direction === 'in' ? docId : null,
      expense_id: direction === 'out' ? docId : null,
      kind: 'payment',
      transfer_id: null,
      notes: notes || null,
    })
    onOpenChange(false)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={direction === 'in' ? 'Registrar cobro' : 'Registrar pago'}
      size="sm"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!amount}>
            Registrar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <AmountInput label={`Importe (${currency})`} value={amount} onChange={(n) => (setAmount(n), setEur(round2(n * rate)))} currency={currency} autoFocus />
        {currency !== 'EUR' && <AmountInput label="Importe recibido en euros" hint="Lo que entró realmente en tu cuenta (tras comisiones y cambio)" value={eur} onChange={setEur} currency="EUR" />}
        <Select label="Cuenta" value={account} onChange={(e) => setAccount(e.target.value)} options={accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }))} placeholder="Sin cuenta (no afecta a tesorería)" />
        <Input label="Notas" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </Modal>
  )
}
