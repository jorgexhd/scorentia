import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutations, useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { useWorkflowIndex, useLog } from '@/hooks/useDomain'
import { CURRENCIES } from '@/lib/countries'
import { nextPosition } from '@/lib/projects'
import type { Project } from '@/lib/types'
import { AmountInput, Button, Input, Select, Textarea } from '../ui'
import { cn } from '@/lib/format'

const OTHER = '__otro__'
import { Modal } from '../ui/overlay'
import { ContactSelect } from '../ContactForm'

export function ProjectFormModal({ open, onOpenChange, initial, defaults }: { open: boolean; onOpenChange: (o: boolean) => void; initial?: Partial<Project>; defaults?: Partial<Project> }) {
  const m = useMutations('projects')
  const { rows: projects } = useRows('projects')
  const { idx } = useWorkflowIndex()
  const { settings } = useSettings()
  const nav = useNavigate()
  const log = useLog()
  const blank = (): Partial<Project> => ({
    name: '',
    client_id: null,
    workflow_id: idx.defaultWorkflow?.id ?? null,
    type: null,
    currency: 'EUR',
    tags: [],
    archived: false,
  })
  const [p, setP] = useState<Partial<Project>>(initial ?? { ...blank(), ...defaults })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) setP(initial ?? { ...blank(), ...defaults })
  }, [open, initial])
  const set = (patch: Partial<Project>) => setP((s) => ({ ...s, ...patch }))
  // Si el formulario se abre antes de que carguen las plantillas (enlace directo a ?nuevo=1), coge la predeterminada al llegar.
  const defaultWf = idx.defaultWorkflow?.id
  useEffect(() => {
    if (open && defaultWf) setP((s) => (s.id || s.workflow_id ? s : { ...s, workflow_id: defaultWf }))
  }, [open, defaultWf])
  const [other, setOther] = useState(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setOther(false), [open])
  const types = settings.project_types.filter((t) => t.toLowerCase() !== 'otro')
  const typeMode = other || (p.type && !types.includes(p.type)) ? 'other' : 'list'

  async function save() {
    if (!p.name?.trim()) return
    if (p.id) {
      await m.update(p.id, p)
      onOpenChange(false)
    } else {
      const row = await m.create({ ...p, position: nextPosition(projects) })
      log(`Proyecto creado`, { project_id: row.id })
      onOpenChange(false)
      nav(`/proyectos/${row.id}`)
    }
  }

  const workflows = [...idx.workflowById.values()].sort((a, b) => a.position - b.position)

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={p.id ? 'Editar proyecto' : 'Nuevo proyecto'}
      description={p.id ? undefined : 'Un proyecto agrupa los cues o canciones de un encargo: un tráiler, una serie, un álbum…'}
      size="lg"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button variant="primary" onClick={save} disabled={!p.name?.trim()}>
            {p.id ? 'Guardar' : 'Crear proyecto'}
          </Button>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Input label="Nombre" placeholder="p. ej. Trailer «Atlas» / Album Vol. 3" value={p.name ?? ''} onChange={(e) => set({ name: e.target.value })} autoFocus wrapClass="md:col-span-2" />
        <ContactSelect label="Cliente" kind="client" value={p.client_id} onChange={(id) => set({ client_id: id })} placeholder="Sin cliente" />
        <div className={cn('grid gap-3', typeMode === 'other' && 'grid-cols-2')}>
          <Select
            label="Tipo de proyecto"
            value={typeMode === 'other' ? OTHER : (p.type ?? '')}
            onChange={(e) => {
              if (e.target.value === OTHER) {
                setOther(true)
                set({ type: null })
              } else {
                setOther(false)
                set({ type: e.target.value || null })
              }
            }}
            placeholder="—"
            options={[...types.map((t) => ({ value: t, label: t })), { value: OTHER, label: 'Otro…' }]}
          />
          {typeMode === 'other' && <Input label="¿Cuál?" autoFocus={other} placeholder="p. ej. Tráiler, serie…" value={p.type ?? ''} onChange={(e) => set({ type: e.target.value || null })} />}
        </div>
        <Select
          label="Plantilla de flujo"
          value={p.workflow_id ?? ''}
          onChange={(e) => set({ workflow_id: e.target.value || null })}
          options={workflows.map((w) => ({ value: w.id, label: `${w.name} · ${w.item_label_plural.toLowerCase()}` }))}
          hint="Define los estados de cada cue/canción. Se editan en Ajustes → Flujo de trabajo."
        />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Inicio" type="date" value={p.start_date ?? ''} onChange={(e) => set({ start_date: e.target.value || null })} />
          <Input label="Fecha límite" type="date" value={p.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value || null })} />
        </div>
        <div className="grid grid-cols-[1fr_96px] gap-3">
          <AmountInput label="Presupuesto / fee acordado" value={p.budget ?? null} onChange={(n) => set({ budget: n || null })} placeholder="—" />
          <Select label="Moneda" value={p.currency} onChange={(e) => set({ currency: e.target.value })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
        </div>
        <Input label="Etiquetas" placeholder="epic, orquestal, híbrido…" value={(p.tags ?? []).join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />
        <Textarea label="Descripción / notas" value={p.description ?? ''} onChange={(e) => set({ description: e.target.value })} wrapClass="md:col-span-2" rows={3} />
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
