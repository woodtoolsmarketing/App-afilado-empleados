import { formatearFechaCorta, formatearPesos } from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import {
  aprobarRetiro,
  codigosRenglonRetiro,
  rechazarRetiro,
  retirosParaAprobar,
  textoRenglonRetiro,
  type NotaDeRetiroPendiente,
  type RetiroPanel,
} from '../servicios/retiros'
import { EditorNota, type NotaParaEditar } from './EditorNota'
import { MiFirma } from '../componentes/MiFirma'

/**
 * "Retiros a autorizar" (#2)
 *
 * La lista de retiros ("se retira el día de hoy") que esperan autorización.
 * Quien firma (`aprueba_retiros`) la ve con acciones: autoriza —la nota sale con
 * su firma y va a la cola de la oficina— o rechaza con un motivo que el vendedor
 * ve en sus pendientes, y carga su firma desde acá. Quien sólo tiene `ve_retiros`
 * (#27/#77) la ve en SÓLO LECTURA, para seguimiento: sin firma ni botones (y el
 * backend igual gatea aprobar/rechazar por `aprueba_retiros`).
 */
export function PaginaRetiros({ soloLectura = false }: { soloLectura?: boolean }) {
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

  // #2: el que autoriza puede corregir la NP ANTES de autorizarla. Abre el mismo
  // editor completo del panel (admin); al guardar, la lista se refresca con los
  // cambios y recién ahí decide autorizar o rechazar. Los que sólo miran
  // (ve_retiros) no editan.
  const [editando, setEditando] = useState<NotaParaEditar | null>(null)

  const retiros = data ?? []

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>
            Retiros a autorizar{' '}
            {retiros.length > 0 ? <span className="globo">{retiros.length}</span> : null}
          </h1>
          <p>
            {soloLectura
              ? 'Los retiros marcados “se retira el día de hoy” que esperan autorización. Los aprueba o rechaza quien firma; acá los ves para seguimiento.'
              : '“Se retira el día de hoy”: autorizá (sale con tu firma y va a la cola de la oficina) o rechazá con un motivo.'}
          </p>
        </div>
      </header>

      {/* Cada aprobador carga/cambia su propia firma desde acá (se guarda en su
          perfil y se estampa en las notas que autoriza). Quien sólo mira no firma. */}
      {!soloLectura && (
        <div style={{ marginBottom: 16 }}>
          <MiFirma />
        </div>
      )}

      {isLoading ? (
        <p className="vacio">Buscando retiros…</p>
      ) : error ? (
        <div className="aviso error" role="alert">
          No pudimos consultar los retiros. Revisá la conexión.
        </div>
      ) : retiros.length === 0 ? (
        <p className="vacio">No hay retiros esperando autorización.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {retiros.map((r) => (
            <TarjetaRetiro
              key={r.retiro_id}
              retiro={r}
              soloLectura={soloLectura}
              alEditar={soloLectura ? undefined : (n) => setEditando(n)}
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

      {editando && (
        <EditorNota
          nota={editando}
          alCerrar={() => setEditando(null)}
          alGuardado={() => {
            setEditando(null)
            invalidar()
          }}
        />
      )}
    </>
  )
}

function TarjetaRetiro({
  retiro,
  soloLectura,
  alEditar,
  alAprobar,
  alRechazar,
  ocupado,
}: {
  retiro: RetiroPanel
  soloLectura: boolean
  alEditar?: (n: NotaParaEditar) => void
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
          <NotaRevision key={n.id} nota={n} alEditar={alEditar} />
        ))}
      </div>

      {/* Las acciones son sólo para quien autoriza; el que mira (ve_retiros) no
          las ve, y el backend igual gatea aprobar/rechazar por aprueba_retiros. */}
      {!soloLectura &&
        (rechazando ? (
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
        ))}
    </div>
  )
}

function NotaRevision({
  nota,
  alEditar,
}: {
  nota: NotaDeRetiroPendiente
  alEditar?: (n: NotaParaEditar) => void
}) {
  const items = nota.items ?? []
  return (
    <div style={{ border: '1px solid var(--borde-sutil, #ddd)', borderRadius: 6, padding: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ fontWeight: 600 }}>
          Nota {nota.numero ? `Nº ${nota.numero}` : '(pendiente de número)'}
        </span>
        {/* Corregir la NP antes de autorizarla: abre el editor completo del panel. */}
        {alEditar ? (
          <button
            className="chico"
            title="Corregir la nota antes de autorizarla"
            onClick={() =>
              alEditar({
                id: nota.id,
                numero: nota.numero,
                vendedor_numero: nota.vendedor_numero,
                estado: nota.estado,
                impresa_en: nota.impresa_en,
              })
            }
          >
            ✎ Editar
          </button>
        ) : null}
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
                <td style={{ padding: '2px 6px' }}>{textoRenglonRetiro(it)}</td>
                <td style={{ padding: '2px 6px', whiteSpace: 'nowrap', color: 'var(--tinta-tenue, #888)' }}>
                  {codigosRenglonRetiro(it)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
