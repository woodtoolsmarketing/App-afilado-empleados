import { espaciado, radios } from '@woodtools/compartido'
import { useQuery } from '@tanstack/react-query'
import { Alert, Pressable, Text, View } from 'react-native'

import { usarSesion } from '../nucleo/sesion'
import { hojaDeTema } from '../nucleo/tema'
import { obtenerCotizacion } from '../servicios/notasPedido'

/**
 * El dólar oficial EN VIVO, como pastilla.
 *
 * Reusa `obtenerCotizacion` (el mismo edge `cotizacion-dolar` que usa la nota de
 * pedido): devuelve el valor cacheado del día, que el monitor del dólar refresca
 * solo cada 30 min en días hábiles. Por eso acá NO se consulta la fuente externa
 * a cada rato: se lee ese cache con react-query, y una sola query se comparte
 * entre todas las pantallas (misma `queryKey`), así aparezca en el encabezado de
 * las 27.
 *
 * Al tocarla muestra compra/venta/fecha. Mientras no hay dato (cargando o sin
 * sesión) no se dibuja nada, para no ocupar lugar con un hueco.
 */

const miles = (n: number) => Math.round(n).toLocaleString('es-AR')

export function IndicadorDolar() {
  const estilos = usarEstilos()
  const perfil = usarSesion((s) => s.perfil)

  const { data } = useQuery({
    queryKey: ['dolar-en-vivo'],
    queryFn: () => obtenerCotizacion(),
    enabled: !!perfil, // sin sesión el edge no responde
    staleTime: 30 * 60 * 1000, // 30 min: el monitor lo refresca solo
    refetchInterval: 30 * 60 * 1000, // se mantiene al día con la app abierta
    refetchOnWindowFocus: true, // y al volver a la app
    retry: 1,
  })

  if (!data) return null

  const verDetalle = () =>
    Alert.alert(
      'Dólar oficial',
      `Venta: $ ${miles(data.venta)}` +
        (data.compra ? `\nCompra: $ ${miles(data.compra)}` : '') +
        `\nFecha: ${data.fecha}` +
        (data.aproximada ? '\n(última cotización disponible)' : ''),
    )

  return (
    <Pressable
      onPress={verDetalle}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Dólar oficial, venta ${miles(data.venta)} pesos. Tocar para ver el detalle.`}
      style={({ pressed }) => [estilos.pastilla, pressed && estilos.tocada]}
    >
      <Text style={estilos.etiqueta}>USD</Text>
      <Text style={estilos.valor}>$ {miles(data.venta)}</Text>
    </Pressable>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  pastilla: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: t.colores.panel,
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.sm,
    paddingVertical: 3,
  },
  tocada: { opacity: 0.6 },
  etiqueta: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaSuave,
    letterSpacing: 0.5,
  },
  valor: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
}))
