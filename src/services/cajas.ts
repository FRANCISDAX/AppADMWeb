import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { COL } from '@/constants/colecciones'
import { db } from '@/lib/firebase'
import { formatoCodigoCajaValido, normalizarCodigoCaja } from '@/lib/contadores'
import { validarCodigosDeCaja } from '@/lib/pedido-caja'

export type Caja = {
  id?: string
  nombre: string
  activo: boolean
  /**
   * **Código de pedido** de esta caja (`C1`): es el prefijo de `PED-C1-000123`.
   *
   * 🔑 Configurable a propósito (Configuración → Cajas) y **obligatorio**: el código del pedido es el
   * **id del documento** en `tblDocumentos`, así que dos cajas con el mismo número pisarían un pedido
   * en silencio. Es **estable**: cambiarlo no reinicia la numeración (el contador se indexa por el
   * `cajaId`, ver `clavePedido`), pero los pedidos ya emitidos conservan el suyo.
   */
  codigoPedido?: string
  serieBoleta: string
  serieFactura: string
  seriePrefijo: string
  serieNC: string
  serieND: string
  serieNCB: string
  serieNDB: string
  createdAt?: string
  updatedAt?: string
}

export const CAJA_POR_DEFECTO: Caja = {
  nombre: '',
  activo: true,
  codigoPedido: '',
  serieBoleta: '',
  serieFactura: '',
  seriePrefijo: '',
  serieNC: '',
  serieND: '',
  serieNCB: '',
  serieNDB: '',
}

/**
 * Guarda una caja. **Valida el código de pedido antes de escribir** (la misma regla que la pantalla,
 * `lib/pedido-caja.ts`): el servicio no puede confiar en que la UI lo haya comprobado.
 *
 * Devuelve `error` con el motivo cuando no se puede guardar — la pantalla lo muestra al lado del
 * botón (un guardado bloqueado tiene que decir por qué).
 */
export async function guardarCaja(caja: Caja): Promise<{ success: boolean; id?: string; error?: string }> {
  try {
    if (!caja?.nombre?.trim()) return { success: false, error: 'La caja necesita un nombre.' }

    const codigoPedido = normalizarCodigoCaja(caja.codigoPedido)
    if (!formatoCodigoCajaValido(codigoPedido)) {
      return {
        success: false,
        error:
          'El código de pedido es obligatorio y tiene que ser de 2 a 5 letras o números (ej. C1): ' +
          'sin él no se pueden crear pedidos en esa caja.',
      }
    }

    const id = caja.id || caja.nombre.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_-]/g, '')
    // El choque se calcula sobre TODAS las cajas (también las inactivas y también contra sí misma
    // excluyéndose): reutilizar el código mezclaría las numeraciones.
    const otras = (await cargarCajas()).filter((c) => c.id !== id)
    const conflictos = validarCodigosDeCaja([{ ...caja, id, codigoPedido }, ...otras])
    const bloqueo = conflictos.find((c) => c.bloqueante && (c.motivo === 'duplicado' || c.cajaId === id))
    if (bloqueo && bloqueo.motivo === 'duplicado') return { success: false, error: bloqueo.mensaje }

    const data: Record<string, unknown> = {
      nombre: caja.nombre.trim(),
      activo: caja.activo !== false,
      codigoPedido,
      serieBoleta: caja.serieBoleta || '',
      serieFactura: caja.serieFactura || '',
      seriePrefijo: caja.seriePrefijo || '',
      serieNC: caja.serieNC || '',
      serieND: caja.serieND || '',
      serieNCB: caja.serieNCB || '',
      serieNDB: caja.serieNDB || '',
      createdAt: caja.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    await setDoc(doc(db, COL.CAJAS, id), data, { merge: true })
    return { success: true, id }
  } catch (e) {
    console.error('❌ Error guardando caja:', e)
    return { success: false, error: (e as Error).message }
  }
}

export async function eliminarCaja(id: string): Promise<boolean> {
  try {
    await deleteDoc(doc(db, COL.CAJAS, id))
    return true
  } catch (e) {
    console.error('❌ Error eliminando caja:', e)
    return false
  }
}

export async function cargarCajas(): Promise<Caja[]> {
  try {
    const snap = await getDocs(collection(db, COL.CAJAS))
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Caja))
  } catch (e) {
    console.error('❌ Error cargando cajas:', e)
    return []
  }
}
