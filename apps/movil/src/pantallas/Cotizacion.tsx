import AsyncStorage from '@react-native-async-storage/async-storage'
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
import { AUTOCOMPLETAR_JS } from '../cotizacion/autocompletar-cotizacion'
import { HTML_COTIZACION } from '../cotizacion/web-cotizacion-empaquetada'
import { buscarClientes } from '../servicios/clientes'
import { guardarCotizacion, obtenerCotizacion } from '../servicios/cotizaciones'
// El dólar oficial de hoy sale de este servicio (ojo: NO el obtenerCotizacion de
// arriba, que trae una cotización guardada). Va aliasado para no chocar.
import { buscarArticulos, obtenerCotizacion as obtenerDolarHoy } from '../servicios/notasPedido'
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

// #5: la carpeta que el vendedor elige la 1ª vez para "Guardar" un PDF, para no
// volver a preguntarla cada vez.
const CLAVE_CARPETA_PDF = 'cotizacion.carpetaPdf'

// #3: ajuste SÓLO del celular (no toca el proyecto web/PC). Fija únicamente el
// LOGO arriba (una barra chica, sticky) y deja scrollear el resto del membrete
// (dirección, "COTIZACION", fecha) junto con los campos. Así la hoja no "salta"
// con el teclado, pero queda lugar cómodo para escribir (antes, con el membrete
// entero fijo, los campos quedaban apretados contra el teclado). El cuerpo
// scrollea dentro de .hoja (body en overflow:hidden para que no se mueva la
// página). Es idempotente (no duplica el <style> ni la barra del logo).
const CSS_MOVIL =
  'html,body{height:100%!important;margin:0!important;overflow:hidden!important}' +
  'body{padding:0!important}' +
  '.hoja{height:100%!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch!important;margin:0!important}' +
  '.barra-logo-movil{position:sticky!important;top:0!important;z-index:30!important;background:#fff!important;display:flex!important;justify-content:center!important;align-items:center!important;gap:18px!important;padding:8px 0 6px!important;border-bottom:1px solid #ddd!important}' +
  '.barra-logo-movil img{height:46px!important;width:auto!important}'
// Agrega el <style> y clona SÓLO los logos a una barra fija arriba de .hoja,
// ocultando los originales. Corre antes de pintar (ahí sólo aplica el CSS) y de
// nuevo en onLoadEnd, cuando ya existe el DOM para clonar.
const INYECTAR_MOVIL =
  '(function(){try{' +
  'if(!document.querySelector("style[data-movil]")){var s=document.createElement("style");s.setAttribute("data-movil","1");s.textContent=' +
  JSON.stringify(CSS_MOVIL) +
  ';(document.head||document.documentElement).appendChild(s);}' +
  'var h=document.querySelector(".hoja");var l=document.querySelector(".encabezado .logos");' +
  'if(h&&l&&!document.querySelector(".barra-logo-movil")){var b=l.cloneNode(true);b.className="barra-logo-movil";h.insertBefore(b,h.firstChild);l.style.display="none";}' +
  '}catch(e){}})(); true;'

export function PantallaCotizacion({ navigation, route }: PropsPantalla<'Cotizacion'>) {
  const { colores } = usarTema()
  const cliente = useQueryClient()
  const { rehacerId, verId, clientePrefill, accion, herramientaPrefill, fichaId } = route.params ?? {}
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
  // #4: el tipo de cambio de hoy se inyecta una sola vez. Ref aparte del de
  // arriba (que queda "usado" al cargar cliente/datos) porque el dólar puede
  // llegar después de que el puente ya estaba listo.
  const tcInyectado = useRef(false)
  // El script de autocompletar (cliente + herramienta) se inyecta una sola vez.
  const autocompletarInyectado = useRef(false)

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

  // #4: el dólar oficial de hoy, para precargar el tipo de cambio en una
  // cotización NUEVA (en rehacer/ver el cambio viene del snapshot guardado).
  // Mismo queryKey que la nota de pedido, así comparten el cache del día.
  const { data: dolarHoy } = useQuery({
    queryKey: ['cotizacion-hoy'],
    queryFn: () => obtenerDolarHoy(),
    staleTime: 60 * 60 * 1000,
    enabled: modo === 'nueva',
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
    // Módulo de ventas: dejar escrita la herramienta de la ficha en el primer
    // ítem (sin tocar el puente empaquetado). El vendedor le pone el precio; por
    // eso NO se marca ivaAplicado, así el 21% se calcula normal sobre su precio.
    if (herramientaPrefill) {
      webRef.current?.injectJavaScript(
        "(function(){try{var c=document.getElementById('cuerpo-items');var r=c&&c.rows[0];" +
          "var d=r&&r.querySelector('.inp-desc');" +
          'if(d&&!d.value){d.value=' +
          JSON.stringify(herramientaPrefill) +
          ";d.dispatchEvent(new Event('input',{bubbles:true}));}}catch(e){}})(); true;",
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
  }, [puenteListo, previa, cotizacionId, clientePrefill, herramientaPrefill, modo])

  // #4: precargar el tipo de cambio con el dólar oficial de hoy (sólo "nueva").
  // No pisa si el vendedor ya escribió algo; dispara 'input' para que recalcule
  // el total.
  useEffect(() => {
    if (modo !== 'nueva' || !puenteListo || tcInyectado.current) return
    const tc = dolarHoy?.venta
    if (!tc) return
    tcInyectado.current = true
    webRef.current?.injectJavaScript(
      "(function(){var el=document.getElementById('tipo-cambio');" +
        'if(el&&!el.value){el.value=' +
        JSON.stringify(String(tc)) +
        ";el.dispatchEvent(new Event('input',{bubbles:true}));}})(); true;",
    )
  }, [modo, puenteListo, dolarHoy])

  // Autocompletar (cliente + herramienta): se inyecta una sola vez, apenas el
  // puente está listo (ahí ya existe el DOM del form y window.prefillCliente).
  useEffect(() => {
    if (!puenteListo || autocompletarInyectado.current) return
    autocompletarInyectado.current = true
    webRef.current?.injectJavaScript(AUTOCOMPLETAR_JS)
  }, [puenteListo])

  function nombrePdfLimpio(nombre: string) {
    return String(nombre || 'Cotizacion.pdf').replace(/[\\/:*?"<>|]/g, '-')
  }

  // Mandar por WhatsApp (o mail / Archivos): escribe el PDF a la cache y abre el
  // menú de compartir de Android.
  async function compartirPdf(nombre: string, base64: string) {
    const uri = (FileSystem.cacheDirectory ?? '') + nombrePdfLimpio(nombre)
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

  // #5: Guardar el PDF en el teléfono. La 1ª vez pide elegir una carpeta (y se
  // recuerda); después guarda derecho ahí. Usa el Storage Access Framework de
  // expo-file-system (ya instalado), la forma de escribir fuera del sandbox en
  // Android moderno.
  async function guardarPdfEnTelefono(nombre: string, base64: string) {
    const SAF = FileSystem.StorageAccessFramework
    const base = nombrePdfLimpio(nombre).replace(/\.pdf$/i, '')

    async function pedirCarpeta(): Promise<string | null> {
      const guardada = await AsyncStorage.getItem(CLAVE_CARPETA_PDF)
      if (guardada) return guardada
      const permiso = await SAF.requestDirectoryPermissionsAsync()
      if (!permiso.granted) return null
      await AsyncStorage.setItem(CLAVE_CARPETA_PDF, permiso.directoryUri)
      return permiso.directoryUri
    }

    let dir = await pedirCarpeta()
    if (!dir) return // el vendedor canceló el selector de carpeta
    let uri: string
    try {
      uri = await SAF.createFileAsync(dir, base, 'application/pdf')
    } catch {
      // La carpeta recordada ya no sirve (se borró o se revocó el permiso): se
      // olvida y se vuelve a pedir una.
      await AsyncStorage.removeItem(CLAVE_CARPETA_PDF)
      dir = await pedirCarpeta()
      if (!dir) return
      uri = await SAF.createFileAsync(dir, base, 'application/pdf')
    }
    await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 })
    Alert.alert('Guardado', 'El PDF quedó guardado en el teléfono.')
  }

  // #5: al terminar una cotización nueva, elegir qué hacer con el PDF. La
  // cotización ya quedó en el historial pase lo que pase. Resuelve cuando la
  // acción elegida termina (maneja su propio spinner).
  function elegirDestinoPdf(nombre: string, base64: string): Promise<void> {
    return new Promise((resolver) => {
      const correr = (fn: () => Promise<void>) => {
        setOcupado(true)
        fn()
          .catch((e: Error) => Alert.alert('No se pudo', e.message))
          .finally(() => {
            setOcupado(false)
            resolver()
          })
      }
      Alert.alert(
        'Cotización lista',
        'Quedó guardada en el historial. ¿Qué querés hacer con el PDF?',
        [
          { text: '💾 Guardar en el teléfono', onPress: () => correr(() => guardarPdfEnTelefono(nombre, base64)) },
          { text: '📤 Enviar (WhatsApp / mail)', onPress: () => correr(() => compartirPdf(nombre, base64)) },
          { text: 'Listo', style: 'cancel', onPress: () => resolver() },
        ],
        // Si se descarta con ATRÁS o tocando afuera no corre ningún onPress; sin
        // esto la Promise quedaba colgada y el guard procesandoPdf trababa el
        // botón "Terminar" para siempre. Resolver de más es inofensivo.
        { cancelable: true, onDismiss: () => resolver() },
      )
    })
  }

  // Responde una búsqueda pedida desde el autocompletar del WebView.
  function responderBusqueda(reqId: string, datos: unknown[]) {
    const json = JSON.stringify(datos)
    webRef.current?.injectJavaScript(
      `window.__responderBusqueda(${JSON.stringify(reqId)}, ${json}); true;`,
    )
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

    // Autocompletar: el WebView pide buscar un cliente o una herramienta y la app
    // responde con la lista (los mismos servicios que usa la nota de pedido).
    if (msg.tipo === 'buscarCliente') {
      const reqId = String(msg.reqId ?? '')
      let datos: unknown[] = []
      try {
        const r = await buscarClientes(String(msg.q ?? ''))
        datos = r.slice(0, 12).map((c) => ({
          razon_social: c.razon_social,
          codigo: c.codigo,
          cuit: c.cuit,
          contacto_nombre: c.contacto_nombre,
          direccion: c.direccion,
          localidad: c.localidad,
          provincia: c.provincia,
        }))
      } catch {
        // Sin señal o error: lista vacía (el desplegable no muestra nada).
      }
      responderBusqueda(reqId, datos)
      return
    }
    if (msg.tipo === 'buscarArticulo') {
      const reqId = String(msg.reqId ?? '')
      let datos: unknown[] = []
      try {
        const r = await buscarArticulos(String(msg.q ?? ''))
        datos = r.slice(0, 12).map((a) => ({
          codigo: a.codigo,
          descripcion: a.descripcion,
          medida: a.medida,
          precio: a.precio,
          moneda: a.moneda,
          sin_precio: a.sin_precio,
        }))
      } catch {
        // idem
      }
      responderBusqueda(reqId, datos)
      return
    }

    if (msg.tipo !== 'pdf') return

    // Un segundo 'pdf' (doble toque) mientras se procesa el primero se ignora.
    if (procesandoPdf.current) return
    procesandoPdf.current = true
    setOcupado(true)
    const nombre = String(msg.nombre)
    const base64 = String(msg.base64)
    try {
      if (modo !== 'ver') {
        // Nueva/rehacer: la cotización se GUARDA en el historial SIEMPRE (haga lo
        // que haga después con el PDF), y recién ahí se elige Guardar / WhatsApp.
        await guardarCotizacion({
          clienteId: clientePrefill?.clienteId ?? previa?.cliente_id ?? null,
          clienteNombre: String(msg.cliente || previa?.cliente_nombre || ''),
          datos: msg.datos as never,
          herramientas: (msg.herramientas as string[]) ?? [],
          total: (msg.total as string) || null,
          fichaId: fichaId ?? null,
        })
        void cliente.invalidateQueries({ queryKey: ['cotizaciones'] })
        setOcupado(false) // la elección maneja su propio spinner
        await elegirDestinoPdf(nombre, base64)
      } else if (accion === 'guardar') {
        // "Guardar" desde el historial: re-genera el mismo PDF y lo guarda.
        await guardarPdfEnTelefono(nombre, base64)
      } else {
        // "Ver / enviar" desde el historial: re-genera el mismo PDF y lo comparte.
        await compartirPdf(nombre, base64)
      }
    } catch (e) {
      Alert.alert('No se pudo completar', (e as Error).message)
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
                onLoadEnd={() => {
                  // #3: acá ya existe el DOM, así que esta corrida es la que crea
                  // la barra del logo (la de antes-de-pintar sólo alcanzó a poner
                  // el CSS). Es idempotente. El spinner tapa el parpadeo.
                  webRef.current?.injectJavaScript(INYECTAR_MOVIL)
                  setCargando(false)
                }}
                injectedJavaScriptBeforeContentLoaded={INYECTAR_MOVIL}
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
