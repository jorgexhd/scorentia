import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { DEFAULT_SETTINGS } from './defaults'
import { mergeSettingsPatch, parseMigration, type MigrationPackage } from './migration'

const pkg: MigrationPackage = {
  app: 'scorentia',
  kind: 'migration',
  version: 1,
  created_at: '2026-01-01T00:00:00Z',
  tables: { contacts: [{ id: 'c1', name: 'Cliente de prueba' }] },
  files: [{ entity_type: 'contact', entity_id: 'c1', kind: 'other', name: 'a.pdf', zip_path: 'files/a.pdf' }],
}

describe('paquete de migración', () => {
  it('lee el JSON y los archivos del zip', () => {
    const zip = zipSync({ 'scorentia-migracion.json': strToU8(JSON.stringify(pkg)), 'files/a.pdf': strToU8('%PDF-1.4') })
    const { pkg: p, entries } = parseMigration(zip, 'x.zip')
    expect(p.tables.contacts?.[0].id).toBe('c1')
    expect(entries['files/a.pdf'].byteLength).toBe(8)
  })

  it('rechaza archivos que no son paquetes', () => {
    expect(() => parseMigration(strToU8(JSON.stringify({ app: 'otra' })), 'x.json')).toThrow()
  })

  it('combina ajustes sin pisar datos fiscales ni duplicar plazos', () => {
    const current = structuredClone(DEFAULT_SETTINGS)
    current.profile.name = 'Nombre ya escrito'
    current.debts = [{ id: 'd1', concept: 'Plazo', date: '2026-01-20', amount: 10, paid: false }]
    current.filings = { '130-2025-1': { filed_at: '2025-04-20', amount: 1, movement_id: null } }
    const { data, changes } = mergeSettingsPatch(current, {
      profile: { ...current.profile, name: 'Otro', tax_id: '00000000T' },
      taxes: { ...current.taxes, region: 'valencia', start_reduction_years: [2025] },
      home: { periods: [{ from: '2025-01-01', work_m2: 10, total_m2: 100 }] },
      debts: [
        { id: 'd1', concept: 'Plazo', date: '2026-01-20', amount: 10, paid: false },
        { id: 'd2', concept: 'Plazo 2', date: '2026-02-20', amount: 10, paid: false },
      ],
      accounts: ['Banco', 'Caja'],
      filings: { '130-2025-1': { filed_at: '2025-04-01', amount: 99, movement_id: null }, '303-2025-1': { filed_at: '2025-04-20', amount: 5, movement_id: null } },
    })
    expect(data.profile.name).toBe('Nombre ya escrito')
    expect(data.profile.tax_id).toBe('00000000T')
    expect(data.taxes.region).toBe('valencia')
    expect(data.taxes.start_reduction_years).toEqual([2025])
    expect(data.home.periods).toHaveLength(1)
    expect(data.debts.map((d) => d.id)).toEqual(['d1', 'd2'])
    expect(data.accounts.filter((a) => a === 'Banco')).toHaveLength(1)
    expect(data.accounts).toContain('Caja')
    expect(data.filings['130-2025-1'].amount).toBe(1)
    expect(data.filings['303-2025-1'].amount).toBe(5)
    expect(changes.length).toBeGreaterThan(3)
  })

  it('completa las casillas de la gestoría en modelos ya marcados sin tocar el pago', () => {
    const current = structuredClone(DEFAULT_SETTINGS)
    current.filings = { '130-2030-1': { filed_at: '2030-04-20', amount: 10, movement_id: 'm1' } }
    const { data, changes } = mergeSettingsPatch(current, {
      filings: { '130-2030-1': { filed_at: '2030-04-01', amount: 99, movement_id: null, by: 'gestoria', result: 10, boxes: { '01': 100, '19': 10 } } },
    })
    expect(data.filings['130-2030-1']).toMatchObject({ filed_at: '2030-04-20', amount: 10, movement_id: 'm1', by: 'gestoria', result: 10, boxes: { '01': 100, '19': 10 } })
    expect(changes.some((c) => c.includes('Casillas'))).toBe(true)
  })

  it('corrige plazos existentes sin desmarcar los pagados', () => {
    const current = structuredClone(DEFAULT_SETTINGS)
    current.debts = [
      { id: 'a', concept: 'Aplazamiento', date: '2027-01-20', amount: 100, paid: false },
      { id: 'b', concept: 'Plazo', date: '2026-11-20', amount: 50, paid: true },
    ]
    const { data, changes } = mergeSettingsPatch(current, {
      debts: [
        { id: 'a', concept: 'Aplazamiento · último plazo', date: '2027-01-20', amount: 25.5, paid: false },
        { id: 'b', concept: 'Plazo', date: '2026-11-20', amount: 50, paid: false },
      ],
    })
    expect(data.debts.find((d) => d.id === 'a')).toMatchObject({ amount: 25.5, concept: 'Aplazamiento · último plazo' })
    expect(data.debts.find((d) => d.id === 'b')?.paid).toBe(true)
    expect(changes).toEqual(['Aplazamientos: 1 plazo corregido'])
  })

  it('no anuncia cambios de ajustes que ya están aplicados', () => {
    const current = structuredClone(DEFAULT_SETTINGS)
    const { changes } = mergeSettingsPatch(current, { taxes: { ...current.taxes }, reta: { ...current.reta } })
    expect(changes).toEqual([])
  })
})
