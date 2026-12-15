/**
 * Las piezas compartidas de "transferencia bancaria + comprobante" de la nota
 * de pedido.
 *
 * Vive aparte de `notas-pedido.ts` a propósito: son dos agregados chicos (un
 * relabel de presentación para el panel y el tipo del adjunto) que no tienen
 * por qué cargar con el resto del motor de la nota.
 */

import { ETIQUETA_CONDICION_VENTA, type CondicionVenta } from './notas-pedido'
import type { TipoNotaPedido } from './tipos'

/**
 * Cómo se rotula la condición de venta en las pantallas de GESTIÓN del panel.
 *
 * La transferencia bancaria se contabiliza en dos cuentas distintas según el
 * tipo de comprobante: "A cuenta 1" para la factura y "A cuenta 2" para el
 * presupuesto. Esto es un relabel de PRESENTACIÓN —el dato guardado sigue
 * siendo `transferencia`, y la nota del vendedor y el impreso siguen diciendo
 * "Transferencia bancaria"—, igual que `etiquetasDeRolVisibles`. Sólo lo usa el
 * panel; el resto de las condiciones se rotulan como siempre.
 */
export function etiquetaCondicionPanel(
  condicion: CondicionVenta | null,
  tipoNota: TipoNotaPedido | null,
): string {
  if (!condicion) return ''
  if (condicion === 'transferencia') {
    if (tipoNota === 'factura') return 'A cuenta 1'
    if (tipoNota === 'presupuesto') return 'A cuenta 2'
  }
  return ETIQUETA_CONDICION_VENTA[condicion]
}

/**
 * Un comprobante adjunto a la nota de pedido: una foto o un PDF del pago.
 *
 * `ruta` es el object path dentro del bucket `comprobantes-notas`, no una URL:
 * se firma al leer, igual que los adjuntos de los reportes. Es OPCIONAL —la
 * nota se emite sin él— y está pensado sobre todo para la transferencia
 * bancaria, donde el vendedor adjunta el ticket de la transferencia.
 */
export interface ComprobanteNota {
  tipo: 'foto' | 'pdf'
  ruta: string
  /** Nombre original del archivo, si el selector lo dio (sobre todo el PDF). */
  nombre?: string
}
