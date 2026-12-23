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

  test('cada tira tiene `overflow-x-auto` y la clase `tira-scroll`', () => {
    // ⚠️ `scrollbar-none` (la convención para los otros contenedores horizontales) **no va acá**: con la
    // barra oculta, una tira sin forma de arrastrarla era justamente el reporte del usuario. `tira-scroll`
    // pinta una barra fina y, además, la rueda la mueve (`lib/tira-scroll.ts` + el listener de `App.tsx`).
    const faltan: string[] = []
    for (const t of tiras) {
      if (!/overflow-x-auto/.test(t.linea) || !/tira-scroll/.test(t.linea)) {
        faltan.push(`${t.archivo}:${t.n}`)
      }
      if (/scrollbar-none/.test(t.linea)) faltan.push(`${t.archivo}:${t.n} — tiene scrollbar-none: la barra queda oculta`)
    }
    assert.deepEqual(
      faltan,
      [],
      `estas tiras de pestañas no se desplazan horizontalmente (les falta \`overflow-x-auto\` + \`tira-scroll\`):\n  ${faltan.join('\n  ')}`
    )
  })

  // 📌 **Segundo reporte del usuario**: en *Facturación → Registro SUNAT* la tira de Boletas/Notas ya tenía
  // `overflow-x-auto` y **seguía sin desplazarse**. Causa: esa tira es **hija de un `flex flex-wrap`**, y un
  // ítem de flex trae `min-width: auto` ⇒ no se encoge por debajo de su contenido, así que el
  // `overflow-x-auto` **no tiene nada que recortar** y la tira desborda el contenedor en vez de scrollear.
  // 🔑 `min-w-0` (con `max-w-full`) es lo que la deja encogerse para que el scroll exista.
  test('cada tira puede encogerse (`min-w-0`): si es ítem de un `flex`, sin eso no scrollea nunca', () => {
    const faltan: string[] = []
    for (const t of tiras) {
      if (!/min-w-0/.test(t.linea)) faltan.push(`${t.archivo}:${t.n}`)
    }
    assert.deepEqual(
      faltan,
      [],
      `tiras sin \`min-w-0\`: como ítem de un \`flex\` su \`min-width\` es \`auto\` y el \`overflow-x-auto\` no recorta nada:\n  ${faltan.join('\n  ')}`
    )
  })

  test('📌 Registro SUNAT: la tira de tipos (Boletas, Facturas, NC…) encoge y scrollea', () => {
    const rep = fuentes.find((f) => f.archivo === 'pages/Reportes.tsx')
    assert.ok(rep, 'no se encontró `src/pages/Reportes.tsx`')
    const tira = rep.lineas.find((l) => /bg-muted p-1/.test(l) && /overflow-x-auto/.test(l) && /tira-scroll/.test(l))
    assert.ok(tira, 'Reportes necesita su tira con `overflow-x-auto` + `tira-scroll`')
    // Y la tira tiene que convivir con el `flex flex-wrap` que la hospeda sin quedarse sin encoger.
    assert.match(rep.lineas.join('\n'), /SUNAT_TIPOS\.map/, 'la tira de tipos de comprobante sigue saliendo de `SUNAT_TIPOS`')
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
          // 📌 «En Auditoría los botones no salen bien acomodados» (usuario): eran `flex-1` **sin `px`**, así
          // que el texto quedaba pegado a los bordes. Toda tira lleva aire lateral (`px-…`).
          if (!/\bpx-/.test(l)) faltan.push(`${archivo}:${j + 1} (sin aire lateral: falta \`px-…\`)`)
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
      /overflow-x-auto[^"]*tira-scroll/,
      'la tira de Auditoría tiene que scrollear horizontalmente (era el primer reporte del usuario)'
    )
    // 📌 «Los botones con scroll horizontal no salen bien acomodados; compará con Facturación, que está
    // mucho mejor» (usuario). La tira de **Facturación** (Reportes) es la referencia: botones que miden lo
    // suyo (`shrink-0`, no se estiran) con `px-3` de aire y `text-sm`.
    assert.match(
      texto,
      /flex shrink-0 whitespace-nowrap items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-bold/,
      'los botones de Auditoría tienen que ser como los de Facturación: `shrink-0` + `px-3` + `text-sm`'
    )
    assert.doesNotMatch(
      texto,
      /flex min-w-fit flex-1 whitespace-nowrap items-center justify-center gap-2 rounded-lg py-2/,
      'no volver a `flex-1` sin `px`: el texto queda pegado a los bordes'
    )
    assert.match(
      texto,
      /overflow-x-auto min-w-0 max-w-full/,
      'sin `min-w-0` la tira no se encoge y el `overflow-x-auto` no recorta nada'
    )
  })
})
