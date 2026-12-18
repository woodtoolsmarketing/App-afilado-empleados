import {
  CAMPOS_MEDIDA,
  TIPOS_HERRAMIENTA_VENTA,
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
import {
  antecedentesDeCliente,
  clientesConAntecedentes,
  type Antecedente,
  type ClienteAntecedentes,
} from '../servicios/antecedentes'
import { itemDesdeAntecedente } from './fichaCampos'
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
  const [filtroTipo, setFiltroTipo] = useState('')
  const [orden, setOrden] = useState<'nuevo' | 'viejo'>('nuevo')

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
    let r = fichas ?? []
    if (t) {
      r = r.filter((f) =>
        [f.cliente_nombre, f.codigo_herramienta, f.aplicacion, f.maquina, f.cliente_codigo]
          .filter(Boolean)
          .some((v) => v!.toLowerCase().includes(t)),
      )
    }
    if (filtroTipo) r = r.filter((f) => f.tipo_herramienta === filtroTipo)
    const copia = [...r]
    copia.sort((a, b) => {
      const ta = new Date(a.creado_en).getTime()
      const tb = new Date(b.creado_en).getTime()
      return orden === 'nuevo' ? tb - ta : ta - tb
    })
    return copia
  }, [fichas, texto, filtroTipo, orden])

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
          <div className="campo">
            <label htmlFor="f-tipo-fichas">Herramienta</label>
            <select id="f-tipo-fichas" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
              <option value="">Todas</option>
              {TIPOS_HERRAMIENTA_VENTA.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.etiqueta}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="orden-fichas">Orden</label>
            <select
              id="orden-fichas"
              value={orden}
              onChange={(e) => setOrden(e.target.value === 'viejo' ? 'viejo' : 'nuevo')}
            >
              <option value="nuevo">Más nueva primero</option>
              <option value="viejo">Más vieja primero</option>
            </select>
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
            <table className="tabla-fichas">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Vendedor</th>
                  <th>Herramienta</th>
                  <th>Medidas</th>
                  <th>Código</th>
                  <th>Estado</th>
                  <th>Precio</th>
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
                    <td style={{ whiteSpace: 'nowrap' }}>{f.cotizacion?.total ?? '—'}</td>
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

      <HistorialAntecedentes />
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

/**
 * Historial de años anteriores (antecedentes importados de los Excel), por
 * cliente y para verlo por su cuenta —no sólo al armar una ficha—. Buscá un
 * cliente → ves sus cotizaciones y datos técnicos de antes; cualquiera se puede
 * cotizar (precarga el cotizador con la descripción y el precio de entonces).
 */
function HistorialAntecedentes() {
  const navegar = useNavigate()
  const [texto, setTexto] = useState('')
  const [sel, setSel] = useState<ClienteAntecedentes | null>(null)

  const { data: clientes } = useQuery({
    queryKey: ['clientes-antecedentes', texto],
    queryFn: () => clientesConAntecedentes(texto),
    enabled: !sel,
    staleTime: 60_000,
  })
  const { data: antecedentes, isLoading } = useQuery({
    queryKey: ['historial-antecedentes', sel?.cliente_id ?? sel?.razon_social ?? ''],
    queryFn: () =>
      antecedentesDeCliente({
        clienteId: sel?.cliente_id ?? null,
        clienteNombre: sel?.cliente_id ? null : sel?.razon_social ?? null,
        texto: '',
      }),
    enabled: !!sel,
    staleTime: 60_000,
  })

  function cotizar(a: Antecedente) {
    navegar('/ventas/cotizacion', {
      state: {
        clientePrefill: {
          clienteId: sel?.cliente_id ?? a.cliente_id ?? null,
          senores: sel?.razon_social ?? a.cliente_nombre,
          cuit: sel?.cuit ?? undefined,
        },
        herramientasPrefill: [itemDesdeAntecedente(a)],
      },
    })
  }

  return (
    <section className="tarjeta" style={{ marginTop: 16 }}>
      <h2>Historial de años anteriores</h2>
      <p className="vacio" style={{ marginTop: 0 }}>
        Cotizaciones y datos técnicos importados de los Excel. Buscá un cliente para ver todo lo suyo.
      </p>

      {sel ? (
        <>
          <div
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}
          >
            <strong>
              {sel.razon_social}
              {sel.codigo ? ` · #${sel.codigo}` : ''}
            </strong>
            <button className="chico" onClick={() => setSel(null)}>
              Cambiar cliente
            </button>
          </div>
          {isLoading ? (
            <p className="vacio">Cargando…</p>
          ) : !antecedentes || antecedentes.length === 0 ? (
            <p className="vacio">Este cliente no tiene historial cargado.</p>
          ) : (
            <div className="tabla-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Descripción</th>
                    <th>Precio</th>
                    <th>Fecha</th>
                    <th>¿Vendido?</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {antecedentes.map((a) => (
                    <tr key={a.id}>
                      <td>{(a.descripcion || '—').replace(/\s+/g, ' ').trim()}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{a.precio_texto || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{a.fecha || a.fecha_texto || '—'}</td>
                      <td>{a.vendido_norm === true ? 'Sí' : a.vendido_norm === false ? 'No' : '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="chico" onClick={() => cotizar(a)}>
                          Cotizar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="campo">
            <label htmlFor="buscar-hist">Buscar cliente</label>
            <input
              id="buscar-hist"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Código, razón social o CUIT"
              autoComplete="off"
            />
          </div>
          {!clientes || clientes.length === 0 ? (
            <p className="vacio">No hay clientes con historial para esa búsqueda.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {clientes.slice(0, 15).map((c) => (
                <button
                  key={(c.cliente_id ?? c.razon_social) + (c.codigo ?? '')}
                  className="chico"
                  style={{ textAlign: 'left', justifyContent: 'flex-start' }}
                  onClick={() => setSel(c)}
                >
                  <strong>{c.razon_social}</strong>
                  {c.codigo ? ` · #${c.codigo}` : ''} · {c.n_antecedentes} cotización(es)
                  {c.n_fichas ? ` · ${c.n_fichas} ficha(s)` : ''}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}
