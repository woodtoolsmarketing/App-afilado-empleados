import {
  CAMPOS_MEDIDA,
  CAMPOS_MEDIDA_POR_TIPO,
  FORMULARIO_FICHA_VACIO,
  TIPOS_HERRAMIENTA_VENTA,
  espaciado,
  radios,
  validarFicha,
  type CampoMedida,
  type ClienteBuscado,
  type FormularioFicha,
  type TipoHerramientaVenta,
} from '@woodtools/compartido'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { BotonPrincipal, BotonSecundario } from '../componentes/Botones'
import { Aviso } from '../componentes/Estado'
import { Campo, Desplegable } from '../componentes/Formulario'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema } from '../nucleo/tema'
import { usarSesion } from '../nucleo/sesion'
import { buscarClientes } from '../servicios/clientes'
import { crearFicha, sugerenciasFicha } from '../servicios/fichasTecnicas'

/**
 * "CARGAR DATOS TÉCNICOS" (módulo Ventas, versión celular).
 *
 * La ficha de una herramienta: cliente (del padrón o a mano), tipo, medidas
 * según el tipo, código, aplicación y máquina. El plano de AutoCAD no se arma
 * desde el celular; en esta pantalla no aparece.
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

  function alGuardar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido || !vendedorId) return
    guardar.mutate()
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
          deshabilitado={!vendedorId}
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
