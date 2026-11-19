/**
 * Tests de la regla de la imagen del producto (`lib/imagen.ts`).
 *
 * Runner nativo de Node: `npm test`. Sólo se prueba la **parte pura**: el canvas lo ejercita el navegador.
 *
 * De dónde salen estos casos (medición de producción, sesión actual):
 *   · el catálogo pesa **8,07 MB y 8,05 MB son fotos** (40 productos); sin fotos son **21,7 KB**;
 *   · las fotos son **JPEG 1800×1800** (~210 KB) y **las sube la app móvil**, no el web;
 *   · el producto más pesado está en **320 KB (31% de 1 MiB)**: una foto de celular de 3 MB **no se
 *     puede guardar** porque Firestore rechaza documentos de más de 1 MiB.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  CALIDAD_IMAGEN,
  LADO_IMAGEN,
  PESO_MAXIMO_ARCHIVO,
  PESO_RECOMENDADO,
  ahorroDeImagen,
  bytesDeDataUrl,
  convieneRecodificar,
  esImagenAceptada,
  esImagenPesada,
  formatoPeso,
  normalizarCalidad,
  planDeImagen,
} from './imagen.ts'

describe('planDeImagen — recorta al cuadrado y NUNCA agranda', () => {
  it('una foto de celular grande baja al lado de la constante', () => {
    // Es el caso real: 1800×1800 (lo que sube la RN) ⇒ 600.
    const plan = planDeImagen(1800, 1800)
    assert.equal(plan.lado, LADO_IMAGEN)
    assert.equal(plan.calidad, CALIDAD_IMAGEN)
    assert.equal(plan.formato, 'image/webp')
  })

  it('un rectángulo se recorta por el lado MENOR (nunca deforma)', () => {
    assert.equal(planDeImagen(4000, 800).lado, 600, 'el lado menor pasa de 600 ⇒ baja a 600')
    assert.equal(planDeImagen(800, 300).lado, 300, 'el lado menor es 300 ⇒ queda 300')
  })

  it('⚠️ una foto chica NO se agranda: agrandarla pesa más y no se ve mejor', () => {
    assert.equal(planDeImagen(200, 200).lado, 200)
    assert.equal(planDeImagen(203, 203).lado, 203)
  })

  it('un lado mayor que el otro se recorta por el menor, sea cual sea el orden', () => {
    assert.equal(planDeImagen(1800, 900).lado, 600)
    assert.equal(planDeImagen(900, 1800).lado, 600)
  })

  it('valores basura no rompen el plan', () => {
    assert.equal(planDeImagen(0, 0).lado, 1)
    assert.equal(planDeImagen(-5, 300).lado, 1)
    assert.equal(planDeImagen(Number.NaN, Number.NaN).lado, 1)
  })

  it('el lado y la calidad son configurables', () => {
    const plan = planDeImagen(2000, 2000, { lado: 300, calidad: 0.5 })
    assert.equal(plan.lado, 300)
    assert.equal(plan.calidad, 0.5)
  })
})

describe('normalizarCalidad — un 0 accidental dejaría la foto negra', () => {
  it('0, vacío o basura caen a la calidad por defecto', () => {
    assert.equal(normalizarCalidad(0), CALIDAD_IMAGEN)
    assert.equal(normalizarCalidad(undefined), CALIDAD_IMAGEN)
    assert.equal(normalizarCalidad(''), CALIDAD_IMAGEN)
    assert.equal(normalizarCalidad(Number.NaN), CALIDAD_IMAGEN)
  })

  it('se recorta al rango útil', () => {
    assert.equal(normalizarCalidad(5), 1)
    assert.equal(normalizarCalidad(0.01), 0.1)
    assert.equal(normalizarCalidad(0.75), 0.75)
  })
})

describe('esImagenAceptada — se rechaza ANTES de leer, no después', () => {
  it('JPG, PNG y WebP pasan', () => {
    for (const tipo of ['image/jpeg', 'image/png', 'image/webp']) {
      assert.equal(esImagenAceptada(tipo, 500 * 1024).ok, true, tipo)
    }
  })

  it('⚠️ HEIC (la foto del iPhone) se rechaza con un motivo accionable', () => {
    const r = esImagenAceptada('image/heic', 1024)
    assert.equal(r.ok, false)
    if (!r.ok) {
      assert.match(r.motivo, /HEIC/)
      assert.match(r.motivo, /JPG/, 'tiene que decir qué hacer, no sólo que falló')
    }
  })

  it('un PDF o un video no son imágenes', () => {
    const r = esImagenAceptada('application/pdf', 1024)
    assert.equal(r.ok, false)
    if (!r.ok) assert.match(r.motivo, /JPG, PNG o WebP/)
  })

  it('⚠️ un archivo gigante se rechaza antes de leerlo (congelaría la pestaña)', () => {
    const r = esImagenAceptada('image/jpeg', PESO_MAXIMO_ARCHIVO + 1)
    assert.equal(r.ok, false)
    if (!r.ok) assert.match(r.motivo, /máximo/)
    assert.equal(esImagenAceptada('image/jpeg', PESO_MAXIMO_ARCHIVO).ok, true, 'el límite exacto pasa')
  })

  it('un archivo vacío no es una imagen', () => {
    assert.equal(esImagenAceptada('image/jpeg', 0).ok, false)
  })

  it('un archivo real de 3 MB (foto de celular) pasa la validación: se achica, no se rechaza', () => {
    // Es el caso que hoy rompe el guardado por el límite de 1 MiB: tiene que poder entrar y salir chico.
    assert.equal(esImagenAceptada('image/jpeg', 3 * 1024 * 1024).ok, true)
  })
})

describe('bytesDeDataUrl — cuánto va a pesar de verdad en Firestore', () => {
  it('descuenta el relleno del base64', () => {
    // 'AAA=' son 2 bytes; 'AAAA' son 3; 'AAAAAA==' son 4.
    assert.equal(bytesDeDataUrl('data:image/webp;base64,AAA='), 2)
    assert.equal(bytesDeDataUrl('data:image/webp;base64,AAAA'), 3)
    assert.equal(bytesDeDataUrl('data:image/jpeg;base64,AAAAAA=='), 4)
  })

  it('sin coma o vacío devuelve 0 (no un número inventado)', () => {
    assert.equal(bytesDeDataUrl(''), 0)
    assert.equal(bytesDeDataUrl('no-es-un-data-url'), 0)
  })
})

describe('formatoPeso y esImagenPesada — lo que ve el admin', () => {
  it('formatea KB y MB', () => {
    assert.equal(formatoPeso(21 * 1024), '21 KB')
    assert.equal(formatoPeso(21.7 * 1024), '22 KB')
    assert.equal(formatoPeso(1.4 * 1024 * 1024), '1,4 MB')
    assert.equal(formatoPeso(0), '0 KB')
  })

  it('⚠️ marca pesada la foto de 210 KB que hoy tiene el catálogo', () => {
    assert.equal(esImagenPesada(210 * 1024), true)
    assert.equal(esImagenPesada(PESO_RECOMENDADO), false, 'el límite exacto no es «pesada»')
    assert.equal(esImagenPesada(25 * 1024), false)
  })
})

describe('ahorroDeImagen — el texto del aviso', () => {
  it('dice el porcentaje cuando se achicó', () => {
    assert.equal(ahorroDeImagen(211 * 1024, 25 * 1024), '-88%')
  })

  it('no dice nada cuando no se achicó (no se inventa un ahorro)', () => {
    assert.equal(ahorroDeImagen(25 * 1024, 25 * 1024), '')
    assert.equal(ahorroDeImagen(25 * 1024, 40 * 1024), '')
    assert.equal(ahorroDeImagen(0, 10), '')
  })
})

describe('convieneRecodificar — el ajuste al GUARDAR (no sólo al subir)', () => {
  // Pregunta del usuario: «¿qué pasa si creo o modifico un producto, no debería hacerse ese ajuste?».
  // Antes el ajuste dependía de elegir un archivo nuevo: un producto con la foto de 1800×1800 se
  // quedaba pesado para siempre al editarle otra cosa.
  const dataUrlDe = (bytes: number) => 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil((bytes * 4) / 3))

  it('una foto guardada y PESADA se recodifica al guardar', () => {
    assert.equal(convieneRecodificar(dataUrlDe(211 * 1024)), true)
  })

  it('una foto ya liviana NO se toca (recodificarla la degradaría sin ganar nada)', () => {
    assert.equal(convieneRecodificar(dataUrlDe(20 * 1024)), false)
  })

  it('vacía, sin formato o sin nada: no hay nada que procesar', () => {
    assert.equal(convieneRecodificar(''), false)
    assert.equal(convieneRecodificar('https://algo/foto.jpg'), false)
    assert.equal(convieneRecodificar('data:image/png;base64,'), false)
  })
})
