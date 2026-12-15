import {
  ETIQUETA_ESTADO_NOTA,
  ETIQUETA_TIPO_NOTA,
  ETIQUETA_TIPO_SERVICIO,
  etiquetaCondicionPanel,
  generarDocumentoImpresion,
  notaImprimibleDesdeFila,
  numeroDeNotaImpreso,
  type ClienteBuscado,
  type ComprobanteNota,
  type CondicionVenta,
  type EstadoNotaPedido,
  type OpcionesImpresion,
  type TipoNotaPedido,
  type TipoServicio,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { ComprobantesDeNota } from '../componentes/ComprobantesDeNota'
import { Icono } from '../componentes/Iconos'
import { usarConsola } from '../nucleo/consola'
import { obtenerImpresoraDeUsuario } from '../nucleo/impresora'
import { supabase } from '../nucleo/supabase'
import { EditorNota, type NotaParaEditar } from './EditorNota'

/**
 * Notas de pedido de todos los vendedores.
 *
 * El trabajo real de esta pantalla es una cosa: las notas que quedaron sin
 * número porque el cliente todavía no existe en el sistema. Van arriba de todo
 * y con el botón "Dar Cod. Cliente" a mano, porque cada una es una venta hecha
 * que todavía no se puede facturar.
 */

interface NotaFila {
  id: string
  numero: number | null
  /** Va adelante del número de nota: la 81 del vendedor 2 es la `02-0081`. */
  vendedor_numero: string | null
  tipo_nota: TipoNotaPedido | null
  estado: EstadoNotaPedido
  cliente_id: string | null
  cliente_codigo: string | null
  cliente_nombre: string
  cliente_cuit: string | null
  zona: string | null
  servicios: TipoServicio[]
  total: number | null
  creado_en: string
  /** Cuándo salió por la impresora. El editor avisa que la copia en papel queda distinta. */
  impresa_en: string | null
  /**
   * #2: estado de la autorización del retiro ("se retira hoy"). null = nota
   * normal. 'esperando'/'rechazada' NO se imprimen (todavía no se autorizaron);
   * 'aprobada' sale con la firma. El botón de imprimir se bloquea en las dos
   * primeras, para que la oficina no saque una sin la firma salteando la autorización.
   */
  aprobacion: 'esperando' | 'aprobada' | 'rechazada' | null
  /** Cómo se cobra. En el panel la transferencia se relabelea a "A cuenta 1/2". */
  condicion_venta: CondicionVenta | null
  condicion_venta_detalle: string | null
  /** Comprobantes de pago adjuntos (foto/PDF). [] o null si no hay. */
  comprobantes: ComprobanteNota[] | null
  vendedor: { nombre_completo: string; codigo_vendedor: string | null } | null
}

/**
 * Dónde se emitió la nota. Sólo aparece si la consola lo destrabó.
 *
 * La consulta se hace por nota y recién cuando hace falta, no en la lista: si
 * viajara con las notas, el dato estaría en el navegador de cualquiera que abra
 * la página, y esconderlo en pantalla no lo escondería.
 *
 * Del otro lado hay una función que exige un permiso por usuario. Si el que
 * mira no lo tiene, contesta 42501 y acá no se muestra nada — el desbloqueo de
 * la consola no alcanza por sí solo, y es a propósito.
 */
function DondeSeHizo({ notaId }: { notaId: string }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['donde-se-hizo', notaId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('ubicacion_de_nota', { p_nota_id: notaId })
      if (error) throw error
      const fila = (data ?? [])[0] as { veredicto: string; metros: number | null } | undefined
      return fila ?? null
    },
    retry: false,
    // Inmutable (una nota pasada contra una dirección fija): no revalidar al
    // volver el foco de la ventana, que dispararía la RPC de cada nota de nuevo.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  if (isPending) return <div className="donde-se-hizo">Consultando…</div>
  if (isError || !data) return null

  return (
    <div className="donde-se-hizo">
      <strong>{data.veredicto}</strong>
      {data.metros !== null ? ` · a ${data.metros} m del cliente` : ''}
    </div>
  )
}

export function PaginaNotasPedido({
  soloLectura,
  esAdmin,
}: {
  soloLectura: boolean
  /** Sólo un administrador puede MODIFICAR o anular una nota. */
  esAdmin: boolean
}) {
  const consola = usarConsola()
  const cliente = useQueryClient()
  const [filtro, setFiltro] = useState<
    'todas' | 'sin_cliente' | 'pendientes' | 'impresas' | 'entregadas'
  >('sin_cliente')
  const [vendedorFiltro, setVendedorFiltro] = useState<string>('todos')
  const [diaFiltro, setDiaFiltro] = useState<string>('')
  const [busqueda, setBusqueda] = useState('')
  const [asignando, setAsignando] = useState<NotaFila | null>(null)
  const [modificando, setModificando] = useState<NotaParaEditar | null>(null)
  // La nota que se está por anular (abre el diálogo con el motivo). Antes el
  // motivo se pedía con window.prompt(), que en Electron no existe y tiraba
  // "prompt() is not supported" —la anulación no salía—; va por un diálogo propio.
  const [anulando, setAnulando] = useState<NotaFila | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Notas tildadas para imprimir en LOTE (varias juntas en un solo trabajo),
  // para el vendedor que no puede llegar a la oficina. Guarda ids: la selección
  // sobrevive a la búsqueda por texto; sólo se opera sobre las que de verdad
  // están cargadas y son imprimibles (ver `seleccionadas`).
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())

  // Lista de vendedores para el filtro (los que hacen calle).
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

  // Cuántas esperan código de cliente, INDEPENDIENTE del filtro: el banner tiene
  // que contarlas todas aunque estés mirando otro filtro.
  const { data: sinClienteN = 0 } = useQuery({
    queryKey: ['notas-sin-cliente-count'],
    queryFn: async () => {
      const { count } = await supabase
        .from('notas_pedido')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente_cliente')
      return count ?? 0
    },
    refetchInterval: 30_000,
  })

  const { data: resultado, isLoading } = useQuery({
    queryKey: ['notas-pedido-panel', filtro, vendedorFiltro, diaFiltro],
    queryFn: async () => {
      let q = supabase
        .from('notas_pedido')
        .select(
          'id, numero, vendedor_numero, tipo_nota, estado, cliente_id, cliente_codigo, cliente_nombre, cliente_cuit, zona, servicios, total, creado_en, impresa_en, aprobacion, condicion_venta, condicion_venta_detalle, comprobantes, vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo, codigo_vendedor)',
          { count: 'exact' },
        )
        .order('creado_en', { ascending: false })
        .limit(500)

      // Filtros SERVER-SIDE: así "por día/vendedor" alcanza cualquier nota, no
      // sólo las últimas 500 cargadas.
      if (filtro === 'sin_cliente') q = q.eq('estado', 'pendiente_cliente')
      else if (filtro === 'pendientes') q = q.eq('estado', 'pendiente')
      else if (filtro === 'impresas') q = q.eq('estado', 'impresa')
      else if (filtro === 'entregadas') q = q.eq('estado', 'entregada')

      if (vendedorFiltro !== 'todos') q = q.eq('vendedor_id', vendedorFiltro)

      if (diaFiltro) {
        // El día local (Argentina, UTC-3) contra creado_en (timestamptz). Intervalo
        // SEMIABIERTO [00:00 del día, 00:00 del día siguiente): un `.lte` a .999 dejaba
        // un hueco de ~1 ms al final del día (creado_en se estampa al microsegundo).
        const [y, m, d] = diaFiltro.split('-').map(Number)
        const sig = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
        q = q
          .gte('creado_en', `${diaFiltro}T00:00:00-03:00`)
          .lt('creado_en', `${sig}T00:00:00-03:00`)
      }

      const { data, error: err, count } = await q
      if (err) throw err
      return { notas: (data ?? []) as unknown as NotaFila[], total: count ?? 0 }
    },
    refetchInterval: 30_000,
  })

  // En el navegador no existe el puente de impresión del programa de escritorio.
  const puedeImprimir = typeof window.woodtools?.imprimirDocumento === 'function'

  /**
   * Reimprimir una nota desde el panel (admin y administración).
   *
   * Camino DIRECTO, igual que el rol de visita: trae la nota completa, arma el
   * documento (original + duplicado, con logo si es factura) y lo manda por la
   * impresora de la oficina (o cae al diálogo del sistema). NO pasa por la cola
   * (`ordenes_impresion`) ni sella `impresa_en`: es una copia en papel, no cambia
   * el estado de la nota.
   */
  const imprimir = useMutation({
    mutationFn: async (nota: NotaFila) => {
      if (!window.woodtools?.imprimirDocumento) {
        throw new Error('La impresión funciona sólo desde el programa de escritorio.')
      }
      const { data, error: err } = await supabase
        .from('notas_pedido')
        .select(
          '*, items:notas_pedido_items(*),' +
            ' vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo, codigo_vendedor),' +
            ' direccion:direcciones!notas_pedido_direccion_id_fkey(etiqueta, principal)',
        )
        .eq('id', nota.id)
        .single()
      if (err) throw err
      const fila = data as unknown as Record<string, unknown>
      const imprimible = notaImprimibleDesdeFila(fila)
      const conLogo = fila.tipo_nota === 'factura'
      const copias: OpcionesImpresion[] = [
        { copia: 'original', conLogo },
        { copia: 'duplicado', conLogo },
      ]
      const html = generarDocumentoImpresion(copias.map((o) => ({ nota: imprimible, opciones: o })))
      // Reimpresión A PEDIDO: sale por la impresora propia del usuario si tiene una
      // asignada (ej. Administración → su respaldo), no por la de la cola compartida.
      const impresora = await obtenerImpresoraDeUsuario()
      return window.woodtools.imprimirDocumento(html, impresora)
    },
    onSuccess: (salida) => {
      setError(null)
      if (salida.impreso) setMensaje('Nota enviada a la impresora.')
      else if (salida.via === 'ipp')
        setMensaje(
          `La mandé a la impresora${salida.direccion ? ` (${salida.direccion})` : ''} pero no me confirmó. Revisá el papel.`,
        )
      else setMensaje(salida.motivo ?? 'Se abrió el diálogo de impresión del sistema.')
    },
    onError: (e: Error) => setError(`No se pudo imprimir: ${e.message}`),
  })

  /**
   * Imprimir VARIAS notas juntas, en un solo trabajo de impresión.
   *
   * Es para el vendedor que no puede llegar a la oficina: la oficina tilda sus
   * notas y se las imprime todas de una. Arma UN documento con el original y el
   * duplicado de cada nota (cada copia en su hoja, igual que la reimpresión de a
   * una) y lo manda por la impresora del usuario (o la de la oficina).
   *
   * Si la impresora CONFIRMA el trabajo, las que estaban PENDIENTES quedan
   * selladas como impresas —vía `sellar_notas_impresas`, admin + administración—
   * igual que cuando el vendedor las imprime del teléfono: así no siguen
   * colgadas en "pendientes de imprimir" ni se reimprimen por error. Un "se
   * mandó pero no confirmó" NO sella nada (puede que el papel no haya salido).
   */
  const imprimirLote = useMutation({
    mutationFn: async (notas: NotaFila[]) => {
      if (!window.woodtools?.imprimirDocumento) {
        throw new Error('La impresión funciona sólo desde el programa de escritorio.')
      }
      if (notas.length === 0) throw new Error('No hay notas para imprimir.')

      // Cada nota completa, con sus renglones, como en la reimpresión de a una.
      const filas = await Promise.all(
        notas.map(async (n) => {
          const { data, error: err } = await supabase
            .from('notas_pedido')
            .select(
              '*, items:notas_pedido_items(*),' +
                ' vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo, codigo_vendedor),' +
                ' direccion:direcciones!notas_pedido_direccion_id_fkey(etiqueta, principal)',
            )
            .eq('id', n.id)
            .single()
          if (err) throw err
          return data as unknown as Record<string, unknown>
        }),
      )

      // Un solo documento con todas: original + duplicado de cada nota (con logo
      // si es factura). `generarDocumentoImpresion` ya mete cada copia en su
      // propia hoja, así que sale como un trabajo de impresión único.
      const paginas = filas.flatMap((fila) => {
        const imprimible = notaImprimibleDesdeFila(fila)
        const conLogo = fila.tipo_nota === 'factura'
        const copias: OpcionesImpresion[] = [
          { copia: 'original', conLogo },
          { copia: 'duplicado', conLogo },
        ]
        return copias.map((o) => ({ nota: imprimible, opciones: o }))
      })
      const html = generarDocumentoImpresion(paginas)
      const impresora = await obtenerImpresoraDeUsuario()
      const salida = await window.woodtools.imprimirDocumento(html, impresora)

      // Sólo si CONFIRMÓ el trabajo se sellan las pendientes (igual criterio que
      // el teléfono). El sellado puede fallar solo —se imprimió bien pero la red
      // se cayó al marcarlas—: eso NO es un error de impresión (no reimprime),
      // se avisa y siguen pendientes.
      let selladas = 0
      let selladoFallo = false
      if (salida.impreso) {
        const idsPendientes = notas.filter((n) => n.estado === 'pendiente').map((n) => n.id)
        if (idsPendientes.length > 0) {
          try {
            const { data, error: err } = await supabase.rpc('sellar_notas_impresas', {
              p_ids: idsPendientes,
            })
            if (err) throw err
            selladas = (data as number | null) ?? 0
          } catch {
            selladoFallo = true
          }
        }
      }
      return { salida, total: notas.length, selladas, selladoFallo }
    },
    onSuccess: ({ salida, total, selladas, selladoFallo }) => {
      setError(null)
      void cliente.invalidateQueries({ queryKey: ['notas-pedido-panel'] })
      void cliente.invalidateQueries({ queryKey: ['notas-sin-cliente-count'] })
      const cuantas = `${total} nota${total === 1 ? '' : 's'}`
      if (salida.impreso) {
        // El papel salió: se limpia la selección.
        setElegidas(new Set())
        if (selladoFallo) {
          // El papel SÍ salió pero el sellado falló (red/sesión). No se promete
          // un "reintentá" fácil: Administración no tiene sellado-sólo, así que
          // la vía real es reimprimirlas (vuelve a salir papel) o que un
          // administrador las marque a mano. Se dice tal cual, sin mentir.
          setMensaje(
            `Salieron ${cuantas} por la impresora, pero no pude marcarlas como impresas (parece falta de conexión). Siguen figurando como pendientes de imprimir: cuando tengas señal volvé a mandarlas, o pedile a un administrador que las marque como impresas.`,
          )
          return
        }
        const sello =
          selladas > 0
            ? ` ${selladas} pendiente${selladas === 1 ? '' : 's'} ${selladas === 1 ? 'quedó marcada' : 'quedaron marcadas'} como impresa${selladas === 1 ? '' : 's'}.`
            : ''
        setMensaje(`Se ${total === 1 ? 'envió' : 'enviaron'} ${cuantas} a la impresora.${sello}`)
      } else if (salida.via === 'ipp') {
        // Se mandó pero no confirmó: NO se sella y NO se limpia la selección, por
        // si hay que reintentar. El que imprime mira el papel.
        setMensaje(
          `Mandé ${cuantas} a la impresora${salida.direccion ? ` (${salida.direccion})` : ''} pero no me confirmó. Revisá el papel; no las marqué como impresas.`,
        )
      } else {
        setMensaje(salida.motivo ?? 'Se abrió el diálogo de impresión del sistema.')
      }
    },
    onError: (e: Error) => setError(`No se pudo imprimir el lote: ${e.message}`),
  })

  /**
   * Forzar el estado de impresión de una nota (admin-only), vía RPC
   * `marcar_nota_impresion`. Es para los casos en que la impresión quedó mal
   * marcada —p. ej. el bug del timeout, donde la nota SÍ se imprimió pero quedó
   * pendiente—. NO reimprime: sólo corrige el estado en la base. El servidor
   * vuelve a cortar si la nota espera autorización de retiro.
   */
  const marcarImpresion = useMutation({
    mutationFn: async (p: { notaId: string; impresa: boolean }) => {
      const { error: err } = await supabase.rpc('marcar_nota_impresion', {
        p_nota_id: p.notaId,
        p_impresa: p.impresa,
      })
      if (err) throw err
    },
    onSuccess: (_d, p) => {
      setError(null)
      setMensaje(p.impresa ? 'Nota marcada como impresa.' : 'Nota marcada como sin imprimir.')
      void cliente.invalidateQueries({ queryKey: ['notas-pedido-panel'] })
    },
    onError: (e: Error) => {
      setMensaje(null)
      setError(e.message)
    },
  })

  const todas = resultado?.notas ?? []
  const total = resultado?.total ?? 0

  // El estado/vendedor/día ya son server-side; acá sólo queda el texto.
  const visibles = useMemo(() => {
    const t = busqueda.trim().toLowerCase()
    if (!t) return todas
    return todas.filter((n) =>
      `${n.numero ?? ''} ${n.cliente_codigo ?? ''} ${n.cliente_nombre} ${n.cliente_cuit ?? ''} ${n.vendedor?.nombre_completo ?? ''}`
        .toLowerCase()
        .includes(t),
    )
  }, [todas, busqueda])

  // ── Imprimir en lote ──────────────────────────────────────────────────────
  // Qué notas se pueden tildar: ni anuladas ni retiros sin autorizar
  // (esperando/rechazada), igual que el botón 🖨 de cada fila.
  const sePuedeImprimirEnLote = (n: NotaFila) =>
    n.estado !== 'anulada' && n.aprobacion !== 'esperando' && n.aprobacion !== 'rechazada'
  // Las que están cargadas Y tildadas Y son imprimibles: es lo que sale si se
  // toca "imprimir juntas". Se interseca con lo cargado (`todas`): al cambiar de
  // filtro (estado/vendedor/día) la selección vieja no arrastra ids que ya no
  // están. La selección SÍ sobrevive a la búsqueda por texto (podés tildar y
  // después buscar otra), por eso el botón muestra el total tildado y no lo que
  // se ve en pantalla.
  const seleccionadas = todas.filter((n) => elegidas.has(n.id) && sePuedeImprimirEnLote(n))
  // Para "seleccionar todas": las visibles (ya filtradas por texto) tildables.
  const visiblesSeleccionables = visibles.filter(sePuedeImprimirEnLote)
  const todasVisiblesElegidas =
    visiblesSeleccionables.length > 0 && visiblesSeleccionables.every((n) => elegidas.has(n.id))

  function alternarNota(id: string) {
    setElegidas((s) => {
      const siguiente = new Set(s)
      if (siguiente.has(id)) siguiente.delete(id)
      else siguiente.add(id)
      return siguiente
    })
  }
  function alternarTodasVisibles() {
    const ids = visiblesSeleccionables.map((n) => n.id)
    setElegidas((s) =>
      todasVisiblesElegidas
        ? new Set([...s].filter((id) => !ids.includes(id)))
        : new Set([...s, ...ids]),
    )
  }

  const asignar = useMutation({
    mutationFn: async (p: { notaId: string; clienteId: string }) => {
      const { error: err } = await supabase.rpc('asignar_cliente_a_nota', {
        p_nota_id: p.notaId,
        p_cliente_id: p.clienteId,
      })
      if (err) throw err
    },
    onSuccess: () => {
      setError(null)
      setMensaje('Cliente asignado. La nota ya tiene número y el vendedor la ve actualizada.')
      setAsignando(null)
      void cliente.invalidateQueries({ queryKey: ['notas-pedido-panel'] })
      void cliente.invalidateQueries({ queryKey: ['notas-sin-cliente-count'] })
    },
    onError: (e: Error) => {
      setMensaje(null)
      setError(e.message)
    },
  })

  /**
   * Anular una nota (sólo admin, por ahora). No se borra: queda 'anulada' con
   * quién/cuándo, y si estaba esperando el papel se saca de la cola. El motivo
   * (opcional) se pide con un diálogo propio (`DialogoAnularNota`), no con
   * window.prompt(): Electron no lo soporta.
   */
  const anular = useMutation({
    mutationFn: async ({ nota, motivo }: { nota: NotaFila; motivo: string }) => {
      const { error: err } = await supabase.rpc('anular_nota_pedido', {
        p_nota_id: nota.id,
        p_motivo: motivo.trim() || null,
      })
      if (err) throw err
    },
    onSuccess: () => {
      setError(null)
      setAnulando(null)
      setMensaje('Nota anulada. Queda registrada como anulada, no se borró.')
      void cliente.invalidateQueries({ queryKey: ['notas-pedido-panel'] })
      void cliente.invalidateQueries({ queryKey: ['cola-impresion-total'] })
      void cliente.invalidateQueries({ queryKey: ['notas-sin-cliente-count'] })
    },
    onError: (e: Error) => {
      setMensaje(null)
      setError(e.message)
    },
  })

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Notas de pedido</h1>
          <p>
            {sinClienteN > 0
              ? `${sinClienteN} esperan que les asignes el código de cliente.`
              : 'Todas las notas tienen su código de cliente asignado.'}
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
        <div className="aviso atencion">
          Estás como supervisor: podés ver las notas, pero los códigos de cliente los asigna
          Administración.
        </div>
      )}

      {sinClienteN > 0 && filtro !== 'sin_cliente' && (
        <div className="aviso atencion">
          Hay <strong>{sinClienteN}</strong> notas sin número.{' '}
          <button className="chico" onClick={() => setFiltro('sin_cliente')}>
            Verlas
          </button>
        </div>
      )}

      <div className="tarjeta">
        <div className="fila">
          <div className="campo" style={{ marginBottom: 0, flex: 2 }}>
            <label htmlFor="buscar">Buscar</label>
            <input
              id="buscar"
              placeholder="Número, cliente, CUIT o vendedor…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="filtro-vendedor">Vendedor</label>
            <select
              id="filtro-vendedor"
              value={vendedorFiltro}
              onChange={(e) => setVendedorFiltro(e.target.value)}
            >
              <option value="todos">Todos</option>
              {(vendedores ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.codigo_vendedor ? `#${v.codigo_vendedor} ` : ''}
                  {v.nombre_completo}
                </option>
              ))}
            </select>
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="filtro-dia">Día</label>
            <input
              id="filtro-dia"
              type="date"
              value={diaFiltro}
              onChange={(e) => setDiaFiltro(e.target.value)}
            />
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="filtro">Mostrar</label>
            <select
              id="filtro"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value as typeof filtro)}
            >
              <option value="sin_cliente">Sin código de cliente ({sinClienteN})</option>
              <option value="pendientes">Pendientes de imprimir</option>
              <option value="impresas">Impresas</option>
              <option value="entregadas">Entregadas</option>
              <option value="todas">Todas</option>
            </select>
          </div>
        </div>
        {(vendedorFiltro !== 'todos' || diaFiltro) && (
          <button
            className="chico"
            style={{ marginTop: 8 }}
            onClick={() => {
              setVendedorFiltro('todos')
              setDiaFiltro('')
            }}
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <section className="tarjeta">
        {isLoading ? (
          <p>Cargando…</p>
        ) : visibles.length === 0 ? (
          <p className="vacio">
            {filtro === 'sin_cliente'
              ? 'No hay notas esperando código de cliente.'
              : 'No hay notas que coincidan con el filtro.'}
          </p>
        ) : (
          <>
            <p style={{ margin: '0 0 10px', color: 'var(--tinta-tenue)', fontSize: 13 }}>
              {total.toLocaleString('es-AR')} nota{total === 1 ? '' : 's'}
              {total > todas.length ? ` · se muestran las primeras ${todas.length}; afiná el filtro` : ''}
              {busqueda.trim() ? ` · ${visibles.length} coinciden con la búsqueda` : ''}.
            </p>

            {/* Imprimir en lote: tildás varias notas y salen todas juntas en un
                solo trabajo de impresión. Para el vendedor que no puede llegar a
                la oficina —se las imprime la oficina— sin ir de a una. Sólo para
                quien puede imprimir (admin/administración; el supervisor es
                sólo-lectura y no ve ni las casillas). */}
            {!soloLectura && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  marginBottom: 10,
                }}
              >
                <button
                  className="primario chico"
                  disabled={!puedeImprimir || seleccionadas.length === 0 || imprimirLote.isPending}
                  title={
                    !puedeImprimir
                      ? 'La impresión funciona sólo desde el programa de escritorio, no desde el navegador.'
                      : seleccionadas.length === 0
                        ? 'Tildá una o más notas de la lista para imprimirlas juntas.'
                        : undefined
                  }
                  onClick={() => {
                    setError(null)
                    setMensaje(null)
                    imprimirLote.mutate(seleccionadas)
                  }}
                >
                  {imprimirLote.isPending ? (
                    'Imprimiendo…'
                  ) : (
                    <>
                      <Icono nombre="imprimir" tamano={16} /> Imprimir{' '}
                      {seleccionadas.length > 0 ? `${seleccionadas.length} ` : ''}juntas
                    </>
                  )}
                </button>
                {seleccionadas.length > 0 ? (
                  <button
                    className="chico"
                    disabled={imprimirLote.isPending}
                    onClick={() => setElegidas(new Set())}
                  >
                    Deseleccionar
                  </button>
                ) : (
                  <span style={{ color: 'var(--tinta-tenue)', fontSize: 13 }}>
                    Tildá varias notas para imprimirlas juntas en un solo trabajo (para el vendedor
                    que no puede venir a la oficina). Las pendientes quedan marcadas como impresas.
                  </span>
                )}
              </div>
            )}

            <table>
            <thead>
              <tr>
                {!soloLectura ? (
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      checked={todasVisiblesElegidas}
                      onChange={alternarTodasVisibles}
                      disabled={visiblesSeleccionables.length === 0}
                      title="Seleccionar todas las visibles"
                      aria-label="Seleccionar todas las notas visibles"
                    />
                  </th>
                ) : null}
                <th style={{ width: 110 }}>Nº</th>
                <th>Cliente</th>
                <th style={{ width: 150 }}>Vendedor</th>
                <th style={{ width: 150 }}>Servicios</th>
                <th style={{ width: 110 }}>Estado</th>
                <th style={{ width: 110 }}>Total</th>
                <th style={{ width: 150 }}>Emitida</th>
                <th style={{ width: 150 }} />
              </tr>
            </thead>
            <tbody>
              {visibles.map((n) => (
                <tr
                  key={n.id}
                  style={elegidas.has(n.id) ? { background: 'rgba(0,0,0,0.04)' } : undefined}
                >
                  {!soloLectura ? (
                    <td>
                      {sePuedeImprimirEnLote(n) ? (
                        <input
                          type="checkbox"
                          checked={elegidas.has(n.id)}
                          onChange={() => alternarNota(n.id)}
                          aria-label={`Seleccionar nota ${n.numero ?? 'pendiente'} de ${n.cliente_nombre}`}
                        />
                      ) : null}
                    </td>
                  ) : null}
                  <td>
                    {n.numero === null ? (
                      // Sin código de cliente todavía no es un comprobante.
                      <span style={{ color: 'var(--tinta-tenue)' }}>
                        — — —<br />
                        <small>(Pendiente)</small>
                      </span>
                    ) : (
                      <code>{numeroDeNotaImpreso(n.numero, n.vendedor_numero)}</code>
                    )}
                  </td>
                  <td>
                    {n.cliente_nombre}
                    {n.cliente_codigo && (
                      <>
                        <br />
                        <small style={{ color: 'var(--tinta-tenue)' }}>
                          Cliente Nº {n.cliente_codigo}
                        </small>
                      </>
                    )}
                    {consola.destrabado('ubicacion-de-notas') ? <DondeSeHizo notaId={n.id} /> : null}
                    {n.cliente_cuit && !n.cliente_codigo && (
                      <>
                        <br />
                        <small style={{ color: 'var(--tinta-tenue)' }}>CUIT {n.cliente_cuit}</small>
                      </>
                    )}
                  </td>
                  <td>
                    <small>
                      {n.vendedor?.nombre_completo ?? '—'}
                      {n.vendedor?.codigo_vendedor ? ` (#${n.vendedor.codigo_vendedor})` : ''}
                    </small>
                  </td>
                  <td>
                    {(n.servicios ?? []).map((s) => (
                      <span key={s} className="pastilla gris" style={{ marginRight: 3 }}>
                        {ETIQUETA_TIPO_SERVICIO[s]}
                      </span>
                    ))}
                  </td>
                  <td>
                    <span className={`pastilla ${claseEstado(n.estado)}`}>
                      {ETIQUETA_ESTADO_NOTA[n.estado]}
                    </span>
                    {n.tipo_nota && (
                      <>
                        <br />
                        <small>{ETIQUETA_TIPO_NOTA[n.tipo_nota]}</small>
                      </>
                    )}
                    {n.condicion_venta ? (
                      <>
                        <br />
                        {/* La transferencia se ve "A cuenta 1/2" según el tipo de
                            nota; el resto, su nombre normal. Ver etiquetaCondicionPanel. */}
                        <small>{etiquetaCondicionPanel(n.condicion_venta, n.tipo_nota)}</small>
                      </>
                    ) : null}
                    <ComprobantesDeNota comprobantes={n.comprobantes} />
                  </td>
                  <td>
                    {n.total
                      ? `$ ${Number(n.total).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                      : '—'}
                  </td>
                  <td>
                    <small>
                      {new Date(n.creado_en).toLocaleString('es-AR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </small>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {n.estado === 'pendiente_cliente' ? (
                        <button
                          className="primario chico"
                          disabled={soloLectura}
                          onClick={() => {
                            setAsignando(n)
                            setError(null)
                          }}
                        >
                          Dar Cod. Cliente
                        </button>
                      ) : null}
                      {/* Imprimir (reimprimir) la nota: admin Y administración (todos
                          los que NO son sólo-lectura; el supervisor no). Camino directo
                          a la impresora de la oficina —a la propia del usuario si tiene
                          una asignada (ver obtenerImpresoraDeUsuario)—; no pasa por la cola ni
                          cambia el estado de la nota (es una copia en papel). */}
                      {!soloLectura ? (
                        <button
                          className="chico"
                          disabled={
                            !puedeImprimir ||
                            imprimir.isPending ||
                            n.aprobacion === 'esperando' ||
                            n.aprobacion === 'rechazada'
                          }
                          title={
                            n.aprobacion === 'esperando'
                              ? 'Esperando la autorización del retiro: se autoriza e imprime desde "Retiros a autorizar".'
                              : n.aprobacion === 'rechazada'
                                ? 'Retiro rechazado: el vendedor tiene que corregirla o eliminarla.'
                                : puedeImprimir
                                  ? undefined
                                  : 'La impresión funciona sólo desde el programa de escritorio, no desde el navegador.'
                          }
                          onClick={() => {
                            setError(null)
                            setMensaje(null)
                            imprimir.mutate(n)
                          }}
                        >
                          {imprimir.isPending && imprimir.variables?.id === n.id
                            ? 'Imprimiendo…'
                            : <><Icono nombre="imprimir" tamano={16} /> Imprimir</>}
                        </button>
                      ) : null}
                      {/* Forzar impreso / sin imprimir: admin-only. Para cuando la
                          impresión quedó mal marcada (el bug del timeout, un corte de
                          luz, etc.). NO reimprime: sólo corrige el estado en la base. */}
                      {esAdmin && (n.estado === 'pendiente' || n.estado === 'impresa') ? (
                        <button
                          className="chico"
                          disabled={
                            marcarImpresion.isPending ||
                            (n.estado === 'pendiente' &&
                              (n.aprobacion === 'esperando' || n.aprobacion === 'rechazada'))
                          }
                          title={
                            n.estado === 'impresa'
                              ? 'Volver la nota a "sin imprimir" (pendiente).'
                              : n.aprobacion === 'esperando'
                                ? 'Espera la autorización del retiro: no se puede marcar impresa todavía.'
                                : n.aprobacion === 'rechazada'
                                  ? 'Retiro rechazado: no se puede marcar impresa.'
                                  : 'Marcar la nota como impresa sin reimprimirla.'
                          }
                          onClick={() => {
                            setError(null)
                            setMensaje(null)
                            marcarImpresion.mutate({ notaId: n.id, impresa: n.estado !== 'impresa' })
                          }}
                        >
                          {marcarImpresion.isPending && marcarImpresion.variables?.notaId === n.id
                            ? 'Guardando…'
                            : n.estado === 'impresa'
                              ? 'Marcar sin imprimir'
                              : 'Marcar impresa'}
                        </button>
                      ) : null}
                      {/* Modificar la nota entera: admin-only, como anular. Pasa por
                          encima del papel (acepta cualquier estado, incluso impresa). */}
                      {esAdmin && n.estado !== 'anulada' ? (
                        <button
                          className="chico"
                          onClick={() => {
                            setModificando({
                              id: n.id,
                              numero: n.numero,
                              vendedor_numero: n.vendedor_numero,
                              estado: n.estado,
                              impresa_en: n.impresa_en,
                            })
                            setError(null)
                            setMensaje(null)
                          }}
                        >
                          Modificar
                        </button>
                      ) : null}
                      {/* Anular es sólo de admin por ahora. No aparece en una nota
                          ya anulada. */}
                      {esAdmin && n.estado !== 'anulada' ? (
                        <button
                          className="chico"
                          style={{ color: 'var(--rojo-accion)' }}
                          onClick={() => {
                            setAnulando(n)
                            setError(null)
                            setMensaje(null)
                          }}
                        >
                          Anular
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </section>

      {asignando && (
        <DialogoAsignarCliente
          nota={asignando}
          guardando={asignar.isPending}
          alCerrar={() => setAsignando(null)}
          alElegir={(clienteId) => asignar.mutate({ notaId: asignando.id, clienteId })}
        />
      )}

      {modificando && (
        <EditorNota
          nota={modificando}
          alCerrar={() => setModificando(null)}
          alGuardado={() => {
            setModificando(null)
            setMensaje('Nota modificada. Si ya estaba impresa, reimprimila desde la cola.')
            void cliente.invalidateQueries({ queryKey: ['notas-pedido-panel'] })
          }}
        />
      )}

      {anulando && (
        <DialogoAnularNota
          nota={anulando}
          anulando={anular.isPending}
          alCerrar={() => setAnulando(null)}
          alConfirmar={(motivo) => anular.mutate({ nota: anulando, motivo })}
        />
      )}
    </>
  )
}

/**
 * Buscador para asignarle un cliente a la nota.
 *
 * Los clientes provisorios aparecen pero no se pueden elegir: asignar uno
 * dejaría un código automático (`P-000123`) en un comprobante. Primero hay que
 * completarle la ficha desde Clientes.
 */
function DialogoAsignarCliente({
  nota,
  guardando,
  alCerrar,
  alElegir,
}: {
  nota: NotaFila
  guardando: boolean
  alCerrar: () => void
  alElegir: (clienteId: string) => void
}) {
  // Arranca buscando por lo que el vendedor escribió: casi siempre alcanza.
  const [texto, setTexto] = useState(nota.cliente_cuit || nota.cliente_nombre)
  const [resultados, setResultados] = useState<ClienteBuscado[]>([])
  const [buscando, setBuscando] = useState(false)

  useEffect(() => {
    const id = setTimeout(async () => {
      if (texto.trim().length < 2) {
        setResultados([])
        return
      }
      setBuscando(true)
      const { data } = await supabase.rpc('buscar_clientes', { p_texto: texto, p_limite: 20 })
      setResultados((data ?? []) as ClienteBuscado[])
      setBuscando(false)
    }, 300)
    return () => clearTimeout(id)
  }, [texto])

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 50,
        padding: 20,
      }}
      onClick={alCerrar}
    >
      <div
        className="tarjeta"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(760px, 95vw)', maxHeight: '90vh', overflowY: 'auto', margin: 0 }}
      >
        <h2>Asignar código de cliente</h2>

        <div className="aviso">
          La nota la cargó <strong>{nota.vendedor?.nombre_completo ?? 'un vendedor'}</strong> a
          nombre de <strong>{nota.cliente_nombre}</strong>
          {nota.cliente_cuit ? ` (CUIT ${nota.cliente_cuit})` : ''}
          {nota.zona ? `, zona ${nota.zona}` : ''}. Al asignarle el cliente, la nota recibe su
          número.
        </div>

        <div className="campo">
          <label htmlFor="buscar-cliente">Buscar por código, nombre o CUIT</label>
          <input
            id="buscar-cliente"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            autoFocus
          />
        </div>

        {buscando && <p>Buscando…</p>}

        {!buscando && resultados.length === 0 && texto.trim().length >= 2 && (
          <div className="aviso atencion">
            No aparece ningún cliente. Cargalo primero desde <strong>Clientes</strong> y volvé acá.
          </div>
        )}

        {resultados.length > 0 && (
          <table>
            <thead>
              <tr>
                <th style={{ width: 110 }}>Código</th>
                <th>Razón social</th>
                <th style={{ width: 140 }}>CUIT</th>
                <th style={{ width: 120 }} />
              </tr>
            </thead>
            <tbody>
              {resultados.map((c) => (
                <tr key={c.cliente_id}>
                  <td>
                    <code>{c.codigo}</code>
                    {c.provisorio && (
                      <>
                        <br />
                        <span className="pastilla ambar">PROVISORIO</span>
                      </>
                    )}
                  </td>
                  <td>{c.razon_social}</td>
                  <td>
                    <small>{c.cuit ?? '—'}</small>
                  </td>
                  <td>
                    <button
                      className="primario chico"
                      disabled={guardando || c.provisorio}
                      title={
                        c.provisorio
                          ? 'Completá primero su código definitivo desde Clientes'
                          : undefined
                      }
                      onClick={() => alElegir(c.cliente_id)}
                    >
                      Asignar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="acciones" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button onClick={alCerrar}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Confirmar la anulación de una nota, con un motivo opcional.
 *
 * Reemplaza al `window.prompt()` de antes: en Electron no existe —tiraba
 * "prompt() is not supported" y la nota no se anulaba—. Mismo molde que
 * `DialogoAsignarCliente`.
 */
function DialogoAnularNota({
  nota,
  anulando,
  alCerrar,
  alConfirmar,
}: {
  nota: NotaFila
  anulando: boolean
  alCerrar: () => void
  alConfirmar: (motivo: string) => void
}) {
  const [motivo, setMotivo] = useState('')
  const nro = nota.numero !== null ? numeroDeNotaImpreso(nota.numero, nota.vendedor_numero) : null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 50,
        padding: 20,
      }}
      onClick={anulando ? undefined : alCerrar}
    >
      <div
        className="tarjeta"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(520px, 95vw)', maxHeight: '90vh', overflowY: 'auto', margin: 0 }}
      >
        <h2>Anular la nota {nro ? `Nº ${nro}` : 'sin número'}</h2>

        <div className="aviso atencion">
          Vas a anular la nota de <strong>{nota.cliente_nombre}</strong>. No se borra: queda marcada
          como <strong>anulada</strong> (con quién y cuándo), y si estaba esperando el papel se saca
          de la cola.
        </div>

        <div className="campo">
          <label htmlFor="motivo-anular">Motivo (opcional)</label>
          <textarea
            id="motivo-anular"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            placeholder="Duplicada, error de precio…"
            autoFocus
          />
        </div>

        <div className="acciones" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button onClick={alCerrar} disabled={anulando}>
            Cancelar
          </button>
          <button
            className="primario"
            style={{ background: 'var(--rojo-accion)' }}
            onClick={() => alConfirmar(motivo)}
            disabled={anulando}
          >
            {anulando ? 'Anulando…' : 'Anular la nota'}
          </button>
        </div>
      </div>
    </div>
  )
}

function claseEstado(estado: EstadoNotaPedido): string {
  switch (estado) {
    case 'pendiente_cliente':
      return 'ambar'
    case 'impresa':
      return 'azul'
    case 'entregada':
      return 'verde'
    case 'anulada':
      return 'roja'
    default:
      return 'gris'
  }
}
