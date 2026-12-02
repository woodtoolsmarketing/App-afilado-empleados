import {
  CAMPOS_MEDIDA,
  etiquetaTipoHerramienta,
  resumenMedidas,
  type MedidasFicha,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import {
  listarFichas,
  marcarEstadoCotizacion,
  type FichaConRelaciones,
} from '../servicios/fichasTecnicas'
import { listarCotizacionesSueltas, type CotizacionSuelta } from '../servicios/cotizaciones'

type Filtro = 'todas' | 'mias'

// Botones de estado: la CRUZ (rechazar) a la IZQUIERDA en rojo, el TIC (aprobar)
// a la DERECHA en verde, y pendiente en el medio. Mismo orden que la barra.
const BTN_RECHAZAR = { background: 'var(--rojo-accion)', borderColor: 'var(--rojo-accion)', color: '#fff' }
const BTN_APROBAR = { background: 'var(--verde-oscuro)', borderColor: 'var(--verde-oscuro)', color: '#fff' }

/**
 * "Reporte técnico" (panel): todas las fichas técnicas cargadas por los
 * vendedores internos —las propias y las del compañero—, con un buscador y el
 * filtro mías/todas. Al tocar una, se ve la ficha completa y el estado de su
 * cotización (la barra de 3 estados: rechazada / pendiente / aprobada).
 */
export function PaginaReporteTecnico({ vendedorId }: { vendedorId: string }) {
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [texto, setTexto] = useState('')
  const [abiertaId, setAbiertaId] = useState<string | null>(null)

  const qc = useQueryClient()
  const navegar = useNavigate()
  const { data: fichas, isLoading } = useQuery({
    queryKey: ['fichas-todas', filtro, vendedorId],
    queryFn: () => listarFichas(filtro === 'mias' ? { vendedorId } : {}),
  })

  // Las cotizaciones SIN ficha (hechas sueltas desde "Cotización"): van en su
  // propia sección, así el Reporte técnico muestra TODAS las cotizaciones.
  const { data: sueltas } = useQuery({
    queryKey: ['cotizaciones-sueltas', filtro, vendedorId],
    queryFn: () => listarCotizacionesSueltas(filtro === 'mias' ? { vendedorId } : {}),
  })

  const marcar = useMutation({
    mutationFn: ({ id, estado }: { id: string; estado: 'pendiente' | 'concretada' | 'no_concretada' }) =>
      marcarEstadoCotizacion(id, estado),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
      void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
      void qc.invalidateQueries({ queryKey: ['contadores-ventas'] })
    },
  })

  const visibles = useMemo(() => {
    const t = texto.trim().toLowerCase()
    if (!t) return fichas ?? []
    return (fichas ?? []).filter((f) =>
      [f.cliente_nombre, f.codigo_herramienta, f.aplicacion, f.maquina, f.cliente_codigo]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(t)),
    )
  }, [fichas, texto])

  const abierta = visibles.find((f) => f.id === abiertaId) ?? null

  const sueltasVisibles = useMemo(() => {
    const t = texto.trim().toLowerCase()
    if (!t) return sueltas ?? []
    return (sueltas ?? []).filter((c) =>
      [c.cliente_nombre, ...(c.herramientas ?? [])].filter(Boolean).some((v) => v.toLowerCase().includes(t)),
    )
  }, [sueltas, texto])

  function marcarCot(id: string, estado: 'pendiente' | 'concretada' | 'no_concretada') {
    marcar.mutate({ id, estado })
  }

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Reporte técnico</h1>
          <p>Las fichas técnicas cargadas y el estado de su cotización.</p>
        </div>
      </header>

      <section className="tarjeta" style={{ marginBottom: 16 }}>
        <div className="fila" style={{ alignItems: 'flex-end' }}>
          <div className="campo" style={{ flex: 2 }}>
            <label htmlFor="buscar">Buscar</label>
            <input
              id="buscar"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Cliente, código, aplicación o máquina"
              autoComplete="off"
            />
          </div>
          <div className="campo">
            <label>Mostrar</label>
            <div style={{ display: 'inline-flex', gap: 6 }}>
              <button
                className={filtro === 'todas' ? 'chico primario' : 'chico'}
                onClick={() => setFiltro('todas')}
              >
                Todas
              </button>
              <button
                className={filtro === 'mias' ? 'chico primario' : 'chico'}
                onClick={() => setFiltro('mias')}
              >
                Las mías
              </button>
            </div>
          </div>
        </div>
      </section>

      {abierta ? (
        <DetalleFicha
          ficha={abierta}
          alCerrar={() => setAbiertaId(null)}
          alMarcar={(estado) => {
            if (abierta.cotizacion_id) marcar.mutate({ id: abierta.cotizacion_id, estado })
          }}
          marcando={marcar.isPending}
        />
      ) : null}

      <section className="tarjeta">
        {isLoading ? (
          <p className="vacio">Cargando…</p>
        ) : visibles.length === 0 ? (
          <p className="vacio">No hay fichas técnicas cargadas.</p>
        ) : (
          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Vendedor</th>
                  <th>Herramienta</th>
                  <th>Medidas</th>
                  <th>Código</th>
                  <th>Cotización</th>
                  <th>Cargada</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((f) => (
                  <tr
                    key={f.id}
                    onClick={() => setAbiertaId(f.id === abiertaId ? null : f.id)}
                    style={{ cursor: 'pointer' }}
                    className={f.id === abiertaId ? 'fila-activa' : undefined}
                  >
                    <td>{f.cliente_nombre}</td>
                    <td>
                      {f.vendedor?.nombre_completo ?? '—'}
                      {f.vendedor?.codigo_vendedor ? ` (#${f.vendedor.codigo_vendedor})` : ''}
                    </td>
                    <td>{etiquetaTipoHerramienta(f.tipo_herramienta, f.tipo_otros)}</td>
                    <td>{resumenMedidas(f.medidas) || '—'}</td>
                    <td>{f.codigo_herramienta ?? '—'}</td>
                    <td>
                      <EstadoCotizacion estado={f.cotizacion?.estado ?? null} />
                    </td>
                    <td>{new Date(f.creado_en).toLocaleDateString('es-AR', { dateStyle: 'short' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {sueltasVisibles.length > 0 ? (
        <section className="tarjeta" style={{ marginTop: 16 }}>
          <h2>Cotizaciones sin ficha técnica</h2>
          <p className="vacio" style={{ marginTop: 0 }}>
            Cotizaciones hechas sueltas (desde "Cotización", sin cargar una ficha).
          </p>
          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Vendedor</th>
                  <th>Herramientas</th>
                  <th>Cotización</th>
                  <th>Total</th>
                  <th>Fecha</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sueltasVisibles.map((c) => (
                  <tr key={c.id}>
                    <td>{c.cliente_nombre || '—'}</td>
                    <td>
                      {c.vendedor?.nombre_completo ?? '—'}
                      {c.vendedor?.codigo_vendedor ? ` (#${c.vendedor.codigo_vendedor})` : ''}
                    </td>
                    <td>{(c.herramientas ?? []).join(', ') || '—'}</td>
                    <td>
                      <EstadoCotizacion estado={c.estado} />
                    </td>
                    <td>{c.total ?? '—'}</td>
                    <td>{new Date(c.creado_en).toLocaleDateString('es-AR', { dateStyle: 'short' })}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="chico" onClick={() => navegar('/ventas/cotizacion', { state: { verId: c.id } })}>
                        Ver
                      </button>{' '}
                      <button
                        className="chico"
                        onClick={() => navegar('/ventas/cotizacion', { state: { rehacerId: c.id } })}
                      >
                        Rehacer
                      </button>{' '}
                      <button
                        className="chico"
                        style={BTN_RECHAZAR}
                        disabled={marcar.isPending}
                        onClick={() => marcarCot(c.id, 'no_concretada')}
                      >
                        ✕
                      </button>{' '}
                      <button className="chico" disabled={marcar.isPending} onClick={() => marcarCot(c.id, 'pendiente')}>
                        ○
                      </button>{' '}
                      <button
                        className="chico"
                        style={BTN_APROBAR}
                        disabled={marcar.isPending}
                        onClick={() => marcarCot(c.id, 'concretada')}
                      >
                        ✓
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  )
}

/** El detalle completo de una ficha, con su barra de estado de cotización. */
function DetalleFicha({
  ficha,
  alCerrar,
  alMarcar,
  marcando,
}: {
  ficha: FichaConRelaciones
  alCerrar: () => void
  alMarcar: (estado: 'pendiente' | 'concretada' | 'no_concretada') => void
  marcando: boolean
}) {
  const navegar = useNavigate()
  const herramientaResumen = (() => {
    const h = etiquetaTipoHerramienta(ficha.tipo_herramienta, ficha.tipo_otros)
    const m = resumenMedidas(ficha.medidas)
    return m ? `${h} ${m}` : h
  })()
  return (
    <section className="tarjeta" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>
          {ficha.cliente_nombre} — {etiquetaTipoHerramienta(ficha.tipo_herramienta, ficha.tipo_otros)}
        </h2>
        <button className="chico" onClick={alCerrar}>
          Cerrar
        </button>
      </div>

      <BarraEstado estado={ficha.cotizacion?.estado ?? null} total={ficha.cotizacion?.total ?? null} />

      <div className="rejilla" style={{ marginTop: 12 }}>
        <Dato etiqueta="Cliente" valor={ficha.cliente_nombre} />
        <Dato etiqueta="Código de cliente" valor={ficha.cliente_codigo} />
        <Dato etiqueta="CUIT / DNI" valor={ficha.cliente_cuit} />
        <Dato etiqueta="Vendedor" valor={ficha.vendedor?.nombre_completo ?? null} />
        <Dato
          etiqueta="Herramienta"
          valor={etiquetaTipoHerramienta(ficha.tipo_herramienta, ficha.tipo_otros)}
        />
        <Dato etiqueta="Código de herramienta" valor={ficha.codigo_herramienta} />
        <Dato etiqueta="Aplicación" valor={ficha.aplicacion} />
        <Dato etiqueta="Máquina" valor={ficha.maquina} />
        <Dato etiqueta="N° de plano" valor={ficha.plano_numero} />
      </div>

      <h3 style={{ marginBottom: 6 }}>Medidas</h3>
      <TablaMedidas medidas={ficha.medidas} />

      {/* Cotización: realizar una (si no hay) o ver/rehacer (si hay) + estado. */}
      <div style={{ marginTop: 14 }}>
        <h3 style={{ marginBottom: 6 }}>Cotización</h3>
        {!ficha.cotizacion_id ? (
          <button
            className="primario"
            onClick={() =>
              navegar('/ventas/cotizacion', {
                state: {
                  fichaId: ficha.id,
                  clientePrefill: {
                    clienteId: ficha.cliente_id,
                    senores: ficha.cliente_nombre,
                    cuit: ficha.cliente_cuit ?? undefined,
                  },
                  herramientaPrefill: herramientaResumen,
                },
              })
            }
          >
            Realizar cotización
          </button>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <button
                className="chico"
                onClick={() => navegar('/ventas/cotizacion', { state: { verId: ficha.cotizacion_id } })}
              >
                Ver
              </button>
              <button
                className="chico"
                onClick={() =>
                  navegar('/ventas/cotizacion', {
                    state: { rehacerId: ficha.cotizacion_id, fichaId: ficha.id },
                  })
                }
              >
                Rehacer / nueva
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="chico" style={BTN_RECHAZAR} disabled={marcando} onClick={() => alMarcar('no_concretada')}>
                ✕ Rechazada
              </button>
              <button className="chico" disabled={marcando} onClick={() => alMarcar('pendiente')}>
                ○ Pendiente
              </button>
              <button className="chico" style={BTN_APROBAR} disabled={marcando} onClick={() => alMarcar('concretada')}>
                ✓ Aprobada
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

/** La barra de 3 estados pedida: rechazada ✕ (rojo) · pendiente ○ (azul) · aprobada ✓ (verde). */
function BarraEstado({ estado, total }: { estado: string | null; total: string | null }) {
  // cotizaciones_clientes guarda pendiente / concretada / no_concretada.
  const pasos = [
    { clave: 'no_concretada', etiqueta: 'Rechazada', icono: '✕', color: 'var(--rojo-accion)' },
    { clave: 'pendiente', etiqueta: 'Pendiente', icono: '○', color: 'var(--azul)' },
    { clave: 'concretada', etiqueta: 'Aprobada', icono: '✓', color: 'var(--verde-oscuro)' },
  ]

  if (!estado) {
    return (
      <p className="vacio" style={{ marginTop: 10 }}>
        Sin cotización todavía.
      </p>
    )
  }

  return (
    <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
      {pasos.map((p) => {
        const activo = p.clave === estado
        return (
          <div
            key={p.clave}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 999,
              fontWeight: activo ? 700 : 400,
              color: activo ? '#fff' : 'var(--tinta-tenue)',
              background: activo ? p.color : 'transparent',
              border: activo ? 'none' : '1px solid var(--borde, #ccc)',
              opacity: activo ? 1 : 0.6,
            }}
          >
            <span aria-hidden>{p.icono}</span>
            {p.etiqueta}
          </div>
        )
      })}
      {total ? <span style={{ marginLeft: 'auto', fontWeight: 600 }}>Total: {total}</span> : null}
    </div>
  )
}

function EstadoCotizacion({ estado }: { estado: string | null }) {
  if (!estado) return <span className="pastilla gris">Sin cotizar</span>
  if (estado === 'concretada') return <span className="pastilla verde">✓ Aprobada</span>
  if (estado === 'no_concretada') return <span className="pastilla roja">✕ Rechazada</span>
  return <span className="pastilla azul">○ Pendiente</span>
}

function TablaMedidas({ medidas }: { medidas: MedidasFicha | null }) {
  const filas = CAMPOS_MEDIDA.filter(
    (c) => medidas?.[c.clave] !== null && medidas?.[c.clave] !== undefined,
  )
  if ((!medidas || (filas.length === 0 && !medidas.otras))) {
    return <p className="vacio">Sin medidas cargadas.</p>
  }
  return (
    <ul style={{ margin: 0, paddingLeft: 18 }}>
      {filas.map((c) => (
        <li key={c.clave}>
          {c.etiqueta}: {String(medidas![c.clave])}
          {c.sufijo ? ` ${c.sufijo}` : ''}
        </li>
      ))}
      {medidas?.otras ? <li>Otras: {medidas.otras}</li> : null}
    </ul>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  return (
    <div className="indicador" style={{ alignItems: 'flex-start', textAlign: 'left' }}>
      <div className="etiqueta">{etiqueta}</div>
      <div style={{ fontWeight: 600 }}>{valor || '—'}</div>
    </div>
  )
}
