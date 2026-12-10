import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { Command } from 'cmdk'
import { Dialog } from 'radix-ui'
import { Contact, FileText, FolderKanban, Music2, Receipt, CornerDownLeft, ArrowRight } from 'lucide-react'
import { useRows } from '@/hooks/useData'
import { DOC_TYPE } from '@/lib/labels'
import { fmtShort, money } from '@/lib/format'
import { docTotals, expenseTotals } from '@/lib/tax'

const PAGES = [
  ['Dashboard', '/'],
  ['Proyectos', '/proyectos'],
  ['Calendario', '/calendario'],
  ['Ingresos y facturas', '/facturas'],
  ['Presupuestos', '/presupuestos'],
  ['Royalties', '/facturas?tipo=royalty'],
  ['Gastos', '/gastos'],
  ['Tesorería', '/tesoreria'],
  ['Previsión fiscal', '/prevision'],
  ['Impuestos', '/impuestos'],
  ['Nóminas', '/nominas'],
  ['Asesor IA', '/asesor'],
  ['Contabilidad', '/contabilidad'],
  ['Contactos', '/contactos'],
  ['Archivos', '/archivos'],
  ['Ajustes', '/ajustes'],
]

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate()
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const { rows: contacts } = useRows('contacts')
  const { rows: docs } = useRows('sales_docs')
  const { rows: expenses } = useRows('expenses')
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const contactName = useMemo(() => new Map(contacts.map((c) => [c.id, c.name])), [contacts])

  const go = (to: string) => {
    onOpenChange(false)
    nav(to)
  }
  const itemCls = 'flex items-center gap-3 h-10 px-3 rounded-md text-[13px] cursor-pointer data-[selected=true]:bg-hover [&_svg]:size-4 [&_svg]:text-faint'

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] anim-fade" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-24px)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-modal border border-border bg-panel shadow-[var(--shadow)] anim-fade focus:outline-none">
          <Dialog.Title className="sr-only">Buscador global</Dialog.Title>
          <Dialog.Description className="sr-only">Busca y salta a cualquier registro</Dialog.Description>
          <Command label="Buscador global" loop>
            <Command.Input autoFocus placeholder="Buscar en scorentia…" className="h-13 w-full border-b border-border-soft bg-transparent px-4 text-[15px] outline-none placeholder:text-faint" />
            <Command.List className="max-h-[60vh] overflow-y-auto p-2">
              <Command.Empty className="py-10 text-center text-muted text-[13px]">Sin resultados.</Command.Empty>
              <Command.Group heading="Ir a" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                {PAGES.map(([label, to]) => (
                  <Command.Item key={to} value={`ir ${label}`} onSelect={() => go(to)} className={itemCls}>
                    <ArrowRight />
                    {label}
                  </Command.Item>
                ))}
              </Command.Group>
              {projects.length > 0 && (
                <Command.Group heading="Proyectos" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                  {projects.map((p) => (
                    <Command.Item key={p.id} value={`proyecto ${p.name} ${p.type ?? ''} ${contactName.get(p.client_id ?? '') ?? ''} ${p.id}`} onSelect={() => go(`/proyectos/${p.id}`)} className={itemCls}>
                      <FolderKanban />
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="text-faint text-[12px]">{contactName.get(p.client_id ?? '')}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {items.length > 0 && (
                <Command.Group heading="Cues y canciones" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                  {items.slice(0, 400).map((i) => (
                    <Command.Item key={i.id} value={`cue ${i.title} ${projectName.get(i.project_id) ?? ''} ${i.id}`} onSelect={() => go(`/proyectos/${i.project_id}?cue=${i.id}`)} className={itemCls}>
                      <Music2 />
                      <span className="flex-1 truncate">{i.title}</span>
                      <span className="text-faint text-[12px]">{projectName.get(i.project_id)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {docs.length > 0 && (
                <Command.Group heading="Ventas e ingresos" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                  {docs.map((d) => (
                    <Command.Item key={d.id} value={`${DOC_TYPE[d.doc_type].label} ${d.code ?? 'borrador'} ${contactName.get(d.contact_id ?? '') ?? ''} ${d.id}`} onSelect={() => go(d.doc_type === 'royalty' ? `/facturas?ver=${d.id}` : `/ventas/${d.id}`)} className={itemCls}>
                      <FileText />
                      <span className="w-28 truncate mono">{d.code ?? 'Borrador'}</span>
                      <span className="flex-1 truncate">{contactName.get(d.contact_id ?? '') ?? DOC_TYPE[d.doc_type].label}</span>
                      <span className="text-faint text-[12px] tabular">{money(docTotals(d).total, d.currency)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {expenses.length > 0 && (
                <Command.Group heading="Gastos" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                  {expenses.slice(0, 300).map((e) => (
                    <Command.Item key={e.id} value={`gasto ${e.concept} ${contactName.get(e.contact_id ?? '') ?? ''} ${e.number ?? ''} ${e.id}`} onSelect={() => go(`/gastos?ver=${e.id}`)} className={itemCls}>
                      <Receipt />
                      <span className="flex-1 truncate">{e.concept}</span>
                      <span className="text-faint text-[12px]">{fmtShort(e.date)}</span>
                      <span className="text-faint text-[12px] tabular w-24 text-right">{money(expenseTotals(e).total, e.currency)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {contacts.length > 0 && (
                <Command.Group heading="Contactos" className="[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2">
                  {contacts.map((c) => (
                    <Command.Item key={c.id} value={`contacto ${c.name} ${c.legal_name ?? ''} ${c.email ?? ''} ${c.id}`} onSelect={() => go(`/contactos/${c.id}`)} className={itemCls}>
                      <Contact />
                      <span className="flex-1 truncate">{c.name}</span>
                      <span className="text-faint text-[12px]">{c.email}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
            <div className="flex items-center gap-4 border-t border-border-soft px-4 h-9 text-[11px] text-faint">
              <span className="flex items-center gap-1">
                <CornerDownLeft className="size-3" /> abrir
              </span>
              <span>↑↓ navegar</span>
              <span>esc cerrar</span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
