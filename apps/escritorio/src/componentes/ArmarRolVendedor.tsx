import { fechaLocalISO } from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { supabase } from '../nucleo/supabase'

/**
 * "Armar rol de visita a vendedor" (ítem 10).
 *
 * Opción aparte —vive en Rol maestro y en Roles de visita— para armar el
 * recorrido rápido: se elige el vendedor y el día, se filtran los clientes por
 * ZONA, nombre o código, se tildan varios y se agregan TODOS juntos.
 *
 * El alta va por `agregar_paradas_lote`, que adentro usa la misma
 * `agregar_parada` del alta de a uno (con su control de cliente habilitado, el
 * snapshot y el orden). Si el vendedor todavía no tiene rol ese día, se crea.
 */

interface CandidatoRol {
  cliente_id: string
  codigo: string
  razon_social: string
  zona: string | null
  direccion_id: string
  direccion: string
}

interface VendedorRef {
  id: string
  nombre_completo: string
  codigo_vendedor: string | null
}

const LIMITE = 300

export function ArmarRolVendedor({
  vendedores,
  vendedorInicial,
  fechaInicial,
  onCerrar,
  onListo,
}: {
  vendedores: VendedorRef[]
  vendedorInicial?: string
  fechaInicial?: string
  onCerrar: () => void
  /** Avisa al host (vendedor, fecha) tras agregar, para que abra ese rol. */
  onListo?: (vendedorId: string, fecha: string) => void
}) {
  const qc = useQueryClient()
  const [vendedorId, setVendedorId] = useState(vendedorInicial ?? '')
  const [fecha, setFecha] = useState(fechaInicial ?? fechaLocalISO(new Date()))
  const [zona, setZona] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [termino, setTermino] = useState('')
  const [seleccionados, setSeleccionados] = useState<Map<string, CandidatoRol>>(new Map())
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // La búsqueda es una consulta al servidor, no un filtro en memoria: con debounce.
  useEffect(() => {
    const t = setTimeout(() => setTermino(busqueda.trim()), 300)
    return () => clearTimeout(t)
  }, [busqueda])

  const { data: zonas } = useQuery({
    queryKey: ['zonas-clientes'],
    queryFn: async () => {
      const { data, error: err } = await supabase.rpc('zonas_de_clientes')
      if (err) throw err
      return ((data ?? []) as Array<{ zona: string }>).map((r) => r.zona)
    },
  })

  /** Los clientes que ya están en el rol de ese vendedor+día (para no repetir). */
  const { data: yaEnRol } = useQuery({
    queryKey: ['armar-rol-existentes', vendedorId, fecha],
    enabled: !!vendedorId,
    queryFn: async () => {
      const { data: rol } = await supabase
        .from('roles_visita')
        .select('id')
        .eq('vendedor_id', vendedorId)
        .eq('fecha', fecha)
        .maybeSingle<{ id: string }>()
      if (!rol) return new Set<string>()
      const { data: paradas } = await supabase
        .from('paradas')
        .select('cliente_id')
        .eq('rol_visita_id', rol.id)
      return new Set(
        ((paradas ?? []) as Array<{ cliente_id: string | null }>)
          .map((p) => p.cliente_id)
          .filter((x): x is string => !!x),
      )
    },
  })

  const { data: candidatos, isFetching } = useQuery({
    queryKey: ['clientes-para-rol', zona, termino],
    queryFn: async () => {
      const { data, error: err } = await supabase.rpc('clientes_para_rol', {
        p_zona: zona || null,
        p_texto: termino || null,
        p_limite: LIMITE,
      })
      if (err) throw err
      return (data ?? []) as CandidatoRol[]
    },
  })

  const disponibles = useMemo(
    () => (candidatos ?? []).filter((c) => !(yaEnRol?.has(c.cliente_id) ?? false)),
    [candidatos, yaEnRol],
  )
  /** Cuántos del resultado quedaron afuera por estar ya en el rol. */
  const yaCargados = (candidatos?.length ?? 0) - disponibles.length

  function alternar(c: CandidatoRol) {
    setSeleccionados((prev) => {
      const m = new Map(prev)
      if (m.has(c.cliente_id)) m.delete(c.cliente_id)
      else m.set(c.cliente_id, c)
      return m
    })
  }

  function seleccionarVisibles() {
    setSeleccionados((prev) => {
      const m = new Map(prev)
      for (const c of disponibles) m.set(c.cliente_id, c)
      return m
    })
  }

  const agregar = useMutation({
    mutationFn: async () => {
      if (!vendedorId) throw new Error('Elegí un vendedor.')
      if (seleccionados.size === 0) throw new Error('Tildá al menos un cliente.')

      // Si el vendedor no tiene rol ese día, se crea (planificado).
      let rolId: string
      const { data: rol } = await supabase
        .from('roles_visita')
        .select('id')
        .eq('vendedor_id', vendedorId)
        .eq('fecha', fecha)
        .maybeSingle<{ id: string }>()
      if (rol) {
        rolId = rol.id
      } else {
        const { data: nuevo, error: errCrear } = await supabase
          .from('roles_visita')
          .insert({ vendedor_id: vendedorId, fecha, estado: 'planificado' })
          .select('id')
          .single<{ id: string }>()
        if (errCrear) throw new Error(errCrear.message)
        rolId = nuevo.id
      }

      const items = [...seleccionados.values()].map((c) => ({
        cliente_id: c.cliente_id,
        direccion_id: c.direccion_id,
      }))
      const { data, error: errLote } = await supabase.rpc('agregar_paradas_lote', {
        p_rol_visita_id: rolId,
        p_clientes: items,
      })
      if (errLote) throw new Error(errLote.message)
      return (data as number) ?? 0
    },
    onSuccess: (cantidad) => {
      setError(null)
      setMensaje(
        cantidad === 1
          ? 'Se agregó 1 cliente al recorrido.'
          : `Se agregaron ${cantidad} clientes al recorrido.`,
      )
      setSeleccionados(new Map())
      void qc.invalidateQueries({ queryKey: ['rol-visita'] })
      void qc.invalidateQueries({ queryKey: ['armar-rol-existentes', vendedorId, fecha] })
      onListo?.(vendedorId, fecha)
    },
    onError: (e: Error) => {
      setMensaje(null)
      setError(e.message)
    },
  })

  const vendedorElegido = vendedores.find((v) => v.id === vendedorId)
  const etiquetaAgregar = agregar.isPending
    ? 'Agregando…'
    : `Agregar ${seleccionados.size} al recorrido`

  return (
    <div
      onClick={onCerrar}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 1000,
      }}
    >
      <div
        className="tarjeta"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 760,
          width: '100%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <h2 style={{ marginTop: 0 }}>Armar rol de visita a vendedor</h2>
        <p style={{ color: 'var(--tinta-suave)', fontSize: 13, marginTop: -6 }}>
          Elegí el vendedor y el día, filtrá por zona o nombre, tildá los clientes y agregalos
          todos juntos.
        </p>

        {/* Vendedor + fecha */}
        <div className="fila" style={{ gap: 10 }}>
          <div className="campo" style={{ marginBottom: 8, flex: 2 }}>
            <label htmlFor="armar-vendedor">Vendedor</label>
            <select
              id="armar-vendedor"
              value={vendedorId}
              onChange={(e) => setVendedorId(e.target.value)}
            >
              <option value="">Elegí un vendedor…</option>
              {vendedores.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.codigo_vendedor ? `#${v.codigo_vendedor} · ` : ''}
                  {v.nombre_completo}
                </option>
              ))}
            </select>
          </div>
          <div className="campo" style={{ marginBottom: 8, flex: 1 }}>
            <label htmlFor="armar-fecha">Fecha</label>
            <input
              id="armar-fecha"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </div>
        </div>

        {/* Filtros */}
        <div className="fila" style={{ gap: 10 }}>
          <div className="campo" style={{ marginBottom: 8, flex: 1 }}>
            <label htmlFor="armar-zona">Zona</label>
            <select id="armar-zona" value={zona} onChange={(e) => setZona(e.target.value)}>
              <option value="">Todas las zonas</option>
              {(zonas ?? []).map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div className="campo" style={{ marginBottom: 8, flex: 2 }}>
            <label htmlFor="armar-busqueda">Nombre o código</label>
            <input
              id="armar-busqueda"
              placeholder="Buscar por nombre o código…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
        </div>

        {mensaje && (
          <div className="aviso exito" style={{ marginBottom: 8 }}>
            {mensaje}
          </div>
        )}
        {error && (
          <div className="aviso error" role="alert" style={{ marginBottom: 8 }}>
            {error}
          </div>
        )}

        {/* Lista con tildes */}
        <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--borde)', borderRadius: 6 }}>
          <table style={{ fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ width: 36 }} />
                <th style={{ width: 70 }}>Código</th>
                <th>Razón social</th>
                <th style={{ width: 52 }}>Zona</th>
                <th>Dirección</th>
              </tr>
            </thead>
            <tbody>
              {disponibles.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--tinta-suave)' }}>
                    {isFetching ? 'Buscando…' : 'No hay clientes ruteables con ese filtro.'}
                  </td>
                </tr>
              ) : (
                disponibles.map((c) => {
                  const tildado = seleccionados.has(c.cliente_id)
                  return (
                    <tr
                      key={c.cliente_id}
                      onClick={() => alternar(c)}
                      style={{ cursor: 'pointer', background: tildado ? 'var(--resalte, #eef6ff)' : undefined }}
                    >
                      <td style={{ textAlign: 'center' }}>
                        <input type="checkbox" checked={tildado} readOnly />
                      </td>
                      <td>
                        <code>{c.codigo}</code>
                      </td>
                      <td>{c.razon_social}</td>
                      <td>{c.zona ?? '—'}</td>
                      <td>
                        <small>{c.direccion}</small>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginTop: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 13, color: 'var(--tinta-suave)' }}>
            {disponibles.length > 0 && (
              <button className="chico" onClick={seleccionarVisibles} style={{ marginRight: 8 }}>
                Tildar los {disponibles.length}
              </button>
            )}
            <strong>{seleccionados.size}</strong> seleccionado
            {seleccionados.size === 1 ? '' : 's'}
            {yaCargados > 0 ? ` · ${yaCargados} ya en el rol` : ''}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {seleccionados.size > 0 && (
              <button className="chico" onClick={() => setSeleccionados(new Map())}>
                Limpiar
              </button>
            )}
            <button onClick={onCerrar} disabled={agregar.isPending}>
              Cerrar
            </button>
            <button
              className="primario"
              disabled={agregar.isPending || !vendedorId || seleccionados.size === 0}
              onClick={() => agregar.mutate()}
              title={vendedorElegido ? undefined : 'Elegí un vendedor'}
            >
              {etiquetaAgregar}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
