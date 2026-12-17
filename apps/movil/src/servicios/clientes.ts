import type {
  Cliente,
  ClienteBuscado,
  FormularioClienteNuevo,
  FormularioDestinoNuevo,
  ParadaCompleta,
  PrioridadParada,
  SucursalCliente,
} from '@woodtools/compartido'

import { conMensajeDeSenal } from '../nucleo/loUltimoQueSupimos'
import { supabase } from '../nucleo/supabase'
import type { DireccionResuelta } from './mapas'

/**
 * Búsqueda y alta de clientes desde la calle.
 *
 * El buscador acepta indistintamente el código o la razón social: es la misma
 * consulta, porque el vendedor a veces se acuerda del número y a veces del
 * nombre, y obligarlo a elegir de antemano sería trabajo suyo para comodidad
 * nuestra.
 */

/**
 * Cuánto se espera después de la última tecla antes de salir a buscar.
 *
 * Eran 300 ms en cada pantalla por separado. Subió a 450 y vive acá, con la
 * búsqueda, por una cuenta simple: un código de cliente son cuatro o cinco
 * dígitos, y con 300 ms el vendedor que tipea a velocidad normal dispara TRES o
 * CUATRO búsquedas para llegar al mismo cliente. Cada una es un viaje de ida y
 * vuelta por la red del celular parado en un taller, que es lo que de verdad se
 * siente lento: el servidor tarda unos 45 ms.
 *
 * No se sube más porque el que escribe el nombre sí quiere ver la lista
 * mientras escribe. Para el que sabe el código está la tecla "Listo", que busca
 * en el acto y no espera nada.
 */
export const ESPERA_TECLEO = 450

/**
 * Cuántos clientes devuelve una búsqueda.
 *
 * Se exporta porque la pantalla lo necesita para saber si la lista quedó
 * cortada y decirlo. Con tres dígitos de un código de cinco hay más de cien
 * candidatos: mostrar los primeros sin avisar es lo que hace que el vendedor
 * crea que su cliente no está cargado.
 *
 * Eran quince, y quince le quedaban cortos al que escribe una palabra del MEDIO
 * del nombre: buscando "TORRES", los cuarenta apellidos Torres se comen la
 * lista antes de llegar a CARPINTERIA TORRES. La función admite hasta 50; 25 es
 * el punto donde entra ese caso sin volver la lista una pared de scroll.
 */
export const LIMITE_CLIENTES = 25

/**
 * Lo que ya se preguntó hace un rato, para no volver a preguntarlo.
 *
 * Buscar un cliente es un viaje de ida y vuelta por la red del celular, y el
 * vendedor repite la misma búsqueda todo el tiempo sin darse cuenta: borra una
 * letra y la vuelve a escribir, vuelve al paso 1 a mirar el cliente, carga dos
 * notas seguidas al mismo taller. Cada una de esas era otro viaje.
 *
 * Un minuto de memoria alcanza para todo eso y es corto de sobra para lo que
 * puede cambiar: la ficha de un cliente no se edita mientras el vendedor está
 * parado adelante suyo. Es memoria, no base de datos: se pierde al cerrar la
 * app, y así tiene que ser.
 */
const VIDA_DEL_RECUERDO = 60_000
const recordadas = new Map<string, { cuando: number; clientes: ClienteBuscado[] }>()

/** Se olvida todo. Va después de crear un cliente: la lista quedó vieja. */
export function olvidarBusquedasDeClientes(): void {
  recordadas.clear()
}

export async function buscarClientes(
  texto: string,
  limite = LIMITE_CLIENTES,
): Promise<ClienteBuscado[]> {
  const clave = `${limite}|${texto.trim().toLowerCase()}`
  const recuerdo = recordadas.get(clave)
  if (recuerdo && Date.now() - recuerdo.cuando < VIDA_DEL_RECUERDO) return recuerdo.clientes

  const { data, error } = await supabase.rpc('buscar_clientes', {
    p_texto: texto,
    p_limite: limite,
  })

  // El vendedor busca clientes parado en un taller sin señal: el mensaje crudo
  // de la red ("Network request failed") aparece como "ningún cliente coincide"
  // en el buscador. Con esto dice que es la conexión, no que el cliente no está.
  if (error) throw conMensajeDeSenal(error)
  const clientes = (data ?? []) as ClienteBuscado[]

  // Sólo se guarda lo que salió bien: recordar un error dejaría al vendedor sin
  // poder reintentar durante un minuto, que es justo cuando quiere reintentar.
  recordadas.set(clave, { cuando: Date.now(), clientes })
  // El padrón tiene 16.496 clientes y esto vive en memoria del teléfono: se
  // corta antes de que crezca. Cien búsquedas son las de una jornada entera.
  if (recordadas.size > 100) {
    const masVieja = recordadas.keys().next().value
    if (masVieja !== undefined) recordadas.delete(masVieja)
  }
  return clientes
}

/**
 * Las direcciones de un cliente, para elegir a qué sucursal se va.
 *
 * La búsqueda (`buscar_clientes`) devuelve sólo la principal. Cuando el cliente
 * tiene lugares de entrega cargados, acá vienen todas —la principal primero— y
 * el vendedor elige a cuál apunta el destino o la nota. La RLS de `direcciones`
 * deja al vendedor ver las de cualquier cliente activo, así que no hace falta
 * una RPC: alcanza con la consulta directa.
 */
export async function direccionesDeCliente(clienteId: string): Promise<SucursalCliente[]> {
  const { data, error } = await supabase
    .from('direcciones')
    .select('id, etiqueta, direccion_formateada, codigo_postal, lat, lng, localidad, provincia, principal')
    .eq('cliente_id', clienteId)
    .order('principal', { ascending: false })
    .order('creado_en', { ascending: true })

  if (error) throw conMensajeDeSenal(error)
  return (data ?? []) as SucursalCliente[]
}

/**
 * Las direcciones de VARIOS clientes de una, para armar el rol.
 *
 * "Clientes de hoy" tilda muchos a la vez: pedir `direccionesDeCliente` por cada
 * fila serían decenas de viajes. Esto trae las de todos en una sola consulta y
 * las agrupa por cliente, con la principal primero. Sólo sirve para saber quién
 * tiene varios lugares de entrega y mostrarle el selector a ésos.
 */
export async function sucursalesDeVariosClientes(
  clienteIds: string[],
): Promise<Record<string, SucursalCliente[]>> {
  if (clienteIds.length === 0) return {}

  const { data, error } = await supabase
    .from('direcciones')
    .select(
      'id, etiqueta, direccion_formateada, codigo_postal, lat, lng, localidad, provincia, principal, cliente_id',
    )
    .in('cliente_id', clienteIds)
    .order('principal', { ascending: false })
    .order('creado_en', { ascending: true })

  if (error) throw conMensajeDeSenal(error)

  const porCliente: Record<string, SucursalCliente[]> = {}
  for (const fila of (data ?? []) as Array<SucursalCliente & { cliente_id: string }>) {
    ;(porCliente[fila.cliente_id] ??= []).push(fila)
  }
  return porCliente
}

/**
 * Geolocaliza un cliente del padrón que sólo tiene el domicilio en texto.
 *
 * Los clientes importados del Gestión traen calle, localidad y CP, pero
 * ninguna coordenada, y sin coordenadas no entran a un recorrido. Esto lo
 * resuelve desde la calle: el vendedor confirma la dirección contra las
 * sugerencias de Google y el cliente queda ubicado para siempre, no sólo para
 * la visita de hoy.
 */
export async function ubicarCliente(params: {
  clienteId: string
  direccion: DireccionResuelta
}): Promise<{ direccion_id: string; lat: number; lng: number; localidad: string | null }> {
  const { direccion } = params

  const { data, error } = await supabase.rpc('ubicar_cliente', {
    p_cliente_id: params.clienteId,
    p_direccion_formateada: direccion.direccion_formateada,
    p_lat: direccion.lat,
    p_lng: direccion.lng,
    p_codigo_postal: direccion.codigo_postal,
    p_google_place_id: direccion.google_place_id,
    p_localidad: direccion.localidad,
    p_provincia: direccion.provincia,
  })

  if (error) {
    if (error.code === '23514') throw new Error(error.message)
    throw error
  }

  /**
   * Que haya venido `data` no quiere decir que se haya guardado.
   *
   * La RPC devuelve una fila de `direcciones`. Si adentro no pudo escribir,
   * devuelve un composite NULL, y PostgREST no lo traduce a "nada": lo traduce
   * a UNA fila con todas las columnas en NULL, con `error` en null. Confiar en
   * `error` solo dejó al vendedor mirando un cartel verde mientras el cliente
   * seguía sin ubicar — y sin ubicar no entra al recorrido.
   *
   * La función ya levanta excepción en ese caso (migración 20260821192454),
   * así que esto es el segundo cerrojo: cubre cualquier vía que la esquive.
   */
  const fila = data as { id: string | null; lat: number | null; lng: number | null; localidad: string | null } | null
  if (!fila || fila.id === null || fila.lat === null || fila.lng === null) {
    throw new Error('No pudimos guardar la ubicación del cliente. Avisá a la oficina.')
  }

  /**
   * Ubicar un cliente le cambia la ficha, y el buscador la tiene guardada.
   *
   * `buscar_clientes` devuelve la dirección del cliente —`direccion_id`, lat,
   * lng y localidad salen de `direcciones`— y esto acaba de escribir justo esa
   * fila. Sin olvidar lo buscado, el vendedor ubica el cliente y si vuelve a
   * buscarlo dentro del minuto le sale otra vez la fila vieja, con la pastilla
   * roja SIN UBICAR sobre un cliente que ya está ubicado. Peor: sin
   * `direccion_id` no se lo puede agregar al recorrido.
   */
  olvidarBusquedasDeClientes()

  return { direccion_id: fila.id, lat: fila.lat, lng: fila.lng, localidad: fila.localidad }
}

/** Los datos editables de un cliente, para el formulario del mapa. */
export interface FichaClienteEditable {
  razon_social: string
  nombre_fantasia: string | null
  direccion_id: string | null
  direccion_formateada: string | null
}

/**
 * Trae los datos actuales de un cliente para editarlos desde el mapa.
 *
 * Va por RPC (SECURITY DEFINER) y no por un `select` directo porque el cliente
 * tocado en el mapa puede no ser de la cartera del vendedor, y la RLS de
 * `clientes` lo escondería. Es el mismo criterio que `buscar_clientes`.
 */
export async function fichaClienteParaEditar(clienteId: string): Promise<FichaClienteEditable | null> {
  const { data, error } = await supabase.rpc('ficha_cliente', { p_cliente_id: clienteId })
  if (error) throw error
  const filas = (data ?? []) as FichaClienteEditable[]
  return filas[0] ?? null
}

/**
 * Modifica razón social, nombre de fantasía y/o dirección de un cliente.
 *
 * El vendedor no puede hacer UPDATE de `clientes` (la RLS es sólo admin), así
 * que escribe por una función con los permisos del dueño que además deja
 * registro del cambio para el listado mensual de la oficina.
 */
export async function modificarDatosCliente(params: {
  clienteId: string
  razonSocial: string
  nombreFantasia: string | null
  direccion: string | null
}): Promise<void> {
  const { error } = await supabase.rpc('modificar_datos_cliente', {
    p_cliente_id: params.clienteId,
    p_razon_social: params.razonSocial.trim(),
    p_nombre_fantasia: params.nombreFantasia?.trim() || null,
    p_direccion: params.direccion?.trim() || null,
  })

  if (error) {
    if (['23514', '42501', 'P0002'].includes(error.code ?? '')) throw new Error(error.message)
    throw error
  }

  // Cambió la ficha: lo que el buscador tenga guardado quedó viejo.
  olvidarBusquedasDeClientes()
}

/**
 * Agrega al recorrido un cliente que ya está en el padrón.
 *
 * Sin `direccion_id` NO se corta: la parada entra SIN UBICAR, al final del
 * recorrido, y el vendedor guarda el punto cuando llega. Acá había un cartel que
 * lo mandaba a "confirmá su dirección con el buscador de Google antes de
 * agregarlo", y ese antes era el problema: el 40 % del padrón no tiene dirección
 * cargada, así que para casi la mitad de los clientes el recorrido no empezaba
 * nunca.
 */
export async function agregarDestinoExistente(params: {
  rolVisitaId: string
  cliente: ClienteBuscado
  prioridad: PrioridadParada
}): Promise<ParadaCompleta> {
  const { data, error } = await supabase.rpc('agregar_parada', {
    p_rol_visita_id: params.rolVisitaId,
    p_direccion_id: params.cliente.direccion_id ?? null,
    p_prioridad: params.prioridad,
    p_cliente_id: params.cliente.cliente_id,
  })

  // Ya no hay índice único de cliente por jornada: el mismo cliente puede entrar
  // varias veces (una por sucursal). El aviso de "¿es otra sucursal?" lo hace la
  // pantalla antes de llamar acá (ver clienteYaEnRecorrido), así que este alta
  // no rebota por duplicado.
  if (error) throw error
  return data as ParadaCompleta
}

/**
 * Crea un cliente nuevo y lo agrega al recorrido, todo en una transacción.
 *
 * El cliente nace **provisorio**, con un código automático `P-000123`. La
 * oficina después le pone el código real y completa los datos fiscales; el
 * panel de escritorio los muestra aparte para que no se traspapelen.
 */
export async function agregarDestinoClienteNuevo(params: {
  rolVisitaId: string
  form: FormularioDestinoNuevo
}): Promise<ParadaCompleta> {
  const { form } = params

  const { data, error } = await supabase.rpc('agregar_destino_cliente_nuevo', {
    p_rol_visita_id: params.rolVisitaId,
    p_razon_social: form.razon_social.trim(),
    p_direccion_formateada: form.direccion_formateada.trim(),
    p_codigo_postal: form.codigo_postal.trim(),
    p_lat: form.lat,
    p_lng: form.lng,
    p_prioridad: form.prioridad,
    p_google_place_id: form.google_place_id,
    p_localidad: form.localidad,
    p_provincia: form.provincia,
    p_telefono: form.telefono.trim() || null,
    p_contacto: form.contacto_nombre.trim() || null,
  })

  if (error) {
    // Los CHECK de la función devuelven 23514 con un mensaje ya redactado
    // para el vendedor; no hay nada que traducir.
    if (error.code === '23514') throw new Error(error.message)
    throw error
  }

  // Esta función también da de alta un cliente: lo que se buscó antes ya no lo
  // incluye. Ver `olvidarBusquedasDeClientes`.
  olvidarBusquedasDeClientes()

  return data as ParadaCompleta
}

/**
 * Alta de un cliente desde "GENERAR NUEVO CLIENTE".
 *
 * Junta todo lo que Administración necesita para darlo de alta en el sistema,
 * así no tienen que llamar al vendedor para pedirle el CUIT o la dirección.
 * Nace provisorio: existe y es buscable, pero con código automático.
 */
export async function crearClienteProvisorio(
  form: FormularioClienteNuevo,
  // Si viene `rolVisitaId`, el alta además lo mete en ese recorrido como parada:
  // es el camino de "CLIENTE NUEVO" al agregar un destino, en una sola operación.
  opciones?: { rolVisitaId?: string; prioridad?: PrioridadParada },
): Promise<Cliente> {
  // Varios teléfonos en un solo campo, separados con " / ": es como los anota
  // la oficina en la ficha de papel.
  const telefonos = form.telefonos
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' / ')

  const { data, error } = await supabase.rpc('crear_cliente_provisorio', {
    p_razon_social: form.razon_social.trim(),
    p_documento: form.documento.trim() || null,
    p_direccion_formateada: form.direccion.trim() || null,
    p_codigo_postal: form.codigo_postal.trim() || null,
    p_lat: form.lat,
    p_lng: form.lng,
    p_telefonos: telefonos || null,
    p_email: form.email.trim() || null,
    p_nombre_fantasia: form.nombre_fantasia.trim() || null,
    p_google_place_id: form.google_place_id,
    p_localidad: form.localidad,
    p_provincia: form.provincia,
    p_contacto: form.contacto_nombre.trim() || null,
    // La condición frente al IVA se sacó del formulario; la columna queda en la
    // base por si vuelve a hacer falta, pero el alta ya no la carga.
    p_condicion_iva: null,
    p_direccion_fiscal: form.direccion_fiscal.trim() || null,
    p_rol_visita_id: opciones?.rolVisitaId ?? null,
    p_prioridad: opciones?.prioridad ?? null,
  })

  if (error) {
    if (error.code === '23514') throw new Error(error.message)
    if (error.code === '23505') {
      throw new Error('Ya existe un cliente con ese código. Probá buscarlo antes de crearlo.')
    }
    throw error
  }

  // El cliente recién creado no está en nada de lo que se buscó hasta ahora, y
  // buscarlo es lo primero que se hace después de crearlo.
  olvidarBusquedasDeClientes()

  return data as Cliente
}

/** Los datos de un provisorio para precargar el formulario de edición. */
export interface FichaProvisorioEditable {
  razon_social: string
  nombre_fantasia: string | null
  documento: string | null
  email: string | null
  telefono: string | null
  contacto_nombre: string | null
  direccion_fiscal: string | null
  direccion_id: string | null
  direccion_formateada: string | null
  codigo_postal: string | null
  localidad: string | null
  provincia: string | null
  lat: number | null
  lng: number | null
  google_place_id: string | null
}

/**
 * Trae los datos de un cliente PROVISORIO para editarlos desde el recorrido.
 *
 * Va por RPC (SECURITY DEFINER): el vendedor no hace SELECT directo de
 * `clientes`. La base sólo la devuelve si el cliente sigue provisorio y lo cargó
 * este mismo vendedor; si no, vuelve vacía (y la pantalla avisa que ya no se
 * puede editar).
 */
export async function fichaProvisorioParaEditar(
  clienteId: string,
): Promise<FichaProvisorioEditable | null> {
  const { data, error } = await supabase.rpc('ficha_cliente_provisorio', {
    p_cliente_id: clienteId,
  })
  if (error) throw error
  const filas = (data ?? []) as FichaProvisorioEditable[]
  return filas[0] ?? null
}

/**
 * Convierte la ficha del provisorio en el formulario de cliente nuevo, para
 * precargarlo. Los teléfonos vuelven del texto único ("a / b") al arreglo que
 * usa el formulario.
 */
export function formularioDesdeFichaProvisorio(
  ficha: FichaProvisorioEditable,
): FormularioClienteNuevo {
  // Se parte por el MISMO separador con el que se juntan al guardar (" / "), no
  // por "/" suelto: así un teléfono que ya trae una barra ("4292-1234/68") no se
  // desdobla en dos al reabrir la edición.
  const telefonos = (ficha.telefono ?? '')
    .split(' / ')
    .map((t) => t.trim())
    .filter(Boolean)
  return {
    razon_social: ficha.razon_social ?? '',
    documento: ficha.documento ?? '',
    direccion: ficha.direccion_formateada ?? '',
    codigo_postal: ficha.codigo_postal ?? '',
    contacto_nombre: ficha.contacto_nombre ?? '',
    telefonos: telefonos.length > 0 ? telefonos : [''],
    email: ficha.email ?? '',
    nombre_fantasia: ficha.nombre_fantasia ?? '',
    direccion_fiscal: ficha.direccion_fiscal ?? '',
    lat: ficha.lat,
    lng: ficha.lng,
    google_place_id: ficha.google_place_id,
    localidad: ficha.localidad,
    provincia: ficha.provincia,
    // Si la ficha tiene dirección pero no punto en el mapa, es una dirección
    // escrita a mano: se marca así para que la edición no vuelva a exigir una
    // sugerencia de Google (y el vendedor pueda guardar sin reubicarla).
    direccion_manual: ficha.lat === null,
  }
}

/**
 * Guarda los cambios de un cliente provisorio (ficha + dirección de entrega).
 *
 * Sólo anda mientras la ficha sigue provisoria: apenas la oficina le pone el
 * código, la base rechaza la edición (42501) y la pantalla lo informa.
 */
export async function editarClienteProvisorio(
  clienteId: string,
  form: FormularioClienteNuevo,
): Promise<void> {
  const telefonos = form.telefonos
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' / ')

  const { error } = await supabase.rpc('editar_cliente_provisorio', {
    p_cliente_id: clienteId,
    p_razon_social: form.razon_social.trim(),
    p_documento: form.documento.trim() || null,
    p_direccion_formateada: form.direccion.trim() || null,
    p_codigo_postal: form.codigo_postal.trim() || null,
    p_lat: form.lat,
    p_lng: form.lng,
    p_telefonos: telefonos || null,
    p_email: form.email.trim() || null,
    p_nombre_fantasia: form.nombre_fantasia.trim() || null,
    p_google_place_id: form.google_place_id,
    p_localidad: form.localidad,
    p_provincia: form.provincia,
    p_contacto: form.contacto_nombre.trim() || null,
    p_direccion_fiscal: form.direccion_fiscal.trim() || null,
  })

  if (error) {
    if (['23514', '42501', 'P0002'].includes(error.code ?? '')) throw new Error(error.message)
    throw error
  }

  // Cambió la ficha: lo que el buscador tenga guardado quedó viejo.
  olvidarBusquedasDeClientes()
}

/**
 * Deja una dirección del cliente como la PRINCIPAL (la de entrega por defecto).
 *
 * La usa el botón "dejar como entrega por defecto" cuando el vendedor elige una
 * sucursal distinta de la principal. Sólo reordena entre las direcciones que el
 * cliente ya tiene; la base la gatea por cuenta habilitada.
 */
export async function marcarDireccionPrincipal(direccionId: string): Promise<void> {
  const { error } = await supabase.rpc('marcar_direccion_de_entrega_principal', {
    p_direccion_id: direccionId,
  })
  if (error) {
    if (['42501', 'P0002'].includes(error.code ?? '')) throw new Error(error.message)
    throw error
  }
  // Cambió cuál es la principal: lo que el buscador tenga guardado quedó viejo.
  olvidarBusquedasDeClientes()
}

/** Un cliente que podría ser el mismo que se está por crear. */
export type PosibleDuplicado = {
  codigo: string
  razon_social: string
  nombre_fantasia: string | null
  localidad: string
  provisorio: boolean
  /** 'fuerte' bloquea el alta; 'parecido' sólo avisa. */
  fuerza: 'fuerte' | 'parecido'
  motivo: string
}

/**
 * Busca clientes posiblemente repetidos ANTES de dar de alta uno nuevo.
 *
 * Server-side (RPC `clientes_posibles_duplicados`, SECURITY DEFINER): compara
 * contra TODO el padrón —incluye provisorios y clientes no habilitados que el
 * buscador del vendedor no ve—, así no se crea un duplicado contra una ficha que
 * el vendedor no puede encontrar. Criterio "coincidencia fuerte": 'fuerte' =
 * mismo CUIT/DNI, email, o teléfono + nombre parecido (bloquean); 'parecido' =
 * sólo el nombre se parece (avisa, deja crear).
 */
export async function buscarPosiblesDuplicados(
  form: FormularioClienteNuevo,
): Promise<PosibleDuplicado[]> {
  const telefonos = form.telefonos.map((t) => t.trim()).filter(Boolean)
  const { data, error } = await supabase.rpc('clientes_posibles_duplicados', {
    p_razon_social: form.razon_social.trim(),
    p_documento: form.documento.trim() || null,
    p_email: form.email.trim() || null,
    p_telefonos: telefonos.length ? telefonos : null,
  })
  if (error) throw error
  return (data ?? []) as PosibleDuplicado[]
}
