/**
 * Tests de la regla de permisos efectivos (`constants/permisos.ts` → `permisoEfectivo` /
 * `esVendedorDePedidos`).
 *
 * Runner nativo de Node: `npm test`.
 *
 * 🔑 **Qué protegen**: `permisoEfectivo` es el espejo en el cliente de `puede()` en
 * `firestore.rules` — «el permiso explícito manda y, si la clave no está guardada, vale el default
 * del rol». Estaba escrita a mano en tres lugares; ahora la usan el contexto (`context/permisos.tsx`),
 * la ficha de usuario y la alerta de «vendedores sin caja». Si esta función cambia y las reglas no
 * (o al revés), la pantalla ofrece cosas que el servidor rechaza.
 *
 * 🔑 **Y `esVendedorDePedidos`** decide a quién se le exige caja: `enviarACaja` sí y `cobrarVenta` no.
 * Es la misma cuenta que usa el PDV para el botón «Enviar a caja», así que un cajero que además vende
 * —o un ADMIN, que tiene los dos permisos— **no** entra acá.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { esVendedorDePedidos, permisoEfectivo, permisosPorRol } from '../constants/permisos.ts'

describe('permisoEfectivo — el explícito manda, si no el default del rol', () => {
  it('un `true` guardado gana sobre el default del rol', () => {
    assert.equal(permisoEfectivo({ inventario: true }, 'VENDEDOR', 'inventario'), true)
  })

  it('un `false` guardado gana sobre el default del rol (es quitar el permiso a alguien)', () => {
    // El VENDEDOR lo tiene por rol; el admin se lo apagó a esta persona y manda eso.
    assert.equal(permisosPorRol('VENDEDOR').enviarACaja, true)
    assert.equal(permisoEfectivo({ enviarACaja: false }, 'VENDEDOR', 'enviarACaja'), false)
  })

  it('si la clave NO está guardada, vale el default del rol (una ficha vieja no rompe)', () => {
    assert.equal(permisoEfectivo({}, 'CAJERO', 'cobrarVenta'), true)
    assert.equal(permisoEfectivo({}, 'VENDEDOR', 'enviarACaja'), true)
    assert.equal(permisoEfectivo({}, 'VENDEDOR', 'inventario'), false)
    assert.equal(permisoEfectivo(undefined, 'CAJERO', 'cobrarVenta'), true)
    assert.equal(permisoEfectivo(null, 'CAJERO', 'cobrarVenta'), true)
  })

  it('un rol desconocido cae al default de CAJERO (nunca a «todo permitido»)', () => {
    assert.equal(permisoEfectivo({}, 'PERSONALIZADO', 'cobrarVenta'), true)
    // `configuracion` no lo tiene ni el CAJERO ni un rol inventado ⇒ false, no un colador.
    assert.equal(permisoEfectivo({}, 'ROL_QUE_NO_EXISTE', 'configuracion'), false)
    assert.equal(permisoEfectivo({}, null, 'usuarios'), false)
  })

  it('un permiso nuevo (que no está en ningún rol) es false salvo que se guarde explícito', () => {
    assert.equal(permisoEfectivo({}, 'ADMIN', 'permisoQueTodaviaNoExiste'), false)
    assert.equal(permisoEfectivo({ permisoQueTodaviaNoExiste: true }, 'ADMIN', 'permisoQueTodaviaNoExiste'), true)
  })
})

describe('esVendedorDePedidos — a quién se le exige caja', () => {
  it('el VENDEDOR sí (manda a caja y no cobra)', () => {
    assert.equal(esVendedorDePedidos({}, 'VENDEDOR'), true)
  })

  it('⚠️ el CAJERO que además vende NO (cobra en el mostrador)', () => {
    assert.equal(esVendedorDePedidos({}, 'CAJERO'), false)
    assert.equal(esVendedorDePedidos({ enviarACaja: true }, 'CAJERO'), false)
  })

  it('ADMIN y GERENTE no: tienen los dos permisos', () => {
    assert.equal(esVendedorDePedidos({}, 'ADMIN'), false)
    assert.equal(esVendedorDePedidos({}, 'GERENTE'), false)
  })

  it('ALMACEN no manda nada a caja', () => {
    assert.equal(esVendedorDePedidos({}, 'ALMACEN'), false)
  })

  it('un permiso explícito puede convertir a un CAJERO en vendedor de pedidos…', () => {
    assert.equal(esVendedorDePedidos({ enviarACaja: true, cobrarVenta: false }, 'CAJERO'), true)
  })

  it('…y puede apagarle el envío a caja a un VENDEDOR', () => {
    assert.equal(esVendedorDePedidos({ enviarACaja: false }, 'VENDEDOR'), false)
  })
})
