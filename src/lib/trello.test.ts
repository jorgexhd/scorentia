import { describe, expect, it } from 'vitest'
import { splitFeedback } from './feedback'
import { parseBriefTerms, parseListName, pendingOf, planTrello, PUBLISHER_WORKFLOW_ID, stableId, type TrelloBoard, type TrelloCtx } from './trello'
import type { Contact, Stage } from './types'

const stages: Stage[] = [
  { id: 's0', name: 'Por hacer', color: 'neutral', position: 0, is_done: false },
  { id: 's1', name: 'En producción', color: 'warning', position: 1, is_done: false },
  { id: 's2', name: 'En revisión', color: 'info', position: 2, is_done: false },
  { id: 's3', name: 'Entregado', color: 'success', position: 3, is_done: true },
]
const contact = (id: string, name: string, currency = 'USD') => ({ id, name, currency }) as Contact

const hexId = (n: number) => (0x66000000 + n).toString(16) + '0000000000000000'

const board: TrelloBoard = {
  labels: [
    { id: 'l-proc', name: 'En proceso' },
    { id: 'l-ok', name: 'Aprobado' },
    { id: 'l-fin', name: 'FINALIZADO' },
    { id: 'l-rej', name: 'Rechazado' },
    { id: 'l-place', name: 'PLACEMENT' },
    { id: 'l-stems', name: 'Stems enviados' },
  ],
  lists: [
    { id: 'year', name: '2026 ACHIEVEMENT 👉👉', closed: false, pos: 1 },
    { id: 'a', name: '(SUBLABEL - GS) "NIGHT DRIVE" - Album', closed: false, pos: 2 },
    { id: 'b', name: '(NEW HOUSE MUSIC) Big Spot - Custom', closed: false, pos: 3 },
    { id: 'c', name: '(OLD PUB) Gone', closed: true, pos: 4 },
    { id: 'd', name: '(NEW HOUSE MUSIC) - Lonely Custom', closed: false, pos: 5 },
  ],
  cards: [
    { id: 'y1', name: 'Marker', closed: false, idList: 'year', idLabels: [], pos: 1 },
    { id: hexId(1), name: 'Brief (60£/track)', desc: 'Ver [https://x.test/a](https://x.test/a "smartCard-inline")', due: '2026-03-01T12:00:00.000Z', closed: false, idList: 'a', idLabels: [], pos: 1 },
    { id: 'a2', name: 'Song two', closed: false, idList: 'a', idLabels: ['l-ok', 'l-proc'], pos: 3, desc: 'Nota' },
    { id: 'a1', name: 'Song one', closed: false, idList: 'a', idLabels: ['l-fin', 'l-place'], pos: 2, dateLastActivity: '2026-04-02T10:00:00.000Z', attachments: [{}, {}] },
    { id: 'a3', name: 'Song three', closed: false, idList: 'a', idLabels: ['l-stems', 'l-rej'], pos: 4 },
    { id: 'a4', name: 'Old song', closed: true, idList: 'a', idLabels: [], pos: 5 },
    { id: 'b1', name: 'Brief (No pagan)', closed: false, idList: 'b', idLabels: [], pos: 1 },
    { id: 'b2', name: 'Spot', closed: false, idList: 'b', idLabels: [], pos: 2 },
    { id: 'c1', name: 'Brief', closed: false, idList: 'c', idLabels: [], pos: 1 },
    { id: 'd1', name: 'Brief (no pagan)', closed: false, idList: 'd', idLabels: ['l-proc'], pos: 1 },
  ],
  actions: [
    { id: 'act1', type: 'commentCard', date: '2026-03-10T09:00:00.000Z', data: { text: '- ~~Más graves~~\n- Acortar el final\n  y subir el tempo', card: { id: 'a2' } } },
    { id: 'act2', type: 'commentCard', date: '2026-03-05T09:00:00.000Z', data: { text: 'LINK ALBUM https://x.test/album', card: { id: 'b1' } } },
    { id: 'act3', type: 'updateCard', date: '2026-03-05T09:00:00.000Z', data: { card: { id: 'a1' } } },
  ],
}

const ctx = (over: Partial<TrelloCtx> = {}): TrelloCtx => ({
  stages,
  contacts: [contact('ac', 'Gothic Storm Music', 'EUR')],
  workflows: [{ id: 'w-old', name: 'Viejo', description: null, item_label: 'Pista', item_label_plural: 'Pistas', is_default: true, position: 0 }],
  statuses: [],
  projectIds: new Set(),
  itemIds: new Set(),
  nextProjectPosition: 10,
  ...over,
})

describe('parseListName', () => {
  it('separa publisher, sello, tipo y nombre', () => {
    expect(parseListName('(VANGUARD - PH) "DARK EDM" - Album')).toMatchObject({ publisher: 'PH', sublabel: 'Vanguard', name: 'DARK EDM', type: 'Álbum', tags: ['Vanguard'] })
    expect(parseListName('(TONAL CHAOS) "Overlay & Remixes Vol. 14" - TCT089')).toMatchObject({ publisher: 'TONAL CHAOS', name: 'Overlay & Remixes Vol. 14 (TCT089)', type: 'Álbum' })
    expect(parseListName('(X) "Colossus" Album - TCXM011').name).toBe('Colossus (TCXM011)')
    expect(parseListName('(X) Amazon Sizzle (Custom)')).toMatchObject({ name: 'Amazon Sizzle', type: 'Custom' })
    expect(parseListName('(X) Ludacris CUSTOM')).toMatchObject({ name: 'Ludacris', type: 'Custom' })
    expect(parseListName('(X) - The Odyssey Custom')).toMatchObject({ name: 'The Odyssey', type: 'Custom' })
    expect(parseListName('(X) Sonic 4 - Daft Punk Trailerized')).toMatchObject({ name: 'Sonic 4 - Daft Punk Trailerized', type: 'Custom' })
    expect(parseListName('(X) Fun Percussion - Album (Collab Hector)')).toMatchObject({ name: 'Fun Percussion', tags: ['Collab Hector'] })
    expect(parseListName('(X) Western Album').name).toBe('Western Album')
    expect(parseListName('(X) "Minimal Album - Dark" Album').name).toBe('Minimal Album - Dark')
  })
})

describe('parseBriefTerms', () => {
  it('lee la tarifa y la moneda', () => {
    expect(parseBriefTerms('Brief (60£/track)')).toEqual({ terms: '60£/track', fee: 60, currency: 'GBP' })
    expect(parseBriefTerms('Brief (150$/track: 2-4 tracks)')).toMatchObject({ fee: 150, currency: 'USD' })
    expect(parseBriefTerms('Brief (10 tracks, no pagan)')).toEqual({ terms: '10 tracks, no pagan', fee: null, currency: null })
    expect(parseBriefTerms('Brief')).toEqual({ terms: null, fee: null, currency: null })
  })
})

describe('splitFeedback', () => {
  it('parte por viñetas, une las líneas que siguen y marca lo tachado', () => {
    expect(splitFeedback('- ~~Más graves~~\n- Acortar el final\n  y subir el tempo')).toEqual([
      { text: 'Más graves', done: true },
      { text: 'Acortar el final y subir el tempo', done: false },
    ])
    expect(splitFeedback('1. Uno\n2) Dos')).toEqual([
      { text: 'Uno', done: false },
      { text: 'Dos', done: false },
    ])
    expect(splitFeedback('Primer párrafo\nsigue.\n\nSegundo.')).toEqual([
      { text: 'Primer párrafo sigue.', done: false },
      { text: 'Segundo.', done: false },
    ])
  })
})

describe('planTrello', () => {
  const plan = planTrello(board, ctx())
  const byName = (n: string) => plan.projects.find((p) => p.project.name === n)!

  it('salta listas archivadas, marcadores de año, tarjetas archivadas y cuenta adjuntos', () => {
    expect(plan.projects.map((p) => p.project.name)).toEqual(['NIGHT DRIVE', 'Big Spot', 'Lonely'])
    expect(plan.skipped).toEqual({ archivedLists: 1, archivedCards: 1, yearLists: 1, attachments: 2 })
  })

  it('crea el flujo Publisher como predeterminado con sus estados en las etapas', () => {
    expect(plan.workflow).toMatchObject({ id: PUBLISHER_WORKFLOW_ID, name: 'Publisher', is_default: true, position: 1 })
    expect(plan.statuses).toHaveLength(11)
    expect(plan.statuses.find((s) => s.name === 'Stems hechos')?.stage_id).toBe('s2')
    expect(plan.statuses.find((s) => s.name === 'Stems aprobados')?.stage_id).toBe('s3')
    expect(plan.statuses.find((s) => s.name === 'Por empezar')?.stage_id).toBe('s0')
  })

  it('resuelve alias de publisher y crea los que faltan', () => {
    const a = byName('NIGHT DRIVE')
    expect(a.project.client_id).toBe('ac')
    expect(a.newClient).toBe(false)
    expect(plan.contacts).toHaveLength(1)
    expect(plan.contacts[0]).toMatchObject({ name: 'New House Music', kind: 'client', country: 'US', currency: 'USD' })
    expect(byName('Big Spot').project.client_id).toBe(plan.contacts[0].id)
    expect(byName('Lonely').project.client_id).toBe(plan.contacts[0].id)
  })

  it('usa el brief para la descripción, fechas, tarifa y presupuesto', () => {
    const p = byName('NIGHT DRIVE').project
    expect(p.description).toBe('Condiciones: 60£/track\n\nVer https://x.test/a')
    expect(p.due_date).toBe('2026-03-01')
    expect(p.start_date).toBe(new Date(0x66000001 * 1000).toISOString().slice(0, 10))
    expect(p.currency).toBe('GBP')
    expect(p.budget).toBe(180)
    expect(p.type).toBe('Álbum')
    expect(p.tags).toEqual(['Sublabel'])
    expect(byName('Big Spot').project.description).toBe('Condiciones: No pagan\n\nComentario del 2026-03-05:\nLINK ALBUM https://x.test/album')
    expect(byName('Big Spot').project).toMatchObject({ type: 'Custom', budget: null, currency: 'USD' })
  })

  it('ordena las canciones y saca el estado más avanzado, las etiquetas y el feedback', () => {
    const items = byName('NIGHT DRIVE').items
    expect(items.map((i) => [i.title, i.number])).toEqual([
      ['Song one', 1],
      ['Song two', 2],
      ['Song three', 3],
    ])
    const status = (id: string | null | undefined) => plan.statuses.find((s) => s.id === id)?.name
    expect(status(items[0].status_id)).toBe('Finalizado')
    expect(items[0].tags).toEqual(['Placement'])
    expect(items[0].completed_at).toBe('2026-04-02T10:00:00.000Z')
    expect(status(items[1].status_id)).toBe('Aprobado')
    expect(items[1].completed_at).toBeNull()
    expect(status(items[2].status_id)).toBe('Rechazado')
    expect(items[0].fee).toBe(60)
    expect(items[1].notes).toBe('Nota')
    expect(items[1].feedback).toEqual([
      {
        id: stableId('trello:action:act1'),
        date: '2026-03-10',
        points: [
          { id: 'act1-0', text: 'Más graves', done: true },
          { id: 'act1-1', text: 'Acortar el final y subir el tempo', done: false },
        ],
      },
    ])
    expect(plan.feedback).toEqual({ points: 2, done: 1 })
  })

  it('una lista con solo el brief etiquetado se convierte en una canción con el nombre del proyecto', () => {
    const d = byName('Lonely')
    expect(d.items).toHaveLength(1)
    expect(d.items[0].title).toBe('Lonely')
    expect(plan.statuses.find((s) => s.id === d.items[0].status_id)?.name).toBe('En proceso')
    expect(byName('Big Spot').items.map((i) => i.title)).toEqual(['Spot'])
  })

  it('es estable: reimportar no duplica', () => {
    const again = planTrello(board, ctx())
    expect(again.projects.map((p) => p.project.id)).toEqual(plan.projects.map((p) => p.project.id))
    const ids = plan.projects.flatMap((p) => p.items.map((i) => i.id))
    const second = planTrello(board, {
      ...ctx({ contacts: [contact('ac', 'Gothic Storm Music'), { ...(plan.contacts[0] as Contact), name: 'Renombrado' }] }),
      workflows: [{ ...plan.workflow!, id: PUBLISHER_WORKFLOW_ID }],
      statuses: plan.statuses.map((s) => ({ ...s })),
      projectIds: new Set(plan.projects.map((p) => p.project.id)),
      itemIds: new Set(ids.slice(1)),
    })
    expect(second.workflow).toBeNull()
    expect(second.statuses).toEqual([])
    expect(second.contacts).toEqual([])
    expect(second.projects.every((p) => p.exists)).toBe(true)
    const pending = pendingOf(second, new Set(ids.slice(1)))
    expect(pending.projects).toEqual([])
    expect(pending.items.map((i) => i.id)).toEqual([ids[0]])
  })

  it('genera UUID válidos', () => {
    expect(stableId('a')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(stableId('a')).not.toBe(stableId('b'))
  })
})
