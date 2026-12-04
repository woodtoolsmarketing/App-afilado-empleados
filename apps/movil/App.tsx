import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  Poppins_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/poppins'
import { focusManager, QueryClientProvider } from '@tanstack/react-query'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { DescargaDeApk } from './src/componentes/DescargaDeApk'
import { Navegacion } from './src/navegacion/Navegacion'
import { clienteConsultas } from './src/nucleo/consultas'
import { usarSesion } from './src/nucleo/sesion'
import { usarAjustesDeTema, usarTema } from './src/nucleo/tema'
import { supabase } from './src/nucleo/supabase'

// La import nombrada TAMBIÉN corre el efecto secundario del módulo: registra la
// tarea de segundo plano. TaskManager exige que la definición corra en el
// arranque, antes de que el sistema pueda despertar la app para entregar
// ubicaciones.
import { pedirPermisoDeSeguimientoSiFalta, revisarSeguimiento } from './src/servicios/ubicacion'
import { flushTelemetria, pausarTelemetria } from './src/servicios/telemetria'

void SplashScreen.preventAutoHideAsync()

export default function App() {
  const arrancar = usarSesion((s) => s.arrancar)
  const estado = usarSesion((s) => s.estado)

  /**
   * El tema se lee del teléfono antes de dibujar nada.
   *
   * Está arriba de todo y bloquea el primer dibujado a propósito: leer
   * AsyncStorage es asíncrono, así que si la app arrancara mientras tanto,
   * el que eligió el tema oscuro vería medio segundo de pantalla roja antes
   * de que se acomode. Medio segundo alcanza para que parezca que algo falló.
   */
  const cargarTema = usarAjustesDeTema((s) => s.cargar)
  const temaListo = usarAjustesDeTema((s) => s.listo)
  const tema = usarTema()

  useEffect(() => {
    void cargarTema()
  }, [cargarTema])

  const [fuentesListas, errorFuentes] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Poppins_800ExtraBold,
  })

  // Si las fuentes no cargan (caché corrupta, un asset que no bajó en una
  // actualización) `fuentesListas` nunca se pone en true. Sin contemplar el
  // error, el `return null` de abajo deja la pantalla EN BLANCO para siempre:
  // una traba dura, con splash oculto y nada dibujado. Preferimos arrancar con
  // la tipografía del sistema —se ve distinto, no roto— antes que no arrancar.
  const fuentesResueltas = fuentesListas || errorFuentes != null

  useEffect(() => {
    void arrancar()
  }, [arrancar])

  useEffect(() => {
    if (fuentesResueltas && temaListo && estado !== 'cargando') void SplashScreen.hideAsync()
  }, [fuentesResueltas, temaListo, estado])

  // Sin esto, el token deja de renovarse cuando la app queda en segundo plano
  // y el vendedor vuelve a una sesión vencida a mitad del recorrido.
  //
  // Y de paso avisamos a React Query cuándo la app vuelve al frente: en React
  // Native, `refetchOnWindowFocus` (ya puesto en Menu y NotasPedido) no hace
  // nada hasta que se conecta el focusManager a AppState. Con esto, al volver
  // de una llamada o del bolsillo, las pantallas montadas se refrescan solas si
  // los datos ya están viejos (staleTime 30s) — por ejemplo si la oficina movió
  // un destino mientras tanto. Reusamos este mismo listener para no suscribir
  // AppState dos veces.
  useEffect(() => {
    const suscripcion = AppState.addEventListener('change', (siguiente) => {
      const activo = siguiente === 'active'
      focusManager.setFocused(activo)
      if (activo) supabase.auth.startAutoRefresh()
      else supabase.auth.stopAutoRefresh()
      // Telemetría de tiempos: al irse al fondo se cierra el tramo en curso y se
      // drena la cola (antes de que Android suspenda). El reanudar al volver vive
      // en Navegacion, gateado por el candado (no contar la pantalla de bloqueo).
      if (!activo) pausarTelemetria()
      void flushTelemetria()
      // Seguimiento por horario: al volver al frente se revisa si hay que prender
      // (flag + habilitado + permiso) o apagar el seguimiento del vendedor.
      if (activo) void revisarSeguimiento(usarSesion.getState().estado === 'habilitado')
    })
    supabase.auth.startAutoRefresh()
    // Al arrancar se drena lo que haya quedado de una sesión anterior sin señal.
    void flushTelemetria()
    return () => suscripcion.remove()
  }, [])

  // Seguimiento por horario: cuando cambia el acceso, se revisa. Al quedar
  // habilitado se pide el permiso "siempre" si falta (una vez, y sólo a quien
  // tiene el flag) y arranca si corresponde. Si DEJÓ de estar habilitado sin
  // cerrar sesión, `revisarSeguimiento` lo corta.
  useEffect(() => {
    if (estado === 'cargando') return
    const habilitado = estado === 'habilitado'
    void (async () => {
      if (habilitado) await pedirPermisoDeSeguimientoSiFalta()
      await revisarSeguimiento(habilitado)
    })()
  }, [estado])

  // Un reloj cada pocos minutos revisa el seguimiento: cubre el caso de que la
  // oficina prenda/apague el flag con la app abierta y quieta, cuando no hay un
  // cambio de foco que dispare el arranque o el corte.
  useEffect(() => {
    const t = setInterval(
      () => void revisarSeguimiento(usarSesion.getState().estado === 'habilitado'),
      5 * 60_000,
    )
    return () => clearInterval(t)
  }, [])

  if (!fuentesResueltas || !temaListo) return null

  return (
    // GestureHandlerRootView envuelve todo: react-native-gesture-handler lo exige
    // como raíz para que anden los gestos (el arrastre para reordenar el
    // recorrido, #4). Sin él los gestos no disparan.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={clienteConsultas}>
          {/* Oscura sobre el lienzo claro; clara sobre el casi-negro del tema oscuro. */}
          <StatusBar style={tema.oscuro ? 'light' : 'dark'} backgroundColor={tema.colores.fondo} />
          <Navegacion />
          {/* El modal de "bajando la actualización", global: la descarga puede
              arrancar desde cualquier pantalla (ofrecerApk) y el progreso se sigue
              viendo aunque el vendedor navegue. */}
          <DescargaDeApk />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
