/**
 * Tests de la regla «¿puede esta caja numerar un pedido?» (`lib/pedido-caja.ts`).
 *
 * Runner nativo de Node: `npm test`.
 *
 * De dónde salen estos casos (decisión del usuario, sesión actual): **un pedido sin caja no existe**.
 * Antes, un vendedor sin caja creaba el pedido igual: se guardaba con `cajaId: ''` y el número salía
 * de un contador **global** compartido por todas las cajas (el último punto de contención del
 * sistema). Ahora el código del pedido lleva la caja —`PED-C1-000123`— y ese código **es el id del
 * documento**, así que sin caja no hay prefijo y dos cajas podrían pisarse un pedido con un `set()`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  cajasSinCodigoDePedido,
  debeAvisarCajaVendedor,
  revisionCajaPedido,
  validarCodigosDeCaja,
  type CajaDelPedido,
} from './pedido-caja.ts'

const CAJA_OK: CajaDelPedido = { id: 'caja_1', nombre: 'Caja 1', codigoPedido: 'C1', activo: true }

describe('revisionCajaPedido — sin caja no hay pedido', () => {
  it('un usuario sin caja no puede crear un pedido', () => {
    const r = revisionCajaPedido({ cajaId: null, caja: null })
    assert.equal(r.bloquea, true)
    assert.equal(r.motivo, 'sin-caja')
    assert.equal(r.clave, '')
    assert.match(r.mensaje, /no tiene caja asignada/i)
    assert.match(r.mensaje, /Usuarios/, 'el mensaje dice qué hacer, no solo qué falla')
  })

  it('`cajaId` vacío o con espacios es lo mismo que no tener caja', () => {
    for (const cajaId of ['', '   ', undefined, null]) {
      assert.equal(revisionCajaPedido({ cajaId, caja: CAJA_OK }).motivo, 'sin-caja')
    }
  })

  it('con caja asignada pero el documento borrado, también se bloquea', () => {
    const r = revisionCajaPedido({ cajaId: 'caja_1', caja: null })
    assert.equal(r.bloquea, true)
    assert.equal(r.motivo, 'caja-inexistente')
    assert.match(r.mensaje, /ya no existe/i)
    assert.equal(r.clave, 'pedido_caja_1', 'la clave del contador sí se puede calcular')
  })
})

describe('revisionCajaPedido — el código de la caja', () => {
  it('una caja sin código bloquea (es el caso del día del despliegue)', () => {
    const r = revisionCajaPedido({ cajaId: 'caja_1', caja: { ...CAJA_OK, codigoPedido: '' } })
    assert.equal(r.bloquea, true)
    assert.equal(r.motivo, 'caja-sin-codigo')
    assert.match(r.mensaje, /Caja 1/)
    assert.match(r.mensaje, /Configuración → Cajas/)
  })

  it('un código de un solo carácter bloquea y lo explica', () => {
    const r = revisionCajaPedido({ cajaId: 'caja_1', caja: { ...CAJA_OK, codigoPedido: 'C' } })
    assert.equal(r.bloquea, true)
    assert.equal(r.motivo, 'caja-codigo-invalido')
    assert.match(r.mensaje, /2 a 5/)
  })

  it('una caja completa no bloquea y deja el código normalizado', () => {
    const r = revisionCajaPedido({ cajaId: 'caja_1', caja: { ...CAJA_OK, codigoPedido: ' c1 ' } })
    assert.equal(r.bloquea, false)
    assert.equal(r.motivo, null)
    assert.equal(r.mensaje, '')
    assert.equal(r.codigo, 'C1')
    assert.equal(r.clave, 'pedido_caja_1')
  })

  it('el nombre de la caja en el mensaje no inventa nada si falta', () => {
    const r = revisionCajaPedido({ cajaId: 'caja_1', caja: { id: 'caja_1' } })
    assert.match(r.mensaje, /la caja/i)
    assert.equal(r.bloquea, true)
  })

  it('🔑 la clave del contador NO depende del código configurable', () => {
    // Renombrar el código de la caja no puede reiniciar la numeración: la clave sale del `cajaId`.
    const antes = revisionCajaPedido({ cajaId: 'caja_1', caja: { ...CAJA_OK, codigoPedido: 'C1' } })
    const despues = revisionCajaPedido({ cajaId: 'caja_1', caja: { ...CAJA_OK, codigoPedido: 'KP' } })
    assert.equal(antes.clave, despues.clave)
    assert.notEqual(antes.codigo, despues.codigo, 'el código visible sí cambia')
  })
})

describe('debeAvisarCajaVendedor — a quién se le avisa ANTES', () => {
  it('al vendedor sí (manda a caja y no cobra)', () => {
    const revision = revisionCajaPedido({ cajaId: null, caja: null })
    assert.equal(debeAvisarCajaVendedor({ esVendedor: true, revision }), true)
  })

  it('⚠️ al cajero que además vende NO (cobra en el mostrador, el aviso no le toca)', () => {
    // `esVendedor` en el PDV es `enviarACaja && !cobrarVenta`, por PERMISOS y no por rol.
    const revision = revisionCajaPedido({ cajaId: null, caja: null })
    assert.equal(debeAvisarCajaVendedor({ esVendedor: false, revision }), false)
  })

  it('con la caja en orden no se avisa a nadie', () => {
    const revision = revisionCajaPedido({ cajaId: 'caja_1', caja: CAJA_OK })
    assert.equal(debeAvisarCajaVendedor({ esVendedor: true, revision }), false)
  })
})

describe('validarCodigosDeCaja — Configuración → Cajas', () => {
  it('una caja sin código es un conflicto bloqueante', () => {
    const c = validarCodigosDeCaja([{ id: 'caja_1', nombre: 'Caja 1' }])
    assert.equal(c.length, 1)
    assert.equal(c[0].motivo, 'vacio')
    assert.equal(c[0].bloqueante, true)
    assert.match(c[0].mensaje, /no se pueden crear pedidos/i)
  })

  it('un código mal formado se bloquea', () => {
    const c = validarCodigosDeCaja([{ id: 'caja_1', nombre: 'Caja 1', codigoPedido: 'C' }])
    assert.equal(c[0].motivo, 'formato')
    assert.equal(c[0].bloqueante, true)
  })

  it('🔑 dos cajas con el MISMO código se bloquean (los pedidos se pisarían)', () => {
    const c = validarCodigosDeCaja([
      { id: 'caja_1', nombre: 'Caja 1', codigoPedido: 'C1' },
      { id: 'caja_2', nombre: 'Caja 2', codigoPedido: 'c1' }, // el mismo, con minúscula
    ])
    const duplicados = c.filter((x) => x.motivo === 'duplicado')
    assert.equal(duplicados.length, 2, 'se avisa para las dos cajas')
    assert.match(duplicados[0].mensaje, /se pisarían/)
    assert.equal(duplicados[0].bloqueante, true)
  })

  it('el choque también cuenta contra una caja INACTIVA (no se reutiliza el código)', () => {
    const c = validarCodigosDeCaja([
      { id: 'caja_1', nombre: 'Caja 1', codigoPedido: 'C1', activo: true },
      { id: 'caja_vieja', nombre: 'Caja Vieja', codigoPedido: 'C1', activo: false },
    ])
    assert.equal(c.filter((x) => x.motivo === 'duplicado').length, 2)
  })

  it('dos cajas con códigos distintos no generan ningún conflicto', () => {
    const c = validarCodigosDeCaja([
      { id: 'caja_1', nombre: 'Caja 1', codigoPedido: 'C1' },
      { id: 'caja_2', nombre: 'Caja 2', codigoPedido: 'C2' },
    ])
    assert.deepEqual(c, [])
  })

  it('sin cajas no hay conflictos', () => {
    assert.deepEqual(validarCodigosDeCaja([]), [])
  })

  it('un código válido de 5 caracteres pasa', () => {
    assert.deepEqual(validarCodigosDeCaja([{ id: 'c', nombre: 'Barra', codigoPedido: 'BARRA' }]), [])
  })

  it('un código demasiado largo se bloquea (no se recorta solo)', () => {
    const c = validarCodigosDeCaja([{ id: 'c', nombre: 'Barra', codigoPedido: 'BARRACUDA' }])
    assert.equal(c[0].motivo, 'formato')
    assert.equal(c[0].bloqueante, true)
  })
})

describe('cajasSinCodigoDePedido', () => {
  it('devuelve solo las que no pueden numerar', () => {
    const cajas: CajaDelPedido[] = [
      { id: 'caja_1', nombre: 'Caja 1', codigoPedido: 'C1' },
      { id: 'caja_2', nombre: 'Caja 2', codigoPedido: '' },
      { id: 'caja_3', nombre: 'Caja 3', codigoPedido: 'X' },
    ]
    assert.deepEqual(cajasSinCodigoDePedido(cajas).map((c) => c.id), ['caja_2', 'caja_3'])
  })
})
