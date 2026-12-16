import { createClient } from 'jsr:@supabase/supabase-js@2'

import {
  autenticar,
  claveSecreta,
  cors,
  manejarError,
  responder,
  RespuestaError,
  URL_SUPABASE,
} from '../_compartido/comun.ts'

/**
 * Optimización del recorrido del día con Google Routes API.
 *
 * Por qué Routes API y no Directions API: Directions API pasó a "Legacy" el
 * 1/3/2025 y ya no se puede habilitar en proyectos de Google Cloud nuevos.
 *
 * Límites que condicionan el diseño:
 *  · `intermediates` acepta hasta 25 waypoints intermedios (+ origen + destino).
 *  · `optimizeWaypointOrder: true` exige que ningún intermedio sea `via`, que
 *    `routingPreference` NO sea TRAFFIC_AWARE_OPTIMAL, y que el field mask
 *    incluya `routes.optimizedIntermediateWaypointIndex` — si falta, falla.
 *
 * Cómo se combinan las prioridades con la optimización de Google:
 *  1. Las paradas de prioridad ALTA se sacan de la optimización y se clavan
 *     adelante, en el orden en que se cargaron. Es la regla del negocio: van
 *     primero aunque queden lejos.
 *  2. El resto se manda a Google para que lo ordene por tiempo real de manejo.
 *  3. Después, cada parada MEDIA se corre a la posición `prioridad_media_offset`
 *     (3 por defecto) dentro de ese resto, manteniendo el orden entre sí.
 *  4. Las BAJAS quedan donde las puso Google: puro criterio de cercanía.
 */

const RUTAS_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes'

const FIELD_MASK = [
  'routes.duration',
  'routes.distanceMeters',
  'routes.polyline.encodedPolyline',
  'routes.legs.duration',
  'routes.legs.distanceMeters',
  'routes.optimizedIntermediateWaypointIndex',
].join(',')

/** Tope duro de Google: 25 intermedios + origen + destino. */
const MAX_INTERMEDIOS = 25

interface ParadaPendiente {
  id: string
  orden: number
  prioridad: 'alta' | 'media' | 'baja'
  creado_en: string
  direcciones: { lat: number; lng: number } | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  try {
    const admin = createClient(URL_SUPABASE, claveSecreta(), {
      auth: { persistSession: false },
    })

    // Autenticar SIEMPRE primero. Chequear la configuración antes le contaría
    // a cualquiera que tenga la clave publicable qué secretos están cargados.
    const llamador = await autenticar(req, admin as never)

    const clave = Deno.env.get('GOOGLE_MAPS_SERVER_KEY')
    if (!clave) throw new RespuestaError('Falta configurar GOOGLE_MAPS_SERVER_KEY', 500)

    const { rol_visita_id, origen } = await req.json()
    if (!rol_visita_id) throw new RespuestaError('Falta rol_visita_id', 400)

    // ── Autorización: el vendedor sólo optimiza su propia jornada ────────────
    /**
     * El embed va con la FK nombrada, y el error NO se descarta.
     *
     * `roles_visita` tiene DOS claves foráneas a `perfiles` —`vendedor_id` y
     * `creado_por`— así que pedir `perfiles(...)` a secas es ambiguo y
     * PostgREST devuelve PGRST201, "Could not embed because more than one
     * relationship was found". Nunca resolvió.
     *
     * Y como el error se tiraba a la basura, `jornada` quedaba en null y la
     * función respondía 404 "No existe esa jornada": un mensaje que manda a
     * buscar el problema exactamente donde no está. La optimización de ruta no
     * funcionó JAMÁS —ni una sola de las jornadas creadas tiene `optimizado_en`,
     * incluida una de siete destinos— y nadie se enteró porque la app degrada
     * bien: ordena por cercanía y sigue andando.
     */
    const { data: jornada, error: errorJornada } = await admin
      .from('roles_visita')
      .select(
        'id, vendedor_id, origen_lat, origen_lng, perfiles!roles_visita_vendedor_id_fkey(origen_lat, origen_lng)',
      )
      .eq('id', rol_visita_id)
      .maybeSingle()

    if (errorJornada) {
      console.error('[optimizar-ruta] leyendo la jornada', errorJornada)
      throw new RespuestaError('No pudimos leer la jornada', 500)
    }
    if (!jornada) throw new RespuestaError('No existe esa jornada', 404)
    // Autorización por lista BLANCA (antes era lista negra: sólo frenaba a
    // 'vendedor'/'tester', así que un rol nuevo como 'vendedor_interno' podía
    // optimizar la jornada de CUALQUIER vendedor). Una jornada ajena la toca
    // sólo la oficina; la propia, cualquiera.
    if (
      jornada.vendedor_id !== llamador.id &&
      !['admin', 'administracion', 'supervisor'].includes(llamador.rol)
    ) {
      throw new RespuestaError('Esa jornada no es tuya', 403)
    }

    const perfil = jornada.perfiles as { origen_lat: number | null; origen_lng: number | null } | null
    const puntoOrigen =
      origen?.lat != null && origen?.lng != null
        ? { lat: Number(origen.lat), lng: Number(origen.lng) }
        : jornada.origen_lat != null
          ? { lat: jornada.origen_lat, lng: jornada.origen_lng! }
          : perfil?.origen_lat != null
            ? { lat: perfil.origen_lat, lng: perfil.origen_lng! }
            : null

    if (!puntoOrigen) {
      throw new RespuestaError(
        'No sabemos desde dónde arrancás. Activá la ubicación o cargá un punto de partida en tu perfil.',
        422,
      )
    }

    // ── Paradas todavía sin resolver ─────────────────────────────────────────
    const { data: paradas } = await admin
      .from('paradas')
      .select('id, orden, prioridad, creado_en, direcciones ( lat, lng )')
      .eq('rol_visita_id', rol_visita_id)
      .in('estado', ['pendiente', 'en_camino'])
      .order('orden', { ascending: true })
      .returns<ParadaPendiente[]>()

    const todasPendientes = paradas ?? []

    /** Las que tienen punto: son las únicas que Google puede ordenar. */
    const pendientes = todasPendientes.filter((p) => p.direcciones)

    /**
     * Las que entraron al recorrido SIN UBICAR.
     *
     * Quedan fuera del cálculo —no hay contra qué medirlas— pero NO fuera de la
     * renumeración, y esa distinción es todo el asunto. Antes se las filtraba
     * acá y no se las volvía a mirar: conservaban su `orden` viejo mientras las
     * demás se renumeraban encima, y el índice único (rol_visita_id, orden)
     * chocaba. El error salía como "No pudimos guardar el orden del recorrido",
     * a un par de funciones de distancia de la línea que lo causaba.
     *
     * Ahora viajan pegadas al final de la lista que se persiste, así que entran
     * a las dos pasadas junto con el resto y la numeración queda corrida.
     */
    const sinUbicar = todasPendientes.filter((p) => !p.direcciones)

    if (todasPendientes.length === 0) {
      return responder({ orden: [], mensaje: 'No quedan destinos pendientes.' })
    }

    // Las ya resueltas conservan su numeración; lo nuevo arranca después.
    //
    // Es el ÚLTIMO NÚMERO usado por una resuelta, no cuántas resueltas hay. Con
    // un count sólo coincide si ocupan exactamente 1..N, y no está garantizado:
    // la app deja cerrar cualquier destino de la lista, no sólo el próximo. Con
    // tres destinos y el del medio cerrado, el count da 1 y las pendientes se
    // renumeran pisando el orden que ya tiene la cerrada.
    const { data: ultimaResuelta, error: errorPiso } = await admin
      .from('paradas')
      .select('orden')
      .eq('rol_visita_id', rol_visita_id)
      .not('estado', 'in', '(pendiente,en_camino)')
      .order('orden', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (errorPiso) throw new RespuestaError('No pudimos leer el orden del recorrido', 500)

    const piso = ultimaResuelta?.orden ?? 0

    /**
     * Numera una lista de paradas desde `piso`, en el orden en que viene.
     *
     * Son dos pasadas porque el índice único (rol_visita_id, orden) chocaría a
     * mitad de camino: primero todas se corren a un rango temporal muy por
     * encima de cualquier orden real —que además respeta el CHECK de orden > 0—
     * y recién después bajan a su número definitivo.
     *
     * Los errores se miran de verdad. Sin esto, un choque con el índice único
     * fallaba en silencio y la parada se quedaba con el orden temporal: el
     * vendedor veía un destino numerado "1000001." sobre el mapa y no había
     * forma de enterarse de que la optimización no se había guardado.
     */
    const ORDEN_TEMPORAL = 1_000_000
    const guardarOrden = async (lista: ParadaPendiente[]): Promise<void> => {
      for (let i = 0; i < lista.length; i += 1) {
        const { error } = await admin
          .from('paradas')
          .update({ orden: ORDEN_TEMPORAL + i + 1 })
          .eq('id', lista[i].id)
        if (error) {
          console.error('[optimizar-ruta] numeración temporal', error)
          throw new RespuestaError('No pudimos reordenar el recorrido', 500)
        }
      }
      for (let i = 0; i < lista.length; i += 1) {
        const { error } = await admin
          .from('paradas')
          .update({ orden: piso + i + 1 })
          .eq('id', lista[i].id)
        if (error) {
          console.error('[optimizar-ruta] numeración final', error)
          throw new RespuestaError('No pudimos guardar el orden del recorrido', 500)
        }
      }
    }

    // Nada con punto: no hay ruta que calcular, pero las sin ubicar igual se
    // dejan numeradas y corridas para que la lista del teléfono cierre.
    if (pendientes.length === 0) {
      await guardarOrden(sinUbicar)
      return responder({
        orden: sinUbicar.map((p) => p.id),
        optimizado: false,
        mensaje:
          'Los destinos que te quedan todavía no están ubicados en el mapa, así que no hay ruta para calcular.',
      })
    }

    // Con una sola parada no hay nada que optimizar.
    if (pendientes.length === 1) {
      await guardarOrden([pendientes[0], ...sinUbicar])
      return responder({
        orden: [pendientes[0].id, ...sinUbicar.map((p) => p.id)],
        optimizado: false,
      })
    }

    // ── 1. Las de prioridad alta se clavan adelante ──────────────────────────
    const altas = pendientes.filter((p) => p.prioridad === 'alta')
    const resto = pendientes.filter((p) => p.prioridad !== 'alta')

    let ordenFinal: ParadaPendiente[] = []
    let distanciaTotal = 0
    let duracionTotal = 0
    let polilinea: string | null = null

    if (resto.length === 0) {
      ordenFinal = altas
    } else {
      // El resto lo ordena Google por tiempo real de manejo. Google acepta hasta
      // MAX_INTERMEDIOS intermedios por llamada; cuando el resto es más largo se
      // parte en tramos de hasta MAX_INTERMEDIOS + 1 paradas y se encadenan: cada
      // tramo arranca donde terminó el anterior. No es el óptimo global —Google
      // ve un tramo por vez— pero las paradas ya vienen ordenadas por cercanía
      // (el `orden` que calculó PostGIS), así que los tramos quedan contiguos y
      // la costura cae natural. Con MAX_INTERMEDIOS + 1 o menos es una sola
      // llamada, idéntica a como era antes del tope.
      //
      // El punto de partida es la última parada de prioridad alta; si no hay
      // ninguna, la ubicación del vendedor.
      let desde = altas.at(-1)?.direcciones ?? puntoOrigen
      const restoOrdenadoCrudo: ParadaPendiente[] = []
      const puntosRuta: Array<{ lat: number; lng: number }> = []

      for (const tramo of partirEnTramos(resto, MAX_INTERMEDIOS + 1)) {
        const leg = await optimizarTramo(desde, tramo, clave)
        restoOrdenadoCrudo.push(...leg.orden)
        distanciaTotal += leg.distancia
        duracionTotal += leg.duracion
        // La costura: el primer punto de un tramo es el último del anterior (su
        // `desde`), así que se saltea para no dibujarlo —ni contarlo— dos veces.
        puntosRuta.push(...(puntosRuta.length > 0 ? leg.puntos.slice(1) : leg.puntos))
        // El próximo tramo arranca donde terminó éste (el destino que le pasamos,
        // que Google deja fijo): la parada de cierre, en orden de cercanía.
        desde = leg.orden.at(-1)!.direcciones!
      }

      // ── 3. Las medias se adelantan al offset configurado ───────────────────
      // Una sola vez, sobre todo el resto ya encadenado: la regla corre cada
      // MEDIA a la posición `offset` del resto, no de cada tramo por separado.
      const restoOrdenado = adelantarMedias(restoOrdenadoCrudo, await offsetMedia(admin))

      ordenFinal = [...altas, ...restoOrdenado]
      polilinea = puntosRuta.length > 0 ? codificarPolilinea(puntosRuta) : null
    }

    /**
     * Blindaje: `ordenFinal` tiene que ser EXACTAMENTE todas las ubicadas, una
     * sola vez cada una.
     *
     * `optimizedIntermediateWaypointIndex` de Google se toma como una permutación
     * limpia, pero no se valida. Si alguna vez devolviera un índice repetido o
     * fuera de rango, `intermedios` duplicaría una parada y se saltearía otra: la
     * salteada quedaría afuera de esta lista, conservaría su `orden` viejo, y al
     * renumerar las demás encima chocaría con el índice único (rol_visita_id,
     * orden) justo en la segunda pasada —dejándola pegada en 1.000.001—. El
     * vendedor la ve "desaparecida" hasta que el próximo ordenamiento la rescata.
     *
     * Se deduplica conservando el orden de Google, y se agregan al final las
     * ubicadas que ningún índice mencionó. En el caso normal no cambia nada: no
     * hay duplicados ni faltantes, así que el filtro y el bucle son inofensivos.
     */
    const yaEnOrden = new Set<string>()
    ordenFinal = ordenFinal.filter((p) => {
      if (yaEnOrden.has(p.id)) return false
      yaEnOrden.add(p.id)
      return true
    })
    for (const p of pendientes) {
      if (!yaEnOrden.has(p.id)) {
        yaEnOrden.add(p.id)
        ordenFinal.push(p)
      }
    }

    // ── Persistencia ─────────────────────────────────────────────────────────
    // Las sin ubicar van al final, después de todo lo que Google ordenó.
    await guardarOrden([...ordenFinal, ...sinUbicar])

    await admin
      .from('roles_visita')
      .update({
        distancia_total_m: distanciaTotal || null,
        duracion_total_seg: duracionTotal || null,
        polilinea,
        optimizado_en: new Date().toISOString(),
        origen_lat: puntoOrigen.lat,
        origen_lng: puntoOrigen.lng,
      })
      .eq('id', rol_visita_id)

    return responder({
      // El orden que se devuelve es el que quedó guardado, sin ubicar incluidas:
      // si la app lo usa para reordenar su lista, tiene que estar completo o las
      // sin ubicar se le caen de la pantalla.
      orden: [...ordenFinal, ...sinUbicar].map((p) => p.id),
      optimizado: true,
      distancia_total_m: distanciaTotal,
      duracion_total_seg: duracionTotal,
      polilinea,
    })
  } catch (e) {
    return manejarError(e)
  }
})

function punto(p: { lat: number; lng: number }) {
  return { location: { latLng: { latitude: p.lat, longitude: p.lng } } }
}

/** Parte una lista en tramos de a lo sumo `tam` elementos, conservando el orden. */
function partirEnTramos<T>(lista: T[], tam: number): T[][] {
  return Array.from({ length: Math.ceil(lista.length / tam) }, (_, i) =>
    lista.slice(i * tam, i * tam + tam),
  )
}

interface TramoOptimizado {
  orden: ParadaPendiente[]
  distancia: number
  duracion: number
  /** Los puntos de la polilínea ya decodificados, para coser los tramos. */
  puntos: Array<{ lat: number; lng: number }>
}

/**
 * Optimiza UN tramo con Google: lo ordena por tiempo real de manejo arrancando
 * desde `desde` y terminando en la última parada del tramo (que Google deja
 * fija), y devuelve también la distancia, la duración y los puntos del trazado.
 */
async function optimizarTramo(
  desde: { lat: number; lng: number },
  tramo: ParadaPendiente[],
  clave: string,
): Promise<TramoOptimizado> {
  const cuerpo = {
    origin: punto(desde),
    destination: punto(tramo.at(-1)!.direcciones!),
    intermediates: tramo.slice(0, -1).map((p) => punto(p.direcciones!)),
    travelMode: 'DRIVE',
    // TRAFFIC_AWARE_OPTIMAL es incompatible con optimizeWaypointOrder.
    routingPreference: 'TRAFFIC_AWARE',
    optimizeWaypointOrder: tramo.length > 2,
    languageCode: 'es-419',
    regionCode: 'AR',
    units: 'METRIC',
  }

  const respuesta = await fetch(RUTAS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': clave,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify(cuerpo),
  })

  if (!respuesta.ok) {
    const detalle = await respuesta.text()
    console.error('[optimizar-ruta] Routes API', respuesta.status, detalle)
    throw new RespuestaError(
      'Google no pudo calcular la ruta. El recorrido queda ordenado por cercanía.',
      502,
    )
  }

  const datos = await respuesta.json()
  const ruta = datos.routes?.[0]
  if (!ruta) throw new RespuestaError('Google no devolvió ninguna ruta', 502)

  // Sin optimización (tramo de 1 ó 2) Google no manda el índice: se cae al orden
  // en que se enviaron los intermedios, que ya es el de cercanía.
  //
  // Blindaje (venía en producción, v13): un índice fuera de rango que devolviera
  // Google dejaría un `undefined` en `orden` y haría crashear a `adelantarMedias`
  // antes del dedup/backfill. Los intermedios válidos son 0..tramo.length-2; lo
  // que el filtro descarte lo reincorpora ese backfill, porque `resto ⊆ pendientes`.
  const indices: number[] = (
    ruta.optimizedIntermediateWaypointIndex ?? tramo.slice(0, -1).map((_, i) => i)
  ).filter((i: number) => Number.isInteger(i) && i >= 0 && i < tramo.length - 1)

  const encoded = ruta.polyline?.encodedPolyline
  return {
    orden: [...indices.map((i) => tramo[i]), tramo.at(-1)!],
    distancia: ruta.distanceMeters ?? 0,
    duracion: Number(String(ruta.duration ?? '0s').replace('s', '')),
    puntos: encoded ? decodificarPolilinea(encoded) : [],
  }
}

/**
 * Encoded Polyline Algorithm Format de Google, las dos mitades.
 *
 * `decodificarPolilinea` es la inversa exacta de la del móvil
 * (`servicios/mapas.ts`); `codificarPolilinea` vuelve a armar una sola línea con
 * los puntos de todos los tramos cosidos. El redondeo a 1e5 es el del formato:
 * el ida y vuelta conserva la precisión de ~1 metro con que trabaja Google.
 */
function decodificarPolilinea(codificada: string): Array<{ lat: number; lng: number }> {
  const puntos: Array<{ lat: number; lng: number }> = []
  let indice = 0
  let lat = 0
  let lng = 0

  while (indice < codificada.length) {
    let resultado = 0
    let desplazamiento = 0
    let byte: number
    do {
      byte = codificada.charCodeAt(indice++) - 63
      resultado |= (byte & 0x1f) << desplazamiento
      desplazamiento += 5
    } while (byte >= 0x20)
    lat += resultado & 1 ? ~(resultado >> 1) : resultado >> 1

    resultado = 0
    desplazamiento = 0
    do {
      byte = codificada.charCodeAt(indice++) - 63
      resultado |= (byte & 0x1f) << desplazamiento
      desplazamiento += 5
    } while (byte >= 0x20)
    lng += resultado & 1 ? ~(resultado >> 1) : resultado >> 1

    puntos.push({ lat: lat / 1e5, lng: lng / 1e5 })
  }

  return puntos
}

function codificarPolilinea(puntos: Array<{ lat: number; lng: number }>): string {
  let latPrevia = 0
  let lngPrevia = 0
  let salida = ''
  for (const p of puntos) {
    const lat = Math.round(p.lat * 1e5)
    const lng = Math.round(p.lng * 1e5)
    salida += codificarDelta(lat - latPrevia) + codificarDelta(lng - lngPrevia)
    latPrevia = lat
    lngPrevia = lng
  }
  return salida
}

/** Un delta entero (lat o lng × 1e5) al tramo de caracteres del formato. */
function codificarDelta(delta: number): string {
  let valor = delta < 0 ? ~(delta << 1) : delta << 1
  let salida = ''
  while (valor >= 0x20) {
    salida += String.fromCharCode((0x20 | (valor & 0x1f)) + 63)
    valor >>= 5
  }
  return salida + String.fromCharCode(valor + 63)
}

/**
 * Corre las paradas de prioridad media hacia adelante, a `offset` posiciones
 * del inicio, conservando el orden relativo entre ellas.
 */
function adelantarMedias<T extends { prioridad: string }>(lista: T[], offset: number): T[] {
  const medias = lista.filter((p) => p.prioridad === 'media')
  if (medias.length === 0) return lista

  const bajas = lista.filter((p) => p.prioridad !== 'media')
  const posicion = Math.min(Math.max(offset - 1, 0), bajas.length)

  return [...bajas.slice(0, posicion), ...medias, ...bajas.slice(posicion)]
}

async function offsetMedia(admin: { from: (t: string) => any }): Promise<number> {
  const { data } = await admin
    .from('configuracion')
    .select('valor')
    .eq('clave', 'prioridad_media_offset')
    .maybeSingle()
  return Number(data?.valor ?? 3)
}
