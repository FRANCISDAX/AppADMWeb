/**
 * 🖱️ La rueda del mouse mueve las tiras de pestañas (reporte repetido del usuario: *Auditoría* y
 * *Facturación → Registro SUNAT* «no tienen scroll horizontal»).
 *
 * Las tiras ya tenían `overflow-x-auto`; lo que faltaba era **poder moverlas con un mouse común**: la
 * barra está oculta y la rueda vertical scrollea la página. Acá se fija la regla de la traducción y que
 * el listener global siga registrado.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { CLASE_TIRA, desplazamientoDeRueda } from './tira-scroll.ts'

const aqui = dirname(fileURLToPath(import.meta.url))
const app = readFileSync(join(aqui, '..', 'App.tsx'), 'utf8')
const css = readFileSync(join(aqui, '..', 'index.css'), 'utf8')

const tira = (scrollLeft: number, clientWidth = 400, scrollWidth = 600) => ({ scrollLeft, clientWidth, scrollWidth })

describe('🖱️ la rueda mueve la tira de pestañas', () => {
  test('la rueda vertical avanza la tira y frena el scroll de la página', () => {
    const r = desplazamientoDeRueda(120, 0, tira(0))
    assert.deepEqual(r, { scrollLeft: 120, frenar: true })
  })

  test('al llegar al final, la página vuelve a scrollear (la tira no es una trampa)', () => {
    // Ya está al final: no hay nada que mover ⇒ el evento sigue de largo (frenar: false).
    assert.deepEqual(desplazamientoDeRueda(120, 0, tira(200)), { scrollLeft: 200, frenar: false })
    // Se pasa del final: se recorta en `sobra` y se frena, porque la tira sí se movió.
    assert.deepEqual(desplazamientoDeRueda(999, 0, tira(150)), { scrollLeft: 200, frenar: true })
  })

  test('rueda para arriba: vuelve y no pasa de cero', () => {
    assert.deepEqual(desplazamientoDeRueda(-50, 0, tira(80)), { scrollLeft: 30, frenar: true })
    assert.deepEqual(desplazamientoDeRueda(-999, 0, tira(0)), { scrollLeft: 0, frenar: false })
  })

  test('si la tira no desborda, la rueda es de la página', () => {
    assert.equal(desplazamientoDeRueda(120, 0, tira(0, 400, 400)), null)
    assert.equal(desplazamientoDeRueda(120, 0, tira(0, 400, 380)), null)
  })

  test('un trackpad que ya manda horizontal no se toca', () => {
    // deltaX manda: el navegador ya sabe qué hacer, intervenir sería pelear con el gesto.
    assert.equal(desplazamientoDeRueda(10, -40, tira(0)), null)
    assert.equal(desplazamientoDeRueda(0, 0, tira(0)), null)
  })

  test('🔑 el listener global usa esa regla (no hay una segunda copia en `App.tsx`)', () => {
    assert.ok(app.includes('desplazamientoDeRueda'), 'App.tsx tiene que usar la regla de `lib/tira-scroll.ts`')
    assert.ok(app.includes(CLASE_TIRA), 'App.tsx tiene que buscar la clase de la tira')
    assert.match(app, /addEventListener\('wheel'/, 'el listener de la rueda tiene que estar registrado')
    assert.match(app, /removeEventListener\('wheel'/, 'y hay que sacarlo al desmontar')
    // `passive: false` es obligatorio: con el listener pasivo, `preventDefault()` no hace nada.
    assert.match(app, /addEventListener\('wheel'[^\n]*passive: false/, "el listener de 'wheel' necesita `passive: false`")
  })

  test('la clase de la tira tiene barra fina visible (si no, no hay forma de arrastrarla)', () => {
    assert.match(css, /\.tira-scroll\s*\{/, 'falta el estilo `.tira-scroll` en `index.css`')
    assert.match(css, /\.tira-scroll\s*\{[^}]*scrollbar-width:\s*thin/, 'la barra fina tiene que estar declarada (`scrollbar-width: thin`)')
    assert.match(css, /\.tira-scroll::-webkit-scrollbar\s*\{[^}]*height/, 'Chrome/Edge necesitan `height` en `::-webkit-scrollbar`')
  })
})
