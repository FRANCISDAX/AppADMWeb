/**
 * **Cuentas por pagar a proveedores** — módulo puro (sin Firebase, sin React).
 *
 * Es el espejo de `lib/credito.ts` (que es la deuda de los CLIENTES): acá la deuda es **nuestra**
 * con el proveedor. La regla es una sola y la usan el alta de la compra, la ficha del proveedor,
 * el pago y el reporte **Reportes → Por pagar**; si cada uno restara por su cuenta, el saldo y la
 * lista podrían no coincidir (fue exactamente el bug de clientes del 09/12/2026).
 *
 * ⚠️ **La antigüedad** (`diasDesde`) NO se duplica: vive en `lib/credito.ts` y se usa la misma.
 */

import { redondear2 } from './dinero.ts'

/** Forma mínima de una compra a crédito (`tblCompras`) para saber cuánto se debe. */
export type CompraConDeuda = { formaPago?: string; total?: number; pagado?: number }

/** La única forma de pago que deja deuda: la compra «por pagar». */
export const FORMA_PAGO_CREDITO = 'credito'

/** ¿La compra se hizo por pagar? (`tblCompras` guarda solo esas; el campo lo dice igual). */
export function esCompraACredito(compra?: CompraConDeuda | null): boolean {
  return compra?.formaPago === FORMA_PAGO_CREDITO
}

/**
 * 🔑 **Lo que falta pagar de una compra** — la regla ÚNICA del saldo con el proveedor.
 *
 * - no es una compra a crédito ⇒ 0;
 * - pagado de más (error de carga) ⇒ 0, nunca negativo;
 * - total inválido ⇒ 0.
 *
 * No hay estado `anulada` porque una compra **no se anula** desde el app (si hubiera que revertir
 * una, se hace con un ajuste de inventario y un egreso, no borrando la deuda).
 */
export function pendienteDeCompra(compra?: CompraConDeuda | null): number {
  if (!esCompraACredito(compra)) return 0
  const total = redondear2(Math.max(0, Number(compra?.total) || 0))
  const pagado = redondear2(Math.max(0, Number(compra?.pagado) || 0))
  return redondear2(Math.max(0, total - pagado))
}

/** ¿La compra deja algo por pagar? (0,01 ya es deuda: se compara contra el valor redondeado) */
export function esCompraConSaldo(compra?: CompraConDeuda | null): boolean {
  return pendienteDeCompra(compra) > 0
}

/** El saldo con el proveedor: la suma de lo pendiente de todas sus compras por pagar. */
export function saldoDeCompras(compras: readonly (CompraConDeuda | null | undefined)[] | null | undefined): number {
  let saldo = 0
  for (const c of compras ?? []) saldo += pendienteDeCompra(c)
  return redondear2(saldo)
}
