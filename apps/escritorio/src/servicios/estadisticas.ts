import { supabase } from '../nucleo/supabase'

/**
 * Estadísticas de visitas (oficina). Las calcula la RPC `estadisticas_visitas`
 * server-side sobre paradas + roles_visita + clientes, filtrando por rango de
 * fechas y, opcional, por vendedor / zona (código) / código postal. Iterativo:
 * es una primera versión, se irá sumando.
 */

export interface Estadisticas {
  resumen: {
    visitados: number
    no_visitados: number
    total_paradas: number
    clientes: number
    zonas: number
  }
  por_vendedor: Array<{
    vendedor_id: string
    nombre: string | null
    codigo: string | null
    visitados: number
    no_visitados: number
    clientes: number
  }>
  por_zona: Array<{ zona: string; visitados: number; no_visitados: number }>
  por_dia: Array<{ fecha: string; visitados: number }>
  ranking: Array<{ cliente: string; codigo: string | null; zona: string | null; visitas: number }>
}

export async function obtenerEstadisticas(
  desde: string,
  hasta: string,
  vendedor?: string | null,
  zona?: string | null,
  cp?: string | null,
): Promise<Estadisticas> {
  const { data, error } = await supabase.rpc('estadisticas_visitas', {
    p_desde: desde,
    p_hasta: hasta,
    p_vendedor: vendedor || null,
    p_zona: zona || null,
    p_cp: cp || null,
  })
  if (error) throw error
  return data as Estadisticas
}

/** Un punto del mapa de calor: una ubicación con cuántas visitas cayeron ahí. */
export interface PuntoCalor {
  lat: number
  lng: number
  peso: number
}

/**
 * Puntos para el mapa de calor de visitas, con los MISMOS filtros que el resto de
 * la página (así el mapa refleja lo que muestran los números). Sin vendedor = en
 * general; con un vendedor = el mapa de ese vendedor. Los calcula la RPC
 * `estadisticas_mapa_calor`, agregados por coordenada (~110 m) para que el payload
 * sea liviano.
 */
export async function obtenerMapaCalor(
  desde: string,
  hasta: string,
  vendedor?: string | null,
  zona?: string | null,
  cp?: string | null,
): Promise<PuntoCalor[]> {
  const { data, error } = await supabase.rpc('estadisticas_mapa_calor', {
    p_desde: desde,
    p_hasta: hasta,
    p_vendedor: vendedor || null,
    p_zona: zona || null,
    p_cp: cp || null,
  })
  if (error) throw error
  return (data ?? []) as PuntoCalor[]
}
