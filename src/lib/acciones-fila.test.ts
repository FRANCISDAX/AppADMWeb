/**
 * ⋯ **Las acciones de una fila de comprobante: las dos primeras a la vista y el resto en un menú**.
 *
 * 📌 **Pedido del usuario**: en *Facturación → Registro SUNAT* cada comprobante arrastraba hasta **9
 * botones** (PDF, A4, Enviar, NC, ND, Enviar a SUNAT, XML, CDR, Pago) y la fila los apilaba en 2-3
 * renglones. Quedó: **PDF y A4** a la vista y el resto en un `⋯` (*«a la tercera opción que salga tres
 * puntos y al presionar salgan las demás, tipo menú»*).
 *
 * 🔑 La regla vive en un solo lugar (`components/ui/menu-acciones.tsx`): `ACCIONES_VISIBLES` decide
 * cuántas quedan afuera del menú y `AccionesDeFila` dibuja las dos cosas. Acá se fija que las filas la
 * usen y que el menú cierre como corresponde.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const aqui = dirname(fileURLToPath(import.meta.url))
const reportes = readFileSync(join(aqui, '..', 'pages', 'Reportes.tsx'), 'utf8')
const menu = readFileSync(join(aqui, '..', 'components', 'ui', 'menu-acciones.tsx'), 'utf8')

describe('⋯ acciones de una fila de comprobante', () => {
  test('quedan 2 acciones a la vista y el resto en el menú', () => {
    assert.match(menu, /export const ACCIONES_VISIBLES = 2/, 'tienen que ser dos las acciones a la vista')
    assert.match(menu, /acciones\.slice\(0, ACCIONES_VISIBLES\)/, 'las primeras van como botones')
    assert.match(menu, /acciones\.slice\(ACCIONES_VISIBLES\)/, 'el resto va al menú')
    // Si no hay resto, no se dibuja el `⋯` (una fila con dos acciones no necesita menú).
    assert.match(menu, /resto\.length > 0 && <MenuAcciones/, 'el `⋯` sale solo si hay algo que esconder')
  })

  test('las dos visibles son PDF y A4 (el orden de la lista manda)', () => {
    const iPdf = reportes.indexOf("id: 'pdf'")
    const iA4 = reportes.indexOf("id: 'a4'")
    const iCompartir = reportes.indexOf("id: 'compartir'")
    assert.ok(iPdf > 0 && iA4 > iPdf, 'PDF y A4 tienen que ser las dos primeras de la lista')
    assert.ok(iCompartir > iA4, '«Enviar» (compartir el A4) va después: al menú')
  })

  test('las filas de SUNAT y de Notas de Venta usan la misma regla', () => {
    const usos = reportes.match(/<AccionesDeFila acciones=\{acciones\} \/>/g) ?? []
    assert.equal(usos.length, 2, 'las dos ramas de la fila (SUNAT y NV) tienen que usar `AccionesDeFila`')
    // Y la fila ya NO dibuja los botones a mano: si vuelven, se pierde el `⋯`.
    assert.doesNotMatch(
      reportes,
      /<Button variant="outline" size="sm" onClick=\{\(\) => verPDF\(d\)\}/,
      'la fila no puede volver a dibujar el botón PDF a mano'
    )
  })

  test('el menú cierra como un menú de verdad (clic afuera, Escape, foco y aria)', () => {
    assert.match(menu, /role="menu"/, 'el panel necesita `role="menu"`')
    assert.match(menu, /role="menuitem"/, 'cada acción necesita `role="menuitem"`')
    assert.match(menu, /aria-haspopup="menu"/)
    assert.match(menu, /aria-expanded=\{abierto\}/)
    assert.match(menu, /addEventListener\('mousedown'/, 'tiene que cerrarse al hacer clic afuera')
    assert.match(menu, /e\.key !== 'Escape'/, 'y con `Escape`')
    assert.match(menu, /boton\.current\?\.focus\(\)/, 'al cerrar con Escape el foco vuelve al botón')
    // `items-start`: si la etiqueta envuelve, el ícono queda arriba (convención de la casa).
    assert.match(menu, /items-start/, 'los ítems con etiqueta larga usan `items-start`')
  })

  test('el permiso de SUNAT no se pierde al meterlo en el menú', () => {
    // Las acciones de XML/CDR siguen saliendo del hook que respeta `descargarXmlSunat`.
    assert.match(reportes, /useAccionesArchivosSunat\(d, cfg\?\.ruc\)/)
    assert.match(reportes, /acciones\.push\(\.\.\.archivosSunat\)/, 'XML y CDR entran a la lista por el mismo hook')
  })

  // 📌 «El menú sale muy pegado al lado izquierdo y no se notan los íconos» (usuario, después de probarlo):
  // el panel tenía `p-1` con ítems `px-2 py-1.5` y los íconos medían 14 px.
  // 📌 **«El menú sale muy pegado al lado izquierdo»** (usuario). No era el panel: era **dónde caía el
  // bloque de acciones**. La fila es `flex-wrap`; cuando los botones no entran y bajan a su propio
  // renglón, arrancaban a la **izquierda** (medido: x 25→165 en una fila de 320 px) y el `⋯`, que es
  // `absolute right-0`, abría su panel **fuera de la tarjeta** (x −75). Con `ml-auto` el bloque queda
  // pegado al borde derecho (medido: 171→311) y el panel cae adentro (71→311).
  test('el bloque de acciones se pega al borde derecho (si no, el menú se abre afuera)', () => {
    assert.match(
      menu,
      /className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1\.5"/,
      'las acciones de la fila necesitan `ml-auto`: sin eso, al bajar de renglón arrancan a la izquierda'
    )
    // La rama de Notas de Venta envuelve los badges en su propio bloque: también tiene que pegarse a la derecha.
    assert.match(
      reportes,
      /<div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1\.5">/,
      'el bloque de badges + acciones de Notas de Venta también va con `ml-auto`'
    )
  })

  // 📌 **«En retiro sin cobro, si presiono los 3 puntos no hace nada»** (usuario). El menú **sí** abría
  // (`aria-expanded: true` y el panel en el DOM), pero quedaba **invisible**: las listas de Reportes viven
  // dentro de tarjetas con `overflow-hidden` y el panel era `absolute` **dentro** de la fila, así que se
  // recortaba. Ahora se dibuja en un **portal** en `document.body` con `position: fixed`, ubicado midiendo
  // el botón: pegado a su derecha, con margen del viewport y **hacia arriba** si abajo no entra. También se
  // cierra si la lista scrollea o cambia el tamaño de la ventana (un panel fijo quedaría lejos del botón).
  test('el panel va en un portal con `position: fixed` (si no, la tarjeta lo recorta)', () => {
    assert.match(menu, /import \{ createPortal \} from 'react-dom'/, 'hace falta `createPortal`')
    assert.match(menu, /createPortal\(/, 'el panel tiene que ir por portal')
    assert.match(menu, /document\.body\s*\)/, 'el portal va al `body`, afuera de la tarjeta con `overflow-hidden`')
    assert.match(menu, /position: 'fixed'/, 'el panel se posiciona con `fixed` (no `absolute` dentro de la fila)')
    assert.doesNotMatch(menu, /className="absolute /, 'el panel no puede volver a ser `absolute` dentro de la fila')
    // La posición sale de medir el botón: a la derecha, con margen, y arriba si abajo no entra.
    assert.match(menu, /getBoundingClientRect\(\)/, 'la posición sale del rectángulo del botón')
    assert.match(menu, /window\.innerWidth - ANCHO_PANEL - MARGEN_VIEWPORT/, 'se recorta contra el borde derecho de la ventana')
    assert.match(menu, /bottom: window\.innerHeight - r\.top \+ MARGEN_VIEWPORT/, 'si abajo no entra, abre hacia arriba')
    // Y se cierra cuando la lista se mueve o cambia el tamaño de la ventana.
    assert.match(menu, /addEventListener\('scroll', alMover, true\)/, 'tiene que cerrarse al scrollear la lista')
    assert.match(menu, /addEventListener\('resize', alMover\)/, 'y al cambiar el tamaño de la ventana')
  })

  test('el menú tiene aire a los costados y los íconos se ven', () => {
    assert.match(menu, /MARGEN_VIEWPORT = 8/, 'el panel guarda 8 px de margen con el botón y el borde')
    assert.match(menu, /rounded-lg px-3 py-2 text-left/, 'los ítems llevan `px-3 py-2` (no pegados al borde)')
    // 🔑 El ícono mide lo mismo que la línea de texto y **hereda el color del ítem**: nada de gris/opacidad.
    assert.match(menu, /flex h-4 w-4 shrink-0 items-center justify-center">\{a\.icon\}/, 'el ícono va en una caja de 16 px, a color')
    assert.doesNotMatch(menu, /text-muted-foreground">\{a\.icon\}/, 'el ícono no puede salir apagado')
  })

  test('TODAS las acciones del menú llevan ícono (si no, se desalinean las etiquetas)', () => {
    const desde = reportes.indexOf('const acciones: AccionMenu[] = [')
    const hasta = reportes.indexOf('return (', desde)
    assert.ok(desde > 0 && hasta > desde, 'no se encontró el bloque de acciones de la fila')
    const bloque = reportes.slice(desde, hasta)
    const ids = bloque.match(/\bid: '/g)?.length ?? 0
    const iconos = bloque.match(/\bicon: /g)?.length ?? 0
    assert.ok(ids >= 8, `se esperaban al menos 8 acciones y se encontraron ${ids}`)
    assert.equal(iconos, ids, 'cada acción necesita su `icon` (las de XML/CDR vienen del hook y ya lo traen)')
  })
})
