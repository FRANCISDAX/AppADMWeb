/**
 * 🛡️ **GUARDA: los contadores que escriben varias cajas se mueven con `increment()`, nunca leyendo
 * y sumando.**
 *
 * 📌 **Por qué existe** (bug real, encontrado al analizar apertura de 2ª/3ª/4ª caja): al cobrar, la
 * actualización de la ficha del cliente iba **después** de la transacción de la venta y hacía
 * `totalCompras: ((cd.totalCompras ?? 0) + 1)`, `montoTotal: ((cd.montoTotal ?? 0) + total)`. Eso es un
 * **read-modify-write sin transacción**: si dos cajas le venden al mismo cliente en el mismo instante,
 * **una de las dos sumas se pierde**. No rompe la venta ni la caja — deja **corto** el
 * `totalCompras`/`montoTotal` del cliente, y de ahí salen su ficha y el análisis RFM.
 *
 * 🔑 **La regla**: `increment()` lo resuelve **en el servidor** (es atómico, no viaja el valor viejo).
 * Y lo que sí lee un contador para escribir otro valor derivado **tiene** que hacerlo **dentro** de la
 * misma transacción (`tx.get` + `tx.update`), donde la versión del documento se valida al confirmar.
 *
 * ⚠️ Es una guarda de **fuente** (lee `src/services/*.ts`, igual criterio que `sesion-offline.test.ts`
 * con `App.tsx` y `pdv-maqueta.test.ts` con `Pdv.tsx`): el defecto no lo detecta ningún test de lógica
 * porque no hay lógica pura que probar — hay que vigilar la forma de escribir.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const aqui = dirname(fileURLToPath(import.meta.url))
const servicios = join(aqui, '..', 'services')
const archivos = readdirSync(servicios).filter((f) => f.endsWith('.ts'))
const fuente = (nombre: string) => readFileSync(join(servicios, nombre), 'utf8')

/** El código sin comentarios: hay comentarios que **nombran** el patrón prohibido para explicarlo. */
const sinComentarios = (texto: string) =>
  texto
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join('\n')

/**
 * Los campos que **escriben varias cajas** sobre el mismo documento. Si alguno se escribe leyendo y
 * sumando (fuera de una transacción), dos cajas pueden pisarse.
 */
const CONTADORES_COMPARTIDOS = ['totalCompras', 'montoTotal', 'vecesVendido'] as const

describe('contadores compartidos entre cajas', () => {
  it('⚠️ ninguno se escribe con «leer, sumar y guardar»', () => {
    const prohibido = new RegExp(`\\b(${CONTADORES_COMPARTIDOS.join('|')})\\s*:\\s*\\(`, 'g')
    for (const archivo of archivos) {
      const codigo = sinComentarios(fuente(archivo))
      const hallazgos = [...codigo.matchAll(prohibido)].map((m) => m[0])
      assert.deepEqual(
        hallazgos,
        [],
        `${archivo}: un contador compartido no puede escribirse como «(leído || 0) + n» (usá increment()). ` +
          'Con dos cajas a la vez se pierde una de las dos sumas.',
      )
    }
  })

  it('la ficha del cliente se actualiza con increment (regresión del bug real)', () => {
    const ventas = sinComentarios(fuente('ventas.ts'))
    assert.match(ventas, /totalCompras:\s*increment\(1\)/, 'totalCompras tiene que ser increment(1)')
    assert.match(ventas, /montoTotal:\s*increment\(/, 'montoTotal tiene que ser increment(...)')
    // El patrón viejo, explícito, para que el mensaje del fallo sea el bug y no una abstracción.
    assert.doesNotMatch(ventas, /totalCompras:\s*\(\(cd\.totalCompras/, 'volvió el read-modify-write del cliente')
    assert.doesNotMatch(ventas, /montoTotal:\s*\(\(cd\.montoTotal/, 'volvió el read-modify-write del cliente')
  })

  it('`increment` está importado donde se usa (un `increment` sin import rompe el build, pero se chequea)', () => {
    for (const archivo of archivos) {
      const codigo = sinComentarios(fuente(archivo))
      if (!/\bincrement\(/.test(codigo)) continue
      assert.match(
        codigo,
        /import \{[^}]*\bincrement\b[^}]*\} from 'firebase\/firestore'/,
        `${archivo} usa increment() pero no lo importa de firebase/firestore`,
      )
    }
  })

  it('los cobros y la caja leen DENTRO de la transacción (por eso no se pierde plata)', () => {
    // El otro lado de la regla: un contador **derivado de otro** (cobrado, totales del turno) sí se lee,
    // pero tiene que ser con `tx.get` para que la versión se valide al confirmar.
    const clientes = sinComentarios(fuente('clientes.ts'))
    const cobro = clientes.slice(clientes.indexOf('export async function registrarCobro'))
    assert.match(cobro, /const snap = await tx\.get\(ref\)/, 'registrarCobro tiene que leer el documento con tx.get')
    // Y la venta se escribe en la misma transacción donde se leyó.
    assert.match(cobro, /tx\.set\(ref,/, 'registrarCobro tiene que escribir con tx.set en la misma transacción')
  })
})
