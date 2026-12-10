import { useQuery } from '@tanstack/react-query'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { ClaveFuncionPanel, RolUsuario } from '@woodtools/compartido'

import { supabase } from './nucleo/supabase'
import { retirosParaAprobar } from './servicios/retiros'
import { Icono, type NombreIcono } from './componentes/Iconos'
import { IndicadorDolar } from './componentes/IndicadorDolar'
import { ReportarProblema } from './componentes/ReportarProblema'
import { SelectorImpresora } from './componentes/SelectorImpresora'
import { ProveedorAgenteImpresion } from './nucleo/agenteImpresion'
import { usarAvisoDeEscritorio } from './nucleo/avisoEscritorio'
import { usarPermisosPanel } from './nucleo/permisos'
import { usarPublicarDireccionDelPanel } from './nucleo/publicarPanel'
import { ProveedorConsola } from './nucleo/consola'
import { ProveedorTelemetria } from './nucleo/telemetria'
import { usarSesion } from './nucleo/sesion'
import { PaginaActualizaciones } from './paginas/Actualizaciones'
import { PaginaArticulosAConfirmar } from './paginas/ArticulosAConfirmar'
import { PaginaCambiosDireccion } from './paginas/CambiosDireccion'
import { PaginaClientes } from './paginas/Clientes'
import { PaginaClientesAConfirmar } from './paginas/ClientesAConfirmar'
import { PaginaCobranzasVendedores } from './paginas/CobranzasVendedores'
import { PaginaColaImpresion } from './paginas/ColaImpresion'
import { PaginaCotizacionVentas } from './paginas/CotizacionVentas'
import { PaginaDatosTecnicos } from './paginas/DatosTecnicos'
import { PaginaReporteTecnico } from './paginas/ReporteTecnico'
import { PaginaReportesGestion } from './paginas/ReportesGestion'
import { PaginaIngreso } from './paginas/Ingreso'
import { PaginaLugaresEntregaACargar } from './paginas/LugaresEntregaACargar'
import { PaginaMapaClientes } from './paginas/MapaClientes'
import { PaginaBackup } from './paginas/Backup'
import { PaginaEstadoSeguimiento } from './paginas/EstadoSeguimiento'
import { PaginaMapaEnVivo } from './paginas/MapaEnVivo'
import { PaginaModificacionesClientes } from './paginas/ModificacionesClientes'
import { PaginaNotasPedido } from './paginas/NotasPedido'
import { PaginaProblemas } from './paginas/Problemas'
import { PaginaRetiros } from './paginas/Retiros'
import { PaginaHistorialRetiros } from './paginas/HistorialRetiros'
import { PaginaRolMaestro } from './paginas/RolMaestro'
import { PaginaRolesDeVisita } from './paginas/RolesDeVisita'
import { PaginaStock } from './paginas/Stock'
import { PaginaRecibosInternos } from './paginas/RecibosInternos'
import { PaginaTablero } from './paginas/Tablero'
import { PaginaUsuarios } from './paginas/Usuarios'
import { PaginaReporteTiempos } from './paginas/ReporteTiempos'
import { PaginaPermisos } from './paginas/Permisos'
import { PaginaPermisosEdicion } from './paginas/PermisosEdicion'

export function App() {
  const sesion = usarSesion()
  // La ruta entra al proveedor porque cambiar de página borra lo que la consola
  // haya destrabado: es la mitad de "cada vez hay que volver a escribirlo".
  const ubicacion = useLocation()

  // Los teléfonos necesitan saber en qué dirección está esta PC para poder
  // bajarse la app nueva. Se publica sola: el router puede cambiarla.
  usarPublicarDireccionDelPanel(sesion.esAdmin)

  // Qué secciones del panel ve este rol. admin ve todo; administración y
  // supervisor, lo que el admin les habilitó en "Permisos". Va antes de los
  // returns de abajo porque un hook no puede quedar del otro lado de un return.
  const permisos = usarPermisosPanel(sesion.perfil?.rol)

  if (sesion.cargando) {
    return (
      <div className="ingreso">
        <div style={{ color: 'var(--tinta)', fontWeight: 700 }}>Cargando…</div>
      </div>
    )
  }

  if (!sesion.perfil) {
    return <PaginaIngreso error={sesion.error} alIngresar={sesion.recargar} />
  }

  // Gatea una ruta por permiso de panel. Mientras la config no llegó se muestra
  // un cargando (no se rebota: si no, al que SÍ tiene acceso lo mandaba a `/`).
  const gate = (clave: ClaveFuncionPanel, element: ReactNode): ReactNode =>
    !permisos.listo ? (
      <div style={{ padding: 24, color: 'var(--tinta-tenue)' }}>Cargando…</div>
    ) : permisos.puedeVer(clave) ? (
      element
    ) : (
      <Navigate to="/" replace />
    )

  // El diagnóstico de geolocalización es una pantalla de depuración para los
  // teléfonos de prueba: la ven sólo las cuentas 27 y 12 (como el reporte de
  // tiempos, que hoy también es 27/12). No entra al catálogo de permisos.
  const ve27o12 = sesion.perfil.codigo_vendedor === '27' || sesion.perfil.codigo_vendedor === '12'

  return (
    <ProveedorAgenteImpresion>
    <ProveedorConsola
      rutaActual={ubicacion.pathname}
      permisos={{ ve_ubicacion_de_notas: !!sesion.perfil?.ve_ubicacion_de_notas }}
    >
    <ProveedorTelemetria perfilId={sesion.perfil.id} pathname={ubicacion.pathname}>
    <div className="marco">
      <BarraLateral
        nombre={sesion.perfil.nombre_completo}
        rol={sesion.perfil.rol}
        puedeVer={permisos.puedeVer}
        esAdmin={sesion.esAdmin}
        veReporteTiempos={!!sesion.perfil.ve_reporte_tiempos}
        ve27o12={ve27o12}
        apruebaRetiros={!!sesion.perfil.aprueba_retiros}
        veRetiros={!!sesion.perfil.ve_retiros}
        alSalir={sesion.salir}
      />

      <main className="contenido">
        <Routes>
          {/* El Tablero es el landing de cualquiera que entre al panel.
              Administración ve el suyo (sus colas de trabajo); el resto, el del día. */}
          <Route path="/" element={<PaginaTablero rol={sesion.perfil.rol} puedeVer={permisos.puedeVer} />} />
          {/* Permisos es sólo de admin: no entra al catálogo configurable. */}
          <Route
            path="/permisos"
            element={sesion.esAdmin ? <PaginaPermisos soloLectura={false} /> : <Navigate to="/" replace />}
          />
          <Route
            path="/backup"
            element={sesion.esAdmin ? <PaginaBackup /> : <Navigate to="/" replace />}
          />
          {/* Retiros pendientes de autorización. Quien firma (aprueba_retiros)
              los aprueba/rechaza; quien sólo tiene `ve_retiros` (#27 y #77) los
              ve en SÓLO LECTURA, para seguimiento. */}
          <Route
            path="/retiros"
            element={
              sesion.perfil.aprueba_retiros || sesion.perfil.ve_retiros ? (
                <PaginaRetiros soloLectura={!sesion.perfil.aprueba_retiros} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          {/* Historial de retiros autorizados: mismo público que los pendientes
              (quien autoriza + los usuarios con `ve_retiros`). No entra al
              catálogo de permisos (es por usuario, no por rol). */}
          <Route
            path="/historial-retiros"
            element={
              sesion.perfil.aprueba_retiros || sesion.perfil.ve_retiros ? (
                <PaginaHistorialRetiros />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          {/* La cola de pedidos de edición de clientes: sólo el admin aprueba. */}
          <Route
            path="/permisos-edicion"
            element={sesion.esAdmin ? <PaginaPermisosEdicion /> : <Navigate to="/" replace />}
          />
          {/* Reportes del Gestión (esta PC lee los .dbf y arma el PDF): sólo admin. */}
          <Route
            path="/reportes-gestion"
            element={sesion.esAdmin ? <PaginaReportesGestion /> : <Navigate to="/" replace />}
          />
          <Route path="/usuarios" element={gate('panel_usuarios', <PaginaUsuarios soloLectura={!sesion.esAdmin} />)} />
          <Route path="/clientes" element={gate('panel_clientes', <PaginaClientes rol={sesion.perfil.rol} esAdmin={sesion.esAdmin} />)} />
          <Route
            path="/clientes-a-confirmar"
            element={gate('panel_clientes_a_confirmar', <PaginaClientesAConfirmar soloLectura={!sesion.esAdministracion} />)}
          />
          <Route
            path="/modificaciones"
            element={gate('panel_modificaciones', <PaginaModificacionesClientes />)}
          />
          <Route
            path="/cambios-direccion"
            element={gate('panel_cambios_direccion', <PaginaCambiosDireccion soloLectura={!sesion.esAdministracion} />)}
          />
          <Route
            path="/lugares-entrega"
            element={gate(
              'panel_lugares_entrega_cargar',
              <PaginaLugaresEntregaACargar soloLectura={!sesion.esAdministracion} />,
            )}
          />
          <Route
            path="/a-confirmar"
            element={gate('panel_articulos_confirmar', <PaginaArticulosAConfirmar soloLectura={!sesion.esAdministracion} />)}
          />
          <Route
            path="/stock"
            element={gate('panel_stock', <PaginaStock soloLectura={!(sesion.esAdministracion || sesion.esPanol)} />)}
          />
          <Route
            path="/recibos"
            element={gate(
              'panel_recibos_internos',
              <PaginaRecibosInternos soloLectura={!(sesion.esAdministracion || sesion.esPanol)} />,
            )}
          />
          <Route
            path="/notas"
            element={gate(
              'panel_notas_pedido',
              <PaginaNotasPedido soloLectura={!sesion.esAdministracion} esAdmin={sesion.esAdmin} />,
            )}
          />
          <Route
            path="/cola-impresion"
            element={gate('panel_cola_impresion', <PaginaColaImpresion soloLectura={!sesion.esAdministracion} />)}
          />
          <Route path="/roles" element={gate('panel_roles_visita', <PaginaRolesDeVisita soloLectura={!sesion.esAdmin} esAdmin={sesion.esAdmin} />)} />
          <Route path="/cobranzas" element={gate('panel_cobranzas', <PaginaCobranzasVendedores esAdmin={sesion.esAdmin} />)} />
          <Route path="/rol-maestro" element={gate('panel_rol_maestro', <PaginaRolMaestro soloLectura={!sesion.esAdmin} />)} />
          <Route path="/mapa" element={gate('panel_mapa_en_vivo', <PaginaMapaEnVivo />)} />
          <Route
            path="/estado-seguimiento"
            element={ve27o12 ? <PaginaEstadoSeguimiento /> : <Navigate to="/" replace />}
          />
          <Route path="/clientes-mapa" element={gate('panel_mapa_clientes', <PaginaMapaClientes />)} />
          <Route path="/problemas" element={gate('panel_problemas', <PaginaProblemas soloLectura={!sesion.esAdmin} />)} />
          <Route
            path="/actualizaciones"
            element={gate(
              'panel_actualizaciones',
              <PaginaActualizaciones soloLectura={!sesion.esAdmin} />,
            )}
          />
          {/* El reporte / mapa de calor de tiempos: sólo quien tiene el flag
              `ve_reporte_tiempos` (hoy Admin Master y Ariel Sosa #12). Gateado
              por el flag del perfil, NO por `funciones` (que es por rol y admin
              ve todo). La RPC vuelve a chequear el permiso del lado del servidor. */}
          <Route
            path="/reporte-tiempos"
            element={
              sesion.perfil.ve_reporte_tiempos ? <PaginaReporteTiempos /> : <Navigate to="/" replace />
            }
          />
          {/* Módulo de Ventas (vendedor interno). */}
          <Route
            path="/ventas/datos-tecnicos"
            element={gate('panel_ventas_datos_tecnicos', <PaginaDatosTecnicos vendedorId={sesion.perfil.id} />)}
          />
          <Route
            path="/ventas/reporte-tecnico"
            element={gate('panel_ventas_reporte_tecnico', <PaginaReporteTecnico vendedorId={sesion.perfil.id} />)}
          />
          <Route
            path="/ventas/cotizacion"
            element={gate('panel_ventas_cotizaciones', <PaginaCotizacionVentas />)}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
    </ProveedorTelemetria>
    </ProveedorConsola>
    </ProveedorAgenteImpresion>
  )
}

function BarraLateral({
  nombre,
  rol,
  puedeVer,
  esAdmin,
  veReporteTiempos,
  ve27o12,
  apruebaRetiros,
  veRetiros,
  alSalir,
}: {
  nombre: string
  rol: string
  puedeVer: (clave: ClaveFuncionPanel) => boolean
  esAdmin: boolean
  veReporteTiempos: boolean
  ve27o12: boolean
  apruebaRetiros: boolean
  veRetiros: boolean
  alSalir: () => void
}) {
  // El globo rojo sobre "Usuarios" es lo que hace que las altas pendientes no
  // se queden esperando días: se ven desde cualquier pantalla.
  const { data: pendientes } = useQuery({
    queryKey: ['usuarios-pendientes'],
    queryFn: async () => {
      const { count } = await supabase
        .from('perfiles')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
      const { count: dispositivos } = await supabase
        .from('dispositivos')
        .select('id', { count: 'exact', head: true })
        .eq('autorizado', false)
      // También los pedidos de contraseña esperando que alguien los habilite:
      // es otra cosa que, si no salta un globo, se queda sin atender con un
      // vendedor afuera de la app.
      const { count: contrasenas } = await supabase
        .from('pedidos_contrasena')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
      return (count ?? 0) + (dispositivos ?? 0) + (contrasenas ?? 0)
    },
    refetchInterval: 30_000,
  })

  const { data: sinCliente } = useQuery({
    queryKey: ['notas-sin-cliente'],
    queryFn: async () => {
      const { count } = await supabase
        .from('notas_pedido')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente_cliente')
      return count ?? 0
    },
    refetchInterval: 30_000,
  })

  // #2: cuántos retiros esperan autorización. Va por la consulta directa (no la
  // RPC `retiros_para_aprobar`, que está gateada por `aprueba_retiros` y le
  // devolvería [] a quien sólo mira): así el globo también le aparece a los que
  // ven los retiros en sólo lectura (`ve_retiros`, #27/#77). La RLS igual sólo
  // deja leer notas ajenas a la oficina/admin, que es quien ve esta barra.
  const { data: retirosPend } = useQuery({
    queryKey: ['retiros-para-aprobar-count'],
    queryFn: async () => (await retirosParaAprobar()).length,
    enabled: apruebaRetiros || veRetiros,
    refetchInterval: 30_000,
  })

  const { data: aConfirmar } = useQuery({
    queryKey: ['a-confirmar-total'],
    queryFn: async () => {
      const { count } = await supabase
        .from('catalogo_articulos')
        .select('id', { count: 'exact', head: true })
        .eq('precio_a_confirmar', true)
      return count ?? 0
    },
    refetchInterval: 30_000,
  })

  // Productos que cruzaron a stock bajo/agotado y la oficina todavía no vio. Va
  // como globo sobre "Stock" y dispara el toast de abajo.
  const { data: stockBajo } = useQuery({
    queryKey: ['alertas-stock', 'count'],
    queryFn: async () => {
      const { count } = await supabase
        .from('alertas_stock')
        .select('id', { count: 'exact', head: true })
        .is('visto_en', null)
      return count ?? 0
    },
    refetchInterval: 30_000,
  })

  // Recibos internos por vencer o ya vencidos (pendientes). Va como globo sobre
  // "Recibos internos", igual que las demás colas de trabajo del panel.
  const { data: recibosAtender } = useQuery({
    queryKey: ['recibos-por-atender'],
    queryFn: async () => {
      const { count } = await supabase
        .from('vista_recibos_internos')
        .select('id', { count: 'exact', head: true })
        .eq('cumplido', false)
        .in('estado', ['por_vencer', 'vencido'])
      return count ?? 0
    },
    refetchInterval: 60_000,
  })

  // Clientes que cargó un vendedor y la oficina todavía no confirmó (código
  // definitivo). Van como globo para que no queden esperando sin que nadie mire.
  const { data: clientesAConfirmar } = useQuery({
    queryKey: ['clientes-a-confirmar-total'],
    queryFn: async () => {
      const { count } = await supabase
        .from('clientes')
        .select('id', { count: 'exact', head: true })
        .eq('provisorio', true)
        .eq('activo', true)
      return count ?? 0
    },
    refetchInterval: 30_000,
  })

  /**
   * Cuántas notas están esperando el papel.
   *
   * Va como globo en el menú porque la cola no sirve si hay que acordarse de
   * mirarla: el vendedor manda a imprimir desde la calle y necesita que en la
   * oficina alguien lo vea sin que nadie le avise.
   */
  const { data: aImprimir } = useQuery({
    queryKey: ['cola-impresion-total'],
    queryFn: async () => {
      const { count } = await supabase
        .from('ordenes_impresion')
        .select('id', { count: 'exact', head: true })
        .in('estado', ['pendiente', 'imprimiendo'])
      return count ?? 0
    },
    refetchInterval: 15_000,
  })

  /*
   * Cuantos problemas hay sin resolver.
   *
   * Va como globo por lo mismo que las altas pendientes: un reporte que hay que
   * acordarse de ir a mirar es un reporte que se queda dias sin leer, y del
   * otro lado hay alguien parado en la calle esperando.
   */
  const { data: problemas } = useQuery({
    queryKey: ['reportes-abiertos'],
    queryFn: async () => {
      const { count } = await supabase
        .from('reportes_problema')
        .select('id', { count: 'exact', head: true })
        .in('estado', ['nuevo', 'en_revision'])
      return count ?? 0
    },
    refetchInterval: 60_000,
  })

  /*
   * Cuántos cambios de dirección esperan que la oficina los aplique.
   *
   * Va como globo por lo mismo que los reportes: el vendedor corrige la
   * ubicación desde la calle y del otro lado alguien tiene que verlo y aplicarlo
   * a la base, si no la corrección se queda en un pedido que nadie mira.
   */
  const { data: cambiosDir } = useQuery({
    queryKey: ['cambios-direccion-pendientes'],
    queryFn: async () => {
      const { count } = await supabase
        .from('cambios_direccion')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
      return count ?? 0
    },
    refetchInterval: 30_000,
  })

  // Pedidos de administración para editar un cliente, esperando que el admin los
  // apruebe. Sólo lo mira el admin (es el único que aprueba), así que la consulta
  // no corre para el resto.
  const { data: edicionesPend } = useQuery({
    queryKey: ['permisos-edicion-pendientes'],
    queryFn: async () => {
      const { count } = await supabase
        .from('permisos_edicion_cliente')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
      return count ?? 0
    },
    enabled: esAdmin,
    refetchInterval: 30_000,
  })

  // Además del globo rojo, un toast de Windows (con sonido) cuando SUBE el número:
  // así la oficina se entera aunque esté en otra ventana. No avisa en la primera
  // carga ni cuando baja (se resolvió). Ver `usarAvisoDeEscritorio`.
  usarAvisoDeEscritorio(
    clientesAConfirmar,
    'Cliente nuevo para confirmar',
    (n) => `Hay ${n} cliente${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'} esperando que la oficina lo confirme.`,
  )
  usarAvisoDeEscritorio(
    edicionesPend,
    'Pedido para editar un cliente',
    (n) => `Hay ${n} pedido${n === 1 ? '' : 's'} de edición de cliente esperando que el admin lo apruebe.`,
  )
  usarAvisoDeEscritorio(
    stockBajo,
    'Stock bajo',
    (n) => `Hay ${n} producto${n === 1 ? '' : 's'} con stock bajo o agotado.`,
  )

  // Lugares de entrega del Gestión que quedaron sin ubicar y la oficina todavía
  // no cargó a mano. Va como globo para que la cola no se quede sin mirar.
  const { data: lugaresCrudo } = useQuery({
    queryKey: ['lugares-entrega-crudo-total'],
    queryFn: async () => {
      const { count } = await supabase
        .from('lugares_entrega_import')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'crudo')
      return count ?? 0
    },
    refetchInterval: 60_000,
  })

  // Cada enlace sabe a qué permiso de panel pertenece. El Tablero no tiene
  // permiso (lo ve cualquiera que entre); Permisos es `soloAdmin`. El resto se
  // esconde si el rol no lo tiene habilitado (admin ve todo).
  const enlaces: Array<{
    a: string
    icono: NombreIcono
    texto: string
    globo?: number
    permiso?: ClaveFuncionPanel
    soloAdmin?: boolean
    soloReporteTiempos?: boolean
    solo27o12?: boolean
    soloRetiros?: boolean
  }> = [
    { a: '/', icono: 'tablero', texto: 'Tablero' },
    { a: '/retiros', icono: 'retiros', texto: 'Retiros a autorizar', globo: retirosPend, soloRetiros: true },
    { a: '/historial-retiros', icono: 'historial', texto: 'Historial de retiros', soloRetiros: true },
    { a: '/reporte-tiempos', icono: 'reporte-tiempos', texto: 'Reporte de tiempos', soloReporteTiempos: true },
    { a: '/ventas/datos-tecnicos', icono: 'datos-tecnicos', texto: 'Cargar datos técnicos', permiso: 'panel_ventas_datos_tecnicos' },
    { a: '/ventas/reporte-tecnico', icono: 'reporte-tecnico', texto: 'Reporte técnico', permiso: 'panel_ventas_reporte_tecnico' },
    { a: '/ventas/cotizacion', icono: 'cotizacion', texto: 'Cotización', permiso: 'panel_ventas_cotizaciones' },
    { a: '/mapa', icono: 'navegacion', texto: 'Mapa en vivo', permiso: 'panel_mapa_en_vivo' },
    { a: '/estado-seguimiento', icono: 'seguimiento', texto: 'Estado de geolocalización', solo27o12: true },
    { a: '/clientes-mapa', icono: 'mapa', texto: 'Mapa', permiso: 'panel_mapa_clientes' },
    { a: '/notas', icono: 'notas', texto: 'Notas de pedido', globo: sinCliente, permiso: 'panel_notas_pedido' },
    { a: '/cola-impresion', icono: 'cola-impresion', texto: 'Cola de impresión', globo: aImprimir, permiso: 'panel_cola_impresion' },
    { a: '/reportes-gestion', icono: 'reporte-tecnico', texto: 'Reportes del Gestión', soloAdmin: true },
    { a: '/roles', icono: 'roles-visita', texto: 'Roles de visita', permiso: 'panel_roles_visita' },
    { a: '/cobranzas', icono: 'cobranzas', texto: 'Cobranzas de los vendedores', permiso: 'panel_cobranzas' },
    { a: '/rol-maestro', icono: 'rol-maestro', texto: 'Rol maestro', permiso: 'panel_rol_maestro' },
    { a: '/clientes', icono: 'clientes', texto: 'Clientes', permiso: 'panel_clientes' },
    { a: '/permisos-edicion', icono: 'ediciones', texto: 'Ediciones de clientes', globo: edicionesPend, soloAdmin: true },
    { a: '/clientes-a-confirmar', icono: 'clientes-nuevos', texto: 'Clientes a confirmar', globo: clientesAConfirmar, permiso: 'panel_clientes_a_confirmar' },
    { a: '/modificaciones', icono: 'modificaciones', texto: 'Modificaciones', permiso: 'panel_modificaciones' },
    { a: '/cambios-direccion', icono: 'cambios-direccion', texto: 'Cambios de dirección', globo: cambiosDir, permiso: 'panel_cambios_direccion' },
    { a: '/lugares-entrega', icono: 'lugares-entrega', texto: 'Lugares de entrega a cargar', globo: lugaresCrudo, permiso: 'panel_lugares_entrega_cargar' },
    { a: '/usuarios', icono: 'usuarios', texto: 'Usuarios', globo: pendientes, permiso: 'panel_usuarios' },
    { a: '/permisos', icono: 'permisos', texto: 'Permisos', soloAdmin: true },
    { a: '/backup', icono: 'backup', texto: 'Backup', soloAdmin: true },
    { a: '/a-confirmar', icono: 'a-confirmar', texto: 'A confirmar', globo: aConfirmar, permiso: 'panel_articulos_confirmar' },
    { a: '/stock', icono: 'stock', texto: 'Stock', globo: stockBajo, permiso: 'panel_stock' },
    { a: '/recibos', icono: 'recibos', texto: 'Recibos internos', globo: recibosAtender, permiso: 'panel_recibos_internos' },
    { a: '/problemas', icono: 'problemas', texto: 'Problemas', globo: problemas, permiso: 'panel_problemas' },
    { a: '/actualizaciones', icono: 'actualizaciones', texto: 'Actualizaciones', permiso: 'panel_actualizaciones' },
  ]

  const visibles = enlaces.filter((e) =>
    e.soloAdmin
      ? esAdmin
      : e.soloReporteTiempos
        ? veReporteTiempos
        : e.solo27o12
          ? ve27o12
          : e.soloRetiros
            ? apruebaRetiros || veRetiros
            : e.permiso
              ? puedeVer(e.permiso)
              : true,
  )

  return (
    <nav className="barra-lateral">
      <div className="marca-lateral">
        WOODTOOLS
        <small>Panel de administración</small>
      </div>

      {/* El dólar oficial en vivo, como en el encabezado del móvil. El pañolero
          NO lo ve: maneja stock, no cotiza ni factura, así que el tipo de cambio
          no le aporta nada. (El resto de los roles del panel sí lo ven.) */}
      {rol !== 'panol' && <IndicadorDolar />}

      {/* Arriba de todo: a qué impresora sale lo que se imprime (panel y
          teléfono). Lo pueden cambiar admin y administración; el resto lo ve
          informativo. */}
      <SelectorImpresora puedeElegir={esAdmin || rol === 'administracion'} />

      {/*
        Los enlaces scrollean solos (flex:1 + min-height:0). Antes iban sueltos
        dentro de la barra y, con catorce de ellos, empujaban el botón de salir
        abajo del borde: había que scrollear toda la barra para encontrarlo, así
        que parecía que el panel no dejaba cerrar sesión. Ahora el pie queda fijo.
      */}
      <div className="barra-lateral-lista">
        {visibles.map((e) => (
          <NavLink
            key={e.a}
            to={e.a}
            end={e.a === '/'}
            className={({ isActive }) => `enlace-lateral${isActive ? ' activo' : ''}`}
          >
            <span className="enlace-lateral-icono">
              <Icono nombre={e.icono} tamano={19} />
            </span>
            {e.texto}
            {e.globo ? <span className="globo">{e.globo}</span> : null}
          </NavLink>
        ))}
      </div>

      <div className="barra-lateral-pie">
        <div className="barra-lateral-usuario">
          {nombre}
          <br />
          <span style={{ textTransform: 'capitalize' }}>{rol}</span>
        </div>
        {/* Reportar un problema: a mano para cualquiera que use el panel, cae en
            la misma cola que los reportes de la app. */}
        <ReportarProblema />
        <button className="chico boton-salir" onClick={alSalir}>
          <Icono nombre="salir" tamano={16} /> Cerrar sesión
        </button>
      </div>
    </nav>
  )
}
