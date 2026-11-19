/**
 * **La imagen de un producto: cuánto pesa y con qué se guarda** — la regla única.
 *
 * 📌 **El problema medido en producción (sesión actual)**: el catálogo pesa **8,07 MB y 8,05 MB son
 * fotos** (99,7%). Los 40 productos sin fotos pesan **21,7 KB**. Las fotos son **JPEG 1800×1800**
 * (~210 KB cada una) y viajan a **cada equipo en cada recarga** porque `useProductos()` suscribe el
 * catálogo completo. Firestore factura **por documento leído, no por byte**, así que esto **no se ve
 * en la factura**: se paga en segundos de espera y en datos móviles del local.
 *
 * ⚠️ **Y hay un techo duro**: Firestore rechaza un documento de más de **1 MiB**. Hoy el producto más
 * pesado está en **320 KB (31%)**: una foto de celular de 3 MB en base64 (~4 MB) **no se puede
 * guardar**. Esta función existe para que eso no pase.
 *
 * 🔑 **Una sola implementación**: había dos copias del mismo helper (Inventario y Configuración),
 * recortando a 600 px y codificando **JPEG**. Acá vive la regla, y las dos pantallas la usan.
 *
 * ⚠️ **El defecto también vive en la RN (`AppAdm`)**, que es quien sube las 1800×1800: arreglar sólo
 * el web no cambia el promedio. El criterio a replicar allá es el de este módulo.
 *
 * La parte pura (el plan, las validaciones, el formato) se testea con el runner nativo; el canvas y el
 * `FileReader` viven al final, en funciones que sólo tocan las pantallas.
 */

/** Lado del cuadrado al que se recorta la foto (el `Producto.imagen` es un cuadrado). */
export const LADO_IMAGEN = 600

/** Calidad de recodificación. Con WebP, 0,75 a 600 px da ~20-30 KB. */
export const CALIDAD_IMAGEN = 0.75

/** Por encima de esto la foto es sospechosa y la pantalla lo avisa: 40 productos así son 4 MB. */
export const PESO_RECOMENDADO = 100 * 1024

/**
 * Tope del archivo de entrada. No es por gusto: leer 30 MB en base64 congela la pestaña del cajero
 * (y en el celular la mata). Se rechaza **antes** de leer.
 */
export const PESO_MAXIMO_ARCHIVO = 12 * 1024 * 1024

/** Lo que el navegador sabe decodificar de forma confiable. HEIC/HEIF (iPhone) queda afuera. */
export const TIPOS_ACEPTADOS = ['image/jpeg', 'image/png', 'image/webp'] as const

export type PlanImagen = {
  /** Lado final del cuadrado, en px. Nunca agranda: una foto de 300 px queda en 300. */
  lado: number
  /** Calidad de la codificación (0-1). */
  calidad: number
  /** Formato de salida. WebP primero; las pantallas caen a JPEG si el navegador no lo soporta. */
  formato: 'image/webp' | 'image/jpeg'
}

/**
 * **El plan**: a qué lado se recorta y con qué calidad. Nunca agranda (agrandar una foto chica la
 * hace pesar más sin verse mejor) y siempre recorta al **cuadrado central**, que es lo que la
 * tarjeta del PDV sabe dibujar.
 */
export function planDeImagen(ancho: number, alto: number, opciones: { lado?: number; calidad?: number } = {}): PlanImagen {
  const ladoMax = Math.max(1, Math.floor(Number(opciones.lado) || LADO_IMAGEN))
  const calidad = normalizarCalidad(opciones.calidad ?? CALIDAD_IMAGEN)
  const menor = Math.min(Math.max(1, Math.floor(Number(ancho) || 0)), Math.max(1, Math.floor(Number(alto) || 0)))
  return { lado: Math.min(ladoMax, menor), calidad, formato: 'image/webp' }
}

/** Calidad válida entre 0,1 y 1 (un `0` accidental dejaría la foto negra). */
export function normalizarCalidad(valor: unknown): number {
  const n = Number(valor)
  if (!Number.isFinite(n) || n <= 0) return CALIDAD_IMAGEN
  return Math.min(1, Math.max(0.1, n))
}

/** ¿Se puede usar este archivo? Devuelve el motivo en castellano cuando no. */
export function esImagenAceptada(tipo: string, bytes: number): { ok: true } | { ok: false; motivo: string } {
  const t = String(tipo || '').toLowerCase()
  if (!(TIPOS_ACEPTADOS as readonly string[]).includes(t)) {
    const esHeic = /hei[cf]/.test(t) || t === ''
    return {
      ok: false,
      motivo: esHeic
        ? 'Ese formato (HEIC/HEIF) no se puede leer en la caja. Convertí la foto a JPG o PNG y volvé a subirla.'
        : 'La imagen tiene que ser JPG, PNG o WebP.',
    }
  }
  if (!Number.isFinite(bytes) || bytes <= 0) return { ok: false, motivo: 'El archivo está vacío.' }
  if (bytes > PESO_MAXIMO_ARCHIVO) {
    return { ok: false, motivo: `La foto pesa ${formatoPeso(bytes)}; el máximo son ${formatoPeso(PESO_MAXIMO_ARCHIVO)}.` }
  }
  return { ok: true }
}

/** Bytes reales de un `data:` URL (descuenta el relleno `=` del base64). */
export function bytesDeDataUrl(dataUrl: string): number {
  const coma = String(dataUrl || '').indexOf(',')
  if (coma < 0) return 0
  const b64 = dataUrl.slice(coma + 1)
  const relleno = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((b64.length * 3) / 4) - relleno)
}

/** Peso legible para la pantalla: `21 KB`, `1,4 MB`. */
export function formatoPeso(bytes: number): string {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '0 KB'
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

/** ¿Esta foto conviene reemplazarla? (la pantalla lo avisa en la ficha del producto) */
export function esImagenPesada(bytes: number): boolean {
  return Number(bytes) > PESO_RECOMENDADO
}

/** Cuánto se ahorró, para el aviso: `-88%`. Devuelve `''` si no se achicó. */
export function ahorroDeImagen(antes: number, despues: number): string {
  if (!Number.isFinite(antes) || !Number.isFinite(despues) || antes <= 0 || despues >= antes) return ''
  return `-${Math.round((1 - despues / antes) * 100)}%`
}

// ─── Parte DOM (canvas) — sólo la llaman las pantallas ───────────────────────────────────────────

export type ImagenPreparada = {
  dataUrl: string
  /** Bytes del resultado (lo que se guarda en Firestore). */
  bytes: number
  /** Bytes del archivo original (para poder decir cuánto se achicó). */
  bytesOriginales: number
  lado: number
  /** `true` si hubo que recodificar (siempre, salvo que el navegador no dé canvas). */
  recodificada: boolean
}

/**
 * Recorta al cuadrado central y recodifica a WebP (o JPEG si el navegador no lo soporta).
 *
 * ⚠️ **Lanza con un mensaje en castellano** (tipo o tamaño inválido, archivo ilegible): las dos
 * pantallas lo muestran tal cual en el toast.
 */
export function prepararImagen(file: File, opciones: { lado?: number; calidad?: number } = {}): Promise<ImagenPreparada> {
  const validacion = esImagenAceptada(file?.type ?? '', file?.size ?? 0)
  if (!validacion.ok) return Promise.reject(new Error(validacion.motivo))

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'))
    reader.onload = () => {
      cargarYRecodificar(String(reader.result || ''), file.size, opciones).then(resolve, reject)
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Lo mismo pero partiendo de una imagen que **ya está guardada** (`data:image/...`).
 *
 * 🔑 **Por qué existe**: el ajuste no puede depender de que alguien **vuelva a elegir el archivo**.
 * Las 39 fotos de 1800×1800 las subió la app móvil antes de esta regla; editar cualquiera de esos
 * productos (el precio, el stock) sin tocar la imagen la dejaba igual de pesada **para siempre**.
 * Ahora el guardado la recodifica sola.
 */
export function prepararDesdeDataUrl(dataUrl: string, opciones: { lado?: number; calidad?: number } = {}): Promise<ImagenPreparada> {
  const bytesOriginales = bytesDeDataUrl(dataUrl)
  if (!String(dataUrl || '').startsWith('data:image/')) {
    return Promise.reject(new Error('La imagen guardada no tiene un formato reconocible'))
  }
  if (bytesOriginales > PESO_MAXIMO_ARCHIVO) {
    return Promise.reject(new Error(`La imagen guardada pesa ${formatoPeso(bytesOriginales)} y no se puede procesar`))
  }
  return cargarYRecodificar(String(dataUrl), bytesOriginales, opciones)
}

/** El canvas compartido por las dos puertas (archivo nuevo y foto ya guardada). */
function cargarYRecodificar(src: string, bytesOriginales: number, opciones: { lado?: number; calidad?: number }): Promise<ImagenPreparada> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('La imagen está dañada o no se puede decodificar'))
    img.onload = () => {
      const plan = planDeImagen(img.width, img.height, opciones)
      const canvas = document.createElement('canvas')
      canvas.width = plan.lado
      canvas.height = plan.lado
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('El navegador no pudo preparar la imagen'))
      const minimo = Math.min(img.width, img.height)
      // recorte cuadrado centrado
      ctx.drawImage(img, (img.width - minimo) / 2, (img.height - minimo) / 2, minimo, minimo, 0, 0, plan.lado, plan.lado)

      // WebP primero; si el navegador no lo soporta devuelve PNG y se cae a JPEG.
      let dataUrl = canvas.toDataURL(plan.formato, plan.calidad)
      if (!dataUrl.startsWith(`data:${plan.formato}`)) dataUrl = canvas.toDataURL('image/jpeg', plan.calidad)

      resolve({ dataUrl, bytes: bytesDeDataUrl(dataUrl), bytesOriginales, lado: plan.lado, recodificada: true })
    }
    img.src = src
  })
}

/**
 * **¿Hay que recodificar esta foto ya guardada al guardar el producto?** — la condición, en un solo lugar.
 *
 * Sólo cuando **supera el peso recomendado**. Una foto de 20 KB en WebP no se toca: recodificarla otra
 * vez la degradaría sin ganar nada. Y una foto **sin formato reconocible** (o vacía) tampoco: no hay
 * nada que procesar.
 */
export function convieneRecodificar(imagenGuardada: string): boolean {
  if (!String(imagenGuardada || '').startsWith('data:image/')) return false
  return esImagenPesada(bytesDeDataUrl(imagenGuardada))
}
