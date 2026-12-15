import { useEffect, useMemo, useState } from 'react'
import { Paperclip, Repeat, Trash2, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { useMutations, useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { countryZone, CURRENCIES } from '@/lib/countries'
import { uid } from '@/lib/db'
import { fmtDate, money, round2, todayISO } from '@/lib/format'
import { eurRate } from '@/lib/fx'
import { accountOptions, EXPENSE_PAY_STATE, EXPENSE_REGIME } from '@/lib/labels'
import { advance, FREQ_LABEL, generateRecurring } from '@/lib/recurring'
import { ASSET_TYPES, expensePayState, expenseTotals, VAT_INVESTMENT_MIN, vatPeriodChoices, vatPeriodOf } from '@/lib/tax'
import { applyHome, HOME_KIND_LABEL, homePcts, type HomeKind } from '@/lib/home'
import { ASSET_ACCOUNTS, EXPENSE_ACCOUNTS, expenseLedgerAccount, ledgerOptions } from '@/lib/accounting'
import type { AssetType, Expense, ExpenseRegime, FileRow, Recurrence } from '@/lib/types'
import { AmountInput, Badge, Button, Checkbox, Input, Segmented, Select, Switch, Textarea } from '../ui'
import { Drawer, useConfirm } from '../ui/overlay'
import { ContactSelect, ProjectSelect } from '../ContactForm'
import { DropZone, FileLine, FilePreview, useFileActions } from '../files'
import { PaymentModal } from './PaymentModal'

export function blankExpense(vat: number): Expense {
  return {
    id: uid(),
    contact_id: null,
    project_id: null,
    date: todayISO(),
    due_date: null,
    number: null,
    concept: '',
    category: 'software',
    base: 0,
    vat_rate: vat,
    irpf_rate: 0,
    tax_regime: 'national',
    deductible_pct: 100,
    vat_deductible: true,
    currency: 'EUR',
    exchange_rate: 1,
    is_asset: false,
    asset_type: null,
    asset_rate: null,
    notes: null,
    tags: [],
    recurrence: null,
    template_id: null,
    meta: {},
  }
}

export function ExpenseDrawer({ expense, onClose, initialFiles }: { expense: Expense | null; onClose: () => void; /** Adjuntos que llegan con un gasto nuevo (p. ej. desde el correo). */ initialFiles?: File[] }) {
  const { rows: expenses } = useRows('expenses')
  const { rows: movements } = useRows('movements')
  const { rows: files } = useRows('files')
  const { rows: accounts } = useRows('accounts')
  const { rows: contacts } = useRows('contacts')
  const { settings } = useSettings()
  const m = useMutations('expenses')
  const mm = useMutations('movements')
  const qc = useQueryClient()
  const confirm = useConfirm()
  const { upload } = useFileActions()
  const [e, setE] = useState<Expense | null>(expense)
  const [markPaid, setMarkPaid] = useState(true)
  const [account, setAccount] = useState('')
  const [pending, setPending] = useState<File[]>([])
  const [payOpen, setPayOpen] = useState(false)
  const [preview, setPreview] = useState<FileRow | null>(null)
  const [saving, setSaving] = useState(false)
  const persisted = !!e && expenses.some((x) => x.id === e.id)

  useEffect(() => {
    setE(expense ? structuredClone(expense) : null)
    setPending(initialFiles ?? [])
    setMarkPaid(true)
    setAccount(accounts.find((a) => !a.archived)?.id ?? '')
  }, [expense?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!e || e.currency === 'EUR' || e.exchange_rate !== 1) return
    eurRate(e.currency, e.date)
      .then((r) => setE((x) => (x ? { ...x, exchange_rate: round2(r * 10000) / 10000 } : x)))
      .catch(() => {})
  }, [e?.currency, e?.date]) // eslint-disable-line react-hooks/exhaustive-deps

  const t = useMemo(() => (e ? expenseTotals(e) : null), [e])
  if (!e || !t) return <Drawer open={false} onOpenChange={() => {}} title="">{null}</Drawer>

  const set = (patch: Partial<Expense>) => setE((x) => (x ? (x.meta?.home && 'date' in patch ? applyHome(settings, { ...x, ...patch }) : { ...x, ...patch }) : x))
  const setMeta = (patch: Partial<NonNullable<Expense['meta']>>) => set({ meta: { ...(e.meta ?? {}), ...patch } })
  const homeKind = e.meta?.home ?? ''
  const homeP = homeKind ? homePcts(settings, e.date, homeKind) : null
  function setHome(kind: HomeKind | '') {
    const meta = { ...(e!.meta ?? {}) }
    if (!kind) {
      delete meta.home
      delete meta.vat_pct
      return setE((x) => (x ? { ...x, meta, deductible_pct: 100 } : x))
    }
    meta.home = kind
    setE((x) => (x ? applyHome(settings, { ...x, meta }) : x))
  }
  const own = files.filter((f) => f.entity_type === 'expense' && f.entity_id === e.id)
  const pay = expensePayState(e, movements, todayISO())
  const isTemplate = !!e.recurrence
  const payments = movements.filter((mv) => mv.expense_id === e.id)

  async function save() {
    if (!e!.concept.trim()) return toast.error('Añade un concepto')
    setSaving(true)
    try {
      const saved = persisted ? await m.update(e!.id, e!) : await m.create(e!)
      for (const f of pending) await upload(f, { entity_type: 'expense', entity_id: saved.id, project_id: e!.project_id, kind: 'receipt' })
      if (!persisted && !isTemplate && markPaid) {
        const tt = expenseTotals(e!)
        await mm.create({ account_id: account || null, date: e!.date, amount: -tt.totalEur, doc_amount: tt.total, concept: e!.concept, invoice_id: null, expense_id: saved.id, kind: 'payment', transfer_id: null, payroll_id: null, notes: null })
      }
      if (isTemplate) {
        const n = await generateRecurring()
        await qc.invalidateQueries()
        if (n) toast.success(`${n} gasto${n > 1 ? 's' : ''} generado${n > 1 ? 's' : ''} desde la plantilla`)
      }
      toast.success('Gasto guardado')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    const ok = await confirm({ title: `¿Eliminar «${e!.concept || 'gasto'}»?`, description: isTemplate ? 'Se elimina la plantilla recurrente; los gastos ya generados se conservan.' : 'Se eliminarán también sus pagos registrados.', confirmLabel: 'Eliminar', danger: true })
    if (!ok) return
    await m.remove(e!.id)
    onClose()
  }

  const supplier = contacts.find((c) => c.id === e.contact_id)

  return (
    <Drawer
      open={!!expense}
      onOpenChange={(o) => !o && onClose()}
      title={persisted ? (isTemplate ? 'Gasto recurrente' : 'Gasto') : isTemplate ? 'Nuevo gasto recurrente' : 'Nuevo gasto'}
      subtitle={persisted && !isTemplate ? <Badge tone={EXPENSE_PAY_STATE[pay.state].tone}>{EXPENSE_PAY_STATE[pay.state].label}</Badge> : undefined}
      width="max-w-2xl"
      actions={
        persisted ? (
          <Button variant="ghost" size="icon-sm" onClick={remove} aria-label="Eliminar gasto">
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
          <Input label="Concepto" value={e.concept} onChange={(ev) => set({ concept: ev.target.value })} placeholder="p. ej. Spitfire Audio — BBC Symphony Orchestra" autoFocus wrapClass="md:col-span-2" />
          <ContactSelect
            label="Proveedor"
            kind="supplier"
            value={e.contact_id}
            onChange={(id, c) => {
              const zone = countryZone(c?.country)
              set({
                contact_id: id,
                tax_regime: zone === 'ES' ? 'national' : zone === 'EU' ? 'eu_reverse' : 'import_reverse',
                vat_rate: zone === 'ES' ? e.vat_rate : e.vat_rate || settings.taxes.vat_default,
                meta: zone === 'EU' ? { ...(e.meta ?? {}), eu_kind: e.meta?.eu_kind ?? 'services' } : e.meta,
                currency: c?.currency ?? e.currency,
                exchange_rate: c?.currency && c.currency !== e.currency ? 1 : e.exchange_rate,
              })
            }}
            placeholder="Sin proveedor"
          />
          <Select label="Categoría" value={e.category} onChange={(ev) => set({ category: ev.target.value, irpf_rate: ev.target.value === 'alquiler' ? 19 : e.irpf_rate })} options={settings.expense_categories.map((c) => ({ value: c.id, label: c.name }))} />
          <Select
            label="Cuenta contable"
            value={expenseLedgerAccount(e, settings)}
            onChange={(ev) => {
              const meta = { ...(e.meta ?? {}) }
              if (ev.target.value === expenseLedgerAccount({ ...e, meta: {} }, settings)) delete meta.ledger_account
              else meta.ledger_account = ev.target.value
              set({ meta })
            }}
            options={ledgerOptions(e.is_asset ? ASSET_ACCOUNTS : EXPENSE_ACCOUNTS, expenseLedgerAccount(e, settings))}
            hint={e.meta?.ledger_account ? 'Elegida a mano para este gasto' : e.is_asset ? 'La del tipo de bien' : 'La de su categoría'}
          />
          <Input label={isTemplate ? 'Primera fecha' : 'Fecha de factura'} type="date" value={e.date} onChange={(ev) => set({ date: ev.target.value, recurrence: e.recurrence ? { ...e.recurrence, next: ev.target.value } : null })} />
          <Input label="Nº de factura del proveedor" value={e.number ?? ''} onChange={(ev) => set({ number: ev.target.value || null })} className="mono" />
          <Select
            label="Pagado desde"
            value={e.meta?.account ?? ''}
            onChange={(ev) => setMeta({ account: ev.target.value || undefined })}
            options={[{ value: '', label: 'Sin indicar' }, ...accountOptions(settings.accounts, e.meta?.account)]}
            hint="Solo para ti, no sale en ningún documento"
          />
        </div>

        <div className="rounded-card border border-border-soft p-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <AmountInput label="Base imponible" value={e.base} onChange={(n) => set({ base: n })} currency={e.currency} />
            <Select
              label={e.tax_regime === 'eu_reverse' || e.tax_regime === 'import_reverse' ? 'IVA a autoliquidar (tipo español)' : 'IVA'}
              value={String(e.vat_rate)}
              onChange={(ev) => set({ vat_rate: Number(ev.target.value) })}
              options={[21, 10, 4, 0].map((v) => ({ value: String(v), label: `${v} %` }))}
              disabled={e.tax_regime === 'no_vat'}
            />
            <Select label="Retención IRPF practicada" value={String(e.irpf_rate)} onChange={(ev) => set({ irpf_rate: Number(ev.target.value) })} options={[0, 7, 15, 19].map((v) => ({ value: String(v), label: v ? `${v} %` : 'Sin retención' }))} hint={e.irpf_rate ? (e.category === 'alquiler' ? 'Se declara en el modelo 115' : 'Se declara en el modelo 111') : undefined} />
          </div>
          <Select
            label="Tipo de operación"
            value={e.tax_regime}
            onChange={(ev) => {
              const r = ev.target.value as ExpenseRegime
              set({ tax_regime: r, meta: r === 'eu_reverse' ? { ...(e.meta ?? {}), eu_kind: e.meta?.eu_kind ?? 'services' } : e.meta })
            }}
            options={(Object.keys(EXPENSE_REGIME) as ExpenseRegime[]).map((r) => ({ value: r, label: EXPENSE_REGIME[r].label }))}
            hint={EXPENSE_REGIME[e.tax_regime].hint}
          />
          {e.tax_regime === 'eu_reverse' && (
            <div className="space-y-2 rounded-md bg-raised/60 p-3">
              <div className="text-[12px] font-medium text-muted">¿Qué has comprado?</div>
              <Segmented
                value={e.meta?.eu_kind ?? 'services'}
                onChange={(v) => set({ meta: { ...(e.meta ?? {}), eu_kind: v } })}
                options={[
                  { value: 'services', label: 'Servicios o descargas' },
                  { value: 'goods', label: 'Bienes físicos' },
                ]}
                size="sm"
              />
              <p className="text-[12px] leading-relaxed text-faint">
                {e.meta?.eu_kind === 'goods'
                  ? 'Equipo enviado desde otro país de la UE (p. ej. un sintetizador de una tienda alemana). En el 303 va a las casillas 36-39 y en el 349 con clave A.'
                  : 'Plugins, librerías, software, suscripciones, mezcla o máster de un profesional de la UE. En el 303 el IVA deducible va a las casillas 28-31 y en el 349 con clave I.'}
                {!settings.taxes.roi && ' Para que te facturen sin IVA tienes que estar en el ROI: márcalo en Ajustes → Impuestos si ya lo estás.'}
              </p>
              <p className="text-[12px] leading-relaxed text-faint">
                Si la factura trae IVA de otro país (p. ej. un 19 % alemán), no es este caso: ese IVA no se deduce en el 303. Regístralo como «Sin IVA» con el total como base.
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Input
              label={homeKind ? 'Deducible en IRPF (%)' : 'Afectación a la actividad (%)'}
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={e.deductible_pct}
              onChange={(ev) => setE((x) => (x ? { ...x, deductible_pct: Number(ev.target.value) } : x))}
              hint={homeKind ? (homeP ? 'Calculado con los m² de Ajustes' : 'Indica los m² en Ajustes → Impuestos') : 'Parte del gasto que es de la actividad'}
            />
            <Select label="Moneda" value={e.currency} onChange={(ev) => set({ currency: ev.target.value, exchange_rate: 1 })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
            {e.currency !== 'EUR' ? <Input label={`1 ${e.currency} = … EUR`} type="number" step="0.0001" value={e.exchange_rate} onChange={(ev) => set({ exchange_rate: Number(ev.target.value) || 1 })} /> : <div />}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Gasto de la vivienda"
              value={homeKind}
              onChange={(ev) => setHome(ev.target.value as HomeKind | '')}
              options={[{ value: '', label: 'No' }, ...(Object.keys(HOME_KIND_LABEL) as HomeKind[]).map((k) => ({ value: k, label: HOME_KIND_LABEL[k] }))]}
              wrapClass="md:col-span-2"
              hint={
                homeKind === 'supplies'
                  ? 'IRPF: 30 % de la parte de la casa en la que trabajas. IVA: la parte de la casa en la que trabajas.'
                  : homeKind === 'property'
                    ? 'IRPF e IVA: la parte de la casa en la que trabajas.'
                    : 'Para suministros o gastos de la casa en la que trabajas'
              }
            />
            {homeKind ? (
              <Input
                label="IVA deducible (%)"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={e.meta?.vat_pct ?? e.deductible_pct}
                onChange={(ev) => setE((x) => (x ? { ...x, meta: { ...(x.meta ?? {}), vat_pct: Number(ev.target.value) } } : x))}
              />
            ) : (
              <div />
            )}
          </div>
          <Checkbox checked={e.vat_deductible} onChange={(v) => set({ vat_deductible: v })} label="IVA deducible" hint="Desmárcalo si el IVA no es deducible (se suma al gasto en el IRPF)" />
          {e.vat_deductible && e.date && Number(e.vat_rate) > 0 && e.tax_regime !== 'no_vat' && !isTemplate && (
            <Select
              label="Declarar el IVA en el 303 del"
              value={vatPeriodOf(e)}
              onChange={(ev) => {
                const own = vatPeriodChoices(e.date)[0].value
                const meta = { ...(e.meta ?? {}) }
                if (ev.target.value === own) delete meta.vat_period
                else meta.vat_period = ev.target.value
                set({ meta })
              }}
              options={(() => {
                const list = vatPeriodChoices(e.date)
                const cur = vatPeriodOf(e)
                return list.some((o) => o.value === cur) ? list : [...list, { value: cur, label: cur.replace(/^(\d{4})-(\d)$/, '$2T $1') }]
              })()}
              hint={e.meta?.vat_period ? 'El gasto sigue en su fecha para el IRPF; solo su IVA se declara en ese trimestre.' : 'Si la factura te llegó tarde o no entró en el 303 de su trimestre, puedes deducir el IVA en uno posterior.'}
              wrapClass="max-w-sm"
            />
          )}
          <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-md bg-raised/60 p-3 text-[13px] md:grid-cols-4">
            <Mini label="Base" value={money(t.base, e.currency)} />
            <Mini label={e.tax_regime === 'national' ? 'IVA' : e.tax_regime === 'no_vat' ? 'IVA' : 'IVA autoliquidado (+ y −)'} value={money(e.tax_regime === 'national' ? t.vat : t.ispVat, e.currency)} />
            {t.irpf > 0 && <Mini label="Retención" value={`-${money(t.irpf, e.currency)}`} />}
            <Mini label="Total a pagar" value={money(t.total, e.currency)} strong />
            <Mini label="IVA deducible" value={money(t.deductibleVatEur)} />
            <Mini label="Gasto deducible IRPF" value={e.is_asset ? 'Amortización' : money(t.irpfExpenseEur)} />
          </div>
        </div>

        <div className="rounded-card border border-border-soft p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-semibold">Bien de inversión</div>
              <div className="text-[12px] text-faint">
                Equipos que se amortizan en varios años (ordenador, monitores, sintetizadores…).{' '}
                {e.is_asset && Math.abs(t.baseEur) < VAT_INVESTMENT_MIN ? 'En el IVA va con las compras corrientes: no llega a 3.005,06 €.' : ''}
              </div>
            </div>
            <Switch checked={e.is_asset} onChange={(v) => set({ is_asset: v, asset_type: v ? (e.asset_type ?? 'computer') : null, asset_rate: v ? (e.asset_rate ?? ASSET_TYPES[e.asset_type ?? 'computer'].rate) : null })} label="Bien de inversión" />
          </div>
          {e.is_asset && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Select label="Tipo de bien" value={e.asset_type ?? 'computer'} onChange={(ev) => set({ asset_type: ev.target.value as AssetType, asset_rate: ASSET_TYPES[ev.target.value as AssetType].rate })} options={(Object.keys(ASSET_TYPES) as AssetType[]).map((k) => ({ value: k, label: ASSET_TYPES[k].label }))} />
              <Input label="Amortización anual (%)" type="number" min={1} max={100} value={e.asset_rate ?? ''} onChange={(ev) => set({ asset_rate: Number(ev.target.value) })} hint="Máximo según la tabla simplificada de estimación directa" />
            </div>
          )}
        </div>

        {!persisted || isTemplate ? (
          <div className="rounded-card border border-border-soft p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Repeat className="size-4 text-faint" />
                <div>
                  <div className="text-[13px] font-semibold">Gasto recurrente</div>
                  <div className="text-[12px] text-faint">Cuota de autónomos, gestoría, suscripciones, alquiler…</div>
                </div>
              </div>
              <Switch checked={!!e.recurrence} onChange={(v) => set({ recurrence: v ? { freq: 'monthly', next: e.date, until: null, active: true } : null })} label="Gasto recurrente" />
            </div>
            {e.recurrence && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Select label="Frecuencia" value={e.recurrence.freq} onChange={(ev) => set({ recurrence: { ...e.recurrence!, freq: ev.target.value as Recurrence['freq'] } })} options={Object.entries(FREQ_LABEL).map(([value, label]) => ({ value, label }))} />
                <Input label="Próximo" type="date" value={e.recurrence.next} onChange={(ev) => set({ recurrence: { ...e.recurrence!, next: ev.target.value } })} />
                <Input label="Hasta (opcional)" type="date" value={e.recurrence.until ?? ''} onChange={(ev) => set({ recurrence: { ...e.recurrence!, until: ev.target.value || null } })} />
                <p className="md:col-span-3 text-[12px] text-faint">
                  Se generará un gasto el {fmtDate(e.recurrence.next)} y después {FREQ_LABEL[e.recurrence.freq].toLowerCase()}mente (siguiente: {fmtDate(advance(e.recurrence.next, e.recurrence.freq))}).
                </p>
                {persisted && <Checkbox checked={e.recurrence.active} onChange={(v) => set({ recurrence: { ...e.recurrence!, active: v } })} label="Activa" />}
              </div>
            )}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ProjectSelect value={e.project_id} onChange={(pid) => set({ project_id: pid })} label="Proyecto (opcional)" />
          {!isTemplate && <Input label="Vencimiento del pago" type="date" value={e.due_date ?? ''} onChange={(ev) => set({ due_date: ev.target.value || null })} />}
          <Textarea label="Notas" value={e.notes ?? ''} onChange={(ev) => set({ notes: ev.target.value || null })} wrapClass="md:col-span-2" rows={2} />
        </div>

        {!isTemplate && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <Paperclip className="size-4 text-faint" /> Factura o justificante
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
            <DropZone compact accept="application/pdf,image/*" label="Adjuntar PDF o foto del ticket" onFiles={(fs) => (persisted ? fs.forEach((f) => upload(f, { entity_type: 'expense', entity_id: e.id, project_id: e.project_id, kind: 'receipt' })) : setPending([...pending, ...fs]))} />
          </div>
        )}

        {!isTemplate &&
          (persisted ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <Wallet className="size-4 text-faint" /> Pagos
                </div>
                {pay.state !== 'paid' && (
                  <Button size="sm" onClick={() => setPayOpen(true)}>
                    Registrar pago
                  </Button>
                )}
              </div>
              {payments.map((p) => (
                <div key={p.id} className="group flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] hover:bg-hover">
                  <span className="text-muted">{fmtDate(p.date)}</span>
                  <span className="text-faint text-[12px]">{accounts.find((a) => a.id === p.account_id)?.name}</span>
                  <span className="flex-1" />
                  <span className="amount">{money(Number(p.doc_amount ?? -p.amount), e.currency)}</span>
                  <button className="opacity-0 group-hover:opacity-100 text-faint hover:text-danger" aria-label="Eliminar pago" onClick={() => mm.remove(p.id)}>
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              {!payments.length && <p className="text-[13px] text-faint">Pendiente de pago.</p>}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4 rounded-card bg-raised/60 p-3">
              <Checkbox checked={markPaid} onChange={setMarkPaid} label="Ya está pagado" />
              {markPaid && accounts.length > 0 && <Select value={account} onChange={(ev) => setAccount(ev.target.value)} options={accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }))} placeholder="Sin cuenta" className="w-52" aria-label="Cuenta de pago" />}
            </div>
          ))}
      </div>
      <PaymentModal open={payOpen} onOpenChange={setPayOpen} direction="out" docId={e.id} pending={pay.pending} currency={e.currency} rate={e.exchange_rate} concept={`${e.concept}${supplier ? ` · ${supplier.name}` : ''}`} />
      <FilePreview file={preview} onClose={() => setPreview(null)} />
    </Drawer>
  )
}

function Mini({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="text-[11px] text-faint">{label}</span>
      <span className={`amount ${strong ? 'font-semibold' : ''}`}>{value}</span>
    </div>
  )
}
