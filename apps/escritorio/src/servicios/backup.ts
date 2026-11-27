import { supabase } from '../nucleo/supabase'

/**
 * Backup de los datos operativos (admin). Exporta por rango de fechas: notas de
 * pedido (+ renglones), roles hechos (roles_visita + paradas + visitas),
 * cobranzas y modificaciones de clientes. El objetivo es poder reestablecer la
 * app si Supabase tiene un problema, sin perder lo cargado.
 *
 * El restore corre con los triggers apagados (en la RPC `restaurar_backup`, vía
 * session_replication_role) para NO re-numerar las notas ni re-descontar stock, y
 * con ON CONFLICT (id) DO NOTHING: nunca pisa lo que ya está, sólo rellena lo que
 * falta. Las tablas de base (clientes, perfiles, catálogo) no se tocan: el backup
 * asume que siguen ahí.
 */

/** Las tablas del backup, en ORDEN de FK (así el .sql restaura sin conflictos). */
export const TABLAS_BACKUP = [
  'roles_visita',
  'paradas',
  'visitas',
  'notas_pedido',
  'notas_pedido_items',
  'cobranzas',
  'clientes_modificaciones',
] as const

export interface Backup {
  meta?: { desde?: string; hasta?: string; generado_en?: string; version?: number }
  [tabla: string]: unknown
}

export async function exportarBackup(desde: string, hasta: string): Promise<Backup> {
  const { data, error } = await supabase.rpc('exportar_backup', { p_desde: desde, p_hasta: hasta })
  if (error) throw error
  return (data ?? {}) as Backup
}

export async function restaurarBackup(datos: Backup): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('restaurar_backup', { p_datos: datos })
  if (error) throw error
  return (data ?? {}) as Record<string, number>
}

/** Cuántas filas trae el backup por tabla. */
export function contarBackup(b: Backup): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of TABLAS_BACKUP) out[t] = Array.isArray(b[t]) ? (b[t] as unknown[]).length : 0
  return out
}

/**
 * Arma el `.sql` restaurable (para pegar en el SQL Editor de Supabase). Embebe
 * los datos como JSON y restaura con `jsonb_populate_recordset`: así no hay que
 * formatear columna por columna (uuid, fecha, jsonb, arrays) y los tipos quedan
 * bien. Corre con los triggers apagados, igual que la RPC.
 */
export function backupASql(b: Backup): string {
  const l: string[] = [
    '-- Backup WoodTools — restaurá pegando TODO esto en el SQL Editor de Supabase.',
    `-- Rango: ${b.meta?.desde ?? '?'} a ${b.meta?.hasta ?? '?'} · generado: ${b.meta?.generado_en ?? '?'}`,
    'begin;',
    '-- Triggers apagados: no re-numera notas ni re-descuenta stock. No pisa lo que ya está.',
    'set local session_replication_role = replica;',
    '',
  ]
  for (const t of TABLAS_BACKUP) {
    const filas = Array.isArray(b[t]) ? (b[t] as unknown[]) : []
    if (filas.length === 0) continue
    const json = JSON.stringify(filas)
    l.push(
      `insert into public.${t} select * from jsonb_populate_recordset(null::public.${t}, $wtbackup$${json}$wtbackup$::jsonb) on conflict (id) do nothing;`,
    )
  }
  l.push('', 'set local session_replication_role = default;', 'commit;', '')
  return l.join('\n')
}

/** Baja un archivo de texto desde el navegador (Electron). */
export function descargar(nombre: string, contenido: string, tipo = 'text/plain'): void {
  const blob = new Blob([contenido], { type: `${tipo};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
