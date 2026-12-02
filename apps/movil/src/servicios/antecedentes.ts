/**
 * Antecedentes de cotizaciones (historial importado de los Excel por cliente),
 * versión celular. Espejo de apps/escritorio/src/servicios/antecedentes.ts.
 *
 * Alimenta el desplegable "Cotizaciones anteriores de este cliente" de Cargar
 * datos técnicos: se elige una cotización vieja y precarga la ficha.
 */
import { supabase } from '../nucleo/supabase'

/** Una fila del historial (espejo de `public.antecedentes_cotizaciones`). */
export interface Antecedente {
  id: string
  codigo_cliente: string | null
  cliente_nombre: string
  cliente_id: string | null
  descripcion: string | null
  cod_wt: string | null
  cod_producto_cliente: string | null
  precio_texto: string | null
  precio_monto: number | null
  precio_moneda: string | null
  fecha: string | null
  fecha_texto: string | null
  vendido: string | null
  vendido_norm: boolean | null
  observaciones: string | null
  origen_archivo: string | null
  fila_origen: number | null
  creado_en: string
  actualizado_en: string
}

/** Los antecedentes de un cliente (por id del padrón, o por nombre si no está enlazado). */
export async function antecedentesDeCliente(opts: {
  clienteId?: string | null
  clienteNombre?: string | null
  texto?: string
}): Promise<Antecedente[]> {
  const { data, error } = await supabase.rpc('buscar_antecedentes', {
    p_cliente_id: opts.clienteId ?? null,
    p_cliente_nombre: opts.clienteId ? null : (opts.clienteNombre ?? null),
    p_texto: opts.texto && opts.texto.trim() !== '' ? opts.texto.trim() : null,
  })
  if (error) throw error
  return (data ?? []) as Antecedente[]
}

/** Edita precio / fecha / vendido de un antecedente (para pulir el historial). */
export async function actualizarAntecedente(
  id: string,
  campos: {
    precio_texto?: string | null
    fecha?: string | null
    vendido?: string | null
    vendido_norm?: boolean | null
  },
): Promise<void> {
  const { error } = await supabase
    .from('antecedentes_cotizaciones')
    .update({ ...campos, actualizado_en: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}
