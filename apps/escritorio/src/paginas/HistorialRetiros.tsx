import { formatearFechaCorta, formatearHora, formatearPesos } from '@woodtools/compartido'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { Icono } from '../componentes/Iconos'
import {
  codigosRenglonRetiro,
  historialRetiros,
  textoRenglonRetiro,
  type NotaDeRetiro,
  type RetiroHistorial,
} from '../servicios/retiros'

/**
 * Historial de retiros (#2).
 *
 * De sólo lectura: las notas "se retira el día de hoy" que ya se autorizaron,
 * agrupadas por retiro y más nuevas primero (por fecha de aprobación). Lo ven
 * quienes autorizan retiros (`aprueba_retiros`) y los usuarios con el permiso
 * `ve_retiros` (hoy Admin Master #27 y Verónica #77). Acá no se
 * aprueba ni se rechaza nada —eso es "Retiros a autorizar"—; es para consultar
 * qué se autorizó, cuándo y quién lo autorizó.
 */
export function PaginaHistorialRetiros() {
  const [busqueda, setBusqueda] = useState('')
  const { data, isLoading, error } = useQuery({
    queryKey: ['retiros-historial'],
    queryFn: historialRetiros,
    refetchInterval: 60_000,
  })

  const todos = data ?? []

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    if (!q) return todos
    return todos.filter(
      (r) =>
        r.cliente_nombre.toLowerCase().includes(q) ||
        r.vendedor_nombre.toLowerCase().includes(q) ||
        r.aprobador_nombre.toLowerCase().includes(q) ||
        r.notas.some((n) => String(n.numero ?? '').includes(q)),
    )
  }, [todos, busqueda])

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Historial de retiros</h1>
          <p>
            Las notas marcadas como “se retira el día de hoy” que ya se autorizaron, más nuevas
            primero. Es para consultar: acá no se aprueba ni se rechaza nada (eso está en “Retiros a
            autorizar”).
          </p>
        </div>
      </header>

      {!isLoading && !error && todos.length > 0 && (
        <div className="campo" style={{ maxWidth: 420 }}>
          <div style={{ position: 'relative' }}>
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--tinta-tenue)',
                display: 'flex',
              }}
            >
              <Icono nombre="buscar" tamano={17} />
            </span>
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por cliente, vendedor o Nº de nota…"
              aria-label="Buscar en el historial de retiros"
              style={{ width: '100%', paddingLeft: 36 }}
            />
          </div>
        </div>
      )}

      {isLoading ? (
        <p className="vacio">Buscando el historial…</p>
      ) : error ? (
        <div className="aviso error" role="alert">
          No pudimos consultar el historial de retiros. Revisá la conexión.
        </div>
      ) : todos.length === 0 ? (
        <p className="vacio">Todavía no hay retiros autorizados.</p>
      ) : filtrados.length === 0 ? (
        <p className="vacio">Ningún retiro coincide con “{busqueda}”.</p>
      ) : (
        <>
          <p style={{ color: 'var(--tinta-suave)', fontSize: 13, margin: '0 0 12px' }}>
            {filtrados.length} {filtrados.length === 1 ? 'retiro autorizado' : 'retiros autorizados'}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {filtrados.map((r) => (
              <TarjetaHistorial key={r.retiro_id} retiro={r} />
            ))}
          </div>
        </>
      )}
    </>
  )
}

function TarjetaHistorial({ retiro }: { retiro: RetiroHistorial }) {
  const numeros = retiro.notas
    .map((n) => (n.numero ? `Nº ${n.numero}` : null))
    .filter(Boolean)
    .join(' · ')

  return (
    <section className="tarjeta" style={{ marginBottom: 0 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <strong style={{ fontSize: '1.05rem', color: 'var(--tinta)' }}>
          {retiro.cliente_nombre || 'Sin cliente'}
        </strong>
        <span className="pastilla verde">Autorizado</span>
      </div>

      <div
        style={{
          marginTop: 6,
          display: 'flex',
          flexWrap: 'wrap',
          gap: '2px 16px',
          color: 'var(--tinta-suave)',
          fontSize: 13,
        }}
      >
        {numeros && <span>{numeros}</span>}
        <span>Vendedor: {retiro.vendedor_nombre || '—'}</span>
        <span>
          Autorizado por {retiro.aprobador_nombre || '—'}
          {retiro.aprobacion_en
            ? ` · ${formatearFechaCorta(retiro.aprobacion_en)} ${formatearHora(retiro.aprobacion_en)}`
            : ''}
        </span>
      </div>

      {retiro.total ? (
        <div style={{ marginTop: 8, fontWeight: 700, color: 'var(--tinta)' }}>
          {formatearPesos(retiro.total)}
        </div>
      ) : null}

      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {retiro.notas.map((n) => (
          <NotaDetalle key={n.id} nota={n} />
        ))}
      </div>
    </section>
  )
}

function NotaDetalle({ nota }: { nota: NotaDeRetiro }) {
  const items = nota.items ?? []
  return (
    <div
      style={{
        border: '1px solid var(--borde-color)',
        borderRadius: 'var(--radio-sm)',
        padding: 10,
        background: 'var(--panel-claro)',
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: items.length ? 6 : 0, fontSize: 13 }}>
        Nota {nota.numero ? `Nº ${nota.numero}` : '(sin número)'}
      </div>
      {items.length === 0 ? (
        <div style={{ color: 'var(--tinta-tenue)', fontSize: 13 }}>Sin renglones</div>
      ) : (
        <table style={{ fontSize: 13 }}>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td
                  style={{
                    padding: '3px 8px',
                    whiteSpace: 'nowrap',
                    color: 'var(--tinta-suave)',
                    borderBottom: 'none',
                    width: 1,
                  }}
                >
                  {it.cantidad != null && it.cantidad !== '' ? `${it.cantidad}×` : ''}
                </td>
                <td style={{ padding: '3px 8px', borderBottom: 'none' }}>{textoRenglonRetiro(it)}</td>
                <td
                  style={{
                    padding: '3px 8px',
                    whiteSpace: 'nowrap',
                    color: 'var(--tinta-tenue)',
                    borderBottom: 'none',
                  }}
                >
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
