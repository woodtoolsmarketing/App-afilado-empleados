import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as FileSystem from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'

import { Aviso } from '../componentes/Estado'
import { BotonSecundario } from '../componentes/Botones'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel } from '../componentes/Pantalla'
import { HTML_COTIZACION } from '../cotizacion/web-cotizacion-empaquetada'
import { guardarCotizacion, obtenerCotizacion } from '../servicios/cotizaciones'
import type { PropsPantalla } from '../navegacion/tipos'
import { usarTema } from '../nucleo/tema'

/**
 * "COTIZACIÓN" (#5)
 *
 * El mismo formulario de cotización de la web/PC (proyecto-cotización), corriendo
 * adentro de un WebView. No hay una copia del código: el HTML empaquetado sale de
 * ese proyecto (ver herramientas/cotizacion), así que el formato y la cuenta son
 * idénticos a los tres lados.
 *
 * Lo propio del celular es el puente (herramientas/cotizacion/puente-cotizacion.js,
 * embebido): intercepta el PDF, y acá se GUARDA la cotización (el snapshot de los
 * datos, no el PDF: se regenera idéntico) y se COMPARTE (WhatsApp, mail, Archivos).
 *
 * Tres modos, según los parámetros:
 *   · nueva   → formulario en blanco (opcionalmente con el cliente precargado).
 *   · rehacer → reabre una guardada, editable, con la fecha de hoy. Guarda una nueva.
 *   · ver     → reabre una guardada tal cual y re-genera el MISMO PDF para
 *               compartirlo, sin guardar nada nuevo.
 */
// Un origen propio: sin esto Android trata la página como "about:blank" y bloquea
// el fetch del listado de localidades de los países que no son Argentina.
const ORIGEN = 'https://cotizaciones.woodtools.local/'

export function PantallaCotizacion({ navigation, route }: PropsPantalla<'Cotizacion'>) {
  const { colores } = usarTema()
  const cliente = useQueryClient()
  const { rehacerId, verId, clientePrefill } = route.params ?? {}
  const modo: 'nueva' | 'rehacer' | 'ver' = verId ? 'ver' : rehacerId ? 'rehacer' : 'nueva'
  const cotizacionId = verId ?? rehacerId

  const webRef = useRef<WebView>(null)
  const [cargando, setCargando] = useState(true)
  const [puenteListo, setPuenteListo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const inyectado = useRef(false)
  // Guarda sincrónica contra el doble toque: el cotizador puede mandar dos
  // mensajes 'pdf' seguidos (dos toques rápidos a "Terminar") antes de que React
  // re-dibuje, y sin esto se guardaría la cotización dos veces.
  const procesandoPdf = useRef(false)

  const {
    data: previa,
    error: errorPrevia,
    isLoading: cargandoPrevia,
    refetch: reintentarPrevia,
  } = useQuery({
    queryKey: ['cotizacion', cotizacionId],
    queryFn: () => obtenerCotizacion(cotizacionId!),
    enabled: !!cotizacionId,
  })

  // Cuando el puente está listo (y, si hace falta, ya llegó la cotización previa),
  // se inyecta la acción: precargar el cliente y/o cargar los datos guardados.
  useEffect(() => {
    if (!puenteListo || inyectado.current) return
    if (cotizacionId && !previa) return // esperar a que llegue la guardada
    inyectado.current = true

    if (clientePrefill) {
      webRef.current?.injectJavaScript(
        `window.prefillCliente(${JSON.stringify(clientePrefill)}); true;`,
      )
    }
    if (previa) {
      webRef.current?.injectJavaScript(
        `window.cargarCotizacion(${JSON.stringify(previa.datos)}, {fechaHoy:${modo === 'rehacer'}}); true;`,
      )
      if (modo === 'ver') {
        // Re-generar el mismo PDF para compartirlo, sin que el usuario toque nada.
        webRef.current?.injectJavaScript(
          `setTimeout(function(){var b=document.getElementById('btn-terminar');if(b)b.click();},200); true;`,
        )
      }
    }
  }, [puenteListo, previa, cotizacionId, clientePrefill, modo])

  async function compartirPdf(nombre: string, base64: string) {
    const limpio = String(nombre || 'Cotizacion.pdf').replace(/[\\/:*?"<>|]/g, '-')
    const uri = (FileSystem.cacheDirectory ?? '') + limpio
    await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 })
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: 'Cotización — compartir por WhatsApp, mail…',
        UTI: 'com.adobe.pdf',
      })
    } else {
      Alert.alert('PDF generado', 'Quedó guardado en:\n' + uri)
    }
  }

  async function alMensaje(evento: WebViewMessageEvent) {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(evento.nativeEvent.data)
    } catch {
      return
    }

    if (msg.tipo === 'listo') {
      setPuenteListo(true)
      return
    }
    if (msg.tipo === 'error') {
      Alert.alert('No se pudo armar el PDF', String(msg.mensaje))
      return
    }
    if (msg.tipo !== 'pdf') return

    // Un segundo 'pdf' (doble toque) mientras se procesa el primero se ignora.
    if (procesandoPdf.current) return
    procesandoPdf.current = true
    setOcupado(true)
    try {
      // Guardar la cotización, salvo que sea sólo "ver" (re-descargar la misma).
      if (modo !== 'ver') {
        await guardarCotizacion({
          clienteId: clientePrefill?.clienteId ?? previa?.cliente_id ?? null,
          clienteNombre: String(msg.cliente || previa?.cliente_nombre || ''),
          datos: msg.datos as never,
          herramientas: (msg.herramientas as string[]) ?? [],
          total: (msg.total as string) || null,
        })
        void cliente.invalidateQueries({ queryKey: ['cotizaciones'] })
      }
      await compartirPdf(String(msg.nombre), String(msg.base64))
      if (modo !== 'ver') {
        Alert.alert('Cotización guardada', 'Quedó en el historial. La compartiste por el menú de Android.', [
          { text: 'Ver historial', onPress: () => navigation.navigate('HistorialCotizaciones') },
          { text: 'Seguir acá', style: 'cancel' },
        ])
      }
    } catch (e) {
      Alert.alert('No se pudo guardar o compartir', (e as Error).message)
    } finally {
      setOcupado(false)
      procesandoPdf.current = false
    }
  }

  return (
    <Pantalla>
      <Encabezado />
      <Panel desplazable={false} contentStyle={estilos.panel}>
        <BarraPanel
          alVolver={() => navigation.goBack()}
          titulo={modo === 'rehacer' ? 'REHACER COTIZACIÓN' : modo === 'ver' ? 'COTIZACIÓN' : 'NUEVA COTIZACIÓN'}
        />
        <View style={estilos.cuerpo}>
          {cotizacionId && errorPrevia ? (
            // Una cotización que se quería ver/rehacer y no se pudo traer: sin
            // esto el WebView mostraba un formulario EN BLANCO, como si los datos
            // guardados se hubieran perdido. Se avisa y se deja reintentar.
            <View style={estilos.error}>
              <Aviso tono="error" titulo="No pudimos abrir la cotización">
                Revisá la conexión. La cotización sigue guardada: esto es un problema para traerla, no
                algo que le haya pasado.
              </Aviso>
              <BotonSecundario titulo="Reintentar" alTocar={() => void reintentarPrevia()} />
            </View>
          ) : (
            <>
              <WebView
                ref={webRef}
                source={{ html: HTML_COTIZACION, baseUrl: ORIGEN }}
                originWhitelist={['*']}
                onMessage={alMensaje}
                onLoadEnd={() => setCargando(false)}
                javaScriptEnabled
                domStorageEnabled
                setSupportMultipleWindows={false}
                keyboardDisplayRequiresUserAction={false}
                style={estilos.web}
              />
              {(cargando || ocupado || (!!cotizacionId && cargandoPrevia)) && (
                <View style={[estilos.tapa, { backgroundColor: colores.campoBlanco }]}>
                  <ActivityIndicator size="large" color={colores.rojo} />
                </View>
              )}
            </>
          )}
        </View>
      </Panel>
    </Pantalla>
  )
}

const estilos = StyleSheet.create({
  panel: { padding: 0 },
  cuerpo: { flex: 1, overflow: 'hidden' },
  error: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
  web: { flex: 1, backgroundColor: '#ffffff' },
  tapa: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.85,
  },
})
