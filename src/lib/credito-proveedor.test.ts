/**
 * **Cuentas por pagar a proveedores** (`lib/credito-proveedor.ts`) — espejo de `lib/credito.ts`.
 *
 * La regla es una sola y la usan el alta de la compra, la ficha del proveedor, el pago y el
 * reporte **Reportes → Por pagar**. Acá se fija el comportamiento y se guarda el código para que
 * nadie vuelva a restar la deuda a mano (fue el bug de clientes del 09/12/2026).
 */
import { strict as assert } from 'node:assert'
import { test, describe } from 'node:test'
import { readFileSync } from 'node:fs'
import { esCompraACredito, esCompraConSaldo, pendienteDeCompra, saldoDeCompras, FORMA_PAGO_CREDITO } from './credito-proveedor.ts'

describe('pendienteDeCompra — lo que falta pagar de una compra', () => {
  test('una compra por pagar sin abonos debe el total', () => {
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 500, pagado: 0 }), 500)
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 500 }), 500, 'sin `pagado` es 0 pagado')
    assert.equal(esCompraACredito({ formaPago: FORMA_PAGO_CREDITO }), true)
  })

  test('un abono parcial descuenta solo lo pagado', () => {
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 100, pagado: 40 }), 60)
    assert.equal(esCompraConSaldo({ formaPago: 'credito', total: 100, pagado: 100 }), false)
  })

  test('pagada por completo no deja saldo (ni céntimos fantasma)', () => {
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 10.1, pagado: 10.1 }), 0)
    assert.equal(esCompraConSaldo({ formaPago: 'credito', total: 10.1, pagado: 10.1 }), false)
  })

  test('un pago de MÁS nunca da deuda negativa', () => {
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 10, pagado: 15 }), 0)
    assert.equal(esCompraConSaldo({ formaPago: 'credito', total: 10, pagado: 15 }), false)
  })

  test('lo que no es una compra «por pagar» no deja deuda', () => {
    for (const formaPago of ['caja', 'Transferencia', 'efectivo', '', undefined]) {
      assert.equal(pendienteDeCompra({ formaPago, total: 500 }), 0, `formaPago=${String(formaPago)} no puede dejar deuda`)
    }
    assert.equal(pendienteDeCompra(null), 0)
    assert.equal(pendienteDeCompra(undefined), 0)
  })

  test('totales inválidos o negativos se tratan como 0', () => {
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: Number.NaN }), 0)
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: -5 }), 0)
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 5, pagado: -3 }), 5)
  })

  test('décimas de punto flotante no dejan deuda de 1 céntimo', () => {
    assert.equal(pendienteDeCompra({ formaPago: 'credito', total: 0.3, pagado: 0.1 + 0.2 }), 0)
  })
})

describe('saldoDeCompras — la suma del proveedor', () => {
  test('suma solo las compras por pagar con saldo y descuenta los abonos', () => {
    const compras = [
      { formaPago: 'credito', total: 500, pagado: 0 },
      { formaPago: 'credito', total: 100, pagado: 40 },
      { formaPago: 'caja', total: 999 }, // pagada al contado: no es deuda
      { formaPago: 'credito', total: 50, pagado: 50 }, // ya pagada
    ]
    assert.equal(saldoDeCompras(compras), 560)
  })

  test('sin compras (o null) el saldo es 0, no NaN', () => {
    assert.equal(saldoDeCompras([]), 0)
    assert.equal(saldoDeCompras(null), 0)
    assert.equal(saldoDeCompras(undefined), 0)
  })

  test('la suma no arrastra basura de punto flotante', () => {
    const compras = [{ formaPago: 'credito', total: 0.1 }, { formaPago: 'credito', total: 0.2 }]
    assert.equal(saldoDeCompras(compras), 0.3)
  })
})

// ─────────────────────────────────────────────────────────────────────────────────────────────
// 🛡️ GUARDAS — la deuda con el proveedor no puede volver a calcularse en otro lado.
// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('🛡️ GUARDA: la deuda al proveedor se decide en UN solo lugar', () => {
  const leer = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const compras = leer('../services/compras.ts')
  const pagos = leer('../services/pagos-proveedores.ts')
  const historial = leer('../components/ProveedorHistorial.tsx')
  const reportes = leer('../pages/Reportes.tsx')

  test('el alta de la compra escribe la deuda con `increment` (no lee y suma)', () => {
    assert.match(compras, /saldoPendiente: increment\(/, 'el saldo del proveedor tiene que subir con increment()')
    assert.match(compras, /FORMA_PAGO_CREDITO/, 'la compra por pagar tiene que marcar su forma de pago')
    assert.match(compras, /COL\.COMPRAS/, 'la compra por pagar tiene que guardar su documento en tblCompras')
    // 🔑 La compra «por pagar» NO toca el turno: si lo tocara, el arqueo mostraría un faltante
    // de plata que nunca salió del cajón. Se mira el bloque de la rama `credito` (desde su `if`
    // hasta el `return res` de la transacción), no el archivo entero.
    const iCredito = compras.indexOf("if (tipoPago === 'credito' && provRef && provSnap)")
    assert.ok(iCredito > 0, 'tiene que existir la rama `credito` en la transacción de la compra')
    const bloqueCredito = compras.slice(iCredito, compras.indexOf('return res', iCredito))
    assert.ok(bloqueCredito.length > 0, 'el bloque de crédito tiene que terminar en el `return res`')
    assert.ok(!/turnoRef/.test(bloqueCredito), 'la compra por pagar no puede tocar el turno (la caja no se mueve)')
  })

  test('el pago usa la regla y valida contra el saldo de ESA compra', () => {
    assert.match(pagos, /pendienteDeCompra\(/, 'el monto del pago se valida con `pendienteDeCompra`')
    assert.ok(!/total\s*-\s*pagado/.test(pagos), 'el pago no puede restar la deuda a mano')
  })

  test('el pago lee el turno ANTES de escribir (Firestore: lecturas primero)', () => {
    const i1 = pagos.indexOf('FASE 1')
    const i2 = pagos.indexOf('FASE 2')
    assert.ok(i1 > 0 && i2 > i1, 'las fases de lectura y escritura tienen que estar separadas')
    const lecturas = pagos.slice(i1, i2)
    const escrituras = pagos.slice(i2)
    assert.ok(!/tx\.get\(/.test(escrituras), 'no puede quedar ninguna lectura después de la primera escritura')
    assert.match(lecturas, /tx\.get\(turnoRef\)/, 'el turno se lee en la fase 1')
  })

  test('el saldo del proveedor sólo se recalcula con `saldoDeCompras`', () => {
    assert.match(compras, /saldoDeCompras\(/, 'el recálculo usa la regla pura')
  })

  test('la ficha muestra los comprobantes que generan la deuda, con su saldo de la regla', () => {
    assert.match(historial, /obtenerComprasPorPagarProveedor\(/, 'la ficha tiene que pedir las compras por pagar')
    assert.match(historial, /pendienteDeCompra\(/, 'el saldo de cada compra sale de la regla')
    assert.ok(!/\.total\s*-\s*\.pagado/.test(historial), 'la ficha no puede restar la deuda a mano')
  })

  test('el reporte Por pagar existe y usa la regla', () => {
    assert.match(reportes, /'porpagar'/, 'Reportes tiene que tener la pestaña Por pagar')
    assert.match(reportes, /obtenerComprasPorPagar\(/, 'la pestaña tiene que leer la cartera de compras por pagar')
    assert.match(reportes, /pendienteDeCompra\(/, 'el saldo de cada fila sale de la regla')
  })
})
