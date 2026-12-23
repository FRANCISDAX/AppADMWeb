/**
 * 🔑 **GUARDA: en el celular el cobro no puede quedar debajo de todo el catálogo.**
 *
 * 📌 **Por qué existe** (03/11/2026): la maqueta del PDV pone el carrito al costado recién desde `lg`
 * (1024 px). Abajo de eso el carrito caía **después del catálogo completo**, así que vender desde el celular
 * —que es la contingencia cuando se cae el internet del local— obligaba a bajar a ciegas para encontrar el
 * cobro, con el catálogo paginado de a 60 productos. Ahora hay una **barra fija** con items y total, y el
 * carrito se abre **encima** como hoja.
 *
 * Se fija leyendo `pages/Pdv.tsx` (igual criterio que `sesion-offline.test.ts` con `App.tsx`): es una regla
 * de maqueta que un refactor puede deshacer sin que nada más falle.
 *
 * ⚠️ **Y una trampa de compatibilidad**: el variante `max-lg:` de Tailwind se compila como
 * `@media not all and (width>=1024px)`, sintaxis que un iPad con iPadOS 15 o cualquier navegador viejo
 * **descarta entera** — las reglas de la hoja no aplicarían y el carrito volvería a quedar suelto abajo.
 * Por eso la hoja se escribe «celular primero» y se deshace con `lg:` (min-width, que entiende todo).
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const aqui = dirname(fileURLToPath(import.meta.url))
const pdv = readFileSync(join(aqui, '..', 'pages', 'Pdv.tsx'), 'utf8')
/** El `Shell`: de ahí cuelga el PDV, y su alto es el que hace que `lg:h-full` resuelva. */
const app = readFileSync(join(aqui, '..', 'App.tsx'), 'utf8')

/**
 * El código sin los comentarios. Hace falta para las guardas que buscan clases: en `Pdv.tsx` hay comentarios
 * que **nombran** `max-lg:` justamente para explicar por qué no se usa, y un `doesNotMatch` sobre el texto
 * crudo los tomaría como si fueran código.
 */
const codigo = pdv
  .split('\n')
  .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
  .join('\n')

describe('el carrito del PDV en celular', () => {
  test('es una hoja fija abajo, y en escritorio vuelve a ser la columna del costado', () => {
    // El bloque que envuelve el carrito: fijo abajo (celular) y estático desde lg (escritorio).
    assert.match(pdv, /fixed inset-x-0 bottom-0 z-40/, 'la hoja del celular tiene que ir fija abajo')
    assert.match(pdv, /lg:static lg:z-auto/, 'desde lg tiene que volver a la columna normal')
    // Cerrado en el celular no se dibuja; en escritorio la columna está siempre visible.
    assert.match(
      pdv,
      /carritoAbierto \? 'flex' : 'hidden lg:flex'/,
      'cerrado tiene que ser `hidden` en celular y `flex` desde lg'
    )
  })

  test('tiene su propio encabezado con la salida a mano', () => {
    // «Seguir vendiendo»: sin esto, la hoja tapa el catálogo y no se ve cómo volver.
    assert.match(pdv, /Seguir vendiendo/)
  })

  test('hay una barra fija con items y total que abre la hoja', () => {
    assert.match(pdv, /border-t bg-card\/95 px-3 py-[0-9.]+ backdrop-blur lg:hidden/)
    assert.match(pdv, /onClick=\{\(\) => setCarritoAbierto\(true\)\}/)
  })

  test('la barra avisa si hay pedidos esperando o avisos de Yape (paneles que viven dentro del carrito)', () => {
    // Los dos paneles escuchan en vivo, pero están DENTRO de la hoja: sin el badge, un pedido o un yapeo
    // recién llegados solo se verían abriendo la venta. Los números los informan los paneles, no se
    // consultan de nuevo acá (sería una segunda suscripción a las mismas colecciones).
    assert.match(pdv, /onPendientes=\{alInformarPedidos\}/)
    assert.match(pdv, /onAvisos=\{alInformarAvisosYape\}/)
    assert.match(pdv, /pedido esperando|pedidos esperando/)
    assert.match(pdv, /aviso de Yape|avisos de Yape/)
  })

  test('la barra NO se deshabilita con la venta vacía', () => {
    // Dentro del carrito viven «Pausadas», «Pedidos enviados» y «Retiro sin cobro»: si la barra se
    // deshabilitara sin items, en el celular quedarían inalcanzables. Con 0 items dice «Ver carrito».
    assert.doesNotMatch(
      pdv,
      /onClick=\{\(\) => setCarritoAbierto\(true\)\}\s*\n\s*disabled=/,
      'la barra tiene que abrir la hoja aunque el carrito esté vacío'
    )
    assert.match(pdv, /'Ver carrito'/)
  })

  test('qué hace el botón grande sale de UNA regla, no de dos', () => {
    // El pie del carrito (PC) y la barra (celular) comparten `accionDeVenta`: si cada uno decidiera por su
    // cuenta, la barra podría ofrecer «Cobrar» a un vendedor que solo puede enviar a caja.
    assert.match(pdv, /const accionDeVenta: 'pedido' \| 'enviar' \| 'cobrar'/)
    assert.match(pdv, /accionDeVenta === 'pedido' \? 'Cobrar pedido'/)
    // Y el pie del carrito usa esa regla (no `tienePermiso('enviarACaja') && !tienePermiso('cobrarVenta')`).
    assert.doesNotMatch(
      pdv,
      /\} : tienePermiso\('enviarACaja'\) && !tienePermiso\('cobrarVenta'\) \? \(/,
      'el pie del carrito tiene que usar `accionDeVenta`'
    )
  })

  test('nada de `max-lg:` (un iPad viejo descartaría la regla)', () => {
    assert.doesNotMatch(codigo, /max-lg:/, 'usar `lg:` al revés: celular por defecto y el `lg:` para deshacerlo')
  })

  test('el aviso (toast) sube para no quedar tapado por la barra', () => {
    assert.match(pdv, /bottom-24 left-1\/2 z-50[^']*lg:bottom-6/)
  })

  test('⚠️ una línea CON presentaciones no desborda la hoja (el select tiene que tener ancho)', () => {
    // 📌 **Bug real (celular/PWA, reportado por el usuario)**: al agregar un producto **con variantes**,
    // el producto se sumaba al carrito pero **no se veía**. Causa: el `<select>` de la presentación no
    // tenía ancho, así que se estiraba al texto de su opción más larga («Bolsa 5 kilos (5×)»), la fila
    // se hacía más ancha que la hoja y empujaba fuera de la pantalla la cantidad y el total. Los
    // productos **sin** variantes no tienen select ⇒ se veían bien.
    // La línea del embalaje (item manual) ya tenía el tope desde siempre: era la única bien.
    const opciones = codigo.indexOf('({pr.factor}×)')
    assert.ok(opciones > 0, 'no encontré las opciones de presentación')
    // El último `className` ANTES de las opciones es el del <select> (los <option> no llevan clase).
    const antes = codigo.slice(Math.max(0, opciones - 1200), opciones)
    const clases = [...antes.matchAll(/className="([^"]+)"/g)].map((m) => m[1])
    const delSelect = clases[clases.length - 1] ?? ''
    assert.match(delSelect, /\bw-full\b/, 'el select tiene que ocupar el ancho disponible, no el de su opción más larga')
    assert.match(delSelect, /max-w-\[190px\]/, 'y tener un tope, igual que el select de afectación del embalaje')
    // Y ningún select del carrito puede quedar sin ancho tope (si aparece uno nuevo, falla).
    const todos = [...codigo.matchAll(/<select[\s\S]{0,600}?className="([^"]+)"/g)].map((m) => m[1])
    for (const c of todos) {
      assert.match(c, /max-w-\[|w-\[|w-full|w-auto|flex-1/, `un select del carrito sin ancho desborda la hoja: "${c}"`)
    }
  })

  test('⚠️ la cantidad, el total y la papelera no se comprimen ni se empujan fuera', () => {
    // Complemento del bug anterior: aunque el nombre y la presentación crezcan, los controles de la
    // derecha tienen que conservar su tamaño (sin `shrink-0` el flex los achica hasta esconderlos).
    assert.match(codigo, /className="flex shrink-0 items-center gap-0\.5"/, 'el grupo de cantidad necesita shrink-0')
    assert.match(codigo, /min-w-\[4rem\] shrink-0 whitespace-nowrap/, 'el total de la línea necesita shrink-0')
    assert.match(codigo, /h-8 w-8 shrink-0 text-muted-foreground/, 'la papelera necesita shrink-0')
  })

  test('⚠️ la lista de items NO se aplasta dentro de la hoja del celular', () => {
    // 📌 **Bug real (celular/PWA, reportado con captura)**: el renglón del producto aparecía como una
    // franja gris con solo su nombre («HUEVOS»), pisando el bloque de Envío, y el resto de la línea
    // (precio, cantidad, total) no se veía. Causa: la lista era `flex-1 min-h-0` dentro de una hoja con
    // `max-h-[88vh]`; como Cliente + Envío + Descuentos + total + botones ya ocupan más que esos 88vh,
    // el `min-h-0` dejaba que **la lista se comprimiera a ~0 px**. ⚠️ No era de las variantes: era de
    // la altura (también aplastaba los productos sin variantes).
    // Regla: **scrollea el carrito entero** (una sola barra, en el celular y en escritorio) y la lista
    // de items NO tiene scroll propio. 📌 En escritorio la columna con `lg:overflow-hidden` y solo la
    // lista scrolleando dejaba **recortados** comprobante, cliente, envío, pagos, total y botón: con
    // pocos items la lista se comprimía a 0 y no había manera de llegar al total.
    assert.doesNotMatch(
      codigo,
      /className="flex-1 min-h-0 overflow-y-auto[^"]*"/,
      'la lista de items no puede ser `flex-1 min-h-0` (se aplasta dentro de la hoja)'
    )
    assert.match(
      codigo,
      /className="divide-y px-5 py-2"/,
      'la lista de items no lleva scroll propio: scrollea el carrito (si no, el resto queda recortado)'
    )
    // Y la hoja del celular sigue scrolleando entera: es la que da la altura cuando la lista no la tiene.
    assert.match(codigo, /max-h-\[88vh\] overflow-y-auto/)
  })
})

describe('🖥️ el catálogo y el carrito scrollean por separado (escritorio)', () => {
  // 🔑 **Pedido del usuario (puramente estético)**: en el PDV de escritorio, elegir un producto no puede
  // mover el carrito. Antes scrolleaba `<main>` entero (las dos columnas juntas), porque ninguna tenía alto
  // propio: el carrito iba con `lg:max-h-none lg:overflow-visible`, así que el `flex-1` de su lista de items
  // no tenía contra qué comprimirse y **tampoco** scrolleaba (el total y el botón de cobrar se iban fuera).
  // Ahora la raíz llena el alto disponible de `<main>` (que es `flex-1` de un `h-screen flex-col`, así que
  // `h-full` resuelve solo, sin `calc(100vh - …)`), y cada columna tiene su `lg:overflow-y-auto`.
  test('la raíz del PDV llena el alto disponible y las dos columnas se estiran igual', () => {
    assert.match(
      codigo,
      /items-start lg:items-stretch lg:h-full lg:min-h-0/,
      'la raíz necesita `lg:h-full lg:min-h-0` (si no, cada columna mide su contenido y scrollea la página)'
    )
  })

  test('la columna del catálogo es una columna flex con su grilla scrolleando', () => {
    assert.match(codigo, /min-w-0 lg:flex lg:h-full lg:min-h-0 lg:flex-col/, 'la columna del catálogo tiene que tener alto propio')
    assert.match(
      codigo,
      /min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1/,
      'la grilla de productos tiene que scrollear ella misma (el buscador y la venta rápida quedan fijos)'
    )
  })

  test('el carrito tiene alto propio y scrollea SU contenido entero (no solo la lista de items)', () => {
    // Se mira SOLO el literal de clases del carrito: así los comentarios que nombran el bug no cuentan.
    const clases = codigo.match(/'lg:static[^']*'/)
    assert.ok(clases, 'no se encontró el bloque de clases `lg:` del carrito en `Pdv.tsx`')
    assert.match(
      clases[0],
      /lg:h-full lg:max-h-none lg:min-h-0 lg:overflow-y-auto/,
      'el carrito necesita `lg:h-full lg:min-h-0 lg:overflow-y-auto`: sin alto scrollea la página, y recortando se pierde el total'
    )
    // ⚠️ `lg:overflow-hidden` fue el bug: recortaba comprobante, cliente, envío, pagos, **total y botón**
    // (lo único que scrolleaba era la lista de items, y con pocos items se comprimía a 0).
    assert.doesNotMatch(clases[0], /overflow-hidden/, 'la columna del carrito no puede recortar su contenido')
    // ⚠️ `lg:overflow-visible` devuelve el scroll a la página entera (el bug original).
    assert.doesNotMatch(codigo, /lg:overflow-visible/, 'el carrito no puede volver a `lg:overflow-visible`')
  })

  // ⚠️ **Un `h-full` solo sirve si TODA la cadena tiene alto.** El primer intento quedó en el aire por dos
  // eslabones que no se ven en `Pdv.tsx`:
  //   (1) el envoltorio `animate-slide-up` de `App.tsx` es `height: auto` ⇒ un porcentaje contra `auto`
  //       vale `auto` y el `lg:h-full` de la raíz no resolvía: la página seguía scrolleando entera;
  //   (2) el `<aside>` del carrito tenía `lg:self-start` ⇒ se encogía al alto de su contenido y el
  //       `lg:h-full` del carrito tampoco tenía contra qué resolverse.
  test('el alto le llega al PDV desde el Shell (el envoltorio de la pantalla lo hereda)', () => {
    // `h-full` de la raíz es un porcentaje: solo resuelve contra un padre con alto DEFINIDO.
    assert.match(
      app,
      /<main className="flex-1 overflow-y-auto/,
      '`<main>` tiene que seguir siendo `flex-1` de un contenedor con alto: es la fuente de la altura'
    )
    assert.match(
      app,
      /className=\{cn\('animate-slide-up', seccion === 'pdv' && 'lg:h-full'\)\}/,
      'el envoltorio de la pantalla tiene que darle `lg:h-full` al PDV (si no, el `h-full` de adentro no resuelve)'
    )
  })

  test('el `<aside>` del carrito se estira: nada de `lg:self-start`', () => {
    // Se mira SOLO el `className` del `<aside>`: así el comentario que explica el bug no cuenta como código.
    const aside = codigo.match(/<aside\s+className=\{?cn\('([^']*)'/)
    assert.ok(aside, 'no se encontró el `<aside>` del carrito en `Pdv.tsx`')
    assert.doesNotMatch(
      aside[1],
      /self-start/,
      '`lg:self-start` deja el `<aside>` en `height: auto` y el `lg:h-full` del carrito deja de resolver'
    )
    assert.match(aside[1], /lg:h-full lg:min-h-0/, 'el `<aside>` del carrito tiene que estirarse a lo alto de la fila')
  })

  test('el celular sigue igual: la hoja scrollea entera y la barra fija queda', () => {
    assert.match(codigo, /max-h-\[88vh\] overflow-y-auto/, 'la hoja del celular sigue con su `max-h`/scroll')
    assert.match(codigo, /fixed inset-x-0 bottom-0 z-30/, 'la barra fija del celular sigue')
  })
})

describe('🖱️ arrastrar un producto del catálogo al carrito (escritorio)', () => {
  // 🔑 **Extra, no camino nuevo**: al soltar se llama a `add()` —la misma función del clic— así que
  // hereda stock, presentación por defecto, promo y la guarda de modo pedido. El clic sigue intacto.
  test('la tarjeta se puede arrastrar y el arrastre lleva el ID, no la foto', () => {
    assert.match(codigo, /draggable=\{!agotado\}/, 'la tarjeta tiene que ser arrastrable (salvo agotada, que además está `disabled`)')
    assert.match(
      codigo,
      /e\.dataTransfer\.setData\('text\/plain', p\.id\)/,
      'el arrastre tiene que llevar el id del producto en `text/plain` (es lo que lee el drop)'
    )
    // ⚠️ Sin `draggable={false}` el navegador arrastra la **foto** (su URL) y el drop se queda sin id.
    assert.match(
      codigo,
      /<img src=\{p\.imagen\} alt=\{p\.nombre\} draggable=\{false\}/,
      'la foto de la tarjeta no puede ser arrastrable: se llevaría la URL de la imagen en vez del producto'
    )
  })

  test('el carrito es la zona de soltado y acepta el drop', () => {
    // Sin `preventDefault()` en `dragOver` el navegador **rechaza** el drop y `onDrop` no llega nunca.
    assert.match(codigo, /onDragOver=\{\(e\) => \{[\s\S]{0,160}?e\.preventDefault\(\)/, 'el carrito necesita `onDragOver` con `preventDefault()`')
    assert.match(codigo, /onDrop=\{\(e\) => \{[\s\S]{0,300}?add\(id\)/, 'el drop tiene que agregar con `add()`, la misma puerta del clic')
  })

  test('🔑 en modo pedido NO se agrega nada: ni por clic ni arrastrando', () => {
    // 📌 En modo pedido el carrito dibuja los items del PEDIDO y `total` es el cotizado, así que lo que
    // entre a `cart` no se ve y **sobrevive como venta fantasma** después de cobrar (`cobrarPedido` no
    // lo vacía). La guarda va en `add()` para que sea la misma puerta para los dos gestos.
    const add = codigo.match(/function add\(id: string\) \{[\s\S]*?\n  \}/)
    assert.ok(add, 'no se encontró `add()` en `Pdv.tsx`')
    assert.match(add[0], /if \(pedidoActivo\) \{[\s\S]{0,200}?return/, '`add()` tiene que negarse mientras haya un pedido activo')
    // Y la guarda va ANTES de tocar `cart`, no después.
    assert.ok(
      add[0].indexOf('pedidoActivo') < add[0].indexOf('setCart'),
      'la guarda de modo pedido tiene que estar antes de escribir en el carrito'
    )
  })
})
