import {
  CAMPOS_MEDIDA,
  CAMPOS_MEDIDA_POR_TIPO,
  FORMULARIO_FICHA_VACIO,
  MEDIDAS_FORM_VACIO,
  TIPOS_HERRAMIENTA_VENTA,
  espaciado,
  etiquetaTipoHerramienta,
  inferirTipo,
  medidasDeDescripcion,
  payloadFichaDesdeFormulario,
  radios,
  resumenMedidas,
  validarFicha,
  type CampoMedida,
  type ClienteBuscado,
  type FormularioFicha,
  type TipoHerramientaVenta,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { BotonPrincipal, BotonSecundario } from '../componentes/Botones'
import { Campo, Desplegable } from '../componentes/Formulario'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema } from '../nucleo/tema'
import { usarSesion } from '../nucleo/sesion'
import { buscarClientes } from '../servicios/clientes'
import { crearFicha, sugerenciasFicha } from '../servicios/fichasTecnicas'
import { actualizarAntecedente, antecedentesDeCliente, type Antecedente } from '../servicios/antecedentes'

/**
 * "CARGAR DATOS TÉCNICOS" (módulo Ventas, versión celular).
 *
 * La ficha de una herramienta: cliente, descripción, tipo, medidas, código,
 * aplicación y máquina. Debajo del cliente aparece el desplegable de sus
 * cotizaciones anteriores (historial): al elegir una, precarga la ficha. Se
 * puede "Guardar ficha" o "Guardar y cotizar". El plano no se arma del celular.
 */
export function PantallaCargarDatosTecnicos({ navigation }: PropsPantalla<'CargarDatosTecnicos'>) {
  const estilos = usarEstilos()
  const qc = useQueryClient()
  const vendedorId = usarSesion((s) => s.perfil?.id)
  const [form, setForm] = useState<FormularioFicha>(FORMULARIO_FICHA_VACIO)
  const [errores, setErrores] = useState<Partial<Record<string, string>>>({})

  function set<K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) {
    setForm((f) => ({ ...f, [clave]: valor }))
  }

  const guardar = useMutation({
    mutationFn: () => crearFicha(form, vendedorId as string),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fichas'] })
      Alert.alert('Guardada', 'La ficha técnica se cargó.')
      setForm(FORMULARIO_FICHA_VACIO)
      setErrores({})
    },
    onError: (e: Error) => Alert.alert('No se pudo guardar', e.message),
  })

  // Guardar la ficha y abrir el cotizador precargado + enganchado a ella, con el
  // código, los datos del cliente y la herramienta ya puestos.
  const cotizar = useMutation({
    mutationFn: () => crearFicha(form, vendedorId as string),
    onSuccess: (ficha) => {
      void qc.invalidateQueries({ queryKey: ['fichas'] })
      const payload = payloadFichaDesdeFormulario(form)
      const herr = etiquetaTipoHerramienta(payload.tipo_herramienta, payload.tipo_otros)
      const resumen = resumenMedidas(payload.medidas)
      const base = payload.descripcion?.trim() || (resumen ? `${herr} ${resumen}` : herr)
      const cod = payload.codigo_herramienta?.trim()
      navigation.navigate('Cotizacion', {
        fichaId: ficha.id,
        clientePrefill: {
          clienteId: form.cliente?.cliente_id ?? null,
          senores: payload.cliente_nombre,
          cuit: payload.cliente_cuit ?? undefined,
          domicilio: form.cliente?.direccion ?? undefined,
          localidad: form.cliente?.localidad ?? undefined,
        },
        herramientaPrefill: cod ? `${cod} · ${base}` : base,
      })
      setForm(FORMULARIO_FICHA_VACIO)
      setErrores({})
    },
    onError: (e: Error) => Alert.alert('No se pudo guardar', e.message),
  })

  function alGuardar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido || !vendedorId) return
    guardar.mutate()
  }

  function alGuardarYCotizar() {
    if (guardar.isPending || cotizar.isPending) return
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido || !vendedorId) return
    cotizar.mutate()
  }

  // Precarga la ficha desde una cotización anterior (el cliente ya está elegido):
  // completa lo que entra en el molde, el resto queda editable.
  function aplicarAntecedente(a: Antecedente) {
    const desc = (a.descripcion ?? '').trim()
    const tipo = inferirTipo(desc)
    const medidas = { ...MEDIDAS_FORM_VACIO, ...medidasDeDescripcion(desc, tipo) }
    setForm((f) => ({
      ...f,
      tipo_herramienta: tipo,
      tipo_otros: tipo === 'otros' ? desc.slice(0, 60) : f.tipo_otros,
      descripcion: desc,
      medidas,
      medidas_otras: '',
      codigo_herramienta: a.cod_wt ?? a.cod_producto_cliente ?? f.codigo_herramienta,
      plano_numero: a.cod_wt ?? f.plano_numero,
    }))
  }

  const camposMedida = CAMPOS_MEDIDA_POR_TIPO[form.tipo_herramienta]

  return (
    <Pantalla>
      <Encabezado />
      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />
        <TituloPanel>CARGAR DATOS TÉCNICOS:</TituloPanel>

        <SelectorClienteMovil
          form={form}
          error={errores.cliente_nombre}
          alElegir={(c) => setForm((f) => ({ ...f, cliente: c }))}
          alCambiarCampo={set}
        />

        <AntecedentesInline form={form} onAplicar={aplicarAntecedente} />

        <Campo
          etiqueta="DESCRIPCIÓN"
          value={form.descripcion}
          onChangeText={(t) => set('descripcion', t)}
          placeholder="Qué es la herramienta (lo precarga un antecedente)"
          autoCorrect={false}
          multiline
          multilineaFina
        />

        <Desplegable<TipoHerramientaVenta>
          etiqueta="TIPO DE HERRAMIENTA"
          valor={form.tipo_herramienta}
          items={TIPOS_HERRAMIENTA_VENTA}
          alCambiar={(v) => set('tipo_herramienta', v)}
        />

        {form.tipo_herramienta === 'otros' ? (
          <Campo
            etiqueta="¿QUÉ HERRAMIENTA ES?"
            value={form.tipo_otros}
            onChangeText={(t) => set('tipo_otros', t)}
            placeholder="Escribí el tipo"
            error={errores.tipo_otros}
          />
        ) : null}

        <Text style={estilos.subtitulo}>MEDIDAS</Text>
        {camposMedida.map((clave) => (
          <Campo
            key={clave}
            etiqueta={etiquetaMedida(clave)}
            value={form.medidas[clave]}
            onChangeText={(t) => setForm((f) => ({ ...f, medidas: { ...f.medidas, [clave]: t } }))}
            keyboardType="numeric"
            placeholder="0"
          />
        ))}
        <Campo
          etiqueta={camposMedida.length > 0 ? 'OTRAS MEDIDAS' : 'MEDIDAS'}
          value={form.medidas_otras}
          onChangeText={(t) => set('medidas_otras', t)}
          placeholder="A mano"
        />

        <CampoConSugerencias
          etiqueta="CÓDIGO DE LA HERRAMIENTA"
          valor={form.codigo_herramienta}
          campo="codigo_herramienta"
          alCambiar={(v) => set('codigo_herramienta', v)}
        />
        <CampoConSugerencias
          etiqueta="APLICACIÓN"
          valor={form.aplicacion}
          campo="aplicacion"
          alCambiar={(v) => set('aplicacion', v)}
        />
        <CampoConSugerencias
          etiqueta="MÁQUINA"
          valor={form.maquina}
          campo="maquina"
          alCambiar={(v) => set('maquina', v)}
        />
        <Campo
          etiqueta="N° DE PLANO"
          value={form.plano_numero}
          onChangeText={(t) => set('plano_numero', t)}
          placeholder="El número de plano de AutoCAD"
          autoCorrect={false}
        />

        <View style={{ height: espaciado.base }} />
        <BotonPrincipal
          titulo="GUARDAR FICHA"
          alTocar={alGuardar}
          cargando={guardar.isPending}
          deshabilitado={!vendedorId || cotizar.isPending}
        />
        <View style={{ height: espaciado.xs }} />
        <BotonSecundario
          titulo="🧮 GUARDAR Y COTIZAR"
          alTocar={alGuardarYCotizar}
          cargando={cotizar.isPending}
          deshabilitado={!vendedorId || guardar.isPending}
        />
      </Panel>
    </Pantalla>
  )
}

function etiquetaMedida(clave: CampoMedida): string {
  const meta = CAMPOS_MEDIDA.find((c) => c.clave === clave)
  if (!meta) return clave
  return (meta.etiqueta + (meta.sufijo ? ` (${meta.sufijo})` : '')).toUpperCase()
}

/** Etiqueta compacta de un antecedente para el desplegable. */
function etiquetaAntecedente(a: Antecedente): string {
  const desc = (a.descripcion || '(sin descripción)').replace(/\s+/g, ' ').trim()
  const corta = desc.length > 60 ? desc.slice(0, 60) + '…' : desc
  const precio = a.precio_texto ? ` · ${a.precio_texto}` : ''
  const fecha = a.fecha ? ` · ${a.fecha}` : ''
  const v = a.vendido_norm === true ? ' ✓' : a.vendido_norm === false ? ' ✗' : ''
  return `${corta}${precio}${fecha}${v}`
}

/**
 * Debajo del cliente: el desplegable con sus cotizaciones anteriores (historial),
 * con filtro por herramienta y por año. Al elegir una precarga la ficha; además
 * deja editar su precio/fecha/vendido (se guarda en el historial).
 */
function AntecedentesInline({ form, onAplicar }: { form: FormularioFicha; onAplicar: (a: Antecedente) => void }) {
  const estilos = usarEstilos()
  const clienteId = form.cliente?.cliente_id ?? null
  const clienteNombre = form.cliente?.razon_social ?? (form.cliente_nombre.trim() || null)
  const hayCliente = !!clienteId || !!clienteNombre
  const [selId, setSelId] = useState('')
  const [filtroTipo, setFiltroTipo] = useState('')
  const [filtroAnio, setFiltroAnio] = useState('')

  const { data: lista } = useQuery({
    queryKey: ['antecedentes-inline', clienteId ?? clienteNombre ?? ''],
    queryFn: () => antecedentesDeCliente({ clienteId, clienteNombre }),
    enabled: hayCliente,
    staleTime: 60_000,
  })

  useEffect(() => {
    setSelId('')
    setFiltroTipo('')
    setFiltroAnio('')
  }, [clienteId, clienteNombre])

  if (!hayCliente) return null
  const antecedentes = lista ?? []
  if (antecedentes.length === 0) {
    return <Text style={estilos.sinAntec}>Este cliente no tiene cotizaciones anteriores cargadas.</Text>
  }

  const conMeta = antecedentes.map((a) => ({
    a,
    tipo: inferirTipo(a.descripcion ?? ''),
    anio: a.fecha ? a.fecha.slice(0, 4) : '',
  }))
  const tiposPresentes = Array.from(new Set(conMeta.map((x) => x.tipo)))
  const anios = Array.from(new Set(conMeta.map((x) => x.anio).filter(Boolean))).sort().reverse()
  const filtrados = conMeta.filter(
    (x) => (!filtroTipo || x.tipo === filtroTipo) && (!filtroAnio || x.anio === filtroAnio),
  )
  const sel = antecedentes.find((a) => a.id === selId) ?? null

  const itemsTipo = [
    { valor: '', etiqueta: 'Todas' },
    ...tiposPresentes.map((t) => ({ valor: t as string, etiqueta: etiquetaTipoHerramienta(t, null) })),
  ]
  const itemsAnio = [{ valor: '', etiqueta: 'Todos' }, ...anios.map((y) => ({ valor: y, etiqueta: y }))]
  const itemsAntec = [
    { valor: '', etiqueta: `— Traer de una cotización anterior (${filtrados.length}) —` },
    ...filtrados.map(({ a }) => ({ valor: a.id, etiqueta: etiquetaAntecedente(a) })),
  ]

  return (
    <View style={estilos.antecBloque}>
      <Text style={estilos.subtitulo}>COTIZACIONES ANTERIORES DE ESTE CLIENTE</Text>
      <View style={estilos.filaFiltros}>
        <View style={{ flex: 1 }}>
          <Desplegable<string>
            etiqueta="HERRAMIENTA"
            valor={filtroTipo}
            items={itemsTipo}
            alCambiar={(v) => {
              setFiltroTipo(v)
              setSelId('')
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Desplegable<string>
            etiqueta="AÑO"
            valor={filtroAnio}
            items={itemsAnio}
            alCambiar={(v) => {
              setFiltroAnio(v)
              setSelId('')
            }}
          />
        </View>
      </View>
      <Desplegable<string>
        etiqueta="TRAER DE UNA ANTERIOR"
        valor={selId}
        items={itemsAntec}
        buscable
        alCambiar={(v) => {
          setSelId(v)
          const a = antecedentes.find((x) => x.id === v)
          if (a) onAplicar(a)
        }}
      />
      {sel ? <AntecedenteEditable a={sel} /> : null}
    </View>
  )
}

/** Precio / fecha / vendido de la cotización anterior, editables (se guardan en el historial). */
function AntecedenteEditable({ a }: { a: Antecedente }) {
  const estilos = usarEstilos()
  const [precio, setPrecio] = useState(a.precio_texto ?? '')
  const [fecha, setFecha] = useState(a.fecha ?? '')
  const [vendido, setVendido] = useState<string>(
    a.vendido_norm === true ? 'si' : a.vendido_norm === false ? 'no' : '',
  )
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    setPrecio(a.precio_texto ?? '')
    setFecha(a.fecha ?? '')
    setVendido(a.vendido_norm === true ? 'si' : a.vendido_norm === false ? 'no' : '')
  }, [a.id])

  async function guardar() {
    setGuardando(true)
    try {
      await actualizarAntecedente(a.id, {
        precio_texto: precio.trim() === '' ? null : precio.trim(),
        fecha: fecha.trim() === '' ? null : fecha.trim(),
        vendido: vendido === '' ? null : vendido,
        vendido_norm: vendido === 'si' ? true : vendido === 'no' ? false : null,
      })
      Alert.alert('Guardado', 'Se actualizó en el historial.')
    } catch (e) {
      Alert.alert('No se pudo', (e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <View style={estilos.antecEditable}>
      {a.observaciones ? <Text style={estilos.antecObs}>{a.observaciones}</Text> : null}
      <Campo etiqueta="PRECIO" value={precio} onChangeText={setPrecio} autoCorrect={false} />
      <Campo
        etiqueta="FECHA"
        value={fecha}
        onChangeText={setFecha}
        placeholder="AAAA-MM-DD"
        autoCorrect={false}
      />
      <Desplegable<string>
        etiqueta="¿VENDIDO?"
        valor={vendido}
        items={[
          { valor: '', etiqueta: '—' },
          { valor: 'si', etiqueta: 'Sí' },
          { valor: 'no', etiqueta: 'No' },
        ]}
        alCambiar={setVendido}
      />
      <BotonSecundario titulo="Guardar en historial" alTocar={guardar} cargando={guardando} />
    </View>
  )
}

/** Buscar el cliente en el padrón, o cargarlo a mano si no está. */
function SelectorClienteMovil({
  form,
  error,
  alElegir,
  alCambiarCampo,
}: {
  form: FormularioFicha
  error?: string
  alElegir: (c: ClienteBuscado | null) => void
  alCambiarCampo: <K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) => void
}) {
  const estilos = usarEstilos()
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState<ClienteBuscado[]>([])
  const [aMano, setAMano] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (form.cliente || texto.trim().length < 2) {
      setResultados([])
      return
    }
    if (temporizador.current) clearTimeout(temporizador.current)
    temporizador.current = setTimeout(() => {
      void buscarClientes(texto).then(setResultados).catch(() => setResultados([]))
    }, 300)
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current)
    }
  }, [texto, form.cliente])

  if (form.cliente) {
    const c = form.cliente
    return (
      <View style={estilos.clienteElegido}>
        <Text style={estilos.clienteNombre}>
          {c.razon_social}
          {c.codigo ? ` · #${c.codigo}` : ''}
          {c.cuit ? ` · ${c.cuit}` : ''}
        </Text>
        <BotonSecundario titulo="Cambiar" alTocar={() => alElegir(null)} />
      </View>
    )
  }

  return (
    <View>
      <Campo
        etiqueta="CLIENTE"
        value={texto}
        onChangeText={setTexto}
        placeholder="Código, razón social o CUIT"
        autoCorrect={false}
        error={error}
      />
      {resultados.slice(0, 8).map((c) => (
        <Pressable
          key={c.cliente_id}
          style={estilos.sugerencia}
          onPress={() => {
            alElegir(c)
            setTexto('')
            setResultados([])
          }}
        >
          <Text style={estilos.sugerenciaNombre}>{c.razon_social}</Text>
          <Text style={estilos.sugerenciaMeta}>
            {c.codigo ? `#${c.codigo}` : ''}
            {c.cuit ? `  ${c.cuit}` : ''}
          </Text>
        </Pressable>
      ))}

      <Pressable onPress={() => setAMano((v) => !v)}>
        <Text style={estilos.enlace}>{aMano ? '− Ocultar' : 'No está en el padrón — cargarlo a mano'}</Text>
      </Pressable>
      {aMano ? (
        <>
          <Campo
            etiqueta="NOMBRE / RAZÓN SOCIAL"
            value={form.cliente_nombre}
            onChangeText={(t) => alCambiarCampo('cliente_nombre', t)}
          />
          <Campo
            etiqueta="CÓDIGO"
            value={form.cliente_codigo}
            onChangeText={(t) => alCambiarCampo('cliente_codigo', t)}
          />
          <Campo
            etiqueta="CUIT / DNI"
            value={form.cliente_cuit}
            onChangeText={(t) => alCambiarCampo('cliente_cuit', t)}
          />
        </>
      ) : null}
    </View>
  )
}

/** Campo con sugerencias tappables (lo ya cargado), la versión celular del Tab. */
function CampoConSugerencias({
  etiqueta,
  valor,
  campo,
  alCambiar,
}: {
  etiqueta: string
  valor: string
  campo: 'aplicacion' | 'maquina' | 'codigo_herramienta'
  alCambiar: (v: string) => void
}) {
  const estilos = usarEstilos()
  const [sugerencias, setSugerencias] = useState<string[]>([])
  const [foco, setFoco] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!foco) return
    if (temporizador.current) clearTimeout(temporizador.current)
    temporizador.current = setTimeout(() => {
      void sugerenciasFicha(campo, valor).then(setSugerencias).catch(() => setSugerencias([]))
    }, 250)
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current)
    }
  }, [valor, foco, campo])

  const visibles = sugerencias.filter((s) => s.toLowerCase() !== valor.trim().toLowerCase()).slice(0, 6)

  return (
    <View>
      <Campo
        etiqueta={etiqueta}
        value={valor}
        onChangeText={alCambiar}
        onFocus={() => setFoco(true)}
        onBlur={() => setTimeout(() => setFoco(false), 150)}
        autoCorrect={false}
      />
      {foco && visibles.length > 0 ? (
        <View style={estilos.chips}>
          {visibles.map((s) => (
            <Pressable key={s} style={estilos.chip} onPress={() => alCambiar(s)}>
              <Text style={estilos.chipTexto}>{s}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.sm, paddingBottom: espaciado.xl },
  subtitulo: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tintaSuave,
    marginTop: espaciado.sm,
  },
  clienteElegido: {
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.sm,
    gap: espaciado.xs,
    backgroundColor: t.colores.panelClaro,
  },
  clienteNombre: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  sugerencia: {
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    paddingVertical: espaciado.xs,
    paddingHorizontal: espaciado.sm,
    marginBottom: espaciado.xs,
    backgroundColor: t.colores.panelClaro,
  },
  sugerenciaNombre: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  sugerenciaMeta: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue },
  enlace: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
    marginVertical: espaciado.xs,
  },
  antecBloque: {
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.sm,
    gap: espaciado.xs,
    backgroundColor: t.colores.panelClaro,
  },
  filaFiltros: { flexDirection: 'row', gap: espaciado.xs },
  sinAntec: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaTenue,
  },
  antecEditable: {
    borderTopWidth: 1,
    borderTopColor: t.colores.borde,
    marginTop: espaciado.xs,
    paddingTop: espaciado.xs,
    gap: espaciado.xs,
  },
  antecObs: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: espaciado.xs, marginBottom: espaciado.xs },
  chip: {
    borderWidth: 1,
    borderColor: t.colores.borde,
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: espaciado.sm,
    backgroundColor: t.colores.campo,
  },
  chipTexto: { fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.xs, color: t.colores.tinta },
}))
