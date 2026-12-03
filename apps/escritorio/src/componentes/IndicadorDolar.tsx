import { useQuery } from '@tanstack/react-query'

import { obtenerCotizacion } from '../servicios/notasPedido'

/**
 * El dólar oficial EN VIVO, como pastilla en la barra lateral.
 *
 * Espejo del indicador del móvil (`apps/movil/.../IndicadorDolar`): reusa
 * `obtenerCotizacion` (el mismo edge `cotizacion-dolar` que la nota de pedido),
 * que devuelve el valor cacheado del día que el monitor del dólar refresca solo
 * cada 30 min en días hábiles. Por eso NO se consulta la fuente externa a cada
 * rato: se lee ese cache con react-query y una sola query (misma `queryKey`) se
 * comparte con cualquier pantalla que lo pida.
 *
 * En hover muestra venta/compra/fecha. Mientras no hay dato (cargando o sin
 * sesión) no se dibuja nada, para no dejar un hueco en la barra.
 */

const miles = (n: number) => Math.round(n).toLocaleString('es-AR')

export function IndicadorDolar() {
  const { data } = useQuery({
    queryKey: ['dolar-en-vivo'],
    queryFn: () => obtenerCotizacion(),
    staleTime: 30 * 60 * 1000, // 30 min: el monitor lo refresca solo
    refetchInterval: 30 * 60 * 1000, // se mantiene al día con el panel abierto
    refetchOnWindowFocus: true, // y al volver a la ventana
    retry: 1,
  })

  if (!data) return null

  const detalle =
    `Dólar oficial — Venta: $ ${miles(data.venta)}` +
    (data.compra ? ` · Compra: $ ${miles(data.compra)}` : '') +
    ` · ${data.fecha}` +
    (data.aproximada ? ' (última cotización disponible)' : '')

  return (
    <div className="pastilla-dolar" title={detalle}>
      <span className="pastilla-dolar-etiqueta">USD</span>
      <span className="pastilla-dolar-valor">$ {miles(data.venta)}</span>
    </div>
  )
}
