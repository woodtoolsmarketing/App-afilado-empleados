import { formatearFechaCorta, formatearPesos } from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import {
  aprobarRetiro,
  rechazarRetiro,
  retirosParaAprobar,
  type NotaDeRetiro,
  type RetiroPanel,
} from '../servicios/retiros'
import { MiFirma } from '../componentes/MiFirma'

/**
 * "Retiros a autorizar" (#2)
 *
 * Lo ve quien autoriza retiros (hoy Ariel, gateado por `aprueba_retiros` en App).
 * Cuando un vendedor marca una nota como "se retira el día de hoy", aparece acá
 * con sus ítems. Se autoriza —la nota sale con la firma y va a la cola de la
 * oficina— o se rechaza con un motivo que el vendedor ve en sus pendientes.
 */
export function PaginaRetiros() {
  const cliente = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['retiros-panel'],
    queryFn: retirosParaAprobar,
    refetchInterval: 30_000,
  })

  function invalidar() {
    void cliente.invalidateQueries({ queryKey: ['retiros-panel'] })
    void cliente.invalidateQueries({ queryKey: ['retiros-para-aprobar-count'] })
  }

  const aprobar = useMutation({
    mutationFn: (retiroId: string) => aprobarRetiro(retiroId),
    onSuccess: invalidar,
    onError: (e: Error) => window.alert('No se pudo autorizar: ' + e.message),
  })

  const rechazar = useMutation({
    mutationFn: ({ retiroId, motivo }: { retiroId: string; motivo: string }) =>
      rechazarRetiro(retiroId, motivo),
    onSuccess: invalidar,
    onError: (e: Error) => window.alert('No se pudo rechazar: ' + e.message),
  })

  const retiros = data ?? []

  return (
    <div className="pagina">
      <header className="pagina-titulo">
        <h1>Retiros a autorizar {retiros.length > 0 ? <span className="globo">{retiros.length}</span> : null}</h1>
        <p className="subtitulo">
          "Se retira el día de hoy": autorizá (sale con tu firma y va a la cola de la oficina) o rechazá con un motivo.
        </p>
      </header>

      {/* Cada aprobador carga/cambia su propia firma desde acá (se guarda en su
          perfil y se estampa en las notas que autoriza). */}
      <div style={{ marginBottom: 16 }}>
        <MiFirma />
      </div>

      {isLoading ? (
        <p>Buscando retiros…</p>
      ) : error ? (
        <p style={{ color: 'var(--rojo, #c0392b)' }}>No pudimos consultar los retiros. Revisá la conexión.</p>
      ) : retiros.length === 0 ? (
        <p className="vacio">No hay retiros esperando autorización.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {retiros.map((r) => (
            <TarjetaRetiro
              key={r.retiro_id}
              retiro={r}
              alAprobar={() => aprobar.mutate(r.retiro_id)}
              alRechazar={(motivo) => rechazar.mutate({ retiroId: r.retiro_id, motivo })}
              ocupado={
                (aprobar.isPending && aprobar.variables === r.retiro_id) ||
                (rechazar.isPending && rechazar.variables?.retiroId === r.retiro_id)
              }
            />
          ))}
        </div>
      )}
    </div>
  )
}

function TarjetaRetiro({
  retiro,
  alAprobar,
  alRechazar,
  ocupado,
}: {
  retiro: RetiroPanel
  alAprobar: () => void
  alRechazar: (motivo: string) => void
  ocupado: boolean
}) {
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')

  return (
    <div
      style={{
        border: '2px solid var(--borde, #333)',
        borderRadius: 8,
        padding: 16,
        background: 'var(--campo-blanco, #fff)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <strong style={{ fontSize: '1.05rem' }}>{retiro.vendedor_nombre || 'Vendedor'}</strong>
        <span style={{ color: 'var(--tinta-tenue, #888)', fontSize: '.85rem' }}>
          {formatearFechaCorta(retiro.creado_en)}
        </span>
      </div>
      <div style={{ marginTop: 4, fontWeight: 600 }}>{retiro.cliente_nombre || 'Sin cliente'}</div>
      {retiro.total ? (
        <div style={{ marginTop: 2, color: 'var(--tinta, #222)' }}>{formatearPesos(retiro.total)}</div>
      ) : null}

      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {retiro.notas.map((n) => (
          <NotaRevision key={n.id} nota={n} />
        ))}
      </div>

      {rechazando ? (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Motivo del rechazo (lo ve el vendedor)…"
            rows={2}
            style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid var(--borde, #999)' }}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="chico"
              disabled={ocupado}
              onClick={() => {
                if (!motivo.trim()) {
                  window.alert('Escribí el motivo del rechazo, para que el vendedor sepa qué corregir.')
                  return
                }
                alRechazar(motivo.trim())
              }}
              style={{ background: 'var(--rojo, #c0392b)', color: '#fff' }}
            >
              Confirmar rechazo
            </button>
            <button className="chico" onClick={() => { setRechazando(false); setMotivo('') }}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
          <button
            className="chico"
            disabled={ocupado}
            onClick={alAprobar}
            style={{ background: 'var(--verde, #2e7d32)', color: '#fff' }}
          >
            {ocupado ? 'Procesando…' : '✓ Autorizar'}
          </button>
          <button className="chico" disabled={ocupado} onClick={() => setRechazando(true)}>
            ✕ Rechazar
          </button>
        </div>
      )}
    </div>
  )
}

function NotaRevision({ nota }: { nota: NotaDeRetiro }) {
  const items = nota.items ?? []
  return (
    <div style={{ border: '1px solid var(--borde-sutil, #ddd)', borderRadius: 6, padding: 8 }}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>
        Nota {nota.numero ? `Nº ${nota.numero}` : '(pendiente de número)'}
      </div>
      {items.length === 0 ? (
        <div style={{ color: 'var(--tinta-tenue, #888)', fontSize: '.85rem' }}>Sin renglones</div>
      ) : (
        <table style={{ width: '100%', fontSize: '.85rem', borderCollapse: 'collapse' }}>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td style={{ padding: '2px 6px', whiteSpace: 'nowrap', color: 'var(--tinta-suave, #555)' }}>
                  {it.cantidad != null && it.cantidad !== '' ? `${it.cantidad}×` : ''}
                </td>
                <td style={{ padding: '2px 6px' }}>
                  {it.detalle || [it.servicio, it.herramienta].filter(Boolean).join(' ') || '—'}
                </td>
                <td style={{ padding: '2px 6px', whiteSpace: 'nowrap', color: 'var(--tinta-tenue, #888)' }}>
                  {it.codigo_computo || ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
