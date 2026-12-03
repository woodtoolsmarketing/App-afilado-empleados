import type { ReciboInterno } from '@woodtools/compartido'

import { supabase } from '../nucleo/supabase'

/**
 * Recibos internos del pañol.
 *
 * La lista se lee de `vista_recibos_internos` (trae `estado` y `dias_restantes`
 * calculados). La escritura va por RPC (SECURITY DEFINER con la guardia del
 * pañol): `crear_recibo_interno`, `actualizar_recibo_interno` y
 * `marcar_recibo_cumplido`. Esos RPC devuelven la fila base (sin estado), así que
 * la página refresca la lista para pintar el estado nuevo.
 */

const COLUMNAS =
  'id, numero, vendedor, fecha_cargado, fecha_finalizacion, observaciones, ' +
  'cumplido, cumplido_en, cumplido_por, avisado_en, creado_por, creado_en, ' +
  'actualizado_en, dias_restantes, estado'

/** Lo que carga/edita el formulario. */
export interface EntradaRecibo {
  numero: string
  vendedor: string
  fecha_cargado: string
  fecha_finalizacion: string
  observaciones: string | null
}

/** Lo que devuelven los RPC (la fila base, sin el estado calculado). */
export interface ReciboGuardado {
  id: string
  numero: string
  vendedor: string
}

/**
 * Lista los recibos: con `completados=false`, los pendientes (vencen antes
 * primero); con `completados=true`, los "Recibos completados" (los últimos
 * cumplidos primero).
 */
export async function listarRecibos(completados: boolean): Promise<ReciboInterno[]> {
  const base = supabase.from('vista_recibos_internos').select(COLUMNAS).eq('cumplido', completados)
  const { data, error } = completados
    ? await base.order('cumplido_en', { ascending: false })
    : await base.order('fecha_finalizacion', { ascending: true })
  if (error) throw error
  return (data ?? []) as unknown as ReciboInterno[]
}

export async function crearRecibo(e: EntradaRecibo): Promise<ReciboGuardado> {
  const { data, error } = await supabase.rpc('crear_recibo_interno', {
    p_numero: e.numero,
    p_vendedor: e.vendedor,
    p_fecha_cargado: e.fecha_cargado,
    p_fecha_finalizacion: e.fecha_finalizacion,
    p_observaciones: e.observaciones,
  })
  if (error) throw error
  return data as ReciboGuardado
}

export async function actualizarRecibo(id: string, e: EntradaRecibo): Promise<ReciboGuardado> {
  const { data, error } = await supabase.rpc('actualizar_recibo_interno', {
    p_id: id,
    p_numero: e.numero,
    p_vendedor: e.vendedor,
    p_fecha_cargado: e.fecha_cargado,
    p_fecha_finalizacion: e.fecha_finalizacion,
    p_observaciones: e.observaciones,
  })
  if (error) throw error
  return data as ReciboGuardado
}

export async function marcarReciboCumplido(id: string, cumplido: boolean): Promise<ReciboGuardado> {
  const { data, error } = await supabase.rpc('marcar_recibo_cumplido', {
    p_id: id,
    p_cumplido: cumplido,
  })
  if (error) throw error
  return data as ReciboGuardado
}

/** Cuántos recibos pendientes están "por vencer" o "vencidos" (para el globo). */
export async function recibosPorAtender(): Promise<number> {
  const { count, error } = await supabase
    .from('vista_recibos_internos')
    .select('id', { count: 'exact', head: true })
    .eq('cumplido', false)
    .in('estado', ['por_vencer', 'vencido'])
  if (error) throw error
  return count ?? 0
}
