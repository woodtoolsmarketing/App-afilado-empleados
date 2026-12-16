import { espaciado, fechaLocalISO, formatearFechaCorta } from '@woodtools/compartido'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { WebView } from 'react-native-webview'

import { BotonSecundario } from '../componentes/Botones'
import { Aviso, Cargando, Vacio } from '../componentes/Estado'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel } from '../componentes/Pantalla'
import { usarSesion } from '../nucleo/sesion'
import { htmlDelRolDeVisita } from '../servicios/impresion'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema } from '../nucleo/tema'

/**
 * "VER ROL DE VISITA": la planilla del recorrido del día, en pantalla.
 *
 * Es la MISMA hoja que se imprime —el HTML real, no un resumen— metida en un
 * WebView, para que el vendedor la vea sin tener que mandarla a la impresora.
 * Salió de un pedido concreto: querían mirar el rol sin verse obligados a
 * imprimirlo. Imprimir sigue donde estaba ("IMPRIMIR ROL DE VISITA" del menú de
 * las tres rayas); esto es sólo para ver.
 *
 * La hoja está maquetada en A4 (190 mm de ancho). Para que entre en el teléfono
 * se le inyecta un `<meta viewport>` con ese ancho y el WebView la encoge al
 * ancho de la pantalla; con los dedos se agranda para leer el detalle de una
 * fila. Es el mismo WebView que ya usa la Cotización (no suma módulo nativo).
 */
// El ancho de la hoja (`.rol` / `.hoja` = 190 mm ≈ 718 px) más un margen chico.
// El WebView de Android lo toma como ancho de maqueta y encoge todo a la
// pantalla (useWideViewPort + overview mode, que vienen prendidos por defecto).
const ANCHO_HOJA_PX = 740

/** Mete el `<meta viewport>` que encoge la hoja A4 al ancho del teléfono. */
function conViewport(html: string): string {
  return html.replace(
    '<head>',
    `<head>\n<meta name="viewport" content="width=${ANCHO_HOJA_PX}">`,
  )
}

export function PantallaVerRolDeVisita({ navigation }: PropsPantalla<'VerRolDeVisita'>) {
  const estilos = usarEstilos()
  const perfil = usarSesion((s) => s.perfil)

  // Se puede retroceder de día, como "IMPRIMIR ROL" y Cobranzas: mirar un rol de
  // un día anterior. No se mira para adelante (no hay rol del futuro).
  const hoy = fechaLocalISO(new Date())
  const [fecha, setFecha] = useState(hoy)
  const esHoy = fecha === hoy

  const {
    data: html,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['html-rol-de-visita', perfil?.id, fecha],
    queryFn: () => htmlDelRolDeVisita(fecha),
    enabled: !!perfil,
  })

  function cambiarDia(delta: number) {
    const d = new Date(`${fecha}T12:00:00`)
    d.setDate(d.getDate() + delta)
    const nueva = fechaLocalISO(d)
    if (nueva > hoy) return
    setFecha(nueva)
  }

  // Los cuatro estados van en una función con returns tempranos (no un ternario
  // anidado): cargando, error, sin recorrido, y la hoja.
  function cuerpo() {
    if (isLoading) return <Cargando texto="Armando la planilla…" />
    if (error) {
      return (
        <View style={estilos.centrado}>
          <Aviso tono="error" titulo="No pudimos traer tu recorrido">
            Revisá la señal. Tus destinos están guardados: esto es sólo que no pudimos consultarlos.
          </Aviso>
          <BotonSecundario titulo="↻  Reintentar" alTocar={() => void refetch()} />
        </View>
      )
    }
    if (!html) {
      return (
        <View style={estilos.centrado}>
          <Vacio
            titulo={esHoy ? 'Hoy no armaste recorrido' : 'No armaste recorrido ese día'}
            detalle={
              esHoy
                ? 'Cuando tengas destinos cargados para hoy, vas a poder ver tu rol acá.'
                : 'Ese día no tuviste recorrido. Movete con ‹ › a un día en el que sí saliste a visitar.'
            }
            icono="🗺️"
          />
        </View>
      )
    }
    return (
      <WebView
        source={{ html: conViewport(html) }}
        originWhitelist={['*']}
        style={estilos.web}
        // La hoja es estática (una tabla): sin JS, y encoge al ancho con el
        // viewport. Se deja el zoom con los dedos para leer el detalle de una fila.
        javaScriptEnabled={false}
        scalesPageToFit
      />
    )
  }

  return (
    <Pantalla>
      <Encabezado />

      <Panel desplazable={false} style={estilos.panel}>
        <BarraPanel alVolver={() => navigation.goBack()} />

        {/* Navegador de día (‹ HOY ›), espejo del de "IMPRIMIR ROL". */}
        <View style={estilos.navDia}>
          <Pressable
            onPress={() => cambiarDia(-1)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Día anterior"
            style={({ pressed }) => [estilos.flecha, pressed && estilos.flechaTocada]}
          >
            <Text style={estilos.flechaTexto}>‹</Text>
          </Pressable>
          <Text style={estilos.fechaTexto}>
            {esHoy ? 'HOY' : formatearFechaCorta(`${fecha}T12:00:00`)}
          </Text>
          <Pressable
            onPress={() => cambiarDia(1)}
            disabled={esHoy}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Día siguiente"
            style={({ pressed }) => [
              estilos.flecha,
              pressed && estilos.flechaTocada,
              esHoy && estilos.flechaInactiva,
            ]}
          >
            <Text style={[estilos.flechaTexto, esHoy && estilos.flechaTextoInactivo]}>›</Text>
          </Pressable>
        </View>

        <View style={estilos.cuerpo}>{cuerpo()}</View>
      </Panel>
    </Pantalla>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  // Sin padding: el WebView ocupa todo el alto del panel. La barra y el
  // navegador de día ponen el suyo.
  panel: { padding: 0 },

  navDia: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.xs,
  },
  flecha: {
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.xs,
  },
  flechaTocada: { opacity: 0.5 },
  flechaInactiva: { opacity: 0.25 },
  flechaTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xl,
    color: t.colores.rojo,
  },
  flechaTextoInactivo: { color: t.colores.tintaSuave },
  fechaTexto: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
    letterSpacing: 0.5,
  },

  // El cuerpo ocupa lo que queda del panel; el WebView, flex:1 adentro, toma esa
  // altura (sin un alto acotado, un WebView colapsa a 0).
  cuerpo: { flex: 1 },
  // El fondo blanco es el de la hoja: sin esto, mientras carga se ve el panel.
  web: { flex: 1, backgroundColor: t.colores.campoBlanco },
  centrado: { flex: 1, justifyContent: 'center', padding: espaciado.base, gap: espaciado.base },
}))
