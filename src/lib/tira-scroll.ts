/**
 * 🖱️ **Las tiras de pestañas se mueven con la RUEDA del mouse** (no solo con el trackpad o el dedo).
 *
 * 📌 **Reporte del usuario, dos veces**: primero en *Auditoría General* («las opciones no salen con
 * scroll»), después en *Facturación → Registro SUNAT* («Boletas, Facturas, etc. no tienen scroll
 * horizontal»). Las dos tiras ya tenían `overflow-x-auto`, pero la barra estaba oculta (`scrollbar-none`
 * es la convención del proyecto) y **con un mouse común no había forma de moverlas**: la rueda scrollea
 * la página y el único camino era `Shift` + rueda, que nadie adivina.
 *
 * 🔑 **Una regla, una implementación**: esta función decide cuánto mover la tira y si hay que frenar el
 * scroll de la página; la usa el único listener global (`App.tsx`), así que **toda** tira con la clase
 * `CLASE_TIRA` se comporta igual. La parte de CSS (barra fina visible) vive en `index.css`.
 */

/** Clase que marca una tira desplazable (va en `index.css` y en las 25 tiras del app). */
export const CLASE_TIRA = 'tira-scroll'

/** Medidas que importan de una tira (se pasan como objeto para poder testear sin DOM). */
export type MedidasTira = { scrollLeft: number; scrollWidth: number; clientWidth: number }

/** Lo que hay que hacer con la rueda: la nueva posición y si hay que frenar la página. */
export type MovimientoTira = { scrollLeft: number; frenar: boolean }

/**
 * **Traduce la rueda vertical a desplazamiento horizontal de una tira.**
 *
 * Devuelve `null` cuando la rueda **no** es asunto de la tira y la página tiene que scrollear como
 * siempre: (a) la tira no desborda (no hay nada que mover), (b) el gesto ya viene en horizontal (un
 * trackpad manda `deltaX`), o (c) no hay rueda.
 *
 * `frenar` es `true` **solo si la tira se movió**: si ya llegó al final en esa dirección, el evento sigue
 * de largo y la página scrollea — así la tira no se convierte en una trampa de scroll.
 */
export function desplazamientoDeRueda(deltaY: number, deltaX: number, m: MedidasTira): MovimientoTira | null {
  const sobra = m.scrollWidth - m.clientWidth
  if (sobra <= 0) return null
  if (deltaY === 0) return null
  if (Math.abs(deltaX) > Math.abs(deltaY)) return null
  const destino = Math.min(sobra, Math.max(0, m.scrollLeft + deltaY))
  return { scrollLeft: destino, frenar: destino !== m.scrollLeft }
}
