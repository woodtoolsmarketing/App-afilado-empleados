import {
  CAMPOS_MEDIDA,
  CAMPOS_MEDIDA_POR_TIPO,
  FORMULARIO_FICHA_VACIO,
  MEDIDAS_FORM_VACIO,
  TIPOS_HERRAMIENTA_VENTA,
  etiquetaTipoHerramienta,
  formularioDesdeFicha,
  inferirTipo,
  medidasDeDescripcion,
  payloadFichaDesdeFormulario,
  resumenMedidas,
  validarFicha,
  type CampoMedida,
  type ClienteBuscado,
  type FormularioFicha,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import {
  actualizarFicha,
  crearFicha,
  eliminarFicha,
  listarFichas,
  sugerenciasFicha,
} from '../servicios/fichasTecnicas'
import { buscarClientes } from '../servicios/notasPedido'
import { actualizarAntecedente, antecedentesDeCliente, type Antecedente } from '../servicios/antecedentes'

/**
 * "Cargar datos técnicos" (panel): la ficha técnica de una herramienta a
 * fabricar/cotizar. Cliente (del padrón o a mano), tipo, medidas según el tipo,
 * código (autocompleta con lo ya cargado), aplicación y máquina. Justo DEBAJO del
 * cliente aparece un desplegable con sus cotizaciones anteriores (historial): al
 * elegir una, precarga la ficha. El plano de AutoCAD es sólo el número.
 */
export function PaginaDatosTecnicos({ vendedorId }: { vendedorId: string }) {
  const qc = useQueryClient()
  const navegar = useNavigate()
  const [form, setForm] = useState<FormularioFicha>(FORMULARIO_FICHA_VACIO)
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [errores, setErrores] = useState<Partial<Record<string, string>>>({})

  function set<K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) {
    setForm((f) => ({ ...f, [clave]: valor }))
  }

  const { data: ultimas } = useQuery({
    queryKey: ['fichas-mias', vendedorId],
    queryFn: () => listarFichas({ vendedorId }),
  })

  const guardar = useMutation({
    mutationFn: async () => {
      if (editandoId) await actualizarFicha(editandoId, form)
      else await crearFicha(form, vendedorId)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
      void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
      setMensaje(editandoId ? 'Ficha actualizada.' : 'Ficha técnica guardada.')
      limpiar()
    },
    onError: (e: Error) => setMensaje(`No se pudo guardar: ${e.message}`),
  })

  const borrar = useMutation({
    mutationFn: (id: string) => eliminarFicha(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
      void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
      setMensaje('Ficha eliminada.')
    },
    onError: (e: Error) => setMensaje(`No se pudo eliminar: ${e.message}`),
  })

  function limpiar() {
    setForm(FORMULARIO_FICHA_VACIO)
    setEditandoId(null)
    setErrores({})
  }

  // Precarga la ficha desde una cotización anterior (el cliente ya está elegido
  // arriba; sólo completamos lo que entra en el molde, el resto queda editable).
  function aplicarAntecedente(a: Antecedente) {
    const desc = (a.descripcion ?? '').trim()
    const tipo = inferirTipo(desc)
    const medidas = { ...MEDIDAS_FORM_VACIO, ...medidasDeDescripcion(desc, tipo) }
    setForm((f) => ({
      ...f,
      tipo_herramienta: tipo,
      tipo_otros: tipo === 'otros' ? desc.slice(0, 60) : f.tipo_otros,
      descripcion: desc,
      medidas,
      medidas_otras: '',
      codigo_herramienta: a.cod_wt ?? a.cod_producto_cliente ?? f.codigo_herramienta,
      plano_numero: a.cod_wt ?? f.plano_numero,
    }))
    setErrores({})
    setMensaje('Precargado desde un antecedente — revisá y completá lo que falte.')
  }

  function alGuardar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    guardar.mutate()
  }

  // Guardar la ficha y cotizarla de una: se guarda la ficha y se abre el
  // cotizador precargado y enganchado a ella, así quedan JUNTAS en el historial.
  const cotizar = useMutation({
    mutationFn: async (): Promise<string> => {
      if (editandoId) {
        await actualizarFicha(editandoId, form)
        return editandoId
      }
      const creada = await crearFicha(form, vendedorId)
      return creada.id
    },
    onSuccess: (fichaId) => {
      void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
      void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
      const payload = payloadFichaDesdeFormulario(form)
      const herr = etiquetaTipoHerramienta(payload.tipo_herramienta, payload.tipo_otros)
      const resumen = resumenMedidas(payload.medidas)
      const descr = payload.descripcion?.trim()
      const base = descr || (resumen ? `${herr} ${resumen}` : herr)
      const cod = payload.codigo_herramienta?.trim()
      navegar('/ventas/cotizacion', {
        state: {
          fichaId,
          clientePrefill: {
            clienteId: form.cliente?.cliente_id ?? null,
            senores: payload.cliente_nombre,
            cuit: payload.cliente_cuit ?? undefined,
            domicilio: form.cliente?.direccion ?? undefined,
            localidad: form.cliente?.localidad ?? undefined,
          },
          // El código de herramienta va adelante de la descripción del ítem.
          herramientaPrefill: cod ? `${cod} · ${base}` : base,
        },
      })
    },
    onError: (e: Error) => setMensaje(`No se pudo guardar: ${e.message}`),
  })

  function alGuardarYCotizar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    cotizar.mutate()
  }

  const camposMedida = CAMPOS_MEDIDA_POR_TIPO[form.tipo_herramienta]

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>{editandoId ? 'Editar ficha técnica' : 'Cargar datos técnicos'}</h1>
          <p>La herramienta a fabricar o cotizar: cliente, tipo, medidas y aplicación.</p>
        </div>
        {editandoId ? (
          <button className="chico" onClick={limpiar}>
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
        <SelectorCliente
          form={form}
          error={errores.cliente_nombre}
          alElegir={(c) => setForm((f) => ({ ...f, cliente: c }))}
          alCambiarCampo={set}
        />

        {/* Debajo del cliente: sus cotizaciones anteriores (historial). */}
        <AntecedentesInline form={form} onAplicar={aplicarAntecedente} />

        <div className="campo">
          <label htmlFor="descripcion">Descripción</label>
          <textarea
            id="descripcion"
            value={form.descripcion}
            onChange={(e) => set('descripcion', e.target.value)}
            placeholder="Qué es la herramienta (lo precarga un antecedente; editable)"
            rows={2}
            style={{ resize: 'vertical', width: '100%' }}
          />
        </div>

        <div className="fila">
          <div className="campo">
            <label htmlFor="tipo">Tipo de herramienta</label>
            <select
              id="tipo"
              value={form.tipo_herramienta}
              onChange={(e) =>
                set('tipo_herramienta', e.target.value as FormularioFicha['tipo_herramienta'])
              }
            >
              {TIPOS_HERRAMIENTA_VENTA.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.etiqueta}
                </option>
              ))}
            </select>
          </div>
          {form.tipo_herramienta === 'otros' ? (
            <div className="campo">
              <label htmlFor="tipo-otros">¿Qué herramienta es?</label>
              <input
                id="tipo-otros"
                value={form.tipo_otros}
                onChange={(e) => set('tipo_otros', e.target.value)}
                placeholder="Escribí el tipo"
              />
              {errores.tipo_otros ? (
                <small style={{ color: 'var(--rojo-accion)' }}>{errores.tipo_otros}</small>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Medidas: las que tienen sentido para el tipo elegido, más "otras" a mano. */}
        <label className="etiqueta-grupo" style={{ fontWeight: 600, display: 'block', margin: '6px 0' }}>
          Medidas
        </label>
        {camposMedida.length > 0 ? (
          <div className="rejilla" style={{ marginBottom: 10 }}>
            {camposMedida.map((clave) => (
              <CampoMedidaInput
                key={clave}
                clave={clave}
                valor={form.medidas[clave]}
                onChange={(v) => setForm((f) => ({ ...f, medidas: { ...f.medidas, [clave]: v } }))}
              />
            ))}
          </div>
        ) : null}
        <div className="campo">
          <label htmlFor="medidas-otras">
            {camposMedida.length > 0 ? 'Otras medidas' : 'Medidas'}
          </label>
          <input
            id="medidas-otras"
            value={form.medidas_otras}
            onChange={(e) => set('medidas_otras', e.target.value)}
            placeholder="Lo que no entre arriba, a mano"
          />
        </div>

        <div className="fila">
          <CampoConSugerencias
            id="codigo-herr"
            etiqueta="Código de la herramienta"
            valor={form.codigo_herramienta}
            campo="codigo_herramienta"
            placeholder="Tab completa con un código ya usado"
            onChange={(v) => set('codigo_herramienta', v)}
          />
        </div>
        <div className="fila">
          <CampoConSugerencias
            id="aplicacion"
            etiqueta="Aplicación"
            valor={form.aplicacion}
            campo="aplicacion"
            placeholder="Para qué se usa"
            onChange={(v) => set('aplicacion', v)}
          />
          <CampoConSugerencias
            id="maquina"
            etiqueta="Máquina"
            valor={form.maquina}
            campo="maquina"
            placeholder="En qué máquina se usa"
            onChange={(v) => set('maquina', v)}
          />
        </div>
        <div className="fila">
          <div className="campo">
            <label htmlFor="plano">N° de plano</label>
            <input
              id="plano"
              value={form.plano_numero}
              onChange={(e) => set('plano_numero', e.target.value)}
              placeholder="El número de plano de AutoCAD"
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="primario" onClick={alGuardar} disabled={guardar.isPending || cotizar.isPending}>
            {editandoId ? 'Guardar cambios' : 'Guardar ficha'}
          </button>
          <button className="chico" onClick={alGuardarYCotizar} disabled={guardar.isPending || cotizar.isPending}>
            🧮 Guardar y cotizar
          </button>
          <button className="chico" onClick={limpiar} disabled={guardar.isPending || cotizar.isPending}>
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
                        onClick={() => {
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

/** Buscador de cliente del padrón (código / razón social / CUIT) o carga a mano. */
function SelectorCliente({
  form,
  error,
  alElegir,
  alCambiarCampo,
}: {
  form: FormularioFicha
  error?: string
  alElegir: (c: ClienteBuscado | null) => void
  alCambiarCampo: <K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const { data: resultados } = useQuery({
    queryKey: ['buscar-cliente-ficha', busqueda],
    queryFn: () => buscarClientes(busqueda),
    enabled: busqueda.trim().length >= 2 && !form.cliente,
  })

  if (form.cliente) {
    const c = form.cliente
    return (
      <div className="campo">
        <label>Cliente</label>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 10px',
            border: '1px solid var(--borde, #ccc)',
            borderRadius: 8,
          }}
        >
          <span>
            <strong>{c.razon_social}</strong>
            {c.codigo ? ` · #${c.codigo}` : ''}
            {c.cuit ? ` · ${c.cuit}` : ''}
          </span>
          <button className="chico" onClick={() => alElegir(null)}>
            Cambiar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="campo" style={{ position: 'relative' }}>
      <label htmlFor="buscar-cliente">Cliente</label>
      <input
        id="buscar-cliente"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        placeholder="Buscar por código, razón social o CUIT"
        autoComplete="off"
      />
      {error ? <small style={{ color: 'var(--rojo-accion)' }}>{error}</small> : null}

      {busqueda.trim().length >= 2 && resultados && resultados.length > 0 ? (
        <div className="sugerencias-dir" style={{ position: 'absolute', zIndex: 5, top: '100%', left: 0, right: 0 }}>
          {resultados.slice(0, 10).map((c) => (
            <button
              key={c.cliente_id}
              type="button"
              onClick={() => {
                alElegir(c)
                setBusqueda('')
              }}
            >
              <strong>{c.razon_social}</strong>
              {c.codigo ? ` · #${c.codigo}` : ''}
              {c.cuit ? ` · ${c.cuit}` : ''}
            </button>
          ))}
        </div>
      ) : null}

      {/* Si no está en el padrón, se carga a mano. */}
      <details style={{ marginTop: 8 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--tinta-tenue)' }}>
          No está en el padrón — cargarlo a mano
        </summary>
        <div className="fila" style={{ marginTop: 8 }}>
          <div className="campo">
            <label htmlFor="cli-nombre">Nombre / razón social</label>
            <input
              id="cli-nombre"
              value={form.cliente_nombre}
              onChange={(e) => alCambiarCampo('cliente_nombre', e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor="cli-codigo">Código</label>
            <input
              id="cli-codigo"
              value={form.cliente_codigo}
              onChange={(e) => alCambiarCampo('cliente_codigo', e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor="cli-cuit">CUIT / DNI</label>
            <input
              id="cli-cuit"
              value={form.cliente_cuit}
              onChange={(e) => alCambiarCampo('cliente_cuit', e.target.value)}
            />
          </div>
        </div>
      </details>
    </div>
  )
}

/** Un campo numérico de medida (Ø, ancho, dientes…). */
function CampoMedidaInput({
  clave,
  valor,
  onChange,
}: {
  clave: CampoMedida
  valor: string
  onChange: (v: string) => void
}) {
  const meta = CAMPOS_MEDIDA.find((c) => c.clave === clave)
  return (
    <div className="campo">
      <label htmlFor={`med-${clave}`}>
        {meta?.etiqueta}
        {meta?.sufijo ? <span style={{ color: 'var(--tinta-tenue)' }}> ({meta.sufijo})</span> : null}
      </label>
      <input
        id={`med-${clave}`}
        value={valor}
        inputMode="decimal"
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

/**
 * Un campo de texto que autocompleta con lo ya cargado (aplicación, máquina,
 * código). Muestra un `datalist` y, al apretar Tab, completa con la primera
 * coincidencia que empiece igual.
 */
function CampoConSugerencias({
  id,
  etiqueta,
  valor,
  campo,
  placeholder,
  onChange,
}: {
  id: string
  etiqueta: string
  valor: string
  campo: 'aplicacion' | 'maquina' | 'codigo_herramienta'
  placeholder?: string
  onChange: (v: string) => void
}) {
  const [foco, setFoco] = useState(false)
  const [prefijo, setPrefijo] = useState('')

  // Se consulta por el prefijo tipeado, no por cada tecla, con un respiro.
  useEffect(() => {
    const t = setTimeout(() => setPrefijo(valor), 200)
    return () => clearTimeout(t)
  }, [valor])

  const { data } = useQuery({
    queryKey: ['sugerencias-ficha', campo, prefijo],
    queryFn: () => sugerenciasFicha(campo, prefijo),
    enabled: foco,
    staleTime: 60_000,
  })
  const lista = data ?? []

  function alTeclado(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Tab' || valor.trim() === '') return
    const v = valor.toLowerCase()
    const match = lista.find((s) => s.toLowerCase().startsWith(v) && s.toLowerCase() !== v)
    if (match) onChange(match) // sin preventDefault: el Tab igual mueve el foco
  }

  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input
        id={id}
        list={`dl-${id}`}
        value={valor}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => setFoco(true)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={alTeclado}
      />
      <datalist id={`dl-${id}`}>
        {lista.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  )
}

/**
 * Debajo del cliente: el desplegable con sus cotizaciones anteriores (historial).
 * Aparece cuando hay un cliente elegido. Al elegir una del desplegable, precarga
 * la ficha; además deja editar su precio/fecha/vendido (se guarda en el historial).
 */
function AntecedentesInline({
  form,
  onAplicar,
}: {
  form: FormularioFicha
  onAplicar: (a: Antecedente) => void
}) {
  const clienteId = form.cliente?.cliente_id ?? null
  const clienteNombre = form.cliente?.razon_social ?? (form.cliente_nombre.trim() || null)
  const hayCliente = !!clienteId || !!clienteNombre
  const [selId, setSelId] = useState('')
  const [filtroTipo, setFiltroTipo] = useState('')
  const [filtroAnio, setFiltroAnio] = useState('')

  const { data: lista } = useQuery({
    queryKey: ['antecedentes-inline', clienteId ?? clienteNombre ?? ''],
    queryFn: () => antecedentesDeCliente({ clienteId, clienteNombre, texto: '' }),
    enabled: hayCliente,
    staleTime: 60_000,
  })

  // Al cambiar de cliente se limpia la selección y los filtros.
  useEffect(() => {
    setSelId('')
    setFiltroTipo('')
    setFiltroAnio('')
  }, [clienteId, clienteNombre])
  // Al cambiar un filtro, se limpia la selección (la de antes puede quedar fuera).
  useEffect(() => {
    setSelId('')
  }, [filtroTipo, filtroAnio])

  if (!hayCliente) return null
  const antecedentes = lista ?? []
  // Tipo (inferido de la descripción) y año de cada antecedente, para los filtros.
  const conMeta = antecedentes.map((a) => ({
    a,
    tipo: inferirTipo(a.descripcion ?? ''),
    anio: a.fecha ? a.fecha.slice(0, 4) : '',
  }))
  const tiposPresentes = Array.from(new Set(conMeta.map((x) => x.tipo)))
  const anios = Array.from(new Set(conMeta.map((x) => x.anio).filter(Boolean))).sort().reverse()
  const filtrados = conMeta.filter(
    (x) => (!filtroTipo || x.tipo === filtroTipo) && (!filtroAnio || x.anio === filtroAnio),
  )
  const sel = antecedentes.find((a) => a.id === selId) ?? null

  if (antecedentes.length === 0) {
    return (
      <div className="campo">
        <label>Cotizaciones anteriores de este cliente</label>
        <p style={{ color: 'var(--tinta-tenue)', fontSize: 13, margin: '2px 0 0' }}>
          No tiene cotizaciones anteriores cargadas.
        </p>
      </div>
    )
  }

  return (
    <div className="campo">
      <label htmlFor="antec">Cotizaciones anteriores de este cliente</label>
      <div className="fila" style={{ marginBottom: 6 }}>
        <div className="campo">
          <label htmlFor="f-tipo" style={{ fontSize: 12 }}>
            Herramienta
          </label>
          <select id="f-tipo" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
            <option value="">Todas</option>
            {tiposPresentes.map((t) => (
              <option key={t} value={t}>
                {etiquetaTipoHerramienta(t, null)}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="f-anio" style={{ fontSize: 12 }}>
            Año
          </label>
          <select id="f-anio" value={filtroAnio} onChange={(e) => setFiltroAnio(e.target.value)}>
            <option value="">Todos</option>
            {anios.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>
      <select
        id="antec"
        value={selId}
        onChange={(e) => {
          setSelId(e.target.value)
          const a = antecedentes.find((x) => x.id === e.target.value)
          if (a) onAplicar(a)
        }}
      >
        <option value="">— Traer de una cotización anterior ({filtrados.length}) —</option>
        {filtrados.map(({ a }) => (
          <option key={a.id} value={a.id}>
            {etiquetaAntecedente(a)}
          </option>
        ))}
      </select>
      {sel ? <AntecedenteDatosEditables a={sel} /> : null}
    </div>
  )
}

/** Etiqueta compacta de un antecedente para el desplegable. */
function etiquetaAntecedente(a: Antecedente): string {
  const desc = (a.descripcion || '(sin descripción)').replace(/\s+/g, ' ').trim()
  const corta = desc.length > 70 ? desc.slice(0, 70) + '…' : desc
  const precio = a.precio_texto ? ` · ${a.precio_texto}` : ''
  const fecha = a.fecha ? ` · ${a.fecha}` : a.fecha_texto ? ` · ${a.fecha_texto}` : ''
  const v = a.vendido_norm === true ? ' ✓' : a.vendido_norm === false ? ' ✗' : ''
  return `${corta}${precio}${fecha}${v}`
}

/** Precio / fecha / vendido de la cotización anterior, editables (se guardan en el historial). */
function AntecedenteDatosEditables({ a }: { a: Antecedente }) {
  const [precio, setPrecio] = useState(a.precio_texto ?? '')
  const [fecha, setFecha] = useState(a.fecha ?? '')
  const [vendido, setVendido] = useState<'si' | 'no' | ''>(
    a.vendido_norm === true ? 'si' : a.vendido_norm === false ? 'no' : '',
  )
  const [guardando, setGuardando] = useState(false)
  const [estado, setEstado] = useState<string | null>(null)

  useEffect(() => {
    setPrecio(a.precio_texto ?? '')
    setFecha(a.fecha ?? '')
    setVendido(a.vendido_norm === true ? 'si' : a.vendido_norm === false ? 'no' : '')
    setEstado(null)
  }, [a.id, a.precio_texto, a.fecha, a.vendido_norm])

  async function guardar() {
    setGuardando(true)
    try {
      await actualizarAntecedente(a.id, {
        precio_texto: precio.trim() === '' ? null : precio.trim(),
        fecha: fecha.trim() === '' ? null : fecha,
        vendido: vendido === '' ? null : vendido,
        vendido_norm: vendido === 'si' ? true : vendido === 'no' ? false : null,
      })
      setEstado('Guardado en el historial.')
    } catch (e) {
      setEstado('No se pudo guardar: ' + (e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div style={{ border: '1px solid var(--borde, #ddd)', borderRadius: 8, padding: 10, marginTop: 8 }}>
      <small style={{ color: 'var(--tinta-tenue)' }}>
        De la cotización anterior — editable, se guarda en el historial:
      </small>
      {a.observaciones ? (
        <p style={{ fontSize: 13, margin: '4px 0 0', color: 'var(--tinta-tenue)' }}>{a.observaciones}</p>
      ) : null}
      <div className="fila" style={{ alignItems: 'end', marginTop: 6 }}>
        <div className="campo">
          <label>Precio</label>
          <input value={precio} onChange={(e) => setPrecio(e.target.value)} />
        </div>
        <div className="campo">
          <label>Fecha</label>
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </div>
        <div className="campo">
          <label>¿Vendido?</label>
          <select value={vendido} onChange={(e) => setVendido(e.target.value as 'si' | 'no' | '')}>
            <option value="">—</option>
            <option value="si">Sí</option>
            <option value="no">No</option>
          </select>
        </div>
        <button className="chico" disabled={guardando} onClick={guardar}>
          Guardar en historial
        </button>
      </div>
      {estado ? (
        <small style={{ color: 'var(--tinta-tenue)', display: 'block', marginTop: 4 }}>{estado}</small>
      ) : null}
    </div>
  )
}
