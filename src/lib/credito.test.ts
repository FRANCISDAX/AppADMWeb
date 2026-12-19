import { strict as assert } from 'node:assert'
import { test, describe } from 'node:test'
import { readFileSync } from 'node:fs'
import { disponibleDe, esCreditoConSaldo, esVentaACredito, evaluarVentaCredito, pendienteDeVenta, redondear2, saldoDeCreditos, diasDesde, type EstadoCredito } from './credito.ts'

const cliente = (parcial: Partial<EstadoCredito> = {}): EstadoCredito => ({
  existe: true,
  activo: true,
  limite: 0,
  saldo: 0,
  ...parcial,
})

test('sin límite configurado (0) siempre permite y no calcula disponible', () => {
  const r = evaluarVentaCredito({ total: 500, estado: cliente({ limite: 0, saldo: 300 }) })
  assert.equal(r.permitido, true)
  assert.equal(r.disponible, Infinity)
  assert.equal(r.saldoDespues, 800)
  assert.equal(disponibleDe(cliente({ limite: 0 })), Infinity)
})

test('cliente no registrado: no permite y explica qué hacer', () => {
  const r = evaluarVentaCredito({ total: 10, estado: cliente({ existe: false }) })
  assert.equal(r.permitido, false)
  assert.match(r.motivo ?? '', /no está registrado/i)
})

test('cliente con crédito desactivado: no permite', () => {
  const r = evaluarVentaCredito({ total: 10, estado: cliente({ activo: false }) })
  assert.equal(r.permitido, false)
  assert.match(r.motivo ?? '', /no tiene crédito activo/i)
})

test('dentro del límite: permite y muestra el saldo resultante', () => {
  const estado = cliente({ limite: 100, saldo: 30 })
  const r = evaluarVentaCredito({ total: 50, estado })
  assert.equal(r.permitido, true)
  assert.equal(r.saldoDespues, 80)
  assert.equal(r.disponible, 70)
  assert.equal(r.excedente, 0)
})

test('justo en el límite: permite (no bloquea por el borde)', () => {
  const r = evaluarVentaCredito({ total: 20, estado: cliente({ limite: 100, saldo: 80 }) })
  assert.equal(r.permitido, true)
  assert.equal(r.saldoDespues, 100)
  assert.equal(r.disponible, 20)
})

test('se pasa del límite: bloquea, calcula el excedente y lo explica', () => {
  const r = evaluarVentaCredito({ total: 30, estado: cliente({ limite: 100, saldo: 80 }) })
  assert.equal(r.permitido, false)
  assert.equal(r.excedente, 10)
  assert.equal(r.saldoDespues, 110)
  assert.match(r.motivo ?? '', /límite de crédito/i)
  assert.match(r.motivo ?? '', /110\.00/)
  assert.match(r.motivo ?? '', /10\.00/)
})

test('tolera céntimos de redondeo (0,005 no bloquea)', () => {
  const r = evaluarVentaCredito({ total: 20.005, estado: cliente({ limite: 100, saldo: 80 }) })
  assert.equal(r.permitido, true)
})

test('sumas con decimales no generan excedentes falsos (0,1 + 0,2)', () => {
  const r = evaluarVentaCredito({ total: 0.2, estado: cliente({ limite: 0.3, saldo: 0.1 }) })
  assert.equal(r.permitido, true)
  assert.equal(r.saldoDespues, 0.3)
})

test('si ya debe más que el límite, el disponible no queda negativo', () => {
  const estado = cliente({ limite: 50, saldo: 70 })
  assert.equal(disponibleDe(estado), 0)
  const r = evaluarVentaCredito({ total: 1, estado })
  assert.equal(r.permitido, false)
  assert.equal(r.disponible, 0)
})

test('total inválido o negativo se trata como 0', () => {
  const r = evaluarVentaCredito({ total: Number.NaN, estado: cliente({ limite: 100, saldo: 100 }) })
  assert.equal(r.permitido, true)
  assert.equal(r.saldoDespues, 100)
})

test('redondear2 evita la basura de punto flotante', () => {
  assert.equal(redondear2(0.1 + 0.2), 0.3)
  assert.equal(redondear2(1.005), 1.01)
  assert.equal(redondear2(Number.NaN), 0)
})

// ─────────────────────────────────────────────────────────────────────────────────────────────
// **La deuda de un documento** (`pendienteDeVenta`) — regla única del saldo.
// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('pendienteDeVenta — lo que falta cobrar de un documento', () => {
  test('una venta a crédito sin cobros debe el total', () => {
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: 6.5 }), 6.5)
    assert.equal(esVentaACredito({ tipoPago: 'credito' }), true)
  })

  test('un cobro parcial descuenta solo lo cobrado', () => {
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: 100, cobrado: 40 }), 60)
    assert.equal(esCreditoConSaldo({ tipoPago: 'credito', total: 100, cobrado: 100 }), false)
  })

  test('pagada por completo no deja saldo (ni céntimos fantasma)', () => {
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: 10.1, cobrado: 10.1 }), 0)
    assert.equal(esCreditoConSaldo({ tipoPago: 'credito', total: 10.1, cobrado: 10.1 }), false)
  })

  test('un cobro de MÁS nunca da deuda negativa', () => {
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: 10, cobrado: 15 }), 0)
    assert.equal(esCreditoConSaldo({ tipoPago: 'credito', total: 10, cobrado: 15 }), false)
  })

  test('lo que no es a crédito no deja deuda (efectivo, transferencia, yape, sin dato)', () => {
    for (const tipoPago of ['efectivo', 'transferencia', 'yape', 'plin', 'tarjeta', undefined, '', 'CREDITO']) {
      assert.equal(pendienteDeVenta({ tipoPago, total: 50 }), 0, `tipoPago=${String(tipoPago)} no puede dejar deuda`)
    }
    assert.equal(pendienteDeVenta(null), 0)
    assert.equal(pendienteDeVenta(undefined), 0)
  })

  test('🔑 un documento ANULADO no es deuda: la anulación devuelve la mercadería y no toca `cobrado`', () => {
    const venta = { tipoPago: 'credito', total: 80 }
    assert.equal(pendienteDeVenta(venta), 80)
    assert.equal(pendienteDeVenta(venta, 'anulada'), 0)
    assert.equal(esCreditoConSaldo(venta, 'anulada'), false)
    // Los otros estados (pagado, retirado, sin campo) no borran la deuda por sí solos.
    assert.equal(pendienteDeVenta(venta, 'pagado'), 80)
    assert.equal(pendienteDeVenta(venta, null), 80)
  })

  test('totales inválidos o negativos se tratan como 0', () => {
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: Number.NaN }), 0)
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: -5 }), 0)
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: 5, cobrado: -3 }), 5)
  })

  test('décimas de punto flotante no dejan deuda de 1 céntimo', () => {
    assert.equal(pendienteDeVenta({ tipoPago: 'credito', total: 0.3, cobrado: 0.1 + 0.2 }), 0)
  })
})

describe('saldoDeCreditos — la suma del cliente', () => {
  test('suma solo los documentos a crédito con saldo y descuenta los cobros', () => {
    const docs = [
      { venta: { tipoPago: 'credito', total: 6.5 }, estado: undefined },
      { venta: { tipoPago: 'credito', total: 100, cobrado: 40 } },
      { venta: { tipoPago: 'efectivo', total: 999 } }, // no es crédito
      { venta: { tipoPago: 'credito', total: 50, cobrado: 50 } }, // ya pagada
      { venta: { tipoPago: 'credito', total: 80 }, estado: 'anulada' }, // anulada
    ]
    assert.equal(saldoDeCreditos(docs), 66.5)
  })

  test('sin documentos (o null) el saldo es 0, no NaN', () => {
    assert.equal(saldoDeCreditos([]), 0)
    assert.equal(saldoDeCreditos(null), 0)
    assert.equal(saldoDeCreditos(undefined), 0)
  })

  test('la suma no arrastra basura de punto flotante', () => {
    const docs = [{ venta: { tipoPago: 'credito', total: 0.1 } }, { venta: { tipoPago: 'credito', total: 0.2 } }]
    assert.equal(saldoDeCreditos(docs), 0.3)
  })

  test('diasDesde mide la antigüedad contra el reloj que se le pasa', () => {
    const ahora = Date.parse('2026-12-09T12:00:00Z')
    assert.equal(diasDesde('2026-12-09T01:00:00Z', ahora), 0)
    assert.equal(diasDesde('2026-12-08T11:00:00Z', ahora), 1)
    // La boleta a crédito real del caso 40187713 (25/09/2026) al 09/12/2026: 75 días.
    assert.equal(diasDesde('2026-09-25T01:03:36.278Z', ahora), 75)
    assert.equal(diasDesde(undefined, ahora), 0)
    assert.equal(diasDesde('no-es-fecha', ahora), 0)
    assert.equal(diasDesde('2026-12-10T00:00:00Z', ahora), 0, 'una fecha futura no da días negativos')
  })
})

// ─────────────────────────────────────────────────────────────────────────────────────────────
// 🛡️ GUARDAS — el saldo, la lista de la ficha y el reporte no pueden volver a tener su propia copia.
// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('🛡️ GUARDA: la deuda se decide en UN solo lugar', () => {
  const leer = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const clientes = leer('../services/clientes.ts')
  const detalle = leer('../pages/ClienteDetalle.tsx')
  const reportes = leer('../pages/Reportes.tsx')

  test('el servicio usa la regla de `lib/credito` y no recalcula `total - cobrado`', () => {
    assert.match(clientes, /saldoDeCreditos\(/, 'el saldo del cliente tiene que salir de `saldoDeCreditos`')
    assert.match(clientes, /esCreditoConSaldo\(/, 'la lista de créditos tiene que salir de `esCreditoConSaldo`')
    // 📌 El patrón del bug: `const pendiente = total - cobrado` dentro del servicio.
    assert.ok(!/const\s+pendiente\s*=\s*total\s*-\s*cobrado/.test(clientes), 'el servicio no puede restar la deuda a mano')
  })

  test('sin `console.table`/`console.log` de depuración en el saldo', () => {
    // Estaban en `calcularSaldoCredito` y se ejecutaban en cada evaluación de crédito del PDV.
    assert.ok(!/console\.table\(detalle\)/.test(clientes), 'quedó una tabla de depuración en el saldo de crédito')
    assert.ok(!/\[calcularSaldoCredito\]/.test(clientes), 'quedaron logs de depuración en el saldo de crédito')
  })

  test('la ficha arma «Cuentas por Cobrar» con su propia consulta, no con el corte de 15 ventas', () => {
    assert.match(detalle, /obtenerCreditosDelCliente\(/, 'la ficha tiene que pedir los créditos del cliente')
    // 📌 El bug: derivar las cuentas por cobrar de las últimas 15 ventas. Un cliente con 61 documentos
    // quedaba con saldo y sin comprobante (caso 40187713, boleta B001-000070 en la posición 37).
    assert.ok(
      !/const pendientes = ventas\.filter\(/.test(detalle),
      'las cuentas por cobrar NO pueden salir de `ventas` (que está cortado a 15 y filtrado por mes)',
    )
    assert.match(detalle, /De todos los períodos/, 'la tarjeta tiene que avisar que no depende del filtro de mes')
  })

  test('el reporte Créditos existe y muestra la cartera con el saldo de la regla', () => {
    assert.match(reportes, /'creditos'/, 'Reportes tiene que tener la pestaña de créditos')
    assert.match(reportes, /obtenerCreditos\(/, 'la pestaña tiene que leer la cartera')
    assert.match(reportes, /pendienteDeVenta\(/, 'el saldo de cada fila tiene que salir de la regla')
  })
})
