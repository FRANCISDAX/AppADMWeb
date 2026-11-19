/**
 * Claves de los contadores de correlativos y código de los pedidos — **módulo puro** (sin imports,
 * testeable con el runner nativo de Node: `node --test src/lib/contadores.test.ts`).
 *
 * Los correlativos viven en `tblContadores`, un documento por **espacio de numeración**:
 *
 *   - `notaVenta_{serie}`  → notas de venta (no van a SUNAT)
 *   - `sunat_{serie}`      → boletas, facturas y notas de crédito/débito
 *   - `pedido_{cajaId}`    → pedidos (ventas enviadas a caja), **uno por caja**
 *
 * Por eso una **NV nunca comparte contador** con una boleta, aunque la serie se llame igual:
 * `NV01` en NV y `NV01` en boletas son dos secuencias distintas (ver `lib/series.ts`, que
 * usa esto para detectar choques de series entre cajas).
 *
 * ⚠️ **Regla que ya se rompió una vez** (ventas pendientes, 16/09/2026): ese flujo usaba
 * `sunat_{serie}` para todo y escribía el campo `contador`. Resultado real: nació un
 * contador `sunat_NV01` que arrancaba en **1** mientras las NV vivas seguían por
 * `notaVenta_NV01 = 173` → la siguiente NV pendiente habría salido `NV01-000001`,
 * **repitiendo un número ya emitido**. Usar **siempre** `claveContador`, nunca la clave a mano.
 */

/** Campo de `tblContadores` donde vive el correlativo. Es el que lee y escribe todo el sistema. */
export const CAMPO_CONTADOR = 'ultimoCorrelativo'

export type EspacioContador = 'sunat' | 'notaVenta'

/** Espacio de numeración de un tipo de documento (`NV` es el único fuera de SUNAT). */
export function espacioContador(tipoDoc: string): EspacioContador {
  return tipoDoc === 'NV' ? 'notaVenta' : 'sunat'
}

/**
 * Id del documento de `tblContadores` que numera un comprobante.
 * @param tipoDoc `NV` | `BOLETA` | `FACTURA` | `NC` | `ND`
 * @param serie Serie ya resuelta (propia de la caja o global de la empresa).
 */
export function claveContador(tipoDoc: string, serie: string): string {
  return `${espacioContador(tipoDoc)}_${serie}`
}

// ---------------------------------------------------------------------------------------------
// Pedidos (venta enviada a caja, todavía sin comprobante)
// ---------------------------------------------------------------------------------------------

/**
 * Contador **global** de pedidos — **LEGADO, ya no se escribe**.
 *
 * Lo usaban todos los pedidos hasta que se pasó a **un contador por caja** (`clavePedido`): aquel
 * documento único lo escribían las N cajas a la vez y era el último punto de contención compartido
 * (medido: a ~36 pedidos simultáneos empezaba a perder intentos por `ABORTED`). Se conserva porque
 * **los pedidos históricos conservan su código** (`PED-000123`) y no se reescriben.
 */
export const CLAVE_PEDIDO = 'pedido'

/** Largo mínimo del código de una caja (`C1`). */
export const CODIGO_CAJA_MIN = 2
/** Largo máximo del código de una caja (`BARRA`). */
export const CODIGO_CAJA_MAX = 5

/**
 * Forma canónica de un **código de caja**: mayúsculas, sin espacios y sin caracteres raros.
 *
 * 🔑 El código es **configurable** (Configuración → Cajas) porque es lo que lee una persona en voz
 * alta («el pedido PED-C1-000123»). Se normaliza siempre con esta función: nunca a mano.
 *
 * ⚠️ **No se recorta al largo máximo**: un código demasiado largo se **rechaza** (`formatoCodigoCajaValido`),
 * no se convierte en otro en silencio. Recortar «BARRACUDA» a «BARRA» guardaría un código que nadie
 * escribió y que chocaría con el de otra caja sin que el admin se entere.
 */
export function normalizarCodigoCaja(valor?: string | null): string {
  return String(valor ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

/** ¿El código (ya normalizado o no) sirve para numerar pedidos? */
export function formatoCodigoCajaValido(valor?: string | null): boolean {
  const codigo = normalizarCodigoCaja(valor)
  return codigo.length >= CODIGO_CAJA_MIN && codigo.length <= CODIGO_CAJA_MAX
}

/**
 * Id del documento de `tblContadores` que numera los pedidos **de una caja**.
 *
 * 🔑 **La clave se arma con el `cajaId`, no con el código configurable**: el `cajaId` es estable y no
 * se reutiliza, así que **renombrar el código de la caja no reinicia la secuencia** (si se armara con
 * el código, renombrarlo volvería a 000001 y en el mismo mes pisaría pedidos ya emitidos).
 *
 * Devuelve `''` si no hay caja: un contador sin dueño no existe (quien llama tiene que rechazar antes
 * con `revisionCajaPedido`, `lib/pedido-caja.ts`).
 */
export function clavePedido(cajaId?: string | null): string {
  const id = String(cajaId ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
  return id ? `pedido_${id}` : ''
}

/**
 * Código legible de un pedido: `PED-C1-000123` (`PED-` + código de la caja + 6 dígitos).
 *
 * ⚠️ **Este código ES el id del documento** en `tblDocumentos` (`{anioMes}_{codigo}`), así que tiene
 * que ser único **sin discusión**: dos cajas con el mismo número producirían el mismo id y un
 * `set()` pisaría el pedido de la otra **en silencio**. Por eso el código de la caja va adentro —
 * igual que la serie en `B001-000001`.
 *
 * ⚠️ **Devuelve `''` si el código de la caja está vacío o mal formado**: un id vacío no se usa nunca
 * como `docId`. El flujo lo impide antes (`revisionCajaPedido`).
 */
export function codigoPedido(codigoCaja: string | null | undefined, numero: number): string {
  const codigo = normalizarCodigoCaja(codigoCaja)
  if (!formatoCodigoCajaValido(codigo)) return ''
  const n = Math.max(0, Math.floor(Number(numero) || 0))
  return `PED-${codigo}-${String(n).padStart(6, '0')}`
}
