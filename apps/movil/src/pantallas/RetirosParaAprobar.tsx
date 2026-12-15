import { espaciado, formatearHora, formatearPesos, radios } from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { BotonMenu, BotonSecundario } from '../componentes/Botones'
import { Aviso, Cargando, Vacio } from '../componentes/Estado'
import { Campo } from '../componentes/Formulario'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import {
  aprobarRetiro,
  rechazarRetiro,
  retirosParaAprobar,
  type RetiroParaAprobar,
} from '../servicios/notasPedido'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema, usarTema } from '../nucleo/tema'

/**
 * "RETIROS PARA AUTORIZAR" (#2)
 *
 * Lo ve quien autoriza retiros (hoy Ariel). Cuando un vendedor marca una nota
 * como "se retira el día de hoy", aparece acá esperando su firma. Puede mirar la
 * nota entera, autorizarla —sale impresa con su firma y va a la cola de la
 * oficina— o rechazarla con un motivo que el vendedor ve en sus pendientes.
 *
 * La lista la trae `retiros_para_aprobar`, que la gatea por `aprueba_retiros`:
 * para cualquier otro llega vacía, así que esta pantalla no filtra permisos a
 * mano (igual el menú la esconde).
 */
export function PantallaRetirosParaAprobar({ navigation, route }: PropsPantalla<'RetirosParaAprobar'>) {
  const estilos = usarEstilos()
  const cliente = useQueryClient()
  // Si entró desde la push de un retiro puntual, resaltamos esa tarjeta.
  const retiroDestacado = route.params?.retiroId

  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['retiros-para-aprobar'],
    queryFn: retirosParaAprobar,
  })

  const retiros = data ?? []

  const aprobar = useMutation({
    mutationFn: (retiroId: string) => aprobarRetiro(retiroId),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['retiros-para-aprobar'] })
      Alert.alert(
        'Autorizado',
        'La nota sale impresa con tu firma y queda en la cola de la oficina.',
      )
    },
    onError: (e: Error) => {
      void cliente.invalidateQueries({ queryKey: ['retiros-para-aprobar'] })
      Alert.alert('No se pudo autorizar', e.message)
    },
  })

  const rechazar = useMutation({
    mutationFn: ({ retiroId, motivo }: { retiroId: string; motivo: string }) =>
      rechazarRetiro(retiroId, motivo),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['retiros-para-aprobar'] })
      Alert.alert('Rechazado', 'El vendedor ve el motivo y puede corregir o eliminar la nota.')
    },
    onError: (e: Error) => {
      void cliente.invalidateQueries({ queryKey: ['retiros-para-aprobar'] })
      Alert.alert('No se pudo rechazar', e.message)
    },
  })

  return (
    <Pantalla>
      <Encabezado />

      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />
        <TituloPanel destacado={isLoading || error ? undefined : String(retiros.length)}>
          RETIROS PARA AUTORIZAR:
        </TituloPanel>

        {isLoading ? (
          <Cargando texto="Buscando retiros…" />
        ) : error ? (
          <>
            <Aviso tono="error" titulo="No pudimos consultar los retiros">
              Revisá la conexión y reintentá.
            </Aviso>
            <BotonSecundario titulo="Reintentar" alTocar={() => void refetch()} cargando={isRefetching} />
          </>
        ) : retiros.length === 0 ? (
          <Vacio titulo="No hay retiros esperando autorización" icono="✍️" />
        ) : (
          <>
            <Aviso tono="info">
              Mirá la nota, autorizala —sale impresa con tu firma y va a la oficina— o rechazala con
              un motivo para que el vendedor la corrija.
            </Aviso>
            {retiros.map((r) => (
              <TarjetaRetiro
                key={r.retiro_id}
                retiro={r}
                destacado={r.retiro_id === retiroDestacado}
                alVerNota={(notaId) => navigation.navigate('DetalleNota', { notaId })}
                alEditarNota={(notaId) =>
                  navigation.navigate('GenerarNota', { notaId, modoAutorizacion: true })
                }
                alAprobar={() => aprobar.mutate(r.retiro_id)}
                alRechazar={(motivo) => rechazar.mutate({ retiroId: r.retiro_id, motivo })}
                aprobando={aprobar.isPending && aprobar.variables === r.retiro_id}
                rechazando={rechazar.isPending && rechazar.variables?.retiroId === r.retiro_id}
              />
            ))}
          </>
        )}
      </Panel>
    </Pantalla>
  )
}

function TarjetaRetiro({
  retiro,
  destacado,
  alVerNota,
  alEditarNota,
  alAprobar,
  alRechazar,
  aprobando,
  rechazando,
}: {
  retiro: RetiroParaAprobar
  destacado?: boolean
  alVerNota: (notaId: string) => void
  alEditarNota: (notaId: string) => void
  alAprobar: () => void
  alRechazar: (motivo: string) => void
  aprobando: boolean
  rechazando: boolean
}) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const [motivoAbierto, setMotivoAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const ocupado = aprobando || rechazando

  return (
    <View style={[estilos.tarjeta, destacado && estilos.tarjetaDestacada]}>
      <View style={estilos.cabecera}>
        <Text style={estilos.vendedor}>{retiro.vendedor_nombre || 'Vendedor'}</Text>
        <Text style={estilos.hora}>{formatearHora(retiro.creado_en)}</Text>
      </View>
      <Text style={estilos.cliente} numberOfLines={2}>
        {retiro.cliente_nombre}
      </Text>
      {retiro.total ? (
        <Text style={estilos.total}>{formatearPesos(Number(retiro.total))}</Text>
      ) : null}

      {/* Cada nota del retiro, para mirarla entera antes de decidir. */}
      <View style={estilos.notas}>
        {retiro.notas.map((n) => (
          <View key={n.id} style={estilos.filaNota}>
            <Pressable
              onPress={() => alVerNota(n.id)}
              accessibilityRole="button"
              style={({ pressed }) => [estilos.chipNota, pressed && estilos.chipNotaTocado]}
            >
              <Text style={estilos.chipNotaTexto}>
                {n.numero ? `Ver nota Nº ${n.numero}` : 'Ver nota'}
              </Text>
            </Pressable>
            {/* Corregir la nota antes de autorizarla (como administración). */}
            <Pressable
              onPress={() => alEditarNota(n.id)}
              accessibilityRole="button"
              style={({ pressed }) => [estilos.chipEditar, pressed && estilos.chipNotaTocado]}
            >
              <Text style={estilos.chipEditarTexto}>✎ Editar</Text>
            </Pressable>
          </View>
        ))}
      </View>

      {motivoAbierto ? (
        <View style={estilos.rechazoCaja}>
          <Campo
            value={motivo}
            onChangeText={setMotivo}
            placeholder="Motivo del rechazo (lo ve el vendedor)…"
            multiline
          />
          <BotonMenu
            titulo="CONFIRMAR RECHAZO"
            alTocar={() => {
              if (!motivo.trim()) {
                Alert.alert('Falta el motivo', 'Escribí por qué lo rechazás, para que el vendedor sepa qué corregir.')
                return
              }
              alRechazar(motivo.trim())
            }}
            cargando={rechazando}
          />
          <BotonSecundario
            titulo="Cancelar"
            alTocar={() => {
              setMotivoAbierto(false)
              setMotivo('')
            }}
          />
        </View>
      ) : (
        <View style={estilos.acciones}>
          <Pressable
            onPress={alAprobar}
            disabled={ocupado}
            accessibilityRole="button"
            style={({ pressed }) => [
              estilos.boton,
              estilos.botonAprobar,
              pressed && estilos.botonTocado,
              ocupado && estilos.botonApagado,
            ]}
          >
            <Text style={estilos.botonAprobarTexto}>{aprobando ? 'Autorizando…' : '✓ Autorizar'}</Text>
          </Pressable>
          <Pressable
            onPress={() => setMotivoAbierto(true)}
            disabled={ocupado}
            accessibilityRole="button"
            style={({ pressed }) => [
              estilos.boton,
              estilos.botonRechazar,
              pressed && estilos.botonTocado,
              ocupado && estilos.botonApagado,
            ]}
          >
            <Text style={[estilos.botonRechazarTexto, { color: colores.rojo }]}>✕ Rechazar</Text>
          </Pressable>
        </View>
      )}
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.sm },
  tarjeta: {
    backgroundColor: t.colores.campoBlanco,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.md,
    gap: espaciado.xs,
  },
  tarjetaDestacada: { borderColor: t.colores.azul, backgroundColor: t.colores.panelClaro },
  cabecera: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  vendedor: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  hora: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaTenue,
  },
  cliente: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  total: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tinta,
  },
  notas: { gap: espaciado.xs, marginTop: 2 },
  filaNota: { flexDirection: 'row', flexWrap: 'wrap', gap: espaciado.xs, alignItems: 'center' },
  chipNota: {
    borderWidth: 2,
    borderColor: t.colores.azul,
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.sm,
    paddingVertical: 6,
  },
  chipNotaTocado: { backgroundColor: t.colores.panelClaro },
  chipNotaTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.azul,
  },
  chipEditar: {
    borderWidth: 2,
    borderColor: t.colores.tinta,
    borderRadius: radios.sm,
    paddingHorizontal: espaciado.sm,
    paddingVertical: 6,
  },
  chipEditarTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tinta,
  },
  acciones: { flexDirection: 'row', gap: espaciado.sm, marginTop: espaciado.xs },
  boton: {
    flex: 1,
    minHeight: 52,
    borderWidth: 2,
    borderRadius: radios.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonAprobar: { backgroundColor: t.colores.verde, borderColor: t.colores.verde },
  botonRechazar: { backgroundColor: t.colores.campoBlanco, borderColor: t.colores.rojo },
  botonTocado: { opacity: 0.85 },
  botonApagado: { opacity: 0.5 },
  botonAprobarTexto: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.campoBlanco,
  },
  botonRechazarTexto: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.sm,
  },
  rechazoCaja: { gap: espaciado.xs, marginTop: espaciado.xs },
}))
