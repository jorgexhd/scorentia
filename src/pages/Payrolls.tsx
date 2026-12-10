import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { BriefcaseBusiness, Download, Paperclip, Plus, Trash2, X } from 'lucide-react'
import { useMutations, useRows } from '@/hooks/useData'
import { useFinance } from '@/hooks/useDomain'
import { downloadCsv } from '@/lib/csv'
import { uid } from '@/lib/db'
import { fmtDate, fmtShort, money, round2, todayISO } from '@/lib/format'
import { annualEstimate } from '@/lib/tax'
import { payrollYear, workIncome } from '@/lib/irpf'
import type { FileRow, Payroll, PayrollKind } from '@/lib/types'
import { AmountInput, Badge, Button, Card, Checkbox, EmptyState, Input, PageHeader, PageSkeleton, Select, Stat, Table, Textarea } from '@/components/ui'
import { Drawer, useConfirm } from '@/components/ui/overlay'
import { DropZone, FileLine, FilePreview, useFileActions } from '@/components/files'

const KIND_LABEL: Record<PayrollKind, string> = {
  payslip: 'Nómina mensual',
  extra: 'Paga extra',
  settlement: 'Finiquito',
  certificate: 'Certificado anual de retenciones',
}

function blankPayroll(last?: Payroll): Payroll {
  const today = todayISO()
  return {
    id: uid(),
    employer_id: null,
    employer_name: last?.employer_name ?? '',
    employer_tax_id: last?.employer_tax_id ?? '',
    kind: 'payslip',
    date: today,
    period_start: `${today.slice(0, 7)}-01`,
    period_end: today,
    gross: 0,
    in_kind: 0,
    exempt: 0,
    ss_employee: 0,
    irpf_withheld: 0,
    irpf_rate: last?.irpf_rate ?? null,
    net: 0,
    notes: null,
  }
}

export default function Payrolls() {
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const { rows: payrolls, loading } = useRows('payrolls')
  const { rows: files } = useRows('files')
  const { ctx } = useFinance()
  const years = useMemo(() => {
    const ys = new Set([Number(todayISO().slice(0, 4)), ...payrolls.map(payrollYear)])
    return [...ys].sort((a, b) => b - a)
  }, [payrolls])
  const [year, setYear] = useState(() => Number(todayISO().slice(0, 4)))
  const withFiles = useMemo(() => new Set(files.filter((f) => f.entity_type === 'payroll').map((f) => f.entity_id)), [files])

  const list = useMemo(() => payrolls.filter((p) => payrollYear(p) === year).sort((a, b) => b.date.localeCompare(a.date)), [payrolls, year])
  const work = useMemo(() => workIncome(payrolls, year), [payrolls, year])
  const renta = useMemo(() => annualEstimate(ctx, year), [ctx, year])
  const latest = [...payrolls].sort((a, b) => b.date.localeCompare(a.date))[0]

  const isNew = params.get('nuevo') === '1'
  const viewId = params.get('ver')
  const fresh = useMemo(() => (isNew && !loading ? blankPayroll(latest) : null), [isNew, loading]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = fresh ?? (viewId ? (payrolls.find((p) => p.id === viewId) ?? null) : null)
  const close = () => setParams({})

  if (loading) return <PageSkeleton />

  const certEmployers = new Set(list.filter((p) => p.kind === 'certificate').map((p) => (p.employer_tax_id || p.employer_name || '').toLowerCase()))
  const exportCsv = () =>
    downloadCsv(
      `nominas-${year}.csv`,
      ['Fecha de cobro', 'Tipo', 'Empresa', 'CIF', 'Periodo desde', 'Periodo hasta', 'Bruto', 'Especie', 'Exento', 'Seguridad Social', 'Retención IRPF', 'Tipo IRPF', 'Líquido'],
      list.map((p) => [p.date, KIND_LABEL[p.kind], p.employer_name ?? '', p.employer_tax_id ?? '', p.period_start ?? '', p.period_end ?? '', p.gross, p.in_kind, p.exempt, p.ss_employee, p.irpf_withheld, p.irpf_rate ?? '', p.net]),
    )

  return (
    <div>
      <PageHeader icon={<BriefcaseBusiness />} tone="info"
        title="Nóminas"
        subtitle="Trabajo por cuenta ajena: cuenta en la renta junto a tu actividad"
        actions={
          <>
            <Select value={String(year)} onChange={(e) => setYear(Number(e.target.value))} options={years.map((y) => ({ value: String(y), label: String(y) }))} className="w-28" aria-label="Año" />
            <Button icon={<Download className="size-4" />} onClick={exportCsv} disabled={!list.length}>
              Exportar
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
              Nueva nómina
            </Button>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Bruto ${year}`} value={money(work.ingresos)} hint={work.employers ? `${work.employers} empresa${work.employers === 1 ? '' : 's'}` : 'Sin nóminas'} />
        <Stat label="Retenciones IRPF" value={money(work.retenciones)} hint={work.ingresos ? `${Math.round((work.retenciones / work.ingresos) * 1000) / 10} % de media` : 'Se restan en la renta'} />
        <Stat label="Seguridad Social" value={money(work.cotizaciones)} hint="Gasto deducible del trabajo" />
        <Stat label="Rendimiento neto del trabajo" value={money(renta.trabajo.neto)} hint="Tras cotizaciones y gastos del trabajo" onClick={() => nav('/impuestos')} />
      </div>

      {work.employers > 1 && (
        <div className="mb-4 rounded-card border border-border bg-raised/50 px-4 py-3 text-[13px] text-muted">
          Has tenido más de un pagador este año. Cada empresa te retiene como si fuera la única, así que es habitual que en la renta salga a pagar: la previsión ya lo tiene en cuenta.
        </div>
      )}

      <Card className="overflow-hidden">
        {list.length ? (
          <Table>
            <thead>
              <tr>
                <th>Cobro</th>
                <th>Empresa</th>
                <th>Tipo</th>
                <th className="num">Bruto</th>
                <th className="num">S. Social</th>
                <th className="num">IRPF</th>
                <th className="num">Líquido</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const overridden = p.kind !== 'certificate' && certEmployers.has((p.employer_tax_id || p.employer_name || '').toLowerCase())
                return (
                  <tr key={p.id} className="cursor-pointer" onClick={() => setParams({ ver: p.id })}>
                    <td className="whitespace-nowrap text-muted">{fmtShort(p.date)}</td>
                    <td className="max-w-56 truncate">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{p.employer_name || '—'}</span>
                        {withFiles.has(p.id) && <Paperclip className="size-3 shrink-0 text-faint" />}
                      </span>
                    </td>
                    <td>
                      <span className="flex items-center gap-2">
                        <Badge tone={p.kind === 'certificate' ? 'info' : 'neutral'} dot={false}>
                          {KIND_LABEL[p.kind]}
                        </Badge>
                        {overridden && <span className="text-[11px] text-faint" title="Para la renta se usa el certificado anual de esta empresa">· incluida en el certificado</span>}
                      </span>
                    </td>
                    <td className="num">{money(Number(p.gross) + Number(p.in_kind))}</td>
                    <td className="num text-muted">{money(p.ss_employee)}</td>
                    <td className="num text-muted">
                      {money(p.irpf_withheld)}
                      {p.irpf_rate ? <span className="ml-1 text-[11px] text-faint">{p.irpf_rate} %</span> : null}
                    </td>
                    <td className="num font-medium">{money(p.net)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="text-muted">
                  {list.length} registros {certEmployers.size ? '· la renta usa los certificados anuales cuando existen' : ''}
                </td>
                <td className="num">{money(work.ingresos)}</td>
                <td className="num">{money(work.cotizaciones)}</td>
                <td className="num">{money(work.retenciones)}</td>
                <td className="num">{money(work.neto)}</td>
              </tr>
            </tfoot>
          </Table>
        ) : (
          <EmptyState
            icon={<BriefcaseBusiness className="size-5" />}
            title={payrolls.length ? `Sin nóminas en ${year}` : 'Registra tus nóminas'}
            description="Si trabajas para una empresa por cuenta ajena, añade cada nómina o, a final de año, el certificado de retenciones. Se suman a la previsión de la renta."
            action={
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ nuevo: '1' })}>
                Nueva nómina
              </Button>
            }
          />
        )}
      </Card>
      <PayrollDrawer payroll={open} onClose={close} />
    </div>
  )
}

function PayrollDrawer({ payroll, onClose }: { payroll: Payroll | null; onClose: () => void }) {
  const { rows: payrolls } = useRows('payrolls')
  const { rows: files } = useRows('files')
  const { rows: accounts } = useRows('accounts')
  const { rows: movements } = useRows('movements')
  const m = useMutations('payrolls')
  const mm = useMutations('movements')
  const confirm = useConfirm()
  const { upload } = useFileActions()
  const [p, setP] = useState<Payroll | null>(payroll)
  const [pending, setPending] = useState<File[]>([])
  const [register, setRegister] = useState(true)
  const [account, setAccount] = useState('')
  const [preview, setPreview] = useState<FileRow | null>(null)
  const [saving, setSaving] = useState(false)
  const persisted = !!p && payrolls.some((x) => x.id === p.id)

  useEffect(() => {
    setP(payroll ? structuredClone(payroll) : null)
    setPending([])
    setRegister(true)
    setAccount(accounts.find((a) => !a.archived)?.id ?? '')
  }, [payroll?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return <Drawer open={false} onOpenChange={() => {}} title="">{null}</Drawer>

  const set = (patch: Partial<Payroll>) => setP((x) => (x ? { ...x, ...patch } : x))
  const own = files.filter((f) => f.entity_type === 'payroll' && f.entity_id === p.id)
  const movement = movements.find((mv) => mv.payroll_id === p.id)
  const employers = [...new Map(payrolls.filter((x) => x.employer_name).map((x) => [x.employer_name!.toLowerCase(), x])).values()]
  const computedNet = round2(Number(p.gross) - Number(p.ss_employee) - Number(p.irpf_withheld) + Number(p.exempt))
  const isCert = p.kind === 'certificate'

  async function save() {
    if (!p!.employer_name?.trim()) return toast.error('Indica la empresa')
    setSaving(true)
    try {
      const row = { ...p!, net: p!.net || (isCert ? 0 : computedNet), irpf_rate: p!.irpf_rate || (p!.gross ? round2((p!.irpf_withheld / p!.gross) * 100) : null) }
      const saved = persisted ? await m.update(row.id, row) : await m.create(row)
      for (const f of pending) await upload(f, { entity_type: 'payroll', entity_id: saved.id, kind: isCert ? 'statement' : 'receipt' })
      if (!persisted && !isCert && register && account && row.net > 0)
        await mm.create({ account_id: account, date: row.date, amount: row.net, concept: `Nómina · ${row.employer_name}`, kind: 'payroll', payroll_id: saved.id, invoice_id: null, expense_id: null, transfer_id: null, doc_amount: null, notes: null })
      toast.success(isCert ? 'Certificado guardado' : 'Nómina guardada')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!(await confirm({ title: '¿Eliminar este registro?', description: movement ? 'También se eliminará el cobro registrado en tesorería.' : undefined, confirmLabel: 'Eliminar', danger: true }))) return
    await m.remove(p!.id)
    onClose()
  }

  return (
    <Drawer
      open={!!payroll}
      onOpenChange={(o) => !o && onClose()}
      title={persisted ? KIND_LABEL[p.kind] : 'Nueva nómina'}
      subtitle={persisted ? `${p.employer_name ?? ''} · ${fmtDate(p.date)}` : 'Copia los importes de tu nómina o del certificado de retenciones'}
      width="max-w-2xl"
      actions={
        persisted ? (
          <Button variant="ghost" size="icon-sm" onClick={remove} aria-label="Eliminar nómina">
            <Trash2 className="size-4" />
          </Button>
        ) : undefined
      }
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save} loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Select label="Tipo" value={p.kind} onChange={(e) => set({ kind: e.target.value as PayrollKind })} options={(Object.keys(KIND_LABEL) as PayrollKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
          <Input label={isCert ? 'Fecha del certificado' : 'Fecha de cobro'} type="date" value={p.date} onChange={(e) => set({ date: e.target.value })} />
          <Input
            label="Empresa"
            value={p.employer_name ?? ''}
            onChange={(e) => {
              const match = employers.find((x) => x.employer_name?.toLowerCase() === e.target.value.toLowerCase())
              set({ employer_name: e.target.value, employer_tax_id: match?.employer_tax_id ?? p.employer_tax_id })
            }}
            list="employers"
            autoFocus={!persisted}
          />
          <datalist id="employers">
            {employers.map((x) => (
              <option key={x.id} value={x.employer_name ?? ''} />
            ))}
          </datalist>
          <Input label="CIF de la empresa" value={p.employer_tax_id ?? ''} onChange={(e) => set({ employer_tax_id: e.target.value.toUpperCase() })} className="mono" />
          <Input label="Periodo desde" type="date" value={p.period_start ?? ''} onChange={(e) => set({ period_start: e.target.value || null })} />
          <Input label="Periodo hasta" type="date" value={p.period_end ?? ''} onChange={(e) => set({ period_end: e.target.value || null })} hint="Determina el año de la renta" />
        </div>

        <div className="space-y-4 rounded-card border border-border-soft p-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <AmountInput label={isCert ? 'Retribuciones dinerarias' : 'Bruto sujeto a IRPF'} value={p.gross} onChange={(n) => set({ gross: n })} />
            <AmountInput label="Cotización Seguridad Social" value={p.ss_employee} onChange={(n) => set({ ss_employee: n })} />
            <AmountInput label="Retención IRPF" value={p.irpf_withheld} onChange={(n) => set({ irpf_withheld: n })} />
            <AmountInput label="Retribución en especie" value={p.in_kind} onChange={(n) => set({ in_kind: n })} />
            <AmountInput label="Dietas y conceptos exentos" value={p.exempt} onChange={(n) => set({ exempt: n })} />
            {!isCert && <AmountInput label="Líquido a percibir" value={p.net || computedNet} onChange={(n) => set({ net: n })} />}
          </div>
          <p className="text-[12px] leading-relaxed text-faint">
            {isCert
              ? 'El certificado de retenciones resume todo el año de una empresa. Si lo añades, la renta usa el certificado en lugar de las nóminas sueltas de esa empresa.'
              : 'El bruto sujeto es el «total devengado» sin las dietas exentas (esas van aparte). La cotización es la suma de contingencias comunes, desempleo, formación y MEI a cargo del trabajador.'}
          </p>
        </div>

        <Textarea label="Notas" value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} rows={2} />

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <Paperclip className="size-4 text-faint" /> PDF de la nómina
          </div>
          {own.map((f) => (
            <FileLine key={f.id} file={f} onPreview={setPreview} />
          ))}
          {pending.map((f, i) => (
            <div key={i} className="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-[13px]">
              <Paperclip className="size-3.5 text-faint" /> <span className="flex-1 truncate">{f.name}</span>
              <button onClick={() => setPending(pending.filter((_, j) => j !== i))} aria-label="Quitar">
                <X className="size-3.5 text-faint" />
              </button>
            </div>
          ))}
          <DropZone compact accept="application/pdf,image/*" label="Adjuntar PDF" onFiles={(fs) => (persisted ? fs.forEach((f) => upload(f, { entity_type: 'payroll', entity_id: p.id, kind: isCert ? 'statement' : 'receipt' })) : setPending([...pending, ...fs]))} />
        </div>

        {!isCert &&
          (persisted ? (
            movement ? (
              <p className="text-[12px] text-faint">Cobro registrado en tesorería el {fmtDate(movement.date)} ({money(movement.amount)}).</p>
            ) : null
          ) : (
            accounts.length > 0 && (
              <div className="flex flex-wrap items-center gap-4 rounded-card bg-raised/60 p-3">
                <Checkbox checked={register} onChange={setRegister} label="Registrar el cobro en tesorería" />
                {register && <Select value={account} onChange={(e) => setAccount(e.target.value)} options={accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }))} className="w-52" aria-label="Cuenta" />}
              </div>
            )
          ))}
      </div>
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </Drawer>
  )
}
