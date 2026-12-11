/**
 * Cotizaciones desde el panel (módulo de ventas). Espejo del servicio del móvil
 * (apps/movil/src/servicios/cotizaciones.ts): guarda el SNAPSHOT del formulario
 * del cotizador (no el PDF, que se regenera idéntico) en `cotizaciones_clientes`.
 */
import { supabase } from '../nucleo/supabase'

export type EstadoCotizacion = 'pendiente' | 'concretada' | 'no_concretada'

/** Snapshot del formulario del cotizador (lo arma el puente web en el iframe). */
export interface DatosCotizacion {
  campos: Record<string, string>
  provincia: string
  items: Array<{ cant: string; desc: string; descu: string; moneda: string; unit: string }>
}

export interface CotizacionCompleta {
  id: string
  cliente_id: string | null
  cliente_nombre: string
  herramientas: string[]
  estado: EstadoCotizacion
  total: string | null
  creado_en: string
  datos: DatosCotizacion
}

/**
 * Guarda una cotización recién generada; engancha la(s) ficha(s) si vienen.
 * Una cotización puede cubrir varias herramientas (varias fichas): `ficha_id`
 * guarda la primera (la principal) y TODAS quedan apuntando a la cotización por
 * `fichas_tecnicas.cotizacion_id`. Devuelve el id.
 */
export async function guardarCotizacion(params: {
  clienteId: string | null
  clienteNombre: string
  datos: DatosCotizacion
  herramientas: string[]
  total: string | null
  fichaId?: string | null
  fichaIds?: string[]
}): Promise<string> {
  const { data: sesion } = await supabase.auth.getSession()
  const vendedorId = sesion.session?.user.id
  if (!vendedorId) throw new Error('Se cortó la sesión. Salí y volvé a entrar.')

  // Todas las fichas de esta cotización (sin repetir, sin vacíos). La primera es
  // la principal (va en `ficha_id`); el resto se engancha por el lado inverso.
  const fichaIds = Array.from(
    new Set([...(params.fichaIds ?? []), ...(params.fichaId ? [params.fichaId] : [])].filter(Boolean)),
  ) as string[]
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

  // Enganchar todas las fichas a su cotización (sentido inverso). Best-effort.
  if (fichaIds.length > 0) {
    await supabase.from('fichas_tecnicas').update({ cotizacion_id: id }).in('id', fichaIds)
  }
  return id
}

/** Una cotización que NO salió de una ficha técnica (hecha suelta desde "Cotización"). */
export interface CotizacionSuelta {
  id: string
  cliente_id: string | null
  cliente_nombre: string
  herramientas: string[]
  estado: EstadoCotizacion
  total: string | null
  creado_en: string
  vendedor: { nombre_completo: string; codigo_vendedor: string | null } | null
}

/** Las cotizaciones SIN ficha técnica (ficha_id null), para el historial del Reporte técnico. */
export async function listarCotizacionesSueltas(
  opts: { vendedorId?: string } = {},
): Promise<CotizacionSuelta[]> {
  let q = supabase
    .from('cotizaciones_clientes')
    .select(
      'id, cliente_id, cliente_nombre, herramientas, estado, total, creado_en, vendedor:vendedor_id ( nombre_completo, codigo_vendedor )',
    )
    .is('ficha_id', null)
    .order('creado_en', { ascending: false })
  if (opts.vendedorId) q = q.eq('vendedor_id', opts.vendedorId)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as unknown as CotizacionSuelta[]
}

/** Una cotización entera (con los datos del formulario), para verla o rehacerla. */
export async function obtenerCotizacion(id: string): Promise<CotizacionCompleta> {
  const { data, error } = await supabase
    .from('cotizaciones_clientes')
    .select('id, cliente_id, cliente_nombre, herramientas, estado, total, creado_en, datos')
    .eq('id', id)
    .single()
  if (error) throw error
  return data as unknown as CotizacionCompleta
}

/** Borra una cotización. El admin puede cualquiera; la ficha se desengancha sola (FK SET NULL). */
export async function eliminarCotizacion(id: string): Promise<void> {
  const { error } = await supabase.from('cotizaciones_clientes').delete().eq('id', id)
  if (error) throw error
}
