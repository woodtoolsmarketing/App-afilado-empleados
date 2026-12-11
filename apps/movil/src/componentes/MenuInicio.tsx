import { espaciado, radios, sombras, TOQUE_MINIMO } from '@woodtools/compartido'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native'

import { hojaDeTema } from '../nucleo/tema'

/**
 * Las piezas del menú principal rediseñado como "el parte del día".
 *
 * La pantalla contesta una sola pregunta —¿qué hago hoy?— con un número rojo
 * grande sentado sobre una regla de acero (el progreso real del recorrido), y
 * deja todo lo demás como un índice plano y callado. El rojo es ACENTO sobre las
 * CANTIDADES, nunca pared: ningún relleno de botón es rojo (ver marca.ts). La
 * jerarquía la dan tres pesos —líder elevado, par elevado, índice plano con
 * hilo— y un único gesto de oficio: la esquina superior-izquierda del líder va
 * "amolada" (un radio mayor), como el bisel de una herramienta de corte.
 *
 * Todo son Views + Text y el único movimiento usa el `Animated` de React Native
 * (no hay módulo nuevo): se distribuye por OTA.
 */

/** Cuánto dura el barrido de la regla y el conteo del número, en ms. */
const DURACION = 520

/** Tope de graduaciones dibujadas en la regla: más que esto se amontonan. */
const TOPE_GRADUACIONES = 24

/** ¿El sistema pidió menos movimiento? Apaga el barrido y el conteo. */
function usarMenosMovimiento(): boolean {
  const [menos, setMenos] = useState(false)
  useEffect(() => {
    let vivo = true
    const leer = async () => {
      try {
        const activo = await AccessibilityInfo.isReduceMotionEnabled()
        if (vivo) setMenos(activo)
      } catch {
        // Si no se puede consultar, se asume movimiento normal.
      }
    }
    void leer()
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setMenos)
    return () => {
      vivo = false
      sub?.remove?.()
    }
  }, [])
  return menos
}

/**
 * El número que se asienta: cuenta desde el valor anterior hasta el nuevo. Al
 * abrir arranca en 0; cuando el conteo cambia (volviste de marcar una visita)
 * rueda desde donde estaba, mostrando qué cambió. Con "menos movimiento" aparece
 * directo en su valor.
 */
function NumeroAnimado({ valor, style }: { valor: number; style: object }) {
  const menos = usarMenosMovimiento()
  const [mostrado, setMostrado] = useState(0)
  const anim = useRef(new Animated.Value(0)).current
  const anterior = useRef(0)

  useEffect(() => {
    if (menos) {
      setMostrado(valor)
      anterior.current = valor
      return
    }
    anim.setValue(anterior.current)
    const id = anim.addListener(({ value }) => setMostrado(Math.round(value)))
    Animated.timing(anim, {
      toValue: valor,
      duration: DURACION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start()
    anterior.current = valor
    return () => anim.removeListener(id)
  }, [valor, menos, anim])

  return (
    <Text style={style} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
      {mostrado}
    </Text>
  )
}

/**
 * La regla de acero: el tramo visitado se dibuja en tinta sobre un riel claro,
 * con graduaciones. Al montar barre de 0 a la fracción hecha (un solo momento
 * orquestado); con "menos movimiento" aparece ya lleno. En tinta y no en verde a
 * propósito: el verde sobre blanco no se lee al sol.
 */
function ReglaProgreso({ fraccion, total }: { fraccion: number; total: number }) {
  const estilos = usarEstilos()
  const menos = usarMenosMovimiento()
  const [ancho, setAncho] = useState(0)
  const anim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (!ancho) return
    const destino = ancho * Math.max(0, Math.min(1, fraccion))
    if (menos) {
      anim.setValue(destino)
      return
    }
    anim.setValue(0)
    Animated.timing(anim, {
      toValue: destino,
      duration: DURACION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start()
  }, [ancho, fraccion, menos, anim])

  const graduaciones = Math.max(0, Math.min(total, TOPE_GRADUACIONES) - 1)
  const alMedir = (e: LayoutChangeEvent) => setAncho(e.nativeEvent.layout.width)

  return (
    <View style={estilos.reglaRiel} onLayout={alMedir}>
      <Animated.View style={[estilos.reglaRelleno, { width: anim }]} />
      <View style={estilos.reglaGrad} pointerEvents="none">
        {Array.from({ length: graduaciones }).map((_, i) => (
          <View key={i} style={estilos.reglaTick} />
        ))}
      </View>
    </View>
  )
}

/**
 * Un bloque en reposo mientras el dato viaja: reserva la altura para que el
 * layout no salte (en vez de un spinner).
 */
function Esqueleto({ ancho, alto }: { ancho: number; alto: number }) {
  const estilos = usarEstilos()
  return <View style={[estilos.esqueleto, { width: ancho, height: alto }]} />
}

/**
 * VISITAS, el líder del día: a ancho completo, elevado, con el conteo grande en
 * rojo y la regla. Estados: cargando (esqueleto), sin recorrido, recorrido
 * completo (regla llena + chip "Listo"), y con pendientes.
 */
export function TarjetaLider({
  cargando,
  total,
  visitadas,
  pendientes,
  alTocar,
}: {
  cargando: boolean
  total: number
  visitadas: number
  pendientes: number
  alTocar: () => void
}) {
  const estilos = usarEstilos()

  const completo = total > 0 && pendientes <= 0
  const sinRecorrido = !cargando && total === 0
  const fraccion = total > 0 ? visitadas / total : 0

  let etiqueta: string
  if (cargando) {
    etiqueta = 'Visitas'
  } else if (sinRecorrido) {
    etiqueta = 'Visitas, hoy no tenés recorrido'
  } else if (completo) {
    etiqueta = `Visitas, recorrido del día completo, ${visitadas} de ${total} visitados`
  } else {
    const palabra = pendientes === 1 ? 'destino' : 'destinos'
    etiqueta = `Visitas, ${pendientes} ${palabra} por visitar, ${visitadas} de ${total} visitados`
  }

  const lectura = (
    <Text style={estilos.lectura}>
      {visitadas} de {total} visitados
    </Text>
  )

  let cuerpo: ReactNode
  if (cargando) {
    cuerpo = <Esqueleto ancho={128} alto={52} />
  } else if (sinRecorrido) {
    cuerpo = <Text style={estilos.mensaje}>Hoy no tenés recorrido</Text>
  } else if (completo) {
    cuerpo = (
      <>
        <Text style={estilos.mensaje}>Recorrido del día completo</Text>
        <View style={estilos.chip}>
          <Text style={estilos.chipTexto}>Listo</Text>
        </View>
        <ReglaProgreso fraccion={1} total={total} />
        {lectura}
      </>
    )
  } else {
    cuerpo = (
      <>
        <View style={estilos.filaNumero}>
          <NumeroAnimado valor={pendientes} style={estilos.numeroLider} />
          <Text style={estilos.unidadLider}>destinos{'\n'}por visitar</Text>
        </View>
        <ReglaProgreso fraccion={fraccion} total={total} />
        {lectura}
      </>
    )
  }

  return (
    <Pressable
      onPress={alTocar}
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      style={({ pressed }) => [estilos.lider, pressed && estilos.presionado]}
    >
      <Text style={estilos.tituloLider}>VISITAS</Text>
      {cuerpo}
    </Pressable>
  )
}

/**
 * Una opción con conteo (NOTAS / RETIROS): elevada, con el número protagonista.
 * `tono='ambar'` envuelve el número en un sello ámbar con numeral en tinta —el
 * "te toca a vos" de autorizar— porque el blanco o el ámbar como texto no pasan
 * contraste. En 0 muestra el mensaje de "al día" en vez del número.
 */
export function TarjetaConteo({
  titulo,
  cantidad,
  unidad,
  vacio,
  tono = 'rojo',
  cargando,
  alTocar,
}: {
  titulo: string
  cantidad: number
  unidad: string
  vacio: string
  tono?: 'rojo' | 'ambar'
  cargando?: boolean
  alTocar: () => void
}) {
  const estilos = usarEstilos()
  const alDia = !cargando && cantidad <= 0

  let etiqueta: string
  if (cargando) {
    etiqueta = titulo
  } else if (alDia) {
    etiqueta = `${titulo}, ${vacio}`
  } else {
    etiqueta = `${titulo}, ${cantidad} ${unidad}`
  }

  let cuerpo: ReactNode
  if (cargando) {
    cuerpo = <Esqueleto ancho={54} alto={30} />
  } else if (alDia) {
    cuerpo = <Text style={estilos.vacio}>{vacio}</Text>
  } else if (tono === 'ambar') {
    cuerpo = (
      <View style={estilos.filaConteo}>
        <View style={estilos.sello}>
          <Text style={estilos.selloNumero}>{cantidad}</Text>
        </View>
        <Text style={estilos.unidadConteo}>{unidad}</Text>
      </View>
    )
  } else {
    cuerpo = (
      <View style={estilos.filaConteo}>
        <Text style={estilos.numeroConteo}>{cantidad}</Text>
        <Text style={estilos.unidadConteo}>{unidad}</Text>
      </View>
    )
  }

  return (
    <Pressable
      onPress={alTocar}
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      style={({ pressed }) => [estilos.conteo, pressed && estilos.presionado]}
    >
      <Text style={estilos.tituloConteo} numberOfLines={2}>
        {titulo}
      </Text>
      {cuerpo}
    </Pressable>
  )
}

/**
 * Una celda del índice: plana, con hilo (sin sombra), alineada a la izquierda,
 * sólo el rótulo. El contraste elevado-vs-plano es la jerarquía: "elevado = el
 * trabajo de hoy, en vivo; plano = navegación/consulta".
 */
export function CeldaIndice({
  titulo,
  ancho = 'media',
  alTocar,
}: {
  titulo: string
  ancho?: 'media' | 'completa'
  alTocar: () => void
}) {
  const estilos = usarEstilos()
  return (
    <Pressable
      onPress={alTocar}
      accessibilityRole="button"
      accessibilityLabel={titulo}
      style={({ pressed }) => [
        estilos.celda,
        ancho === 'completa' ? estilos.celdaCompleta : estilos.celdaMedia,
        pressed && estilos.presionado,
      ]}
    >
      <Text style={estilos.rotulo} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
        {titulo}
      </Text>
    </Pressable>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  presionado: {
    transform: [{ scale: 0.98 }],
    opacity: 0.96,
  },

  // ── Líder ────────────────────────────────────────────────────────────────
  lider: {
    minHeight: 132,
    backgroundColor: t.colores.panel,
    // La esquina "amolada": sólo acá, para no inventar una uniformidad nueva.
    borderTopLeftRadius: radios.lg,
    borderTopRightRadius: radios.md,
    borderBottomLeftRadius: radios.md,
    borderBottomRightRadius: radios.md,
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.base,
    justifyContent: 'center',
    ...sombras.boton,
    // En oscuro la sombra no se ve: un contorno la reemplaza para que la tarjeta
    // líder se siga leyendo como pieza elevada, por encima del índice.
    borderWidth: t.oscuro ? 1 : 0,
    borderColor: t.colores.contorno,
  },
  tituloLider: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.xl,
    color: t.colores.tinta,
    letterSpacing: 0.4,
  },
  filaNumero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espaciado.sm,
    marginTop: espaciado.xs,
  },
  numeroLider: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: Math.round(t.tipografia.tamano.hero * 1.18),
    lineHeight: Math.round(t.tipografia.tamano.hero * 1.22),
    color: t.colores.rojo,
  },
  unidadLider: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.sm,
    lineHeight: t.tipografia.tamano.sm * t.tipografia.interlineado.ajustado,
    color: t.colores.tintaSuave,
  },
  mensaje: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.lg,
    color: t.colores.tinta,
    marginTop: espaciado.xs,
  },
  lectura: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaTenue,
    marginTop: espaciado.xs,
  },
  chip: {
    alignSelf: 'flex-start',
    backgroundColor: t.colores.verde,
    borderRadius: radios.pastilla,
    paddingHorizontal: espaciado.md,
    paddingVertical: espaciado.xs,
    marginTop: espaciado.sm,
  },
  chipTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.negro,
    letterSpacing: 0.3,
  },

  // ── Regla ──────────────────────────────────────────────────────────────────
  reglaRiel: {
    height: 11,
    borderRadius: radios.pastilla,
    backgroundColor: t.colores.borde,
    overflow: 'hidden',
    marginTop: espaciado.md,
  },
  reglaRelleno: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: t.colores.tinta,
    borderRadius: radios.pastilla,
  },
  reglaGrad: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  reglaTick: {
    width: 1.5,
    backgroundColor: t.colores.fondo,
    opacity: 0.9,
  },

  // ── Conteo (par) ─────────────────────────────────────────────────────────
  conteo: {
    flex: 1,
    minWidth: 0,
    minHeight: 104,
    backgroundColor: t.colores.panel,
    borderRadius: radios.md,
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.md,
    justifyContent: 'space-between',
    ...sombras.boton,
    // Mismo motivo que el líder: en oscuro el contorno reemplaza a la sombra.
    borderWidth: t.oscuro ? 1 : 0,
    borderColor: t.colores.contorno,
  },
  tituloConteo: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
    letterSpacing: 0.3,
  },
  filaConteo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espaciado.sm,
    marginTop: espaciado.sm,
  },
  numeroConteo: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: t.tipografia.tamano.xxl,
    color: t.colores.rojo,
  },
  unidadConteo: {
    flex: 1,
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
  },
  sello: {
    backgroundColor: t.colores.ambar,
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.md,
    paddingVertical: 2,
    minWidth: 44,
    alignItems: 'center',
  },
  selloNumero: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: t.tipografia.tamano.xxl,
    color: t.colores.tinta,
  },
  vacio: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tintaSuave,
    marginTop: espaciado.sm,
  },

  // ── Índice ───────────────────────────────────────────────────────────────
  celda: {
    minHeight: Math.max(72, TOQUE_MINIMO),
    // En oscuro el relleno sube un escalón (panelOscuro) para que el cuadrado se
    // despegue del fondo casi negro; en claro queda el panelClaro aprobado.
    backgroundColor: t.oscuro ? t.colores.panelOscuro : t.colores.panelClaro,
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    // Padding lateral chico: le da aire al rótulo para que "CONFIGURACIÓN" y
    // "COMUNICACIÓN INTERNA" entren sin cortar la última letra en media columna.
    paddingHorizontal: espaciado.sm,
    paddingVertical: espaciado.md,
    justifyContent: 'center',
  },
  celdaMedia: {
    width: '48%',
  },
  celdaCompleta: {
    width: '100%',
  },
  rotulo: {
    fontFamily: t.tipografia.familia.fuerte,
    // Un escalón menos (xs) y sin tracking: el índice es la capa callada, y así
    // las palabras largas entran enteras en el ancho de media columna.
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tinta,
    letterSpacing: 0,
  },

  esqueleto: {
    backgroundColor: t.colores.panelOscuro,
    borderRadius: radios.sm,
    marginTop: espaciado.xs,
  },
}))
