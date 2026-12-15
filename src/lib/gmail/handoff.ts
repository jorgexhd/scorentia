// Paso de adjuntos del correo a otras pantallas («Crear gasto» o «Crear ingreso» con un PDF) sin subirlos antes.

export interface FilesHandoff {
  files: File[]
  /** Asunto del correo, para el concepto. */
  concept?: string
  /** Fecha del correo (AAAA-MM-DD). */
  date?: string
}

let pending: FilesHandoff | null = null

export function handFiles(h: FilesHandoff) {
  pending = h
}

/**
 * Lo recoge la pantalla de destino. Se borra justo después (no en el acto) porque React, en desarrollo,
 * ejecuta dos veces algunos cálculos y los dos deben ver el mismo adjunto.
 */
export function takeFiles(): FilesHandoff | null {
  const h = pending
  if (h) setTimeout(() => pending === h && (pending = null), 0)
  return h
}
