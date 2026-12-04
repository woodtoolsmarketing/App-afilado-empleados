import { useNavigation, useRoute } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { espaciado, radios } from '@woodtools/compartido'
import { Image } from 'expo-image'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { IndicadorDolar } from './IndicadorDolar'
import { MenuLateral } from './MenuLateral'
import { problemaDePantalla } from '../navegacion/problemasPorPantalla'
import type { ParametrosApp } from '../navegacion/tipos'
import { usarFotoDePerfil } from '../nucleo/foto'
import { etiquetaVendedor, usarSesion } from '../nucleo/sesion'
import { hojaDeTema } from '../nucleo/tema'

/**
 * Encabezado fijo sobre el fondo de la marca: las tres rayas, foto y nombre del
 * vendedor a la izquierda, logo de WoodTools a la derecha.
 *
 * El menú desplegable vive acá adentro, y esa es la razón por la que existe en
 * las 27 pantallas: el encabezado ya estaba en todas. Si el estado de "abierto"
 * lo llevara cada pantalla, cada una tendría que acordarse de pasarlo, y la que
 * se olvide se queda sin menú sin que se entere nadie.
 */

export function Encabezado({ alAbrirMenu }: { alAbrirMenu?: () => void }) {
  const estilos = usarEstilos()
  const perfil = usarSesion((s) => s.perfil)
  const [menuAbierto, setMenuAbierto] = useState(false)
  // La foto vive en un bucket privado: lo que hay guardado es la ruta, no una
  // dirección. Hasta que llega la URL firmada se muestran las iniciales.
  const foto = usarFotoDePerfil(perfil?.foto_url)

  // El ícono "⚠" para reportar desde CUALQUIER pantalla: abre el reporte con la
  // ruta actual como `origen`, así muestra los problemas de ESA pantalla (ver
  // `problemasPorPantalla`) y el vendedor reporta de un toque, sin volver al menú.
  const navegacion = useNavigation<NativeStackNavigationProp<ParametrosApp>>()
  const ruta = useRoute()
  // Sólo para el rótulo accesible; el reporte en sí sale de `origen` = la ruta.
  const ctx = problemaDePantalla(ruta.name)

  return (
    <View style={estilos.wrapper}>
      <View style={estilos.contenedor}>
      <Pressable
        onPress={alAbrirMenu ?? (() => setMenuAbierto(true))}
        hitSlop={14}
        accessibilityRole="button"
        accessibilityLabel="Abrir menú"
        style={({ pressed }) => [estilos.hamburguesa, pressed && estilos.presionado]}
      >
        <View style={estilos.linea} />
        <View style={estilos.linea} />
        <View style={estilos.linea} />
      </Pressable>

      <View style={estilos.identidad}>
        <View style={estilos.avatarMarco}>
          {foto ? (
            <Image
              source={{ uri: foto }}
              style={estilos.avatar}
              contentFit="cover"
              transition={200}
              accessibilityLabel={`Foto de ${perfil?.nombre_completo ?? 'el vendedor'}`}
            />
          ) : (
            <View style={[estilos.avatar, estilos.avatarVacio]}>
              <Text style={estilos.iniciales}>{iniciales(perfil?.nombre_completo)}</Text>
            </View>
          )}
        </View>

        <View style={estilos.textos}>
          <Text style={estilos.nombre} numberOfLines={1}>
            {perfil?.nombre_completo ?? '—'}
          </Text>
          <Text style={estilos.rol} numberOfLines={1}>
            {etiquetaVendedor(perfil)}
          </Text>
        </View>
      </View>

      {/* Reportar un problema, en TODAS las pantallas. En la propia pantalla de
          reporte no tiene sentido mostrarlo. */}
      {ruta.name !== 'ReportarProblema' ? (
        <Pressable
          onPress={() => navegacion.navigate('ReportarProblema', { origen: ruta.name })}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={ctx ? `Reportar un problema en ${ctx.pantalla}` : 'Reportar un problema'}
          style={({ pressed }) => [estilos.reportar, pressed && estilos.presionado]}
        >
          <Text style={estilos.reportarIcono}>⚠</Text>
        </Pressable>
      ) : null}

      <Image
        source={require('../../assets/logo-woodtools.png')}
        style={estilos.logo}
        contentFit="contain"
        accessibilityLabel="WoodTools S.R.L."
      />

      <MenuLateral abierto={menuAbierto} alCerrar={() => setMenuAbierto(false)} />
      </View>

      {/* El dólar oficial EN VIVO, a un costado, en TODAS las pantallas (el
          encabezado ya está en las 27). Una sola query, compartida. */}
      <View style={estilos.filaDolar}>
        <IndicadorDolar />
      </View>
    </View>
  )
}

function iniciales(nombre?: string | null): string {
  if (!nombre) return '?'
  return nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

const usarEstilos = hojaDeTema((t) => ({
  wrapper: {
    // Columna: la fila del encabezado arriba, el dólar debajo, a un costado.
  },
  contenedor: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.sm,
    gap: espaciado.md,
  },
  filaDolar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: espaciado.base,
    paddingBottom: espaciado.xs,
    marginTop: -espaciado.xs,
  },
  hamburguesa: {
    width: 34,
    height: 30,
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  linea: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: t.colores.tinta,
  },
  presionado: { opacity: 0.6 },

  reportar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: t.colores.rojo,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportarIcono: {
    fontSize: 19,
  },

  identidad: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: espaciado.sm,
  },
  avatarMarco: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    borderColor: t.colores.borde,
    overflow: 'hidden',
    backgroundColor: t.colores.panelOscuro,
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  avatarVacio: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colores.rojoOscuro,
  },
  iniciales: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.lg,
    color: t.colores.blanco,
  },
  textos: {
    flex: 1,
  },
  nombre: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  rol: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
  },
  // El logo es negro-sobre-claro: en el lienzo claro flota sin chapa; en el
  // tema oscuro necesita la chapa blanca para no desaparecer sobre el casi-negro.
  logo: {
    width: 104,
    height: 46,
    backgroundColor: t.oscuro ? t.colores.blanco : 'transparent',
    borderRadius: radios.sm,
  },
}))
