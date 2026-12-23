import { ClipboardList, CloudUpload, Download, FileDown, FileMinus, FilePlus, FileText, HandCoins, Loader2, Printer, Receipt, Send, Share2, Smartphone, Trash2, UserRound, Wallet } from 'lucide-react'
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore'
import * as React from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useConfiguracion } from '@/hooks/use-configuracion'
import { usePermisos } from '@/context/permisos'
import { useAuth } from '@/context/auth'
import { usePaginacionFirestore } from '@/hooks/use-paginacion-firestore'
import { abrirPDFComprobante } from '@/lib/pdf'
import { abrirPDFComprobanteA4, compartirPDFComprobanteA4 } from '@/lib/comprobante-a4'
import { exportarExcel } from '@/lib/excel'
import { useNotifications } from '@/components/notifications'
import { enviarDocumentoASunat, enviarNotaASunat } from '@/services/sunat'
import { anularNotaVenta, obtenerPedidosDelMes } from '@/services/ventas'
import { codigoDePedido, comprobanteDePedido, estadoPedido, pedidosVisiblesPara, resumenPedidos, type PedidoEnLista } from '@/lib/pedidos'
import { corregirTipoPago } from '@/services/reportes'
import { TIPOS_NOTA_SUNAT } from '@/constants/tributario'
import { crearNotaCreditoDebito } from '@/services/notas'
import { buscarTurnoAbierto } from '@/services/turnos'
import { generarConsolidado } from '@/services/consolidado'
import { ListaPaginada } from '@/components/ListaPaginada'
import { useAccionesArchivosSunat } from '@/hooks/use-acciones-sunat'
import { AccionesDeFila, type AccionMenu } from '@/components/ui/menu-acciones'
import { ReporteAvisosYape } from '@/components/ReporteAvisosYape'
import { PaginadorControles } from '@/components/PaginadorControles'
import { EditarClienteModal } from '@/components/EditarClienteModal'
import { COL } from '@/constants/colecciones'
import { db } from '@/lib/firebase'
import { cn } from '@/lib/utils'
import { revisionEdicionCliente } from '@/lib/edicion-cliente'
import { claseDeDocumento, etiquetaDeClase, leyendaDeRetiro } from '@/lib/retiro'
import { obtenerCreditos } from '@/services/clientes'
import { esCreditoConSaldo, pendienteDeVenta, diasDesde } from '@/lib/credito'
import { obtenerComprasPorPagar, type CompraPorPagar } from '@/services/compras'
import { esCompraConSaldo, pendienteDeCompra } from '@/lib/credito-proveedor'

const fmt = (n: number) => 'S/ ' + (n ?? 0).toFixed(2)
const PAGE = 25

const SUNAT_TIPOS = [
  { key: 'BOLETA', label: 'Boletas', color: '#FF9800' },
  { key: 'FACTURA', label: 'Facturas', color: '#4CAF50' },
  { key: 'NC', label: 'Notas Crédito', color: '#FF9800' },
  { key: 'ND', label: 'Notas Débito', color: '#E91E63' },
  // 🔑 Un retiro sin cobro tiene serie y correlativo de boleta/factura y **se declara a SUNAT**: se
  // lista acá con su estado y su botón «Enviar» (el tipo interno `RETIRO` es solo para no contarlo
  // como venta en los reportes).
  { key: 'RETIRO', label: 'Retiros sin cobro', color: '#EC4899' },
] as const

type Doc = {
  id: string
  tipoDoc?: string
  serie?: string
  numero?: number
  serieNumero?: string
  anioMes?: string
  fecha?: string
  createdAt?: string
  estado?: string
  venta?: { total?: number; cliente_nombre?: string; cliente_dni?: string; tipoPago?: string; cobrado?: number; items?: any[]; fecha?: string; referencia?: string; cajero?: string; comprobante?: string; motivoRetiro?: { id?: string; leyenda?: string } }
  // 🔑 `xml` y `cdr` son los archivos del envío, **en base64 dentro del propio comprobante** (los baja
  // `DescargarArchivosSunat` con el permiso `descargarXmlSunat`). Llegan solos en la lectura: no hay que
  // pedirlos aparte ni tocar ninguna regla.
  sunat?: { estado?: string; consolidado?: boolean; cdrCode?: number; cdrDesc?: string; error?: string; hash?: string; duplicado?: boolean; documentoConsolidadoId?: string; serie?: string; numero?: number; xml?: string; cdr?: string | null }
}

const SUNAT_ESTADO: Record<string, { variant: 'success' | 'destructive' | 'warning' | 'secondary'; label: string }> = {
  aceptado: { variant: 'success', label: 'Enviado' },
  rechazado: { variant: 'destructive', label: 'Rechazado' },
  error: { variant: 'destructive', label: 'Error' },
  enviando: { variant: 'warning', label: 'Enviando…' },
  pendiente: { variant: 'secondary', label: 'Pendiente' },
}
const estadoSunat = (estado?: string) => SUNAT_ESTADO[(estado || 'pendiente').toLowerCase()] ?? SUNAT_ESTADO.pendiente

const badgeSunat = (d: Doc) => {
  const st = estadoSunat(d.sunat?.estado)
  const cdr = d.sunat?.cdrCode
  const label = cdr !== undefined && cdr !== null ? `${st.label} · CDR ${cdr}` : st.label
  const tooltip = d.sunat?.cdrDesc || d.sunat?.error || ''
  return { variant: st.variant, label, tooltip }
}

const nvBoleta = (d: Doc) => {
  const idc = d.sunat?.documentoConsolidadoId
  if (!idc) return null
  return String(idc).replace(/^BOLETA-/i, '')
}

function mesDeHoy() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function Reportes() {
  const { config: cfg } = useConfiguracion()
  const { tienePermiso, nombre: nombreUsuario, serieBoleta, serieBoletaNC, serieBoletaND, serieFacturaNC, serieFacturaND } = usePermisos()
  const { user } = useAuth()
  const { toast, confirm } = useNotifications()
  // Scope por usuario: si no tiene 'verTodo', solo ve sus propios documentos.
  const verTodo = tienePermiso('verTodo')
  const miUid = verTodo ? '' : (user?.uid || '')
  const [tab, setTab] = React.useState<'nv' | 'consolidado' | 'sunat' | 'pedidos' | 'yape' | 'creditos' | 'porpagar'>('nv')
  const [filtroTipo, setFiltroTipo] = React.useState<'BOLETA' | 'FACTURA' | 'NC' | 'ND' | 'RETIRO'>('BOLETA')
  const [mes, setMes] = React.useState(mesDeHoy())
  const [notaDoc, setNotaDoc] = React.useState<Doc | null>(null)
  const [notaTipo, setNotaTipo] = React.useState<'NC' | 'ND'>('NC')
  const [notaMotivo, setNotaMotivo] = React.useState('01')
  const [notaAfectaStock, setNotaAfectaStock] = React.useState(true)
  const [creandoNota, setCreandoNota] = React.useState(false)
  const [enviandoId, setEnviandoId] = React.useState<string | null>(null)
  /** Documento cuyo A4 se está generando (deshabilita los dos botones de A4 mientras trabaja). */
  const [a4Id, setA4Id] = React.useState<string | null>(null)
  const [nvsDelDia, setNvsDelDia] = React.useState<Doc[]>([])
  const [anularDoc, setAnularDoc] = React.useState<Doc | null>(null)
  const [anularMotivo, setAnularMotivo] = React.useState('')
  const [corregirDoc, setCorregirDoc] = React.useState<Doc | null>(null)
  const [corregirTipo, setCorregirTipo] = React.useState<'efectivo' | 'transferencia'>('efectivo')
  const [corregirRef, setCorregirRef] = React.useState('')
  /** Nota de venta cuyo cliente se está corrigiendo (modal). */
  const [clienteDoc, setClienteDoc] = React.useState<Doc | null>(null)
  const [procesando, setProcesando] = React.useState(false)
  const [consolidando, setConsolidando] = React.useState(false)
  const [refreshConsol, setRefreshConsol] = React.useState(0)
  // ─── Pedidos: listado con su ciclo de vida (creado → cobrado / eliminado) ───
  const [pedidos, setPedidos] = React.useState<PedidoEnLista[]>([])
  const [cargandoPedidos, setCargandoPedidos] = React.useState(false)
  const [filtroEstadoPedido, setFiltroEstadoPedido] = React.useState<'todos' | 'pendiente' | 'cobrado' | 'eliminado'>('todos')
  // ─── Créditos: la cartera por cobrar (todos los meses por defecto) ───────────────────────────
  /**
   * `null` = todavía no llegó ⇒ el «cargando» se **deriva**, no se sincroniza con un efecto.
   * `ahora` se guarda **con los datos** (se toma al cargar): así la antigüedad de cada deuda se
   * calcula sobre un reloj fijo y no se llama a `Date.now()` en cada render.
   */
  const [creditos, setCreditos] = React.useState<{ docs: Doc[]; ahora: number } | null>(null)
  const [soloConSaldo, setSoloConSaldo] = React.useState(true)
  const [creditosTodosLosMeses, setCreditosTodosLosMeses] = React.useState(true)
  const [buscaCredito, setBuscaCredito] = React.useState('')
  // ─── Por pagar: cuentas por pagar a proveedores (compras hechas «por pagar») ────────────────
  const [porPagar, setPorPagar] = React.useState<{ docs: CompraPorPagar[]; ahora: number } | null>(null)
  const [soloPendientes, setSoloPendientes] = React.useState(true)
  const [porPagarTodosLosMeses, setPorPagarTodosLosMeses] = React.useState(true)
  const [buscaProveedor, setBuscaProveedor] = React.useState('')

  const [añoMesTarget] = React.useMemo(() => {
    const [y, m] = mes.split('-')
    return [`${y}-${Number(m)}`]
  }, [mes])

  // ── Notas de Venta del mes (paginación real) ──
  const baseQueryNV = React.useMemo(
    () => query(collection(db, COL.DOCUMENTOS), where('tipoDoc', '==', 'NV'), where('anioMes', '==', añoMesTarget), ...(miUid ? [where('usuarioId', '==', miUid)] : []), orderBy('fecha', 'desc')),
    [añoMesTarget, miUid]
  )
  const nvPag = usePaginacionFirestore<Doc>({ baseQuery: baseQueryNV, enabled: tab === 'nv' })

  // ── Registro SUNAT (según tipo + mes) ──
  const baseQuerySunat = React.useMemo(
    () => query(collection(db, COL.DOCUMENTOS), where('tipoDoc', '==', filtroTipo), where('anioMes', '==', añoMesTarget), ...(miUid ? [where('usuarioId', '==', miUid)] : []), orderBy('fecha', 'desc')),
    [filtroTipo, añoMesTarget, miUid]
  )
  const sunatPag = usePaginacionFirestore<Doc>({ baseQuery: baseQuerySunat, enabled: tab === 'sunat' })

  /**
   * 🔑 **El retiro sin cobro NO se pierde de vista**: se documenta con boleta o factura, pero se lista en
   * **su** pestaña (su `tipoDoc` interno es `RETIRO`, para que no lo cuenten como venta los reportes). Si
   * alguien lo busca donde están las boletas, la pantalla le dice **dónde está** en vez de dejarlo creer que
   * no se emitió. Se consulta **uno** (el último del mes), no todos: una lectura con `limit(1)`.
   */
  const [ultimoRetiroMes, setUltimoRetiroMes] = React.useState<{ serieNumero: string; estado: string } | null>(null)
  React.useEffect(() => {
    if (tab !== 'sunat') return
    let activo = true
    ;(async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, COL.DOCUMENTOS),
            where('tipoDoc', '==', 'RETIRO'),
            where('anioMes', '==', añoMesTarget),
            orderBy('fecha', 'desc'),
            limit(1),
          ),
        )
        if (!activo) return
        const d = snap.docs[0]
        const v = (d?.data() ?? {}) as Doc
        setUltimoRetiroMes(
          d
            ? { serieNumero: String(v.serieNumero ?? v.serie ?? d.id), estado: String(v.sunat?.estado ?? '') }
            : null,
        )
      } catch (e) {
        // Un fallo acá no puede romper el registro: el aviso es una ayuda, no un dato contable.
        console.warn('⚠️ No se pudo leer el último retiro del mes:', e)
      }
    })()
    return () => {
      activo = false
    }
  }, [tab, añoMesTarget])

  // ── Consolidado: NV de las últimas 24h (ventana rolling) ──
  React.useEffect(() => {
    if (tab !== 'consolidado') return
    let activo = true
    const ahora = new Date()
    const hace24h = new Date(ahora.getTime() - 24 * 60 * 60 * 1000).toISOString()
    ;(async () => {
      try {
        const snap = await getDocs(query(collection(db, COL.DOCUMENTOS), where('tipoDoc', '==', 'NV'), where('fecha', '>=', hace24h), ...(miUid ? [where('usuarioId', '==', miUid)] : []), orderBy('fecha', 'desc')))
        if (!activo) return
        setNvsDelDia(snap.docs.map((s) => ({ id: s.id, ...(s.data() as Omit<Doc, 'id'>) })).filter((d) => !d.sunat?.consolidado && d.estado !== 'anulada'))
      } catch (e) {
        console.error('❌ Error cargando consolidado:', e)
      }
    })()
    return () => {
      activo = false
    }
  }, [tab, refreshConsol, miUid])

  const sumPaginaNv = nvPag.items.reduce((s, d) => s + (d.venta?.total ?? 0), 0)

  // ── Créditos: la cartera completa (una sola igualdad en Firestore, filtros en memoria) ──
  React.useEffect(() => {
    if (tab !== 'creditos') return
    let activo = true
    ;(async () => {
      // El alcance por usuario es el de todo el app: sin `verTodo` se ven solo los propios
      // (misma regla que Notas de Venta y Pedidos) y la pantalla lo dice en el rótulo.
      const docs = await obtenerCreditos(miUid || undefined)
      if (!activo) return
      setCreditos({ docs: docs as Doc[], ahora: Date.now() })
    })()
    return () => {
      activo = false
    }
  }, [tab, miUid])

  const creditosFiltrados = React.useMemo(() => {
    const lista = creditos?.docs ?? []
    const q = buscaCredito.trim().toLowerCase()
    return lista.filter((d) => {
      const ven = d.venta || {}
      if (soloConSaldo && !esCreditoConSaldo(ven, d.estado)) return false
      if (!creditosTodosLosMeses && d.anioMes !== añoMesTarget[0]) return false
      if (q) {
        const texto = `${ven.cliente_nombre || ''} ${ven.cliente_dni || ''} ${d.serieNumero || ''} ${d.id}`.toLowerCase()
        if (!texto.includes(q)) return false
      }
      return true
    })
  }, [creditos, soloConSaldo, creditosTodosLosMeses, añoMesTarget, buscaCredito])

  const saldoCreditos = React.useMemo(
    () => creditosFiltrados.reduce((s, d) => s + pendienteDeVenta(d.venta, d.estado), 0),
    [creditosFiltrados],
  )

  /** Reloj de la carga de la cartera (ver `creditos` arriba): con él se mide la antigüedad. */
  const ahoraCreditos = creditos?.ahora ?? 0

  // ── Por pagar: cuentas por pagar a proveedores ──────────────────────────────────────────────
  React.useEffect(() => {
    if (tab !== 'porpagar') return
    let activo = true
    ;(async () => {
      const docs = await obtenerComprasPorPagar()
      if (!activo) return
      setPorPagar({ docs, ahora: Date.now() })
    })()
    return () => {
      activo = false
    }
  }, [tab])

  const comprasPorPagar = React.useMemo(() => {
    const lista = porPagar?.docs ?? []
    const q = buscaProveedor.trim().toLowerCase()
    return lista.filter((c) => {
      if (soloPendientes && !esCompraConSaldo(c)) return false
      if (!porPagarTodosLosMeses) {
        const d = new Date(String(c.fecha || ''))
        const mesDoc = Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${Number(d.getMonth() + 1)}` : ''
        if (mesDoc !== añoMesTarget[0]) return false
      }
      if (q) {
        const texto = `${c.proveedorNombre || ''} ${c.proveedorDocumento || ''} ${c.comprobante?.serie || ''}-${c.comprobante?.numero || ''} ${c.id}`.toLowerCase()
        if (!texto.includes(q)) return false
      }
      return true
    })
  }, [porPagar, soloPendientes, porPagarTodosLosMeses, añoMesTarget, buscaProveedor])

  const saldoPorPagar = React.useMemo(
    () => comprasPorPagar.reduce((s, c) => s + pendienteDeCompra(c), 0),
    [comprasPorPagar],
  )
  const ahoraPorPagar = porPagar?.ahora ?? 0

  // ─── Pedidos del mes (todos los estados) ───────────────────────────────────────────────────
  // 🔑 **Quién ve qué**: un supervisor (`verTodo`) ve todos los pedidos; cualquier otro usuario ve
  // los que él armó (vendedor) y los que él cobró (cajero). La regla vive en `lib/pedidos.ts`
  // (`pedidosVisiblesPara`, pura y testeada) para que la pantalla no la reinterprete.
  React.useEffect(() => {
    if (tab !== 'pedidos') return
    let activo = true
    setCargandoPedidos(true)
    ;(async () => {
      try {
        const delMes = (await obtenerPedidosDelMes(añoMesTarget)) as unknown as PedidoEnLista[]
        if (!activo) return
        setPedidos(pedidosVisiblesPara(delMes, { uid: user?.uid, verTodo }))
      } finally {
        if (activo) setCargandoPedidos(false)
      }
    })()
    return () => {
      activo = false
    }
  }, [tab, añoMesTarget, user?.uid, verTodo, refreshConsol])

  const pedidosFiltrados = React.useMemo(
    () => (filtroEstadoPedido === 'todos' ? pedidos : pedidos.filter((p) => estadoPedido(p) === filtroEstadoPedido)),
    [pedidos, filtroEstadoPedido],
  )
  const conteoPedidos = React.useMemo(() => resumenPedidos(pedidos), [pedidos])
  const sumPaginaSunat = sunatPag.items.reduce((s, d) => s + (d.tipoDoc === 'NC' ? -Math.abs(d.venta?.total ?? 0) : d.venta?.total ?? 0), 0)

  const totalConsolidado = nvsDelDia.reduce((s, d) => s + (d.venta?.total ?? 0), 0)
  const montoDe = (d: Doc, tipo: string) => {
    const ven = d.venta as any
    const pagos = ven?.pagos && ven.pagos.length ? ven.pagos : (ven?.tipoPago ? [{ tipo: ven.tipoPago, monto: ven.total }] : [])
    return pagos.filter((p: any) => p.tipo === tipo).reduce((s: number, p: any) => s + (p.monto || 0), 0)
  }
  const totalEfectivo = nvsDelDia.reduce((s, d) => s + montoDe(d, 'efectivo'), 0)
  const totalTransferencia = nvsDelDia.reduce((s, d) => s + montoDe(d, 'transferencia'), 0)

  const verPDF = (d: Doc) => abrirPDFComprobante(d, cfg)

  /**
   * **A4 del comprobante** (hoja normal) para el cliente que no tiene ticketera: se abre en una
   * pestaña para imprimir/guardar, o se comparte con el PDF adjunto (WhatsApp, correo).
   * ⚠️ Es un documento **aparte**: el botón *PDF* de al lado sigue mandando el ticket de 72 mm.
   */
  const verPDFA4 = async (d: Doc) => {
    setA4Id(d.id)
    try {
      await abrirPDFComprobanteA4(d, cfg)
    } catch (e) {
      console.error('❌ Error generando el A4:', e)
    } finally {
      setA4Id(null)
    }
  }

  const enviarPDFA4 = async (d: Doc) => {
    setA4Id(d.id)
    try {
      await compartirPDFComprobanteA4(d, cfg)
    } catch (e) {
      console.error('❌ Error compartiendo el A4:', e)
    } finally {
      setA4Id(null)
    }
  }

  async function exportarExcelNv() {
    const items = nvPag.items
    if (items.length === 0) { toast('No hay NV para exportar', 'warning'); return }
    const headers = ['Fecha', 'Serie/Número', 'Cliente', 'DNI', 'Items', 'Total', 'Tipo Pago', 'Cajero', 'Estado']
    const rows = items.map((d) => {
      const fecha = d.fecha ? new Date(d.fecha).toLocaleString('es-PE') : ''
      const cliente = d.venta?.cliente_nombre && d.venta.cliente_nombre !== '-' ? d.venta.cliente_nombre : 'Consumidor'
      const dni = d.venta?.cliente_dni && d.venta.cliente_dni !== '-' ? d.venta.cliente_dni : ''
      const itemCount = d.venta?.items?.length ?? 0
      const total = d.venta?.total ?? 0
      const tipoPago = d.venta?.tipoPago ?? ''
      const cajero = d.venta?.cajero ?? ''
      const estado = d.estado === 'anulada' ? 'Anulada' : 'Vigente'
      return [fecha, d.serieNumero ?? '', cliente, dni, itemCount, total, tipoPago, cajero, estado]
    })
    const [y, m] = mes.split('-')
    await exportarExcel([{ name: 'Notas de Venta', headers, rows }], `NV_${y}${m}.xlsx`, { empresa: cfg?.nombre || 'AppADM', titulo: `Notas de Venta — ${mes}` })
    toast('Excel exportado', 'success')
  }

  async function exportarExcelSunat() {
    const items = sunatPag.items
    if (items.length === 0) { toast('No hay documentos para exportar', 'warning'); return }
    const headers = ['Fecha', 'Tipo', 'Serie/Número', 'Cliente', 'DNI', 'Total', 'Estado SUNAT', 'CDR']
    const rows = items.map((d) => {
      const fecha = d.fecha ? new Date(d.fecha).toLocaleString('es-PE') : ''
      const tipo = SUNAT_TIPOS.find((t) => t.key === d.tipoDoc)?.label ?? d.tipoDoc ?? ''
      const cliente = d.venta?.cliente_nombre && d.venta.cliente_nombre !== '-' ? d.venta.cliente_nombre : 'Consumidor'
      const dni = d.venta?.cliente_dni && d.venta.cliente_dni !== '-' ? d.venta.cliente_dni : ''
      const total = d.tipoDoc === 'NC' ? -Math.abs(d.venta?.total ?? 0) : (d.venta?.total ?? 0)
      const estado = d.sunat?.estado ?? 'pendiente'
      const cdr = d.sunat?.cdrCode ?? ''
      return [fecha, tipo, d.serieNumero ?? '', cliente, dni, total, estado, cdr]
    })
    const [y, m] = mes.split('-')
    await exportarExcel([{ name: 'Registro SUNAT', headers, rows }], `SUNAT_${y}${m}.xlsx`, { empresa: cfg?.nombre || 'AppADM', titulo: `Registro SUNAT — ${mes}` })
    toast('Excel exportado', 'success')
  }

  const esDeHoy = (iso?: string) => {
    if (!iso) return false
    const f = new Date(iso)
    const hoy = new Date()
    return f.getFullYear() === hoy.getFullYear() && f.getMonth() === hoy.getMonth() && f.getDate() === hoy.getDate()
  }

  const puedeAnular = (d: Doc) => {
    if (!tienePermiso('anularVenta') || d.estado === 'anulada' || d.sunat?.consolidado || !esDeHoy(d.fecha || d.createdAt)) return false
    if (d.tipoDoc === 'NV') return true
    // Boletas/Facturas: solo si NO fueron aceptadas por SUNAT
    if (d.tipoDoc === 'BOLETA' || d.tipoDoc === 'FACTURA') return d.sunat?.estado !== 'aceptado'
    return false
  }
  const puedeCorregir = (d: Doc) =>
    tienePermiso('corregirPago') &&
    (d.tipoDoc === 'NV' ? !d.sunat?.consolidado : d.sunat?.estado == null || d.sunat.estado === 'pendiente')

  /**
   * 🔑 **Cambiarle el cliente a una nota de venta**: la regla (solo NV, no consolidada, no anulada) vive en
   * `lib/edicion-cliente.ts` y la revalida el servicio; acá solo se decide si se muestra el botón.
   */
  const puedeEditarCliente = (d: Doc) => tienePermiso('editarClienteVenta') && revisionEdicionCliente(d as never).permitido

  function abrirAnular(d: Doc) {
    setAnularDoc(d)
    setAnularMotivo('')
  }
  function abrirCorregir(d: Doc) {
    setCorregirDoc(d)
    setCorregirTipo((d.venta?.tipoPago as any) === 'efectivo' ? 'efectivo' : 'transferencia')
    setCorregirRef(d.venta?.referencia || '')
  }

  async function handleAnular() {
    if (!anularDoc) return
    const ok = await confirm({ title: 'Anular Nota de Venta', message: `¿Anular la Nota de Venta ${anularDoc.serieNumero ?? ''}?`, okText: 'Anular', destructive: true })
    if (!ok) return
    setProcesando(true)
    const r = await anularNotaVenta({ documentoId: anularDoc.id, motivo: anularMotivo || 'sin motivo' })
    setProcesando(false)
    if (r.success) {
      toast(`NV ${anularDoc.serieNumero ?? ''} anulada (stock revertido).`, 'success')
      setAnularDoc(null)
      nvPag.recargar()
    } else {
      toast(r.error || 'Error', 'error')
    }
  }

  async function handleCorregir() {
    if (!corregirDoc) return
    if (corregirTipo === 'transferencia' && !corregirRef.trim()) {
      toast('Ingresa la referencia de la transferencia', 'warning'); return
    }
    setProcesando(true)
    const r = await corregirTipoPago(corregirDoc.id, corregirTipo, corregirRef.trim())
    setProcesando(false)
    if (r.success) {
      toast(`Tipo de pago corregido a ${corregirTipo === 'efectivo' ? 'Efectivo' : 'Transferencia'}.`, 'success')
      setCorregirDoc(null)
      nvPag.recargar()
      sunatPag.recargar()
    } else {
      toast(r.error || 'Error', 'error')
    }
  }

  async function handleConsolidar() {
    if (nvsDelDia.length === 0) return
    const ok = await confirm({ title: 'Consolidar en BOLETA', message: `¿Consolidar ${nvsDelDia.length} Nota(s) de Venta en una BOLETA?`, okText: 'Consolidar' })
    if (!ok) return
    setConsolidando(true)
    try {
      // `miUid` vacío = ve las NV de todos (verTodo): ahí consolida con la serie
      // global. Si solo ve las suyas, la boleta consolidada va con la serie de su caja.
      const cfgConsolidado = miUid ? { ...cfg, serieBoleta: serieBoleta || cfg.serieBoleta } : cfg
      const r = await generarConsolidado(nvsDelDia, cfgConsolidado, nombreUsuario || user?.email || 'sistema', user?.uid || '')
      if (r.success) {
        toast(`Consolidado en BOLETA ${r.correlativo} (${r.nvsProcesadas} NV · ${fmt(r.total ?? 0)}).`, 'success')
        setRefreshConsol((v) => v + 1)
      } else {
        toast(r.error || 'Error', 'error')
      }
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setConsolidando(false)
    }
  }

  async function enviarDoc(d: Doc) {
    if (!cfg?.sunatApiUrlProd) {
      toast('Configurá la URL de la API SUNAT en Configuración → API SUNAT (Producción).', 'warning'); return
    }
    const ok = await confirm({
      title: 'Enviar a SUNAT',
      message: `¿Enviar el comprobante ${d.serieNumero ?? `${d.serie}-${String(d.numero ?? '').padStart(6, '0')}`} a SUNAT?\n\nTipo: ${SUNAT_TIPOS.find((t) => t.key === d.tipoDoc)?.label ?? d.tipoDoc} · Cliente: ${d.venta?.cliente_nombre && d.venta.cliente_nombre !== '-' ? d.venta.cliente_nombre : 'Consumidor'}\nTotal: ${fmt(d.venta?.total ?? 0)}\n\nEsta acción envía un comprobante real a SUNAT.`,
      okText: 'Enviar',
    })
    if (!ok) return
    setEnviandoId(d.id)
    try {
      const r = await enviarDocumentoASunat(d, cfg)
      if (r.yaAceptado) toast(`${d.serieNumero ?? ''} ya está aceptado en SUNAT.`, 'info')
      else if (r.success) toast(`Enviado a SUNAT: ${r.message ?? 'aceptado'} — ${d.serieNumero ?? ''}`, 'success')
      else toast(r.error || 'No se pudo enviar', 'error')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setEnviandoId(null)
      if (tab === 'nv') nvPag.recargar()
      if (tab === 'sunat') sunatPag.recargar()
    }
  }

  async function enviarNota(d: Doc) {
    if (!cfg?.sunatApiUrlProd) {
      toast('Configurá la URL de la API SUNAT en Configuración → API SUNAT (Producción).', 'warning'); return
    }
    const ok = await confirm({
      title: 'Enviar nota a SUNAT',
      message: `¿Enviar la nota ${d.serieNumero ?? `${d.serie}-${String(d.numero ?? '').padStart(6, '0')}`} a SUNAT?\n\nTipo: ${d.tipoDoc === 'NC' ? 'Nota de Crédito' : 'Nota de Débito'} · Cliente: ${d.venta?.cliente_nombre && d.venta.cliente_nombre !== '-' ? d.venta.cliente_nombre : 'Consumidor'}\nTotal: ${fmt(d.venta?.total ?? 0)}\n\nEsta acción envía la nota real a SUNAT.`,
      okText: 'Enviar',
    })
    if (!ok) return
    setEnviandoId(d.id)
    try {
      const r = await enviarNotaASunat(d, cfg)
      if (r.yaAceptado) toast(`${d.serieNumero ?? ''} ya está aceptado en SUNAT.`, 'info')
      else if (r.success) toast(`Nota enviada a SUNAT: ${r.message ?? 'aceptado'} — ${d.serieNumero ?? ''}`, 'success')
      else toast(r.error || 'No se pudo enviar', 'error')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setEnviandoId(null)
      if (tab === 'nv') nvPag.recargar()
      if (tab === 'sunat') sunatPag.recargar()
    }
  }

  function abrirNota(d: Doc, tipo: 'NC' | 'ND') {
    setNotaDoc(d)
    setNotaTipo(tipo)
    setNotaMotivo(tipo === 'NC' ? '01' : '02')
    setNotaAfectaStock(tipo === 'NC')
  }

  async function crearNota() {
    if (!notaDoc) return
    // Una NC/ND también afecta caja/stock → exige turno abierto (igual que los comprobantes).
    const turno = await buscarTurnoAbierto(user?.uid, tienePermiso('verTodo'))
    if (!turno) { toast('🚫 No hay un turno abierto. Abre un turno antes de emitir la nota.', 'error'); return }
    setCreandoNota(true)
    const motivo = TIPOS_NOTA_SUNAT.find((t) => t.codigo === notaMotivo && t.tipo === (notaTipo === 'NC' ? 'credito' : 'debito'))?.label || ''
    const r = await crearNotaCreditoDebito({
      documentoOriginal: notaDoc,
      tipoNota: notaTipo,
      motivo,
      codigoMotivo: notaMotivo,
      // Series de notas por caja: si el usuario tiene las suyas, emiten con ellas.
      config: {
        ...cfg,
        serieBoletaNC: serieBoletaNC || cfg.serieBoletaNC,
        serieBoletaND: serieBoletaND || cfg.serieBoletaND,
        serieFacturaNC: serieFacturaNC || cfg.serieFacturaNC,
        serieFacturaND: serieFacturaND || cfg.serieFacturaND,
      },
      afectaStock: notaAfectaStock,
      turnoId: turno.id,
      cajero: nombreUsuario || user?.email || 'sistema',
    })
    setCreandoNota(false)
    if (r.success) {
      toast(`${notaTipo} ${r.correlativo} creada. No se envía a SUNAT.`, 'success')
      setNotaDoc(null)
      sunatPag.recargar()
    } else {
      toast(r.error || 'Error', 'error')
    }
  }

  /** ⚠️ Un retiro sin cobro se declara a SUNAT, pero **no** se imprime ni se le hace NC/ND. */
  const esRetiroDe = (d: Doc) => d.tipoDoc === 'RETIRO'

  const Row = ({ d, sunat, mostrarAcciones = false }: { d: Doc; sunat?: boolean; mostrarAcciones?: boolean }) => {
    const esRetiro = esRetiroDe(d)
    // 🖱️ Las acciones del comprobante, en UNA lista: las **dos primeras** quedan a la vista (PDF y A4) y
    // el resto entra en el `⋯` (`AccionesDeFila`). ⚠️ Las condiciones son las de siempre: NC/ND solo si
    // está aceptada, Enviar solo si no lo está, Pago solo si se puede corregir, XML/CDR solo con permiso.
    const archivosSunat = useAccionesArchivosSunat(d, cfg?.ruc)
    const acciones: AccionMenu[] = [
      { id: 'pdf', label: 'PDF', icon: <Printer className="h-4 w-4" />, onClick: () => verPDF(d) },
      {
        id: 'a4',
        label: 'A4',
        labelMenu: 'A4 para correo o WhatsApp',
        icon: a4Id === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />,
        onClick: () => verPDFA4(d),
        disabled: a4Id === d.id,
        title: 'A4 para enviar por correo o WhatsApp',
      },
      // 🔑 El retiro se imprime con el **mismo PDF** que las demás boletas/facturas: el título sale del
      // comprobante real y debajo de los totales va la leyenda con el valor referencial.
    ]
    // ⚠️ En la lista de SUNAT **el retiro no se comparte**: no tiene a quién mandársele (es una
    // transferencia gratuita o un retiro de bienes propios). En Notas de Venta siempre está.
    if (!sunat || !esRetiro) {
      acciones.push({ id: 'compartir', label: 'Enviar', labelMenu: 'Compartir el A4 (WhatsApp, correo)', icon: <Share2 className="h-4 w-4" />, onClick: () => enviarPDFA4(d), disabled: a4Id === d.id, title: 'Compartir el A4 (WhatsApp, correo)' })
    }
    if (sunat) {
      if (!esRetiro && (d.tipoDoc === 'BOLETA' || d.tipoDoc === 'FACTURA') && d.sunat?.estado === 'aceptado') {
        acciones.push(
          { id: 'nc', label: 'NC', labelMenu: 'Nota de Crédito', icon: <FileMinus className="h-4 w-4" />, onClick: () => abrirNota(d, 'NC'), className: 'text-amber-600' },
          { id: 'nd', label: 'ND', labelMenu: 'Nota de Débito', icon: <FilePlus className="h-4 w-4" />, onClick: () => abrirNota(d, 'ND'), className: 'text-pink-600' },
        )
      }
      if (d.tipoDoc === 'BOLETA' || d.tipoDoc === 'FACTURA' || esRetiro) {
        const enviando = enviandoId === d.id
        const listo = d.sunat?.estado === 'aceptado'
        acciones.push({
          id: 'sunat',
          label: enviando ? 'Enviando…' : listo ? 'Enviado' : 'Enviar',
          labelMenu: enviando ? 'Enviando…' : listo ? 'Enviado a SUNAT' : 'Enviar a SUNAT',
          icon: enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />,
          onClick: () => enviarDoc(d),
          disabled: enviando || listo,
        })
      }
      if (d.tipoDoc === 'NC' || d.tipoDoc === 'ND') {
        const enviando = enviandoId === d.id
        const listo = d.sunat?.estado === 'aceptado'
        acciones.push({
          id: 'sunat',
          label: enviando ? 'Enviando…' : listo ? 'Enviado' : 'Enviar',
          labelMenu: enviando ? 'Enviando…' : listo ? 'Enviado a SUNAT' : 'Enviar la nota a SUNAT',
          icon: enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />,
          onClick: () => enviarNota(d),
          disabled: enviando || listo,
        })
      }
      // 🔑 Bajar el XML y el CDR del envío (permiso `descargarXmlSunat`): es lo que pide el contador.
      acciones.push(...archivosSunat)
      if (puedeCorregir(d)) {
        acciones.push({ id: 'pago', label: 'Pago', labelMenu: 'Corregir el medio de pago', icon: <Wallet className="h-4 w-4" />, onClick: () => abrirCorregir(d) })
      }
    } else if (d.estado !== 'anulada' && mostrarAcciones) {
      if (puedeCorregir(d)) acciones.push({ id: 'pago', label: 'Pago', labelMenu: 'Corregir el medio de pago', icon: <Wallet className="h-4 w-4" />, onClick: () => abrirCorregir(d) })
      if (puedeEditarCliente(d)) acciones.push({ id: 'cliente', label: 'Cliente', labelMenu: 'Cambiar el cliente', icon: <UserRound className="h-4 w-4" />, onClick: () => setClienteDoc(d) })
      if (puedeAnular(d)) acciones.push({ id: 'anular', label: 'Anular', labelMenu: 'Anular el documento', icon: <Trash2 className="h-4 w-4" />, className: 'text-destructive', onClick: () => abrirAnular(d) })
    }
    return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm hover:bg-muted/40", d.estado === 'anulada' && "opacity-50")}>
      {/* min-w: el número del comprobante (B001-00000123) no debe partirse en dos
          líneas ni quedar aplastado por los botones de la derecha. */}
      <div className="min-w-[7.5rem] flex-1">
        <div className="num whitespace-nowrap font-semibold">{d.serieNumero ?? `${d.serie}-${String(d.numero ?? '').padStart(6, '0')}`}</div>
        <div className="truncate text-xs text-muted-foreground">
          {d.venta?.cliente_nombre && d.venta.cliente_nombre !== '-' ? d.venta.cliente_nombre : 'Consumidor'} · {d.fecha ? new Date(d.fecha).toLocaleString('es-PE') : ''}
          {d.venta?.cajero ? ` · 👤 ${d.venta.cajero}` : ''}
        </div>
        {/* 🔑 En un retiro, la **clase de la operación** (por qué salió la mercadería): es la diferencia
            entre regalarle algo a un cliente y consumirlo uno mismo. La saca `lib/retiro.ts` del motivo. */}
        {esRetiro && (
          <div className="mt-0.5 text-[11px] font-semibold text-pink-600 dark:text-pink-300">
            {etiquetaDeClase(claseDeDocumento(d)) || 'Retiro'}
            <span className="ml-1 font-normal text-muted-foreground">· {leyendaDeRetiro(d.venta) || 'sin leyenda'}</span>
          </div>
        )}
      </div>
      <span className={cn('num shrink-0 whitespace-nowrap font-bold', d.tipoDoc === 'NC' && 'text-destructive')}>
        {d.tipoDoc === 'NC' ? '-' : ''}{fmt(d.venta?.total ?? 0)}
      </span>
      {sunat ? (
        <>
          <Badge variant={badgeSunat(d).variant} title={badgeSunat(d).tooltip || undefined}>{badgeSunat(d).label}</Badge>
          {/* PDF y A4 a la vista; el resto (NC, ND, Enviar a SUNAT, XML, CDR, Pago) en el `⋯`. */}
          <AccionesDeFila acciones={acciones} />
        </>
      ) : (
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          {d.estado === 'anulada' && (
            <span className="rounded-md bg-red-100 px-2 py-1 text-[11px] font-bold text-red-700 dark:bg-red-500/15 dark:text-red-300">
              ANULADA
            </span>
          )}
          {d.estado !== 'anulada' && nvBoleta(d) && (
            <span className="rounded-md bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" title="Incluida en un consolidado de boleta">
              Boleta {nvBoleta(d)}
            </span>
          )}
          {/* PDF y A4 a la vista; Compartir A4 / Pago / Cliente / Anular en el `⋯`. */}
          <AccionesDeFila acciones={acciones} />
        </div>
      )}
    </div>
    )
  }

  // Helper para una lista paginada (hook) con controles arriba y abajo.
  type Pag = { items: Doc[]; total: number; pagina: number; totalPaginas: number; loading: boolean; error: string | null; setPagina: (p: number) => void; recargar: () => void }
  const ListaHooked = ({ pag, renderItem, empty }: { pag: Pag; renderItem: (d: Doc) => React.ReactNode; empty: React.ReactNode }) => (
    <>
      <PaginadorControles total={pag.total} pagina={pag.pagina} totalPaginas={pag.totalPaginas} pageSize={PAGE} onPagina={pag.setPagina} sum={pag === nvPag ? sumPaginaNv : sumPaginaSunat} className="border-b bg-muted/30" />
      {pag.loading ? (
        <div className="flex h-40 items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /> <span className="ml-2 text-sm">Cargando…</span></div>
      ) : pag.error ? (
        <div className="p-5 text-sm text-destructive">{pag.error}</div>
      ) : (
        <div className="divide-y">{pag.items.length === 0 ? empty : pag.items.map((d) => renderItem(d))}</div>
      )}
      {pag.totalPaginas > 1 && <PaginadorControles total={pag.total} pagina={pag.pagina} totalPaginas={pag.totalPaginas} pageSize={PAGE} onPagina={pag.setPagina} sum={pag === nvPag ? sumPaginaNv : sumPaginaSunat} className="border-t" />}
    </>
  )

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex gap-1.5 overflow-x-auto min-w-0 max-w-full rounded-xl bg-muted p-1 tira-scroll">
        {([
          { id: 'nv', label: 'Notas de Venta', icon: FileText },
          { id: 'pedidos', label: 'Pedidos', icon: ClipboardList },
          { id: 'creditos', label: 'Créditos', icon: Wallet },
          { id: 'porpagar', label: 'Por pagar', icon: HandCoins },
          { id: 'yape', label: 'Yape', icon: Smartphone },
          { id: 'consolidado', label: 'Consolidado de Boletas', icon: Receipt },
          { id: 'sunat', label: 'Registro SUNAT', icon: CloudUpload },
        ] as const).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn('flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold transition-colors cursor-pointer', tab === t.id ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}>
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'nv' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            {/* ⚠️ **Tiene que decir DE QUIÉN son los documentos que se ven.** Sin `verTodo`, la consulta
                filtra `usuarioId == tu uid`: un cajero ve **solo los suyos** y las ventas que hizo otro
                usuario ese mismo mes **no aparecen**. Pasó el 23/09/2026: los primeros días del mes se
                vendió con el usuario admin y después con el cajero, y parecía que **faltaban ventas**
                (no faltaba ninguna: estaba mirando con el cajero). Mismo rótulo que la pestaña Pedidos. */}
            <span className="text-sm text-muted-foreground">
              {verTodo ? 'Todas las notas de venta del mes' : 'Tus notas de venta del mes'}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={exportarExcelNv} disabled={nvPag.items.length === 0}>
                <Download className="mr-1 h-3.5 w-3.5" /> Excel
              </Button>
              <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-9 rounded-lg border px-3 text-sm" />
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border bg-card shadow-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <span className="text-sm font-bold">Notas de Venta</span>
              <span className="num text-sm text-muted-foreground">{nvPag.total} doc · esta página {fmt(sumPaginaNv)}</span>
            </div>
            <ListaHooked pag={nvPag} renderItem={(d) => <Row key={d.id} d={d} mostrarAcciones />} empty={<p className="py-16 text-center text-sm text-muted-foreground">Sin notas de venta en este mes</p>} />
          </div>
        </div>
      ) : tab === 'pedidos' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">
              {verTodo ? 'Todos los pedidos del mes' : 'Tus pedidos del mes'}
            </span>
            <div className="flex items-center gap-2">
              <select
                value={filtroEstadoPedido}
                onChange={(e) => setFiltroEstadoPedido(e.target.value as typeof filtroEstadoPedido)}
                className="h-9 rounded-lg border bg-background px-3 text-sm"
              >
                <option value="todos">Todos ({pedidos.length})</option>
                <option value="pendiente">En caja ({conteoPedidos.pendiente})</option>
                <option value="cobrado">Cobrados ({conteoPedidos.cobrado})</option>
                <option value="eliminado">Eliminados ({conteoPedidos.eliminado})</option>
              </select>
              <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-9 rounded-lg border px-3 text-sm" />
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border bg-card shadow-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <span className="text-sm font-bold">Pedidos</span>
              <span className="num text-sm text-muted-foreground">{pedidosFiltrados.length} pedido(s)</span>
            </div>
            {cargandoPedidos ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin" />Cargando pedidos…
              </p>
            ) : pedidosFiltrados.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">Sin pedidos en este mes</p>
            ) : (
              <div className="divide-y">
                {pedidosFiltrados.map((p) => {
                  const estado = estadoPedido(p)
                  const comprobante = comprobanteDePedido(p)
                  const total = Number((p.venta as { total?: unknown } | null | undefined)?.total) || 0
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold">{codigoDePedido(p)}</span>
                          <Badge variant={estado === 'cobrado' ? 'success' : estado === 'eliminado' ? 'destructive' : 'warning'}>
                            {estado === 'cobrado'
                              ? `Cobrado${comprobante ? ` · ${comprobante}` : ''}`
                              : estado === 'eliminado' ? 'Eliminado' : 'En caja'}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {p.fecha ? new Date(p.fecha).toLocaleString('es-PE') : ''} · Vendedor: {p.vendedorNombre || '—'}
                          {p.cajero ? ` · Cobró: ${p.cajero}` : ''}
                        </div>
                        {estado === 'eliminado' && p.motivoCancelacion && (
                          <div className="text-[11px] text-destructive">Motivo de eliminación: {p.motivoCancelacion}</div>
                        )}
                      </div>
                      <span className="num shrink-0 text-sm font-bold">{fmt(total)}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      ) : tab === 'creditos' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* 🔑 Mismo rótulo que las otras listas: dice DE QUIÉN es lo que se ve (sin `verTodo`
                la consulta se acota al usuario). */}
            <span className="text-sm text-muted-foreground">
              {verTodo ? 'Toda la cartera de crédito' : 'Tus créditos'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={buscaCredito}
                onChange={(e) => setBuscaCredito(e.target.value)}
                placeholder="Cliente, DNI o comprobante…"
                className="h-9 w-52 rounded-lg border bg-background px-3 text-sm"
              />
              <button
                onClick={() => setSoloConSaldo((v) => !v)}
                className={cn('h-9 rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer', soloConSaldo ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}
              >
                {soloConSaldo ? 'Solo con saldo' : 'Todos los créditos'}
              </button>
              <button
                onClick={() => setCreditosTodosLosMeses((v) => !v)}
                className={cn('h-9 rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer', creditosTodosLosMeses ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}
              >
                {creditosTodosLosMeses ? 'Todos los meses' : 'Solo este mes'}
              </button>
              {!creditosTodosLosMeses && (
                <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-9 rounded-lg border px-3 text-sm" />
              )}
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border bg-card shadow-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <span className="text-sm font-bold">Cuentas por Cobrar — Créditos</span>
              <span className="num text-sm text-muted-foreground">{creditosFiltrados.length} doc · saldo {fmt(saldoCreditos)}</span>
            </div>
            {creditos === null ? (
              <div className="flex h-40 items-center justify-center text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" /> <span className="ml-2 text-sm">Cargando créditos…</span>
              </div>
            ) : creditosFiltrados.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                {soloConSaldo ? 'No hay comprobantes a crédito con saldo' : 'No hay comprobantes a crédito con ese filtro'}
              </p>
            ) : (
              <div className="divide-y">
                {creditosFiltrados.map((d) => {
                  const ven = d.venta || {}
                  const total = Number(ven.total) || 0
                  const pend = pendienteDeVenta(ven, d.estado)
                  const f = d.createdAt || d.fecha
                  const dias = diasDesde(f, ahoraCreditos)
                  return (
                    <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                      <div className="min-w-[9rem] flex-1">
                        <div className="truncate text-sm font-semibold">{ven.cliente_nombre || '(sin nombre)'}</div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {ven.cliente_dni ? `DNI ${ven.cliente_dni} · ` : ''}
                          <span className="num">{d.serieNumero || d.id}</span>
                          {f ? ` · ${new Date(f).toLocaleDateString('es-PE')}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className={cn('num whitespace-nowrap text-sm font-bold', pend > 0 ? 'text-red-600' : 'text-emerald-600')}>{fmt(pend)}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {pend > 0 ? `de ${fmt(total)} · ${dias} día(s)` : 'Pagado'}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            El saldo de cada fila sale de la misma regla que el saldo del cliente y el de su ficha
            (`lib/credito.ts`): un documento anulado no cuenta como deuda. Para cobrar, entrá a la ficha del cliente.
          </p>
        </div>
      ) : tab === 'porpagar' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Cuentas por pagar a proveedores</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={buscaProveedor}
                onChange={(e) => setBuscaProveedor(e.target.value)}
                placeholder="Proveedor, RUC o comprobante…"
                className="h-9 w-56 rounded-lg border bg-background px-3 text-sm"
              />
              <button
                onClick={() => setSoloPendientes((v) => !v)}
                className={cn('h-9 rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer', soloPendientes ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}
              >
                {soloPendientes ? 'Solo con saldo' : 'Todas las compras'}
              </button>
              <button
                onClick={() => setPorPagarTodosLosMeses((v) => !v)}
                className={cn('h-9 rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer', porPagarTodosLosMeses ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}
              >
                {porPagarTodosLosMeses ? 'Todos los meses' : 'Solo este mes'}
              </button>
              {!porPagarTodosLosMeses && (
                <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-9 rounded-lg border px-3 text-sm" />
              )}
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border bg-card shadow-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <span className="text-sm font-bold">Compras por pagar</span>
              <span className="num text-sm text-muted-foreground">{comprasPorPagar.length} compra(s) · saldo {fmt(saldoPorPagar)}</span>
            </div>
            {porPagar === null ? (
              <div className="flex h-40 items-center justify-center text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" /> <span className="ml-2 text-sm">Cargando compras por pagar…</span>
              </div>
            ) : comprasPorPagar.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                {soloPendientes ? 'No hay compras por pagar con saldo' : 'No hay compras por pagar con ese filtro'}
              </p>
            ) : (
              <div className="divide-y">
                {comprasPorPagar.map((c) => {
                  const total = Number(c.total) || 0
                  const pagado = Number(c.pagado) || 0
                  const pend = pendienteDeCompra(c)
                  const comp = `${c.comprobante?.serie || ''}${c.comprobante?.numero ? `-${c.comprobante.numero}` : ''}`
                  const dias = diasDesde(c.fecha, ahoraPorPagar)
                  const vencido = c.vencimiento ? diasDesde(c.vencimiento, ahoraPorPagar) >= 0 && pend > 0 : false
                  return (
                    <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                      <div className="min-w-[9rem] flex-1">
                        <div className="truncate text-sm font-semibold">{c.proveedorNombre || '(sin nombre)'}</div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {c.proveedorDocumento ? `RUC ${c.proveedorDocumento} · ` : ''}
                          <span className="num">{comp || 'Sin comprobante'}</span>
                          {c.fecha ? ` · ${new Date(c.fecha).toLocaleDateString('es-PE')}` : ''}
                          {c.vencimiento ? ` · vence ${new Date(c.vencimiento).toLocaleDateString('es-PE')}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className={cn('num whitespace-nowrap text-sm font-bold', pend > 0 ? (vencido ? 'text-destructive' : 'text-red-600') : 'text-emerald-600')}>{fmt(pend)}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {pend > 0 ? `de ${fmt(total)} · ${dias} día(s)${vencido ? ' · VENCIDA' : ''}` : 'Pagada'}
                          {pagado > 0 && pend > 0 ? ` · pagado ${fmt(pagado)}` : ''}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Sale de las compras registradas con medio de pago <span className="font-semibold">«Por pagar»</span> (`tblCompras`).
            El saldo de cada fila lo decide `lib/credito-proveedor.ts`, la misma regla que el saldo del proveedor en su ficha.
            Para pagar, entrá a la ficha del proveedor.
          </p>
        </div>
      ) : tab === 'yape' ? (
        <ReporteAvisosYape />
      ) : tab === 'consolidado' ? (
        <div className="overflow-hidden rounded-xl border bg-card shadow-card">
          <div className="border-b px-4 py-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-bold">Consolidado de Boletas — Últimas 24h</span>
              <div className="flex items-center gap-2">
                <span className="num text-sm text-muted-foreground">{nvsDelDia.length} NV</span>
                {tienePermiso('consolidado') && nvsDelDia.length > 0 && (
                  <Button size="sm" onClick={handleConsolidar} disabled={consolidando}>
                    {consolidando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Receipt className="h-3.5 w-3.5" />}
                    {consolidando ? 'Consolidando…' : 'Consolidar a Boleta'}
                  </Button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-sm">
              <div className="rounded-lg bg-muted/60 p-2"><div className="text-xs text-muted-foreground">Total</div><div className="num font-bold">{fmt(totalConsolidado)}</div></div>
              <div className="rounded-lg bg-muted/60 p-2"><div className="text-xs text-muted-foreground">Efectivo</div><div className="num font-bold">{fmt(totalEfectivo)}</div></div>
              <div className="rounded-lg bg-muted/60 p-2"><div className="text-xs text-muted-foreground">Transferencia</div><div className="num font-bold">{fmt(totalTransferencia)}</div></div>
            </div>
          </div>
          <ListaPaginada
            items={nvsDelDia}
            renderItem={(d) => <Row key={d.id} d={d} />}
            empty={<p className="py-16 text-center text-sm text-muted-foreground">No hay notas de venta del día pendientes</p>}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1.5 rounded-xl overflow-x-auto min-w-0 max-w-full bg-muted p-1 tira-scroll">
              {SUNAT_TIPOS.map((t) => (
                <button key={t.key} onClick={() => setFiltroTipo(t.key)} className={cn('shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer', filtroTipo === t.key ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={exportarExcelSunat} disabled={sunatPag.items.length === 0}>
                <Download className="mr-1 h-3.5 w-3.5" /> Excel
              </Button>
              <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-9 rounded-lg border px-3 text-sm" />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card shadow-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="min-w-0">
                <span className="text-sm font-bold">{SUNAT_TIPOS.find((t) => t.key === filtroTipo)?.label}</span>
                {/* El alcance también acá: el Registro SUNAT está acotado igual que las NV (ver arriba). */}
                <p className="text-[11px] text-muted-foreground">
                  {verTodo ? 'Todos los documentos del mes' : 'Tus documentos del mes'}
                </p>
              </div>
              <span className="num text-sm text-muted-foreground">{sunatPag.total} doc · esta página {fmt(sumPaginaSunat)}</span>
            </div>
            <ListaHooked pag={sunatPag} renderItem={(d) => <Row key={d.id} d={d} sunat />} empty={<p className="py-16 text-center text-sm text-muted-foreground">Sin {SUNAT_TIPOS.find((t) => t.key === filtroTipo)?.label.toLowerCase()} en este mes</p>} />
          </div>

          {/* 🔑 Un retiro ES una boleta o una factura, pero se lista en SU pestaña: si estás mirando las
              boletas y no lo encontrás, acá está el motivo y el camino. */}
          {ultimoRetiroMes && filtroTipo !== 'RETIRO' && (
            <div className="rounded-xl border border-pink-300/70 bg-pink-50/70 p-3 text-xs dark:border-pink-500/30 dark:bg-pink-500/5">
              <p className="font-bold text-pink-700 dark:text-pink-300">¿Buscás un retiro sin cobro?</p>
              <p className="mt-1 leading-snug text-pink-800 dark:text-pink-200">
                Este mes hay retiros documentados con boleta o factura —el último es{' '}
                <strong className="num">{ultimoRetiroMes.serieNumero}</strong>
                {ultimoRetiroMes.estado ? ` (${ultimoRetiroMes.estado})` : ''}— y <strong>se listan aparte</strong>: el retiro no es una
                venta, así que tiene su propia pestaña.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-2 border-pink-300 text-pink-700 dark:border-pink-500/40 dark:text-pink-300"
                onClick={() => setFiltroTipo('RETIRO')}
              >
                Ver los retiros del mes
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Modal nota de crédito / débito (solo crea el doc, sin enviar) */}
      {notaDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-card p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-bold">Emitir {notaTipo}</h2>
              <button onClick={() => setNotaDoc(null)} className="text-muted-foreground hover:text-foreground cursor-pointer" aria-label="Cerrar">✕</button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              Sobre {notaDoc.serieNumero} · {fmt(notaDoc.venta?.total ?? 0)} · {notaDoc.venta?.cliente_nombre !== '-' ? notaDoc.venta?.cliente_nombre : 'Consumidor'}
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium">Tipo</label>
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  {(['NC', 'ND'] as const).map((t) => (
                    <button key={t} onClick={() => { setNotaTipo(t); setNotaMotivo(t === 'NC' ? '01' : '02') }} className={cn('h-10 rounded-lg text-sm font-bold border cursor-pointer', notaTipo === t ? (t === 'NC' ? 'bg-amber-500 text-white border-amber-500' : 'bg-pink-600 text-white border-pink-600') : 'bg-background hover:bg-accent')}>
                      {t === 'NC' ? 'Crédito' : 'Débito'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-sm font-medium">Motivo</label>
                <select value={notaMotivo} onChange={(e) => setNotaMotivo(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  {TIPOS_NOTA_SUNAT.filter((t) => t.tipo === (notaTipo === 'NC' ? 'credito' : 'debito')).map((t) => (
                    <option key={t.codigo + t.tipo} value={t.codigo}>{t.codigo} · {t.label}</option>
                  ))}
                </select>
              </div>
              {notaTipo === 'NC' && (
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={notaAfectaStock} onChange={(e) => setNotaAfectaStock(e.target.checked)} className="h-4 w-4 accent-amber-500" />
                  Reincorporar stock al inventario
                </label>
              )}
            </div>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setNotaDoc(null)}>Cancelar</Button>
              <Button className="flex-1" onClick={crearNota} disabled={creandoNota}>
                {creandoNota ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {creandoNota ? 'Emitiendo…' : `Emitir ${notaTipo}`}
              </Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Solo se crea el documento (correlativo + {notaTipo === 'NC' ? 'stock si aplica' : 'doc'}). No se envía a SUNAT.</p>
          </div>
        </div>
      )}

      {/* Modal Anular NV */}
      {clienteDoc && (
        <EditarClienteModal
          doc={clienteDoc as unknown as Record<string, any>}
          config={cfg as unknown as Record<string, any>}
          onCerrar={() => setClienteDoc(null)}
          onGuardado={() => nvPag.recargar()}
        />
      )}

      {anularDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">Anular Nota de Venta</h2>
              <button onClick={() => setAnularDoc(null)} className="text-muted-foreground hover:text-foreground cursor-pointer" aria-label="Cerrar">✕</button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              {anularDoc.serieNumero} · {fmt(anularDoc.venta?.total ?? 0)} · {anularDoc.venta?.cliente_nombre !== '-' ? anularDoc.venta?.cliente_nombre : 'Consumidor'}
            </p>
            <p className="mb-2 text-xs text-amber-700">Se revertirá el stock y se ajustará la caja del turno.</p>
            <textarea value={anularMotivo} onChange={(e) => setAnularMotivo(e.target.value)} placeholder="Motivo de la anulación (opcional)" rows={3} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setAnularDoc(null)}>Cancelar</Button>
              <Button className="flex-1 bg-destructive text-white hover:bg-destructive/90" onClick={handleAnular} disabled={procesando}>
                {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {procesando ? 'Anulando…' : 'Anular'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Corregir pago */}
      {corregirDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">Corregir tipo de pago</h2>
              <button onClick={() => setCorregirDoc(null)} className="text-muted-foreground hover:text-foreground cursor-pointer" aria-label="Cerrar">✕</button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">{corregirDoc.serieNumero} · {fmt(corregirDoc.venta?.total ?? 0)}</p>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium">Tipo de pago</label>
                <div className="mt-1 flex gap-1.5 rounded-xl overflow-x-auto min-w-0 max-w-full bg-muted p-1 tira-scroll">
                  {(['efectivo', 'transferencia'] as const).map((k) => (
                    <button key={k} onClick={() => setCorregirTipo(k)} className={cn('min-w-fit flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold cursor-pointer', corregirTipo === k ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground')}>
                      {k === 'efectivo' ? '💵 Efectivo' : '🏦 Transferencia'}
                    </button>
                  ))}
                </div>
              </div>
              {corregirTipo === 'transferencia' && (
                <div>
                  <label className="text-sm font-medium">Referencia</label>
                  <input value={corregirRef} onChange={(e) => setCorregirRef(e.target.value)} placeholder="N° de operación" className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" />
                </div>
              )}
            </div>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setCorregirDoc(null)}>Cancelar</Button>
              <Button className="flex-1" onClick={handleCorregir} disabled={procesando}>
                {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {procesando ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
