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

/** Lo que el edge saca de un PDF de recibo interno (para precargar la carga). */
export interface ReciboLeido {
  numero: string
  vendedor: string
  descripcion: string
}

/**
 * Lee un recibo interno (PDF o foto) con el edge `leer-recibo-interno` (Gemini
 * visión). Devuelve número / vendedor / descripción para que el pañol revise y
 * confirme, sin tipear a mano. El `pdfBase64` es SÓLO los datos (sin el prefijo
 * `data:...;base64,`). Se pasa el token explícito porque `functions.invoke` a
 * veces no manda el Authorization (ver nota del proyecto).
 */
export async function leerReciboPdf(
  pdfBase64: string,
  mimeType: string,
  vendedores: readonly string[],
): Promise<ReciboLeido> {
  const { data: sesion } = await supabase.auth.getSession()
  const token = sesion.session?.access_token
  const { data, error } = await supabase.functions.invoke('leer-recibo-interno', {
    body: { pdfBase64, mimeType, vendedores },
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  })
  if (error) {
    // supabase-js devuelve un error genérico y guarda la Response en `context`.
    // Sacamos el mensaje real del edge ({ error }) para mostrarlo tal cual.
    let mensaje = error.message
    try {
      const cuerpo = await (error as { context?: Response }).context?.json?.()
      if (cuerpo && typeof cuerpo.error === 'string') mensaje = cuerpo.error
    } catch {
      // Sin cuerpo legible: queda el mensaje genérico.
    }
    throw new Error(mensaje)
  }
  const d = (data ?? {}) as Partial<ReciboLeido>
  return {
    numero: typeof d.numero === 'string' ? d.numero : '',
    vendedor: typeof d.vendedor === 'string' ? d.vendedor : '',
    descripcion: typeof d.descripcion === 'string' ? d.descripcion : '',
  }
}
