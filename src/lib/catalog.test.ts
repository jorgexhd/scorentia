import { describe, expect, it } from 'vitest'
import { attributeIncome, contractOf, contractSummary, listenTarget, safeLink, sumIncome, w8benExpiry } from './catalog'
import type { DocLine, Item, Project, SalesDoc } from './types'

const line = (price: number, p: Partial<DocLine> = {}): DocLine => ({ id: Math.random().toString(36).slice(2), concept: 'x', qty: 1, price, discount: 0, vat: 0, irpf: 0, ...p })
const doc = (p: Partial<SalesDoc>): SalesDoc =>
  ({
    id: Math.random().toString(36).slice(2),
    doc_type: 'invoice',
    status: 'issued',
    currency: 'EUR',
    exchange_rate: 1,
    tax_regime: 'export',
    lines: [],
    foreign_withholding: 0,
    meta: {},
    issue_date: '2026-03-10',
    project_id: null,
    category: null,
    ...p,
  }) as SalesDoc
const item = (id: string, project_id: string, meta: Item['meta'] = {}) => ({ id, project_id, meta }) as Item

describe('attributeIncome', () => {
  const items = [item('s1', 'A'), item('s2', 'A'), item('s3', 'B', { placements: [{ id: 'pl', medium: 'tv', production: 'Serie', doc_id: 'sync' }] })]

  it('reparte por línea, por placement y por proyecto de la factura', () => {
    const docs = [
      doc({ id: 'roy', category: 'streaming', exchange_rate: 0.5, lines: [line(100, { item_id: 's1' }), line(40, { project_id: 'B' }), line(10)] }),
      doc({ id: 'sync', lines: [line(300)] }),
      doc({ id: 'fee', project_id: 'A', lines: [line(200)] }),
      doc({ id: 'draft', status: 'draft', project_id: 'A', lines: [line(999)] }),
    ]
    const e = attributeIncome(docs, items)
    expect(e.map((x) => [x.doc.id, x.projectId, x.itemId, x.amount, x.via])).toEqual([
      ['roy', 'A', 's1', 50, 'line'],
      ['roy', 'B', null, 20, 'line'],
      ['sync', 'B', 's3', 300, 'placement'],
      ['fee', 'A', null, 200, 'doc'],
    ])
    const a = sumIncome(e.filter((x) => x.projectId === 'A'))
    expect(a).toEqual({ total: 250, licenses: 200, royalties: 50, count: 2 })
  })

  it('las rectificativas restan', () => {
    const e = attributeIncome([doc({ doc_type: 'credit_note', project_id: 'A', lines: [line(80, { qty: -1 })] })], items)
    expect(sumIncome(e).total).toBe(-80)
  })
})

describe('contratos', () => {
  const project = { meta: { contract: { status: 'pending' } } } as Project
  it('la canción hereda el del proyecto salvo que tenga uno propio', () => {
    expect(contractOf(item('a', 'P'), project)).toEqual({ contract: { status: 'pending' }, inherited: true })
    expect(contractOf(item('a', 'P', { contract: { status: 'signed' } }), project).contract?.status).toBe('signed')
  })
  it('resume el estado del proyecto', () => {
    const its = [item('a', 'P', { contract: { status: 'signed' } }), item('b', 'P')]
    expect(contractSummary(project, its)).toMatchObject({ state: 'partial', signed: 1, pending: 1 })
    expect(contractSummary({ meta: {} } as Project, [item('c', 'P')]).state).toBeNull()
    expect(contractSummary({ meta: { contract: { status: 'signed' } } } as Project, []).state).toBe('signed')
  })
})

describe('W-8BEN', () => {
  it('vale hasta el 31 de diciembre del tercer año siguiente', () => {
    expect(w8benExpiry('2024-05-10')).toBe('2027-12-31')
    expect(w8benExpiry(null)).toBeNull()
  })
})

describe('listenTarget', () => {
  it('reconoce plataformas y prepara el reproductor', () => {
    expect(listenTarget('https://open.spotify.com/intl-es/album/4aawyAB9vmqN3uQ7FjRGTy?si=1')).toEqual({ platform: 'Spotify', streaming: true, embed: { src: 'https://open.spotify.com/embed/album/4aawyAB9vmqN3uQ7FjRGTy', height: 352 } })
    expect(listenTarget('youtu.be/abc123XYZ').embed).toEqual({ src: 'https://www.youtube-nocookie.com/embed/abc123XYZ', video: true })
    expect(listenTarget('https://music.apple.com/es/album/nombre/123456789').embed?.src).toBe('https://embed.music.apple.com/es/album/nombre/123456789')
    expect(listenTarget('https://soundcloud.com/artista/sets/album').embed?.height).toBe(450)
    expect(listenTarget('https://www.deezer.com/es/album/302127').embed?.src).toBe('https://widget.deezer.com/widget/auto/album/302127')
  })
  it('los catálogos de publishers van como industria, sin reproductor', () => {
    expect(listenTarget('https://s.disco.ac/abcd')).toEqual({ platform: 'Disco', streaming: false })
    expect(listenTarget('https://www.publisher-catalog.com/albums/123')).toEqual({ platform: 'publisher-catalog.com', streaming: false })
  })
})

describe('safeLink (enlace de stems)', () => {
  it('acepta enlaces web y completa el https', () => {
    expect(safeLink('https://www.dropbox.com/scl/fo/abc/xyz?rlkey=1&dl=0')).toBe('https://www.dropbox.com/scl/fo/abc/xyz?rlkey=1&dl=0')
    expect(safeLink('  we.tl/t-AbC123 ')).toBe('https://we.tl/t-AbC123')
    expect(listenTarget(safeLink('dropbox.com/sh/x')!).platform).toBe('Dropbox')
  })
  it('rechaza lo que no es una dirección web', () => {
    expect(safeLink('')).toBeNull()
    expect(safeLink('javascript:alert(1)')).toBeNull()
    expect(safeLink('stems finales')).toBeNull()
    expect(safeLink('ftp://servidor.com/stems')).toBeNull()
  })
})
