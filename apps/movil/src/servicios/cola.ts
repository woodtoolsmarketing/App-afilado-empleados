import { supabase } from '../nucleo/supabase'

/**
 * Mandar cosas a la cola de impresión de la oficina y ver dónde quedaron.
 *
 * El vendedor manda el rol o las cobranzas "a la oficina": entran a
 * `ordenes_impresion` y la PC de la oficina las imprime sola (el agente). No
 * importa si el teléfono está cerca de la impresora: el papel lo saca el
 * servidor. La nota ya tenía su propio `encolarImpresion` (en `notasPedido.ts`);
 * acá van el rol y las cobranzas sueltas, y "mi cola" con la posición.
 */

export interface EnCola {
  encolada: boolean
  /** Por qué no entró (ya estaba, sin sesión). */
  motivo?: string
}

/** Código de violación de índice único de Postgres: ya hay una orden viva igual. */
const YA_ENCOLADA = '23505'

async function encolar(tipo: 'rol' | 'cobranzas', fecha: string): Promise<EnCola> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const quien = session?.user.id
  if (!quien) return { encolada: false, motivo: 'No hay sesión.' }

  const { error } = await supabase
    .from('ordenes_impresion')
    .insert({ tipo, pedida_por: quien, parametros: { fecha } })

  if (!error) return { encolada: true }
  // El índice único `ordenes_impresion_una_por_fecha` rechaza una segunda orden
  // viva del mismo tipo+fecha: tocar dos veces no manda dos.
  if ((error as { code?: string }).code === YA_ENCOLADA) {
    return { encolada: false, motivo: 'Ya está en la cola de la oficina.' }
  }
  throw error
}

/** Manda el rol de visita de una fecha a la cola de la oficina. */
export function encolarRol(fecha: string): Promise<EnCola> {
  return encolar('rol', fecha)
}

/** Manda la rendición de cobranzas de una fecha a la cola de la oficina. */
export function encolarCobranzas(fecha: string): Promise<EnCola> {
  return encolar('cobranzas', fecha)
}

export interface OrdenEnMiCola {
  id: string
  tipo: 'nota' | 'rol' | 'cobranzas'
  estado: 'pendiente' | 'imprimiendo'
  creado_en: string
  /** Puesto en la cola global (1 = el próximo en salir). Para 'imprimiendo' no se muestra. */
  posicion: number
  total_en_cola: number
  /** "Rol de visita del 15/10", "Cobranzas del 14/10", "Nota de …". */
  descripcion: string
}

/**
 * Lo que este vendedor tiene en la cola, con su posición.
 *
 * `mi_cola_de_impresion` es SECURITY DEFINER: para la posición cuenta los
 * pendientes de TODOS, que el vendedor no puede ver por RLS.
 */
export async function miColaDeImpresion(): Promise<OrdenEnMiCola[]> {
  const { data, error } = await supabase.rpc('mi_cola_de_impresion')
  if (error) throw error
  return (data ?? []) as unknown as OrdenEnMiCola[]
}

/**
 * El vendedor saca de la cola algo PROPIO que no hace falta imprimir (una nota
 * que ya resolvió, un rol o cobranza que mandó de más).
 *
 * Sólo las propias y PENDIENTES: la policy RLS `ordenes_impresion_cancelar_propia`
 * ya lo acota (pedida_por = auth.uid() + estado 'pendiente' → 'cancelada'), así que
 * no hace falta ninguna función con privilegios. No borra la fila ni toca la
 * nota/cobro: sólo saca el pedido de papel. Una que ya empezó a imprimirse
 * ('imprimiendo') no se puede cancelar: no matchea y no pasa nada.
 *
 * Devuelve false si no quitó nada (ya empezó a imprimirse o se resolvió entre
 * medio): el llamador refresca y avisa.
 */
export async function cancelarMiOrden(id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('ordenes_impresion')
    .update({ estado: 'cancelada' })
    .eq('id', id)
    .eq('estado', 'pendiente')
    .select('id')
  if (error) throw error
  return (data?.length ?? 0) > 0
}

/** Un rol que este vendedor ya mandó a imprimir y que la oficina resolvió. */
export interface RolImpreso {
  id: string
  /** Fecha del rol (YYYY-MM-DD), de `parametros.fecha`. */
  fecha: string
  estado: 'impresa' | 'fallida' | 'cancelada'
  creado_en: string
  resuelta_en: string | null
  motivo_fallo: string | null
}

/**
 * El historial de roles que este vendedor mandó a la oficina (#8).
 *
 * Sólo los YA resueltos: los que siguen en la cola (pendiente/imprimiendo) salen
 * en "Mis impresiones" con su puesto, así que no se repiten acá. La RLS de
 * `ordenes_impresion` ya acota a las propias (`pedida_por = auth.uid()`), así que
 * no hace falta ninguna función con privilegios. Reimprimir es volver a encolar
 * el rol de esa fecha (`encolarRol`), que vuelve a la cola de la oficina.
 */
export async function historialDeRolesPropio(): Promise<RolImpreso[]> {
  const { data, error } = await supabase
    .from('ordenes_impresion')
    .select('id, estado, creado_en, resuelta_en, motivo_fallo, parametros')
    .eq('tipo', 'rol')
    .in('estado', ['impresa', 'fallida', 'cancelada'])
    .order('creado_en', { ascending: false })
    .limit(30)
  if (error) throw error
  return (
    (data ?? []) as Array<{
      id: string
      estado: RolImpreso['estado']
      creado_en: string
      resuelta_en: string | null
      motivo_fallo: string | null
      parametros: { fecha?: string } | null
    }>
  ).map((o) => ({
    id: o.id,
    estado: o.estado,
    creado_en: o.creado_en,
    resuelta_en: o.resuelta_en,
    motivo_fallo: o.motivo_fallo,
    fecha: o.parametros?.fecha ?? '',
  }))
}
