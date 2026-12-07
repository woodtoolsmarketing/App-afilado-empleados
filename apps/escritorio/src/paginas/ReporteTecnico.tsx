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
  eliminarFicha,
  listarFichas,
  marcarEstadoCotizacion,
  type FichaConRelaciones,
} from '../servicios/fichasTecnicas'
import { eliminarCotizacion, listarCotizacionesSueltas, type CotizacionSuelta } from '../servicios/cotizaciones'
import { Icono } from '../componentes/Iconos'

type Filtro = 'todas' | 'mias'
type Estado = 'pendiente' | 'concretada' | 'no_concretada'

/**
 * "Reporte técnico" (panel): todas las fichas técnicas cargadas por los
 * vendedores internos —las propias y las del compañero—, con un buscador y el
 * filtro mías/todas. Al tocar una, se ve la ficha completa. El estado de la
 * cotización se ve y se cambia con los 3 botones (✕ rojo / ○ azul / ✓ verde):
 * el que está activo queda pintado. Se pueden borrar fichas y cotizaciones.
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

  function invalidarTodo() {
    void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
    void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
    void qc.invalidateQueries({ queryKey: ['cotizaciones-sueltas'] })
    void qc.invalidateQueries({ queryKey: ['contadores-ventas'] })
  }

  const marcar = useMutation({
    mutationFn: ({ id, estado }: { id: string; estado: Estado }) => marcarEstadoCotizacion(id, estado),
    onSuccess: invalidarTodo,
  })

  const borrarFicha = useMutation({
    mutationFn: (id: string) => eliminarFicha(id),
    onSuccess: () => {
      invalidarTodo()
      setAbiertaId(null)
    },
  })

  const borrarCot = useMutation({
    mutationFn: (id: string) => eliminarCotizacion(id),
    onSuccess: invalidarTodo,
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
          alBorrar={() => {
            if (confirm(`¿Eliminar la ficha técnica de ${abierta.cliente_nombre}?`)) borrarFicha.mutate(abierta.id)
          }}
          marcando={marcar.isPending}
          borrando={borrarFicha.isPending}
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
                  <th>Estado</th>
                  <th>Cargada</th>
                  <th></th>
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
                    <td onClick={(e) => e.stopPropagation()}>
                      {f.cotizacion_id && f.cotizacion?.estado ? (
                        <ToggleEstado
                          estado={f.cotizacion.estado}
                          onCambiar={(est) => marcar.mutate({ id: f.cotizacion_id!, estado: est })}
                          disabled={marcar.isPending}
                        />
                      ) : (
                        <span className="pastilla gris">Sin cotizar</span>
                      )}
                    </td>
                    <td>{new Date(f.creado_en).toLocaleDateString('es-AR', { dateStyle: 'short' })}</td>
                    <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="chico peligro"
                        title="Eliminar ficha"
                        disabled={borrarFicha.isPending}
                        onClick={() => {
                          if (confirm(`¿Eliminar la ficha técnica de ${f.cliente_nombre}?`)) borrarFicha.mutate(f.id)
                        }}
                      >
                        <Icono nombre="papelera" tamano={16} />
                      </button>
                    </td>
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
                  <th>Estado</th>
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
                      <ToggleEstado
                        estado={c.estado}
                        onCambiar={(est) => marcar.mutate({ id: c.id, estado: est })}
                        disabled={marcar.isPending}
                      />
                    </td>
                    <td>{c.total ?? '—'}</td>
                    <td>{new Date(c.creado_en).toLocaleDateString('es-AR', { dateStyle: 'short' })}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="chico" onClick={() => navegarVer(c.id)}>
                        Ver
                      </button>{' '}
                      <button className="chico" onClick={() => navegarRehacer(c.id)}>
                        Rehacer
                      </button>{' '}
                      <button
                        className="chico peligro"
                        title="Eliminar cotización"
                        disabled={borrarCot.isPending}
                        onClick={() => {
                          if (confirm('¿Eliminar esta cotización?')) borrarCot.mutate(c.id)
                        }}
                      >
                        <Icono nombre="papelera" tamano={16} />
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

  function navegarVer(id: string) {
    navegar('/ventas/cotizacion', { state: { verId: id } })
  }
  function navegarRehacer(id: string) {
    navegar('/ventas/cotizacion', { state: { rehacerId: id } })
  }
}

/**
 * Los 3 botones de estado que ADEMÁS muestran el estado actual: el botón activo
 * queda pintado (✕ rojo = rechazada · ○ azul = pendiente · ✓ verde = aprobada),
 * los otros apagados. Una cotización nace 'pendiente' → por default el del medio.
 */
const PASOS_ESTADO: { clave: Estado; icono: string; titulo: string; color: string }[] = [
  { clave: 'no_concretada', icono: '✕', titulo: 'Rechazada', color: 'var(--rojo-accion)' },
  { clave: 'pendiente', icono: '○', titulo: 'Pendiente', color: 'var(--azul)' },
  { clave: 'concretada', icono: '✓', titulo: 'Aprobada', color: 'var(--verde-oscuro)' },
]

function ToggleEstado({
  estado,
  onCambiar,
  disabled,
}: {
  estado: string
  onCambiar: (e: Estado) => void
  disabled?: boolean
}) {
  return (
    <div style={{ display: 'inline-flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
      {PASOS_ESTADO.map((p) => {
        const activo = p.clave === estado
        return (
          <button
            key={p.clave}
            className="chico"
            title={p.titulo}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation()
              onCambiar(p.clave)
            }}
            style={{
              minWidth: 32,
              fontWeight: 700,
              padding: '4px 8px',
              background: activo ? p.color : 'transparent',
              borderColor: activo ? p.color : 'var(--borde, #ccc)',
              color: activo ? '#fff' : 'var(--tinta-tenue)',
              opacity: activo ? 1 : 0.6,
            }}
          >
            {p.icono}
          </button>
        )
      })}
    </div>
  )
}

/** El detalle completo de una ficha, con el estado de su cotización (toggle). */
function DetalleFicha({
  ficha,
  alCerrar,
  alMarcar,
  alBorrar,
  marcando,
  borrando,
}: {
  ficha: FichaConRelaciones
  alCerrar: () => void
  alMarcar: (estado: Estado) => void
  alBorrar: () => void
  marcando: boolean
  borrando: boolean
}) {
  const navegar = useNavigate()
  const herramientaResumen = (() => {
    const h = etiquetaTipoHerramienta(ficha.tipo_herramienta, ficha.tipo_otros)
    const m = resumenMedidas(ficha.medidas)
    return m ? `${h} ${m}` : h
  })()
  const herramientaConCodigo = ficha.codigo_herramienta
    ? `${ficha.codigo_herramienta} · ${herramientaResumen}`
    : herramientaResumen
  return (
    <section className="tarjeta" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h2 style={{ margin: 0 }}>
          {ficha.cliente_nombre} — {etiquetaTipoHerramienta(ficha.tipo_herramienta, ficha.tipo_otros)}
        </h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="chico peligro" disabled={borrando} onClick={alBorrar}>
            <Icono nombre="papelera" tamano={16} /> Eliminar
          </button>
          <button className="chico" onClick={alCerrar}>
            Cerrar
          </button>
        </div>
      </div>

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

      {ficha.descripcion ? (
        <p style={{ marginTop: 4, color: 'var(--tinta-tenue)' }}>{ficha.descripcion}</p>
      ) : null}

      <h3 style={{ marginBottom: 6 }}>Medidas</h3>
      <TablaMedidas medidas={ficha.medidas} />

      {/* Cotización: realizar una (si no hay) o ver/rehacer + estado (toggle). */}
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
                  herramientaPrefill: herramientaConCodigo,
                },
              })
            }
          >
            Realizar cotización
          </button>
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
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
            <ToggleEstado estado={ficha.cotizacion?.estado ?? 'pendiente'} onCambiar={alMarcar} disabled={marcando} />
            {ficha.cotizacion?.total ? (
              <span style={{ marginLeft: 'auto', fontWeight: 600 }}>Total: {ficha.cotizacion.total}</span>
            ) : null}
          </div>
        )}
      </div>
    </section>
  )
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
