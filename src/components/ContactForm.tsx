import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutations, useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { contactRegime, COUNTRY_OPTIONS, countryZone, CURRENCIES, REGIME_LABEL } from '@/lib/countries'
import type { Contact } from '@/lib/types'
import { Badge, Button, Checkbox, Input, Select, Textarea } from './ui'
import { Modal } from './ui/overlay'

export function emptyContact(kind: Contact['kind'] = 'client'): Partial<Contact> {
  return {
    kind,
    name: '',
    country: 'ES',
    is_company: true,
    currency: 'EUR',
    language: 'es',
    tax_regime: 'auto',
    tags: [],
    active: true,
  }
}

export function ContactFormModal({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  initial?: Partial<Contact>
  onSaved?: (c: Contact) => void
}) {
  const m = useMutations('contacts')
  const { settings } = useSettings()
  const [c, setC] = useState<Partial<Contact>>(initial ?? emptyContact())
  useEffect(() => {
    if (open) setC(initial ?? emptyContact())
  }, [open, initial])
  const set = (patch: Partial<Contact>) => setC((s) => ({ ...s, ...patch }))
  const regime = contactRegime(c as Contact)
  const zone = countryZone(c.country)

  async function save() {
    if (!c.name?.trim()) return
    const row = c.id ? await m.update(c.id, c) : await m.create(c)
    onSaved?.(row as Contact)
    onOpenChange(false)
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={c.id ? 'Editar contacto' : 'Nuevo contacto'}
      size="lg"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!c.name?.trim()}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Input label="Nombre comercial" value={c.name ?? ''} onChange={(e) => set({ name: e.target.value })} autoFocus required wrapClass="md:col-span-2" />
        <Select
          label="Tipo"
          value={c.kind}
          onChange={(e) => set({ kind: e.target.value as Contact['kind'] })}
          options={[
            { value: 'client', label: 'Cliente' },
            { value: 'supplier', label: 'Proveedor' },
            { value: 'both', label: 'Cliente y proveedor' },
          ]}
        />
        <Select label="País" value={c.country} onChange={(e) => set({ country: e.target.value, currency: e.target.value === 'US' ? 'USD' : e.target.value === 'GB' ? 'GBP' : c.currency, language: e.target.value === 'ES' ? 'es' : 'en' })} options={COUNTRY_OPTIONS} />
        <Input label="Razón social" value={c.legal_name ?? ''} onChange={(e) => set({ legal_name: e.target.value })} />
        <Input label={zone === 'ES' ? 'NIF / CIF' : 'Identificador fiscal (Tax ID / EIN)'} value={c.tax_id ?? ''} onChange={(e) => set({ tax_id: e.target.value })} className="mono" />
        {zone === 'EU' && <Input label="NIF-IVA intracomunitario" value={c.vat_number ?? ''} onChange={(e) => set({ vat_number: e.target.value })} className="mono" hint="Necesario para el modelo 349" />}
        <Input label="Email" type="email" value={c.email ?? ''} onChange={(e) => set({ email: e.target.value })} />
        <Input label="Teléfono" value={c.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
        <Input label="Persona de contacto" value={c.contact_person ?? ''} onChange={(e) => set({ contact_person: e.target.value })} />
        <Input label="Web" value={c.website ?? ''} onChange={(e) => set({ website: e.target.value })} />
        <Input label="Dirección" value={c.address ?? ''} onChange={(e) => set({ address: e.target.value })} wrapClass="md:col-span-2" />
        <div className="grid grid-cols-3 gap-3 md:col-span-2">
          <Input label="C. P." value={c.postal_code ?? ''} onChange={(e) => set({ postal_code: e.target.value })} />
          <Input label="Ciudad" value={c.city ?? ''} onChange={(e) => set({ city: e.target.value })} />
          <Input label="Provincia / estado" value={c.province ?? ''} onChange={(e) => set({ province: e.target.value })} />
        </div>

        <div className="md:col-span-2 mt-2 rounded-card border border-border-soft bg-raised/50 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-semibold">Fiscalidad</div>
            <Badge tone={regime === 'national' ? 'neutral' : 'info'}>{REGIME_LABEL[regime]}</Badge>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Régimen al facturar"
              value={c.tax_regime ?? 'auto'}
              onChange={(e) => set({ tax_regime: e.target.value as Contact['tax_regime'] })}
              options={[
                { value: 'auto', label: 'Automático según país' },
                { value: 'national', label: REGIME_LABEL.national },
                { value: 'eu_reverse', label: REGIME_LABEL.eu_reverse },
                { value: 'export', label: REGIME_LABEL.export },
                { value: 'exempt', label: REGIME_LABEL.exempt },
              ]}
            />
            <Input
              label="Retención IRPF que te aplica (%)"
              type="number"
              min={0}
              max={50}
              step="0.01"
              placeholder={zone === 'ES' && c.is_company ? String(settings.taxes.irpf_retention) : '0'}
              value={c.default_irpf ?? ''}
              onChange={(e) => set({ default_irpf: e.target.value === '' ? null : Number(e.target.value) })}
              hint="Vacío = automático"
            />
            <Select label="Moneda habitual" value={c.currency} onChange={(e) => set({ currency: e.target.value })} options={CURRENCIES.map((x) => ({ value: x, label: x }))} />
          </div>
          <div className="flex flex-wrap gap-6">
            <Checkbox checked={c.is_company ?? true} onChange={(v) => set({ is_company: v })} label="Empresa o profesional" hint="Desmárcalo para particulares (sin retención)" />
            <Select
              value={c.language}
              onChange={(e) => set({ language: e.target.value as 'es' | 'en' })}
              options={[
                { value: 'es', label: 'Facturas en español' },
                { value: 'en', label: 'Facturas en inglés' },
              ]}
              className="w-48"
            />
            <Input type="number" min={0} placeholder="Días de pago" value={c.payment_days ?? ''} onChange={(e) => set({ payment_days: e.target.value === '' ? null : Number(e.target.value) })} className="w-36" aria-label="Días de pago" />
          </div>
          {regime === 'export' && (
            <p className="text-[12px] leading-relaxed text-muted">
              Cliente fuera de la UE (p. ej. EE. UU.): factura sin IVA y sin retención. scorentia. te sugerirá apartar el{' '}
              <strong className="text-text">{settings.taxes.foreign_reserve_rate} %</strong> de cada factura para el modelo 130.
            </p>
          )}
        </div>
        <Input label="IBAN" value={c.iban ?? ''} onChange={(e) => set({ iban: e.target.value })} className="mono" />
        <Input label="Etiquetas" placeholder="publisher, tráiler…" value={(c.tags ?? []).join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />
        <Textarea label="Notas" value={c.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} wrapClass="md:col-span-2" />
      </div>
    </Modal>
  )
}

export function ContactSelect({
  value,
  onChange,
  kind,
  label = 'Contacto',
  placeholder = 'Sin contacto',
  allowCreate = true,
}: {
  value: string | null | undefined
  onChange: (id: string | null, c?: Contact) => void
  kind?: 'client' | 'supplier'
  label?: string
  placeholder?: string
  allowCreate?: boolean
}) {
  const { rows } = useRows('contacts')
  const [open, setOpen] = useState(false)
  const list = rows
    .filter((c) => c.active || c.id === value)
    .filter((c) => !kind || c.kind === kind || c.kind === 'both' || c.id === value)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <div className="flex items-center justify-between">
        <label className="text-[12px] font-medium text-muted">{label}</label>
        {allowCreate && (
          <button type="button" className="inline-flex items-center gap-1 text-[12px] text-accent hover:underline" onClick={() => setOpen(true)}>
            <Plus className="size-3" /> Nuevo
          </button>
        )}
      </div>
      <Select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null, rows.find((c) => c.id === e.target.value))}
        options={list.map((c) => ({ value: c.id, label: c.name }))}
        placeholder={placeholder}
        aria-label={label}
      />
      <ContactFormModal open={open} onOpenChange={setOpen} initial={emptyContact(kind ?? 'client')} onSaved={(c) => onChange(c.id, c)} />
    </div>
  )
}

export function ProjectSelect({ value, onChange, label = 'Proyecto' }: { value: string | null | undefined; onChange: (id: string | null) => void; label?: string }) {
  const { rows } = useRows('projects')
  return (
    <Select
      label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      placeholder="Sin proyecto"
      options={rows
        .filter((p) => !p.archived || p.id === value)
        .sort((a, b) => a.name.localeCompare(b.name, 'es'))
        .map((p) => ({ value: p.id, label: p.name }))}
    />
  )
}
