/**
 * **¿Puede esta caja numerar un pedido?** — módulo puro (sin Firebase ni React, testeable con el
 * runner nativo de Node).
 *
 * 🔑 **Por qué existe**: un pedido **siempre** lleva el código de su caja (`PED-C1-000123`), porque ese
 * código es el **id del documento** en `tblDocumentos`. Sin caja no hay prefijo ⇒ no hay código único ⇒
 * dos cajas podrían generar el mismo id y un `set()` **pisaría un pedido en silencio**. Decisión del
 * usuario (sesión actual): **un pedido sin caja no existe** — se **bloquea**, no se avisa.
 *
 * 🔑 **Una regla, tres capas** (la misma función, nunca una reinterpretación por pantalla):
 *   1. **Servicio** (`crearVentaPendiente`) — la autoridad: rechaza el alta.
 *   2. **PDV** — aviso **temprano** (antes de armar el carrito) y el motivo junto al botón.
 *   3. **Configuración → Cajas** — `validarCodigosDeCaja` impide dejar una caja sin código.
 *
 * ⚠️ **A quién se le avisa antes**: solo a quien **manda a caja** (`esVendedor` en el PDV, que es
 * `enviarACaja && !cobrarVenta`, **por permisos y no por rol**). Un cajero que además vende cobra en el
 * mostrador y nunca crea pedidos ⇒ no se le molesta con un aviso que no le toca. El **bloqueo** del
 * servicio, en cambio, vale para cualquiera que intente crear un pedido.
 */
import { clavePedido, formatoCodigoCajaValido, normalizarCodigoCaja } from './contadores.ts'

/** Lo mínimo que se necesita de una caja (`tblCajas/{id}`): no hace falta el documento entero. */
export type CajaDelPedido = {
  id?: string
  nombre?: string
  /** Código corto y estable que va en el pedido (`C1`). Configurable en Configuración → Cajas. */
  codigoPedido?: string
  activo?: boolean
}

export type MotivoCajaPedido = 'sin-caja' | 'caja-inexistente' | 'caja-sin-codigo' | 'caja-codigo-invalido'

export type RevisionCajaPedido = {
  /** `true` = **no se puede** crear el pedido. */
  bloquea: boolean
  motivo: MotivoCajaPedido | null
  /** Qué ve la persona (sin inglés ni códigos crudos). `''` cuando no hay nada que decir. */
  mensaje: string
  /** Código normalizado de la caja (`''` si no se puede usar). */
  codigo: string
  /** Clave del contador de esa caja (`''` si no hay caja). */
  clave: string
}

const NOMBRE_CAJA = 'la caja'

/**
 * **El permiso de numerar un pedido**: caja asignada, caja que existe y código válido.
 *
 * @param cajaId `cajaId` de la ficha del usuario (`tblUsuarios/{uid}.cajaId`), `null`/`''` si no tiene.
 * @param caja El documento `tblCajas/{cajaId}` — `null` si no se pudo leer o ya no existe.
 */
export function revisionCajaPedido({
  cajaId,
  caja,
}: {
  cajaId?: string | null
  caja?: CajaDelPedido | null
}): RevisionCajaPedido {
  const id = String(cajaId ?? '').trim()
  if (!id) {
    return {
      bloquea: true,
      motivo: 'sin-caja',
      mensaje:
        'Tu usuario no tiene caja asignada, y un pedido siempre lleva el código de su caja. ' +
        'Pedile al administrador que te asigne una en Usuarios → Editar → Caja.',
      codigo: '',
      clave: '',
    }
  }

  if (!caja) {
    return {
      bloquea: true,
      motivo: 'caja-inexistente',
      mensaje:
        'La caja asignada a tu usuario ya no existe (puede haber sido eliminada). ' +
        'Pedile al administrador que te asigne una caja en Usuarios → Editar → Caja.',
      codigo: '',
      clave: clavePedido(id),
    }
  }

  const nombre = String(caja.nombre ?? '').trim() || NOMBRE_CAJA
  const codigo = normalizarCodigoCaja(caja.codigoPedido)

  if (!codigo) {
    return {
      bloquea: true,
      motivo: 'caja-sin-codigo',
      mensaje: `La caja «${nombre}» no tiene código de pedido. Cargalo en Configuración → Cajas.`,
      codigo: '',
      clave: clavePedido(id),
    }
  }

  if (!formatoCodigoCajaValido(codigo)) {
    return {
      bloquea: true,
      motivo: 'caja-codigo-invalido',
      mensaje:
        `El código de pedido de la caja «${nombre}» no es válido: tiene que ser de 2 a 5 letras o números ` +
        '(por ejemplo C1). Corregilo en Configuración → Cajas.',
      codigo: '',
      clave: clavePedido(id),
    }
  }

  return { bloquea: false, motivo: null, mensaje: '', codigo, clave: clavePedido(id) }
}

/**
 * ¿Hay que **avisarle antes** a esta persona? Solo al que manda a caja (el vendedor).
 *
 * ⚠️ Es una decisión de producto, no un detalle de UI: al cajero que además vende **no** se le avisa,
 * porque cobra en el mostrador y el aviso le aparecería sin poder hacer nada al respecto.
 */
export function debeAvisarCajaVendedor({
  esVendedor,
  revision,
}: {
  esVendedor: boolean
  revision: RevisionCajaPedido
}): boolean {
  return Boolean(esVendedor) && revision.bloquea
}

// ---------------------------------------------------------------------------------------------
// Configuración → Cajas: que ninguna caja quede sin código usable
// ---------------------------------------------------------------------------------------------

export type MotivoCodigoCaja = 'vacio' | 'formato' | 'duplicado'

export type ConflictoCodigoCaja = {
  cajaId: string
  nombre: string
  codigo: string
  motivo: MotivoCodigoCaja
  /** Todos son bloqueantes: con un código vacío o repetido no se pueden crear pedidos. */
  bloqueante: boolean
  mensaje: string
}

/**
 * Los problemas de los códigos de pedido de las cajas, para **bloquear el guardado con el motivo a la
 * vista** (igual que `erroresSeries` con las series).
 *
 * Reglas (decisión del usuario): el código es **obligatorio**, de 2 a 4 caracteres y **único** —
 * también contra cajas **inactivas**, porque sus pedidos siguen en la base y reutilizar el código
 * mezclaría numeraciones.
 *
 * ⚠️ Límite conocido y deliberado: una caja **eliminada** deja de estar en la lista, así que este
 * chequeo no puede verla. La protección de fondo es que el contador se indexa por `cajaId` (renombrar
 * el código no reinicia la secuencia, ver `clavePedido`); **no reutilizar** el código de una caja
 * eliminada durante el mismo mes es una decisión de operación que se avisa en la pantalla.
 */
export function validarCodigosDeCaja(cajas: readonly CajaDelPedido[]): ConflictoCodigoCaja[] {
  const conflictos: ConflictoCodigoCaja[] = []
  const porCodigo = new Map<string, CajaDelPedido[]>()

  for (const caja of cajas) {
    const cajaId = String(caja.id ?? '')
    const nombre = String(caja.nombre ?? '').trim() || NOMBRE_CAJA
    const codigo = normalizarCodigoCaja(caja.codigoPedido)

    if (!codigo) {
      conflictos.push({
        cajaId,
        nombre,
        codigo: '',
        motivo: 'vacio',
        bloqueante: true,
        mensaje: `La caja «${nombre}» no tiene código de pedido: sin él no se pueden crear pedidos.`,
      })
      continue
    }

    if (!formatoCodigoCajaValido(codigo)) {
      conflictos.push({
        cajaId,
        nombre,
        codigo,
        motivo: 'formato',
        bloqueante: true,
        mensaje: `El código «${codigo}» de la caja «${nombre}» tiene que ser de 2 a 5 letras o números (ej. C1).`,
      })
    }

    const lista = porCodigo.get(codigo)
    if (lista) lista.push(caja)
    else porCodigo.set(codigo, [caja])
  }

  for (const [codigo, lista] of porCodigo) {
    if (lista.length < 2) continue
    const nombres = lista.map((c) => String(c.nombre ?? '').trim() || NOMBRE_CAJA)
    for (const caja of lista) {
      conflictos.push({
        cajaId: String(caja.id ?? ''),
        nombre: String(caja.nombre ?? '').trim() || NOMBRE_CAJA,
        codigo,
        motivo: 'duplicado',
        bloqueante: true,
        mensaje: `El código «${codigo}» lo usan ${nombres.join(' y ')}: los pedidos de las dos cajas se pisarían.`,
      })
    }
  }

  return conflictos
}

/** Cuántas cajas están sin código usable (para el aviso de la pantalla). */
export function cajasSinCodigoDePedido(cajas: readonly CajaDelPedido[]): CajaDelPedido[] {
  return cajas.filter((c) => !formatoCodigoCajaValido(c.codigoPedido))
}
