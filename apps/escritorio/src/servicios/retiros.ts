import { supabase } from '../nucleo/supabase'

/**
 * Retiros a autorizar (#2), lado del panel.
 *
 * Cuando un vendedor marca una nota como "se retira el día de hoy", queda
 * esperando la firma de quien autoriza (Ariel). Acá se listan agrupados por
 * retiro, con los ítems de cada nota para poder revisarlos, y se aprueba —la nota
 * sale con la firma y va a la cola de la oficina— o se rechaza con un motivo.
 *
 * La lista sale de una consulta directa (la RLS deja a la oficina ver todo); el
 * aprobar/rechazar van por las RPCs, que gatean por `aprueba_retiros`.
 */

export interface RetiroItem {
  codigo_computo: string | null
  cantidad: number | string | null
  detalle: string | null
  servicio: string | null
  herramienta: string | null
}

export interface NotaDeRetiro {
  id: string
  numero: number | null
  total: number | null
  items: RetiroItem[]
}

export interface RetiroPanel {
  retiro_id: string
  creado_en: string
  vendedor_nombre: string
  cliente_nombre: string
  total: number
  notas: NotaDeRetiro[]
}

export async function retirosParaAprobar(): Promise<RetiroPanel[]> {
  const { data, error } = await supabase
    .from('notas_pedido')
    .select(
      'id, numero, retiro_id, creado_en, cliente_nombre, total,' +
        ' vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo),' +
        ' items:notas_pedido_items(codigo_computo, cantidad, detalle, servicio, herramienta)',
    )
    .eq('aprobacion', 'esperando')
    .order('creado_en', { ascending: false })
  if (error) throw error

  const filas = (data ?? []) as Array<Record<string, any>>
  const porRetiro = new Map<string, RetiroPanel>()
  for (const f of filas) {
    if (!f.retiro_id) continue
    let g = porRetiro.get(f.retiro_id)
    if (!g) {
      g = {
        retiro_id: f.retiro_id,
        creado_en: f.creado_en,
        vendedor_nombre: f.vendedor?.nombre_completo ?? '',
        cliente_nombre: f.cliente_nombre ?? '',
        total: 0,
        notas: [],
      }
      porRetiro.set(f.retiro_id, g)
    }
    g.total += Number(f.total) || 0
    if (f.creado_en < g.creado_en) g.creado_en = f.creado_en
    g.notas.push({ id: f.id, numero: f.numero, total: f.total, items: (f.items ?? []) as RetiroItem[] })
  }
  return [...porRetiro.values()].sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1))
}

/** Autoriza el retiro: la nota sale con la firma y va a la cola de la oficina. */
export async function aprobarRetiro(retiroId: string): Promise<void> {
  const { error } = await supabase.rpc('aprobar_retiro', { p_retiro_id: retiroId })
  if (error) throw error
}

/** Rechaza el retiro, con un motivo que ve el vendedor. */
export async function rechazarRetiro(retiroId: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('rechazar_retiro', { p_retiro_id: retiroId, p_motivo: motivo })
  if (error) throw error
}
