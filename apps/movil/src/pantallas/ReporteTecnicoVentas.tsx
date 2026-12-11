import {
  CAMPOS_MEDIDA,
  espaciado,
  etiquetaTipoHerramienta,
  radios,
  resumenMedidas,
  type MedidasFicha,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { BotonPrincipal, BotonSecundario } from '../componentes/Botones'
import { Cargando, Vacio } from '../componentes/Estado'
import { Campo, comparable as normalizar } from '../componentes/Formulario'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema, usarTema } from '../nucleo/tema'
import { usarSesion } from '../nucleo/sesion'
import { marcarEstadoCotizacion, type EstadoCotizacion } from '../servicios/cotizaciones'
import {
  contadoresCotizacionesVentas,
  eliminarFicha,
  listarFichas,
  type FichaConRelaciones,
} from '../servicios/fichasTecnicas'
import {
  antecedentesDeCliente,
  clientesConAntecedentes,
  type Antecedente,
  type ClienteAntecedentes,
} from '../servicios/antecedentes'
import { itemDesdeAntecedente } from './ventasFichaCampos'

/** La navegación de esta pantalla, para pasársela a las filas. */
type NavReporte = PropsPantalla<'ReporteTecnicoVentas'>['navigation']

type Filtro = 'todas' | 'mias'

/**
 * "REPORTE TÉCNICO" (módulo Ventas, celular).
 *
 * Las fichas cargadas —las propias y las del compañero—, con los contadores de
 * cotizaciones arriba. Al tocar una ficha se ve completa. El estado de la
 * cotización se ve y se cambia con los 3 botones (toggle): el activo queda
 * pintado (✕ rojo · ○ azul · ✓ verde). Se pueden eliminar fichas.
 */
export function PantallaReporteTecnicoVentas({ navigation }: PropsPantalla<'ReporteTecnicoVentas'>) {
  const estilos = usarEstilos()
  const qc = useQueryClient()
  const vendedorId = usarSesion((s) => s.perfil?.id)
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [soloMiosCont, setSoloMiosCont] = useState(true)
  const [texto, setTexto] = useState('')
  const [abiertaId, setAbiertaId] = useState<string | null>(null)

  const { data: cont } = useQuery({
    queryKey: ['contadores-ventas', soloMiosCont],
    queryFn: () => contadoresCotizacionesVentas(soloMiosCont),
  })
  const c = cont ?? { cargadas: 0, aprobadas: 0, rechazadas: 0, pendientes: 0 }

  const { data: fichas, isLoading } = useQuery({
    queryKey: ['fichas', filtro, vendedorId],
    queryFn: () => listarFichas(filtro === 'mias' ? { vendedorId: vendedorId as string } : {}),
    enabled: !!vendedorId,
  })

  function invalidar() {
    void qc.invalidateQueries({ queryKey: ['fichas'] })
    void qc.invalidateQueries({ queryKey: ['contadores-ventas'] })
    void qc.invalidateQueries({ queryKey: ['cotizaciones'] })
  }

  const marcar = useMutation({
    mutationFn: ({ id, estado }: { id: string; estado: EstadoCotizacion }) =>
      marcarEstadoCotizacion(id, estado),
    onSuccess: invalidar,
    onError: (e: Error) => Alert.alert('No se pudo marcar', e.message),
  })

  const borrar = useMutation({
    mutationFn: (id: string) => eliminarFicha(id),
    onSuccess: () => {
      invalidar()
      setAbiertaId(null)
    },
    onError: (e: Error) => Alert.alert('No se pudo eliminar', e.message),
  })

  const visibles = useMemo(() => {
    const t = normalizar(texto)
    if (!t) return fichas ?? []
    return (fichas ?? []).filter((f) =>
      [f.cliente_nombre, f.codigo_herramienta, f.aplicacion, f.maquina]
        .filter(Boolean)
        .some((v) => normalizar(v as string).includes(t)),
    )
  }, [fichas, texto])

  return (
    <Pantalla>
      <Encabezado />
      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />
        <TituloPanel>REPORTE TÉCNICO:</TituloPanel>

        {/* Contadores de cotizaciones. */}
        <View style={estilos.toggle}>
          <Segmento activo={soloMiosCont} etiqueta="Las mías" alTocar={() => setSoloMiosCont(true)} />
          <Segmento activo={!soloMiosCont} etiqueta="Las de los dos" alTocar={() => setSoloMiosCont(false)} />
        </View>
        <View style={estilos.contadores}>
          <Contador valor={c.cargadas} etiqueta="Cargadas" />
          <Contador valor={c.aprobadas} etiqueta="Aprobadas" tono="verde" />
          <Contador valor={c.pendientes} etiqueta="Pendientes" tono="azul" />
          <Contador valor={c.rechazadas} etiqueta="Rechazadas" tono="rojo" />
        </View>

        <Campo value={texto} onChangeText={setTexto} placeholder="Buscar por cliente, código…" autoCorrect={false} />
        <View style={estilos.toggle}>
          <Segmento activo={filtro === 'todas'} etiqueta="Todas" alTocar={() => setFiltro('todas')} />
          <Segmento activo={filtro === 'mias'} etiqueta="Las mías" alTocar={() => setFiltro('mias')} />
        </View>

        {isLoading ? (
          <Cargando texto="Buscando fichas…" />
        ) : visibles.length === 0 ? (
          <Vacio titulo="No hay fichas técnicas cargadas" icono="🧰" />
        ) : (
          visibles.map((f) => (
            <FilaFicha
              key={f.id}
              ficha={f}
              abierta={f.id === abiertaId}
              alTocar={() => setAbiertaId(f.id === abiertaId ? null : f.id)}
              navigation={navigation}
              alMarcar={(estado) => {
                if (f.cotizacion_id) marcar.mutate({ id: f.cotizacion_id, estado })
              }}
              marcando={marcar.isPending}
              alBorrar={() =>
                Alert.alert('Eliminar ficha', `¿Eliminar la ficha técnica de ${f.cliente_nombre}?`, [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Eliminar', style: 'destructive', onPress: () => borrar.mutate(f.id) },
                ])
              }
              borrando={borrar.isPending}
            />
          ))
        )}

        <HistorialAntecedentes navigation={navigation} />
      </Panel>
    </Pantalla>
  )
}

/**
 * Historial de años anteriores (antecedentes importados de los Excel), por
 * cliente y para verlo por su cuenta —no sólo al armar una ficha—. Buscá un
 * cliente → ves sus cotizaciones de antes; cualquiera se puede cotizar (precarga
 * el cotizador con la descripción y el precio de entonces). Feature D.
 */
function HistorialAntecedentes({ navigation }: { navigation: NavReporte }) {
  const estilos = usarEstilos()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [sel, setSel] = useState<ClienteAntecedentes | null>(null)

  const { data: clientes } = useQuery({
    queryKey: ['clientes-antecedentes', texto],
    queryFn: () => clientesConAntecedentes(texto),
    enabled: abierto && !sel,
    staleTime: 60_000,
  })
  const { data: antecedentes, isLoading } = useQuery({
    queryKey: ['historial-antecedentes', sel?.cliente_id ?? sel?.razon_social ?? ''],
    queryFn: () =>
      antecedentesDeCliente({
        clienteId: sel?.cliente_id ?? null,
        clienteNombre: sel?.cliente_id ? null : sel?.razon_social ?? null,
      }),
    enabled: !!sel,
    staleTime: 60_000,
  })

  function cotizar(a: Antecedente) {
    navigation.navigate('Cotizacion', {
      clientePrefill: {
        clienteId: sel?.cliente_id ?? a.cliente_id ?? null,
        senores: sel?.razon_social ?? a.cliente_nombre,
        cuit: sel?.cuit ?? undefined,
      },
      herramientasPrefill: [itemDesdeAntecedente(a)],
    })
  }

  return (
    <View style={estilos.histBloque}>
      <Pressable onPress={() => setAbierto((v) => !v)} style={estilos.histCabecera}>
        <Text style={estilos.histTitulo}>📜 HISTORIAL DE AÑOS ANTERIORES</Text>
        <Text style={estilos.histFlecha}>{abierto ? '▲' : '▼'}</Text>
      </Pressable>

      {abierto ? (
        sel ? (
          <View style={{ gap: espaciado.xs }}>
            <View style={estilos.histSelFila}>
              <Text style={estilos.histSelNombre} numberOfLines={1}>
                {sel.razon_social}
                {sel.codigo ? ` · #${sel.codigo}` : ''}
              </Text>
              <BotonSecundario titulo="Cambiar" alTocar={() => setSel(null)} />
            </View>
            {isLoading ? (
              <Cargando texto="Buscando historial…" />
            ) : !antecedentes || antecedentes.length === 0 ? (
              <Text style={estilos.histVacio}>Este cliente no tiene historial cargado.</Text>
            ) : (
              antecedentes.map((a) => (
                <View key={a.id} style={estilos.histItem}>
                  <Text style={estilos.histItemDesc} numberOfLines={2}>
                    {(a.descripcion || '—').replace(/\s+/g, ' ').trim()}
                  </Text>
                  <Text style={estilos.histItemMeta}>
                    {a.precio_texto || '—'}
                    {a.fecha || a.fecha_texto ? ` · ${a.fecha || a.fecha_texto}` : ''}
                    {a.vendido_norm === true ? ' · ✓ vendido' : a.vendido_norm === false ? ' · ✗' : ''}
                  </Text>
                  <BotonSecundario titulo="🧮 Cotizar" alTocar={() => cotizar(a)} />
                </View>
              ))
            )}
          </View>
        ) : (
          <View style={{ gap: espaciado.xs }}>
            <Campo value={texto} onChangeText={setTexto} placeholder="Buscar cliente con historial…" autoCorrect={false} />
            {!clientes || clientes.length === 0 ? (
              <Text style={estilos.histVacio}>No hay clientes con historial para esa búsqueda.</Text>
            ) : (
              clientes.slice(0, 15).map((c) => (
                <Pressable
                  key={(c.cliente_id ?? c.razon_social) + (c.codigo ?? '')}
                  style={estilos.histCliente}
                  onPress={() => setSel(c)}
                >
                  <Text style={estilos.histClienteNombre}>{c.razon_social}</Text>
                  <Text style={estilos.histClienteMeta}>
                    {c.codigo ? `#${c.codigo}` : ''}
                    {c.n_antecedentes ? `  ·  ${c.n_antecedentes} cotiz.` : ''}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        )
      ) : null}
    </View>
  )
}

function resumenHerramienta(f: FichaConRelaciones): string {
  const h = etiquetaTipoHerramienta(f.tipo_herramienta, f.tipo_otros)
  const m = resumenMedidas(f.medidas)
  return m ? `${h} ${m}` : h
}

function FilaFicha({
  ficha,
  abierta,
  alTocar,
  navigation,
  alMarcar,
  marcando,
  alBorrar,
  borrando,
}: {
  ficha: FichaConRelaciones
  abierta: boolean
  alTocar: () => void
  navigation: NavReporte
  alMarcar: (estado: EstadoCotizacion) => void
  marcando: boolean
  alBorrar: () => void
  borrando: boolean
}) {
  const estilos = usarEstilos()
  const tieneCotizacion = !!ficha.cotizacion_id
  const herramientaConCodigo = ficha.codigo_herramienta
    ? `${ficha.codigo_herramienta} · ${resumenHerramienta(ficha)}`
    : resumenHerramienta(ficha)
  return (
    <View style={estilos.fila}>
      <Pressable onPress={alTocar} style={estilos.filaCabecera}>
        <View style={{ flex: 1 }}>
          <Text style={estilos.clienteNombre}>{ficha.cliente_nombre}</Text>
          <Text style={estilos.meta}>
            {etiquetaTipoHerramienta(ficha.tipo_herramienta, ficha.tipo_otros)}
            {resumenMedidas(ficha.medidas) ? ` · ${resumenMedidas(ficha.medidas)}` : ''}
          </Text>
        </View>
        <EtiquetaEstado estado={ficha.cotizacion?.estado ?? null} />
      </Pressable>

      {abierta ? (
        <View style={estilos.detalle}>
          <Dato etiqueta="Vendedor" valor={ficha.vendedor?.nombre_completo} />
          <Dato etiqueta="Código de herramienta" valor={ficha.codigo_herramienta} />
          {ficha.descripcion ? <Dato etiqueta="Descripción" valor={ficha.descripcion} /> : null}
          <Dato etiqueta="Aplicación" valor={ficha.aplicacion} />
          <Dato etiqueta="Máquina" valor={ficha.maquina} />
          <Dato etiqueta="N° de plano" valor={ficha.plano_numero} />
          <MedidasDetalle medidas={ficha.medidas} />

          {/* Cotización: realizar una (si no hay) o ver/rehacer + estado (toggle). */}
          <View style={{ marginTop: espaciado.sm }}>
            {!tieneCotizacion ? (
              <BotonPrincipal
                titulo="Realizar cotización"
                alTocar={() =>
                  navigation.navigate('Cotizacion', {
                    clientePrefill: {
                      clienteId: ficha.cliente_id,
                      senores: ficha.cliente_nombre,
                      cuit: ficha.cliente_cuit ?? undefined,
                    },
                    herramientaPrefill: herramientaConCodigo,
                    fichaId: ficha.id,
                  })
                }
              />
            ) : (
              <>
                <View style={estilos.botonera}>
                  <View style={{ flex: 1 }}>
                    <BotonSecundario
                      titulo="Ver"
                      alTocar={() => navigation.navigate('Cotizacion', { verId: ficha.cotizacion_id! })}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <BotonSecundario
                      titulo="Rehacer / nueva"
                      alTocar={() =>
                        navigation.navigate('Cotizacion', {
                          rehacerId: ficha.cotizacion_id!,
                          fichaId: ficha.id,
                        })
                      }
                    />
                  </View>
                </View>
                <Text style={estilos.datoEtiqueta}>Estado de la cotización:</Text>
                <ToggleEstadoMovil
                  estado={ficha.cotizacion?.estado ?? 'pendiente'}
                  onCambiar={alMarcar}
                  deshabilitado={marcando}
                />
                {ficha.cotizacion?.total ? <Text style={estilos.datoValor}>Total: {ficha.cotizacion.total}</Text> : null}
              </>
            )}
          </View>

          <View style={{ marginTop: espaciado.sm }}>
            <BotonSecundario titulo="🗑 Eliminar ficha" alTocar={alBorrar} cargando={borrando} />
          </View>
        </View>
      ) : null}
    </View>
  )
}

/**
 * Los 3 botones de estado que ADEMÁS muestran el estado actual: el activo queda
 * pintado (✕ rojo = rechazada · ○ azul = pendiente · ✓ verde = aprobada). Una
 * cotización nace 'pendiente' → por default el del medio.
 */
function ToggleEstadoMovil({
  estado,
  onCambiar,
  deshabilitado,
}: {
  estado: string | null
  onCambiar: (e: EstadoCotizacion) => void
  deshabilitado?: boolean
}) {
  const estilos = usarEstilos()
  const { colores } = usarTema()
  const pasos: { clave: EstadoCotizacion; icono: string; color: string }[] = [
    { clave: 'no_concretada', icono: '✕', color: colores.rojo ?? '#e01b24' },
    { clave: 'pendiente', icono: '○', color: colores.azul ?? '#2563eb' },
    { clave: 'concretada', icono: '✓', color: colores.verde ?? '#00a152' },
  ]
  return (
    <View style={estilos.botonera}>
      {pasos.map((p) => {
        const activo = p.clave === estado
        return (
          <Pressable
            key={p.clave}
            onPress={() => onCambiar(p.clave)}
            disabled={deshabilitado}
            style={[
              estilos.botonEstado,
              activo ? { backgroundColor: p.color, borderColor: p.color } : null,
              deshabilitado && { opacity: 0.5 },
            ]}
          >
            <Text style={[estilos.botonEstadoTexto, activo ? { color: '#fff' } : null]}>{p.icono}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function EtiquetaEstado({ estado }: { estado: string | null }) {
  const estilos = usarEstilos()
  const { colores } = usarTema()
  const mapa: Record<string, { t: string; c: string }> = {
    concretada: { t: '✓', c: colores.verde ?? '#00a152' },
    no_concretada: { t: '✕', c: colores.rojo ?? '#e01b24' },
    pendiente: { t: '○', c: colores.azul ?? '#2563eb' },
  }
  const e = estado ? mapa[estado] : null
  return (
    <View style={[estilos.puntoEstado, { backgroundColor: e ? e.c : colores.borde }]}>
      <Text style={estilos.puntoTexto}>{e ? e.t : '—'}</Text>
    </View>
  )
}

function MedidasDetalle({ medidas }: { medidas: MedidasFicha | null }) {
  const estilos = usarEstilos()
  const filas = CAMPOS_MEDIDA.filter((c) => medidas?.[c.clave] !== null && medidas?.[c.clave] !== undefined)
  if (!medidas || (filas.length === 0 && !medidas.otras)) return null
  return (
    <View style={{ marginTop: espaciado.xs }}>
      <Text style={estilos.datoEtiqueta}>Medidas</Text>
      {filas.map((c) => (
        <Text key={c.clave} style={estilos.datoValor}>
          · {c.etiqueta}: {String(medidas![c.clave])}
          {c.sufijo ? ` ${c.sufijo}` : ''}
        </Text>
      ))}
      {medidas.otras ? <Text style={estilos.datoValor}>· Otras: {medidas.otras}</Text> : null}
    </View>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  const estilos = usarEstilos()
  if (!valor) return null
  return (
    <View style={{ marginTop: 2 }}>
      <Text style={estilos.datoEtiqueta}>{etiqueta}</Text>
      <Text style={estilos.datoValor}>{valor}</Text>
    </View>
  )
}

function Segmento({ activo, etiqueta, alTocar }: { activo: boolean; etiqueta: string; alTocar: () => void }) {
  const estilos = usarEstilos()
  return (
    <Pressable onPress={alTocar} style={[estilos.segmento, activo && estilos.segmentoActivo]}>
      <Text style={[estilos.segmentoTexto, activo && estilos.segmentoTextoActivo]}>{etiqueta}</Text>
    </Pressable>
  )
}

function Contador({ valor, etiqueta, tono }: { valor: number; etiqueta: string; tono?: 'verde' | 'azul' | 'rojo' }) {
  const estilos = usarEstilos()
  const { colores } = usarTema()
  const color =
    tono === 'verde'
      ? colores.verde ?? '#00a152'
      : tono === 'azul'
        ? colores.azul ?? '#2563eb'
        : tono === 'rojo'
          ? colores.rojo ?? '#e01b24'
          : colores.tinta
  return (
    <View style={estilos.contador}>
      <Text style={[estilos.contadorValor, { color }]}>{valor}</Text>
      <Text style={estilos.contadorEtiqueta}>{etiqueta}</Text>
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.sm, paddingBottom: espaciado.xl },
  toggle: { flexDirection: 'row', gap: espaciado.xs },
  segmento: {
    flex: 1,
    minHeight: 40,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colores.panelClaro,
  },
  segmentoActivo: { backgroundColor: t.colores.tinta, borderColor: t.colores.tinta },
  segmentoTexto: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.xs, color: t.colores.tinta },
  segmentoTextoActivo: { color: t.colores.panelClaro },
  contadores: { flexDirection: 'row', gap: espaciado.xs },
  contador: {
    flex: 1,
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    paddingVertical: espaciado.sm,
    alignItems: 'center',
    backgroundColor: t.colores.panelClaro,
  },
  contadorValor: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.lg },
  contadorEtiqueta: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue },
  fila: {
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.sm,
    backgroundColor: t.colores.panelClaro,
  },
  filaCabecera: { flexDirection: 'row', alignItems: 'center', gap: espaciado.sm },
  clienteNombre: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.sm, color: t.colores.tinta },
  meta: { fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.xs, color: t.colores.tintaSuave },
  puntoEstado: { width: 28, height: 28, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  puntoTexto: { color: '#fff', fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.sm },
  detalle: { marginTop: espaciado.sm, gap: 2, borderTopWidth: 1, borderTopColor: t.colores.borde, paddingTop: espaciado.sm },
  datoEtiqueta: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue, marginTop: espaciado.xs },
  datoValor: { fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.sm, color: t.colores.tinta },
  botonera: { flexDirection: 'row', gap: espaciado.xs, marginTop: espaciado.xs },
  botonEstado: {
    flex: 1,
    minHeight: 44,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colores.panelClaro,
  },
  botonEstadoTexto: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.base, color: t.colores.tinta },
  histBloque: {
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.sm,
    gap: espaciado.xs,
    backgroundColor: t.colores.panelClaro,
    marginTop: espaciado.sm,
  },
  histCabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  histTitulo: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.xs, color: t.colores.tinta },
  histFlecha: { fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.xs, color: t.colores.tintaSuave },
  histSelFila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: espaciado.xs },
  histSelNombre: { flex: 1, fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.sm, color: t.colores.tinta },
  histVacio: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.xs, color: t.colores.tintaTenue },
  histItem: {
    borderTopWidth: 1,
    borderTopColor: t.colores.borde,
    paddingTop: espaciado.xs,
    gap: 2,
  },
  histItemDesc: { fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.sm, color: t.colores.tinta },
  histItemMeta: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue },
  histCliente: {
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    paddingVertical: espaciado.xs,
    paddingHorizontal: espaciado.sm,
    backgroundColor: t.colores.campo,
  },
  histClienteNombre: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.sm, color: t.colores.tinta },
  histClienteMeta: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue },
}))
