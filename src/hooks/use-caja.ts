import { doc, onSnapshot } from 'firebase/firestore'
import * as React from 'react'
import { COL } from '@/constants/colecciones'
import { db } from '@/lib/firebase'
import type { Caja } from '@/services/cajas'

/**
 * La caja del usuario, **en vivo** (`tblCajas/{cajaId}`), para saber si puede numerar pedidos.
 *
 * 🔑 **Por qué en vivo y no una lectura al abrir**: el código de pedido lo carga el administrador en
 * Configuración → Cajas. Si el vendedor tiene el PDV abierto esperando, un `getDoc` lo dejaría con el
 * aviso hasta recargar; el `onSnapshot` lo limpia solo en cuanto el admin guarda.
 *
 * ⚠️ **Tres estados, no dos** (el mismo criterio que el panel de Yape): `cargando` en `true` mientras
 * no llegó el primer valor. Sin eso, la pantalla mostraría «la caja ya no existe» durante el instante
 * en que todavía no leyó nada — un aviso falso sobre un dato que no se conoce.
 *
 * Sin `cajaId` no se abre ningún listener y la respuesta es inmediata: `{ caja: null, cargando: false }`
 * (el usuario no tiene caja, que es justo lo que la pantalla tiene que decir).
 */
export function useCaja(cajaId: string | null | undefined): { caja: Caja | null; cargando: boolean } {
  // El id viaja **con** la caja: así «listo» es `estado.id === cajaId` y no hace falta poner
  // `cargando` a mano dentro del efecto (que dispararía el warning de `set-state-in-effect`).
  const [estado, setEstado] = React.useState<{ id: string; caja: Caja | null }>({ id: '', caja: null })
  const id = String(cajaId ?? '').trim()

  React.useEffect(() => {
    if (!id) return
    const unsub = onSnapshot(
      doc(db, COL.CAJAS, id),
      (snap) => {
        setEstado({ id, caja: snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Caja, 'id'>) } as Caja) : null })
      },
      (err) => {
        // Sin conexión o sin permiso: se trata como «no se pudo leer». El servicio vuelve a validar
        // igual al crear el pedido, así que esto no puede dejar pasar un pedido sin caja.
        console.error('❌ Error escuchando la caja del usuario:', err)
        setEstado({ id, caja: null })
      }
    )
    return () => unsub()
  }, [id])

  if (!id) return { caja: null, cargando: false }
  const cargando = estado.id !== id
  return { caja: cargando ? null : estado.caja, cargando }
}
