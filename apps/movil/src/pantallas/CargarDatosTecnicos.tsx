import { FORMULARIO_FICHA_VACIO, espaciado, radios, validarFicha, type FormularioFicha } from '@woodtools/compartido'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { BotonPrincipal, BotonSecundario } from '../componentes/Botones'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema } from '../nucleo/tema'
import { usarSesion } from '../nucleo/sesion'
import { crearFicha } from '../servicios/fichasTecnicas'
import type { Antecedente } from '../servicios/antecedentes'
import {
  CamposFicha,
  aplicarAntecedenteAForm,
  construirPrefillItem,
  reiniciarMismaCliente,
  type ItemPrefill,
  type PrecioPrefill,
} from './ventasFichaCampos'

/**
 * "CARGAR DATOS TÉCNICOS" (módulo Ventas, versión celular).
 *
 * La ficha de una herramienta: cliente, descripción, tipo, medidas, código,
 * aplicación y máquina. Debajo del cliente aparece el desplegable de sus
 * cotizaciones anteriores (historial): al elegir una, precarga la ficha.
 *
 * Se puede "Guardar ficha" (sola), "➕ Agregar otra herramienta" (guarda ésta,
 * conserva el cliente y deja el form listo para la siguiente, acumulándolas en
 * una cola) o "Guardar y cotizar" (abre el cotizador con TODAS como ítems). El
 * plano no se arma del celular.
 */
export function PantallaCargarDatosTecnicos({ navigation }: PropsPantalla<'CargarDatosTecnicos'>) {
  const estilos = usarEstilos()
  const qc = useQueryClient()
  const vendedorId = usarSesion((s) => s.perfil?.id)
  const [form, setForm] = useState<FormularioFicha>(FORMULARIO_FICHA_VACIO)
  const [errores, setErrores] = useState<Partial<Record<string, string>>>({})
  // Feature A: las herramientas ya guardadas, en espera de cotizarse juntas.
  const [cola, setCola] = useState<{ fichaId: string; item: ItemPrefill }[]>([])
  // Feature E: el precio del antecedente aplicado (para precargar el unitario).
  const [precio, setPrecio] = useState<PrecioPrefill | null>(null)

  const hayCola = cola.length > 0

  function set<K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) {
    setForm((f) => ({ ...f, [clave]: valor }))
  }

  function limpiarTodo() {
    setForm(FORMULARIO_FICHA_VACIO)
    setErrores({})
    setCola([])
    setPrecio(null)
  }

  function aplicarAntecedente(a: Antecedente) {
    setForm((f) => {
      const r = aplicarAntecedenteAForm(a, f)
      setPrecio(r.precio)
      return r.form
    })
  }

  // Los datos del cliente del form, para precargarlo en el cotizador.
  function clientePrefillActual() {
    return {
      clienteId: form.cliente?.cliente_id ?? null,
      senores: (form.cliente?.razon_social ?? form.cliente_nombre).trim(),
      cuit: form.cliente?.cuit ?? (form.cliente_cuit.trim() || undefined),
      domicilio: form.cliente?.direccion ?? undefined,
      localidad: form.cliente?.localidad ?? undefined,
    }
  }

  // "Guardar ficha" sola: guarda y limpia todo.
  const soloGuardar = useMutation({
    mutationFn: () => crearFicha(form, vendedorId as string),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fichas'] })
      Alert.alert('Guardada', 'La ficha técnica se cargó.')
      limpiarTodo()
    },
    onError: (e: Error) => Alert.alert('No se pudo guardar', e.message),
  })

  // "➕ Agregar otra herramienta": guarda ésta, la suma a la cola y deja el form
  // listo para la siguiente (mismo cliente, que queda fijo mientras haya cola).
  const agregarOtra = useMutation({
    mutationFn: () => crearFicha(form, vendedorId as string),
    onSuccess: (ficha) => {
      void qc.invalidateQueries({ queryKey: ['fichas'] })
      setCola((c) => [...c, { fichaId: ficha.id, item: construirPrefillItem(form, precio) }])
      setForm((f) => reiniciarMismaCliente(f))
      setPrecio(null)
      setErrores({})
    },
    onError: (e: Error) => Alert.alert('No se pudo guardar', e.message),
  })

  // "Guardar y cotizar": guarda ésta y abre el cotizador con TODAS (cola + ésta).
  const cotizar = useMutation({
    mutationFn: () => crearFicha(form, vendedorId as string),
    onSuccess: (ficha) => {
      void qc.invalidateQueries({ queryKey: ['fichas'] })
      const herramientasPrefill = [...cola.map((x) => x.item), construirPrefillItem(form, precio)]
      const fichaIds = [...cola.map((x) => x.fichaId), ficha.id]
      navigation.navigate('Cotizacion', {
        fichaIds,
        clientePrefill: clientePrefillActual(),
        herramientasPrefill,
      })
      limpiarTodo()
    },
    onError: (e: Error) => Alert.alert('No se pudo guardar', e.message),
  })

  const bloqueado = !vendedorId
  const algoEnMarcha = soloGuardar.isPending || agregarOtra.isPending || cotizar.isPending

  function conValidacion(accion: () => void) {
    if (algoEnMarcha) return
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido || !vendedorId) return
    accion()
  }

  return (
    <Pantalla>
      <Encabezado />
      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />
        <TituloPanel>CARGAR DATOS TÉCNICOS:</TituloPanel>

        {hayCola ? <ColaHerramientas cola={cola} /> : null}

        <CamposFicha
          form={form}
          set={set}
          setForm={setForm}
          errores={errores}
          clienteBloqueado={hayCola}
          onAplicarAntecedente={aplicarAntecedente}
        />

        <View style={{ height: espaciado.base }} />
        <BotonPrincipal
          titulo="GUARDAR FICHA"
          alTocar={() => conValidacion(() => soloGuardar.mutate())}
          cargando={soloGuardar.isPending}
          deshabilitado={bloqueado || agregarOtra.isPending || cotizar.isPending}
        />
        <View style={{ height: espaciado.xs }} />
        <BotonSecundario
          titulo="➕ AGREGAR OTRA HERRAMIENTA"
          alTocar={() => conValidacion(() => agregarOtra.mutate())}
          cargando={agregarOtra.isPending}
          deshabilitado={bloqueado || soloGuardar.isPending || cotizar.isPending}
        />
        <View style={{ height: espaciado.xs }} />
        <BotonSecundario
          titulo={hayCola ? `🧮 GUARDAR Y COTIZAR (${cola.length + 1})` : '🧮 GUARDAR Y COTIZAR'}
          alTocar={() => conValidacion(() => cotizar.mutate())}
          cargando={cotizar.isPending}
          deshabilitado={bloqueado || soloGuardar.isPending || agregarOtra.isPending}
        />
      </Panel>
    </Pantalla>
  )
}

/** La cola de herramientas ya guardadas que se van a cotizar juntas (feature A). */
function ColaHerramientas({ cola }: { cola: { fichaId: string; item: ItemPrefill }[] }) {
  const estilos = usarEstilos()
  return (
    <View style={estilos.colaBloque}>
      <Text style={estilos.colaTitulo}>HERRAMIENTAS A COTIZAR JUNTAS ({cola.length})</Text>
      {cola.map((x, i) => (
        <View key={x.fichaId} style={estilos.colaFila}>
          <Text style={estilos.colaTexto} numberOfLines={2}>
            {i + 1}. {x.item.texto}
            {x.item.unit ? `  ·  ${x.item.moneda ?? '$'} ${x.item.unit}` : ''}
          </Text>
        </View>
      ))}
      <Text style={estilos.colaNota}>La que estás cargando se suma al cotizar.</Text>
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.sm, paddingBottom: espaciado.xl },
  colaBloque: {
    borderWidth: 2,
    borderColor: t.colores.tinta,
    borderRadius: radios.sm,
    padding: espaciado.sm,
    gap: espaciado.xs,
    backgroundColor: t.colores.campo,
  },
  colaTitulo: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tinta,
  },
  colaFila: { flexDirection: 'row', alignItems: 'center', gap: espaciado.xs },
  colaTexto: { flex: 1, fontFamily: t.tipografia.familia.cuerpo, fontSize: t.tipografia.tamano.xs, color: t.colores.tinta },
  colaNota: { fontFamily: t.tipografia.familia.liviana, fontSize: t.tipografia.tamano.micro, color: t.colores.tintaTenue },
}))
