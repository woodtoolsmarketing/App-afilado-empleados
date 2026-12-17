import {
  fechaLocalISO,
  formatearFechaCorta,
  formatearMoneda,
  generarDocumentoPlanillasCobranzas,
  type PlanillaCobranzasParaImprimir,
  type RenglonCobranza,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ExcelJS from 'exceljs'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'

import { supabase } from '../nucleo/supabase'
import { obtenerImpresoraDeUsuario } from '../nucleo/impresora'
import { Icono } from '../componentes/Iconos'

/**
 * Cobranzas de los vendedores.
 *
 * Lo que cobró cada vendedor, separado por DÍA y por VENDEDOR, para que la
 * oficina pueda ver qué rindió cada uno.
 *
 * Es EDITABLE para administración (ítem 8): se pueden agregar varias
 * operaciones por cliente, corregir una existente o anularla (el borrado es
 * una anulación: queda registrada, no se pierde). Todo pasa por las RPC
 * `crear_cobranza` / `editar_cobranza` / `anular_cobranza`, que validan del
 * lado del servidor; acá el botón se gatea con `esAdmin`.
 *
 * Pesos y dólares NO se suman: cada cobro va en su moneda y los subtotales se
 * muestran separados ($ y US$, uno al lado del otro).
 */

interface CobranzaFila {
  id: string
  vendedor_id: string
  fecha: string
  cliente_codigo: string | null
  cliente_nombre: string
  tipo_comprobante: string
  total: number | string
  cheque: number | string
  efectivo: number | string
  retenciones: number | string
  comentarios: string | null
  creado_en: string
  impreso_en: string | null
  moneda: string
  perfiles: { nombre_completo: string; codigo_vendedor: string | null } | null
}

interface VendedorOpcion {
  id: string
  nombre_completo: string
  codigo_vendedor: string | null
}

/** Borrador del editor (alta o edición). Los montos son texto para dejar el campo vacío. */
interface BorradorCobranza {
  id?: string
  vendedor_id: string
  vendedor_nombre?: string
  vendedor_lock: boolean
  fecha: string
  cliente_nombre: string
  cliente_codigo: string
  tipo_comprobante: 'factura' | 'presupuesto'
  moneda: 'ARS' | 'USD'
  cheque: string
  efectivo: string
  retenciones: string
  comentarios: string
}

/** numeric de Postgres puede venir como string; se normaliza antes de sumar. */
const n = (v: number | string | null | undefined): number => {
  const x = typeof v === 'string' ? Number(v) : (v ?? 0)
  return Number.isFinite(x) ? x : 0
}

/** "jueves 8 de octubre" a partir de un `date` de Postgres (al mediodía, sin corrimiento de huso). */
function diaLargo(fecha: string): string {
  return new Date(`${fecha}T12:00:00`).toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

interface Totales {
  total: number
  cheque: number
  efectivo: number
  retenciones: number
}

const ceroTotales = (): Totales => ({ total: 0, cheque: 0, efectivo: 0, retenciones: 0 })

function sumar(cobros: CobranzaFila[]): Totales {
  return cobros.reduce(
    (acc, c) => ({
      total: acc.total + n(c.total),
      cheque: acc.cheque + n(c.cheque),
      efectivo: acc.efectivo + n(c.efectivo),
      retenciones: acc.retenciones + n(c.retenciones),
    }),
    ceroTotales(),
  )
}

/** Subtotales separados por moneda: pesos y dólares nunca se mezclan. */
function totalesPorMoneda(cobros: CobranzaFila[]): { ars: Totales; usd: Totales } {
  return {
    ars: sumar(cobros.filter((c) => c.moneda !== 'USD')),
    usd: sumar(cobros.filter((c) => c.moneda === 'USD')),
  }
}

function nombreVendedor(c: CobranzaFila): string {
  const p = c.perfiles
  if (!p) return 'Vendedor'
  return `${p.nombre_completo}${p.codigo_vendedor ? ` (#${p.codigo_vendedor})` : ''}`
}

/** Una planilla imprimible (un comprobante) con los cobros de un vendedor en un día. */
function armarPlanilla(
  cobros: CobranzaFila[],
  esPresupuesto: boolean,
  moneda: 'ARS' | 'USD',
  fecha: string,
): PlanillaCobranzasParaImprimir {
  const monto = (x: number) => (x > 0 ? formatearMoneda(x, moneda) : '')
  const renglones: RenglonCobranza[] = cobros.map((c) => ({
    cliente_codigo: c.cliente_codigo ?? '',
    cliente_nombre: c.cliente_nombre,
    total: formatearMoneda(n(c.total), moneda),
    // Un cero se deja en blanco: una columna de ceros se lee como si hubiera pasado algo.
    cheque: monto(n(c.cheque)),
    efectivo: monto(n(c.efectivo)),
    retenciones: monto(n(c.retenciones)),
    comentarios: c.comentarios ?? '',
  }))
  // Subtotales por columna para el pie. En blanco cuando dan 0, igual que por fila.
  const tot = sumar(cobros)
  return {
    vendedor_numero: cobros[0]?.perfiles?.codigo_vendedor ?? '',
    esPresupuesto,
    moneda,
    fecha: formatearFechaCorta(`${fecha}T12:00:00`),
    cobros: renglones,
    total_general: formatearMoneda(tot.total, moneda),
    total_cheque: tot.cheque > 0 ? formatearMoneda(tot.cheque, moneda) : '',
    total_efectivo: tot.efectivo > 0 ? formatearMoneda(tot.efectivo, moneda) : '',
    total_retenciones: tot.retenciones > 0 ? formatearMoneda(tot.retenciones, moneda) : '',
  }
}

/**
 * La impresora para la planilla: la PROPIA del usuario que tiene el panel abierto
 * (`perfiles.impresora_ip`, ej. Administración → su respaldo .230), con fallback a
 * la de la oficina. Mismo criterio que el resto del panel
 * (`obtenerImpresoraDeUsuario`); sin ninguna, `imprimirDocumento` cae al diálogo.
 */
async function obtenerImpresora(): Promise<{ ip: string; puerto?: number; ruta?: string } | null> {
  return obtenerImpresoraDeUsuario()
}

export function PaginaCobranzasVendedores({ esAdmin }: { esAdmin: boolean }) {
  // Por defecto, los últimos 30 días: lo suficiente para ver la semana y la
  // anterior sin traer todo el histórico.
  const hoy = fechaLocalISO(new Date())
  const hace30 = useMemo(() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return fechaLocalISO(d)
  }, [])
  const [desde, setDesde] = useState(hace30)
  const [hasta, setHasta] = useState(hoy)
  const [exportando, setExportando] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [editor, setEditor] = useState<BorradorCobranza | null>(null)
  const [confirmar, setConfirmar] = useState<{ id: string; nombre: string } | null>(null)

  const qc = useQueryClient()

  const { data: cobranzas, isLoading } = useQuery({
    queryKey: ['cobranzas-vendedores', desde, hasta],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cobranzas')
        .select(
          'id, vendedor_id, fecha, cliente_codigo, cliente_nombre, tipo_comprobante, total, cheque, efectivo, retenciones, comentarios, creado_en, impreso_en, moneda, perfiles:vendedor_id ( nombre_completo, codigo_vendedor )',
        )
        // Las anuladas no cuentan: no se listan, no suman, no se imprimen.
        .is('anulada_en', null)
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .order('fecha', { ascending: false })
        .order('vendedor_id')
        .order('creado_en')
      if (error) throw error
      return (data ?? []) as unknown as CobranzaFila[]
    },
  })

  // Vendedores para el alta "suelta" (elegir a quién y qué día). Sólo admin.
  const { data: vendedores } = useQuery({
    queryKey: ['vendedores-para-cobranzas'],
    enabled: esAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('perfiles')
        .select('id, nombre_completo, codigo_vendedor')
        .eq('estado', 'aprobado')
        .order('nombre_completo')
      if (error) throw error
      return (data ?? []) as VendedorOpcion[]
    },
  })

  const ars = (x: number) => formatearMoneda(x, 'ARS')
  const usd = (x: number) => formatearMoneda(x, 'USD')
  const money = (x: number, m: string) => formatearMoneda(x, m === 'USD' ? 'USD' : 'ARS')

  /** fecha → (vendedor_id → cobros), en el orden de la consulta (todas las monedas). */
  const porDia = useMemo(() => {
    const dias = new Map<string, Map<string, CobranzaFila[]>>()
    for (const c of cobranzas ?? []) {
      const porVend = dias.get(c.fecha) ?? new Map<string, CobranzaFila[]>()
      const lista = porVend.get(c.vendedor_id) ?? []
      lista.push(c)
      porVend.set(c.vendedor_id, lista)
      dias.set(c.fecha, porVend)
    }
    return dias
  }, [cobranzas])

  /** Total del período por vendedor, separado por moneda, para el resumen de arriba. */
  const resumenVendedores = useMemo(() => {
    const m = new Map<string, { nombre: string; ars: Totales; usd: Totales }>()
    for (const c of cobranzas ?? []) {
      let e = m.get(c.vendedor_id)
      if (!e) {
        e = { nombre: nombreVendedor(c), ars: ceroTotales(), usd: ceroTotales() }
        m.set(c.vendedor_id, e)
      }
      const t = c.moneda === 'USD' ? e.usd : e.ars
      t.total += n(c.total)
      t.cheque += n(c.cheque)
      t.efectivo += n(c.efectivo)
      t.retenciones += n(c.retenciones)
    }
    return [...m.values()].sort((a, b) => b.ars.total - a.ars.total || b.usd.total - a.usd.total)
  }, [cobranzas])

  const totalPeriodo = useMemo(() => totalesPorMoneda(cobranzas ?? []), [cobranzas])
  const hayDolares = totalPeriodo.usd.total > 0

  /**
   * Imprimir las planillas de un vendedor en un día: la de FACTURA y la de
   * PRESUPUESTO (sólo las que tienen cobros) en UNA sola hoja A4, divididas por
   * una línea. Es SÓLO de administradores —el botón se gatea con `esAdmin`—.
   */
  const imprimir = useMutation({
    mutationFn: async ({ cobros, fecha }: { cobros: CobranzaFila[]; fecha: string }) => {
      const imprimirDoc = window.woodtools?.imprimirDocumento
      if (!imprimirDoc) {
        throw new Error('La impresión es sólo desde el panel instalado en la oficina.')
      }
      // Una planilla por (comprobante, moneda): pesos y dólares salen en hojas
      // separadas, y la moneda que no se cobró no genera hoja.
      const planillas: PlanillaCobranzasParaImprimir[] = []
      for (const [esPres, tipo] of [
        [false, 'factura'],
        [true, 'presupuesto'],
      ] as const) {
        for (const moneda of ['ARS', 'USD'] as const) {
          const grupo = cobros.filter((c) => c.tipo_comprobante === tipo && c.moneda === moneda)
          if (grupo.length > 0) planillas.push(armarPlanilla(grupo, esPres, moneda, fecha))
        }
      }
      if (planillas.length === 0) throw new Error('No hay cobros para imprimir.')
      const html = generarDocumentoPlanillasCobranzas(planillas)
      const impresora = await obtenerImpresora()
      const r = await imprimirDoc(html, impresora, 'A4')
      if (!r.impreso) throw new Error(r.motivo ?? 'La impresora no confirmó el trabajo.')

      // La planilla salió en papel: se sellan esos cobros como impresos. Best-effort.
      try {
        await supabase.rpc('marcar_cobranzas_impresas', {
          p_fechas: [fecha],
          p_vendedor_id: cobros[0]?.vendedor_id ?? null,
        })
        void qc.invalidateQueries({ queryKey: ['cobranzas-vendedores'] })
      } catch {
        /* el papel ya salió; el sello se reintenta en la próxima impresión */
      }
      return planillas.length
    },
    onSuccess: (cantidad) =>
      setMensaje(
        cantidad === 1 ? 'Planilla enviada a la impresora.' : 'Planillas enviadas a la impresora.',
      ),
    onError: (e: Error) => setMensaje(e.message),
  })

  /** Alta o edición del cobro (ítem 8). Validación real en el servidor. */
  const guardar = useMutation({
    mutationFn: async (b: BorradorCobranza) => {
      const comun = {
        p_tipo: b.tipo_comprobante,
        p_cheque: Number(b.cheque) || 0,
        p_efectivo: Number(b.efectivo) || 0,
        p_retenciones: Number(b.retenciones) || 0,
        p_comentarios: b.comentarios.trim() || null,
        p_moneda: b.moneda,
      }
      if (b.id) {
        const { error } = await supabase.rpc('editar_cobranza', { p_id: b.id, ...comun })
        if (error) throw new Error(error.message)
      } else {
        const { error } = await supabase.rpc('crear_cobranza', {
          p_vendedor_id: b.vendedor_id,
          p_fecha: b.fecha,
          p_cliente_nombre: b.cliente_nombre.trim(),
          p_cliente_codigo: b.cliente_codigo.trim() || null,
          ...comun,
        })
        if (error) throw new Error(error.message)
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cobranzas-vendedores'] })
      setEditor(null)
      setMensaje('Cobro guardado.')
    },
    onError: (e: Error) => setMensaje(e.message),
  })

  /** Anular = soft-delete: queda registrado, no se pierde. */
  const anular = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('anular_cobranza', { p_id: id })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cobranzas-vendedores'] })
      setConfirmar(null)
      setMensaje('Cobro anulado.')
    },
    onError: (e: Error) => setMensaje(e.message),
  })

  function abrirCrearSuelta() {
    setEditor({
      vendedor_id: '',
      vendedor_lock: false,
      fecha: hoy,
      cliente_nombre: '',
      cliente_codigo: '',
      tipo_comprobante: 'factura',
      moneda: 'ARS',
      cheque: '',
      efectivo: '',
      retenciones: '',
      comentarios: '',
    })
  }

  function abrirCrearEnGrupo(cobros: CobranzaFila[], fecha: string) {
    setEditor({
      vendedor_id: cobros[0].vendedor_id,
      vendedor_nombre: nombreVendedor(cobros[0]),
      vendedor_lock: true,
      fecha,
      cliente_nombre: '',
      cliente_codigo: '',
      tipo_comprobante: 'factura',
      moneda: 'ARS',
      cheque: '',
      efectivo: '',
      retenciones: '',
      comentarios: '',
    })
  }

  function abrirEditar(c: CobranzaFila) {
    setEditor({
      id: c.id,
      vendedor_id: c.vendedor_id,
      vendedor_nombre: nombreVendedor(c),
      vendedor_lock: true,
      fecha: c.fecha,
      cliente_nombre: c.cliente_nombre,
      cliente_codigo: c.cliente_codigo ?? '',
      tipo_comprobante: c.tipo_comprobante === 'presupuesto' ? 'presupuesto' : 'factura',
      moneda: c.moneda === 'USD' ? 'USD' : 'ARS',
      cheque: n(c.cheque) ? String(n(c.cheque)) : '',
      efectivo: n(c.efectivo) ? String(n(c.efectivo)) : '',
      retenciones: n(c.retenciones) ? String(n(c.retenciones)) : '',
      comentarios: c.comentarios ?? '',
    })
  }

  /**
   * Descargar el Excel. Sólo administradores. Trae TODAS las monedas: la hoja de
   * detalle tiene una columna Moneda, y el resumen separa pesos de dólares.
   */
  async function descargar() {
    if ((cobranzas?.length ?? 0) === 0) return
    setExportando(true)
    try {
      const libro = new ExcelJS.Workbook()

      // Hoja 1: el detalle, un renglón por cobro (con su moneda).
      const hoja = libro.addWorksheet('Cobranzas')
      hoja.columns = [
        { header: 'Fecha', key: 'fecha', width: 12 },
        { header: 'Vendedor', key: 'vendedor', width: 28 },
        { header: 'Código', key: 'codigo', width: 10 },
        { header: 'Cliente', key: 'cliente', width: 34 },
        { header: 'Comprobante', key: 'comprobante', width: 13 },
        { header: 'Moneda', key: 'moneda', width: 9 },
        { header: 'Total', key: 'total', width: 14 },
        { header: 'Cheque', key: 'cheque', width: 14 },
        { header: 'Efectivo', key: 'efectivo', width: 14 },
        { header: 'Retenciones', key: 'retenciones', width: 14 },
        { header: 'Comentarios', key: 'comentarios', width: 30 },
      ]
      for (const c of cobranzas ?? []) {
        hoja.addRow({
          fecha: c.fecha,
          vendedor: nombreVendedor(c),
          codigo: c.cliente_codigo ?? '',
          cliente: c.cliente_nombre,
          comprobante: c.tipo_comprobante === 'factura' ? 'FACTURA' : 'PRESUPUESTO',
          moneda: c.moneda === 'USD' ? 'US$' : '$',
          total: n(c.total),
          cheque: n(c.cheque),
          efectivo: n(c.efectivo),
          retenciones: n(c.retenciones),
          comentarios: c.comentarios ?? '',
        })
      }

      // Hoja 2: el total del período por vendedor, con pesos y dólares separados.
      const resumen = libro.addWorksheet('Resumen')
      resumen.columns = [
        { header: 'Vendedor', key: 'vendedor', width: 28 },
        { header: 'Total $', key: 'total_ars', width: 14 },
        { header: 'Cheque $', key: 'cheque', width: 14 },
        { header: 'Efectivo $', key: 'efectivo', width: 14 },
        { header: 'Retenciones $', key: 'retenciones', width: 14 },
        { header: 'Total US$', key: 'total_usd', width: 14 },
      ]
      for (const v of resumenVendedores) {
        resumen.addRow({
          vendedor: v.nombre,
          total_ars: v.ars.total,
          cheque: v.ars.cheque,
          efectivo: v.ars.efectivo,
          retenciones: v.ars.retenciones,
          total_usd: v.usd.total,
        })
      }
      const totalRow = resumen.addRow({
        vendedor: 'Total general',
        total_ars: totalPeriodo.ars.total,
        cheque: totalPeriodo.ars.cheque,
        efectivo: totalPeriodo.ars.efectivo,
        retenciones: totalPeriodo.ars.retenciones,
        total_usd: totalPeriodo.usd.total,
      })
      totalRow.font = { bold: true }

      // Formato numérico (el símbolo de moneda va en su columna, no en el número).
      const numFmt = '#,##0.00'
      hoja.getRow(1).font = { bold: true }
      for (const k of ['total', 'cheque', 'efectivo', 'retenciones']) {
        hoja.getColumn(k).numFmt = numFmt
      }
      resumen.getRow(1).font = { bold: true }
      for (const k of ['total_ars', 'cheque', 'efectivo', 'retenciones', 'total_usd']) {
        resumen.getColumn(k).numFmt = numFmt
      }

      const buffer = await libro.xlsx.writeBuffer()
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      const url = URL.createObjectURL(blob)
      const enlace = document.createElement('a')
      enlace.href = url
      enlace.download = `cobranzas-${desde}-a-${hasta}.xlsx`
      enlace.click()
      URL.revokeObjectURL(url)
    } finally {
      setExportando(false)
    }
  }

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Cobranzas de los vendedores</h1>
          <p>Lo que cobró cada vendedor, separado por día. Se puede agregar, corregir o anular.</p>
        </div>
        <div className="acciones" style={{ gap: 10, alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 }}>
            <span style={{ color: 'var(--tinta-suave)' }}>Desde</span>
            <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12 }}>
            <span style={{ color: 'var(--tinta-suave)' }}>Hasta</span>
            <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
          </label>
          {esAdmin && (
            <>
              <button className="chico" onClick={abrirCrearSuelta}>
                <Icono nombre="agregar" tamano={16} /> Agregar cobranza
              </button>
              <button
                className="primario"
                disabled={exportando || (cobranzas?.length ?? 0) === 0}
                onClick={() => void descargar()}
              >
                {exportando ? 'Generando…' : <><Icono nombre="descargar" tamano={16} /> Descargar Excel</>}
              </button>
            </>
          )}
        </div>
      </header>

      {mensaje && (
        <div className="aviso" role="status" style={{ marginBottom: 14 }}>
          {mensaje}
        </div>
      )}

      {isLoading ? (
        <div className="tarjeta">
          <p>Cargando…</p>
        </div>
      ) : (cobranzas?.length ?? 0) === 0 ? (
        <div className="tarjeta">
          <p className="vacio">No hay cobranzas registradas en ese período.</p>
        </div>
      ) : (
        <>
          {/* Resumen del período: cuánto cobró cada vendedor. Dólares en su columna. */}
          <section className="tarjeta" style={{ marginBottom: 18 }}>
            <h2>Resumen del período</h2>
            <table>
              <thead>
                <tr>
                  <th>Vendedor</th>
                  <th style={{ textAlign: 'right' }}>Total $</th>
                  <th style={{ textAlign: 'right' }}>Cheque</th>
                  <th style={{ textAlign: 'right' }}>Efectivo</th>
                  <th style={{ textAlign: 'right' }}>Retenciones</th>
                  {hayDolares && <th style={{ textAlign: 'right' }}>Total US$</th>}
                </tr>
              </thead>
              <tbody>
                {resumenVendedores.map((v) => (
                  <tr key={v.nombre}>
                    <td>{v.nombre}</td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {v.ars.total > 0 ? ars(v.ars.total) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {v.ars.cheque > 0 ? ars(v.ars.cheque) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {v.ars.efectivo > 0 ? ars(v.ars.efectivo) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {v.ars.retenciones > 0 ? ars(v.ars.retenciones) : '—'}
                    </td>
                    {hayDolares && (
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {v.usd.total > 0 ? usd(v.usd.total) : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <strong>Total general</strong>
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    <strong>{ars(totalPeriodo.ars.total)}</strong>
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {totalPeriodo.ars.cheque > 0 ? ars(totalPeriodo.ars.cheque) : '—'}
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {totalPeriodo.ars.efectivo > 0 ? ars(totalPeriodo.ars.efectivo) : '—'}
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {totalPeriodo.ars.retenciones > 0 ? ars(totalPeriodo.ars.retenciones) : '—'}
                  </td>
                  {hayDolares && (
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      <strong>{usd(totalPeriodo.usd.total)}</strong>
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </section>

          {/* El detalle, día por día (del más nuevo al más viejo). */}
          {[...porDia.entries()].map(([fecha, porVend]) => {
            const delDia = [...porVend.values()].flat()
            const totDia = totalesPorMoneda(delDia)
            return (
              <section className="tarjeta" key={fecha} style={{ marginBottom: 18 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <h2 style={{ textTransform: 'capitalize', margin: 0 }}>{diaLargo(fecha)}</h2>
                  <span style={{ color: 'var(--tinta-suave)', fontSize: 14 }}>
                    Total del día: <strong>{ars(totDia.ars.total)}</strong>
                    {totDia.usd.total > 0 && (
                      <>
                        {' · '}
                        <strong>{usd(totDia.usd.total)}</strong>
                      </>
                    )}
                  </span>
                </div>

                {[...porVend.values()].map((cobros) => {
                  const porM = totalesPorMoneda(cobros)
                  return (
                    <div key={cobros[0].vendedor_id} style={{ marginTop: 14 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'baseline',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>
                          {nombreVendedor(cobros[0])}
                          <span
                            style={{
                              color: 'var(--tinta-suave)',
                              fontWeight: 400,
                              marginLeft: 8,
                              fontSize: 13,
                            }}
                          >
                            {cobros.length} {cobros.length === 1 ? 'cobro' : 'cobros'} ·{' '}
                            {ars(porM.ars.total)}
                            {porM.usd.total > 0 ? ` · ${usd(porM.usd.total)}` : ''}
                          </span>
                        </h3>
                        {esAdmin && (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button className="chico" onClick={() => abrirCrearEnGrupo(cobros, fecha)}>
                              <Icono nombre="agregar" tamano={15} /> Agregar
                            </button>
                            <button
                              className="chico"
                              disabled={imprimir.isPending}
                              onClick={() => imprimir.mutate({ cobros, fecha })}
                            >
                              {imprimir.isPending ? 'Imprimiendo…' : <><Icono nombre="imprimir" tamano={16} /> Imprimir planillas</>}
                            </button>
                          </div>
                        )}
                      </div>
                      <table style={{ fontSize: 13 }}>
                        <thead>
                          <tr>
                            <th style={{ width: 70 }}>Código</th>
                            <th>Cliente</th>
                            <th style={{ textAlign: 'right', width: 120 }}>Total</th>
                            <th style={{ textAlign: 'right', width: 110 }}>Cheque</th>
                            <th style={{ textAlign: 'right', width: 110 }}>Efectivo</th>
                            <th style={{ textAlign: 'right', width: 110 }}>Retenciones</th>
                            <th>Comentarios</th>
                            {esAdmin && <th style={{ width: 92 }} />}
                          </tr>
                        </thead>
                        <tbody>
                          {cobros.map((c) => (
                            <tr key={c.id}>
                              <td>{c.cliente_codigo ?? '—'}</td>
                              <td>
                                {c.cliente_nombre}
                                <br />
                                <small
                                  className={`pastilla ${c.tipo_comprobante === 'factura' ? 'azul' : ''}`}
                                >
                                  {c.tipo_comprobante === 'factura' ? 'FACTURA' : 'PRESUPUESTO'}
                                </small>
                                {c.moneda === 'USD' && (
                                  <small className="pastilla" style={{ marginLeft: 4 }}>
                                    US$
                                  </small>
                                )}
                                {c.impreso_en && (
                                  <small className="pastilla" style={{ marginLeft: 4 }}>
                                    IMPRESO
                                  </small>
                                )}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {money(n(c.total), c.moneda)}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {n(c.cheque) > 0 ? money(n(c.cheque), c.moneda) : '—'}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {n(c.efectivo) > 0 ? money(n(c.efectivo), c.moneda) : '—'}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {n(c.retenciones) > 0 ? money(n(c.retenciones), c.moneda) : '—'}
                              </td>
                              <td style={{ color: 'var(--tinta-suave)' }}>{c.comentarios ?? ''}</td>
                              {esAdmin && (
                                <td>
                                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                                    <button
                                      className="chico"
                                      title="Corregir este cobro"
                                      onClick={() => abrirEditar(c)}
                                    >
                                      <Icono nombre="ediciones" tamano={15} />
                                    </button>
                                    <button
                                      className="chico"
                                      title="Anular este cobro"
                                      onClick={() =>
                                        setConfirmar({ id: c.id, nombre: c.cliente_nombre })
                                      }
                                    >
                                      <Icono nombre="papelera" tamano={15} />
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          {porM.ars.total > 0 && (
                            <tr>
                              <td />
                              <td style={{ textAlign: 'right' }}>
                                <strong>Subtotal $</strong>
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                <strong>{ars(porM.ars.total)}</strong>
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {porM.ars.cheque > 0 ? ars(porM.ars.cheque) : '—'}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {porM.ars.efectivo > 0 ? ars(porM.ars.efectivo) : '—'}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {porM.ars.retenciones > 0 ? ars(porM.ars.retenciones) : '—'}
                              </td>
                              <td />
                              {esAdmin && <td />}
                            </tr>
                          )}
                          {porM.usd.total > 0 && (
                            <tr>
                              <td />
                              <td style={{ textAlign: 'right' }}>
                                <strong>Subtotal US$</strong>
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                <strong>{usd(porM.usd.total)}</strong>
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {porM.usd.cheque > 0 ? usd(porM.usd.cheque) : '—'}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {porM.usd.efectivo > 0 ? usd(porM.usd.efectivo) : '—'}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {porM.usd.retenciones > 0 ? usd(porM.usd.retenciones) : '—'}
                              </td>
                              <td />
                              {esAdmin && <td />}
                            </tr>
                          )}
                        </tfoot>
                      </table>
                    </div>
                  )
                })}
              </section>
            )
          })}
        </>
      )}

      {editor && (
        <EditorCobranza
          borrador={editor}
          vendedores={vendedores ?? []}
          guardando={guardar.isPending}
          onCambiar={setEditor}
          onCancelar={() => setEditor(null)}
          onGuardar={() => guardar.mutate(editor)}
        />
      )}

      {confirmar && (
        <ModalPanel titulo="Anular cobro" onCerrar={() => setConfirmar(null)}>
          <p>
            ¿Anular el cobro de <strong>{confirmar.nombre}</strong>? Queda registrado como anulado
            (no se borra), pero deja de contar y de aparecer en las planillas.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="chico" onClick={() => setConfirmar(null)} disabled={anular.isPending}>
              Cancelar
            </button>
            <button
              className="primario"
              onClick={() => anular.mutate(confirmar.id)}
              disabled={anular.isPending}
            >
              {anular.isPending ? 'Anulando…' : 'Anular cobro'}
            </button>
          </div>
        </ModalPanel>
      )}
    </>
  )
}

/** Ventana modal simple del panel (Electron no soporta window.confirm/prompt). */
function ModalPanel({
  titulo,
  onCerrar,
  children,
}: {
  titulo: string
  onCerrar: () => void
  children: ReactNode
}) {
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
        zIndex: 1000,
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tarjeta"
        style={{ maxWidth: 540, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <h2 style={{ marginTop: 0 }}>{titulo}</h2>
        {children}
      </div>
    </div>
  )
}

function EditorCobranza({
  borrador,
  vendedores,
  guardando,
  onCambiar,
  onCancelar,
  onGuardar,
}: {
  borrador: BorradorCobranza
  vendedores: VendedorOpcion[]
  guardando: boolean
  onCambiar: (b: BorradorCobranza) => void
  onCancelar: () => void
  onGuardar: () => void
}) {
  const set = (campo: Partial<BorradorCobranza>) => onCambiar({ ...borrador, ...campo })
  const esEdicion = Boolean(borrador.id)
  const montoOk =
    (Number(borrador.cheque) || 0) +
      (Number(borrador.efectivo) || 0) +
      (Number(borrador.retenciones) || 0) >
    0
  const puedeGuardar =
    borrador.cliente_nombre.trim().length > 0 && borrador.vendedor_id.length > 0 && montoOk
  const textoBotonGuardar = esEdicion ? 'Guardar cambios' : 'Agregar cobro'
  const campo: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 13 }
  const etiqueta: CSSProperties = { color: 'var(--tinta-suave)', fontSize: 12 }

  return (
    <ModalPanel titulo={esEdicion ? 'Corregir cobro' : 'Agregar cobranza'} onCerrar={onCancelar}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Vendedor: fijo si viene de un grupo o es edición; elegible en alta suelta. */}
        <label style={campo}>
          <span style={etiqueta}>Vendedor</span>
          {borrador.vendedor_lock ? (
            <strong>{borrador.vendedor_nombre}</strong>
          ) : (
            <select
              value={borrador.vendedor_id}
              onChange={(e) => set({ vendedor_id: e.target.value })}
            >
              <option value="">Elegí un vendedor…</option>
              {vendedores.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nombre_completo}
                  {v.codigo_vendedor ? ` (#${v.codigo_vendedor})` : ''}
                </option>
              ))}
            </select>
          )}
        </label>

        <label style={campo}>
          <span style={etiqueta}>Fecha</span>
          {esEdicion || borrador.vendedor_lock ? (
            <strong>{formatearFechaCorta(`${borrador.fecha}T12:00:00`)}</strong>
          ) : (
            <input type="date" value={borrador.fecha} onChange={(e) => set({ fecha: e.target.value })} />
          )}
        </label>

        <div style={{ display: 'flex', gap: 10 }}>
          <label style={{ ...campo, flex: 2 }}>
            <span style={etiqueta}>Cliente</span>
            <input
              type="text"
              value={borrador.cliente_nombre}
              onChange={(e) => set({ cliente_nombre: e.target.value })}
              placeholder="Nombre del cliente"
            />
          </label>
          <label style={{ ...campo, flex: 1 }}>
            <span style={etiqueta}>Código</span>
            <input
              type="text"
              value={borrador.cliente_codigo}
              onChange={(e) => set({ cliente_codigo: e.target.value })}
              placeholder="opcional"
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <label style={{ ...campo, flex: 1 }}>
            <span style={etiqueta}>Comprobante</span>
            <select
              value={borrador.tipo_comprobante}
              onChange={(e) => set({ tipo_comprobante: e.target.value as 'factura' | 'presupuesto' })}
            >
              <option value="factura">Factura</option>
              <option value="presupuesto">Presupuesto</option>
            </select>
          </label>
          <label style={{ ...campo, flex: 1 }}>
            <span style={etiqueta}>Moneda</span>
            <select
              value={borrador.moneda}
              onChange={(e) => set({ moneda: e.target.value as 'ARS' | 'USD' })}
            >
              <option value="ARS">$ Pesos</option>
              <option value="USD">US$ Dólares</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <label style={{ ...campo, flex: 1 }}>
            <span style={etiqueta}>Cheque</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              value={borrador.cheque}
              onChange={(e) => set({ cheque: e.target.value })}
              placeholder="0"
            />
          </label>
          <label style={{ ...campo, flex: 1 }}>
            <span style={etiqueta}>Efectivo</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              value={borrador.efectivo}
              onChange={(e) => set({ efectivo: e.target.value })}
              placeholder="0"
            />
          </label>
          <label style={{ ...campo, flex: 1 }}>
            <span style={etiqueta}>Retenciones</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              value={borrador.retenciones}
              onChange={(e) => set({ retenciones: e.target.value })}
              placeholder="0"
            />
          </label>
        </div>

        <label style={campo}>
          <span style={etiqueta}>Comentarios</span>
          <textarea
            rows={2}
            value={borrador.comentarios}
            onChange={(e) => set({ comentarios: e.target.value })}
            placeholder="opcional"
          />
        </label>

        {!montoOk && (
          <span style={{ color: 'var(--tinta-suave)', fontSize: 12 }}>
            Poné cuánto cobró, en cheque, efectivo o retención.
          </span>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <button className="chico" onClick={onCancelar} disabled={guardando}>
            Cancelar
          </button>
          <button className="primario" onClick={onGuardar} disabled={guardando || !puedeGuardar}>
            {guardando ? 'Guardando…' : textoBotonGuardar}
          </button>
        </div>
      </div>
    </ModalPanel>
  )
}
