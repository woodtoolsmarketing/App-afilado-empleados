/**
 * Recibos internos del pañol (control mensual del stock de los vendedores).
 *
 * Espejo de la tabla `recibos_internos` y de `vista_recibos_internos`. La lógica
 * de la próxima fecha vive acá para que el panel la muestre al instante al cargar;
 * el RPC `crear_recibo_interno` la recalcula igual del lado del servidor con
 * `public.recibo_proxima_fecha`, que es la fuente de verdad.
 */

/**
 * Los vendedores del desplegable de recibos internos (lista fija pedida). No son
 * los perfiles del sistema: incluye canales ("WoodTools", "Mercado Libre"), así
 * que es una lista propia, no `perfiles`.
 */
export const VENDEDORES_RECIBOS = [
  'Jonatan',
  'Quevedo',
  'Alan',
  'Nicolas',
  'Golik',
  'Ariel',
  'Sebastian',
  'WoodTools',
  'Bertolazzi',
  'Sergio Martinez',
  'Jorge',
  'Mercado Libre',
] as const

export type VendedorRecibo = (typeof VENDEDORES_RECIBOS)[number]

/**
 * El número de vendedor de cada uno, para mostrarlo al lado del nombre y poder
 * categorizar los recibos por vendedor.
 *
 * Los pasó la oficina; NO salen de `perfiles` (la lista incluye canales como
 * "WoodTools" y "Mercado Libre", y algún número es propio del depósito), así que
 * viven acá a mano, igual que la lista de nombres. Si algún día se agrega un
 * vendedor sin número, se lo puede dejar afuera de este mapa y la etiqueta cae
 * sola al nombre solo.
 */
export const CODIGO_VENDEDOR_RECIBO: Partial<Record<VendedorRecibo, string>> = {
  Jonatan: '16',
  Quevedo: '3',
  Alan: '4',
  Nicolas: '15',
  Golik: '5',
  Ariel: '12',
  Sebastian: '2',
  WoodTools: '0',
  Bertolazzi: '17',
  'Sergio Martinez': '12100',
  Jorge: '18',
  'Mercado Libre': '1',
}

/**
 * 'Nombre (código)' para el desplegable y la lista. Toma un string cualquiera
 * (un recibo viejo puede tener un vendedor que ya no está en la lista); si no
 * hay código, devuelve el nombre solo.
 */
export function etiquetaVendedorRecibo(nombre: string): string {
  const codigo = (CODIGO_VENDEDOR_RECIBO as Record<string, string | undefined>)[nombre]
  return codigo ? `${nombre} (${codigo})` : nombre
}

/**
 * El estado se calcula en la vista (no se guarda). Acá su tipo y su etiqueta:
 * pendiente → por_vencer (faltando 10 días, "1 semana y 3 días") → vencido; o
 * cumplido cuando el pañol lo marca.
 */
export type EstadoRecibo = 'pendiente' | 'por_vencer' | 'vencido' | 'cumplido'

export const ETIQUETA_ESTADO_RECIBO: Record<EstadoRecibo, string> = {
  pendiente: 'Pendiente',
  por_vencer: 'Por vencer',
  vencido: 'Vencido',
  cumplido: 'Cumplido',
}

/** Una fila de `vista_recibos_internos` (la tabla más `dias_restantes` y `estado`). */
export interface ReciboInterno {
  id: string
  numero: string
  vendedor: string
  /** 'YYYY-MM-DD' */
  fecha_cargado: string
  /** 'YYYY-MM-DD' */
  fecha_finalizacion: string
  observaciones: string | null
  cumplido: boolean
  cumplido_en: string | null
  cumplido_por: string | null
  avisado_en: string | null
  creado_por: string | null
  creado_en: string
  actualizado_en: string
  /** Días hasta la finalización (0 o negativo = ya vencido: el día mismo cuenta). */
  dias_restantes: number
  estado: EstadoRecibo
}

/** Faltando esta cantidad de días (o menos), el estado pasa a "por vencer". */
export const RECIBO_DIAS_POR_VENCER = 10

/**
 * La próxima fecha de actualización: `desde` + 1 mes; si cae sábado o domingo,
 * se corre al VIERNES anterior. Espejo exacto de `public.recibo_proxima_fecha`.
 *
 * Trabaja con 'YYYY-MM-DD' (sin horas, para no cruzar husos). El "+1 mes" imita
 * a Postgres: si el día no existe en el mes destino (31 → un mes de 30/28), se
 * recorta al último día de ese mes, en vez de desbordar al mes siguiente.
 */
export function proximaFechaRecibo(desde: string): string {
  const [a, m, d] = desde.split('-').map(Number)
  if (!a || !m || !d) return desde

  const diaObjetivo = d
  // Primero al día 1 del mes destino, para que el ajuste de día no desborde.
  const fecha = new Date(a, m - 1 + 1, 1)
  // Último día del mes destino (día 0 del mes siguiente).
  const ultimoDia = new Date(fecha.getFullYear(), fecha.getMonth() + 1, 0).getDate()
  fecha.setDate(Math.min(diaObjetivo, ultimoDia))

  // getDay(): 0 = domingo … 6 = sábado.
  const dow = fecha.getDay()
  if (dow === 6) fecha.setDate(fecha.getDate() - 1) // sábado → viernes
  else if (dow === 0) fecha.setDate(fecha.getDate() - 2) // domingo → viernes

  const yy = fecha.getFullYear()
  const mm = String(fecha.getMonth() + 1).padStart(2, '0')
  const dd = String(fecha.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** El 'YYYY-MM-DD' de hoy en hora de Argentina (UTC−3), para fijar el cargado. */
export function hoyISORecibo(): string {
  const ahora = new Date()
  const art = new Date(ahora.getTime() - 3 * 60 * 60 * 1000)
  return art.toISOString().slice(0, 10)
}
