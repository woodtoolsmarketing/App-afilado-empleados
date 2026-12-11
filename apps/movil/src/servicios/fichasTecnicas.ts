/**
 * Fichas técnicas del módulo de Ventas, desde la app.
 *
 * Espejo del servicio del panel (apps/escritorio/src/servicios/fichasTecnicas.ts).
 * El cliente de supabase va sin tipar, así que se castea a los tipos compartidos.
 */
import { payloadFichaDesdeFormulario, type FichaTecnica, type FormularioFicha } from '@woodtools/compartido'

import { supabase } from '../nucleo/supabase'

const SELECT =
  '*, vendedor:vendedor_id ( nombre_completo, codigo_vendedor ), cotizacion:cotizacion_id ( estado, total )'

export type FichaConRelaciones = FichaTecnica & {
  vendedor: { nombre_completo: string; codigo_vendedor: string | null } | null
  cotizacion: { estado: string; total: string | null } | null
}

export async function listarFichas(opts: { vendedorId?: string } = {}): Promise<FichaConRelaciones[]> {
  let q = supabase.from('fichas_tecnicas').select(SELECT).order('creado_en', { ascending: false })
  if (opts.vendedorId) q = q.eq('vendedor_id', opts.vendedorId)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as unknown as FichaConRelaciones[]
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

/** Una ficha por id (para editarla desde la cotización sin pasar por la lista). */
export async function obtenerFicha(id: string): Promise<FichaConRelaciones> {
  const { data, error } = await supabase.from('fichas_tecnicas').select(SELECT).eq('id', id).single()
  if (error) throw error
  return data as unknown as FichaConRelaciones
}

export async function eliminarFicha(id: string): Promise<void> {
  const { error } = await supabase.from('fichas_tecnicas').delete().eq('id', id)
  if (error) throw error
}

export async function sugerenciasFicha(
  campo: 'aplicacion' | 'maquina' | 'codigo_herramienta',
  prefijo = '',
): Promise<string[]> {
  const { data, error } = await supabase.rpc('sugerencias_ficha', { p_campo: campo, p_prefijo: prefijo })
  if (error) throw error
  return (data ?? []) as string[]
}

export interface ContadoresVentas {
  cargadas: number
  aprobadas: number
  rechazadas: number
  pendientes: number
}

export async function contadoresCotizacionesVentas(soloMios: boolean): Promise<ContadoresVentas> {
  const { data, error } = await supabase.rpc('contadores_cotizaciones_ventas', { p_solo_mios: soloMios })
  if (error) throw error
  const fila = (Array.isArray(data) ? data[0] : data) as ContadoresVentas | undefined
  return fila ?? { cargadas: 0, aprobadas: 0, rechazadas: 0, pendientes: 0 }
}
