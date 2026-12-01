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

/** Guarda una cotización recién generada; engancha la ficha si viene. Devuelve el id. */
export async function guardarCotizacion(params: {
  clienteId: string | null
  clienteNombre: string
  datos: DatosCotizacion
  herramientas: string[]
  total: string | null
  fichaId?: string | null
}): Promise<string> {
  const { data: sesion } = await supabase.auth.getSession()
  const vendedorId = sesion.session?.user.id
  if (!vendedorId) throw new Error('Se cortó la sesión. Salí y volvé a entrar.')

  const { data, error } = await supabase
    .from('cotizaciones_clientes')
    .insert({
      vendedor_id: vendedorId,
      cliente_id: params.clienteId,
      cliente_nombre: params.clienteNombre,
      datos: params.datos,
      herramientas: params.herramientas,
      total: params.total,
      ficha_id: params.fichaId ?? null,
    })
    .select('id')
    .single()
  if (error) throw error
  const id = (data as { id: string }).id

  // Enganchar la ficha a su cotización (sentido inverso). Best-effort.
  if (params.fichaId) {
    await supabase.from('fichas_tecnicas').update({ cotizacion_id: id }).eq('id', params.fichaId)
  }
  return id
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
