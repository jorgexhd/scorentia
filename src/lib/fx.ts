// Tipos de cambio de referencia del BCE (Frankfurter API, gratuita y sin clave).
const cache = new Map<string, number>()

/** Devuelve cuántos EUR vale 1 unidad de `currency` en la fecha indicada. */
export async function eurRate(currency: string, date: string): Promise<number> {
  if (currency === 'EUR') return 1
  const key = `${currency}-${date}`
  if (cache.has(key)) return cache.get(key)!
  const today = new Date().toISOString().slice(0, 10)
  const d = date > today ? 'latest' : date
  const urls = [
    `https://api.frankfurter.dev/v1/${d}?base=${currency}&symbols=EUR`,
    `https://api.frankfurter.app/${d}?from=${currency}&to=EUR`,
  ]
  for (const url of urls) {
    try {
      const res = await fetch(url)
      if (!res.ok) continue
      const json = await res.json()
      const rate = Number(json?.rates?.EUR)
      if (rate > 0) {
        cache.set(key, rate)
        return rate
      }
    } catch {
      /* siguiente */
    }
  }
  throw new Error('No se ha podido obtener el tipo de cambio')
}
