/**
 * Regla de crédito de clientes — **módulo puro** (sin Firebase, sin React).
 *
 * Es la **única** definición de cuándo se puede vender a crédito: la usan el PDV
 * (para bloquear y para mostrar el disponible) y los tests. Si mañana cambia la
 * política (por ejemplo, permitir exceder con autorización), se cambia acá y
 * cambia en todos lados.
 */

import { redondear2 } from './dinero.ts'

/** Límite `0` significa **sin límite configurado** (no "no puede comprar"). */
export const SIN_LIMITE = 0

/** Tolerancia para no bloquear por céntimos de redondeo. */
const TOLERANCIA = 0.01

export type EstadoCredito = {
  /** El cliente existe en `tblClientes`. */
  existe: boolean
  /** `creditoActivo` en la ficha del cliente. */
  activo: boolean
  /** Tope de deuda. `0` = sin límite. */
  limite: number
  /** Lo que ya debe (suma de pendientes de sus ventas a crédito). */
  saldo: number
}

export type EvaluacionCredito = {
  permitido: boolean
  /** Mensaje listo para mostrar cuando NO se permite. */
  motivo?: string
  /** Saldo si se concreta la venta. */
  saldoDespues: number
  /** Cuánto se pasa del límite (0 si entra). */
  excedente: number
  /** Cuánto le queda disponible hoy (`Infinity` si no tiene límite). */
  disponible: number
}

// El redondeo de dinero vive en `dinero.ts` (lo comparten crédito y pagos).
export { redondear2 } from './dinero.ts'

// ─────────────────────────────────────────────────────────────────────────────────────────────
// **La DEUDA de un documento** — una sola definición para los tres lugares que la muestran.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Estado del documento que borra la deuda: una venta anulada ya no se debe. */
export const ESTADO_ANULADA = 'anulada'

/** Lo mínimo que hace falta de una venta para saber si deja deuda. */
export type VentaConDeuda = { tipoPago?: string; total?: number; cobrado?: number }

/** ¿La venta se hizo a crédito? El medio de pago manda: un cobro posterior no lo cambia. */
export function esVentaACredito(venta?: VentaConDeuda | null): boolean {
  return venta?.tipoPago === 'credito'
}

/**
 * 🔑 **Lo que falta cobrar de un documento** — la regla ÚNICA del saldo.
 *
 * La usan los tres lugares que muestran deuda: el saldo del cliente (`calcularSaldoCredito`), la
 * tarjeta «Cuentas por Cobrar» de su ficha y el reporte **Reportes → Créditos**. Antes cada uno
 * tenía su propia copia (`venta.tipoPago === 'credito'` + `total - cobrado`), y por eso la lista y
 * el total podían no coincidir.
 *
 * Reglas, en orden:
 * - **no es a crédito** ⇒ 0 (el resto de los medios cobra en el acto);
 * - **documento `anulada`** ⇒ 0 (se devolvió la mercadería y la plata nunca entró; sin esta regla
 *   una nota de venta a crédito anulada quedaba como deuda para siempre, porque la anulación no
 *   toca `cobrado`);
 * - **cobrado de más** ⇒ 0, nunca negativo (eso se corrige con `corregirCobrosExcedidos`, no
 *   restando deuda de otra venta).
 */
export function pendienteDeVenta(venta?: VentaConDeuda | null, estadoDoc?: string | null): number {
  if (!esVentaACredito(venta)) return 0
  if (String(estadoDoc ?? '') === ESTADO_ANULADA) return 0
  const total = redondear2(Math.max(0, Number(venta?.total) || 0))
  const cobrado = redondear2(Math.max(0, Number(venta?.cobrado) || 0))
  return redondear2(Math.max(0, total - cobrado))
}

/** ¿El documento deja algo por cobrar? (0,01 ya es deuda: se compara contra el valor redondeado) */
export function esCreditoConSaldo(venta?: VentaConDeuda | null, estadoDoc?: string | null): boolean {
  return pendienteDeVenta(venta, estadoDoc) > 0
}

/** El saldo de un cliente: la suma de lo pendiente de todos sus documentos. */
export function saldoDeCreditos(docs: readonly { venta?: VentaConDeuda | null; estado?: string | null }[] | null | undefined): number {
  let saldo = 0
  for (const d of docs ?? []) saldo += pendienteDeVenta(d?.venta, d?.estado)
  return redondear2(saldo)
}

/**
 * Antigüedad de una deuda en días. `ahoraMs` lo pasa quien llama (el reloj se toma **una vez**, al
 * cargar; así la pantalla no depende de la hora del render y la función es pura y testeable).
 * Devuelve 0 si la fecha falta, es inválida o está en el futuro.
 */
export function diasDesde(fecha?: string | null, ahoraMs: number = 0): number {
  const t = new Date(String(fecha ?? '')).getTime()
  if (!Number.isFinite(t) || !Number.isFinite(ahoraMs) || ahoraMs <= t) return 0
  return Math.floor((ahoraMs - t) / 86_400_000)
}

/** Disponible del cliente: `Infinity` sin límite configurado, `0` si ya se pasó. */
export function disponibleDe(estado: EstadoCredito): number {
  if (estado.limite <= SIN_LIMITE) return Infinity
  return Math.max(0, redondear2(estado.limite - estado.saldo))
}

/**
 * ¿Se puede vender `total` a crédito a un cliente con este estado?
 * El motivo viene redactado para mostrarlo tal cual en un aviso.
 */
export function evaluarVentaCredito({ total, estado }: { total: number; estado: EstadoCredito }): EvaluacionCredito {
  const venta = redondear2(Math.max(0, Number(total) || 0))
  const saldoDespues = redondear2(estado.saldo + venta)
  const disponible = disponibleDe(estado)

  if (!estado.existe) {
    return { permitido: false, motivo: 'El cliente no está registrado. Cárgalo en Clientes para venderle a crédito.', saldoDespues, excedente: 0, disponible }
  }
  if (!estado.activo) {
    return { permitido: false, motivo: 'El cliente no tiene crédito activo. Actívalo en su ficha para venderle a crédito.', saldoDespues, excedente: 0, disponible }
  }
  if (estado.limite <= SIN_LIMITE) {
    // Sin límite configurado: se permite (es el valor por defecto de las fichas).
    return { permitido: true, saldoDespues, excedente: 0, disponible }
  }

  const excedente = redondear2(saldoDespues - estado.limite)
  if (excedente > TOLERANCIA) {
    return {
      permitido: false,
      motivo: `Supera el límite de crédito: debe S/ ${estado.saldo.toFixed(2)} y su límite es S/ ${estado.limite.toFixed(2)}. Esta venta lo dejaría en S/ ${saldoDespues.toFixed(2)} (se pasa por S/ ${excedente.toFixed(2)}).`,
      saldoDespues,
      excedente,
      disponible,
    }
  }
  return { permitido: true, saldoDespues, excedente: 0, disponible }
}
