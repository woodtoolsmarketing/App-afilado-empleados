/**
 * Campos de la ficha técnica, compartidos entre "Cargar datos técnicos" (página)
 * y el panel superpuesto de la "Cotización" (editar la ficha de la cotización /
 * agregar otra herramienta sin salir del cotizador).
 *
 * Exporta:
 *  · `CamposFicha`            — el cuerpo del formulario (cliente → plano), sin botones.
 *  · `FichaEnModal`           — ese formulario adentro de un modal, con su propio
 *                               estado y botón Guardar (lo usa la Cotización).
 *  · `aplicarAntecedenteAForm`— precarga el formulario desde un antecedente + su precio.
 *  · `construirPrefillItem`   — arma el ítem (texto + precio) para el cotizador.
 *  · `itemDesdeAntecedente`   — ídem, directo desde un antecedente (sin ficha).
 */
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
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { actualizarFicha, crearFicha, sugerenciasFicha, type FichaConRelaciones } from '../servicios/fichasTecnicas'
import { buscarClientes } from '../servicios/notasPedido'
import { actualizarAntecedente, antecedentesDeCliente, type Antecedente } from '../servicios/antecedentes'

/** Un ítem para precargar en el cotizador: la descripción y, si lo sabemos, el precio. */
export interface ItemPrefill {
  texto: string
  unit?: string
  moneda?: string
}

/** El precio que viene de un antecedente (para precargar el unitario del cotizador). */
export interface PrecioPrefill {
  unit: string
  moneda: string
}

/** '$' | 'U$' a partir de lo que diga el antecedente (dólar/usd/u$s → dólares).
 *  Devuelve 'U$' (el `value` del <select> de moneda del cotizador), NO 'u$s', para
 *  que al traer una cotización anterior en dólares el cotizador la cuente en U$S
 *  y no la sume como pesos. */
function normalizarMoneda(m: string | null | undefined): string {
  return m && /u\$s|usd|d[oó]l/i.test(m) ? 'U$' : '$'
}

/** Clave para agrupar antecedentes de "la misma herramienta": código WT si lo hay,
 *  si no, la descripción normalizada. La usa "Ver anteriores". */
function claveHerramienta(a: Antecedente): string {
  const cod = (a.cod_wt || a.cod_producto_cliente || '').trim().toLowerCase()
  if (cod) return 'c:' + cod
  return 'd:' + (a.descripcion || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Fecha legible de un antecedente: la ISO si está, si no el texto libre, si no un guion. */
function fechaDeAntecedente(a: Antecedente): string {
  return a.fecha || a.fecha_texto || '—'
}

/** Marca de vendido para la lista de "Ver anteriores". */
function marcaVendido(a: Antecedente): string {
  if (a.vendido_norm === true) return ' · vendido ✓'
  if (a.vendido_norm === false) return ' · no vendido ✗'
  return ''
}

/**
 * Precarga el formulario desde una cotización anterior (antecedente). El cliente
 * ya está elegido; completamos lo que entra en el molde (tipo, medidas, descripción,
 * código) y devolvemos el precio para precargarlo en el cotizador si lo cotizan.
 */
export function aplicarAntecedenteAForm(
  a: Antecedente,
  f: FormularioFicha,
): { form: FormularioFicha; precio: PrecioPrefill | null } {
  const desc = (a.descripcion ?? '').trim()
  const tipo = inferirTipo(desc)
  const medidas = { ...MEDIDAS_FORM_VACIO, ...medidasDeDescripcion(desc, tipo) }
  const form: FormularioFicha = {
    ...f,
    tipo_herramienta: tipo,
    tipo_otros: tipo === 'otros' ? desc.slice(0, 60) : f.tipo_otros,
    descripcion: desc,
    medidas,
    medidas_otras: '',
    codigo_herramienta: a.cod_wt ?? a.cod_producto_cliente ?? f.codigo_herramienta,
    plano_numero: a.cod_wt ?? f.plano_numero,
  }
  const precio =
    a.precio_monto != null && a.precio_monto !== 0
      ? { unit: String(a.precio_monto), moneda: normalizarMoneda(a.precio_moneda) }
      : null
  return { form, precio }
}

/** Arma el texto del ítem del cotizador ("código · descripción") desde el formulario. */
export function textoItemDesdeForm(form: FormularioFicha): string {
  const payload = payloadFichaDesdeFormulario(form)
  const herr = etiquetaTipoHerramienta(payload.tipo_herramienta, payload.tipo_otros)
  const resumen = resumenMedidas(payload.medidas)
  const descr = payload.descripcion?.trim()
  const base = descr || (resumen ? `${herr} ${resumen}` : herr)
  const cod = payload.codigo_herramienta?.trim()
  return cod ? `${cod} · ${base}` : base
}

/** El ítem completo (texto + precio) para precargar el cotizador. */
export function construirPrefillItem(form: FormularioFicha, precio?: PrecioPrefill | null): ItemPrefill {
  const texto = textoItemDesdeForm(form)
  return precio ? { texto, unit: precio.unit, moneda: precio.moneda } : { texto }
}

/** Un ítem del cotizador directo desde un antecedente (para "Cotizar" en el historial). */
export function itemDesdeAntecedente(a: Antecedente): ItemPrefill {
  const desc = (a.descripcion || '').replace(/\s+/g, ' ').trim()
  const cod = (a.cod_wt || a.cod_producto_cliente || '').trim()
  const texto = cod ? `${cod} · ${desc}` : desc
  if (a.precio_monto != null && a.precio_monto !== 0) {
    return { texto, unit: String(a.precio_monto), moneda: normalizarMoneda(a.precio_moneda) }
  }
  return { texto }
}

/** Construye un `ClienteBuscado` parcial (lo que lee el payload) para fijar el cliente. */
export function clienteFijoDesde(seed: {
  clienteId?: string | null
  nombre?: string | null
  codigo?: string | null
  cuit?: string | null
  domicilio?: string | null
  localidad?: string | null
}): ClienteBuscado | null {
  if (!seed.clienteId) return null
  return {
    cliente_id: seed.clienteId,
    codigo: seed.codigo ?? '',
    razon_social: seed.nombre ?? '',
    cuit: seed.cuit ?? null,
    direccion: seed.domicilio ?? null,
    localidad: seed.localidad ?? null,
  } as unknown as ClienteBuscado
}

/**
 * El cuerpo del formulario de la ficha (cliente, historial, descripción, tipo,
 * medidas, código, aplicación, máquina, plano). SIN botones: el que lo usa pone
 * los suyos. `clienteBloqueado` muestra el cliente de sólo lectura (en el modal
 * de la cotización, donde el cliente ya está fijado).
 */
export function CamposFicha({
  form,
  set,
  setForm,
  errores,
  clienteBloqueado = false,
  onAplicarAntecedente,
}: {
  form: FormularioFicha
  set: <K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) => void
  setForm: React.Dispatch<React.SetStateAction<FormularioFicha>>
  errores: Partial<Record<string, string>>
  clienteBloqueado?: boolean
  onAplicarAntecedente: (a: Antecedente) => void
}) {
  const camposMedida = CAMPOS_MEDIDA_POR_TIPO[form.tipo_herramienta]
  return (
    <>
      <SelectorCliente
        form={form}
        error={errores.cliente_nombre}
        bloqueado={clienteBloqueado}
        alElegir={(c) => setForm((f) => ({ ...f, cliente: c }))}
        alCambiarCampo={set}
      />

      {/* Debajo del cliente: sus cotizaciones anteriores (historial). */}
      <AntecedentesInline form={form} onAplicar={onAplicarAntecedente} />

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
            onChange={(e) => set('tipo_herramienta', e.target.value as FormularioFicha['tipo_herramienta'])}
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
        <label htmlFor="medidas-otras">{camposMedida.length > 0 ? 'Otras medidas' : 'Medidas'}</label>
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
    </>
  )
}

/**
 * El formulario de la ficha adentro de un modal, con su propio estado y botón
 * Guardar. Lo usa la "Cotización": editar la ficha de la cotización (modo 'editar')
 * o registrar otra herramienta sin salir del cotizador (modo 'nueva'). Al guardar
 * devuelve el id y el ítem (texto + precio) para engancharlo al cotizador.
 */
export function FichaEnModal({
  vendedorId,
  modo,
  fichaInicial,
  clienteSeed,
  onGuardada,
  onCerrar,
}: {
  vendedorId: string
  modo: 'nueva' | 'editar'
  fichaInicial?: FichaConRelaciones | null
  clienteSeed?: {
    clienteId?: string | null
    nombre?: string | null
    codigo?: string | null
    cuit?: string | null
    domicilio?: string | null
    localidad?: string | null
  } | null
  onGuardada: (fichaId: string, item: ItemPrefill, modo: 'nueva' | 'editar') => void
  onCerrar: () => void
}) {
  const [form, setForm] = useState<FormularioFicha>(() => {
    if (fichaInicial) {
      const base = formularioDesdeFicha(fichaInicial)
      // Conservar el enganche al padrón (formularioDesdeFicha lo pierde).
      const cliente = clienteFijoDesde({
        clienteId: fichaInicial.cliente_id,
        nombre: fichaInicial.cliente_nombre,
        codigo: fichaInicial.cliente_codigo,
        cuit: fichaInicial.cliente_cuit,
      })
      return cliente ? { ...base, cliente } : base
    }
    const cliente = clienteFijoDesde(clienteSeed ?? {})
    return {
      ...FORMULARIO_FICHA_VACIO,
      cliente,
      cliente_nombre: cliente ? '' : clienteSeed?.nombre ?? '',
      cliente_codigo: cliente ? '' : clienteSeed?.codigo ?? '',
      cliente_cuit: cliente ? '' : clienteSeed?.cuit ?? '',
    }
  })
  const [precio, setPrecio] = useState<PrecioPrefill | null>(null)
  const [errores, setErrores] = useState<Partial<Record<string, string>>>({})
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)

  function set<K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) {
    setForm((f) => ({ ...f, [clave]: valor }))
  }

  function alAplicarAntecedente(a: Antecedente) {
    const r = aplicarAntecedenteAForm(a, form)
    setForm(r.form)
    setPrecio(r.precio)
    setErrores({})
  }

  async function guardar() {
    const val = validarFicha(form)
    setErrores(val.errores)
    if (!val.valido) return
    setGuardando(true)
    try {
      let id: string
      if (modo === 'editar' && fichaInicial) {
        await actualizarFicha(fichaInicial.id, form)
        id = fichaInicial.id
      } else {
        const creada = await crearFicha(form, vendedorId)
        id = creada.id
      }
      onGuardada(id, construirPrefillItem(form, precio), modo)
    } catch (e) {
      setMensaje('No se pudo guardar: ' + (e as Error).message)
      setGuardando(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onCerrar}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.35)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        zIndex: 50,
        padding: '24px 16px',
        overflowY: 'auto',
      }}
    >
      <div
        className="tarjeta"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(680px, 100%)', margin: 'auto 0', maxHeight: '100%', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h2 style={{ margin: 0 }}>
            {modo === 'editar' ? 'Editar ficha técnica' : 'Nueva herramienta'}
          </h2>
          <button className="chico" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </button>
        </div>
        <p style={{ color: 'var(--tinta-tenue)', marginTop: 4 }}>
          {modo === 'editar'
            ? 'Editás la ficha de esta cotización. No salís del cotizador.'
            : 'Registrás otra herramienta para esta cotización y se agrega como un ítem.'}
        </p>

        {mensaje ? (
          <div className="aviso" role="status" style={{ marginBottom: 10 }}>
            {mensaje}
          </div>
        ) : null}

        <div style={{ marginTop: 6 }}>
          <CamposFicha
            form={form}
            set={set}
            setForm={setForm}
            errores={errores}
            clienteBloqueado
            onAplicarAntecedente={alAplicarAntecedente}
          />
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button className="primario" onClick={guardar} disabled={guardando}>
            {modo === 'editar' ? 'Guardar cambios' : 'Guardar y agregar al cotizador'}
          </button>
          <button className="chico" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}

/** Buscador de cliente del padrón (código / razón social / CUIT) o carga a mano. */
export function SelectorCliente({
  form,
  error,
  bloqueado = false,
  alElegir,
  alCambiarCampo,
}: {
  form: FormularioFicha
  error?: string
  bloqueado?: boolean
  alElegir: (c: ClienteBuscado | null) => void
  alCambiarCampo: <K extends keyof FormularioFicha>(clave: K, valor: FormularioFicha[K]) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const { data: resultados } = useQuery({
    queryKey: ['buscar-cliente-ficha', busqueda],
    queryFn: () => buscarClientes(busqueda),
    enabled: !bloqueado && busqueda.trim().length >= 2 && !form.cliente,
  })

  // Cliente fijo (modal de la cotización): sólo mostrarlo, de sólo lectura.
  if (bloqueado) {
    const nombre = form.cliente?.razon_social || form.cliente_nombre || '—'
    const cod = form.cliente?.codigo || form.cliente_codigo
    const cuit = form.cliente?.cuit || form.cliente_cuit
    return (
      <div className="campo">
        <label>Cliente</label>
        <div
          style={{
            padding: '8px 10px',
            border: '1px solid var(--borde, #ccc)',
            borderRadius: 8,
            background: 'var(--fondo-tenue, #f6f6f6)',
          }}
        >
          <strong>{nombre}</strong>
          {cod ? ` · #${cod}` : ''}
          {cuit ? ` · ${cuit}` : ''}
        </div>
      </div>
    )
  }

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
      <input id={`med-${clave}`} value={valor} inputMode="decimal" onChange={(e) => onChange(e.target.value)} />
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
    if (match) onChange(match)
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
 * Aparece cuando hay un cliente elegido. Al elegir una, precarga la ficha; además
 * deja editar su precio/fecha/vendido (se guarda en el historial).
 */
export function AntecedentesInline({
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
  const [mostrar, setMostrar] = useState(false)

  const { data: lista } = useQuery({
    queryKey: ['antecedentes-inline', clienteId ?? clienteNombre ?? ''],
    queryFn: () => antecedentesDeCliente({ clienteId, clienteNombre, texto: '' }),
    enabled: hayCliente,
    staleTime: 60_000,
  })

  useEffect(() => {
    setSelId('')
    setFiltroTipo('')
    setFiltroAnio('')
    setMostrar(false)
  }, [clienteId, clienteNombre])
  useEffect(() => {
    setSelId('')
  }, [filtroTipo, filtroAnio])

  if (!hayCliente) return null
  const antecedentes = lista ?? []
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

  const anteriores = sel
    ? antecedentes.filter((x) => x.id !== sel.id && claveHerramienta(x) === claveHerramienta(sel))
    : []

  return (
    <div className="campo">
      <label htmlFor="ver-antec" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
        <input
          id="ver-antec"
          type="checkbox"
          checked={mostrar}
          onChange={(e) => setMostrar(e.target.checked)}
          style={{ width: 'auto', margin: 0 }}
        />
        Cotizaciones anteriores de este cliente ({antecedentes.length})
      </label>
      {mostrar ? (
        <>
          <div className="fila" style={{ marginBottom: 6, marginTop: 6 }}>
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
          {sel ? <AntecedenteDatosEditables a={sel} anteriores={anteriores} /> : null}
        </>
      ) : null}
    </div>
  )
}

/** Etiqueta compacta de un antecedente para el desplegable. */
export function etiquetaAntecedente(a: Antecedente): string {
  const desc = (a.descripcion || '(sin descripción)').replace(/\s+/g, ' ').trim()
  const corta = desc.length > 70 ? desc.slice(0, 70) + '…' : desc
  const precio = a.precio_texto ? ` · ${a.precio_texto}` : ''
  const fecha = a.fecha ? ` · ${a.fecha}` : a.fecha_texto ? ` · ${a.fecha_texto}` : ''
  const v = a.vendido_norm === true ? ' ✓' : a.vendido_norm === false ? ' ✗' : ''
  return `${corta}${precio}${fecha}${v}`
}

/** Precio / fecha / vendido de la cotización anterior, editables (se guardan en el historial). */
export function AntecedenteDatosEditables({
  a,
  anteriores = [],
}: {
  a: Antecedente
  anteriores?: Antecedente[]
}) {
  const [precio, setPrecio] = useState(a.precio_texto ?? '')
  const [fecha, setFecha] = useState(a.fecha ?? '')
  const [vendido, setVendido] = useState<'si' | 'no' | ''>(
    a.vendido_norm === true ? 'si' : a.vendido_norm === false ? 'no' : '',
  )
  const [guardando, setGuardando] = useState(false)
  const [estado, setEstado] = useState<string | null>(null)
  const [verAnteriores, setVerAnteriores] = useState(false)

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
      {anteriores.length > 0 ? (
        <div style={{ marginTop: 6 }}>
          <button type="button" className="chico" onClick={() => setVerAnteriores((v) => !v)}>
            {verAnteriores ? 'Ocultar anteriores' : `Ver anteriores (${anteriores.length})`}
          </button>
          {verAnteriores ? (
            <ul style={{ margin: '6px 0 0', paddingLeft: 16, fontSize: 13, color: 'var(--tinta-tenue)' }}>
              {anteriores.map((x) => (
                <li key={x.id}>
                  {fechaDeAntecedente(x)} — {x.precio_texto || 'sin precio'}
                  {marcaVendido(x)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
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
