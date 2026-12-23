/**
 * **Las acciones de XML y CDR de un comprobante ya enviado a SUNAT** (una sola implementación).
 *
 * 🔑 **Por qué un hook aparte**: `DescargarArchivosSunat.tsx` es un componente y las acciones también
 * las necesita el `⋯` de las filas de *Registro SUNAT* (`components/ui/menu-acciones.tsx`). Un archivo
 * de componentes no debería exportar funciones sueltas (Fast Refresh: `react(only-export-components)`),
 * así que la lógica —con su permiso, sus archivos y la descarga **sin BOM**— vive acá y los dos la usan.
 *
 * ⚠️ **El permiso es `descargarXmlSunat`** (ADMIN y GERENTE por defecto, asignable por usuario): sin él
 * la lista sale vacía y no se dibuja nada.
 * ⚠️ **No lee la base**: los archivos viajan dentro del documento (`sunat.xml` / `sunat.cdr`).
 */
import * as React from 'react'
import { FileCheck2, FileCode2 } from 'lucide-react'

import { usePermisos } from '@/context/permisos'
import { descargarArchivo } from '@/lib/audit'
import { archivosDeDocumento, descripcionArchivo, pareceXml, type DatosUbicables } from '@/lib/archivos-sunat'
import type { AccionMenu } from '@/components/ui/menu-acciones'

export type DocumentoConArchivos = DatosUbicables & {
  tipoDoc?: string
  numero?: number
  sunat?: { serie?: string; numero?: number; xml?: string; cdr?: string | null } | null
}

type Archivo = ReturnType<typeof archivosDeDocumento>[number]

/** Baja un archivo del comprobante, avisando si el contenido no parece un XML. */
function bajar(a: Archivo) {
  if (!pareceXml(a.contenido)) {
    // No se baja un archivo roto sin decirlo: mejor un aviso que un XML que el contador no puede abrir.
    console.error(`❌ El archivo ${a.nombre} no parece un XML`)
    alert(`El archivo ${a.nombre} no se pudo leer bien. Avisá al soporte.`)
    return
  }
  // ⚠️ `bom: false`: el XML tiene que salir tal cual se declaró (con BOM es inválido).
  descargarArchivo(a.contenido, a.nombre, 'application/xml;charset=utf-8;', { bom: false })
}

/** XML y CDR de un comprobante como acciones (para el `⋯` o para una fila de botones). */
export function useAccionesArchivosSunat(doc: DocumentoConArchivos, ruc?: string): AccionMenu[] {
  const { tienePermiso } = usePermisos()
  const permitido = tienePermiso('descargarXmlSunat')
  return React.useMemo(() => {
    if (!permitido) return []
    const archivos = archivosDeDocumento({ ...doc, ruc: ruc || doc.ruc })
    return archivos.map((a) => ({
      id: `archivo-${a.clase}`,
      label: a.clase === 'cdr' ? 'CDR' : 'XML',
      labelMenu: a.clase === 'cdr' ? 'Descargar CDR' : 'Descargar XML',
      icon: a.clase === 'cdr' ? <FileCheck2 className="h-3.5 w-3.5" /> : <FileCode2 className="h-3.5 w-3.5" />,
      title: descripcionArchivo(a),
      onClick: () => bajar(a),
    }))
  }, [doc, ruc, permitido])
}
