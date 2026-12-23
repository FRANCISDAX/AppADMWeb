/**
 * ⋯ **Acciones de una fila: las dos primeras a la vista y el resto en un menú**.
 *
 * 📌 **Pedido del usuario**: en *Facturación → Registro SUNAT* cada comprobante arrastraba **hasta 9
 * botones** (PDF, A4, Enviar, NC, ND, Enviar a SUNAT, XML, CDR, Pago). La fila era `flex-wrap`, así que
 * en pantalla angosta se apilaban en 2-3 renglones y la lista se volvía larguísima. Ahora se ven las
 * **dos de siempre** (PDF y A4) y el resto vive en un `⋯` — *«a la tercera opción que salga tres puntos y
 * al presionar salgan las demás, tipo menú»*.
 *
 * 🔑 **Una regla, una implementación**: `AccionesDeFila` decide qué queda a la vista (`VISIBLES`) y el
 * `MenuAcciones` dibuja el resto; el menú se cierra al elegir, al hacer clic afuera y con `Escape` (y
 * devuelve el foco al botón). ⚠️ **Solo se muestran las acciones que de verdad aplican** a ese documento:
 * las condiciones viven en la pantalla, acá no se inventa ninguna.
 * ⚠️ No hay dependencia nueva: el menú es un popover propio (el proyecto no trae `dropdown-menu`).
 */
import * as React from 'react'
import { MoreHorizontal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Cuántas acciones quedan a la vista antes del `⋯`. */
export const ACCIONES_VISIBLES = 2

export type AccionMenu = {
  /** Id estable de la acción (para la `key` y para las guardas). */
  id: string
  /** Texto del botón cuando está a la vista. */
  label: React.ReactNode
  /** Texto dentro del menú (si es más claro que el del botón, p. ej. «Compartir A4» vs «Enviar»). */
  labelMenu?: React.ReactNode
  onClick: () => void
  icon?: React.ReactNode
  disabled?: boolean
  title?: string
  className?: string
}

/** Botón de una acción a la vista (PDF, A4). */
export function BotonAccion({ accion }: { accion: AccionMenu }) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={accion.onClick}
      disabled={accion.disabled}
      title={accion.title}
      className={accion.className}
    >
      {accion.icon} {accion.label}
    </Button>
  )
}

/** El `⋯` con las acciones que no entraron a la vista. */
export function MenuAcciones({ acciones, etiqueta = 'Más acciones' }: { acciones: AccionMenu[]; etiqueta?: string }) {
  const [abierto, setAbierto] = React.useState(false)
  const caja = React.useRef<HTMLDivElement>(null)
  const boton = React.useRef<HTMLButtonElement>(null)

  React.useEffect(() => {
    if (!abierto) return
    function alClicarAfuera(e: MouseEvent) {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false)
    }
    function alTeclear(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setAbierto(false)
      boton.current?.focus()
    }
    document.addEventListener('mousedown', alClicarAfuera)
    document.addEventListener('keydown', alTeclear)
    return () => {
      document.removeEventListener('mousedown', alClicarAfuera)
      document.removeEventListener('keydown', alTeclear)
    }
  }, [abierto])

  if (acciones.length === 0) return null

  return (
    <div className="relative" ref={caja}>
      <Button
        ref={boton}
        variant="outline"
        size="sm"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-label={etiqueta}
        title={etiqueta}
        className="px-2"
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>
      {abierto && (
        <div
          role="menu"
          // 📌 «El menú sale muy pegado al lado izquierdo y no se notan los íconos» (usuario): más aire
          // adentro (`p-2` + ítems `px-3 py-2`), un poco más de ancho y el panel separado del botón (`mt-2`).
          className="absolute right-0 z-50 mt-2 w-60 space-y-0.5 rounded-xl border bg-card p-2 shadow-card"
        >
          {acciones.map((a) => (
            <button
              key={a.id}
              role="menuitem"
              type="button"
              disabled={a.disabled}
              title={a.title}
              onClick={() => {
                setAbierto(false)
                a.onClick()
              }}
              // ⚠️ `items-start`: si la etiqueta envuelve, el ícono queda arriba y no centrado.
              className={cn(
                'flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40',
                a.className
              )}
            >
              {/* 🔑 El ícono hereda el COLOR del ítem (nada de gris ni opacidad) y mide lo mismo que la
                  línea de texto (`h-4` = 16 px): se ve, y todas las etiquetas arrancan alineadas. */}
              <span className="flex h-4 w-4 shrink-0 items-center justify-center">{a.icon}</span>
              <span className="min-w-0 flex-1">{a.labelMenu ?? a.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Las dos primeras acciones a la vista y el resto en el `⋯` (si no hay resto, no hay menú). */
export function AccionesDeFila({ acciones }: { acciones: AccionMenu[] }) {
  const visibles = acciones.slice(0, ACCIONES_VISIBLES)
  const resto = acciones.slice(ACCIONES_VISIBLES)
  return (
    // 🔑 **`ml-auto`: el bloque de acciones se pega al borde DERECHO de la fila.** Sin eso, cuando la
    // fila no entra y los botones caen a su propio renglón, quedaban arrancando a la izquierda y el `⋯`
    // (que es `absolute right-0`) abría su menú en el medio de la tarjeta. 📌 El usuario lo vio en
    // *Registro SUNAT* y pidió que quede «similar a las notas de venta, apegado a la derecha».
    <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
      {visibles.map((a) => (
        <BotonAccion key={a.id} accion={a} />
      ))}
      {resto.length > 0 && <MenuAcciones acciones={resto} />}
    </div>
  )
}

export default MenuAcciones
