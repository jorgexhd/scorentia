import { useState } from 'react'
import { CheckCircle2, FileText, Globe2, Pencil, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import { useMutations } from '@/hooks/useData'
import { uid } from '@/lib/db'
import { contactMeta, w8benExpiry } from '@/lib/catalog'
import { cn, daysUntil, fmtDate, money, todayISO } from '@/lib/format'
import type { Contact, ContactMeta, FileRow, Form1042 } from '@/lib/types'
import type { DocTotals } from '@/lib/tax'
import type { SalesDoc } from '@/lib/types'
import { AmountInput, Button, Card, CardHeader, Input } from '../ui'
import { Modal, useConfirm } from '../ui/overlay'
import { DropZone, FileLine, useFileActions } from '../files'

const usd = (n: number) => money(n, 'USD', { decimals: Number.isInteger(n) ? 0 : 2 })

/** Ficha fiscal de un pagador de fuera de la UE: W-8BEN, 1042-S por año y retenciones anotadas. */
export function ForeignTaxCard({ c, income, files, onPreview }: { c: Contact; income: { d: SalesDoc; t: DocTotals }[]; files: FileRow[]; onPreview: (f: FileRow) => void }) {
  const m = useMutations('contacts')
  const { upload } = useFileActions()
  const confirm = useConfirm()
  const meta = contactMeta(c)
  const us = c.country === 'US'
  const forms = meta.forms_1042 ?? []
  const [editing, setEditing] = useState<Form1042 | null>(null)
  const [open, setOpen] = useState(false)
  const saveMeta = (patch: Partial<ContactMeta>) => m.update(c.id, { meta: { ...meta, ...patch } })

  const years = new Map<string, { base: number; withheld: number; docs: number }>()
  for (const x of income) {
    if (['draft', 'cancelled'].includes(x.d.status)) continue
    const y = x.d.issue_date.slice(0, 4)
    const cur = years.get(y) ?? { base: 0, withheld: 0, docs: 0 }
    cur.base += x.t.baseEur
    cur.withheld += x.t.withholdingEur
    cur.docs++
    years.set(y, cur)
  }
  for (const f of forms) if (!years.has(String(f.year))) years.set(String(f.year), { base: 0, withheld: 0, docs: 0 })
  const rows = [...years.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  const formOf = (y: string) => forms.find((f) => String(f.year) === y)
  const missing = forms.filter((f) => f.withheld > 0 && !(years.get(String(f.year))?.withheld ?? 0))

  return (
    <Card>
      <CardHeader title={us ? 'EE. UU.: W-8BEN y 1042-S' : 'Retenciones en origen'} subtitle="Lo que te puedan retener en su país" />
      <div className="space-y-4 px-4 pb-4 text-[13px] leading-relaxed">
        {us && <W8Ben signed={meta.w8ben_signed ?? null} onChange={(d) => saveMeta({ w8ben_signed: d })} />}
        <ul className="space-y-2 text-muted">
          {us ? (
            <>
              <li className="flex gap-2">
                <Globe2 className="mt-0.5 size-4 shrink-0 text-faint" />
                <span>
                  Con el <strong className="font-medium text-text">W-8BEN</strong> en vigor, el convenio España–EE. UU. deja tus royalties sin retención allí (0 %). Sin él, te retienen el 30 %.
                </span>
              </li>
              <li className="flex gap-2">
                <FileText className="mt-0.5 size-4 shrink-0 text-faint" />
                <span>
                  El <strong className="font-medium text-text">1042-S</strong> es el resumen anual que te mandan. Solo recoge lo que EE. UU. considera generado allí, así que suele ser menos que lo que facturas: es normal. Lo importante es la casilla 7a: si es 0, no hay nada que hacer.
                </span>
              </li>
            </>
          ) : (
            <li className="flex gap-2">
              <Globe2 className="mt-0.5 size-4 shrink-0 text-faint" />
              <span>Si este pagador te descuenta impuestos en su país, apúntalo en la factura («Impuesto retenido en origen») con el certificado que te envíe: se descuenta en tu renta como doble imposición.</span>
            </li>
          )}
        </ul>

        {rows.length > 0 && (
          <div className="overflow-x-auto rounded-control border border-border-soft">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Año</th>
                  <th className="num">Facturado</th>
                  {us && <th className="num">1042-S bruto</th>}
                  {us && <th className="num">1042-S retenido</th>}
                  <th className="num">Anotado en facturas</th>
                  {us && <th className="w-10" />}
                </tr>
              </thead>
              <tbody>
                {rows.map(([y, v]) => {
                  const f = formOf(y)
                  return (
                    <tr key={y}>
                      <td className="font-medium">{y}</td>
                      <td className="num amount">{v.docs ? money(v.base) : <span className="text-[12px] text-faint">sin facturas</span>}</td>
                      {us && <td className="num amount">{f ? usd(f.gross) : <span className="text-faint">—</span>}</td>}
                      {us && (
                        <td className={cn('num amount', f && (f.withheld > 0 ? 'text-warning' : 'text-success'))}>
                          {f ? (
                            f.withheld > 0 ? (
                              usd(f.withheld)
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="size-3.5" /> 0 $
                              </span>
                            )
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </td>
                      )}
                      <td className={cn('num amount', v.withheld ? 'text-warning' : 'text-faint')}>{v.withheld ? money(v.withheld) : '0 €'}</td>
                      {us && (
                        <td>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={f ? `Editar 1042-S de ${y}` : `Añadir 1042-S de ${y}`}
                            onClick={() => {
                              setEditing(f ?? { id: uid(), year: Number(y), gross: 0, withheld: 0, rate: 0, income_code: '12' })
                              setOpen(true)
                            }}
                          >
                            {f ? <Pencil className="size-4" /> : <Plus className="size-4" />}
                          </Button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {missing.map((f) => (
          <p key={f.id} className="flex gap-2 rounded-control bg-warning-soft px-3 py-2 text-warning">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              El 1042-S de {f.year} dice que te retuvieron {usd(f.withheld)}. Anótalo en las facturas de ese año («Impuesto retenido en EE. UU.») para descontarlo en la renta. Si el tipo aplicado supera el del convenio, el exceso se reclama a Hacienda de EE. UU.
            </span>
          </p>
        ))}

        {us && (
          <Button
            size="sm"
            icon={<Plus className="size-4" />}
            onClick={() => {
              setEditing({ id: uid(), year: new Date().getFullYear() - 1, gross: 0, withheld: 0, rate: 0, income_code: '12' })
              setOpen(true)
            }}
          >
            Añadir 1042-S
          </Button>
        )}

        <div className="space-y-2">
          <div className="text-[12px] font-medium text-muted">Documentos: W-8BEN, 1042-S…</div>
          {files.map((f) => (
            <FileLine key={f.id} file={f} onPreview={onPreview} />
          ))}
          <DropZone compact label={us ? 'Guardar W-8BEN o 1042-S' : 'Guardar certificados'} onFiles={(fs) => fs.forEach((f) => upload(f, { entity_type: 'contact', entity_id: c.id, kind: 'other' }))} />
        </div>
      </div>
      <Form1042Modal
        open={open}
        onOpenChange={setOpen}
        initial={editing}
        exists={!!editing && forms.some((f) => f.id === editing.id)}
        onSave={(f) => saveMeta({ forms_1042: [...forms.filter((x) => x.id !== f.id && x.year !== f.year), f].sort((a, b) => b.year - a.year) })}
        onDelete={async (f) => {
          if (await confirm({ title: `¿Quitar el 1042-S de ${f.year}?`, confirmLabel: 'Quitar', danger: true })) {
            saveMeta({ forms_1042: forms.filter((x) => x.id !== f.id) })
            setOpen(false)
          }
        }}
        onFile={(file, year) => upload(file, { entity_type: 'contact', entity_id: c.id, kind: 'other', notes: `1042-S ${year}` })}
      />
    </Card>
  )
}

function W8Ben({ signed, onChange }: { signed: string | null; onChange: (d: string | null) => void }) {
  const until = w8benExpiry(signed)
  const left = until ? daysUntil(until) : null
  const state = !until ? 'unknown' : left! < 0 ? 'expired' : left! <= 183 ? 'soon' : 'ok'
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-tile px-3 py-2.5',
        state === 'ok' && 'bg-success-soft text-success',
        state === 'soon' && 'bg-warning-soft text-warning',
        state === 'expired' && 'bg-danger-soft text-danger',
        state === 'unknown' && 'bg-raised text-muted',
      )}
    >
      {state === 'ok' ? <ShieldCheck className="size-5 shrink-0" /> : <ShieldAlert className="size-5 shrink-0" />}
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {state === 'ok' && `W-8BEN vigente hasta el ${fmtDate(until!)}`}
          {state === 'soon' && `El W-8BEN caduca el ${fmtDate(until!)}: renuévalo`}
          {state === 'expired' && `W-8BEN caducado el ${fmtDate(until!)}`}
          {state === 'unknown' && 'W-8BEN: ¿cuándo lo firmaste?'}
        </div>
        <div className="text-[12px] opacity-80">
          {state === 'expired' ? 'Sin uno en vigor te pueden retener el 30 %. Pide al pagador que te lo vuelva a enviar.' : 'Vale hasta el 31 de diciembre del tercer año después de firmarlo.'}
        </div>
      </div>
      <label className="flex items-center gap-2 text-[12px] font-medium text-muted">
        Firmado el
        <input type="date" value={signed ?? ''} max={todayISO()} onChange={(e) => onChange(e.target.value || null)} className="field-input h-8 w-[9.5rem] text-[13px]" aria-label="Fecha de firma del W-8BEN" />
      </label>
    </div>
  )
}

function Form1042Modal({
  open,
  onOpenChange,
  initial,
  exists,
  onSave,
  onDelete,
  onFile,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  initial: Form1042 | null
  exists: boolean
  onSave: (f: Form1042) => void
  onDelete: (f: Form1042) => void
  onFile: (f: File, year: number) => void
}) {
  const [f, setF] = useState<Form1042 | null>(initial)
  const [seen, setSeen] = useState<Form1042 | null>(null)
  if (open && initial && seen !== initial) {
    setSeen(initial)
    setF(initial)
  }
  if (!f) return null
  const set = (p: Partial<Form1042>) => setF((x) => (x ? { ...x, ...p } : x))
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`1042-S de ${f.year}`}
      description="Copia las casillas de la copia B. Los importes van en dólares."
      footer={
        <>
          {exists && (
            <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => onDelete(f)} className="mr-auto text-danger">
              Quitar
            </Button>
          )}
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(f)
              onOpenChange(false)
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Año" type="number" min={2000} max={2100} value={f.year} onChange={(e) => set({ year: Number(e.target.value) })} />
        <Input label="Casilla 1 · Código de ingreso" hint="12 = otros royalties (derechos de autor)" value={f.income_code ?? ''} onChange={(e) => set({ income_code: e.target.value || null })} />
        <AmountInput label="Casilla 2 · Ingreso bruto" currency="USD" value={f.gross} onChange={(n) => set({ gross: n })} />
        <AmountInput label="Casilla 7a · Impuesto retenido" currency="USD" value={f.withheld} onChange={(n) => set({ withheld: n })} />
        <Input label="Casilla 3b · Tipo aplicado (%)" type="number" min={0} max={30} step="any" value={f.rate ?? ''} onChange={(e) => set({ rate: e.target.value === '' ? null : Number(e.target.value) })} />
        <div className="sm:col-span-2">
          <DropZone compact accept="application/pdf,image/*,.pdf" label="Adjuntar el PDF del 1042-S" hint="Se guarda en los documentos de este contacto" onFiles={(fs) => fs.forEach((file) => onFile(file, f.year))} />
        </div>
      </div>
    </Modal>
  )
}
