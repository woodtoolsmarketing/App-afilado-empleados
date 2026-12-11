import { supabase } from '../nucleo/supabase'

/**
 * Cotizaciones del vendedor (#5).
 *
 * El vendedor arma la cotización en el cotizador (un WebView con el mismo
 * formulario de la web/PC). Al generar el PDF se guarda acá el SNAPSHOT del
 * formulario (no el PDF: se regenera idéntico desde los datos), para después
 * verla, re-descargarla, rehacerla con la fecha de hoy, o marcar si se concretó.
 *
 * La tabla es `cotizaciones_clientes` (la `cotizaciones` a secas es el cache del
 * dólar). La RLS la acota a las propias; la oficina ve todas.
 */

export type EstadoCotizacion = 'pendiente' | 'concretada' | 'no_concretada'

/** Snapshot del formulario del cotizador (lo arma el puente en el WebView). */
export interface DatosCotizacion {
  campos: Record<string, string>
  provincia: string
  items: Array<{ cant: string; desc: string; descu: string; moneda: string; unit: string }>
}

export interface CotizacionResumen {
  id: string
  cliente_id: string | null
  cliente_nombre: string
  herramientas: string[]
  estado: EstadoCotizacion
  total: string | null
  creado_en: string
}

export interface CotizacionCompleta extends CotizacionResumen {
  datos: DatosCotizacion
}

/** Guarda una cotización recién generada. Devuelve su id. */
export async function guardarCotizacion(params: {
  clienteId: string | null
  clienteNombre: string
  datos: DatosCotizacion
  herramientas: string[]
  total: string | null
  /** Módulo de ventas: la ficha técnica de la que salió, para enganchar ambas. */
  fichaId?: string | null
  /**
   * Módulo de ventas: VARIAS fichas (cuando la cotización cubre varias
   * herramientas del mismo cliente). Se enganchan todas a esta cotización; la
   * primera queda además como la "principal" (`ficha_id`).
   */
  fichaIds?: string[]
}): Promise<string> {
  const { data: sesion } = await supabase.auth.getSession()
  const vendedorId = sesion.session?.user.id
  if (!vendedorId) throw new Error('No hay sesión')

  // Todas las fichas a enganchar, sin repetidos y sin vacíos. La principal es la
  // primera (compat: si sólo vino `fichaId`, es esa).
  const fichaIds = Array.from(
    new Set([...(params.fichaIds ?? []), params.fichaId].filter((x): x is string => !!x)),
  )
  const principal = fichaIds[0] ?? null

  const { data, error } = await supabase
    .from('cotizaciones_clientes')
    .insert({
      vendedor_id: vendedorId,
      cliente_id: params.clienteId,
      cliente_nombre: params.clienteNombre,
      datos: params.datos,
      herramientas: params.herramientas,
      total: params.total,
      ficha_id: principal,
    })
    .select('id')
    .single()
  if (error) throw error
  const id = (data as { id: string }).id

  // Enganchar TODAS las fichas a su cotización (sentido inverso). Es best-effort:
  // la cotización ya quedó guardada; si esto falla no se pierde nada.
  if (fichaIds.length > 0) {
    await supabase.from('fichas_tecnicas').update({ cotizacion_id: id }).in('id', fichaIds)
  }
  return id
}

/** El historial de cotizaciones (las propias; la oficina ve todas). */
export async function listarCotizaciones(): Promise<CotizacionResumen[]> {
  const { data, error } = await supabase
    .from('cotizaciones_clientes')
    .select('id, cliente_id, cliente_nombre, herramientas, estado, total, creado_en')
    .order('creado_en', { ascending: false })
    .limit(300)
  if (error) throw error
  return (data ?? []) as CotizacionResumen[]
}

/** Una cotización entera (con los datos del formulario), para verla o rehacerla. */
export async function obtenerCotizacion(id: string): Promise<CotizacionCompleta> {
  const { data, error } = await supabase
    .from('cotizaciones_clientes')
    .select('id, cliente_id, cliente_nombre, herramientas, estado, total, creado_en, datos')
    .eq('id', id)
    .single()
  if (error) throw error
  return data as CotizacionCompleta
}

/** Marca si la cotización se concretó (verde), no (roja) o sigue pendiente. */
export async function marcarEstadoCotizacion(id: string, estado: EstadoCotizacion): Promise<void> {
  const { error } = await supabase.from('cotizaciones_clientes').update({ estado }).eq('id', id)
  if (error) throw error
}

/** Elimina una cotización propia. */
export async function eliminarCotizacion(id: string): Promise<void> {
  const { error } = await supabase.from('cotizaciones_clientes').delete().eq('id', id)
  if (error) throw error
}
