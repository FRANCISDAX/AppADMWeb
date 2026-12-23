/**
 * 🧭 **Las tiras de pestañas scrollean horizontalmente** (guardas que leen el código).
 *
 * 📌 **Reportado por el usuario**: en *Auditoría General* las pestañas —Actividad, Errores,
 * Observabilidad, Estado, Mis Datos— **no se desplazaban**; en pantallas angostas el texto se apretaba
 * (o empujaba el layout) en vez de dejar arrastrar la tira.
 *
 * 🔑 **La regla es UNA y vale para todas**: una tira de pestañas es un `<div … bg-muted p-1>` con
 *   · **`overflow-x-auto`** — el que de verdad habilita el desplazamiento horizontal,
 *   · **`scrollbar-none`** — sin la barra visible (convención del proyecto, `src/index.css`),
 *   · y sus **botones** con `whitespace-nowrap` + (`min-w-fit` si reparten el ancho con `flex-1`, o
 *     `shrink-0` si miden lo suyo), porque **un botón que se aplasta nunca desborda la tira**: sin eso
 *     el contenedor scrollea de adorno.
 *
 * ⚠️ Los dos que ya lo hacían (`Analisis.tsx`, `Configuracion.tsx`, `Reportes.tsx`) son la referencia:
 * esto solo impide que las demás vuelvan atrás.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const aqui = dirname(fileURLToPath(import.meta.url))
const raiz = join(aqui, '..')

/** Todas las pantallas y componentes, con las líneas ya separadas. */
const fuentes: { archivo: string; lineas: string[] }[] = []
for (const dir of ['pages', 'components']) {
  for (const f of readdirSync(join(raiz, dir))) {
    const p = join(raiz, dir, f)
    if (!statSync(p).isFile() || !f.endsWith('.tsx')) continue
    fuentes.push({ archivo: `${dir}/${f}`, lineas: readFileSync(p, 'utf8').split('\n') })
  }
}

/** Línea del `div` de una tira de pestañas (el fondo `bg-muted` con `p-1` es la firma). */
const esTira = (l: string) => /bg-muted p-1/.test(l)

describe('🧭 las tiras de pestañas scrollean horizontalmente', () => {
  const tiras: { archivo: string; n: number; linea: string }[] = []
  for (const { archivo, lineas } of fuentes) {
    lineas.forEach((linea, i) => {
      if (esTira(linea)) tiras.push({ archivo, n: i + 1, linea })
    })
  }

  test('hay tiras de pestañas en el app (no vaya a quedar la guarda vacía)', () => {
    assert.ok(tiras.length >= 15, `se esperaban muchas tiras de pestañas y se encontraron ${tiras.length}`)
  })

  test('cada tira tiene `overflow-x-auto` y `scrollbar-none`', () => {
    const faltan: string[] = []
    for (const t of tiras) {
      if (!/overflow-x-auto/.test(t.linea) || !/scrollbar-none/.test(t.linea)) {
        faltan.push(`${t.archivo}:${t.n}`)
      }
    }
    assert.deepEqual(
      faltan,
      [],
      `estas tiras de pestañas no se desplazan horizontalmente (les falta \`overflow-x-auto\` y/o \`scrollbar-none\`):\n  ${faltan.join('\n  ')}`
    )
  })

  test('los botones de la tira no se aplastan ni parten el texto en dos renglones', () => {
    // Un botón de pestaña se reconoce por SU LITERAL de clases: `rounded-lg` **y** `cursor-pointer`.
    // (Ni el `<input>` de al lado ni un interruptor de la pantalla los tienen juntos, y la ventana se
    // corta en el `</div>` que cierra la tira.)
    const faltan: string[] = []
    for (const { archivo, lineas } of fuentes) {
      lineas.forEach((linea, i) => {
        if (!esTira(linea)) return
        for (let j = i + 1; j < Math.min(i + 12, lineas.length); j++) {
          const l = lineas[j]
          if (/<\/div>/.test(l)) break
          if (!/rounded-lg/.test(l) || !/cursor-pointer/.test(l)) continue
          if (!/whitespace-nowrap/.test(l) || !/(min-w-fit|shrink-0)/.test(l)) faltan.push(`${archivo}:${j + 1}`)
        }
      })
    }
    assert.deepEqual(
      faltan,
      [],
      `botones de tira sin \`whitespace-nowrap\` + \`min-w-fit\`/\`shrink-0\` (una tira que scrollea con botones que se aplastan no scrollea nunca):\n  ${faltan.join('\n  ')}`
    )
  })

  test('📌 Auditoría: las cinco pestañas entran y la tira se desplaza', () => {
    const aud = fuentes.find((f) => f.archivo === 'pages/Auditoria.tsx')
    assert.ok(aud, 'no se encontró `src/pages/Auditoria.tsx`')
    const texto = aud.lineas.join('\n')
    for (const pestaña of ['Actividad', 'Errores', 'Observabilidad', 'Estado', 'Mis Datos']) {
      assert.match(texto, new RegExp(`label: '${pestaña}'`), `falta la pestaña ${pestaña} en Auditoría`)
    }
    assert.match(
      texto,
      /overflow-x-auto bg-muted p-1 scrollbar-none/,
      'la tira de Auditoría tiene que scrollear horizontalmente (era el reporte del usuario)'
    )
  })
})
