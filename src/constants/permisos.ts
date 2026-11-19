// Mismas claves/roles que helper/UsuariosHelper.js de la app RN.
export const CLAVES_PERMISOS = {
  inventario: 'inventario',
  turnos: 'turnos',
  reportes: 'reportes',
  ventas: 'ventas',
  dashboard: 'dashboard',
  clientes: 'clientes',
  estadoCuenta: 'estadoCuenta',
  compras: 'compras',
  reporteTurnos: 'reporteTurnos',
  reporteFechas: 'reporteFechas',
  arqueoCaja: 'arqueoCaja',
  estadisticas: 'estadisticas',
  notasVenta: 'notasVenta',
  consolidado: 'consolidado',
  registroVentas: 'registroVentas',
  kardex: 'kardex',
  comandosVoz: 'comandosVoz',
  configuracion: 'configuracion',
  informacion: 'informacion',
  usuarios: 'usuarios',
  crearProducto: 'crearProducto',
  editarProducto: 'editarProducto',
  eliminarProducto: 'eliminarProducto',
  ajustarStock: 'ajustarStock',
  verCostos: 'verCostos',
  anularVenta: 'anularVenta',
  cobrarCredito: 'cobrarCredito',
  imprimirTicket: 'imprimirTicket',
  abrirTurno: 'abrirTurno',
  cerrarTurno: 'cerrarTurno',
  rectificarCaja: 'rectificarCaja',
  corregirPago: 'corregirPago',
  egresos: 'egresos',
  auditoria: 'auditoria',
  verTodo: 'verTodo',
  sire: 'sire',
  ventasPorEmpleado: 'ventasPorEmpleado',
  rotacionInventario: 'rotacionInventario',
  dashboardOperaciones: 'dashboardOperaciones',
  editarMontoInicial: 'editarMontoInicial',
  rectificarTurno: 'rectificarTurno',
  proveedores: 'proveedores',
  enviarACaja: 'enviarACaja',
  verVentasPendientes: 'verVentasPendientes',
  cobrarVenta: 'cobrarVenta',
  cancelarVentaPendiente: 'cancelarVentaPendiente',
  reportesPorVendedor: 'reportesPorVendedor',
  aplicarDescuento: 'aplicarDescuento',
  /**
   * 🔑 **Bajar el XML y el CDR de un comprobante ya enviado a SUNAT** (decisión del usuario, 03/10/2026).
   * Lo tienen **ADMIN y GERENTE** por defecto y se puede **prender por usuario** en `Usuarios → Editar`.
   * ⚠️ Es un permiso **de interfaz**: el XML/CDR viaja dentro del propio comprobante (`sunat.xml`/`sunat.cdr`),
   * que cualquiera que lea documentos ya puede leer por API ⇒ esto controla el **botón**, no el dato
   * (mismo criterio que `aplicarDescuento`). ⚠️ La app móvil no conoce esta clave y la ignora.
   */
  descargarXmlSunat: 'descargarXmlSunat',
  /**
   * 🔑 **Sacar mercadería sin cobrarla** (cortesía, uso propio, muestra) — decisión del usuario,
   * 08/10/2026: lo hacen **ADMIN y GERENTE** y nadie más; se puede **prender por usuario** en
   * `Usuarios → Editar`. ⚠️ Como `aplicarDescuento`, es un permiso **de interfaz**: el servicio
   * (`registrarRetiro`) valida el motivo, el comprobante y el stock, pero quién puede hacerlo lo decide
   * la pantalla. ⚠️ La app móvil no conoce esta clave y la ignora.
   */
  retiroGratuito: 'retiroGratuito',
  /**
   * 🔑 **Corregirle el cliente a una nota de venta** (09/10/2026): el cliente compró sin dar su nombre y
   * después pide *«esa nota pero con mi nombre»*. Lo tienen **ADMIN, GERENTE y CAJERO** (el cajero es quien
   * atiende el reclamo en el mostrador) y se quita por usuario en `Usuarios → Editar`. ⚠️ La regla de
   * cuándo se puede (no consolidada, no anulada, solo NV) vive en `lib/edicion-cliente.ts` y el servicio la
   * revalida. ⚠️ La app móvil no conoce esta clave y la ignora.
   */
  editarClienteVenta: 'editarClienteVenta',
} as const

const ALL_TRUE = Object.fromEntries(Object.values(CLAVES_PERMISOS).map((k) => [k, true]))
const ALL_FALSE = Object.fromEntries(Object.values(CLAVES_PERMISOS).map((k) => [k, false]))

export const PERMISOS_POR_ROL: Record<string, Record<string, boolean>> = {
  ADMIN: { ...ALL_TRUE },
  GERENTE: { ...ALL_TRUE, usuarios: false, configuracion: false, eliminarProducto: false, rectificarTurno: false, proveedores: false },
  CAJERO: {
    ...ALL_FALSE,
    ventas: true,
    turnos: true,
    dashboard: true,
    dashboardOperaciones: true,
    clientes: true,
    notasVenta: true,
    reportes: true,
    imprimirTicket: true,
    abrirTurno: true,
    cerrarTurno: true,
    cobrarCredito: true,
    crearProducto: true,
    editarProducto: true,
    ajustarStock: true,
    informacion: true,
    egresos: true,
    verVentasPendientes: true,
    cobrarVenta: true,
    cancelarVentaPendiente: true,
    reportesPorVendedor: true,
    aplicarDescuento: true,
    // El cajero es quien escucha el reclamo («quería la nota con mi nombre»).
    editarClienteVenta: true,
  },
  VENDEDOR: {
    ...ALL_FALSE,
    ventas: true,
    turnos: true,
    dashboard: true,
    clientes: true,
    notasVenta: true,
    imprimirTicket: true,
    crearProducto: true,
    editarProducto: true,
    informacion: true,
    enviarACaja: true,
    // El vendedor SÍ puede descontar (comportamiento histórico), pero ahora el dueño tiene el
    // interruptor por usuario (`Usuarios → Editar`) y el tope máximo en `Configuración → Empresa`.
    aplicarDescuento: true,
  },
  ALMACEN: {
    ...ALL_FALSE,
    inventario: true,
    kardex: true,
    compras: true,
    proveedores: true,
    rotacionInventario: true,
    crearProducto: true,
    editarProducto: true,
    eliminarProducto: true,
    ajustarStock: true,
    verCostos: true,
    informacion: true,
  },
}

export const MODULOS = [
  { key: 'dashboards', label: 'Dashboards', permisos: ['dashboard', 'dashboardOperaciones'] },
  { key: 'modulos', label: 'Módulos (Tabs)', permisos: ['inventario', 'turnos', 'reportes', 'ventas'] },
  { key: 'drawer', label: 'Opciones del Menú', permisos: ['clientes', 'estadoCuenta', 'compras', 'proveedores', 'reporteTurnos', 'reporteFechas', 'arqueoCaja', 'estadisticas', 'notasVenta', 'consolidado', 'registroVentas', 'kardex', 'comandosVoz', 'configuracion', 'informacion', 'usuarios', 'egresos', 'auditoria', 'sire', 'ventasPorEmpleado', 'rotacionInventario'] },
  { key: 'funciones', label: 'Funciones', permisos: ['crearProducto', 'editarProducto', 'eliminarProducto', 'ajustarStock', 'verCostos', 'anularVenta', 'cobrarCredito', 'imprimirTicket', 'abrirTurno', 'cerrarTurno', 'rectificarCaja', 'corregirPago', 'editarMontoInicial', 'rectificarTurno', 'enviarACaja', 'verVentasPendientes', 'cobrarVenta', 'cancelarVentaPendiente', 'reportesPorVendedor', 'aplicarDescuento', 'descargarXmlSunat', 'retiroGratuito', 'editarClienteVenta'] },
  { key: 'accesos', label: 'Acceso Especial', permisos: ['verTodo'] },
]

export const LABELS_PERMISOS: Record<string, string> = {
  inventario: 'Inventario',
  turnos: 'Turnos',
  reportes: 'Reportes',
  ventas: 'Ventas',
  dashboard: 'Dashboard Gerencial',
  clientes: 'Clientes',
  estadoCuenta: 'Estado de Cuenta',
  compras: 'Compras por Fecha',
  reporteTurnos: 'Reporte por Turnos',
  reporteFechas: 'Reporte por Fechas',
  arqueoCaja: 'Arqueo de Caja',
  estadisticas: 'Estadísticas',
  notasVenta: 'Notas de Venta',
  consolidado: 'Consolidado de Boletas',
  registroVentas: 'Registro Ventas SUNAT',
  kardex: 'Kardex por Producto',
  comandosVoz: 'Comandos de Voz',
  configuracion: 'Configuración',
  informacion: 'Información',
  usuarios: 'Gestión de Usuarios',
  crearProducto: 'Crear Producto',
  editarProducto: 'Editar Producto',
  eliminarProducto: 'Eliminar Producto',
  ajustarStock: 'Ajustar Stock',
  verCostos: 'Ver Costos',
  anularVenta: 'Anular Venta',
  cobrarCredito: 'Cobrar Crédito',
  imprimirTicket: 'Imprimir Ticket',
  abrirTurno: 'Abrir Turno',
  cerrarTurno: 'Cerrar Turno',
  rectificarCaja: 'Rectificar Caja',
  corregirPago: 'Corregir Pago',
  egresos: 'Egresos / Gastos',
  auditoria: 'Auditoría',
  verTodo: 'Ver todo (acceso especial)',
  sire: 'Registro SIRE',
  ventasPorEmpleado: 'Ventas por Empleado',
  rotacionInventario: 'Rotación de Inventario',
  dashboardOperaciones: 'Dashboard Operaciones',
  editarMontoInicial: 'Editar Monto Inicial',
  rectificarTurno: 'Rectificar Turno Cerrado',
  proveedores: 'Proveedores',
  enviarACaja: 'Enviar Venta a Caja',
  verVentasPendientes: 'Ver Ventas Pendientes',
  cobrarVenta: 'Cobrar Venta Pendiente',
  cancelarVentaPendiente: 'Cancelar Venta Pendiente',
  reportesPorVendedor: 'Reportes por Vendedor',
  aplicarDescuento: 'Aplicar descuento manual',
  descargarXmlSunat: 'Descargar XML y CDR (SUNAT)',
  retiroGratuito: 'Retirar sin cobrar (cortesía)',
  editarClienteVenta: 'Cambiar el cliente de una nota de venta',
}

export const ROLES = ['ADMIN', 'GERENTE', 'CAJERO', 'VENDEDOR', 'ALMACEN', 'PERSONALIZADO']

export function permisosPorRol(rol: string): Record<string, boolean> {
  return { ...(PERMISOS_POR_ROL[rol] || PERMISOS_POR_ROL.CAJERO) }
}

/**
 * **¿Tiene este usuario el permiso?** — la regla única, espejo de `puede()` en `firestore.rules`.
 *
 * 🔑 El permiso **explícito manda** (`true` o `false` guardados en `tblUsuarios/{uid}.permisos`) y,
 * si la clave **no está guardada** (un permiso nuevo, o una ficha vieja), vale el **default del rol**.
 * Estaba escrita a mano en tres lugares (el contexto, la ficha de usuario y la alerta de vendedores
 * sin caja); tenerla en uno solo evita que la pantalla y el servicio digan cosas distintas.
 */
export function permisoEfectivo(
  permisos: Record<string, boolean> | null | undefined,
  rol: string | null | undefined,
  clave: string
): boolean {
  const explicito = (permisos ?? {})[clave]
  if (explicito === true) return true
  if (explicito === false) return false
  return permisosPorRol(rol || 'CAJERO')[clave] === true
}

/**
 * **¿Esta ficha es la de un vendedor que manda a caja?** (`enviarACaja` sí y `cobrarVenta` no).
 *
 * ⚠️ Es por **permisos y no por rol**: el rol `PERSONALIZADO` existe y los permisos se pisan por
 * usuario. Es la misma cuenta que usa el PDV para decidir si el botón grande es «Enviar a caja», así
 * que un cajero que además vende (tiene `cobrarVenta`) **no** entra acá — y no se le pide caja para
 * algo que hace en el mostrador.
 */
export function esVendedorDePedidos(
  permisos: Record<string, boolean> | null | undefined,
  rol: string | null | undefined
): boolean {
  return permisoEfectivo(permisos, rol, 'enviarACaja') && !permisoEfectivo(permisos, rol, 'cobrarVenta')
}
