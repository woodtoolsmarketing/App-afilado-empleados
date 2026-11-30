import { espaciado, formatearFechaCorta, radios } from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'

import { BotonMenu, BotonSecundario } from '../componentes/Botones'
import { Aviso, Cargando, Pastilla, Vacio } from '../componentes/Estado'
import { Campo, comparable } from '../componentes/Formulario'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import {
  eliminarCotizacion,
  listarCotizaciones,
  marcarEstadoCotizacion,
  type CotizacionResumen,
  type EstadoCotizacion,
} from '../servicios/cotizaciones'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema, usarTema } from '../nucleo/tema'

type FiltroEstado = 'todas' | EstadoCotizacion

/**
 * "HISTORIAL DE COTIZACIONES" (#5)
 *
 * Las cotizaciones que armó el vendedor. Se filtran por cliente y por herramienta,
 * y se puede volver a ver el PDF (re-descargar), rehacer una con la fecha de hoy, o
 * marcar si se concretó (verde), no (roja) o sigue pendiente.
 */
export function PantallaHistorialCotizaciones({ navigation }: PropsPantalla<'HistorialCotizaciones'>) {
  const estilos = usarEstilos()
  const cliente = useQueryClient()
  const [buscaCliente, setBuscaCliente] = useState('')
  const [buscaHerramienta, setBuscaHerramienta] = useState('')
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('todas')

  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['cotizaciones'],
    queryFn: listarCotizaciones,
  })

  const marcar = useMutation({
    mutationFn: ({ id, estado }: { id: string; estado: EstadoCotizacion }) =>
      marcarEstadoCotizacion(id, estado),
    onSuccess: () => void cliente.invalidateQueries({ queryKey: ['cotizaciones'] }),
    onError: (e: Error) => Alert.alert('No se pudo marcar', e.message),
  })

  const eliminar = useMutation({
    mutationFn: (id: string) => eliminarCotizacion(id),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['cotizaciones'] })
      Alert.alert('Eliminada', 'Se sacó del historial.')
    },
    onError: (e: Error) => Alert.alert('No se pudo eliminar', e.message),
  })

  const todas = data ?? []
  const fc = comparable(buscaCliente)
  const fh = comparable(buscaHerramienta)
  const visibles = useMemo(
    () =>
      todas.filter((c) => {
        if (filtroEstado !== 'todas' && c.estado !== filtroEstado) return false
        if (fc && !comparable(c.cliente_nombre).includes(fc)) return false
        if (fh && !c.herramientas.some((h) => comparable(h).includes(fh))) return false
        return true
      }),
    [todas, filtroEstado, fc, fh],
  )

  function cambiarEstado(c: CotizacionResumen) {
    Alert.alert(
      '¿Se concretó la venta?',
      c.cliente_nombre || 'Cotización',
      [
        { text: '✓ Sí, se concretó', onPress: () => marcar.mutate({ id: c.id, estado: 'concretada' }) },
        { text: '✕ No se concretó', onPress: () => marcar.mutate({ id: c.id, estado: 'no_concretada' }) },
        { text: 'Dejar pendiente', onPress: () => marcar.mutate({ id: c.id, estado: 'pendiente' }) },
        { text: 'Cancelar', style: 'cancel' },
      ],
    )
  }

  function confirmarEliminar(c: CotizacionResumen) {
    Alert.alert(
      'Eliminar cotización',
      `${c.cliente_nombre || 'Sin cliente'}\n\nSe saca del historial. No se puede deshacer.`,
      [
        { text: 'Volver', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: () => eliminar.mutate(c.id) },
      ],
    )
  }

  return (
    <Pantalla>
      <Encabezado />
      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />
        <TituloPanel destacado={isLoading || error ? undefined : String(todas.length)}>
          HISTORIAL DE COTIZACIONES:
        </TituloPanel>

        <BotonMenu
          titulo="＋ NUEVA COTIZACIÓN"
          subtitulo="Armar una cotización nueva"
          alTocar={() => navigation.navigate('Cotizacion')}
        />

        {isLoading ? (
          <Cargando texto="Buscando cotizaciones…" />
        ) : error ? (
          <>
            <Aviso tono="error" titulo="No pudimos consultar las cotizaciones">
              Revisá la conexión y reintentá.
            </Aviso>
            <BotonSecundario titulo="Reintentar" alTocar={() => void refetch()} cargando={isRefetching} />
          </>
        ) : todas.length === 0 ? (
          <Vacio titulo="Todavía no hiciste cotizaciones" icono="🧾" />
        ) : (
          <>
            <Campo value={buscaCliente} onChangeText={setBuscaCliente} placeholder="Filtrar por cliente…" autoCorrect={false} />
            <Campo value={buscaHerramienta} onChangeText={setBuscaHerramienta} placeholder="Filtrar por herramienta…" autoCorrect={false} />

            <View style={estilos.filtros}>
              {([
                ['todas', 'Todas'],
                ['pendiente', 'Pendientes'],
                ['concretada', 'Concretadas'],
                ['no_concretada', 'No'],
              ] as Array<[FiltroEstado, string]>).map(([valor, etiqueta]) => (
                <ChipFiltro
                  key={valor}
                  etiqueta={etiqueta}
                  activo={filtroEstado === valor}
                  alTocar={() => setFiltroEstado(valor)}
                />
              ))}
            </View>

            {visibles.length === 0 ? (
              <Aviso tono="info">Ninguna cotización coincide con el filtro.</Aviso>
            ) : (
              visibles.map((c) => (
                <FilaCotizacion
                  key={c.id}
                  cotizacion={c}
                  alVer={() => navigation.navigate('Cotizacion', { verId: c.id })}
                  alGuardar={() => navigation.navigate('Cotizacion', { verId: c.id, accion: 'guardar' })}
                  alRehacer={() => navigation.navigate('Cotizacion', { rehacerId: c.id })}
                  alEstado={() => cambiarEstado(c)}
                  alEliminar={() => confirmarEliminar(c)}
                  eliminando={eliminar.isPending && eliminar.variables === c.id}
                />
              ))
            )}
          </>
        )}
      </Panel>
    </Pantalla>
  )
}

function ChipFiltro({ etiqueta, activo, alTocar }: { etiqueta: string; activo: boolean; alTocar: () => void }) {
  const estilos = usarEstilos()
  return (
    <Pressable
      onPress={alTocar}
      accessibilityRole="button"
      accessibilityState={{ selected: activo }}
      style={[estilos.chip, activo && estilos.chipActivo]}
    >
      <Text style={[estilos.chipTexto, activo && estilos.chipTextoActivo]}>{etiqueta}</Text>
    </Pressable>
  )
}

const ETIQUETA_ESTADO: Record<EstadoCotizacion, string> = {
  pendiente: 'PENDIENTE',
  concretada: 'SE CONCRETÓ',
  no_concretada: 'NO SE CONCRETÓ',
}

function FilaCotizacion({
  cotizacion,
  alVer,
  alGuardar,
  alRehacer,
  alEstado,
  alEliminar,
  eliminando,
}: {
  cotizacion: CotizacionResumen
  alVer: () => void
  alGuardar: () => void
  alRehacer: () => void
  alEstado: () => void
  alEliminar: () => void
  eliminando: boolean
}) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const colorEstado =
    cotizacion.estado === 'concretada'
      ? colores.verde
      : cotizacion.estado === 'no_concretada'
        ? colores.rojo
        : colores.ambarOscuro

  return (
    <View style={estilos.fila}>
      <View style={estilos.filaCabecera}>
        <Text style={estilos.clienteNombre} numberOfLines={2}>
          {cotizacion.cliente_nombre || 'Sin cliente'}
        </Text>
        <Text style={estilos.fecha}>{formatearFechaCorta(cotizacion.creado_en)}</Text>
      </View>

      {cotizacion.herramientas.length > 0 ? (
        <Text style={estilos.herramientas} numberOfLines={2}>
          {cotizacion.herramientas.join(' · ')}
        </Text>
      ) : null}

      <View style={estilos.filaPie}>
        {cotizacion.total ? <Text style={estilos.total}>{cotizacion.total}</Text> : null}
        <Pressable onPress={alEstado} accessibilityRole="button" style={estilos.estadoToque}>
          <Pastilla texto={ETIQUETA_ESTADO[cotizacion.estado]} color={colorEstado} />
        </Pressable>
      </View>

      <View style={estilos.acciones}>
        <Pressable onPress={alVer} accessibilityRole="button" style={({ pressed }) => [estilos.boton, pressed && estilos.botonTocado]}>
          <Text style={estilos.botonTexto}>👁 Ver / enviar</Text>
        </Pressable>
        <Pressable onPress={alGuardar} accessibilityRole="button" style={({ pressed }) => [estilos.boton, pressed && estilos.botonTocado]}>
          <Text style={estilos.botonTexto}>💾 Guardar</Text>
        </Pressable>
      </View>
      <View style={estilos.acciones}>
        <Pressable onPress={alRehacer} accessibilityRole="button" style={({ pressed }) => [estilos.boton, pressed && estilos.botonTocado]}>
          <Text style={estilos.botonTexto}>↻ Rehacer hoy</Text>
        </Pressable>
        <Pressable
          onPress={alEliminar}
          disabled={eliminando}
          accessibilityRole="button"
          style={({ pressed }) => [estilos.botonBorrar, pressed && estilos.botonTocado, eliminando && estilos.botonApagado]}
        >
          {eliminando ? <ActivityIndicator size="small" /> : <Text style={estilos.botonBorrarTexto}>🗑</Text>}
        </Pressable>
      </View>
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.sm },
  filtros: { flexDirection: 'row', flexWrap: 'wrap', gap: espaciado.xs },
  chip: {
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.sm,
    paddingVertical: 6,
    backgroundColor: t.colores.campoBlanco,
  },
  chipActivo: { backgroundColor: t.colores.rojo, borderColor: t.colores.rojo },
  chipTexto: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.xs, color: t.colores.tinta },
  chipTextoActivo: { color: t.colores.campoBlanco },

  fila: {
    backgroundColor: t.colores.campoBlanco,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.md,
    gap: espaciado.xs,
  },
  filaCabecera: { flexDirection: 'row', justifyContent: 'space-between', gap: espaciado.sm },
  clienteNombre: {
    flex: 1,
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  fecha: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue },
  herramientas: { fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.xs, color: t.colores.tintaSuave },
  filaPie: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: espaciado.sm, marginTop: 2 },
  total: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.base, color: t.colores.tinta },
  estadoToque: { marginLeft: 'auto' },
  acciones: { flexDirection: 'row', gap: espaciado.xs, marginTop: espaciado.xs },
  boton: {
    flex: 1,
    minHeight: 44,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    backgroundColor: t.colores.panelClaro,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonTexto: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.xs, color: t.colores.tinta },
  botonBorrar: {
    width: 48,
    minHeight: 44,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    backgroundColor: t.colores.panelClaro,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonBorrarTexto: { fontSize: t.tipografia.tamano.base },
  botonTocado: { backgroundColor: t.colores.campo },
  botonApagado: { opacity: 0.5 },
}))
