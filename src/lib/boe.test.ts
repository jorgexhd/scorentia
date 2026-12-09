import { describe, expect, it } from 'vitest'
import { collect, relevant, type BoeItem } from '../../api/advisor'

// Fragmento con la forma de la API de datos abiertos del BOE (sumario en JSON).
// A veces «departamento», «epigrafe» o «item» llegan como objeto en lugar de array.
const sample = {
  status: { code: '200', text: 'ok' },
  data: {
    sumario: {
      metadatos: { publicacion: 'BOE', fecha_publicacion: '20261204' },
      diario: [
        {
          numero: '292',
          sumario_diario: { identificador: 'BOE-S-2026-292', url_pdf: { texto: 'https://www.boe.es/boe/dias/2026/12/04/pdfs/BOE-S-2026-292.pdf' } },
          seccion: [
            {
              codigo: '1',
              nombre: 'I. Disposiciones generales',
              departamento: [
                {
                  codigo: '9575',
                  nombre: 'MINISTERIO DE HACIENDA',
                  epigrafe: {
                    nombre: 'Impuesto sobre la Renta de las Personas Físicas',
                    item: {
                      identificador: 'BOE-A-2026-10001',
                      control: '2026/1',
                      titulo: 'Orden HAC/1/2026, por la que se aprueba el modelo 130 de pago fraccionado del Impuesto sobre la Renta de las Personas Físicas.',
                      url_pdf: { szBytes: '1', texto: 'https://www.boe.es/boe/dias/2026/12/04/pdfs/BOE-A-2026-10001.pdf' },
                      url_html: 'https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-10001',
                      url_xml: 'https://www.boe.es/diario_boe/xml.php?id=BOE-A-2026-10001',
                    },
                  },
                },
                {
                  codigo: '1234',
                  nombre: 'MINISTERIO DE AGRICULTURA, PESCA Y ALIMENTACIÓN',
                  item: [{ identificador: 'BOE-A-2026-10002', titulo: 'Real Decreto sobre la ordenación del sector pesquero.', url_html: 'https://www.boe.es/x' }],
                },
              ],
            },
            {
              codigo: '2B',
              nombre: 'II. Autoridades y personal. - B. Oposiciones y concursos',
              departamento: {
                codigo: '9575',
                nombre: 'MINISTERIO DE HACIENDA',
                epigrafe: [{ nombre: 'Cuerpos', item: [{ identificador: 'BOE-A-2026-10003', titulo: 'Resolución por la que se convoca proceso selectivo del Cuerpo Técnico de Hacienda.', url_html: 'https://www.boe.es/y' }] }],
              },
            },
            {
              codigo: '1',
              nombre: 'I. Disposiciones generales',
              departamento: {
                codigo: '7723',
                nombre: 'MINISTERIO DE INCLUSIÓN, SEGURIDAD SOCIAL Y MIGRACIONES',
                item: { identificador: 'BOE-A-2026-10004', titulo: 'Orden por la que se desarrollan las normas de cotización a la Seguridad Social para 2027.', url_html: 'https://www.boe.es/z' },
              },
            },
          ],
        },
      ],
    },
  },
}

describe('BOE', () => {
  it('extrae las disposiciones con su sección y departamento y filtra las relevantes', () => {
    const out: BoeItem[] = []
    collect(sample, '2026-12-04', { section: '', department: '' }, out)
    expect(out.map((i) => i.id)).toEqual(['BOE-A-2026-10001', 'BOE-A-2026-10002', 'BOE-A-2026-10003', 'BOE-A-2026-10004'])
    expect(out[0]).toMatchObject({ section: 'I. Disposiciones generales', department: 'MINISTERIO DE HACIENDA', pdf: 'https://www.boe.es/boe/dias/2026/12/04/pdfs/BOE-A-2026-10001.pdf' })
    expect(out.filter(relevant).map((i) => i.id)).toEqual(['BOE-A-2026-10001', 'BOE-A-2026-10004'])
  })
})
