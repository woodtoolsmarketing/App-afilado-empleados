import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { supabase } from '../nucleo/supabase'
import { obtenerEstadisticas, obtenerMapaCalor } from '../servicios/estadisticas'
import { MapaCalorVisitas } from '../componentes/MapaCalorVisitas'

function diaLocal(desplazar = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + desplazar)
  return d.toLocaleDateString('en-CA')
}

/** Barrita proporcional simple (sin librería de gráficos). */
function Barra({ valor, max, color = 'var(--verde-oscuro)' }: { valor: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.round((valor / max) * 100) : 0
  return (
    <div style={{ background: 'var(--fondo-sutil, #eee)', borderRadius: 4, height: 8, overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color }} />
    </div>
  )
}

/**
 * Estadísticas de visitas (oficina). Primera versión: resumen, por vendedor, por
 * zona, por día y ranking de clientes, con filtros por rango / vendedor / zona /
 * código postal. Se irá mejorando.
 */
export function PaginaEstadisticas() {
  const [desde, setDesde] = useState(() => diaLocal(-30))
  const [hasta, setHasta] = useState(() => diaLocal(0))
  const [vendedor, setVendedor] = useState('')
  const [zona, setZona] = useState('')
  const [cp, setCp] = useState('')
  const [ordenRanking, setOrdenRanking] = useState<'mas' | 'menos'>('mas')

  const { data: vendedores } = useQuery({
    queryKey: ['vendedores-lista'],
    queryFn: async () => {
      const { data } = await supabase
        .from('perfiles')
        .select('id, nombre_completo, codigo_vendedor')
        .eq('estado', 'aprobado')
        .in('rol', ['vendedor', 'tester'])
        .order('codigo_vendedor')
      return (data ?? []) as { id: string; nombre_completo: string; codigo_vendedor: string | null }[]
    },
    staleTime: 5 * 60_000,
  })

  const {
    data: stats,
    isFetching,
    error,
  } = useQuery({
    queryKey: ['estadisticas', desde, hasta, vendedor, zona, cp],
    queryFn: () => obtenerEstadisticas(desde, hasta, vendedor, zona, cp),
    enabled: !!desde && !!hasta && hasta >= desde,
  })

  // Puntos del mapa de calor: mismos filtros que arriba, así el mapa refleja lo
  // que muestran los números (general, o el del vendedor elegido).
  const { data: puntosCalor } = useQuery({
    queryKey: ['mapa-calor', desde, hasta, vendedor, zona, cp],
    queryFn: () => obtenerMapaCalor(desde, hasta, vendedor, zona, cp),
    enabled: !!desde && !!hasta && hasta >= desde,
  })

  const maxVendedor = useMemo(
    () => Math.max(1, ...(stats?.por_vendedor ?? []).map((v) => v.visitados + v.no_visitados)),
    [stats],
  )
  const maxDia = useMemo(() => Math.max(1, ...(stats?.por_dia ?? []).map((d) => d.visitados)), [stats])
  const ranking = useMemo(() => {
    const r = [...(stats?.ranking ?? [])]
    return ordenRanking === 'menos' ? r.reverse() : r
  }, [stats, ordenRanking])

  const resumen = stats?.resumen
  const pctVisitado =
    resumen && resumen.visitados + resumen.no_visitados > 0
      ? Math.round((resumen.visitados / (resumen.visitados + resumen.no_visitados)) * 100)
      : null

  // Alcance del mapa de calor: general o el vendedor elegido (reusa el filtro).
  const vendedorSel = (vendedores ?? []).find((v) => v.id === vendedor)
  const etiquetaAlcance = vendedor
    ? `Vendedor: ${vendedorSel?.codigo_vendedor ? `#${vendedorSel.codigo_vendedor} ` : ''}${vendedorSel?.nombre_completo ?? ''}`
    : 'General (todos los vendedores)'
  const totalUbicadas = (puntosCalor ?? []).reduce((s, p) => s + p.peso, 0)

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Estadísticas</h1>
          <p>Visitas de los vendedores por rango de fechas. Primera versión, se irá mejorando.</p>
        </div>
      </header>

      {error && (
        <div className="aviso error" role="alert">
          {(error as Error).message}
        </div>
      )}

      <div className="tarjeta">
        <div className="fila" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="desde">Desde</label>
            <input id="desde" type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="hasta">Hasta</label>
            <input id="hasta" type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="vend">Vendedor</label>
            <select id="vend" value={vendedor} onChange={(e) => setVendedor(e.target.value)}>
              <option value="">Todos</option>
              {(vendedores ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.codigo_vendedor ? `#${v.codigo_vendedor} ` : ''}
                  {v.nombre_completo}
                </option>
              ))}
            </select>
          </div>
          <div className="campo" style={{ marginBottom: 0, maxWidth: 120 }}>
            <label htmlFor="zona">Zona (código)</label>
            <input id="zona" value={zona} onChange={(e) => setZona(e.target.value)} placeholder="ej. 110" />
          </div>
          <div className="campo" style={{ marginBottom: 0, maxWidth: 120 }}>
            <label htmlFor="cp">Código postal</label>
            <input id="cp" value={cp} onChange={(e) => setCp(e.target.value)} placeholder="ej. 2000" />
          </div>
          {(vendedor || zona || cp) && (
            <button
              className="chico"
              onClick={() => {
                setVendedor('')
                setZona('')
                setCp('')
              }}
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {isFetching && !stats ? (
        <p>Cargando…</p>
      ) : resumen ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: '14px 0' }}>
            <Tarjeta n={resumen.visitados} rotulo="Visitados" color="var(--verde-oscuro)" />
            <Tarjeta n={resumen.no_visitados} rotulo="No visitados" color="var(--rojo-accion)" />
            <Tarjeta n={pctVisitado ?? 0} rotulo="% visitado" sufijo="%" />
            <Tarjeta n={resumen.clientes} rotulo="Clientes" />
            <Tarjeta n={resumen.zonas} rotulo="Zonas" />
          </div>

          <section className="tarjeta" style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>Mapa de calor de visitas</h2>
              <span style={{ fontSize: 13, color: 'var(--tinta-tenue)' }}>
                {etiquetaAlcance} · {totalUbicadas.toLocaleString('es-AR')} visitas ubicadas
              </span>
            </div>
            {!puntosCalor || puntosCalor.length === 0 ? (
              <p className="vacio" style={{ marginTop: 10 }}>
                Sin visitas con ubicación en el período.
              </p>
            ) : (
              <div style={{ marginTop: 10 }}>
                <MapaCalorVisitas puntos={puntosCalor} />
              </div>
            )}
          </section>

          <section className="tarjeta">
            <h2>Por vendedor</h2>
            <table>
              <thead>
                <tr>
                  <th>Vendedor</th>
                  <th style={{ width: 90, textAlign: 'right' }}>Visitados</th>
                  <th style={{ width: 90, textAlign: 'right' }}>No visit.</th>
                  <th style={{ width: 70, textAlign: 'right' }}>Clientes</th>
                  <th style={{ width: 160 }} />
                </tr>
              </thead>
              <tbody>
                {stats.por_vendedor.map((v) => (
                  <tr key={v.vendedor_id}>
                    <td>
                      {v.codigo ? `#${v.codigo} ` : ''}
                      {v.nombre ?? '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{v.visitados}</td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{v.no_visitados}</td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{v.clientes}</td>
                    <td>
                      <Barra valor={v.visitados} max={maxVendedor} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginTop: 14 }}>
            <section className="tarjeta" style={{ margin: 0 }}>
              <h2>Por zona</h2>
              {stats.por_zona.length === 0 ? (
                <p className="vacio">Sin datos.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Zona</th>
                      <th style={{ width: 90, textAlign: 'right' }}>Visitados</th>
                      <th style={{ width: 90, textAlign: 'right' }}>No visit.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.por_zona.map((z) => (
                      <tr key={z.zona}>
                        <td>{z.zona}</td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{z.visitados}</td>
                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{z.no_visitados}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="tarjeta" style={{ margin: 0 }}>
              <h2>Por día</h2>
              {stats.por_dia.length === 0 ? (
                <p className="vacio">Sin datos.</p>
              ) : (
                <table>
                  <tbody>
                    {stats.por_dia.map((d) => (
                      <tr key={d.fecha}>
                        <td style={{ width: 90 }}>
                          <small>{d.fecha.slice(5)}</small>
                        </td>
                        <td style={{ width: 50, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {d.visitados}
                        </td>
                        <td>
                          <Barra valor={d.visitados} max={maxDia} color="var(--azul)" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          <section className="tarjeta" style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
              <h2 style={{ margin: 0 }}>Ranking de clientes</h2>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={ordenRanking === 'mas' ? 'primario chico' : 'chico'}
                  onClick={() => setOrdenRanking('mas')}
                >
                  Más visitados
                </button>
                <button
                  className={ordenRanking === 'menos' ? 'primario chico' : 'chico'}
                  onClick={() => setOrdenRanking('menos')}
                >
                  Menos visitados
                </button>
              </div>
            </div>
            {ranking.length === 0 ? (
              <p className="vacio">Sin visitas en el período.</p>
            ) : (
              <table style={{ marginTop: 10 }}>
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th style={{ width: 90 }}>Zona</th>
                    <th style={{ width: 80, textAlign: 'right' }}>Visitas</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.slice(0, 30).map((c, i) => (
                    <tr key={`${c.codigo ?? ''}-${i}`}>
                      <td>
                        {c.codigo ? (
                          <>
                            <code>{c.codigo}</code>{' '}
                          </>
                        ) : null}
                        {c.cliente}
                      </td>
                      <td>{c.zona ?? '—'}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.visitas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : (
        <p className="vacio">Sin datos para el período.</p>
      )}
    </>
  )
}

function Tarjeta({ n, rotulo, color, sufijo = '' }: { n: number; rotulo: string; color?: string; sufijo?: string }) {
  return (
    <div style={{ background: 'var(--bg-neutral, #f5f5f5)', borderRadius: 8, padding: '12px 14px' }}>
      <div style={{ fontSize: 12, color: 'var(--tinta-tenue)' }}>{rotulo}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: color ?? 'var(--tinta)' }}>
        {n.toLocaleString('es-AR')}
        {sufijo}
      </div>
    </div>
  )
}
