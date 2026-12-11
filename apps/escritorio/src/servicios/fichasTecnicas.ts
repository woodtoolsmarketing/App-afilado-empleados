/**
 * Fichas técnicas del módulo de Ventas, desde el panel.
 *
 * El cliente de supabase del panel va sin tipar (sin genérico `<Database>`), así
 * que las consultas a `fichas_tecnicas` y los RPC nuevos no se chequean contra
 * tipos generados; se castean a los tipos de `@woodtools/compartido`.
 */
import {
  payloadFichaDesdeFormulario,
  type FichaTecnica,
  type FormularioFicha,
} from '@woodtools/compartido'

import { supabase } from '../nucleo/supabase'

const SELECT =
  '*, vendedor:vendedor_id ( nombre_completo, codigo_vendedor ), cotizacion:cotizacion_id ( estado, total )'

/** Una ficha con el vendedor que la cargó y su cotización (si tiene) ya resueltos. */
export type FichaConRelaciones = FichaTecnica & {
  vendedor: { nombre_completo: string; codigo_vendedor: string | null } | null
  cotizacion: { estado: string; total: string | null } | null
}

/** Lista las fichas (todas las de los internos, o sólo las de un vendedor). */
export async function listarFichas(
  opts: { vendedorId?: string } = {},
): Promise<FichaConRelaciones[]> {
  let q = supabase
    .from('fichas_tecnicas')
    .select(SELECT)
    .order('creado_en', { ascending: false })
  if (opts.vendedorId) q = q.eq('vendedor_id', opts.vendedorId)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as unknown as FichaConRelaciones[]
}

/** Una ficha sola (para editarla desde la cotización sin pasar por el reporte). */
export async function obtenerFicha(id: string): Promise<FichaConRelaciones> {
  const { data, error } = await supabase.from('fichas_tecnicas').select(SELECT).eq('id', id).single()
  if (error) throw error
  return data as unknown as FichaConRelaciones
}

export async function crearFicha(form: FormularioFicha, vendedorId: string): Promise<FichaTecnica> {
  const payload = payloadFichaDesdeFormulario(form)
  const { data, error } = await supabase
    .from('fichas_tecnicas')
    .insert({ ...payload, vendedor_id: vendedorId })
    .select(SELECT)
    .single()
  if (error) throw error
  return data as unknown as FichaTecnica
}

export async function actualizarFicha(id: string, form: FormularioFicha): Promise<void> {
  const payload = payloadFichaDesdeFormulario(form)
  const { error } = await supabase.from('fichas_tecnicas').update(payload).eq('id', id)
  if (error) throw error
}

export async function eliminarFicha(id: string): Promise<void> {
  const { error } = await supabase.from('fichas_tecnicas').delete().eq('id', id)
  if (error) throw error
}

/** Autocompletado global de Aplicación / Máquina / Código (lo ya cargado). */
export async function sugerenciasFicha(
  campo: 'aplicacion' | 'maquina' | 'codigo_herramienta',
  prefijo = '',
): Promise<string[]> {
  const { data, error } = await supabase.rpc('sugerencias_ficha', {
    p_campo: campo,
    p_prefijo: prefijo,
  })
  if (error) throw error
  return (data ?? []) as string[]
}

/** Marca el estado de una cotización (pendiente / concretada=aprobada / no_concretada=rechazada). */
export async function marcarEstadoCotizacion(
  id: string,
  estado: 'pendiente' | 'concretada' | 'no_concretada',
): Promise<void> {
  const { error } = await supabase.from('cotizaciones_clientes').update({ estado }).eq('id', id)
  if (error) throw error
}

export interface ContadoresVentas {
  cargadas: number
  aprobadas: number
  rechazadas: number
  pendientes: number
}

/** Contadores del panel principal (cotizaciones por estado). */
export async function contadoresCotizacionesVentas(soloMios: boolean): Promise<ContadoresVentas> {
  const { data, error } = await supabase.rpc('contadores_cotizaciones_ventas', {
    p_solo_mios: soloMios,
  })
  if (error) throw error
  const fila = (Array.isArray(data) ? data[0] : data) as ContadoresVentas | undefined
  return fila ?? { cargadas: 0, aprobadas: 0, rechazadas: 0, pendientes: 0 }
}
