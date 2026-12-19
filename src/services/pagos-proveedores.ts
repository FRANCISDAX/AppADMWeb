import { collection, doc, getDocs, query, where, type DocumentSnapshot } from 'firebase/firestore'
import { ejecutarTransaccion } from '@/services/transacciones'
import { COL } from '@/constants/colecciones'
import { db } from '@/lib/firebase'
import { bolsilloDe } from '@/lib/pagos'
import { pendienteDeCompra, type CompraConDeuda } from '@/lib/credito-proveedor'

export type PagoProveedor = {
  monto: number
  tipoPago: 'efectivo' | 'transferencia' | 'yape' | 'plin'
  fecha: string
  nota?: string
  /** Si el pago va contra una compra concreta (`tblCompras`), su id. Sin él baja el saldo global. */
  compraId?: string
}

/**
 * Registra un pago a un proveedor y actualiza su saldo.
 *
 * 🔑 **Dos formas, un solo camino**: con `compraId` el pago se aplica a **esa** compra (se guarda en
 * su `pagado` y en su lista de `pagos`, y se valida contra su saldo real — `pendienteDeCompra`); sin
 * `compraId` es un **pago a cuenta** que baja el saldo global del proveedor.
 *
 * ⚠️ **Dos defectos corregidos el 09/12/2026** (al agregar el crédito a proveedores):
 *  (a) leía el **turno después** de escribir el egreso —Firestore exige todas las lecturas antes de
 *      las escrituras—, así que pagar un proveedor «desde caja» podía abortar la transacción;
 *  (b) el gasto **siempre** se sumaba a `totalGastosEfectivo`, aunque se pagara por transferencia:
 *      **inflaba el gasto en efectivo del turno** y el arqueo mostraba un faltante que no existía
 *      (la regla de los bolsillos es `bolsilloDe`, `lib/pagos.ts`).
 */
export async function registrarPagoProveedor(
  proveedorId: string,
  pago: Omit<PagoProveedor, 'fecha'>,
  turnoId?: string | null,
): Promise<{ success: boolean; error?: string }> {
  if (pago.monto <= 0) return { success: false, error: 'El monto debe ser mayor a 0.' }
  if (!proveedorId.trim()) return { success: false, error: 'Proveedor inválido.' }

  try {
    await ejecutarTransaccion(db, async (tx) => {
      // ── FASE 1: TODAS las lecturas ANTES de cualquier escritura ──────────────────────────────
      const provRef = doc(db, COL.PROVEEDOR, proveedorId)
      const provSnap: DocumentSnapshot = await tx.get(provRef)
      if (!provSnap.exists()) throw new Error('Proveedor no encontrado.')
      const provData = provSnap.data() as Record<string, unknown>

      // La compra que se está pagando (si viene): se valida contra SU saldo, no contra el global.
      const compraRef = pago.compraId ? doc(db, COL.COMPRAS, pago.compraId) : null
      const compraSnap: DocumentSnapshot | null = compraRef ? await tx.get(compraRef) : null
      const compraData = (compraSnap?.exists() ? compraSnap.data() : null) as Record<string, unknown> | null
      if (compraRef && !compraData) throw new Error('La compra a pagar ya no existe.')
      if (compraData) {
        const pendiente = pendienteDeCompra(compraData as CompraConDeuda)
        if (pago.monto - pendiente > 0.01) {
          throw new Error(`El monto (S/ ${pago.monto.toFixed(2)}) supera lo que falta pagar de esa compra (S/ ${pendiente.toFixed(2)}).`)
        }
      }

      let turnoRef: ReturnType<typeof doc> | null = null
      let turnoSnap: DocumentSnapshot | null = null
      if (turnoId) {
        turnoRef = doc(db, COL.TURNOS, turnoId)
        turnoSnap = await tx.get(turnoRef)
      }

      // ── FASE 2: TODAS las escrituras ─────────────────────────────────────────────────────────
      const fecha = new Date().toISOString()
      const saldoActual = (provData.saldoPendiente as number) || 0
      const nuevoSaldo = Math.max(0, saldoActual - pago.monto)
      tx.update(provRef, { saldoPendiente: nuevoSaldo, updatedAt: fecha })

      // El pago queda también en la compra (su saldo y su historial de pagos).
      if (compraRef && compraData) {
        const nuevoPagado = (Number(compraData.pagado) || 0) + pago.monto
        const pagos = [
          ...(Array.isArray(compraData.pagos) ? (compraData.pagos as unknown[]) : []),
          { monto: pago.monto, tipoPago: pago.tipoPago, fecha, ...(pago.nota ? { nota: pago.nota } : {}) },
        ]
        tx.update(compraRef, { pagado: nuevoPagado, pagos, updatedAt: fecha })
      }

      // El pago se registra como movimiento de egreso.
      const pagoRef = doc(collection(db, COL.EGRESOS))
      tx.set(pagoRef, {
        descripcion: `Pago a proveedor: ${provData.nombre || proveedorId}`,
        categoria: 'pago_proveedor',
        monto: pago.monto,
        tipoPago: pago.tipoPago,
        proveedorId,
        proveedorNombre: provData.nombre || '',
        nota: pago.nota || '',
        ...(pago.compraId ? { compraId: pago.compraId } : {}),
        fecha,
        usuario: 'sistema',
      })

      // Si se paga desde caja, sale de los gastos del turno — y del bolsillo que corresponde.
      if (turnoId && turnoRef && turnoSnap && turnoSnap.exists()) {
        const td = turnoSnap.data() as Record<string, unknown>
        const gastoDoc = {
          descripcion: `Pago a proveedor: ${provData.nombre || proveedorId}`,
          categoria: 'pago_proveedor',
          monto: pago.monto,
          tipoPago: 'caja',
          fecha,
          proveedorId,
        }
        const nuevosGastos = [...((td.gastosDelTurno as unknown[]) || []), gastoDoc]
        const esEfectivo = bolsilloDe(pago.tipoPago) === 'efectivo'
        tx.update(turnoRef, {
          gastosDelTurno: nuevosGastos,
          totalGastos: ((td.totalGastos as number) || 0) + pago.monto,
          ...(esEfectivo
            ? { totalGastosEfectivo: ((td.totalGastosEfectivo as number) || 0) + pago.monto }
            : { totalGastosTransferencia: ((td.totalGastosTransferencia as number) || 0) + pago.monto }),
        })
      }
    })
    return { success: true }
  } catch (e) {
    console.error('❌ Error registrando pago a proveedor:', e)
    return { success: false, error: (e as Error).message }
  }
}

// Obtiene el historial de pagos a un proveedor (desde tblEgresos).
export async function obtenerPagosProveedor(proveedorId: string): Promise<PagoProveedor[]> {
  try {
    const q = query(collection(db, COL.EGRESOS), where('proveedorId', '==', proveedorId), where('categoria', '==', 'pago_proveedor'))
    const snap = await getDocs(q)
    return snap.docs.map((d) => {
      const data = d.data()
      return {
        monto: data.monto || 0,
        tipoPago: data.tipoPago || 'efectivo',
        fecha: data.fecha || '',
        nota: data.nota || '',
        ...(data.compraId ? { compraId: String(data.compraId) } : {}),
      }
    }).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
  } catch {
    return []
  }
}
