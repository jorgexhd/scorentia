// Paso de adjuntos del correo a otras pantallas («Crear gasto» o «Crear ingreso» con un PDF) sin subirlos antes.

export interface FilesHandoff {
  files: File[]
  /** Asunto del correo, para el concepto. */
  concept?: string
  /** Fecha del correo (AAAA-MM-DD). */
  date?: string
}

let pending: (FilesHandoff & { key: string }) | null = null

/** Deja los archivos preparados y devuelve la clave que viaja en la URL (`?correo=clave`). */
export function handFiles(h: FilesHandoff): string {
  const key = Math.random().toString(36).slice(2, 10)
  pending = { ...h, key }
  return key
}

/**
 * La pantalla de destino lo lee sin borrarlo: React puede repetir o descartar un render
 * (modo de desarrollo, carga diferida) y todos deben ver el mismo adjunto.
 */
export function peekFiles(key: string | null | undefined): FilesHandoff | null {
  return key && pending?.key === key ? pending : null
}

/** Ya se ha usado (llamar desde un efecto, cuando la pantalla está montada). */
export function doneFiles(key: string | null | undefined) {
  if (key && pending?.key === key) pending = null
}

/** Leer y olvidar a la vez, para usar dentro de un efecto. */
export function takeFiles(key: string | null | undefined): FilesHandoff | null {
  const h = peekFiles(key)
  doneFiles(key)
  return h
}
