import {
  NavigationContainer,
  useNavigationContainerRef,
  type InitialState,
  type NavigationState,
  type Theme,
} from '@react-navigation/native'
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack'
import * as Notifications from 'expo-notifications'
import { type ComponentType, useCallback, useEffect, useRef } from 'react'
import { AppState } from 'react-native'

import { BotonMenu } from '../componentes/Botones'
import { Aviso, Cargando } from '../componentes/Estado'
import { Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import { usarSesion } from '../nucleo/sesion'
import { usarTema, type Tema } from '../nucleo/tema'
import { PantallaAgregarDestino } from '../pantallas/AgregarDestino'
import { PantallaBloqueoUbicacion, usarBloqueoUbicacion } from '../pantallas/BloqueoUbicacion'
import { PantallaCalendarioEnvios } from '../pantallas/CalendarioEnvios'
import { PantallaCalendarioVisitas } from '../pantallas/CalendarioVisitas'
import { PantallaClientesDelDia } from '../pantallas/ClientesDelDia'
import { PantallaCuentas } from '../pantallas/Cuentas'
import { PantallaListaSemanal } from '../pantallas/ListaSemanal'
import { PantallaMapaClientes } from '../pantallas/MapaClientes'
import { PantallaHistorialCobranzas } from '../pantallas/Cobranzas'
import { PantallaComunicacionInterna } from '../pantallas/ComunicacionInterna'
import { PantallaConfiguracion } from '../pantallas/Configuracion'
import { PantallaCorregirDireccion } from '../pantallas/CorregirDireccion'
import { PantallaDestinoVisitado } from '../pantallas/DestinoVisitado'
import { PantallaEditarProspecto } from '../pantallas/EditarProspecto'
import { PantallaDetalleNota } from '../pantallas/DetalleNota'
import { PantallaDetalleVisita } from '../pantallas/DetalleVisita'
import { PantallaEnPreparacion } from '../pantallas/EnPreparacion'
import { PantallaVisitas } from '../pantallas/Visitas'
import { PantallaCambiarContrasena } from '../pantallas/CambiarContrasena'
import { PantallaEstadoCuenta } from '../pantallas/EstadoCuenta'
import { PantallaHistorial } from '../pantallas/HistorialVisitas'
import { PantallaGenerarNota } from '../pantallas/GenerarNota'
import { PantallaHistorialNotas } from '../pantallas/HistorialNotas'
import { PantallaNotasPedido } from '../pantallas/NotasPedido'
import { PantallaNuevoCliente } from '../pantallas/NuevoCliente'
import { PantallaNotasImpresas } from '../pantallas/NotasImpresas'
import { PantallaCotizacion } from '../pantallas/Cotizacion'
import { PantallaHistorialCotizaciones } from '../pantallas/HistorialCotizaciones'
import { PantallaCargarDatosTecnicos } from '../pantallas/CargarDatosTecnicos'
import { PantallaReporteTecnicoVentas } from '../pantallas/ReporteTecnicoVentas'
import { PantallaNotasPendientes } from '../pantallas/NotasPendientes'
import { PantallaRetirosParaAprobar } from '../pantallas/RetirosParaAprobar'
import { PantallaVistaPreviaNota } from '../pantallas/VistaPreviaNota'
import { PantallaIniciarSesion } from '../pantallas/IniciarSesion'
import { PantallaMenu } from '../pantallas/Menu'
import { PantallaRecorrido } from '../pantallas/Recorrido'
import { PantallaMisImpresiones } from '../pantallas/MisImpresiones'
import { PantallaRolDeVisita } from '../pantallas/RolDeVisita'
import { PantallaStockDisponible } from '../pantallas/StockDisponible'
import { PantallaClientes } from '../pantallas/admin/Clientes'
import { PantallaModificaciones } from '../pantallas/admin/Modificaciones'
import { PantallaUsuarios } from '../pantallas/admin/Usuarios'
import { PantallaReportarProblema } from '../pantallas/ReportarProblema'
import { usarAvisoDeApkAlEntrar } from '../servicios/avisoDeApk'
import { usarBloqueoDeCaptura } from '../servicios/bloqueoDeCaptura'
import { usarPermisos } from '../servicios/permisos'
import { usarCandado } from '../servicios/presencia'
import { marcarPantalla, pausarTelemetria, reanudarTelemetria } from '../servicios/telemetria'
import type { ParametrosApp } from './tipos'

const Pila = createNativeStackNavigator<ParametrosApp>()

/**
 * La pantalla que ocupa 'Menu' antes de que la cuenta esté habilitada, según el
 * estado de sesión. Lo que no esté en el mapa cae en PantallaEstadoCuenta. Es un
 * mapa y no una cadena de ternarios por la regla "Data Over Logic".
 */
const PANTALLA_PRE_INGRESO: Partial<
  Record<string, ComponentType<NativeStackScreenProps<ParametrosApp, 'Menu'>>>
> = {
  sin_sesion: PantallaIniciarSesion,
  debe_cambiar_contrasena: PantallaCambiarContrasena,
}

/**
 * El tema que ve React Navigation.
 *
 * Es aparte del nuestro y hay que darselo igual: lo que pinta el hueco entre
 * una pantalla y la siguiente durante la transicion es ESTE `background`, no
 * el de nuestras pantallas. Con el tema oscuro puesto y este color fijo en
 * rojo, cada vez que se navega aparecia un destello rojo entre dos pantallas
 * negras.
 */
function temaDeLaNavegacion(tema: Tema): Theme {
  return {
    dark: tema.oscuro,
    colors: {
      primary: tema.colores.rojo,
      background: tema.colores.fondo,
      card: tema.colores.fondo,
      text: tema.colores.blanco,
      border: tema.colores.borde,
      notification: tema.colores.rojoAccion,
    },
    fonts: {
      regular: { fontFamily: 'Poppins_400Regular', fontWeight: '400' },
      medium: { fontFamily: 'Poppins_500Medium', fontWeight: '500' },
      bold: { fontFamily: 'Poppins_700Bold', fontWeight: '700' },
      heavy: { fontFamily: 'Poppins_800ExtraBold', fontWeight: '800' },
    },
  }
}

/**
 * Enrutado por estado de sesión.
 *
 * Hay tres pilas mutuamente excluyentes, no una sola con guardas: mientras la
 * cuenta no esté habilitada, las pantallas de la app ni siquiera existen en el
 * árbol de navegación.
 */
export function Navegacion() {
  const estado = usarSesion((s) => s.estado)
  // Las pantallas de administración se registran en la pila SÓLO para un admin.
  // El backend ya gatea cada operación por `perfiles.rol` y el menú esconde la
  // sección; registrarlas por rol además cierra la lectura por si en el futuro
  // se cablea un deep link o un navigate desde otro lado.
  const esAdmin = usarSesion((s) => s.perfil?.rol === 'admin')
  // #2: la pantalla de autorizar retiros se registra en la pila SÓLO para quien
  // autoriza (hoy Ariel). El menú ya esconde el botón y la RPC corta server-side;
  // gatear también la ruta cierra un navigate/deep link futuro desde otro lado.
  const apruebaRetiros = usarSesion((s) => s.perfil?.aprueba_retiros === true)
  const tema = usarTema()

  /**
   * Fijarse solo si hay un instalador nuevo.
   *
   * Va acá y no en una pantalla porque no pertenece a ninguna: es de la app
   * entera, tiene que pasar entre en la pantalla que entre, y tiene que pasar
   * una sola vez y no cada vez que el vendedor vuelve al menú. Va antes del
   * corte de arriba porque un hook no puede quedar del otro lado de un return.
   */
  usarAvisoDeApkAlEntrar(estado === 'habilitado')

  /**
   * El candado del teléfono.
   *
   * Va acá por lo mismo que el aviso de la app nueva: es de la app entera y no
   * de una pantalla. Y va ANTES del corte de abajo porque un hook no puede
   * quedar del otro lado de un return.
   */
  const candado = usarCandado(estado === 'habilitado')

  /**
   * El bloqueo de capturas de pantalla.
   *
   * Va acá por lo mismo que el candado y el aviso de la app: es de la app entera
   * y tiene que correr antes del corte de abajo (un hook no puede quedar del
   * otro lado de un return). Lee el rol solo: bloquea a vendedor y
   * administración, y deja afuera a admin y supervisor.
   */
  usarBloqueoDeCaptura()

  /**
   * Los permisos por rol, para gatear las rutas sensibles (Cobranzas, Mapa).
   *
   * Va acá arriba por lo mismo que los otros hooks: no puede quedar del otro
   * lado de un return. Esconder el botón no alcanza; registrar la ruta sólo
   * cuando el rol la tiene habilitada cierra también un navigate directo.
   */
  const { puedeVer } = usarPermisos()

  /**
   * El bloqueo por "Permitir todo el tiempo".
   *
   * Va acá arriba por lo mismo que el candado y los otros hooks: es de la app
   * entera y no puede quedar del otro lado de un return. El dueño lo pidió para
   * TODOS los que usan la app: sin el permiso de ubicación de fondo no se deja
   * avanzar (corte abajo, después del candado).
   */
  const bloqueoUbic = usarBloqueoUbicacion(estado === 'habilitado')

  /**
   * Telemetría de tiempos: el único punto para cronometrar cuánto pasa el
   * vendedor en cada pantalla, sin tocar cada una. `onReady` abre el tramo de la
   * pantalla inicial; `onStateChange`, el de cada navegación. Sólo se mide con la
   * cuenta habilitada: las pantallas de pre-ingreso (todas bajo el nombre 'Menu')
   * no cuentan, así que ahí se cierra el tramo con `marcarPantalla(null)`.
   */
  const navRef = useNavigationContainerRef<ParametrosApp>()
  /**
   * #1: la pantalla donde está el vendedor, guardada para sobrevivir al candado.
   *
   * Al bloquearse el teléfono, abajo se devuelve la pantalla de desbloqueo en vez
   * del `NavigationContainer` —a propósito, para no dejar montados los datos del
   * cliente—, así que al desbloquear el contenedor se MONTA DE CERO y, sin estado
   * inicial, caería siempre en la primera ruta ('Menu'). `Navegacion` NO se
   * desmonta con el candado (sólo cambia lo que devuelve), así que esta `ref`
   * sobrevive: `onStateChange` la mantiene al día y, al remontar, se le pasa como
   * `initialState` para volver exactamente a donde estaba. También cubre el
   * remonte por el bloqueo de "Permitir todo el tiempo".
   */
  const estadoNavGuardado = useRef<NavigationState | undefined>(undefined)
  const alCambiarRuta = useCallback(() => {
    // Guardar la pila actual para poder restaurarla si el candado (o el bloqueo de
    // ubicación) remonta el contenedor. Corre en `onReady` y en `onStateChange`.
    if (navRef.isReady()) estadoNavGuardado.current = navRef.getRootState()
    if (usarSesion.getState().estado !== 'habilitado') {
      marcarPantalla(null)
      return
    }
    marcarPantalla(navRef.getCurrentRoute()?.name ?? null)
  }, [navRef])

  // Con el candado puesto no se cuenta tiempo: se cierra el tramo abierto. Al
  // desbloquear, el NavigationContainer se vuelve a montar y `onReady` reabre.
  useEffect(() => {
    if (candado.bloqueado) pausarTelemetria()
  }, [candado.bloqueado])

  // Reanudar el cronómetro al volver al frente, SÓLO si no está trabado el candado:
  // si no, el tiempo de la pantalla de desbloqueo se contaría como uso. (El
  // `pausar` al ir al fondo vive en App.tsx, junto al resto del ciclo de vida.)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && !candado.bloqueado) reanudarTelemetria()
    })
    return () => sub.remove()
  }, [candado.bloqueado])

  /**
   * #2: tocar el push de "aprobar retiro" abre la pantalla de autorización.
   *
   * `useLastNotificationResponse` cubre el arranque en FRÍO (el push que abrió la
   * app) y en CALIENTE (ya estaba abierta). Va acá arriba con el resto de los
   * hooks: no puede quedar del otro lado de un return. En frío la respuesta llega
   * antes de que exista la pila, así que el efecto depende del estado/candado y
   * reintenta cuando la cuenta queda habilitada y la ruta (gateada por
   * `aprueba_retiros`) se monta. La `ref` evita que un cambio de estado posterior
   * (p. ej. destrabar el candado) vuelva a navegar con el mismo push ya atendido.
   */
  const respuestaPush = Notifications.useLastNotificationResponse()
  const pushAtendido = useRef<Notifications.NotificationResponse | null>(null)
  useEffect(() => {
    if (!respuestaPush || pushAtendido.current === respuestaPush) return
    const data = respuestaPush.notification.request.content.data as
      | { tipo?: string; retiroId?: string }
      | undefined
    if (data?.tipo !== 'aprobacion_retiro') return
    if (estado !== 'habilitado' || !apruebaRetiros) return
    if (candado.bloqueado || bloqueoUbic.estado !== 'ok') return
    if (!navRef.isReady()) return
    pushAtendido.current = respuestaPush
    navRef.navigate('RetirosParaAprobar', { retiroId: data.retiroId })
    // En Android `useLastNotificationResponse` devuelve el push que LANZÓ la app
    // incluso al reabrirla desde el launcher, lo que re-navegaría en cada
    // arranque. Limpiarla —recién DESPUÉS de navegar, para no perder el retiroId
    // en el reintento en frío— evita ese rebote.
    void Notifications.clearLastNotificationResponseAsync()
  }, [respuestaPush, estado, apruebaRetiros, candado.bloqueado, bloqueoUbic.estado, navRef])

  if (estado === 'cargando') {
    return (
      <Pantalla>
        <Cargando texto="Verificando tu cuenta…" />
      </Pantalla>
    )
  }

  /*
   * Con el candado puesto no se dibuja la app.
   *
   * Se devuelve otra cosa en vez de tapar con un modal: un modal encima del
   * navegador deja las pantallas montadas y sus datos en memoria, y lo que hay
   * que cerrar es el acceso a lo que se ve, no sólo a lo que se toca.
   */
  if (candado.bloqueado) {
    return (
      <Pantalla>
        <Panel sinReporte>
          <TituloPanel>WOODTOOLS</TituloPanel>
          <Aviso tono="info" titulo="Desbloqueá para entrar">
            Usá la huella, la cara o el PIN del teléfono. Es la misma llave con la que abrís el
            resto del equipo.
          </Aviso>
          <BotonMenu
            titulo="DESBLOQUEAR"
            alTocar={() => void candado.desbloquear()}
            cargando={candado.verificando}
          />
        </Panel>
      </Pantalla>
    )
  }

  /*
   * Sin "Permitir todo el tiempo" tampoco se dibuja la app.
   *
   * Mismo criterio que el candado —se devuelve otra cosa en vez de un modal, así
   * no queda la app montada detrás— y va DESPUÉS de él (primero el teléfono
   * bloqueado, después el permiso). Se destraba solo al volver de Ajustes con el
   * permiso dado: el hook re-chequea al pasar la app al frente.
   */
  if (estado === 'habilitado' && bloqueoUbic.estado !== 'ok') {
    // 'verificando' → Cargando: el chequeo del permiso es asíncrono y la app no
    // se dibuja hasta tener respuesta (si no, quedaría un instante usable; ver
    // usarBloqueoUbicacion). 'falta' → la pantalla que guía a Ajustes.
    return bloqueoUbic.estado === 'verificando' ? (
      <Pantalla>
        <Cargando texto="Un momento…" />
      </Pantalla>
    ) : (
      <PantallaBloqueoUbicacion motivo={bloqueoUbic.motivo} alRevisar={bloqueoUbic.revisar} />
    )
  }

  return (
    <NavigationContainer
      ref={navRef}
      theme={temaDeLaNavegacion(tema)}
      /*
       * #1: al remontar tras el candado, volver a la pantalla donde estaba el
       * vendedor en vez de caer en 'Menu'. El cast es por un roce de tipos de RN
       * v7 (getRootState() da NavigationState con `stale:false`; initialState pide
       * InitialState con `stale?:true`), pero en ejecución un estado completo ES un
       * initialState válido —es el mecanismo documentado de restauración—. Sólo con
       * la cuenta habilitada: los otros estados tienen una sola pantalla.
       */
      initialState={
        estado === 'habilitado'
          ? (estadoNavGuardado.current as unknown as InitialState)
          : undefined
      }
      onReady={alCambiarRuta}
      onStateChange={alCambiarRuta}
    >
      <Pila.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
        {estado !== 'habilitado' ? (
          // Pre-ingreso: una sola pantalla 'Menu' según el estado (ver
          // PANTALLA_PRE_INGRESO). CambiarContrasena es pantalla propia y no un
          // cartel: de acá no se sale sin cambiarla.
          <Pila.Screen name="Menu" component={PANTALLA_PRE_INGRESO[estado] ?? PantallaEstadoCuenta} />
        ) : (
          <>
            <Pila.Screen name="Menu" component={PantallaMenu} />
            <Pila.Screen name="Visitas" component={PantallaVisitas} />
            <Pila.Screen name="Recorrido" component={PantallaRecorrido} />
            {/*
              Una visita por parada. Sin getId, un navigate a la visita de
              OTRA parada (el "Llegaste… ¿Cargamos la visita?" del recorrido,
              por ejemplo) reusaba la que estaba abierta y le cambiaba la
              parada: lo tildado para A se guardaba como visita de B. Con el
              id, cada parada tiene su pantalla y el popTo que vuelve de la
              nota encuentra la suya.
            */}
            <Pila.Screen
              name="DestinoVisitado"
              component={PantallaDestinoVisitado}
              getId={({ params }) => params.paradaId}
            />
            <Pila.Screen name="AgregarDestino" component={PantallaAgregarDestino} />
            <Pila.Screen name="EditarProspecto" component={PantallaEditarProspecto} />
            <Pila.Screen name="CorregirDireccion" component={PantallaCorregirDireccion} />
            <Pila.Screen name="Historial" component={PantallaHistorial} />
            <Pila.Screen name="DetalleVisita" component={PantallaDetalleVisita} />
            <Pila.Screen name="Configuracion" component={PantallaConfiguracion} />
            <Pila.Screen name="Cuentas" component={PantallaCuentas} />
            <Pila.Screen name="NotasPedido" component={PantallaNotasPedido} />
            <Pila.Screen name="GenerarNota" component={PantallaGenerarNota} />
            <Pila.Screen name="NuevoCliente" component={PantallaNuevoCliente} />
            <Pila.Screen name="NotasPendientes" component={PantallaNotasPendientes} />
            {/* Cobranzas y Mapa se gatean por la matriz de permisos del panel
                (arrancan admin-only): la ruta se registra sólo si el rol la tiene
                habilitada, así un navigate directo desde otro lado tampoco la
                abre. El menú y el botón "Cobré esta nota" también se esconden. */}
            {puedeVer('cobranzas') ? (
              <Pila.Screen name="Cobranzas" component={PantallaHistorialCobranzas} />
            ) : null}
            <Pila.Screen name="CalendarioEnvios" component={PantallaCalendarioEnvios} />
            <Pila.Screen name="CalendarioVisitas" component={PantallaCalendarioVisitas} />
            <Pila.Screen name="ComunicacionInterna" component={PantallaComunicacionInterna} />
            <Pila.Screen name="ReportarProblema" component={PantallaReportarProblema} />
            <Pila.Screen name="ClientesDelDia" component={PantallaClientesDelDia} />
            <Pila.Screen name="ListaSemanal" component={PantallaListaSemanal} />
            {puedeVer('mapa_clientes') ? (
              <Pila.Screen name="MapaClientes" component={PantallaMapaClientes} />
            ) : null}
            <Pila.Screen name="RolDeVisita" component={PantallaRolDeVisita} />
            <Pila.Screen name="MisImpresiones" component={PantallaMisImpresiones} />
            <Pila.Screen name="StockDisponible" component={PantallaStockDisponible} />
            {esAdmin ? (
              <>
                <Pila.Screen name="AdminUsuarios" component={PantallaUsuarios} />
                <Pila.Screen name="AdminClientes" component={PantallaClientes} />
                <Pila.Screen name="AdminModificaciones" component={PantallaModificaciones} />
              </>
            ) : null}
            <Pila.Screen name="NotasImpresas" component={PantallaNotasImpresas} />
            <Pila.Screen name="HistorialNotas" component={PantallaHistorialNotas} />
            <Pila.Screen name="DetalleNota" component={PantallaDetalleNota} />
            <Pila.Screen name="VistaPrevia" component={PantallaVistaPreviaNota} />
            {apruebaRetiros ? (
              <Pila.Screen name="RetirosParaAprobar" component={PantallaRetirosParaAprobar} />
            ) : null}
            <Pila.Screen name="Cotizacion" component={PantallaCotizacion} />
            <Pila.Screen name="HistorialCotizaciones" component={PantallaHistorialCotizaciones} />
            {/* Módulo de Ventas (vendedor interno): la ruta se registra sólo si
                el rol la tiene habilitada, como Cobranzas/Mapa. */}
            {puedeVer('ventas_datos_tecnicos') ? (
              <Pila.Screen name="CargarDatosTecnicos" component={PantallaCargarDatosTecnicos} />
            ) : null}
            {puedeVer('ventas_reporte_tecnico') ? (
              <Pila.Screen name="ReporteTecnicoVentas" component={PantallaReporteTecnicoVentas} />
            ) : null}
            <Pila.Screen name="EnPreparacion" component={PantallaEnPreparacion} />
          </>
        )}
      </Pila.Navigator>
    </NavigationContainer>
  )
}
