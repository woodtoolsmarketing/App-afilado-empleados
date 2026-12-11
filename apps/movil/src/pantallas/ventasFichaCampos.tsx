import {
  CAMPOS_MEDIDA,
  CAMPOS_MEDIDA_POR_TIPO,
  FORMULARIO_FICHA_VACIO,
  MEDIDAS_FORM_VACIO,
  TIPOS_HERRAMIENTA_VENTA,
  espaciado,
  etiquetaTipoHerramienta,
  formularioDesdeFicha,
  inferirTipo,
  medidasDeDescripcion,
  payloadFichaDesdeFormulario,
  radios,
  resumenMedidas,
  validarFicha,
  type CampoMedida,
  type ClienteBuscado,
  type FichaTecnica,
  type FormularioFicha,
  type TipoHerramientaVenta,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native'

import { BotonPrincipal, BotonSecundario } from '../componentes/Botones'
import { Campo, Desplegable } from '../componentes/Formulario'
import { hojaDeTema } from '../nucleo/tema'
import { buscarClientes } from '../servicios/clientes'
import { actualizarFicha, crearFicha, obtenerFicha, sugerenciasFicha } from '../servicios/fichasTecnicas'
import { actualizarAntecedente, antecedentesDeCliente, type Antecedente } from '../servicios/antecedentes'

/**
 * Módulo de Ventas (celular): el formulario de la ficha técnica extraído para
 * poder reusarlo en dos lados —la pantalla "Cargar datos técnicos" y un panel
 * superpuesto dentro de la Cotización (agregar/editar una herramienta sin salir
 * del cotizador, que si se navega afuera recarga el WebView y pierde lo tipeado)—.
 *
 * Espejo de apps/escritorio/src/paginas/fichaCampos.tsx.
 */

/** Un ítem para precargar en el cotizador: la descripción y, si se sabe, el precio. */
export interface ItemPrefill {
  texto: string
  unit?: string
  moneda?: string
}

/** El precio al que se cotizó antes (de un antecedente), para precargar el unitario. */
export interface PrecioPrefill {
  unit: string
  moneda: string
}

/** Normaliza la moneda de un antecedente al valor que entiende el cotizador. */
export function normalizarMoneda(m: string | null | undefined): string {
  // u$s / usd / dólar (con o sin tilde) → dólares; cualquier otra cosa → pesos.
  return m && /u\$s|usd|d[oó]l/i.test(m) ? 'u$s' : '$'
}

/** El texto del ítem del cotizador a partir de la ficha (código · herramienta/medidas). */
export function textoItemDesdeForm(form: FormularioFicha): string {
  const payload = payloadFichaDesdeFormulario(form)
  const herr = etiquetaTipoHerramienta(payload.tipo_herramienta, payload.tipo_otros)
  const resumen = resumenMedidas(payload.medidas)
  const base = payload.descripcion?.trim() || (resumen ? `${herr} ${resumen}` : herr)
  const cod = payload.codigo_herramienta?.trim()
  return cod ? `${cod} · ${base}` : base
}

/** El ítem para el cotizador desde la ficha, con el precio si viene de un antecedente. */
export function construirPrefillItem(form: FormularioFicha, precio?: PrecioPrefill | null): ItemPrefill {
  const texto = textoItemDesdeForm(form)
  if (precio && precio.unit) return { texto, unit: precio.unit, moneda: precio.moneda }
  return { texto }
}

/** El ítem para el cotizador directamente desde un antecedente (con su precio). */
export function itemDesdeAntecedente(a: Antecedente): ItemPrefill {
  const desc = (a.descripcion || '').replace(/\s+/g, ' ').trim()
  const cod = (a.cod_wt ?? a.cod_producto_cliente ?? '').trim()
  const texto = cod ? `${cod} · ${desc}` : desc
  if (a.precio_monto != null) {
    return { texto, unit: String(a.precio_monto), moneda: normalizarMoneda(a.precio_moneda) }
  }
  return { texto }
}

/**
 * Precarga la ficha desde una cotización anterior (el cliente ya está elegido):
 * completa lo que entra en el molde; el resto queda editable. Devuelve además el
 * precio de entonces (si lo había), para precargar el unitario del cotizador.
 */
export function aplicarAntecedenteAForm(
  a: Antecedente,
  f: FormularioFicha,
): { form: FormularioFicha; precio: PrecioPrefill | null } {
  const desc = (a.descripcion ?? '').trim()
  const tipo = inferirTipo(desc)
  const medidas = { ...MEDIDAS_FORM_VACIO, ...medidasDeDescripcion(desc, tipo) }
  const form: FormularioFicha = {
    ...f,
    tipo_herramienta: tipo,
    tipo_otros: tipo === 'otros' ? desc.slice(0, 60) : f.tipo_otros,
    descripcion: desc,
    medidas,
    medidas_otras: '',
    codigo_herramienta: a.cod_wt ?? a.cod_producto_cliente ?? f.codigo_herramienta,
    plano_numero: a.cod_wt ?? f.plano_numero,
  }
  const precio: PrecioPrefill | null =
    a.precio_monto != null ? { unit: String(a.precio_monto), moneda: normalizarMoneda(a.precio_moneda) } : null
  return { form, precio }
}

/** El cliente que arranca "fijo" en un panel superpuesto (viene de la cotización). */
export interface ClienteSeed {
  clienteId?: string | null
  senores?: string
  cuit?: string
  domicilio?: string
  localidad?: string
}

/**
 * Arma un `ClienteBuscado` mínimo desde lo que se sabe del cliente de la
 * cotización, para dejarlo elegido (y bloqueado) sin volver a buscarlo. Devuelve
 * null si no hay enlace al padrón (ahí se usan los campos a mano).
 */
export function clienteFijoDesde(seed?: ClienteSeed | null): ClienteBuscado | null {
  if (!seed || !seed.clienteId) return null
  return {
    cliente_id: seed.clienteId,
    codigo: '',
    razon_social: seed.senores ?? '',
    nombre_fantasia: null,
    cuit: seed.cuit ?? null,
    contacto_nombre: null,
    telefono: null,
    email: null,
    provisorio: false,
    con_alerta: false,
    vendedor_id: null,
    direccion_id: null,
    direccion: seed.domicilio ?? null,
    codigo_postal: null,
    lat: null,
    lng: null,
    localidad: seed.localidad ?? null,
    provincia: null,
    zona: null,
  } as unknown as ClienteBuscado
}

/** Deja el form en blanco pero conservando el cliente (para cargar otra herramienta). */
export function reiniciarMismaCliente(f: FormularioFicha): FormularioFicha {
  return {
    ...FORMULARIO_FICHA_VACIO,
    cliente: f.cliente,
    cliente_nombre: f.cliente_nombre,
    cliente_codigo: f.cliente_codigo,
    cliente_cuit: f.cliente_cuit,
  }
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
 * El cuerpo del formulario de la ficha (cliente → plano), sin botones. Lo usan
 * tanto la pantalla como el panel superpuesto. `clienteBloqueado` deja el cliente
 * fijo (todas las herramientas de una cotización son del mismo cliente).
 */
export function CamposFicha({
  form,
  set,
  setForm,
  errores,
  clienteBloqueado,
  onAplicarAntecedente,
}: {
  form: FormularioFicha
  set: <K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) => void
  setForm: (actualizar: (f: FormularioFicha) => FormularioFicha) => void
  errores: Partial<Record<string, string>>
  clienteBloqueado?: boolean
  onAplicarAntecedente: (a: Antecedente) => void
}) {
  const estilos = usarEstilos()
  const camposMedida = CAMPOS_MEDIDA_POR_TIPO[form.tipo_herramienta]

  return (
    <View style={{ gap: espaciado.sm }}>
      <SelectorClienteMovil
        form={form}
        error={errores.cliente_nombre}
        bloqueado={clienteBloqueado}
        alElegir={(c) => setForm((f) => ({ ...f, cliente: c }))}
        alCambiarCampo={set}
      />

      <AntecedentesInline form={form} onAplicar={onAplicarAntecedente} />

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
    </View>
  )
}

/**
 * El formulario de la ficha en un panel superpuesto (Modal), para agregar una
 * herramienta nueva o editar la ficha SIN salir de la Cotización. Al guardar
 * avisa con el id y el ítem para el cotizador. El cliente queda fijo.
 */
export function FichaEnModal({
  vendedorId,
  modo,
  fichaId,
  clienteSeed,
  onGuardada,
  onCerrar,
}: {
  vendedorId: string | undefined
  modo: 'nueva' | 'editar'
  fichaId?: string | null
  clienteSeed?: ClienteSeed | null
  onGuardada: (fichaId: string, item: ItemPrefill, modo: 'nueva' | 'editar') => void
  onCerrar: () => void
}) {
  const estilos = usarEstilos()
  const qc = useQueryClient()
  const [form, setForm] = useState<FormularioFicha>(() => sembrarForm('nueva', null, clienteSeed))
  const [precio, setPrecio] = useState<PrecioPrefill | null>(null)
  const [errores, setErrores] = useState<Partial<Record<string, string>>>({})
  const sembrado = useRef(false)

  const { data: ficha, isLoading } = useQuery({
    queryKey: ['ficha', fichaId],
    queryFn: () => obtenerFicha(fichaId as string),
    enabled: modo === 'editar' && !!fichaId,
  })

  // En editar, apenas llega la ficha se siembra el form (una sola vez).
  useEffect(() => {
    if (modo === 'editar' && ficha && !sembrado.current) {
      sembrado.current = true
      setForm(sembrarForm('editar', ficha, null))
    }
  }, [modo, ficha])

  function set<K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) {
    setForm((f) => ({ ...f, [clave]: valor }))
  }

  function aplicarAntecedente(a: Antecedente) {
    setForm((f) => {
      const r = aplicarAntecedenteAForm(a, f)
      setPrecio(r.precio)
      return r.form
    })
  }

  const guardar = useMutation({
    mutationFn: async () => {
      if (modo === 'editar') {
        await actualizarFicha(fichaId as string, form)
        return fichaId as string
      }
      const creada = await crearFicha(form, vendedorId as string)
      return creada.id
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['fichas'] })
      void qc.invalidateQueries({ queryKey: ['ficha', id] })
      onGuardada(id, construirPrefillItem(form, precio), modo)
    },
    onError: (e: Error) => Alert.alert('No se pudo guardar', e.message),
  })

  function alGuardar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    if (modo === 'nueva' && !vendedorId) return
    guardar.mutate()
  }

  const cargandoFicha = modo === 'editar' && isLoading

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCerrar}>
      <View style={estilos.modalFondo}>
        <View style={estilos.modalCaja}>
          <View style={estilos.modalBarra}>
            <Text style={estilos.modalTitulo}>{modo === 'editar' ? 'EDITAR FICHA' : 'AGREGAR HERRAMIENTA'}</Text>
            <Pressable onPress={onCerrar} hitSlop={10}>
              <Text style={estilos.modalCerrar}>✕</Text>
            </Pressable>
          </View>

          {cargandoFicha ? (
            <View style={estilos.modalCargando}>
              <ActivityIndicator size="large" />
            </View>
          ) : (
            <ScrollView contentContainerStyle={estilos.modalScroll} keyboardShouldPersistTaps="handled">
              <CamposFicha
                form={form}
                set={set}
                setForm={setForm}
                errores={errores}
                clienteBloqueado
                onAplicarAntecedente={aplicarAntecedente}
              />
            </ScrollView>
          )}

          <View style={estilos.modalPie}>
            <BotonPrincipal
              titulo={modo === 'editar' ? 'GUARDAR CAMBIOS' : 'GUARDAR Y AGREGAR'}
              alTocar={alGuardar}
              cargando={guardar.isPending}
              deshabilitado={cargandoFicha || (modo === 'nueva' && !vendedorId)}
            />
            <View style={{ height: espaciado.xs }} />
            <BotonSecundario titulo="Cancelar" alTocar={onCerrar} />
          </View>
        </View>
      </View>
    </Modal>
  )
}

/** Siembra el form del modal según el modo (en editar, conservando el enlace al padrón). */
function sembrarForm(
  modo: 'nueva' | 'editar',
  ficha: FichaTecnica | null,
  clienteSeed?: ClienteSeed | null,
): FormularioFicha {
  if (modo === 'editar' && ficha) {
    const base = formularioDesdeFicha(ficha)
    const cli = clienteFijoDesde({
      clienteId: ficha.cliente_id,
      senores: ficha.cliente_nombre,
      cuit: ficha.cliente_cuit ?? undefined,
    })
    return cli ? { ...base, cliente: cli } : base
  }
  const cli = clienteFijoDesde(clienteSeed)
  if (cli) return { ...FORMULARIO_FICHA_VACIO, cliente: cli }
  return {
    ...FORMULARIO_FICHA_VACIO,
    cliente_nombre: clienteSeed?.senores ?? '',
    cliente_cuit: clienteSeed?.cuit ?? '',
  }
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
  bloqueado,
  alElegir,
  alCambiarCampo,
}: {
  form: FormularioFicha
  error?: string
  bloqueado?: boolean
  alElegir: (c: ClienteBuscado | null) => void
  alCambiarCampo: <K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) => void
}) {
  const estilos = usarEstilos()
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState<ClienteBuscado[]>([])
  const [aMano, setAMano] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (bloqueado || form.cliente || texto.trim().length < 2) {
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
  }, [texto, form.cliente, bloqueado])

  // Cliente elegido del padrón: se muestra; con el candado, sin "Cambiar".
  if (form.cliente) {
    const c = form.cliente
    return (
      <View style={estilos.clienteElegido}>
        <Text style={estilos.clienteNombre}>
          {c.razon_social}
          {c.codigo ? ` · #${c.codigo}` : ''}
          {c.cuit ? ` · ${c.cuit}` : ''}
        </Text>
        {bloqueado ? null : <BotonSecundario titulo="Cambiar" alTocar={() => alElegir(null)} />}
      </View>
    )
  }

  // Cliente a mano y bloqueado (viene de la cotización): sólo se muestra.
  if (bloqueado) {
    return (
      <View style={estilos.clienteElegido}>
        <Text style={estilos.clienteNombre}>
          {form.cliente_nombre || 'Cliente de la cotización'}
          {form.cliente_cuit ? ` · ${form.cliente_cuit}` : ''}
        </Text>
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
  // Panel superpuesto (agregar/editar herramienta desde la cotización).
  modalFondo: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCaja: {
    maxHeight: '92%',
    backgroundColor: t.colores.panel,
    borderTopLeftRadius: radios.md,
    borderTopRightRadius: radios.md,
    overflow: 'hidden',
  },
  modalBarra: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: espaciado.base,
    paddingVertical: espaciado.sm,
    borderBottomWidth: 1,
    borderBottomColor: t.colores.borde,
    backgroundColor: t.colores.panelClaro,
  },
  modalTitulo: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.base, color: t.colores.tinta },
  modalCerrar: { fontFamily: t.tipografia.familia.fuerte, fontSize: t.tipografia.tamano.lg, color: t.colores.tintaSuave },
  modalScroll: { padding: espaciado.base, gap: espaciado.sm, paddingBottom: espaciado.xl },
  modalCargando: { padding: espaciado.xl, alignItems: 'center' },
  modalPie: {
    padding: espaciado.base,
    borderTopWidth: 1,
    borderTopColor: t.colores.borde,
    backgroundColor: t.colores.panelClaro,
  },
}))
