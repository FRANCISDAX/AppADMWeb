/**
 * **Bajar el XML y el CDR de un comprobante ya enviado a SUNAT** (03/10/2026) — como fila de botones.
 *
 * 🔑 **Por qué**: el contador pide dos cosas cuando algo no cuadra — el **XML** que se declaró y el **CDR**
 * (la constancia de que SUNAT aceptó). Están a un clic, si el usuario tiene el permiso.
 *
 * 🔑 **Las acciones las arma `useAccionesArchivosSunat()`** (`hooks/use-acciones-sunat.ts`) y son las
 * mismas que usa el `⋯` de las filas de *Registro SUNAT*: acá solo se dibujan como botones, porque un
 * archivo de componentes no debe exportar funciones sueltas (`react(only-export-components)`).
 *
 * ⚠️ **No lee nada de la base**: los archivos viajan dentro del comprobante (`sunat.xml` / `sunat.cdr`).
 * ⚠️ **El permiso es `descargarXmlSunat`** (ADMIN y GERENTE por defecto, asignable por usuario).
 */
import { Download } from 'lucide-react'

import { useAccionesArchivosSunat, type DocumentoConArchivos } from '@/hooks/use-acciones-sunat'
import { Button } from '@/components/ui/button'

export type { DocumentoConArchivos }

export function DescargarArchivosSunat({ doc, ruc }: { doc: DocumentoConArchivos; ruc?: string }) {
  const acciones = useAccionesArchivosSunat(doc, ruc)
  if (acciones.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {acciones.map((a) => (
        <Button key={a.id} size="sm" variant="outline" title={a.title} className="h-7 px-2 text-[11px]" onClick={a.onClick}>
          {a.icon} {a.label}
          <Download className="ml-1 h-3 w-3 opacity-60" />
        </Button>
      ))}
    </div>
  )
}

export default DescargarArchivosSunat
