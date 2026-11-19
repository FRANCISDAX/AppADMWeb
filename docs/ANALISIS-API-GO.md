# Análisis: ¿una API en Go (Cloud Run) delante de Firestore?

**Estado:** análisis previo a cualquier implementación. **No hay código escrito.**
**Fecha:** sesión del análisis. **Autor:** sesión de análisis técnico.
**Para:** decisión conjunta con el socio.

---

## 1. La pregunta

> «Con Go se podrían mejorar las transacciones hacia Firestore: una API para hacer menos consultas, la carga de productos, etc.»

Este documento separa lo que **es cierto**, lo que **no**, y cuánto cuesta cada parte — con los
números de **esta** app, no de un blog.

---

## 2. Qué se propone exactamente

Una pieza nueva entre el navegador y Firestore:

```
Hoy:   Navegador (caja)  ──────────────►  Firestore
       Navegador (caja)  ──────────────►  Firestore
       Celular / PWA     ──────────────►  Firestore

Con:   Navegador (caja)  ─┐
       Navegador (caja)  ─┼─► API Go (1 proceso) ─► Firestore
       Celular / PWA     ─┘      caché + lectura en memoria
```

Hay **tres** cosas distintas que se suelen vender como «una API»:

| Variante | Qué hace | Veredicto |
|---|---|---|
| **A. Proxy por request** | Cada consulta del navegador pasa por la API | 🚫 **No ahorra ni una lectura.** Una lectura es una lectura, la haga quien la haga. Solo agrega un salto y un punto de falla. |
| **B. Caché + fan-out** | La API mantiene **un** listener y sirve a N clientes | ✅ **Baja las lecturas por un factor de N** (N = dispositivos). Es la única variante que cumple lo prometido. |
| **C. Coordinador de escrituras** | Un solo escritor por documento caliente, con cola e idempotencia | 🟡 No baja lecturas; **baja la contención** (`ABORTED`). Es lo último que haría. |

**Este análisis evalúa B y C.** A queda descartada de entrada.

---

## 3. Lo que SÍ mejoraría (con números de este repo)

### 3.1 Lecturas del catálogo — real, pero económicamente irrelevante ⚠️

Hoy: `src/hooks/use-productos.ts:54` abre **un `onSnapshot` del catálogo completo por dispositivo**.

```
Hoy:    4 equipos × 2.000 SKU = 8.000 lecturas al abrir (cada uno su listener)
Con B:  1 listener para todos  = 2.000 lecturas, y los deltas se reparten
```

Pero hay que ser honesto con la plata: con `persistentLocalCache`, un equipo que ya cargó el
catálogo **no vuelve a pagar** esas lecturas salvo recarga o caché frío. Estimando el peor caso
razonable (4 equipos × 2 cargas/día):

```
16.000 lecturas/día ≈ 480.000/mes ≈ US$ 0,14/mes sobre la capa gratuita
```

🔑 **Conclusión: el ahorro de lecturas en esta escala son centavos.** Si alguien justifica la API
con «menos costo de Firestore», el argumento no se sostiene. Se sostiene —si acaso— con latencia y
estabilidad.

### 3.2 Latencia de la venta — el argumento más fuerte, y el más caro

Una transacción del SDK web desde Perú hace **varios viajes** a la región de Firestore
(`beginTransaction` + **una llamada por lectura** + `commit`). `registrarVenta` lee el turno, el
contador, el stock de cada producto y el crédito del cliente: del orden de **5 a 7 viajes**.

| Escenario | RTT | Costo de red de una venta |
|---|---|---|
| Hoy (navegador ↔ Firestore, región EE.UU. desde Perú) | ~150-200 ms | **~0,9-1,4 s** |
| API en la **misma región** que Firestore | navegador→API ~150-200 ms **+** API→Firestore ~1-3 ms | **~0,2-0,25 s** |

⚠️ **Dos advertencias sobre este número**:
1. **Cloud Run no acerca la API al Perú**: si la API está en `us-central1`, el primer viaje sigue
   costando ~150-200 ms. Lo que se ahorra son los **viajes internos** (3 ms en vez de 200 ms).
2. Para cobrar ese ahorro hay que **mover `registrarVenta` al servidor** — es decir, reimplementar
   en Go el pedazo de código con más invariantes del sistema (stock con valorización, contadores,
   bolsillos del turno, crédito, numeración, `limpiarUndefined`…). **Eso no es una API: es un
   segundo sistema de ventas.** Es el riesgo más alto de toda esta discusión y por eso **no lo
   recomiendo**.

### 3.3 Informes y trabajos pesados — real y sin riesgo

Consolidada del día, SIRE (RVIE/RCE), valorización, exportación: hoy corren en una pestaña del
navegador. En la API corren siempre, en streaming, y dejan el resultado calculado. Esto **sí** es
una mejora de estabilidad, y no toca ninguna regla del sistema de ventas.

---

## 4. Lo que NO mejoraría

| Expectativa | Realidad |
|---|---|
| «Más ventas concurrentes» | ❌ **El techo es de Firestore, no del cliente.** Medido: 16 ventas simultáneas bien, rompe a las 32. Cambiar de lenguaje no lo mueve. |
| «Menos `ABORTED`» | ❌ La contención es entre escritores sobre el **mismo documento**. Una API solo la reduce si se convierte en **escritor único** (variante C). |
| «Más rápido el `commit`» | ❌ Firestore no es más rápido porque lo llame Go. |
| «Menos costo de Firestore» | ❌ Ver 3.1: centavos. |

### 🔑 El techo real, y no es de lenguaje

`tblTurnos` guarda `ventasDelTurno` **completo** y se **reescribe entero en cada operación de caja**
(`ventas.ts:351`, `notas.ts:265`, `clientes.ts:351`, `envios.ts:111`, anulación y cobro de crédito).
Firestore sostiene del orden de **1 escritura/segundo por documento** de forma sostenida.

⇒ **El mayor salto de concurrencia disponible en este sistema es un cambio de ESQUEMA** (los items
del turno en subcolección, con el acumulado en el documento padre), **no un cambio de lenguaje**.
Es más barato, más seguro y se puede medir con el arnés del emulador que ya existe. Y hay un bonus:
el límite de 1 MiB del documento del turno (hoy: ~1.036 bytes/venta ⇒ ~1.000 ventas) desaparece.

---

## 5. La decisión que define todo: **con qué credencial** llama la API

| Credencial | `firestore.rules` | Qué implica |
|---|---|---|
| **Service account** (Admin SDK) | 🚫 **Las saltea** | Habría que **reimplementar en Go** `puede(clave, rolesPorDefecto)`, la sesión única, `tblAceptaciones`, «colección nueva nace cerrada»… y `run-reglas.mjs` (77/77) dejaría de cubrir ese camino. **Dos verdades de seguridad** = el defecto que este repo prohíbe. |
| **ID token del usuario** | ✅ **Se aplican** | La API actúa *como el usuario*: no hay escalada de privilegios, la autorización sigue en un solo lugar, el arnés sigue valiendo. ⚠️ Hay que verificar el token (`aud` = proyecto, `iss`, `exp`) y **no confiar en nada que mande el cliente** (precios, totales). |
| **Híbrido** | ✅ en la consulta de permiso | La lectura de autorización va con el token del usuario (las reglas deciden) y el resto con Admin. Funciona, pero es más código y más difícil de auditar. |

🔑 **Recomendación: ID token de usuario.** Es la diferencia entre «dos semanas» y «meses con dos
modelos de seguridad» — y es lo que permite seguir usando `run-reglas.mjs` como prueba.

⚠️ **Punto a verificar en un spike antes de decidir** (no lo verifiqué todavía): que el cliente Go
de Firestore acepte el ID token de Firebase por gRPC. El camino **documentado y seguro** es la API
**REST** con `Authorization: Bearer <idToken>`. Para lecturas alcanza de sobra; para *escrituras*
transaccionales por REST hay más código (`BeginTransaction` + `Commit`), que es otra razón para
**no** mover la venta al servidor.

---

## 6. Cloud Run + rewrite de Hosting (y por qué NO la LAN)

La API en la LAN (`192.168.1.7`) tiene **dos bloqueadores duros ya conocidos**:

- `firebase.json` sirve la app por **HTTPS** con `default-src 'self'`: el navegador **no puede**
  llamar a `http://192.168.1.7` (contenido mixto + CSP). Es la misma trampa anotada para SUNAT.
- Habría que montar **certificado TLS válido + DNS** en el equipo de la LAN, y agregar la IP a
  `connect-src`. Todo eso cae si el equipo se reinicia o cambia de IP.

**Cloud Run lo resuelve por una vía más limpia: un rewrite de Hosting del mismo origen.**

```jsonc
// firebase.json — el rewrite específico SIEMPRE antes del catch-all
"rewrites": [
  { "source": "/api/**", "run": { "serviceId": "appadm-api", "region": "us-central1" } },
  { "source": "**", "destination": "/index.html" }   // el de hoy
]
```

Ventajas concretas:
- **Mismo origen** ⇒ `connect-src 'self'` ya lo permite: **no se toca el CSP**, no hay CORS, no hay
  contenido mixto, no hay certificado que renovar.
- HTTPS gratis, sin exponer nada de la LAN a internet.
- Co-locación con Firestore = los viajes internos son de milisegundos.

Costos:
- `min-instances=0` ⇒ *cold start* de ~200-500 ms en Go (aceptable para informes, **inaceptable para
  el PDV**). `min-instances=1` ⇒ del orden de **US$5-10/mes** por instancia mínima.
- Un servicio más por cliente en el modelo multi-cliente del plan comercial.

---

## 7. Riesgos, en orden de gravedad

1. **Portar el camino de venta** (si se intenta 3.2) — reimplementar los invariantes de caja/fisco.
   *Mitigación: no hacerlo.*
2. **Perder el offline** — hoy el app abre sin internet y lee el catálogo de `persistentLocalCache`
   (documentado y con test-guarda `lib/sesion-offline.test.ts`). Si el catálogo pasa a vivir en la
   memoria de la API, la contingencia cambia de dueño. *Mitigación: la API es aditiva; el PDV
   conserva su lectura directa.*
3. **Dos caminos de lectura del catálogo** (API y `onSnapshot`) que pueden divergir.
   *Mitigación: la API sirve primero **solo** lo público (`/pedido`), no el PDV.*
4. **Un segundo cliente que ignorar** — la RN (`AppAdm`) habla Firestore directo.
5. **Duplicar autorización** si se usa service account (ver §5).

---

## 8. La alternativa más barata que puede ganar

Antes de escribir una línea de Go, dos cosas que no cuestan casi nada y atacan los mismos dolores:

- 🔑 **Región de Firestore.** La ubicación se fija al crear la base y no se puede mover. Si hoy está
  en `us-central1`/`nam5`, **todo** viaje del navegador cuesta ~150-200 ms; `southamerica-east1`
  costaría aproximadamente la mitad. **Para clientes nuevos** es la mejora de latencia más grande
  por cero código. *(Verificar en qué región está la base actual: no lo pude comprobar en esta
  sesión.)*
- 🔑 **Esquema del turno** (subcolección de items): el único arreglo real de **concurrencia** (§4).

---

## 9. Recomendación

| Fase | Qué | Riesgo | Ganancia |
|---|---|---|---|
| **0. Medir** | Lecturas/día por equipo, reintentos por contención/hora, p95 de la venta (con `services/metricas.ts`) | nulo | Decide con datos |
| **1. Catálogo público `/pedido` en la API** | Sirve lo que ya es público (`tblPublico/catalogo`) con ETag + gzip. Los visitantes públicos dejan de tocar Firestore | **bajo** | Real, y valida toda la infraestructura (Hosting → Cloud Run, token, deploy) sin tocar el PDV |
| **2. Trabajos (consolidada, SIRE, respaldo, envío SUNAT)** | Corren siempre, fuera del navegador | bajo | Estabilidad; el hueco más grande del sistema |
| **3. Lecturas del PDV vía API** | Solo si la medición de la fase 0 lo justifica | medio | Latencia de carga |
| **4. Escrituras vía API** | **No hacerlo** salvo decisión explícita y con el port de `registrarVenta` aceptado | **alto** | Latencia de la venta |

**Veredicto:** la afirmación «Go hace más concurrentes las transacciones de Firestore» **es falsa**;
la afirmación «una API puede bajar las consultas» **es verdadera pero vale centavos acá**; la
afirmación «un proceso siempre encendido mejora la estabilidad» **es la única que mueve la aguja**,
y se paga con Go justamente porque el problema no es el lenguaje sino que **hoy no hay nadie en
casa**.

---

## 10. Preguntas abiertas para el socio

1. ¿Aceptamos que el **camino de venta** se queda en el navegador? (Si la respuesta es no, esto deja
   de ser «una API» y pasa a ser un rediseño del núcleo.)
2. ¿Está el presupuesto para `min-instances=1` (~US$5-10/mes) o se acepta el cold start?
3. En el modelo multi-cliente: ¿un Cloud Run por cliente, o uno que sirva a todos? (el
   aislamiento y las reglas cambian)
4. ¿Se cambia el esquema del turno antes o después de la API? (mi orden: **antes**, es lo que más
   concurrencia compra por peso).
