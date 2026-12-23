import { Loader2 } from 'lucide-react'
import * as React from 'react'
import { collection, getDocs, query, where, orderBy } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { COL } from '@/constants/colecciones'
import { Button } from '@/components/ui/button'
import { useNotifications } from '@/components/notifications'
import { useAuth } from '@/context/auth'
import { buscarTurnoAbierto } from '@/services/turnos'
import { registrarPagoProveedor, obtenerPagosProveedor, type PagoProveedor } from '@/services/pagos-proveedores'
import { obtenerComprasPorPagarProveedor, recalcularSaldoProveedor, type CompraPorPagar } from '@/services/compras'
import { esCompraConSaldo, pendienteDeCompra, saldoDeCompras } from '@/lib/credito-proveedor'

const fmt = (n: number) => 'S/ ' + (Number(n) || 0).toFixed(2)
const fmtFecha = (iso?: string) => {
  if (!iso) return '-'
  const d = new Date(iso)
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
}

type CompraItem = {
  productoNombre: string
  cantidad: number
  precioUnitario: number
}

type CompraRegistro = {
  compraId: string
  proveedor: string
  totalPagado: number
  nota: string
  fecha: string
  items: CompraItem[]
}

/** El comprobante del proveedor, en una línea (`F001-000123`), o vacío si no se cargó. */
const comprobanteDe = (c: CompraPorPagar): string => {
  const x = c.comprobante || {}
  const serie = String(x.serie || '').trim()
  const numero = String(x.numero || '').trim()
  if (serie && numero) return `${serie}-${numero}`
  return serie || numero || ''
}

export function ProveedorHistorial({
  proveedorId,
  proveedorNombre,
  saldoPendiente,
  onCambio,
}: {
  proveedorId: string
  proveedorNombre: string
  saldoPendiente: number
  /** Avisa que el saldo cambió (pago o recálculo) para que la ficha lo vuelva a leer. */
  onCambio?: () => void
}) {
  const { toast } = useNotifications()
  const { user } = useAuth()
  const [compras, setCompras] = React.useState<CompraRegistro[]>([])
  const [pagos, setPagos] = React.useState<PagoProveedor[]>([])
  /** 🔑 Las compras hechas «por pagar» con su saldo: la deuda con su comprobante. */
  const [porPagar, setPorPagar] = React.useState<CompraPorPagar[]>([])
  const [cargando, setCargando] = React.useState(true)
  const [tab, setTab] = React.useState<'compras' | 'pagos'>('compras')
  const [pagoMonto, setPagoMonto] = React.useState('')
  const [pagoTipo, setPagoTipo] = React.useState<'efectivo' | 'transferencia' | 'yape' | 'plin'>('efectivo')
  const [pagoNota, setPagoNota] = React.useState('')
  const [pagando, setPagando] = React.useState(false)
  const [turnoId, setTurnoId] = React.useState<string | null>(null)
  /** Compra que se está pagando (`''` = pago a cuenta del saldo global). */
  const [compraSel, setCompraSel] = React.useState('')
  const [recalculando, setRecalculando] = React.useState(false)

  React.useEffect(() => {
    buscarTurnoAbierto(user?.uid, true).then((t) => setTurnoId(t?.id ?? null))
  }, [user?.uid])

  const recargarPagos = React.useCallback(async () => {
    const [p, cp] = await Promise.all([obtenerPagosProveedor(proveedorId), obtenerComprasPorPagarProveedor(proveedorId)])
    setPagos(p)
    setPorPagar(cp)
  }, [proveedorId])

  React.useEffect(() => {
    if (!proveedorId) return
    setCargando(true)
    Promise.all([
      cargarCompras(proveedorId),
      obtenerPagosProveedor(proveedorId),
      obtenerComprasPorPagarProveedor(proveedorId),
    ])
      .then(([c, p, cp]) => {
        setCompras(c)
        setPagos(p)
        setPorPagar(cp)
      })
      .finally(() => setCargando(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `cargarCompras` sólo depende del nombre
  }, [proveedorId])

  async function cargarCompras(pid: string): Promise<CompraRegistro[]> {
    try {
      const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ')
      const pidNorm = norm(pid)
      const nombreNorm = norm(proveedorNombre)

      const grupos: Record<string, CompraRegistro> = {}

      // 1) Compras desde tblMovimientos (Inventarios > Compras)
      const q = query(collection(db, COL.MOVIMIENTOS), where('tipoMovimiento', '==', 'compra'), orderBy('fecha', 'desc'))
      const snap = await getDocs(q)
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>
        const meta = (data.metadata || {}) as Record<string, unknown>
        const provId = (meta.proveedorId as string) || ''
        const provNombre = (meta.proveedor as string) || ''
        const provIdNorm = norm(provId)
        const provNombreNorm = norm(provNombre)
        const matchId = provIdNorm === pidNorm && provIdNorm !== ''
        const matchNombre = provNombreNorm === nombreNorm && provNombreNorm !== ''
        if (!matchId && !matchNombre) continue
        const compraId = (meta.compraId as string) || d.id
        if (!grupos[compraId]) {
          grupos[compraId] = { compraId, proveedor: provNombre || proveedorNombre, totalPagado: (meta.totalPagado as number) || 0, nota: (meta.nota as string) || (data.motivo as string) || '', fecha: (data.fecha as string) || '', items: [] }
        }
        grupos[compraId].items.push({ productoNombre: (data.productoNombre as string) || '', cantidad: (data.cantidad as number) || 0, precioUnitario: (meta.precioUnitario as number) || 0 })
      }

      // 2) Compras desde tblEgresos (Categoría "Compras")
      const qEg = query(collection(db, COL.EGRESOS), where('categoria', '==', 'Compras'))
      const snapEg = await getDocs(qEg)
      for (const d of snapEg.docs) {
        const data = d.data() as Record<string, unknown>
        const provId = (data.proveedorId as string) || ''
        const provNombre = (data.proveedorNombre as string) || ''
        const ruc = (data.rucProveedor as string) || ''
        const provIdNorm = norm(provId)
        const provNombreNorm = norm(provNombre)
        const rucNorm = norm(ruc)
        const matchId = provIdNorm === pidNorm && provIdNorm !== ''
        const matchNombre = provNombreNorm === nombreNorm && provNombreNorm !== ''
        const matchRuc = rucNorm === pidNorm && rucNorm !== ''
        if (!matchId && !matchNombre && !matchRuc) continue
        const compraId = d.id
        if (!grupos[compraId]) {
          grupos[compraId] = { compraId, proveedor: provNombre || proveedorNombre, totalPagado: (data.monto as number) || 0, nota: (data.descripcion as string) || '', fecha: (data.fecha as string) || '', items: [] }
        }
      }

      return Object.values(grupos).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
    } catch { return [] }
  }

  // 🔑 Las compras que todavía se deben. El saldo de cada una lo decide `pendienteDeCompra`.
  const pendientes = React.useMemo(() => porPagar.filter((c) => esCompraConSaldo(c)), [porPagar])
  const saldoCalculado = React.useMemo(() => saldoDeCompras(porPagar), [porPagar])
  const compra = React.useMemo(() => porPagar.find((c) => c.id === compraSel) || null, [porPagar, compraSel])
  /** El saldo de la ficha quedó viejo respecto de las compras ⇒ se avisa y se ofrece recalcular. */
  const descuadre = Math.abs(saldoCalculado - saldoPendiente) > 0.01
  const tope = compra ? pendienteDeCompra(compra) : saldoPendiente

  async function handlePago() {
    const monto = parseFloat(pagoMonto) || 0
    if (monto <= 0) { toast('Ingresa un monto válido', 'warning'); return }
    if (monto - tope > 0.01) {
      toast(compra ? 'El monto supera lo que falta pagar de esa compra' : 'El monto supera el saldo pendiente', 'warning')
      return
    }
    setPagando(true)
    const r = await registrarPagoProveedor(proveedorId, { monto, tipoPago: pagoTipo, nota: pagoNota, ...(compra ? { compraId: compra.id } : {}) }, turnoId)
    setPagando(false)
    if (r.success) {
      toast('Pago registrado', 'success')
      setPagoMonto('')
      setPagoNota('')
      setCompraSel('')
      await recargarPagos()
      onCambio?.()
    } else {
      toast(r.error || 'Error', 'error')
    }
  }

  async function handleRecalcular() {
    setRecalculando(true)
    const r = await recalcularSaldoProveedor(proveedorId)
    setRecalculando(false)
    if (r.success) {
      toast(`Saldo recalculado: ${fmt(r.saldo ?? 0)}`, 'success')
      onCambio?.()
    } else {
      toast(r.error || 'Error al recalcular', 'error')
    }
  }

  return (
    <div className="space-y-3">
      {/* Saldo */}
      <div className="flex items-center justify-between rounded-xl border p-3">
        <div>
          <span className="text-sm font-semibold">Saldo pendiente</span>
          {descuadre && (
            <p className="text-[11px] text-amber-600">
              Las compras por pagar suman {fmt(saldoCalculado)}: el saldo de la ficha está desactualizado.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-lg font-extrabold ${saldoPendiente > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{fmt(saldoPendiente)}</span>
          <Button variant="ghost" size="sm" className="h-7 text-[11px] text-muted-foreground hover:text-foreground" onClick={handleRecalcular} disabled={recalculando}>
            {recalculando ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
            Recalcular
          </Button>
        </div>
      </div>

      {/* 🔑 Cuentas por pagar: las compras que generaron la deuda, con su comprobante */}
      {pendientes.length > 0 && (
        <div className="rounded-xl border p-3">
          <p className="mb-2 text-xs font-bold text-muted-foreground">Compras por pagar ({pendientes.length})</p>
          <div className="divide-y">
            {pendientes.map((c) => {
              const pend = pendienteDeCompra(c)
              const comp = comprobanteDe(c)
              return (
                <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <div className="min-w-[8rem] flex-1">
                    <div className="num text-sm font-semibold">{comp || 'Sin comprobante'}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {fmtFecha(c.fecha)}
                      {c.vencimiento ? ` · vence ${fmtFecha(c.vencimiento)}` : ''}
                      {c.nota ? ` · ${c.nota}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="num text-sm font-bold text-red-600">{fmt(pend)}</div>
                    <div className="text-[11px] text-muted-foreground">de {fmt(Number(c.total) || 0)}</div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setCompraSel(c.id); setPagoMonto(String(pend)) }}
                    className={compraSel === c.id ? 'border-primary text-primary' : ''}
                  >
                    {compraSel === c.id ? 'Elegida' : 'Pagar'}
                  </Button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Registrar pago */}
      {saldoPendiente > 0 && (
        <div className="rounded-xl border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">
              {compra ? `Pagar la compra ${comprobanteDe(compra) || 'seleccionada'}` : 'Registrar pago (a cuenta)'}
            </p>
            {compra && (
              <button onClick={() => { setCompraSel(''); setPagoMonto('') }} className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer">
                Quitar selección
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input type="number" inputMode="decimal" value={pagoMonto} onChange={(e) => setPagoMonto(e.target.value)} placeholder="Monto S/" className="h-9 flex-1 rounded-lg border px-2 text-sm" />
            <select value={pagoTipo} onChange={(e) => setPagoTipo(e.target.value as typeof pagoTipo)} className="h-9 rounded-lg border px-2 text-xs">
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="yape">Yape</option>
              <option value="plin">Plin</option>
            </select>
          </div>
          <input value={pagoNota} onChange={(e) => setPagoNota(e.target.value)} placeholder="Nota (opcional)" className="h-9 w-full rounded-lg border px-2 text-xs" />
          {turnoId && pagoTipo === 'efectivo' && (
            <p className="text-[11px] text-muted-foreground">Se registrará como gasto del turno abierto (efectivo).</p>
          )}
          <Button size="sm" onClick={handlePago} disabled={pagando} className="w-full">
            {pagando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {pagando ? 'Procesando…' : compra ? 'Pagar compra' : 'Registrar pago'}
          </Button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 rounded-xl overflow-x-auto min-w-0 max-w-full bg-muted p-1 tira-scroll text-xs">
        <button onClick={() => setTab('compras')} className={`min-w-fit flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 font-bold cursor-pointer ${tab === 'compras' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
          Compras ({compras.length})
        </button>
        <button onClick={() => setTab('pagos')} className={`min-w-fit flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 font-bold cursor-pointer ${tab === 'pagos' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
          Pagos ({pagos.length})
        </button>
      </div>

      {cargando && (
        <div className="flex items-center justify-center py-4"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
      )}

      {!cargando && tab === 'compras' && (
        <div className="space-y-2">
          {compras.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Sin compras registradas</p>
          ) : compras.map((c) => (
            <div key={c.compraId} className="rounded-xl border p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">{fmtFecha(c.fecha)}</span>
                <span className="text-sm font-extrabold">{fmt(c.totalPagado)}</span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{c.items.length} producto{c.items.length !== 1 ? 's' : ''}</p>
              {c.nota && <p className="mt-0.5 text-[11px] text-muted-foreground">📝 {c.nota}</p>}
            </div>
          ))}
        </div>
      )}

      {!cargando && tab === 'pagos' && (
        <div className="space-y-2">
          {pagos.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Sin pagos registrados</p>
          ) : pagos.map((p, idx) => (
            <div key={idx} className="flex items-center justify-between rounded-xl border p-3">
              <div>
                <span className="text-xs font-bold">{fmtFecha(p.fecha)}</span>
                {p.nota && <p className="text-[11px] text-muted-foreground">{p.nota}</p>}
              </div>
              <div className="text-right">
                <span className="text-sm font-extrabold text-emerald-600">-{fmt(p.monto)}</span>
                <p className="text-[10px] text-muted-foreground capitalize">{p.tipoPago}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
