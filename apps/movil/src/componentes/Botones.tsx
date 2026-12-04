import { espaciado, radios, sombras, TOQUE_MINIMO } from '@woodtools/compartido'
import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { hojaDeTema, usarTema } from '../nucleo/tema'

/**
 * Botones de la app.
 *
 * Todos respetan `TOQUE_MINIMO`: el vendedor los usa parado en la calle, con
 * una sola mano y a veces con guantes.
 */

interface PropsBase {
  titulo: string
  alTocar: () => void
  deshabilitado?: boolean
  cargando?: boolean
  style?: StyleProp<ViewStyle>
  icono?: ReactNode
  accessibilityLabel?: string
}

/** Botón rojo grande del menú y de las listas de opciones. */
export function BotonMenu({
  titulo,
  alTocar,
  deshabilitado,
  cargando,
  style,
  subtitulo,
  accessibilityLabel,
}: PropsBase & { subtitulo?: string }) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const inactivo = deshabilitado || cargando

  return (
    <Pressable
      onPress={alTocar}
      disabled={inactivo}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? titulo}
      accessibilityState={{ disabled: !!inactivo }}
      style={({ pressed }) => [
        estilos.menu,
        pressed && estilos.menuPresionado,
        inactivo && estilos.inactivo,
        style,
      ]}
    >
      {cargando ? (
        <ActivityIndicator color={colores.blanco} />
      ) : (
        <View style={estilos.menuTextos}>
          <Text style={estilos.menuTitulo} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
            {titulo}
          </Text>
          {subtitulo ? <Text style={estilos.menuSubtitulo}>{subtitulo}</Text> : null}
        </View>
      )}
    </Pressable>
  )
}

/** Botón verde: la acción que hace avanzar (CONTINUAR, INICIAR SESIÓN). */
export function BotonPrincipal({
  titulo,
  alTocar,
  deshabilitado,
  cargando,
  style,
  accessibilityLabel,
}: PropsBase) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const inactivo = deshabilitado || cargando

  return (
    <Pressable
      onPress={alTocar}
      disabled={inactivo}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? titulo}
      accessibilityState={{ disabled: !!inactivo }}
      style={({ pressed }) => [
        estilos.principal,
        pressed && estilos.principalPresionado,
        inactivo && estilos.inactivo,
        style,
      ]}
    >
      {cargando ? (
        <ActivityIndicator color={colores.negro} />
      ) : (
        <Text style={estilos.principalTexto} numberOfLines={1} adjustsFontSizeToFit>
          {titulo}
        </Text>
      )}
    </Pressable>
  )
}

/** Botón de contorno, para acciones secundarias dentro del panel. */
export function BotonSecundario({
  titulo,
  alTocar,
  deshabilitado,
  cargando,
  style,
  accessibilityLabel,
}: PropsBase) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const inactivo = deshabilitado || cargando
  return (
    <Pressable
      onPress={alTocar}
      disabled={inactivo}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? titulo}
      style={({ pressed }) => [
        estilos.secundario,
        pressed && estilos.secundarioPresionado,
        inactivo && estilos.inactivo,
        style,
      ]}
    >
      {cargando ? (
        <ActivityIndicator color={colores.tinta} />
      ) : (
        <Text style={estilos.secundarioTexto}>{titulo}</Text>
      )}
    </Pressable>
  )
}

/**
 * Par SÍ / NO del formulario "¿Destino visitado?".
 * El seleccionado se rellena; el otro queda en contorno.
 */
export function BotonesSiNo({
  valor,
  alCambiar,
  error,
}: {
  valor: boolean | null
  alCambiar: (valor: boolean) => void
  error?: boolean
}) {
  const estilos = usarEstilos()
  return (
    <View style={estilos.siNoFila}>
      <Pressable
        onPress={() => alCambiar(true)}
        accessibilityRole="radio"
        accessibilityState={{ selected: valor === true }}
        accessibilityLabel="Sí, visité el destino"
        style={({ pressed }) => [
          estilos.siNo,
          valor === true ? estilos.siActivo : estilos.siInactivo,
          error && valor === null && estilos.siNoConError,
          pressed && estilos.menuPresionado,
        ]}
      >
        <Text style={[estilos.siNoTexto, valor === true ? estilos.textoSobreColor : estilos.textoVerde]}>
          SÍ
        </Text>
      </Pressable>

      <Pressable
        onPress={() => alCambiar(false)}
        accessibilityRole="radio"
        accessibilityState={{ selected: valor === false }}
        accessibilityLabel="No, no pude visitar el destino"
        style={({ pressed }) => [
          estilos.siNo,
          valor === false ? estilos.noActivo : estilos.noInactivo,
          error && valor === null && estilos.siNoConError,
          pressed && estilos.menuPresionado,
        ]}
      >
        <Text style={[estilos.siNoTexto, valor === false ? estilos.textoSobreColor : estilos.textoRojo]}>
          NO
        </Text>
      </Pressable>
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  menu: {
    minHeight: 74,
    backgroundColor: t.colores.rojoBoton,
    // Sin borde: el relleno rojo y la sombra ya lo despegan de la tarjeta. El
    // borde de 2,5 px era del diseño viejo de canto marcado (ver marca.ts): un
    // contorno neutro sobre un botón relleno es lo primero que saca un sistema
    // moderno.
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.md,
    justifyContent: 'center',
    alignItems: 'center',
    ...sombras.boton,
  },
  menuPresionado: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
  menuTextos: {
    alignItems: 'center',
    gap: 2,
  },
  menuTitulo: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.lg,
    color: t.colores.blanco,
    textAlign: 'center',
    letterSpacing: 0.6,
  },
  menuSubtitulo: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: 'rgba(255,255,255,0.82)',
    textAlign: 'center',
  },

  principal: {
    minHeight: TOQUE_MINIMO,
    backgroundColor: t.colores.verde,
    // Sin borde: el relleno verde y la sombra lo definen (ver BotonMenu).
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.lg,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    minWidth: 220,
    ...sombras.boton,
  },
  principalPresionado: {
    backgroundColor: t.colores.verdeOscuro,
    transform: [{ scale: 0.98 }],
  },
  principalTexto: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: t.tipografia.tamano.lg,
    color: t.colores.negro,
    letterSpacing: 0.8,
  },

  secundario: {
    minHeight: TOQUE_MINIMO,
    borderWidth: 2,
    // `contorno`, no `borde`: el relleno `panelClaro` casi no se despega de la
    // tarjeta blanca, así que a este botón lo define su borde y tiene que verse
    // (WCAG 1.4.11, 3:1). Es el "botón de contorno" por definición.
    borderColor: t.colores.contorno,
    borderRadius: radios.sm,
    backgroundColor: t.colores.panelClaro,
    paddingHorizontal: espaciado.base,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secundarioPresionado: {
    backgroundColor: t.colores.panelOscuro,
  },
  secundarioTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },

  siNoFila: {
    flexDirection: 'row',
    gap: espaciado.xl,
    justifyContent: 'center',
    paddingVertical: espaciado.sm,
  },
  siNo: {
    minWidth: 130,
    minHeight: TOQUE_MINIMO,
    borderWidth: 2.5,
    // `contorno`: sin elegir, el relleno es `panelClaro` y casi no se ve sobre
    // la tarjeta; el borde visible es lo que lo hace tocable. El elegido se
    // enmarca con su propio color (ver siActivo/noActivo).
    borderColor: t.colores.contorno,
    borderRadius: radios.sm,
    justifyContent: 'center',
    alignItems: 'center',
    ...sombras.boton,
  },
  // El elegido enmarca su borde con su propio relleno: así no le queda el aro
  // gris de `contorno` encima del color, y el no elegido sí lo conserva.
  siActivo: { backgroundColor: t.colores.verde, borderColor: t.colores.verde },
  siInactivo: { backgroundColor: t.colores.panelClaro },
  noActivo: { backgroundColor: t.colores.rojoAccion, borderColor: t.colores.rojoAccion },
  noInactivo: { backgroundColor: t.colores.panelClaro },
  siNoConError: { borderColor: t.colores.rojoAccion, borderWidth: 3 },
  siNoTexto: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: t.tipografia.tamano.xl,
    letterSpacing: 1,
  },
  textoSobreColor: { color: t.colores.blanco },
  textoVerde: { color: t.colores.verdeOscuro },
  textoRojo: { color: t.colores.rojoAccion },

  inactivo: {
    opacity: 0.45,
  },
}))
