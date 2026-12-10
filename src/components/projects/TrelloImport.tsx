import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useRows } from '@/hooks/useData'
import { useSettings } from '@/hooks/useSettings'
import { db } from '@/lib/db'
import { nextPosition } from '@/lib/projects'
import { applyTrello, isTrelloBoard, pendingOf, planTrello, type TrelloPlan } from '@/lib/trello'
import { Button } from '@/components/ui'
import { Modal } from '@/components/ui/overlay'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Botón «Importar de Trello»: lee el JSON exportado del tablero, enseña qué va a crear y lo guarda. */
export function TrelloImport({ className }: { className?: string }) {
  const qc = useQueryClient()
  const { settings, save } = useSettings()
  const { rows: stages } = useRows('stages')
  const { rows: contacts } = useRows('contacts')
  const { rows: workflows } = useRows('workflows')
  const { rows: statuses } = useRows('workflow_statuses')
  const { rows: projects } = useRows('projects')
  const { rows: items } = useRows('items')
  const ref = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<{ plan: TrelloPlan; name: string; board: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const itemIds = new Set(items.map((i) => i.id))

  async function pick(file: File) {
    try {
      const board: unknown = JSON.parse(await file.text())
      if (!isTrelloBoard(board)) throw new Error('No parece un tablero de Trello exportado en JSON.')
      if (!stages.length) throw new Error('Configura antes las etapas de proyecto en Ajustes → Flujo de trabajo.')
      const plan = planTrello(board, {
        stages,
        contacts,
        workflows,
        statuses,
        projectIds: new Set(projects.map((p) => p.id)),
        itemIds,
        nextProjectPosition: nextPosition(projects),
      })
      setLoaded({ plan, name: file.name, board: board.name ?? 'Tablero de Trello' })
    } catch (e) {
      toast.error('No se ha podido leer el archivo', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      if (ref.current) ref.current.value = ''
    }
  }

  async function go() {
    if (!loaded) return
    setBusy(true)
    try {
      const r = await applyTrello(loaded.plan, {
        itemIds,
        workflows,
        insertMany: (table, rows) => db.insertMany(table, rows as never),
        update: (table, id, patch) => db.update(table, id, patch),
      })
      const missing = ['Álbum', 'Custom'].filter((t) => !settings.project_types.includes(t))
      if (missing.length) await save((s) => ({ project_types: [...s.project_types, ...missing] }))
      const parts = [plural(r.projects, 'proyecto', 'proyectos'), plural(r.items, 'canción', 'canciones')]
      if (r.contacts) parts.push(plural(r.contacts, 'contacto nuevo', 'contactos nuevos'))
      toast.success('Tablero importado', { description: `${parts.join(', ')}.${r.workflow ? ' El flujo «Publisher» es ahora el predeterminado.' : ''}`, duration: 10000 })
      setLoaded(null)
    } catch (e) {
      console.error(e)
      toast.error('La importación se ha detenido', { description: `${e instanceof Error ? e.message : String(e)}. Puedes volver a importar el mismo archivo: lo ya importado se salta.` })
    } finally {
      setBusy(false)
      await qc.invalidateQueries()
    }
  }

  const plan = loaded?.plan
  const pending = plan ? pendingOf(plan, itemIds) : null
  const fb = (pending?.items ?? []).reduce(
    (a, i) => {
      for (const r of i.feedback ?? [])
        for (const pt of r.points) {
          a.points++
          if (pt.done) a.done++
        }
      return a
    },
    { points: 0, done: 0 },
  )
  const nothing = !!pending && !pending.projects.length && !pending.items.length && !plan?.contacts.length && !plan?.workflow
  const s = plan?.skipped
  const skippedLines = s
    ? [
        s.archivedLists && `${plural(s.archivedLists, 'lista archivada', 'listas archivadas')} (no se importan)`,
        s.archivedCards && `${plural(s.archivedCards, 'tarjeta archivada', 'tarjetas archivadas')}`,
        s.yearLists && `${plural(s.yearLists, 'separador de año', 'separadores de año')}`,
        s.attachments && `${plural(s.attachments, 'adjunto', 'adjuntos')}: portadas y PDF los subes tú en la pestaña «Brief» de cada proyecto`,
      ].filter(Boolean)
    : []

  return (
    <>
      <input ref={ref} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
      <Button icon={<Upload className="size-4" />} onClick={() => ref.current?.click()} className={className}>
        Importar de Trello
      </Button>
      <Modal
        open={!!loaded}
        onOpenChange={(o) => !o && !busy && setLoaded(null)}
        title={`Importar «${loaded?.board ?? ''}»`}
        description={loaded?.name}
        size="lg"
        footer={
          <>
            <Button onClick={() => setLoaded(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={go} loading={busy} disabled={nothing}>
              {nothing ? 'Ya está importado' : 'Importar'}
            </Button>
          </>
        }
      >
        {plan && pending && (
          <div className="space-y-4 text-[13px]">
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong>{plural(pending.projects.length, 'proyecto nuevo', 'proyectos nuevos')}</strong> y <strong>{plural(pending.items.length, 'canción', 'canciones')}</strong>
                {plan.projects.some((p) => p.exists) && <span className="text-faint"> · {plural(plan.projects.filter((p) => p.exists).length, 'ya estaba', 'ya estaban')}</span>}
              </li>
              {plan.workflow && (
                <li>
                  Flujo <strong>«Publisher»</strong> (pasa a ser el predeterminado): {plan.statuses.map((x) => x.name).join(' → ')}
                </li>
              )}
              {fb.points > 0 && (
                <li>
                  {plural(fb.points, 'punto de feedback', 'puntos de feedback')} sacados de los comentarios ({fb.done} ya tachados, entran como hechos)
                </li>
              )}
              {plan.contacts.length > 0 && (
                <li>
                  {plural(plan.contacts.length, 'contacto nuevo', 'contactos nuevos')}: {plan.contacts.map((c) => c.name).join(', ')}.{' '}
                  <span className="text-warning">Se crean como clientes de EE. UU.: revisa país y datos fiscales antes de facturar.</span>
                </li>
              )}
            </ul>
            {skippedLines.length > 0 && (
              <div>
                <div className="mb-1 text-[12px] font-medium text-muted">Se dejan fuera</div>
                <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-faint">
                  {skippedLines.map((l) => (
                    <li key={String(l)}>{l}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="max-h-[45dvh] overflow-auto rounded-lg border border-border-soft">
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-panel text-left text-[11px] uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-3 py-2 font-medium">Proyecto</th>
                    <th className="px-3 py-2 font-medium">Cliente</th>
                    <th className="hidden px-3 py-2 font-medium sm:table-cell">Tipo</th>
                    <th className="px-3 py-2 text-right font-medium">Canciones</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.projects.map((p) => (
                    <tr key={p.project.id} className="border-t border-border-soft">
                      <td className="px-3 py-1.5">
                        <span className={p.exists ? 'text-faint' : ''}>{p.project.name}</span>
                        {p.exists && <span className="ml-1.5 text-[11px] text-faint">ya estaba</span>}
                      </td>
                      <td className="px-3 py-1.5">
                        <span className="text-muted">{p.clientName ?? '—'}</span>
                        {p.newClient && <span className="text-[11px] text-warning"> · nuevo</span>}
                      </td>
                      <td className="hidden px-3 py-1.5 text-muted sm:table-cell">{p.project.type}</td>
                      <td className="px-3 py-1.5 text-right tabular">{p.items.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
