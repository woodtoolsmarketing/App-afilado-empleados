import {
  espaciado,
  ETIQUETA_ESTADO_PARADA,
  fechaLocalISO,
  formatearFechaCorta,
  radios,
  type EstadoParada,
  type Paleta,
} from '@woodtools/compartido'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { BotonMenu, BotonSecundario } from '../componentes/Botones'
import { Aviso, Cargando, Pastilla, Vacio } from '../componentes/Estado'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import { usarSesion } from '../nucleo/sesion'
import { encolarRol } from '../servicios/cola'
import { imprimirRolDeVisita, type ResultadoImpresion } from '../servicios/impresion'
import { obtenerJornadaDe } from '../servicios/jornada'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema, usarTema } from '../nucleo/tema'

/**
 * "ROL DE VISITA DE HOY", para imprimir o compartir.
 *
 * Es la misma planilla que la oficina arma en el panel ("Roles de Visita"),
 * ahora salida del teléfono: el vendedor la imprime en la impresora de la
 * oficina. Muestra un resumen del recorrido —los mismos destinos que van en la
 * hoja— y el botón para imprimirla. (Antes también se podía compartir como PDF
 * por WhatsApp; esa salida se cerró por seguridad.)
 */
export function PantallaRolDeVisita({ navigation, route }: PropsPantalla<'RolDeVisita'>) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const perfil = usarSesion((s) => s.perfil)

  // Antes era sólo el rol DE HOY. Ahora se puede retroceder de día (como en
  // Cobranzas) para mandar a la oficina un rol de un día anterior que quedó sin
  // imprimir: el vendedor que vino a la oficina lo imprime igual. No se mira para
  // adelante (no hay rol del futuro).
  const hoy = fechaLocalISO(new Date())
  const [fecha, setFecha] = useState(hoy)
  const esHoy = fecha === hoy

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['jornada-de-fecha', perfil?.id, fecha],
    queryFn: () => obtenerJornadaDe(perfil!.id, fecha),
    enabled: !!perfil,
  })

  function cambiarDia(delta: number) {
    const d = new Date(`${fecha}T12:00:00`)
    d.setDate(d.getDate() + delta)
    const nueva = fechaLocalISO(d)
    if (nueva > hoy) return
    setFecha(nueva)
  }

  // Las paradas QUITADAS del recorrido ("omitida") no van en el rol: el vendedor
  // las sacó, no son "sin visitar". Se filtran acá para que la vista previa del
  // teléfono muestre exactamente lo mismo que la planilla impresa (ver
  // `armarRolDeVisita` en compartido, que también descarta las omitidas).
  const paradas = (data?.paradas ?? []).filter((p) => p.estado !== 'omitida')
  const visitadas = paradas.filter((p) => p.estado === 'visitada').length
  const noVisitadas = paradas.filter((p) => p.estado === 'no_visitada').length

  /** Lo que se está haciendo mientras tanto: buscar la impresora tarda. */
  const [avance, setAvance] = useState<string | null>(null)

  // Los genéricos van explícitos porque `onError` vuelve a llamar a `imprimir`
  // —el reintento— y TypeScript no puede inferir un tipo que se referencia a sí
  // mismo mientras lo está construyendo.
  const imprimir = useMutation<ResultadoImpresion, Error, void>({
    mutationFn: async () => {
      setAvance(null)
      return imprimirRolDeVisita({ fecha, alAvisar: setAvance })
    },
    onSuccess: (r) => {
      setAvance(null)
      const texto = [r.mensaje, r.advertencia].filter(Boolean).join('\n\n')
      Alert.alert('Enviado a la impresora', texto, [{ text: 'Listo' }])
    },
    // El error se muestra acá y se puede reintentar sin salir de la pantalla. Ya
    // no hay "Elegir otra impresora" ni compartir como PDF (el diálogo de
    // Android dejaba guardar PDF y elegir cualquier impresora): la única salida
    // es la impresora de la oficina.
    onError: (e: Error) => {
      setAvance(null)
      Alert.alert('No pudimos imprimir', e.message, [
        { text: 'Reintentar', onPress: () => imprimir.mutate() },
        { text: 'Cancelar', style: 'cancel' as const },
      ])
    },
  })

  /**
   * Mandar el rol A LA OFICINA: entra a la cola y la PC de la oficina lo imprime,
   * esté el vendedor donde esté. Es el camino PRINCIPAL; el "imprimir directo" de
   * abajo queda de respaldo para cuando el vendedor está al lado de la impresora.
   */
  const encolar = useMutation({
    mutationFn: () => encolarRol(fecha),
    onSuccess: (r) => {
      Alert.alert(
        r.encolada ? 'Va a la oficina' : 'Ya estaba pedido',
        r.encolada
          ? 'El rol quedó en la cola. Lo imprimen en la oficina; mirá "Mis impresiones" para ver tu lugar.'
          : (r.motivo ?? 'Ya hay un pedido de tu rol esperando en la oficina.'),
        [
          { text: 'Ver mis impresiones', onPress: () => navigation.navigate('MisImpresiones') },
          { text: 'Listo', style: 'cancel' as const },
        ],
      )
    },
    onError: (e: Error) => Alert.alert('No pudimos mandarlo a la oficina', e.message),
  })

  /**
   * Mandar a la oficina al entrar, cuando se llega desde "IMPRIMIR ROL DE VISITA"
   * del menú.
   *
   * El vendedor ahí ya tocó *imprimir*: hacerlo mirar la lista y tocar un segundo
   * botón es un paso de más. Así que apenas la planilla está armada se manda sola
   * a la COLA de la oficina (la PC de la oficina la imprime), que es el camino
   * principal —no es otra impresión, es el botón apretado solo—.
   *
   * Se dispara una vez por `imprimirAlEntrar`: es un sello distinto en cada toque
   * del menú (ver `ParametrosApp`), así que volver a elegir la opción vuelve a
   * encolar, pero un re-render cualquiera no reencola porque el sello no cambió.
   * Sólo con recorrido armado: sin paradas no hay planilla y se ve el estado
   * vacío, no un cartel de error.
   */
  const selloImpresion = route.params?.imprimirAlEntrar
  const ultimoSelloImpreso = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!selloImpresion || ultimoSelloImpreso.current === selloImpresion) return
    if (isLoading || error || paradas.length === 0) return
    ultimoSelloImpreso.current = selloImpresion
    encolar.mutate()
    // `encolar` es estable (react-query) y se omite a propósito: listarlo haría
    // re-correr el efecto en cada cambio de la mutación (p. ej. isPending) y
    // podría reencolar. El sello y el guard por ref ya acotan cuándo dispara.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selloImpresion, isLoading, error, paradas.length])

  return (
    <Pantalla>
      <Encabezado />

      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />
        <TituloPanel>ROL DE VISITA</TituloPanel>

        {/* Navegar por día, como en Cobranzas: el vendedor que vino a la oficina
            manda a imprimir un rol de un día anterior que quedó sin imprimir.
            "Hoy" no deja avanzar: no hay rol del futuro. */}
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

        {isLoading ? (
          <Cargando texto="Armando la planilla…" />
        ) : error ? (
          <>
            <Aviso tono="error" titulo="No pudimos traer tu recorrido">
              Revisá la señal. Tus destinos están guardados: esto es sólo que no pudimos consultarlos.
            </Aviso>
            <BotonSecundario titulo="↻  Reintentar" alTocar={() => void refetch()} />
          </>
        ) : paradas.length === 0 ? (
          <Vacio
            titulo={esHoy ? 'Hoy no armaste recorrido' : 'No armaste recorrido ese día'}
            detalle={
              esHoy
                ? 'Cuando tengas destinos cargados para hoy, vas a poder imprimir la planilla desde acá.'
                : 'Ese día no tuviste recorrido. Movete con ‹ › a un día en el que sí saliste a visitar.'
            }
            icono="🗺️"
          />
        ) : (
          <>
            <View style={estilos.resumen}>
              <Text style={estilos.resumenFecha}>{formatearFechaCorta(`${fecha}T12:00:00`)}</Text>
              <Text style={estilos.resumenLinea}>
                {perfil?.nombre_completo ?? 'Vendedor'}
                {perfil?.codigo_vendedor ? ` · Nº ${perfil.codigo_vendedor}` : ''}
              </Text>
              <View style={estilos.resumenPastillas}>
                <Pastilla texto={`${paradas.length} destino${paradas.length === 1 ? '' : 's'}`} color={colores.tintaSuave} />
                {visitadas > 0 ? (
                  <Pastilla texto={`${visitadas} visitada${visitadas === 1 ? '' : 's'}`} color={colores.estadoVisitada} />
                ) : null}
                {noVisitadas > 0 ? (
                  <Pastilla texto={`${noVisitadas} sin visitar`} color={colores.estadoNoVisitada} />
                ) : null}
              </View>
            </View>

            {paradas.map((p) => (
              <View key={p.id} style={estilos.fila}>
                <View style={[estilos.numero, { backgroundColor: colorDeEstado(p.estado, colores) }]}>
                  <Text style={estilos.numeroTexto}>{p.orden}</Text>
                </View>
                <View style={estilos.filaTextos}>
                  <Text style={estilos.filaCliente} numberOfLines={1}>
                    {p.cliente?.razon_social ?? p.razon_social_snapshot ?? 'Destino sin cliente'}
                  </Text>
                  {/*
                    Una parada SIN UBICAR no tiene dirección con punto, pero sí
                    el domicilio escrito que vino del sistema de gestión, que es
                    con lo que el vendedor se guía y lo que tiene que salir en la
                    planilla. Si no hay ni eso se dice, porque una línea vacía en
                    una hoja impresa no se puede preguntar después.
                  */}
                  <Text style={estilos.filaDireccion} numberOfLines={2}>
                    {p.direccion?.direccion_formateada ??
                      p.direccion_snapshot ??
                      'Sin domicilio anotado'}
                  </Text>
                  {/*
                    Misma pastilla roja que en el resto de la app: significa que
                    ese destino entró al recorrido sin punto en el mapa y que se
                    ubica al llegar. Va acá abajo y no al lado del estado para no
                    apretar la fila, que ya tiene el número y la etiqueta.
                  */}
                  {p.direccion === null ? (
                    <View style={estilos.filaSinUbicar}>
                      <Pastilla texto="SIN UBICAR" color={colores.rojoAccion} />
                    </View>
                  ) : null}
                </View>
                <Pastilla
                  texto={ETIQUETA_ESTADO_PARADA[p.estado]}
                  color={colorDeEstado(p.estado, colores)}
                />
              </View>
            ))}

            {/* La cola es el camino principal: lo imprime la oficina, esté el
                vendedor donde esté. */}
            <BotonMenu
              titulo="MANDAR A LA OFICINA"
              subtitulo="Lo imprime la oficina · mirá 'Mis impresiones'"
              alTocar={() => encolar.mutate()}
              cargando={encolar.isPending}
            />

            {/* Buscar la impresora en la red puede llevar unos segundos. Sin
                decir qué está pasando, parecen segundos de nada. */}
            {avance ? <Aviso tono="info">{avance}</Aviso> : null}

            {/* Respaldo: imprimir directo, para cuando el vendedor está al lado
                de la impresora de la oficina. */}
            <BotonSecundario
              titulo="🖨  Imprimir directo (estoy en la oficina)"
              alTocar={() => imprimir.mutate()}
              cargando={imprimir.isPending}
            />
          </>
        )}
      </Panel>
    </Pantalla>
  )
}

/**
 * El color va como parámetro y no se pide adentro: se invoca dentro de un
 * `map`, y llamar a un gancho de tema ahí rompe la cuenta de ganchos de React.
 */
function colorDeEstado(estado: EstadoParada, colores: Paleta): string {
  switch (estado) {
    case 'visitada':
      return colores.estadoVisitada
    case 'no_visitada':
      return colores.estadoNoVisitada
    case 'en_camino':
      return colores.estadoEnCamino
    case 'omitida':
      return colores.estadoOmitida
    default:
      return colores.estadoPendiente
  }
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.md },

  // Navegador de día (‹ HOY ›), espejo del de Cobranzas.
  navDia: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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

  resumen: {
    backgroundColor: t.colores.campoBlanco,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.md,
    gap: espaciado.xs,
  },
  resumenFecha: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  resumenLinea: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
  },
  resumenPastillas: {
    flexDirection: 'row',
    gap: espaciado.xs,
    flexWrap: 'wrap',
    marginTop: espaciado.xs,
  },

  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espaciado.md,
    backgroundColor: t.colores.panelClaro,
    borderWidth: 1.5,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.sm,
    minHeight: 64,
  },
  numero: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: t.colores.borde,
  },
  numeroTexto: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.blanco,
  },
  filaTextos: { flex: 1, gap: 2 },
  filaCliente: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  filaDireccion: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
  },
  // La pastilla va adentro de una fila propia: suelta en la columna de textos
  // se estiraría de lado a lado y dejaría de leerse como pastilla.
  filaSinUbicar: { flexDirection: 'row', marginTop: 2 },
}))
