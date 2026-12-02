/**
 * Antecedentes de cotizaciones (historial importado de los Excel por cliente).
 *
 * Alimenta la solapa "Antecedentes" de Cargar datos técnicos: se busca primero
 * el cliente (ordenado por los que más reportes técnicos / historial tienen) y
 * después se ve/reusa/edita una cotización anterior.
 *
 * El cliente de supabase del panel va sin tipar; se castea a estos tipos.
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

/** Un cliente con historial, con sus contadores (para el buscador de la solapa). */
export interface ClienteAntecedentes {
  cliente_id: string | null
  razon_social: string
  codigo: string | null
  cuit: string | null
  n_antecedentes: number
  n_fichas: number
}

/** Clientes con antecedentes, ordenados por más reportes técnicos / más historial. */
export async function clientesConAntecedentes(texto?: string): Promise<ClienteAntecedentes[]> {
  const { data, error } = await supabase.rpc('clientes_con_antecedentes', {
    p_texto: texto && texto.trim() !== '' ? texto.trim() : null,
  })
  if (error) throw error
  return (data ?? []) as ClienteAntecedentes[]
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

/** Edita precio / fecha / vendido / observaciones de un antecedente (para pulir el historial). */
export async function actualizarAntecedente(
  id: string,
  campos: {
    precio_texto?: string | null
    fecha?: string | null
    vendido?: string | null
    vendido_norm?: boolean | null
    observaciones?: string | null
  },
): Promise<void> {
  const { error } = await supabase
    .from('antecedentes_cotizaciones')
    .update({ ...campos, actualizado_en: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}
