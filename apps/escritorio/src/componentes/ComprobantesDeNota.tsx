import { useQuery } from '@tanstack/react-query'
import type { ComprobanteNota } from '@woodtools/compartido'

import { supabase } from '../nucleo/supabase'

const BUCKET = 'comprobantes-notas'
const VIGENCIA_SEGUNDOS = 3600
/** Menos que la hora que dura la firma, para no servir un enlace vencido. */
const STALE_MS = 3_000_000
const LADO_MINIATURA = 64
const RADIO = 6
const GAP = 6
const FUENTE_CHICA = 12
const OPACIDAD_TENUE = 0.6

/**
 * Los comprobantes de pago (foto/PDF) adjuntos a una nota, para la oficina.
 *
 * El bucket es privado, así que se piden URLs firmadas de vida corta. La foto
 * abre en grande al tocarla; el PDF abre (o se baja) en otra pestaña. Es el
 * espejo de `AdjuntosDelReporte`, con su mismo criterio.
 */
export function ComprobantesDeNota({
  comprobantes,
}: {
  comprobantes: ComprobanteNota[] | null | undefined
}) {
  const lista = comprobantes ?? []
  const rutas = lista.map((c) => c.ruta)

  const { data: urls } = useQuery({
    queryKey: ['comprobantes-nota', rutas.join('|')],
    queryFn: async () => {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(rutas, VIGENCIA_SEGUNDOS)
      const porRuta = new Map((data ?? []).map((d) => [d.path ?? '', d.signedUrl]))
      return lista.map((c) => ({ ...c, url: porRuta.get(c.ruta) ?? null }))
    },
    enabled: rutas.length > 0,
    staleTime: STALE_MS,
  })

  if (rutas.length === 0) return null
  if (!urls) return <small style={{ opacity: OPACIDAD_TENUE }}>Cargando comprobante…</small>

  const visibles = urls.filter((c) => Boolean(c.url))

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: GAP, marginTop: GAP }}>
      {visibles.map((c, i) =>
        c.tipo === 'foto' ? (
          <a key={i} href={c.url ?? undefined} target="_blank" rel="noreferrer" title="Abrir el comprobante">
            <img
              src={c.url ?? undefined}
              alt="Comprobante de transferencia"
              style={{
                width: LADO_MINIATURA,
                height: LADO_MINIATURA,
                objectFit: 'cover',
                borderRadius: RADIO,
                border: '1px solid rgba(0,0,0,0.15)',
              }}
            />
          </a>
        ) : (
          <a
            key={i}
            href={c.url ?? undefined}
            target="_blank"
            rel="noreferrer"
            title="Abrir el PDF"
            style={{ fontSize: FUENTE_CHICA }}
          >
            📄 {c.nombre ?? 'Comprobante.pdf'}
          </a>
        ),
      )}
    </div>
  )
}
