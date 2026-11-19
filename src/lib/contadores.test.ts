/**
 * Tests de las claves de contador (`lib/contadores.ts`).
 *
 * Runner nativo de Node: `npm test`.
 * ⚠️ Los imports entre módulos de `lib/` llevan extensión `.ts` explícita. Este módulo no
 * importa nada (ni el alias `@/`), que es justamente lo que lo hace testeable: `lib/series.ts`
 * sí importa `@/constants` y por eso **no** se puede cargar con el runner nativo.
 *
 * De dónde salen estos casos: las **ventas pendientes** (16/09/2026) numeraban con
 * `sunat_{serie}` para todo —incluida la Nota de Venta, que numera con `notaVenta_`— y
 * escribían el campo `contador`. Resultado real en producción: nació un contador
 * **`sunat_NV01` que arrancaba en 1** mientras las NV vivas iban por
 * `notaVenta_NV01 = 173` → la siguiente NV pendiente habría salido `NV01-000001`,
 * **repitiendo un número ya emitido**.
 *
 * Y del pedido con **código por caja**: `PED-C1-000123` — el código **ES el id del documento**, así
 * que dos cajas con el mismo número pisarían un pedido en silencio (ver `lib/pedido-caja.ts`).
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  CAMPO_CONTADOR,
  CLAVE_PEDIDO,
  claveContador,
  clavePedido,
  codigoPedido,
  espacioContador,
  formatoCodigoCajaValido,
  normalizarCodigoCaja,
} from './contadores.ts'

describe('claveContador — una nota de venta usa OTRO contador', () => {
  it('la NV numera con notaVenta_{serie}', () => {
    assert.equal(claveContador('NV', 'NV01'), 'notaVenta_NV01')
    assert.equal(claveContador('NV', 'BB02'), 'notaVenta_BB02')
  })

  it('boletas y facturas numeran con sunat_{serie}', () => {
    assert.equal(claveContador('BOLETA', 'B001'), 'sunat_B001')
    assert.equal(claveContador('FACTURA', 'F001'), 'sunat_F001')
  })

  it('las notas de crédito/débito comparten el contador de SUNAT', () => {
    assert.equal(claveContador('NC', 'BC01'), 'sunat_BC01')
    assert.equal(claveContador('ND', 'BD01'), 'sunat_BD01')
  })

  it('⚠️ regresión: la NV NUNCA cae en el contador de sunat', () => {
    assert.notEqual(claveContador('NV', 'NV01'), 'sunat_NV01', 'era el bug de las ventas pendientes')
    assert.notEqual(claveContador('NV', 'NV01'), claveContador('BOLETA', 'NV01'), 'espacios separados')
  })

  it('el espacio es solo dos valores: sunat o notaVenta', () => {
    assert.equal(espacioContador('NV'), 'notaVenta')
    assert.equal(espacioContador('BOLETA'), 'sunat')
    assert.equal(espacioContador('FACTURA'), 'sunat')
    assert.equal(espacioContador('NC'), 'sunat')
    assert.equal(espacioContador('ND'), 'sunat')
  })
})

describe('CAMPO_CONTADOR', () => {
  it('es el campo que lee y escribe TODO el sistema', () => {
    assert.equal(CAMPO_CONTADOR, 'ultimoCorrelativo')
  })

  it('⚠️ regresión: no es el campo que usaba el flujo de ventas pendientes', () => {
    assert.notEqual(CAMPO_CONTADOR, 'contador', 'aquel flujo creaba un contador paralelo que nadie más leía')
  })
})

describe('clavePedido — un contador por caja', () => {
  it('la clave se arma con el cajaId', () => {
    assert.equal(clavePedido('caja_1'), 'pedido_caja_1')
    assert.equal(clavePedido('Caja-2'), 'pedido_caja-2')
    assert.equal(clavePedido('  caja_1  '), 'pedido_caja_1', 'el id se normaliza')
  })

  it('🔑 dos cajas NUNCA comparten contador de pedidos', () => {
    assert.notEqual(clavePedido('caja_1'), clavePedido('caja_2'))
    // Era el defecto: un solo documento `pedido` escrito por las N cajas (y por eso los `ABORTED`).
    assert.notEqual(clavePedido('caja_1'), CLAVE_PEDIDO)
  })

  it('sin caja no hay clave (un contador sin dueño no existe)', () => {
    assert.equal(clavePedido(''), '')
    assert.equal(clavePedido(null), '')
    assert.equal(clavePedido(undefined), '')
    assert.equal(clavePedido('   '), '')
  })

  it('un cajaId raro no puede romper el id del documento de Firestore', () => {
    // `/` no es válido en un id de documento de Firestore.
    assert.ok(!clavePedido('caja/1').includes('/'))
    assert.equal(clavePedido('caja/1'), 'pedido_caja1')
  })
})

describe('código de pedido — PED-{caja}-000123', () => {
  it('el código es legible, lleva la caja y va a 6 dígitos', () => {
    assert.equal(codigoPedido('C1', 1), 'PED-C1-000001')
    assert.equal(codigoPedido('C1', 123), 'PED-C1-000123')
    assert.equal(codigoPedido('BARRA', 7), 'PED-BARRA-000007')
  })

  it('normaliza el código de la caja (minúsculas y espacios)', () => {
    assert.equal(codigoPedido('c1', 1), 'PED-C1-000001')
    assert.equal(codigoPedido(' c 1 ', 1), 'PED-C1-000001')
  })

  it('un valor raro no rompe el código', () => {
    assert.equal(codigoPedido('C1', 0), 'PED-C1-000000')
    assert.equal(codigoPedido('C1', -5), 'PED-C1-000000')
    assert.equal(codigoPedido('C1', 7.9), 'PED-C1-000007')
  })

  it('🔑 dos cajas con el MISMO número dan códigos DISTINTOS (no pisan el documento)', () => {
    // El código es el id del documento (`{anioMes}_{codigo}`): si dos cajas generaran el mismo,
    // un `set()` pisaría el pedido de la otra en silencio.
    assert.notEqual(codigoPedido('C1', 1), codigoPedido('C2', 1))
    assert.equal(codigoPedido('C1', 1), 'PED-C1-000001')
    assert.equal(codigoPedido('C2', 1), 'PED-C2-000001')
  })

  it('⚠️ sin código de caja NO hay código de pedido (nunca un id vacío)', () => {
    assert.equal(codigoPedido('', 1), '')
    assert.equal(codigoPedido(null, 1), '')
    assert.equal(codigoPedido('A', 1), '', 'un carácter no es un código')
  })

  it('⚠️ un pedido NUNCA se confunde con un comprobante numerado', () => {
    // Los comprobantes se arman como `{serie}-{correlativo}`; un pedido lleva su propio prefijo,
    // así que no puede chocar con una serie fiscal aunque se llamen parecido.
    assert.ok(!codigoPedido('C1', 1).includes('NV01-'))
    assert.notEqual(codigoPedido('C1', 123), `NV01-${String(123).padStart(6, '0')}`)
  })
})

describe('código de caja — forma', () => {
  it('normaliza a mayúsculas sin espacios ni símbolos', () => {
    assert.equal(normalizarCodigoCaja('c1'), 'C1')
    assert.equal(normalizarCodigoCaja(' C-1 '), 'C1')
    assert.equal(normalizarCodigoCaja('caja 1'), 'CAJA1')
    assert.equal(normalizarCodigoCaja(null), '')
  })

  it('⚠️ NO recorta el largo: un código largo se rechaza, no se convierte en otro', () => {
    // Recortar «BARRACUDA» a «BARRA» guardaría un código que nadie escribió.
    assert.equal(normalizarCodigoCaja('BARRACUDA'), 'BARRACUDA')
    assert.equal(formatoCodigoCajaValido('BARRACUDA'), false)
  })

  it('es válido de 2 a 5 caracteres', () => {
    assert.equal(formatoCodigoCajaValido('C1'), true)
    assert.equal(formatoCodigoCajaValido('C12'), true)
    assert.equal(formatoCodigoCajaValido('BARRA'), true)
    assert.equal(formatoCodigoCajaValido('BARRAS'), false, 'más de 5 no entra')
    assert.equal(formatoCodigoCajaValido('C'), false, 'un carácter es muy corto')
    assert.equal(formatoCodigoCajaValido(''), false)
    assert.equal(formatoCodigoCajaValido(null), false)
  })
})

describe('su contador vive en un espacio propio, fuera de los de comprobantes', () => {
  it('el contador global de pedidos (legado) no choca con las series fiscales', () => {
    assert.equal(CLAVE_PEDIDO, 'pedido')
    assert.notEqual(CLAVE_PEDIDO, claveContador('NV', 'NV01'))
    assert.notEqual(CLAVE_PEDIDO, claveContador('BOLETA', 'B001'))
    assert.notEqual(CLAVE_PEDIDO, claveContador('FACTURA', 'F001'))
  })

  it('el contador de una caja tampoco choca con las series fiscales', () => {
    assert.notEqual(clavePedido('caja_1'), claveContador('NV', 'NV01'))
    assert.notEqual(clavePedido('caja_1'), claveContador('BOLETA', 'B001'))
    assert.notEqual(clavePedido('caja_1'), CLAVE_PEDIDO)
  })
})
