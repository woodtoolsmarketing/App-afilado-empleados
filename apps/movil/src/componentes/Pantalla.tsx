import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { espaciado, radios, sombras } from '@woodtools/compartido'
import { formatearFechaCorta } from '@woodtools/compartido'
import { useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { problemaDePantalla } from '../navegacion/problemasPorPantalla'
import type { ParametrosApp } from '../navegacion/tipos'
import { hojaDeTema } from '../nucleo/tema'

/**
 * Estructura visual común a todas las pantallas: el lienzo claro de la marca y,
 * por encima, la tarjeta blanca que se despega con una sombra suave.
 */

export function Pantalla({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const estilos = usarEstilos()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[
        estilos.fondo,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function Panel({
  children,
  desplazable = true,
  style,
  contentStyle,
  subirAlTopeCuando,
  sinReporte = false,
}: {
  children: ReactNode
  desplazable?: boolean
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
  /**
   * Oculta el botón "Reportar un problema" que el panel pone al pie. Se usa en
   * los paneles SECUNDARIOS de una pantalla (p. ej. el segundo panel de
   * Cobranzas) para que el boton no salga dos veces; el panel principal lo deja
   * salir.
   */
  sinReporte?: boolean
  /**
   * Cada vez que este valor cambia, el panel vuelve arriba de todo.
   *
   * ─── De dónde salió ───────────────────────────────────────────────────
   *
   * Casi todas las pantallas cambian de contenido cambiando de `Panel`, y ahí
   * el ScrollView es otro y arranca arriba de casualidad. La nota de pedido es
   * la excepción: deja el mismo `Panel` montado y le intercambia los hijos
   * según el paso. Como el ScrollView sobrevive, sobrevive también dónde
   * estaba parado — y el botón CONTINUAR está al pie, así que el vendedor
   * tocaba y se quedaba mirando el final de un formulario que ni sabía que
   * había cambiado.
   *
   * ─── Por qué acá adentro y no un ref hacia afuera ─────────────────────
   *
   * El ScrollView es de este componente. Si cada pantalla tuviera que pedirlo
   * y acordarse de moverlo, la que se olvide vuelve a tener el problema y no
   * se entera nadie hasta que lo reporta el que está en la calle. Además, la
   * nota de pedido cambia de paso en cuatro lugares distintos —el CONTINUAR,
   * el "Atrás", y dos rescates al intentar guardar— y así los cubre a los
   * cuatro con una sola línea.
   *
   * Se pide un valor simple a propósito: con un objeto o un arreglo, cada
   * dibujado trae una referencia nueva y el panel saltaría al tope todo el
   * tiempo, incluso mientras el vendedor está leyendo.
   */
  subirAlTopeCuando?: string | number | boolean | null
}) {
  const estilos = usarEstilos()
  // Los hooks van antes del atajo de `desplazable`: si quedaran después,
  // cambiar esa prop en caliente cambiaría cuántos hooks tiene el componente y
  // React se queja.
  const scroll = useRef<ScrollView>(null)
  const yaSeDibujo = useRef(false)

  useEffect(() => {
    // En el primer dibujado no hay nada que subir —el panel ya está arriba— y
    // cerrarle el teclado al vendedor apenas entra sería gratuito.
    if (!yaSeDibujo.current) {
      yaSeDibujo.current = true
      return
    }

    // Si venía escribiendo en el último campo, el teclado sigue abierto sobre
    // una página que ya no es la suya: le tapa media pantalla nueva.
    Keyboard.dismiss()

    // Sin animación. Lo que cambió no es la posición dentro de la misma hoja,
    // es la hoja entera: animar el desplazamiento haría parecer que la página
    // nueva se mueve sola. El salto seco se lee como "esto es otra cosa,
    // empezá de arriba".
    scroll.current?.scrollTo({ y: 0, animated: false })
  }, [subirAlTopeCuando])

  // Offset vertical actual del scroll, para poder desplazar POR un delta cuando el
  // teclado tapa el campo enfocado (ver el efecto de abajo).
  const offsetActual = useRef(0)

  /**
   * #3: subir el campo enfocado por encima del teclado.
   *
   * Un ScrollView pelado de RN no hace scroll solo hacia el campo que tomó foco
   * (en Android ni siquiera con `adjustResize`: la ventana se achica pero el
   * scroll no se mueve), así que al tocar un campo que quedaba abajo —el "Vendedor
   * Nº" de la nota, por ejemplo— el teclado lo tapaba y había que scrollear a mano.
   * Acá, cuando el teclado aparece, se mide el campo enfocado en pantalla y, si su
   * base queda por debajo del borde del teclado, se desplaza lo justo para dejarlo
   * visible. Vive en el Panel común, así que cubre TODAS las pantallas con
   * formulario. Es aditivo: sólo actúa cuando un campo quedaría tapado.
   */
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', (e) => {
      const sv = scroll.current
      const campo = TextInput.State?.currentlyFocusedInput?.()
      if (!sv || !campo || typeof campo.measureInWindow !== 'function') return
      const topeTeclado = e.endCoordinates.screenY
      campo.measureInWindow((_x, y, _w, alto) => {
        const margen = espaciado.base
        const exceso = y + alto + margen - topeTeclado
        if (exceso > 1) sv.scrollTo({ y: offsetActual.current + exceso, animated: true })
      })
    })
    return () => sub.remove()
  }, [])

  if (!desplazable) {
    return <View style={[estilos.panel, style, contentStyle]}>{children}</View>
  }

  return (
    <View style={[estilos.panel, style]}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={[estilos.panelContenido, contentStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          offsetActual.current = e.nativeEvent.contentOffset.y
        }}
        scrollEventThrottle={16}
      >
        {children}
        {sinReporte ? null : <ReporteEnElCuerpo />}
      </ScrollView>
    </View>
  )
}

/**
 * El botón "Reportar un problema" que va al PIE del contenido, en casi todas las
 * pantallas (las que usan Panel desplazable).
 *
 * Saca de la ruta actual la pregunta y los 3 problemas de ESA pantalla (ver
 * `problemasPorPantalla`) y abre el reporte ya con esas opciones. Asi el
 * vendedor reporta el problema de lo que esta viendo, desde el cuerpo de la
 * pantalla, sin volver al menu ni elegir a mano de que se trata. En una ruta
 * sin mapear (o en la propia pantalla de reporte) no se muestra.
 */
export function ReporteEnElCuerpo() {
  const estilos = usarEstilos()
  // Se leen los contextos con `useContext` y NO con `useNavigation`/`useRoute`:
  // esos hooks TIRAN si no hay un NavigationContainer arriba, y a este componente
  // lo auto-inyecta CUALQUIER <Panel> — incluido el de la pantalla de desbloqueo
  // del candado, que se dibuja FUERA del navegador. Sin navegador/ruta no hay nada
  // que reportar: se devuelve null en vez de crashear la app al abrir.
  const navegacion = useContext(NavigationContext) as
    | NativeStackNavigationProp<ParametrosApp>
    | undefined
  const ruta = useContext(NavigationRouteContext)
  if (!navegacion || !ruta) return null
  const ctx = problemaDePantalla(ruta.name)
  if (!ctx) return null

  return (
    <Pressable
      onPress={() => navegacion.navigate('ReportarProblema', { origen: ruta.name })}
      accessibilityRole="button"
      accessibilityLabel={`${ctx.pregunta} Reportar un problema`}
      style={({ pressed }) => [estilos.reporteCuerpo, pressed && estilos.reporteCuerpoTocado]}
    >
      <Text style={estilos.reportePregunta}>⚠ {ctx.pregunta}</Text>
      <Text style={estilos.reporteAccion}>Reportá un problema ›</Text>
    </Pressable>
  )
}

/**
 * Barra superior del panel: "< Atras" a la izquierda, fecha a la derecha.
 * `alVolver` opcional — el menú principal no muestra el botón de volver.
 */
export function BarraPanel({
  alVolver,
  fecha = new Date(),
  titulo,
}: {
  alVolver?: () => void
  fecha?: Date
  titulo?: string
}) {
  const estilos = usarEstilos()
  return (
    <View style={estilos.barra}>
      {alVolver ? (
        <Pressable
          onPress={alVolver}
          hitSlop={16}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          style={({ pressed }) => [estilos.volver, pressed && estilos.presionado]}
        >
          <Text style={estilos.volverTexto}>‹ Atrás</Text>
        </Pressable>
      ) : (
        <View />
      )}

      {titulo ? <Text style={estilos.barraTitulo}>{titulo}</Text> : null}

      <Text style={estilos.fecha}>{formatearFechaCorta(fecha)}</Text>
    </View>
  )
}

/** Título grande en mayúsculas, como "TUS VISITAS DE HOY SON: 13". */
export function TituloPanel({
  children,
  destacado,
  style,
  unaLinea = false,
}: {
  children: ReactNode
  /** Se pinta en rojo, como el "13" del mockup. */
  destacado?: ReactNode
  style?: StyleProp<TextStyle>
  /**
   * Fuerza el título a UNA sola línea, achicando la letra si no entra.
   *
   * Para los títulos cortos (dos palabras, como "CLIENTE EXISTENTE") que no
   * tienen por qué partirse en dos renglones. Los títulos largos —"TUS VISITAS
   * DE HOY SON"— no lo usan: ahí el salto de línea es correcto.
   */
  unaLinea?: boolean
}) {
  const estilos = usarEstilos()
  return (
    <Text
      style={[estilos.titulo, style]}
      numberOfLines={unaLinea ? 1 : undefined}
      adjustsFontSizeToFit={unaLinea}
      minimumFontScale={0.6}
    >
      {children}
      {destacado !== undefined ? <Text style={estilos.tituloDestacado}> {destacado}</Text> : null}
    </Text>
  )
}

export function Separador({ alto = espaciado.base }: { alto?: number }) {
  return <View style={{ height: alto }} />
}

// Valores visuales del panel que no viven en los tokens de la marca. Nombrados
// (y no sueltos) por la regla de "nada de números mágicos".
const GROSOR_RECUADRO_REPORTE = 2
const SEPARACION_REPORTE = 2
const OPACIDAD_AL_PRESIONAR = 0.55
const TRACKING_FECHA = 0.5
const TRACKING_TITULO = 0.4

const usarEstilos = hojaDeTema((t) => ({
  fondo: {
    flex: 1,
    backgroundColor: t.colores.fondo,
  },
  panel: {
    flex: 1,
    backgroundColor: t.colores.panel,
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.base,
    marginHorizontal: espaciado.md,
    marginBottom: espaciado.md,
    overflow: 'hidden',
    ...sombras.panel,
  },
  panelContenido: {
    paddingHorizontal: espaciado.base,
    paddingTop: espaciado.md,
    paddingBottom: espaciado.xl,
    gap: espaciado.base,
  },
  reporteCuerpo: {
    padding: espaciado.base,
    borderWidth: GROSOR_RECUADRO_REPORTE,
    // `contorno`, no `borde`: el recuadro punteado es la seña de "tocá para
    // reportar", y con el hilo de `borde` (1,4:1) esa seña no se ve. Ver marca.ts.
    borderColor: t.colores.contorno,
    borderStyle: 'dashed',
    borderRadius: radios.sm,
    backgroundColor: t.colores.panelClaro,
    gap: SEPARACION_REPORTE,
  },
  reporteCuerpoTocado: { backgroundColor: t.colores.panelOscuro },
  reportePregunta: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  reporteAccion: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.rojoAccion,
  },
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: espaciado.base,
    paddingTop: espaciado.md,
    paddingBottom: espaciado.xs,
    gap: espaciado.sm,
  },
  volver: {
    paddingVertical: espaciado.xs,
    paddingRight: espaciado.base,
  },
  volverTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  presionado: {
    opacity: OPACIDAD_AL_PRESIONAR,
  },
  barraTitulo: {
    flex: 1,
    textAlign: 'center',
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tintaSuave,
  },
  fecha: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
    letterSpacing: TRACKING_FECHA,
  },
  titulo: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: t.tipografia.tamano.xl,
    lineHeight: t.tipografia.tamano.xl * t.tipografia.interlineado.ajustado,
    color: t.colores.tinta,
    textAlign: 'center',
    letterSpacing: TRACKING_TITULO,
  },
  tituloDestacado: {
    color: t.colores.rojoAccion,
  },
}))
