import type { Contact, TaxRegime } from './types'

export const EU_COUNTRIES = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'SE', 'ES',
]

const COMMON = ['ES', 'US', 'GB', 'FR', 'DE', 'IT', 'PT', 'NL', 'BE', 'IE', 'SE', 'DK', 'NO', 'FI', 'CH', 'AT', 'PL',
  'CA', 'MX', 'AR', 'CL', 'CO', 'BR', 'AU', 'NZ', 'JP', 'KR', 'CN', 'IN', 'AE', 'IL', 'ZA', 'CZ', 'GR', 'RO', 'HU',
  'LU', 'MT', 'CY', 'HR', 'SI', 'SK', 'BG', 'EE', 'LV', 'LT', 'IS', 'TR', 'SG', 'HK', 'TW', 'UY', 'PE']

let names: Intl.DisplayNames | null = null
export function countryName(code: string | null | undefined) {
  if (!code) return ''
  try {
    names ??= new Intl.DisplayNames(['es'], { type: 'region' })
    return names.of(code) ?? code
  } catch {
    return code
  }
}

export const COUNTRY_OPTIONS = [...new Set(COMMON)]
  .map((c) => ({ value: c, label: countryName(c) }))
  .sort((a, b) => (a.value === 'ES' ? -1 : b.value === 'ES' ? 1 : a.label.localeCompare(b.label, 'es')))

export function countryZone(code: string | null | undefined): 'ES' | 'EU' | 'WORLD' {
  if (!code || code === 'ES') return 'ES'
  return EU_COUNTRIES.includes(code) ? 'EU' : 'WORLD'
}

/** Régimen fiscal efectivo de un cliente para facturarle. */
export function contactRegime(c: Pick<Contact, 'country' | 'tax_regime' | 'is_company'> | null | undefined): TaxRegime {
  if (!c) return 'national'
  if (c.tax_regime && c.tax_regime !== 'auto') return c.tax_regime
  const zone = countryZone(c.country)
  if (zone === 'ES') return 'national'
  if (zone === 'EU') return c.is_company ? 'eu_reverse' : 'national'
  return 'export'
}

/** IVA e IRPF por defecto según régimen / cliente. */
export function defaultTaxes(c: Contact | null | undefined, vatDefault: number, irpfDefault: number) {
  const regime = contactRegime(c)
  if (regime !== 'national') return { regime, vat: 0, irpf: 0 }
  const irpf = c?.default_irpf ?? (c?.is_company && countryZone(c.country) === 'ES' ? irpfDefault : 0)
  return { regime, vat: vatDefault, irpf }
}

export const REGIME_LABEL: Record<TaxRegime, string> = {
  national: 'Nacional (IVA)',
  eu_reverse: 'UE · inversión del sujeto pasivo',
  export: 'Fuera de la UE · no sujeta (art. 69 LIVA)',
  exempt: 'Exenta',
}

export const REGIME_SHORT: Record<TaxRegime, string> = {
  national: 'Nacional',
  eu_reverse: 'UE',
  export: 'Extranjero',
  exempt: 'Exenta',
}

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'SEK', 'NOK', 'DKK', 'MXN']

export function flag(code: string | null | undefined) {
  if (!code || code.length !== 2) return ''
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}
