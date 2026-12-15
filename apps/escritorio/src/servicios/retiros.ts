import { supabase, tokenDeSesion } from '../nucleo/supabase'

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
  descripcion: string | null
  cantidad: number | string | null
  servicio: string | null
  herramienta: string | null
  codigo_herramienta: string | null
  codigos_computo: string[] | null
}

/** Texto principal de un renglón del retiro (lo que se lee en la lista). */
export function textoRenglonRetiro(it: RetiroItem): string {
  return (
    (it.descripcion ?? '').trim() ||
    [it.servicio, it.herramienta].filter(Boolean).join(' ') ||
    '—'
  )
}

/** Los códigos de un renglón: el de la herramienta y los de cómputo (afilado). */
export function codigosRenglonRetiro(it: RetiroItem): string {
  return [it.codigo_herramienta, ...(it.codigos_computo ?? [])]
    .map((c) => (c ?? '').trim())
    .filter(Boolean)
    .join(' · ')
}

/** Ordena los renglones de una nota por su `orden` (como salen en el papel). */
function ordenarItems(items: unknown): RetiroItem[] {
  return ((items ?? []) as Array<RetiroItem & { orden?: number }>)
    .slice()
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
}

export interface NotaDeRetiro {
  id: string
  numero: number | null
  total: number | null
  items: RetiroItem[]
}

/**
 * Una nota de un retiro PENDIENTE, con lo mínimo que el editor del panel
 * (`EditorNota` / `NotaParaEditar`) necesita para abrirla y corregirla antes de
 * autorizar. El historial sólo se mira, así que no las trae: va aparte.
 */
export interface NotaDeRetiroPendiente extends NotaDeRetiro {
  vendedor_numero: string | null
  estado: string
  impresa_en: string | null
}

export interface RetiroPanel {
  retiro_id: string
  creado_en: string
  vendedor_nombre: string
  cliente_nombre: string
  total: number
  notas: NotaDeRetiroPendiente[]
}

export async function retirosParaAprobar(): Promise<RetiroPanel[]> {
  const { data, error } = await supabase
    .from('notas_pedido')
    .select(
      'id, numero, retiro_id, creado_en, cliente_nombre, total, vendedor_numero, estado, impresa_en,' +
        ' vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo),' +
        ' items:notas_pedido_items(orden, descripcion, cantidad, servicio, herramienta, codigo_herramienta, codigos_computo)',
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
    g.notas.push({
      id: f.id,
      numero: f.numero,
      vendedor_numero: f.vendedor_numero ?? null,
      estado: f.estado,
      impresa_en: f.impresa_en ?? null,
      total: f.total,
      items: ordenarItems(f.items),
    })
  }
  return [...porRetiro.values()].sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1))
}

/** Un retiro ya autorizado, para el historial (lectura). */
export interface RetiroHistorial {
  retiro_id: string
  creado_en: string
  aprobacion_en: string | null
  vendedor_nombre: string
  aprobador_nombre: string
  cliente_nombre: string
  total: number
  notas: NotaDeRetiro[]
}

/**
 * Historial de retiros autorizados (#2), lado del panel.
 *
 * Las notas "se retira el día de hoy" que ya se aprobaron, agrupadas por retiro
 * (las hermanas de un mismo pedido), más nuevas primero por fecha de aprobación.
 * Es de sólo lectura: lo ven quien autoriza retiros y los usuarios con el
 * permiso `ve_retiros` (hoy Admin Master #27 y Verónica #77). La RLS
 * ya deja a la oficina leer todas las notas, así que sale de una consulta
 * directa, igual que la lista de pendientes.
 */
export async function historialRetiros(): Promise<RetiroHistorial[]> {
  const { data, error } = await supabase
    .from('notas_pedido')
    .select(
      'id, numero, retiro_id, creado_en, aprobacion_en, cliente_nombre, total,' +
        ' vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo),' +
        ' aprobador:perfiles!notas_pedido_aprobacion_por_fkey(nombre_completo),' +
        ' items:notas_pedido_items(orden, descripcion, cantidad, servicio, herramienta, codigo_herramienta, codigos_computo)',
    )
    .eq('aprobacion', 'aprobada')
    .order('aprobacion_en', { ascending: false })
  if (error) throw error

  const filas = (data ?? []) as Array<Record<string, any>>
  const porRetiro = new Map<string, RetiroHistorial>()
  for (const f of filas) {
    // Una nota de retiro siempre trae retiro_id; si faltara, la agrupamos por su
    // propio id para no perderla del historial.
    const clave = (f.retiro_id as string) ?? (f.id as string)
    let g = porRetiro.get(clave)
    if (!g) {
      g = {
        retiro_id: clave,
        creado_en: f.creado_en,
        aprobacion_en: f.aprobacion_en ?? null,
        vendedor_nombre: f.vendedor?.nombre_completo ?? '',
        aprobador_nombre: f.aprobador?.nombre_completo ?? '',
        cliente_nombre: f.cliente_nombre ?? '',
        total: 0,
        notas: [],
      }
      porRetiro.set(clave, g)
    }
    g.total += Number(f.total) || 0
    if (f.creado_en < g.creado_en) g.creado_en = f.creado_en
    // La fecha de aprobación del grupo es la más reciente de sus notas.
    if (f.aprobacion_en && (!g.aprobacion_en || f.aprobacion_en > g.aprobacion_en)) {
      g.aprobacion_en = f.aprobacion_en
    }
    g.notas.push({ id: f.id, numero: f.numero, total: f.total, items: ordenarItems(f.items) })
  }
  return [...porRetiro.values()].sort((a, b) => {
    const fa = a.aprobacion_en ?? a.creado_en
    const fb = b.aprobacion_en ?? b.creado_en
    return fa < fb ? 1 : -1
  })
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
  // Avisarle al vendedor por push, para que lo vea sin tener que entrar a mirar y
  // pueda corregirlo y volver a pedir autorización. Best-effort: si no tiene token
  // o no hay señal, el rechazo ya quedó y lo ve igual en sus notas pendientes.
  try {
    await supabase.functions.invoke('avisar-retiro-rechazado', {
      headers: { Authorization: `Bearer ${await tokenDeSesion()}` },
      body: { retiroId },
    })
  } catch {
    /* el aviso es un agregado, no un requisito */
  }
}
