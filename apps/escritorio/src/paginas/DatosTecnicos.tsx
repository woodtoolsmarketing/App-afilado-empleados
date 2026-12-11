import {
  FORMULARIO_FICHA_VACIO,
  etiquetaTipoHerramienta,
  formularioDesdeFicha,
  resumenMedidas,
  validarFicha,
  type FormularioFicha,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { actualizarFicha, crearFicha, eliminarFicha, listarFichas } from '../servicios/fichasTecnicas'
import { type Antecedente } from '../servicios/antecedentes'
import {
  CamposFicha,
  aplicarAntecedenteAForm,
  construirPrefillItem,
  type ItemPrefill,
  type PrecioPrefill,
} from './fichaCampos'

/**
 * "Cargar datos técnicos" (panel): la ficha técnica de una herramienta a
 * fabricar/cotizar. Cliente (del padrón o a mano), tipo, medidas según el tipo,
 * código (autocompleta), aplicación y máquina. Debajo del cliente, sus
 * cotizaciones anteriores (historial): al elegir una, precarga la ficha y su
 * precio.
 *
 * Se pueden cargar VARIAS herramientas del mismo cliente para una misma
 * cotización: "Agregar otra herramienta" guarda la actual, la suma a la cola y
 * deja el formulario listo para la siguiente (manteniendo el cliente). "Guardar
 * y cotizar" abre el cotizador con TODAS como ítems (con el precio precargado
 * donde lo haya).
 */
export function PaginaDatosTecnicos({ vendedorId }: { vendedorId: string }) {
  const qc = useQueryClient()
  const navegar = useNavigate()
  const [form, setForm] = useState<FormularioFicha>(FORMULARIO_FICHA_VACIO)
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [precio, setPrecio] = useState<PrecioPrefill | null>(null)
  const [cola, setCola] = useState<Array<{ fichaId: string; item: ItemPrefill }>>([])
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [errores, setErrores] = useState<Partial<Record<string, string>>>({})

  function set<K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) {
    setForm((f) => ({ ...f, [clave]: valor }))
  }

  const { data: ultimas } = useQuery({
    queryKey: ['fichas-mias', vendedorId],
    queryFn: () => listarFichas({ vendedorId }),
  })

  function invalidarFichas() {
    void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
    void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
  }

  function limpiarForm() {
    setForm(FORMULARIO_FICHA_VACIO)
    setEditandoId(null)
    setErrores({})
    setPrecio(null)
  }

  function limpiarTodo() {
    limpiarForm()
    setCola([])
    setMensaje(null)
  }

  /** Vacía el formulario de la herramienta pero mantiene el cliente (para la siguiente). */
  function reiniciarMismaCliente() {
    setForm((f) => ({
      ...FORMULARIO_FICHA_VACIO,
      cliente: f.cliente,
      cliente_nombre: f.cliente_nombre,
      cliente_codigo: f.cliente_codigo,
      cliente_cuit: f.cliente_cuit,
    }))
    setPrecio(null)
    setEditandoId(null)
    setErrores({})
  }

  function aplicarAntecedente(a: Antecedente) {
    const r = aplicarAntecedenteAForm(a, form)
    setForm(r.form)
    setPrecio(r.precio)
    setErrores({})
    setMensaje('Precargado desde un antecedente — revisá y completá lo que falte.')
  }

  /** Los datos del cliente para precargar el cotizador (igual para toda la cola). */
  function clientePrefillActual() {
    const c = form.cliente
    return {
      clienteId: c?.cliente_id ?? null,
      senores: (c?.razon_social ?? form.cliente_nombre).trim(),
      cuit: (c?.cuit ?? form.cliente_cuit) || undefined,
      domicilio: c?.direccion ?? undefined,
      localidad: c?.localidad ?? undefined,
    }
  }

  /** Guarda la ficha actual (crea o actualiza). Devuelve el id. */
  async function guardarActual(): Promise<string> {
    if (editandoId) {
      await actualizarFicha(editandoId, form)
      return editandoId
    }
    const creada = await crearFicha(form, vendedorId)
    return creada.id
  }

  const onError = (e: Error) => setMensaje(`No se pudo guardar: ${e.message}`)

  const borrar = useMutation({
    mutationFn: (id: string) => eliminarFicha(id),
    onSuccess: () => {
      invalidarFichas()
      setMensaje('Ficha eliminada.')
    },
    onError: (e: Error) => setMensaje(`No se pudo eliminar: ${e.message}`),
  })

  const soloGuardar = useMutation({
    mutationFn: guardarActual,
    onSuccess: () => {
      invalidarFichas()
      setMensaje(editandoId ? 'Ficha actualizada.' : 'Ficha técnica guardada.')
      limpiarTodo()
    },
    onError,
  })

  const agregarOtra = useMutation({
    mutationFn: guardarActual,
    onSuccess: (id) => {
      invalidarFichas()
      const item = construirPrefillItem(form, precio)
      setCola((c) => [...c, { fichaId: id, item }])
      reiniciarMismaCliente()
      setMensaje('Herramienta agregada. Cargá la siguiente para la misma cotización.')
    },
    onError,
  })

  const cotizar = useMutation({
    mutationFn: guardarActual,
    onSuccess: (id) => {
      invalidarFichas()
      const fichaIds = [...cola.map((c) => c.fichaId), id]
      const herramientasPrefill = [...cola.map((c) => c.item), construirPrefillItem(form, precio)]
      navegar('/ventas/cotizacion', {
        state: { fichaIds, clientePrefill: clientePrefillActual(), herramientasPrefill },
      })
    },
    onError,
  })

  function alGuardar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    soloGuardar.mutate()
  }

  function alAgregarOtra() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    agregarOtra.mutate()
  }

  function alGuardarYCotizar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    cotizar.mutate()
  }

  const trabajando = soloGuardar.isPending || agregarOtra.isPending || cotizar.isPending
  const hayCola = cola.length > 0

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>{editandoId ? 'Editar ficha técnica' : 'Cargar datos técnicos'}</h1>
          <p>La herramienta a fabricar o cotizar: cliente, tipo, medidas y aplicación.</p>
        </div>
        {editandoId ? (
          <button className="chico" onClick={limpiarTodo}>
            Cancelar edición
          </button>
        ) : null}
      </header>

      {mensaje ? (
        <div className="aviso exito" role="status" style={{ marginBottom: 16 }}>
          {mensaje}
        </div>
      ) : null}

      <section className="tarjeta" style={{ marginBottom: 18 }}>
        <CamposFicha
          form={form}
          set={set}
          setForm={setForm}
          errores={errores}
          clienteBloqueado={hayCola}
          onAplicarAntecedente={aplicarAntecedente}
        />

        {hayCola ? (
          <ColaHerramientas cola={cola} onQuitar={(i) => setCola((c) => c.filter((_, j) => j !== i))} />
        ) : null}

        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <button className="primario" onClick={alGuardar} disabled={trabajando}>
            {editandoId ? 'Guardar cambios' : 'Guardar ficha'}
          </button>
          {!editandoId ? (
            <button className="chico" onClick={alAgregarOtra} disabled={trabajando}>
              ➕ Agregar otra herramienta
            </button>
          ) : null}
          <button className="chico" onClick={alGuardarYCotizar} disabled={trabajando}>
            🧮 {hayCola ? `Guardar y cotizar las ${cola.length + 1} juntas` : 'Guardar y cotizar'}
          </button>
          <button className="chico" onClick={limpiarTodo} disabled={trabajando}>
            Limpiar
          </button>
        </div>
      </section>

      <section className="tarjeta">
        <h2>Últimas que cargaste</h2>
        {!ultimas || ultimas.length === 0 ? (
          <p className="vacio">Todavía no cargaste ninguna ficha.</p>
        ) : (
          <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Herramienta</th>
                  <th>Medidas</th>
                  <th>Código</th>
                  <th>Cargada</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ultimas.slice(0, 15).map((f) => (
                  <tr key={f.id}>
                    <td>{f.cliente_nombre}</td>
                    <td>{etiquetaTipoHerramienta(f.tipo_herramienta, f.tipo_otros)}</td>
                    <td>{resumenMedidas(f.medidas) || '—'}</td>
                    <td>{f.codigo_herramienta ?? '—'}</td>
                    <td>{new Date(f.creado_en).toLocaleDateString('es-AR', { dateStyle: 'short' })}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="chico"
                        disabled={hayCola}
                        title={hayCola ? 'Terminá o limpiá la cotización en curso para editar' : undefined}
                        onClick={() => {
                          setCola([])
                          setPrecio(null)
                          setEditandoId(f.id)
                          setForm(formularioDesdeFicha(f))
                          setErrores({})
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                      >
                        Editar
                      </button>{' '}
                      <button
                        className="chico peligro"
                        disabled={borrar.isPending}
                        onClick={() => {
                          if (confirm(`¿Eliminar la ficha de ${f.cliente_nombre}?`)) borrar.mutate(f.id)
                        }}
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

/** La cola de herramientas que se van a cotizar juntas (chips con quitar). */
function ColaHerramientas({
  cola,
  onQuitar,
}: {
  cola: Array<{ fichaId: string; item: ItemPrefill }>
  onQuitar: (indice: number) => void
}) {
  return (
    <div
      style={{
        marginTop: 12,
        border: '1px solid var(--borde, #ddd)',
        borderRadius: 8,
        padding: 10,
        background: 'var(--fondo-tenue, #f6f6f6)',
      }}
    >
      <strong style={{ fontSize: 13 }}>Se cotizarán juntas ({cola.length}):</strong>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {cola.map((c, i) => (
          <span
            key={c.fichaId}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '3px 8px',
              border: '1px solid var(--borde, #ccc)',
              borderRadius: 999,
              background: 'var(--panel, #fff)',
              fontSize: 13,
            }}
          >
            {c.item.texto}
            {c.item.unit ? ` · ${c.item.moneda || '$'} ${c.item.unit}` : ''}
            <button
              className="chico"
              title="Quitar de la cotización"
              onClick={() => onQuitar(i)}
              style={{ padding: '0 6px', lineHeight: 1.6 }}
            >
              ✕
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
