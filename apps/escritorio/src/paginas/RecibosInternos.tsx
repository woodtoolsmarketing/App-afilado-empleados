import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import {
  ETIQUETA_ESTADO_RECIBO,
  VENDEDORES_RECIBOS,
  etiquetaVendedorRecibo,
  hoyISORecibo,
  proximaFechaRecibo,
  type EstadoRecibo,
  type ReciboInterno,
} from '@woodtools/compartido'

import { ImportarRecibos } from '../componentes/ImportarRecibos'
import {
  actualizarRecibo,
  crearRecibo,
  listarRecibos,
  marcarReciboCumplido,
  type EntradaRecibo,
} from '../servicios/recibosInternos'

/**
 * Recibos internos.
 *
 * El calendario del pañol: cada recibo interno se revisa y renueva por mes. La
 * fecha de finalización se pone sola (cargado + 1 mes, corrida al viernes si cae
 * finde) y se puede ajustar a mano. El estado se calcula solo: Pendiente → Por
 * vencer (faltando 1 semana y 3 días) → Vencido; y faltando 1 semana sale un
 * aviso push al teléfono del pañol. Marcar "Cumplido" lo manda a Completados.
 *
 * Carga y edita el pañol (y Administración / admin). El supervisor lo ve de sólo
 * lectura si el admin le habilita la sección en Permisos.
 */

const CLASE_ESTADO: Record<EstadoRecibo, string> = {
  pendiente: 'azul',
  por_vencer: 'ambar',
  vencido: 'roja',
  cumplido: 'verde',
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' sin cruzar husos. */
function fmtFecha(iso: string | null): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** El texto de cuántos días faltan (o hace cuántos venció). */
function textoDias(dias: number): string {
  if (dias < 0) return `venció hace ${-dias} día${dias === -1 ? '' : 's'}`
  if (dias === 0) return 'vence hoy'
  return `faltan ${dias} día${dias === 1 ? '' : 's'}`
}

type Formulario = {
  numero: string
  vendedor: string
  fecha_cargado: string
  fecha_finalizacion: string
  observaciones: string
}

function formularioVacio(): Formulario {
  const hoy = hoyISORecibo()
  return {
    numero: '',
    vendedor: '',
    fecha_cargado: hoy,
    fecha_finalizacion: proximaFechaRecibo(hoy),
    observaciones: '',
  }
}

export function PaginaRecibosInternos({ soloLectura }: { soloLectura: boolean }) {
  const cliente = useQueryClient()
  const [pestana, setPestana] = useState<'pendientes' | 'completados'>('pendientes')
  const [form, setForm] = useState<Formulario>(formularioVacio)
  const [editandoId, setEditandoId] = useState<string | null>(null)
  // Si el usuario tocó la fecha de finalización a mano, se respeta: no se vuelve
  // a recalcular al cambiar la de cargado.
  const [finManual, setFinManual] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const completados = pestana === 'completados'

  const { data: recibos, isLoading } = useQuery({
    queryKey: ['recibos', pestana],
    queryFn: () => listarRecibos(completados),
    refetchInterval: 60_000,
  })

  function refrescar() {
    void cliente.invalidateQueries({ queryKey: ['recibos'] })
    void cliente.invalidateQueries({ queryKey: ['recibos-por-atender'] })
  }

  function limpiarForm() {
    setForm(formularioVacio())
    setEditandoId(null)
    setFinManual(false)
  }

  const guardar = useMutation({
    mutationFn: async (): Promise<string> => {
      const entrada: EntradaRecibo = {
        numero: form.numero.trim(),
        vendedor: form.vendedor.trim(),
        fecha_cargado: form.fecha_cargado,
        fecha_finalizacion: form.fecha_finalizacion,
        observaciones: form.observaciones.trim() || null,
      }
      const fila = editandoId
        ? await actualizarRecibo(editandoId, entrada)
        : await crearRecibo(entrada)
      return fila.numero
    },
    onSuccess: (numero) => {
      setError(null)
      setMensaje(editandoId ? `Recibo N° ${numero} actualizado.` : `Recibo N° ${numero} cargado.`)
      limpiarForm()
      refrescar()
    },
    onError: (e: Error) => {
      setMensaje(null)
      setError(e.message)
    },
  })

  const cumplir = useMutation({
    mutationFn: (p: { id: string; cumplido: boolean }) => marcarReciboCumplido(p.id, p.cumplido),
    onSuccess: (_fila, p) => {
      setError(null)
      setMensaje(p.cumplido ? 'Recibo marcado como cumplido.' : 'Recibo reabierto.')
      if (editandoId && editandoId === p.id) limpiarForm()
      refrescar()
    },
    onError: (e: Error) => {
      setMensaje(null)
      setError(e.message)
    },
  })

  function editar(r: ReciboInterno) {
    setEditandoId(r.id)
    setFinManual(true)
    setForm({
      numero: r.numero,
      vendedor: r.vendedor,
      fecha_cargado: r.fecha_cargado,
      fecha_finalizacion: r.fecha_finalizacion,
      observaciones: r.observaciones ?? '',
    })
    setPestana('pendientes')
    setMensaje(null)
    setError(null)
  }

  // Al cambiar la fecha de cargado, recalcular la de finalización —salvo que el
  // usuario ya la haya tocado a mano—. Es el "con solo poner una fecha, me tira
  // la próxima".
  function cambiarCargado(valor: string) {
    setForm((f) => ({
      ...f,
      fecha_cargado: valor,
      fecha_finalizacion: finManual ? f.fecha_finalizacion : proximaFechaRecibo(valor),
    }))
  }

  const puedeGuardar = form.numero.trim() !== '' && form.vendedor.trim() !== '' && !!form.fecha_cargado && !!form.fecha_finalizacion

  const lista = recibos ?? []

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Recibos internos</h1>
          <p>
            Control mensual de los recibos internos del stock de los vendedores. La fecha de
            finalización se pone sola (un mes después, corrida al viernes si cae fin de semana) y se
            puede ajustar a mano. Faltando una semana llega un aviso al teléfono del pañol.
          </p>
        </div>
      </header>

      {mensaje && <div className="aviso exito">{mensaje}</div>}
      {error && (
        <div className="aviso error" role="alert">
          {error}
        </div>
      )}
      {soloLectura && (
        <div className="aviso atencion">Podés ver los recibos internos, pero los carga el pañol.</div>
      )}

      {/* Alta / edición. Sólo para quien puede cargar. */}
      {!soloLectura && (
        <section className="tarjeta" style={{ marginBottom: 14 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              marginBottom: 12,
            }}
          >
            <h2 style={{ margin: 0 }}>{editandoId ? 'Editar recibo interno' : 'Cargar un recibo interno'}</h2>
            {/* Importar desde el PDF: lee varios recibos escaneados y los deja para revisar.
                Sólo al cargar uno nuevo (editar es de a uno). */}
            {!editandoId && (
              <ImportarRecibos
                onImportado={(n) => {
                  setError(null)
                  setMensaje(`Se importaron ${n} recibo${n === 1 ? '' : 's'}.`)
                  refrescar()
                }}
              />
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="recibo-numero">N° de recibo interno</label>
              <input
                id="recibo-numero"
                value={form.numero}
                onChange={(e) => setForm((f) => ({ ...f, numero: e.target.value }))}
                placeholder="Ej.: 1234"
              />
            </div>

            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="recibo-vendedor">Vendedor</label>
              <select
                id="recibo-vendedor"
                value={form.vendedor}
                onChange={(e) => setForm((f) => ({ ...f, vendedor: e.target.value }))}
              >
                <option value="">Elegí un vendedor…</option>
                {VENDEDORES_RECIBOS.map((v) => (
                  <option key={v} value={v}>
                    {etiquetaVendedorRecibo(v)}
                  </option>
                ))}
              </select>
            </div>

            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="recibo-cargado">Fecha de cargado</label>
              <input
                id="recibo-cargado"
                type="date"
                value={form.fecha_cargado}
                onChange={(e) => cambiarCargado(e.target.value)}
              />
            </div>

            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="recibo-finaliza">Fecha de finalización</label>
              <input
                id="recibo-finaliza"
                type="date"
                value={form.fecha_finalizacion}
                onChange={(e) => {
                  setFinManual(true)
                  setForm((f) => ({ ...f, fecha_finalizacion: e.target.value }))
                }}
              />
            </div>

            <div className="campo" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
              <label htmlFor="recibo-observaciones">Observaciones (opcional)</label>
              <textarea
                id="recibo-observaciones"
                value={form.observaciones}
                onChange={(e) => setForm((f) => ({ ...f, observaciones: e.target.value }))}
                rows={2}
                placeholder="Anotaciones del pañol. No afecta las fechas ni el estado."
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="primario" disabled={!puedeGuardar || guardar.isPending} onClick={() => guardar.mutate()}>
              {editandoId ? 'Guardar cambios' : 'Agregar recibo'}
            </button>
            {editandoId && (
              <button className="chico" onClick={limpiarForm} disabled={guardar.isPending}>
                Cancelar
              </button>
            )}
          </div>
        </section>
      )}

      {/* Pestañas Pendientes / Completados. */}
      <div style={{ display: 'inline-flex', gap: 6, marginBottom: 12 }}>
        <button
          className={pestana === 'pendientes' ? 'chico primario' : 'chico'}
          aria-pressed={pestana === 'pendientes'}
          onClick={() => setPestana('pendientes')}
        >
          Pendientes
        </button>
        <button
          className={completados ? 'chico primario' : 'chico'}
          aria-pressed={completados}
          onClick={() => setPestana('completados')}
        >
          Recibos completados
        </button>
      </div>

      <section className="tarjeta">
        {isLoading ? (
          <p>Cargando…</p>
        ) : lista.length === 0 ? (
          <p className="vacio">
            {completados ? 'Todavía no hay recibos completados.' : 'No hay recibos internos pendientes.'}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th style={{ width: 120 }}>N° recibo</th>
                <th>Vendedor</th>
                <th style={{ width: 120 }}>Cargado</th>
                <th style={{ width: 150 }}>Finaliza</th>
                <th style={{ width: 120 }}>{completados ? 'Cumplido' : 'Estado'}</th>
                <th>Observaciones</th>
                <th style={{ width: 170 }}></th>
              </tr>
            </thead>
            <tbody>
              {lista.map((r) => (
                <tr key={r.id}>
                  <td>
                    <code>{r.numero}</code>
                  </td>
                  <td>{etiquetaVendedorRecibo(r.vendedor)}</td>
                  <td>{fmtFecha(r.fecha_cargado)}</td>
                  <td>
                    {fmtFecha(r.fecha_finalizacion)}
                    {!completados && (
                      <>
                        <br />
                        <small style={{ color: 'var(--tinta-tenue)' }}>{textoDias(r.dias_restantes)}</small>
                      </>
                    )}
                  </td>
                  <td>
                    {completados ? (
                      fmtFecha(r.cumplido_en ? r.cumplido_en.slice(0, 10) : null)
                    ) : (
                      <span className={`pastilla ${CLASE_ESTADO[r.estado]}`}>
                        {ETIQUETA_ESTADO_RECIBO[r.estado]}
                      </span>
                    )}
                  </td>
                  <td>
                    {r.observaciones ? (
                      <small>{r.observaciones}</small>
                    ) : (
                      <small style={{ color: 'var(--tinta-tenue)' }}>—</small>
                    )}
                  </td>
                  <td>
                    {soloLectura ? null : completados ? (
                      <button
                        className="chico"
                        disabled={cumplir.isPending}
                        onClick={() => cumplir.mutate({ id: r.id, cumplido: false })}
                      >
                        Reabrir
                      </button>
                    ) : (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          className="primario chico"
                          disabled={cumplir.isPending}
                          onClick={() => cumplir.mutate({ id: r.id, cumplido: true })}
                        >
                          Cumplido
                        </button>
                        <button className="chico" onClick={() => editar(r)} disabled={guardar.isPending}>
                          Editar
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
