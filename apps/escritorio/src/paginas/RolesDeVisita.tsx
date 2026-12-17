import {
  combinarObservacionYResumen,
  entregasDePedidoPorParada,
  errorObservacion,
  ETIQUETA_ESTADO_PARADA,
  fechaLocalISO,
  formatearHora,
  generarDocumentoImpresion,
  observacionConCantidades,
  ordenarParadasDelRol,
  resumenesDePedidoPorParada,
  resumenesDePedidoSueltoPorParada,
  rolImprimibleDesdeFilas,
  type NotaEntrega,
  type NotaSuelta,
  type ParadaCompleta,
  type Perfil,
  type RolVisita,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { obtenerImpresoraDeUsuario } from '../nucleo/impresora'

import { supabase, tokenDeSesion } from '../nucleo/supabase'
import { usarConsola } from '../nucleo/consola'
import { ArmarRolVendedor } from '../componentes/ArmarRolVendedor'

/** Un cliente que se puede meter en el recorrido: ya tiene dirección con coordenadas. */
interface Candidato {
  cliente_id: string
  codigo: string
  razon_social: string
  direccion_id: string
  direccion: string
}

/** Cuántas filas se traen por consulta. El resto se alcanza buscando. */
const VENTANA = 200

/** Cuántas se dibujan. Más que esto es scroll, no ayuda para elegir una. */
const MOSTRAR = 40

/** La jornada cargada: el rol y sus paradas, tal como la devuelve la consulta. */
type JornadaPanel = { rol: RolVisita; paradas: ParadaCompleta[] }

/** Lo que el admin manda al editar el parte de una visita. */
interface DatosParte {
  visitaId: string
  vendio: boolean
  cobro: boolean
  retiro_afilado: boolean
  entrego: boolean
  sin_pedido: boolean
  otras: boolean
  cotizo: boolean
  otras_detalle: string | null
  observacion: string
  contacto: string
}

/** Mueve el elemento de `desde` a `hasta` en una copia del arreglo. */
function conMovimiento<T>(lista: T[], desde: number, hasta: number): T[] {
  const copia = lista.slice()
  const [x] = copia.splice(desde, 1)
  copia.splice(hasta, 0, x)
  return copia
}

/**
 * Aplica el reordenamiento de las abiertas sobre la jornada cacheada, para que la
 * planilla se acomode en el acto antes de que conteste la base. Replica lo que
 * hace `reordenar_paradas` del lado del servidor: las resueltas no se tocan, las
 * abiertas toman piso+1..piso+N según `nuevoOrden` y se ordena todo por `orden`.
 */
function reordenarEnCache(j: JornadaPanel, nuevoOrden: string[]): JornadaPanel {
  const piso = j.paradas
    .filter((p) => p.estado !== 'pendiente' && p.estado !== 'en_camino')
    .reduce((max, p) => Math.max(max, p.orden), 0)
  const ordenPorId = new Map(nuevoOrden.map((id, i) => [id, piso + i + 1]))
  const paradas = j.paradas
    .map((p) => {
      const nuevo = ordenPorId.get(p.id)
      return nuevo === undefined ? p : { ...p, orden: nuevo }
    })
    .sort((a, b) => a.orden - b.orden)
  return { ...j, paradas }
}

/**
 * La impresora para imprimir el rol: la PROPIA del usuario que tiene el panel
 * abierto (`perfiles.impresora_ip`, ej. Administración → su respaldo .230), con
 * fallback a la de la oficina. Mismo criterio que el resto del panel
 * (`obtenerImpresoraDeUsuario`). Null si no hay ninguna: `imprimirDocumento` cae
 * al diálogo del sistema.
 */
async function obtenerImpresora(): Promise<{ ip: string; puerto?: number; ruta?: string } | null> {
  return obtenerImpresoraDeUsuario()
}

/** Cómo se ve el estado de una orden de impresión de rol en el historial. */
function estadoDeOrden(estado: string, motivo: string | null): { texto: string; color: string } {
  switch (estado) {
    case 'pendiente':
      return { texto: 'En la cola', color: 'var(--tinta-suave)' }
    case 'imprimiendo':
      return { texto: 'Imprimiéndose', color: 'var(--ambar)' }
    case 'impresa':
      return { texto: '✓ Impreso', color: 'var(--verde-oscuro)' }
    case 'fallida':
      return { texto: `✗ Falló${motivo ? ` · ${motivo}` : ''}`, color: 'var(--rojo)' }
    case 'cancelada':
      return { texto: 'Cancelado', color: 'var(--tinta-tenue)' }
    default:
      return { texto: estado, color: 'var(--tinta-suave)' }
  }
}

/**
 * Desde dónde se registró la visita. Sólo aparece si la consola lo destrabó
 * (comando `regedit`), y en pantalla, nunca en la impresión (`no-imprimir`).
 *
 * Igual que `DondeSeHizo` de las notas: la consulta va por nota/visita y recién
 * cuando hace falta, no en la lista. Del otro lado hay una función que exige el
 * permiso por usuario `ve_ubicacion_de_notas`: si el que mira no lo tiene,
 * contesta 42501 y acá no se muestra nada —el desbloqueo de la consola no
 * alcanza por sí solo, y es a propósito—.
 */
function DondeVisito({ visitaId }: { visitaId: string }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['donde-visito', visitaId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('ubicacion_de_visita', { p_visita_id: visitaId })
      if (error) throw error
      const fila = (data ?? [])[0] as { veredicto: string; metros: number | null } | undefined
      return fila ?? null
    },
    retry: false,
    // El resultado es inmutable (una visita pasada contra una dirección fija):
    // no revalidar al volver el foco, o un rol de 25 paradas dispara 25 RPC en
    // cada alt-tab. Una consulta por visita mientras `regedit` esté destrabado.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  if (isPending) return <div className="donde-se-hizo no-imprimir">Consultando…</div>
  if (isError || !data) return null

  return (
    <div className="donde-se-hizo no-imprimir">
      <strong>{data.veredicto}</strong>
      {data.metros !== null ? ` · a ${data.metros} m del cliente` : ''}
    </div>
  )
}

/**
 * Armado e impresión del Rol de Visita.
 *
 * Reemplaza la planilla en papel: se elige el vendedor y el día, se agregan los
 * clientes a visitar, se ordena la ruta y se imprime. Una vez que el vendedor
 * arranca, esta misma pantalla muestra cómo se va completando.
 */
export function PaginaRolesDeVisita({
  soloLectura,
  esAdmin,
}: {
  soloLectura: boolean
  /** El admin ve a TODOS (incluso recorridos de otros admins); el supervisor ve
   *  a todos menos a los admins, así que a él ni se los listamos en el selector
   *  (la RLS igual se lo impediría). */
  esAdmin: boolean
}) {
  const cliente = useQueryClient()
  // La consola (F12): con `regedit` destrabado se muestra, por fila, desde dónde
  // se registró la visita (o "Cambio de ubicación"). Se apaga al navegar o con
  // "regedit off".
  const consola = usarConsola()
  const [vendedorId, setVendedorId] = useState('')
  // En el calendario de acá y no en UTC: después de las 21:00 `toISOString()`
  // devuelve mañana, y la pantalla abría en el día equivocado — decía que el
  // vendedor no tenía rol y ofrecía crearle uno para el día siguiente.
  const [fecha, setFecha] = useState(() => fechaLocalISO(new Date()))
  const [busqueda, setBusqueda] = useState('')
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // La parada cuyo parte está editando el admin (o null si el modal está cerrado).
  const [editandoParte, setEditandoParte] = useState<ParadaCompleta | null>(null)
  // Opción aparte (ítem 10): armar el rol eligiendo clientes por zona, en lote.
  const [armando, setArmando] = useState(false)

  // Todos los que hacen recorrido = los que tienen código de vendedor (vendedor,
  // tester, y un admin que también vende). Antes se listaba sólo `rol='vendedor'`;
  // se amplió para que el admin pueda ver TODOS los roles de visita. Al supervisor
  // se le ocultan los admins (y la RLS igual se los bloquea).
  const { data: vendedores } = useQuery({
    queryKey: ['vendedores-roles', esAdmin],
    queryFn: async () => {
      let q = supabase
        .from('perfiles')
        .select('id, nombre_completo, codigo_vendedor')
        .eq('estado', 'aprobado')
        .not('codigo_vendedor', 'is', null)
        .order('codigo_vendedor')
      if (!esAdmin) q = q.neq('rol', 'admin')
      const { data, error: err } = await q
      if (err) throw err
      return data as Pick<Perfil, 'id' | 'nombre_completo' | 'codigo_vendedor'>[]
    },
  })

  /** Índice id→vendedor, para ponerle nombre a cada orden del historial. */
  const vendedoresPorId = useMemo(
    () => new Map((vendedores ?? []).map((v) => [v.id, v])),
    [vendedores],
  )
  /** Los ids de los vendedores que ESTA cuenta puede ver (al supervisor no los admins). */
  const idsVisibles = useMemo(() => (vendedores ?? []).map((v) => v.id), [vendedores])

  /**
   * Historial de impresión de roles (#8).
   *
   * Los roles que los vendedores mandaron a la cola de la oficina, pendientes y
   * resueltos. La RLS de `ordenes_impresion` deja a la oficina (incluido el
   * supervisor) ver TODAS las órdenes, así que el filtro NO puede ser sólo del
   * cliente: se acota en la consulta con `.in('pedida_por', idsVisibles)` a los
   * vendedores que esta cuenta puede ver —al supervisor se le ocultan los admins,
   * igual que en roles_visita— para que las de un admin ni viajen por la red.
   * Reimprimir es abrir el rol de esa fecha y usar el botón "Imprimir" de arriba.
   */
  const { data: historialRoles = [] } = useQuery({
    queryKey: ['historial-impresion-roles', idsVisibles],
    enabled: idsVisibles.length > 0,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('ordenes_impresion')
        .select('id, pedida_por, estado, creado_en, resuelta_en, motivo_fallo, parametros')
        .eq('tipo', 'rol')
        .in('pedida_por', idsVisibles)
        .order('creado_en', { ascending: false })
        .limit(100)
      if (err) throw err
      return (data ?? []) as Array<{
        id: string
        pedida_por: string
        estado: string
        creado_en: string
        resuelta_en: string | null
        motivo_fallo: string | null
        parametros: { fecha?: string } | null
      }>
    },
  })

  const historialParaMostrar = useMemo(
    () =>
      historialRoles
        .map((o) => {
          const v = vendedoresPorId.get(o.pedida_por)
          const fecha = o.parametros?.fecha ?? ''
          return v && fecha
            ? {
                id: o.id,
                vendedorId: o.pedida_por,
                vendedor: v,
                fecha,
                estado: o.estado,
                motivo_fallo: o.motivo_fallo,
              }
            : null
        })
        .filter((o): o is NonNullable<typeof o> => o !== null),
    [historialRoles, vendedoresPorId],
  )

  const { data: jornada, isLoading } = useQuery({
    queryKey: ['rol-visita', vendedorId, fecha],
    // Se refresca solo (como "Notas de pedido"): el admin ve avanzar el recorrido
    // —visitas, "ENT.", y el tilde ENTREGUÉ que marca el trigger— sin reabrir el rol.
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data: rol, error: err } = await supabase
        .from('roles_visita')
        .select('*')
        .eq('vendedor_id', vendedorId)
        .eq('fecha', fecha)
        .maybeSingle<RolVisita>()
      if (err) throw err
      if (!rol) return null

      const { data: paradas, error: errParadas } = await supabase
        .from('paradas')
        .select('*, cliente:clientes ( * ), direccion:direcciones ( * ), visita:visitas ( * )')
        .eq('rol_visita_id', rol.id)
        .order('orden')
      if (errParadas) throw errParadas

      return {
        rol,
        paradas: (paradas ?? []).map((p: Record<string, unknown>) => ({
          ...p,
          visita: Array.isArray(p.visita) ? (p.visita[0] ?? null) : p.visita,
        })) as ParadaCompleta[],
      }
    },
    enabled: !!vendedorId,
  })

  /**
   * Todas las notas de ese día del vendedor, para mostrar "qué vendió" en el
   * Resultado de cada parada. El cómputo (en `compartido`) decide cuáles mostrar:
   * las hechas desde la pestaña "Notas de pedido" (ahora enganchadas a la visita
   * por el trigger), y las que se cargaron DESPUÉS de guardar el parte. Las de
   * antes ya están escritas en la observación, así que no se vuelven a sumar.
   */
  const { data: notasSueltas } = useQuery({
    queryKey: ['notas-sueltas-rol', vendedorId, fecha],
    enabled: !!vendedorId,
    refetchInterval: 30_000,
    queryFn: async () => {
      // La ventana es el día local del rol (Argentina no tiene horario de verano).
      const desde = new Date(`${fecha}T00:00:00`)
      const hasta = new Date(desde)
      hasta.setDate(hasta.getDate() + 1)
      const { data, error: err } = await supabase
        .from('notas_pedido')
        .select(
          'parada_id, cliente_id, direccion_id, creado_en, items:notas_pedido_items ( servicio, herramienta, cantidad, cantidad_dientes, detalle )',
        )
        .eq('vendedor_id', vendedorId)
        .neq('estado', 'anulada')
        .gte('creado_en', desde.toISOString())
        .lt('creado_en', hasta.toISOString())
      if (err) throw err
      return (data ?? []) as unknown as NotaSuelta[]
    },
  })

  /** El "qué vendió/hizo" de las notas sueltas, por parada. */
  const resumenSuelto = useMemo(
    () =>
      resumenesDePedidoSueltoPorParada(
        (jornada?.paradas ?? []).map((p) => ({
          id: p.id,
          cliente_id: p.cliente_id,
          direccion_id: p.direccion_id,
          visitaGuardadaEn: p.visita?.actualizado_en ?? null,
          visitaVisitada: p.visita?.visitado ?? false,
        })),
        notasSueltas ?? [],
      ),
    [jornada, notasSueltas],
  )

  /**
   * El resumen COMPLETO por parada (todas las notas del día, con la cantidad
   * adelante). Rearma la observación de las visitas para que el conteo salga al
   * día aunque la visita se haya registrado con una app vieja.
   */
  const resumenCompleto = useMemo(
    () =>
      resumenesDePedidoPorParada(
        (jornada?.paradas ?? []).map((p) => ({
          id: p.id,
          cliente_id: p.cliente_id,
          direccion_id: p.direccion_id,
        })),
        notasSueltas ?? [],
      ),
    [jornada, notasSueltas],
  )

  /** Los clientes del rol, para pedir sus notas a entregar de ese día. */
  const clienteIds = useMemo(
    () => [...new Set((jornada?.paradas ?? []).map((p) => p.cliente_id).filter(Boolean))] as string[],
    [jornada],
  )

  /**
   * "Entregué": lo que hay que entregarle al cliente en el rol —las pendientes
   * con FECHA DE ENTREGA ese día o ANTES (se arrastran hasta que se entreguen),
   * más las que SE ENTREGARON ese día (por `entregada_en`, el día REAL en que se
   * marcó la entrega, no la fecha agendada: una nota entregada el martes sale en el
   * rol del martes aunque estuviera agendada para el lunes, y NO en el del lunes)—.
   * De CUALQUIER
   * vendedor: si el cliente del recorrido tiene algo para entregar, aparece aunque
   * la nota la haya hecho otro (la oficina ve todas por RLS, `notas_leer` →
   * `puede_ver_todo()`). Se enganchan a la parada por cliente (y sucursal) en
   * `entregasDePedidoPorParada`.
   */
  const { data: entregasDelDia } = useQuery({
    queryKey: ['entregas-rol', fecha, clienteIds],
    enabled: clienteIds.length > 0,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('notas_pedido')
        .select(
          'id, numero, parada_id, cliente_id, direccion_id, cliente_codigo, fecha_entrega, entregada_en, items:notas_pedido_items ( servicio, herramienta, cantidad, cantidad_dientes, detalle )',
        )
        .or(
          `and(estado.eq.impresa,fecha_entrega.lte.${fecha}),and(estado.eq.entregada,entregada_en.gte.${fecha}T00:00:00-03:00,entregada_en.lte.${fecha}T23:59:59.999999-03:00)`,
        )
        .in('cliente_id', clienteIds)
      if (err) throw err
      return (data ?? []) as unknown as NotaEntrega[]
    },
  })

  const entregasPorParada = useMemo(
    () =>
      entregasDePedidoPorParada(
        (jornada?.paradas ?? []).map((p) => ({
          id: p.id,
          cliente_id: p.cliente_id,
          direccion_id: p.direccion_id,
        })),
        entregasDelDia ?? [],
      ),
    [jornada, entregasDelDia],
  )

  // Marcar/desmarcar una nota como entregada (admin). La oficina lo hace desde el
  // rol cuando el vendedor entregó. Deja la nota en 'entregada' con la fecha/hora.
  // Optimista: el tilde cambia al toque y se revierte si la base falla; así se
  // pueden marcar varias seguidas sin esperar el refetch.
  const marcarEntregada = useMutation({
    mutationFn: async (v: { notaId: string; entregada: boolean }) => {
      const { error: err } = await supabase.rpc('marcar_nota_entregada', {
        p_nota_id: v.notaId,
        p_entregada: v.entregada,
      })
      if (err) throw err
    },
    onMutate: async (v) => {
      await cliente.cancelQueries({ queryKey: ['entregas-rol'] })
      const previas = cliente.getQueriesData<NotaEntrega[]>({ queryKey: ['entregas-rol'] })
      cliente.setQueriesData<NotaEntrega[]>({ queryKey: ['entregas-rol'] }, (viejas) =>
        (viejas ?? []).map((n) =>
          n.id === v.notaId
            ? { ...n, entregada_en: v.entregada ? new Date().toISOString() : null }
            : n,
        ),
      )
      return { previas }
    },
    onError: (e: Error, _v, ctx) => {
      ctx?.previas?.forEach(([clave, datos]) => cliente.setQueryData(clave, datos))
      setError(e.message)
    },
    onSettled: () => void cliente.invalidateQueries({ queryKey: ['entregas-rol'] }),
  })

  // Debounce: la búsqueda es una consulta al servidor, no un filtro en memoria.
  const [termino, setTermino] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setTermino(busqueda.trim()), 300)
    return () => clearTimeout(t)
  }, [busqueda])

  /**
   * Los clientes que se pueden meter en un recorrido.
   *
   * ── Con texto: el buscador rápido ─────────────────────────────────────────
   *
   * Cuando hay algo tipeado, se usa `buscar_clientes` —la misma función de
   * Postgres que usa el teléfono—, que encuentra sin acentos, con las palabras
   * en cualquier orden, por índice y ordenado por relevancia. Antes esta
   * pantalla armaba el filtro a mano y comparaba también contra `localidad`,
   * que no tiene índice: eso barría los 16.496 clientes en cada tecla y por eso
   * "no aparecía o tardaba". La función devuelve la dirección principal con
   * coordenadas; sin coordenadas no se puede rutear —la ruta se calcula sobre
   * lat/lng— así que esos se descartan.
   *
   * ── Sin texto: una tanda para elegir a mano ───────────────────────────────
   *
   * Con el campo vacío se trae una ventana de clientes con dirección, ordenada
   * por nombre, para poder agregar sin buscar. `direcciones!inner` deja afuera
   * a los que no tienen ninguna dirección.
   */
  const { data: candidatosCrudos } = useQuery({
    queryKey: ['clientes-para-ruta', termino],
    enabled: !!vendedorId,
    queryFn: async (): Promise<Candidato[]> => {
      if (termino) {
        const { data, error: err } = await supabase.rpc('buscar_clientes', {
          p_texto: termino,
          p_limite: 50,
        })
        if (err) throw err
        return ((data ?? []) as Array<{
          cliente_id: string
          codigo: string
          razon_social: string
          direccion_id: string | null
          direccion: string | null
          lat: number | null
          lng: number | null
        }>)
          .filter((c) => c.direccion_id && c.lat != null && c.lng != null)
          .map((c) => ({
            cliente_id: c.cliente_id,
            codigo: c.codigo,
            razon_social: c.razon_social,
            direccion_id: c.direccion_id as string,
            direccion: c.direccion ?? '',
          }))
      }

      const { data, error: err } = await supabase
        .from('clientes')
        .select('id, codigo, razon_social, direcciones!inner ( id, direccion_formateada, principal, lat, lng )')
        .eq('activo', true)
        .order('razon_social')
        .limit(VENTANA)
      if (err) throw err
      return ((data ?? []) as Array<{
        id: string
        codigo: string
        razon_social: string
        direcciones: Array<{
          id: string
          direccion_formateada: string
          principal: boolean
          lat: number | null
          lng: number | null
        }>
      }>)
        .map((c) => {
          const con = c.direcciones.filter((d) => d.lat != null && d.lng != null)
          const d = con.find((x) => x.principal) ?? con[0]
          return d
            ? {
                cliente_id: c.id,
                codigo: c.codigo,
                razon_social: c.razon_social,
                direccion_id: d.id,
                direccion: d.direccion_formateada,
              }
            : null
        })
        .filter((c): c is Candidato => c !== null)
    },
  })

  const disponibles = useMemo(() => {
    const yaCargados = new Set((jornada?.paradas ?? []).map((p) => p.cliente_id))
    return (candidatosCrudos ?? []).filter((c) => !yaCargados.has(c.cliente_id))
  }, [candidatosCrudos, jornada])

  const candidatos = useMemo(() => disponibles.slice(0, MOSTRAR), [disponibles])
  /** Cuántos quedaron afuera. Recortar sin decirlo se lee como "no hay más". */
  const ocultos = disponibles.length - candidatos.length

  const crearJornada = useMutation({
    mutationFn: async () => {
      const { error: err } = await supabase
        .from('roles_visita')
        .insert({ vendedor_id: vendedorId, fecha, estado: 'planificado' })
      if (err) throw err
    },
    onSuccess: () => void cliente.invalidateQueries({ queryKey: ['rol-visita'] }),
    onError: (e: Error) => setError(e.message),
  })

  const agregar = useMutation({
    mutationFn: async (cand: Candidato) => {
      if (!jornada) throw new Error('Creá primero el rol de visita del día')

      const { error: err } = await supabase.rpc('agregar_parada', {
        p_rol_visita_id: jornada.rol.id,
        p_direccion_id: cand.direccion_id,
        // Prioridad fija: la elección ALTA/MEDIA/BAJA se sacó de la pantalla.
        // 'media' ubica la parada en un lugar razonable del recorrido (ver la
        // función `agregar_parada`); el orden fino lo da "Ordenar por cercanía".
        p_prioridad: 'media',
        p_cliente_id: cand.cliente_id,
      })
      if (err) throw err
    },
    onSuccess: (_data, cand) => {
      setMensaje('Cliente agregado al recorrido.')
      void cliente.invalidateQueries({ queryKey: ['rol-visita'] })
      // Aviso al teléfono del vendedor (best-effort): que vea el destino nuevo
      // aunque no tenga la app abierta. Si no tiene token o falla, no frena nada.
      void (async () => {
        try {
          await supabase.functions.invoke('enviar-push', {
            headers: { Authorization: `Bearer ${await tokenDeSesion()}` },
            body: {
              vendedorId,
              titulo: 'Nuevo destino en tu recorrido',
              cuerpo: `La oficina te sumó a ${cand.razon_social} a tu recorrido.`,
              datos: { tipo: 'destino_agregado', fecha },
            },
          })
        } catch {
          // best-effort: si no tiene token o falla el envío, no frena nada
        }
      })()
    },
    onError: (e: Error) => setError(e.message),
  })

  const quitar = useMutation({
    mutationFn: async (paradaId: string) => {
      const { error: err } = await supabase.from('paradas').delete().eq('id', paradaId)
      if (err) throw err
    },
    onSuccess: () => void cliente.invalidateQueries({ queryKey: ['rol-visita'] }),
    onError: (e: Error) => setError(e.message),
  })

  // Unir las paradas duplicadas de un cliente+sucursal en una sola (admin): junta
  // lo que hizo en ambas y re-engancha sus notas antes de borrar la sobrante.
  const unir = useMutation({
    mutationFn: async (p: { clienteId: string; direccionId: string | null }) => {
      if (!jornada) throw new Error('No hay rol de visita cargado')
      const { error: err } = await supabase.rpc('unir_paradas_duplicadas', {
        p_rol_visita_id: jornada.rol.id,
        p_cliente_id: p.clienteId,
        p_direccion_id: p.direccionId,
      })
      if (err) throw err
    },
    onSuccess: () => {
      setMensaje('Paradas duplicadas unidas en una.')
      void cliente.invalidateQueries({ queryKey: ['rol-visita'] })
    },
    onError: (e: Error) => setError(e.message),
  })

  // Editar el parte de una visita hecha (admin): qué hizo el cliente + observación.
  const editarParte = useMutation({
    mutationFn: async (d: DatosParte) => {
      const { error: err } = await supabase.rpc('editar_parte_visita', {
        p_visita_id: d.visitaId,
        p_vendio: d.vendio,
        p_cobro: d.cobro,
        p_retiro_afilado: d.retiro_afilado,
        p_entrego: d.entrego,
        p_sin_pedido: d.sin_pedido,
        p_otras: d.otras,
        p_cotizo: d.cotizo,
        p_otras_detalle: d.otras_detalle,
        p_observacion: d.observacion,
        p_contacto: d.contacto,
      })
      if (err) throw err
    },
    onSuccess: () => {
      setEditandoParte(null)
      setMensaje('Parte actualizado.')
      void cliente.invalidateQueries({ queryKey: ['rol-visita'] })
    },
    onError: (e: Error) => setError(e.message),
  })

  const optimizar = useMutation({
    mutationFn: async () => {
      if (!jornada) return
      const { error: err } = await supabase.functions.invoke('optimizar-ruta', {
        body: { rol_visita_id: jornada.rol.id },
      })
      if (err) throw err
    },
    onSuccess: () => {
      setMensaje('Recorrido ordenado por tiempo de manejo.')
      void cliente.invalidateQueries({ queryKey: ['rol-visita'] })
    },
    onError: (e: Error) =>
      setError(
        `${e.message}. Verificá que el vendedor tenga cargado un punto de partida en su perfil.`,
      ),
  })

  /**
   * Reordenar a mano, desde la oficina.
   *
   * Misma RPC que usa el teléfono (`reordenar_paradas`): renumera sólo las
   * abiertas y respeta las ya visitadas. La oficina puede tocar el rol de
   * cualquier vendedor porque la policy `paradas_admin` se lo permite. El cambio
   * se refleja en la planilla al instante (optimista) y vuelve atrás si falla.
   */
  const abiertas = useMemo(
    () =>
      (jornada?.paradas ?? []).filter(
        (p) => p.estado === 'pendiente' || p.estado === 'en_camino',
      ),
    [jornada],
  )

  // Para MOSTRAR e imprimir: ordenadas por la hora real de visita (las no
  // visitadas al final, en el orden del recorrido); el Nº es la posición acá, no
  // el `orden` crudo (que salta). NO se usa para reordenar: eso sigue con
  // `abiertas`/`orden`, que no se tocan.
  const paradasParaMostrar = useMemo(
    () => ordenarParadasDelRol(jornada?.paradas ?? []),
    [jornada],
  )

  // Clientes cargados dos veces en el MISMO cliente + sucursal (misma dirección):
  // son duplicados a unir. Distinta sucursal = el mismo cliente dos veces a
  // propósito, no cuenta como duplicado.
  const conteoDuplicados = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of jornada?.paradas ?? []) {
      if (!p.cliente_id) continue
      const clave = `${p.cliente_id}|${p.direccion_id ?? ''}`
      m.set(clave, (m.get(clave) ?? 0) + 1)
    }
    return m
  }, [jornada])
  const esDuplicado = (p: ParadaCompleta) =>
    !!p.cliente_id && (conteoDuplicados.get(`${p.cliente_id}|${p.direccion_id ?? ''}`) ?? 0) > 1

  const reordenar = useMutation({
    mutationFn: async (nuevoOrden: string[]) => {
      if (!jornada) throw new Error('No hay rol de visita cargado')
      const { error: err } = await supabase.rpc('reordenar_paradas', {
        p_rol_visita_id: jornada.rol.id,
        p_orden: nuevoOrden,
      })
      if (err) throw err
    },
    onMutate: async (nuevoOrden) => {
      setError(null)
      await cliente.cancelQueries({ queryKey: ['rol-visita', vendedorId, fecha] })
      const previo = cliente.getQueryData<JornadaPanel>(['rol-visita', vendedorId, fecha])
      if (previo) {
        cliente.setQueryData(['rol-visita', vendedorId, fecha], reordenarEnCache(previo, nuevoOrden))
      }
      return { previo }
    },
    onError: (e: Error, _n, ctx) => {
      if (ctx?.previo) cliente.setQueryData(['rol-visita', vendedorId, fecha], ctx.previo)
      setError(e.message)
    },
    onSettled: () => void cliente.invalidateQueries({ queryKey: ['rol-visita', vendedorId, fecha] }),
  })

  /** Mueve una parada abierta a la posición `hasta` (0-based entre las abiertas). */
  function moverParada(paradaId: string, hasta: number) {
    const ids = abiertas.map((p) => p.id)
    const desde = ids.indexOf(paradaId)
    if (desde < 0) return
    const destino = Math.max(0, Math.min(ids.length - 1, hasta))
    if (destino === desde) return
    reordenar.mutate(conMovimiento(ids, desde, destino))
  }

  const vendedor = vendedores?.find((v) => v.id === vendedorId)

  /**
   * Imprimir la planilla del rol.
   *
   * Arma el MISMO documento que las notas de pedido y lo manda por
   * `imprimirDocumento`: el panel lo renderiza en una ventana propia, a tamaño
   * fijo, sin el zoom ni el tamaño de letra del sistema en el medio. Antes se
   * imprimía la ventana visible (`window.woodtools.imprimir()`), que heredaba el
   * zoom del panel: con la letra agrandada la planilla se iba a una segunda hoja.
   * Es el mismo camino robusto de la cola de impresión y la planilla de cobranzas.
   */
  const imprimir = useMutation({
    mutationFn: async () => {
      if (!window.woodtools?.imprimirDocumento) {
        throw new Error('Esta pantalla imprime sólo desde el programa de escritorio')
      }
      if (!jornada) throw new Error('No hay rol para imprimir')

      const rolDeVisita = rolImprimibleDesdeFilas(
        jornada.rol,
        jornada.paradas,
        {
          nombre: vendedor?.nombre_completo ?? '',
          codigo: vendedor?.codigo_vendedor ?? null,
        },
        // Las cantidades al día: rearma la observación del rol desde las notas.
        resumenCompleto,
        // Lo que hay que entregar ese día, por parada.
        { entregasPorParada },
      )
      const html = generarDocumentoImpresion([], { rolDeVisita })

      const impresora = await obtenerImpresora()
      return window.woodtools.imprimirDocumento(html, impresora, 'A4')
    },
    onSuccess: (salida) => {
      setError(null)
      if (salida.impreso) {
        setMensaje('Rol de visita impreso.')
      } else if (salida.via === 'ipp') {
        // El trabajo viajó pero la impresora no confirmó (sin papel, en pausa).
        setMensaje(
          `La mandé a la impresora${salida.direccion ? ` (${salida.direccion})` : ''} pero no me confirmó` +
            `${salida.motivo ? `: ${salida.motivo}` : ''}. Fijate si salió el papel antes de reintentar.`,
        )
      } else {
        // Sin impresora cargada cae al diálogo del sistema; si lo cancelan, no salió.
        setMensaje(salida.motivo ?? 'Se abrió el diálogo de impresión del sistema.')
      }
    },
    onError: (e: Error) => setError(`No se pudo imprimir: ${e.message}`),
  })

  // Abierto en el navegador no existe el puente con el sistema, así que el
  // botón no imprimía nada y tampoco lo decía: se tocaba tres veces esperando
  // que saliera algo. Mismo criterio que la cola de impresión.
  const puedeImprimir = typeof window.woodtools?.imprimirDocumento === 'function'

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Roles de visita</h1>
          <p>Armá el recorrido del día, ordenalo (por cercanía o a mano) e imprimí la planilla.</p>
        </div>
        <div className="acciones">
          <button
            onClick={() => optimizar.mutate()}
            disabled={soloLectura || !jornada || jornada.paradas.length < 2 || optimizar.isPending}
          >
            {optimizar.isPending ? 'Ordenando…' : 'Ordenar por cercanía'}
          </button>
          <button
            className="rojo"
            onClick={() => imprimir.mutate()}
            disabled={!jornada || !puedeImprimir || imprimir.isPending}
            title={
              puedeImprimir
                ? undefined
                : 'Abrí el panel instalado en la PC de la oficina: desde el navegador no se puede imprimir.'
            }
          >
            {imprimir.isPending ? 'Imprimiendo…' : 'Imprimir'}
          </button>
        </div>
      </header>

      {mensaje && <div className="aviso exito no-imprimir">{mensaje}</div>}
      {error && (
        <div className="aviso error no-imprimir" role="alert">
          {error}
        </div>
      )}

      <div className="tarjeta no-imprimir">
        <div className="fila">
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="vendedor">Vendedor</label>
            <select id="vendedor" value={vendedorId} onChange={(e) => setVendedorId(e.target.value)}>
              <option value="">Elegí un vendedor…</option>
              {vendedores?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.codigo_vendedor ? `#${v.codigo_vendedor} · ` : ''}
                  {v.nombre_completo}
                </option>
              ))}
            </select>
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="fecha">Fecha</label>
            <input id="fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
        </div>
        {/* Opción aparte (ítem 10): armar el rol por zona, en lote. */}
        {!soloLectura && (
          <div style={{ marginTop: 12 }}>
            <button type="button" className="primario" onClick={() => setArmando(true)}>
              Armar rol de visita a vendedor
            </button>
            <span style={{ marginLeft: 10, color: 'var(--tinta-suave)', fontSize: 13 }}>
              Agregá varios clientes juntos filtrando por zona o nombre.
            </span>
          </div>
        )}
      </div>

      {/* ── Historial de impresión de roles (#8) ─────────────────────────── */}
      {historialParaMostrar.length > 0 ? (
        <section className="tarjeta no-imprimir">
          <h2 style={{ marginTop: 0 }}>Impresión de roles</h2>
          <p style={{ color: 'var(--tinta-suave)', fontSize: 13, marginTop: -6 }}>
            Roles que los vendedores mandaron a imprimir, pendientes y ya resueltos. Abrí uno para
            verlo y volver a imprimirlo con el botón «Imprimir» de arriba.
          </p>
          <table>
            <thead>
              <tr>
                <th style={{ width: 90 }}>Fecha</th>
                <th>Vendedor</th>
                <th style={{ width: 190 }}>Estado</th>
                <th style={{ width: 80 }} />
              </tr>
            </thead>
            <tbody>
              {historialParaMostrar.slice(0, 15).map((o) => {
                const est = estadoDeOrden(o.estado, o.motivo_fallo)
                const seleccionada = o.vendedorId === vendedorId && o.fecha === fecha
                return (
                  <tr key={o.id}>
                    <td>{new Date(`${o.fecha}T12:00:00`).toLocaleDateString('es-AR')}</td>
                    <td>
                      {o.vendedor.codigo_vendedor ? `#${o.vendedor.codigo_vendedor} · ` : ''}
                      {o.vendedor.nombre_completo}
                    </td>
                    <td style={{ color: est.color }}>{est.texto}</td>
                    <td>
                      <button
                        className="chico"
                        disabled={seleccionada}
                        title={seleccionada ? 'Ya estás viendo este rol' : 'Abrir este rol'}
                        onClick={() => {
                          setVendedorId(o.vendedorId)
                          setFecha(o.fecha)
                          window.scrollTo({ top: 0, behavior: 'smooth' })
                        }}
                      >
                        {seleccionada ? 'Abierto' : 'Ver'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {historialParaMostrar.length > 15 ? (
            <p style={{ color: 'var(--tinta-suave)', fontSize: 13 }}>
              Se muestran los 15 más recientes.
            </p>
          ) : null}
        </section>
      ) : null}

      {!vendedorId ? (
        <div className="tarjeta">
          <p className="vacio">Elegí un vendedor para ver o armar su rol de visita.</p>
        </div>
      ) : isLoading ? (
        <div className="tarjeta">
          <p>Cargando…</p>
        </div>
      ) : !jornada ? (
        <div className="tarjeta">
          <p className="vacio">
            {vendedor?.nombre_completo} no tiene rol de visita para el {fecha}.
          </p>
          <div style={{ textAlign: 'center' }}>
            <button className="primario" disabled={soloLectura} onClick={() => crearJornada.mutate()}>
              Crear el rol de visita
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* ── La planilla, tal cual sale impresa ─────────────────────────── */}
          <div className="hoja-impresion">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <strong style={{ fontSize: 16 }}>ROL DE VISITA</strong>
              <div style={{ fontSize: 12 }}>
                <strong>FECHA:</strong> {new Date(`${fecha}T12:00:00`).toLocaleDateString('es-AR')}
                {'   '}
                <strong>VENDEDOR:</strong> {vendedor?.nombre_completo}
                {'   '}
                <strong>CÓDIGO:</strong> {vendedor?.codigo_vendedor ?? '—'}
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  {/* Los mismos anchos y las mismas columnas que la planilla
                      compartida. Vive escrita dos veces —acá y en
                      `rol-de-visita-impresion.ts`— y ya se desalinearon una vez:
                      tocar una sola deja el mismo recorrido saliendo distinto
                      según quién apretó imprimir. */}
                  <th style={{ width: 24 }}>Nº</th>
                  <th style={{ width: 42 }}>Hora</th>
                  <th style={{ width: 48 }}>Cliente Nº</th>
                  <th style={{ width: 180 }}>Razón social o nombre</th>
                  <th style={{ width: 34 }}>Ven.</th>
                  <th style={{ width: 34 }}>Cob.</th>
                  <th style={{ width: 34 }}>Afil.</th>
                  <th style={{ width: 34 }}>Ent.</th>
                  <th style={{ width: 100 }}>Contacto</th>
                  <th>Resultado (observaciones)</th>
                  <th className="no-imprimir" style={{ width: 220 }}>
                    Orden
                  </th>
                </tr>
              </thead>
              <tbody>
                {jornada.paradas.length === 0 ? (
                  <tr>
                    <td colSpan={11} style={{ textAlign: 'center', padding: 24 }}>
                      Todavía no hay destinos cargados.
                    </td>
                  </tr>
                ) : (
                  paradasParaMostrar.map((p, i) => (
                    <tr key={p.id}>
                      <td>{i + 1}</td>
                      <td>{p.llegada_en ? formatearHora(p.llegada_en) : ''}</td>
                      <td>{p.cliente?.codigo ?? ''}</td>
                      <td>{p.cliente?.razon_social ?? p.razon_social_snapshot ?? '—'}</td>
                      <td style={{ textAlign: 'center' }}>{p.visita?.vendio ? 'X' : ''}</td>
                      <td style={{ textAlign: 'center' }}>{p.visita?.cobro ? 'X' : ''}</td>
                      <td style={{ textAlign: 'center' }}>{p.visita?.retiro_afilado ? 'X' : ''}</td>
                      <td style={{ textAlign: 'center' }}>{p.visita?.entrego ? 'X' : ''}</td>
                      <td>{p.visita?.contacto_nombre ?? p.cliente?.contacto_nombre ?? ''}</td>
                      <td>
                        {p.visita?.visitado
                          ? observacionConCantidades(p.visita, resumenCompleto.get(p.id))
                          : combinarObservacionYResumen(
                              p.visita?.observacion ??
                                (p.estado === 'pendiente' || p.estado === 'en_camino'
                                  ? ''
                                  : ETIQUETA_ESTADO_PARADA[p.estado]),
                              resumenSuelto.get(p.id),
                            )}
                        {consola.destrabado('ubicacion-de-notas') && p.visita?.visitado ? (
                          <DondeVisito visitaId={p.visita.id} />
                        ) : null}
                        {(entregasPorParada.get(p.id)?.length ?? 0) > 0 ? (
                          <div style={{ marginTop: 4, fontSize: 11 }}>
                            <strong style={{ fontSize: 10 }}>Entregué:</strong>
                            <ul style={{ margin: '2px 0 0', paddingLeft: 4, listStyle: 'none' }}>
                              {entregasPorParada.get(p.id)!.map((e) => (
                                <li key={e.id} style={{ marginBottom: 2 }}>
                                  <label
                                    style={{
                                      display: 'flex',
                                      gap: 4,
                                      alignItems: 'flex-start',
                                      cursor: esAdmin && !soloLectura ? 'pointer' : 'default',
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={e.entregada}
                                      disabled={soloLectura || !esAdmin}
                                      onChange={() =>
                                        marcarEntregada.mutate({
                                          notaId: e.id,
                                          entregada: !e.entregada,
                                        })
                                      }
                                    />
                                    <span>
                                      {e.herramientas.length > 0 ? e.herramientas.join(', ') : 'nota'}
                                    </span>
                                  </label>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </td>
                      <td className="no-imprimir">
                        {(() => {
                          // El reordenamiento a mano opera sólo sobre las abiertas
                          // (pendiente/en camino); las resueltas conservan su lugar.
                          const esAbierta =
                            p.estado === 'pendiente' || p.estado === 'en_camino'
                          const idx = esAbierta
                            ? abiertas.findIndex((a) => a.id === p.id)
                            : -1
                          const ultimo = abiertas.length - 1
                          const bloqueado = soloLectura || reordenar.isPending
                          return (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                alignItems: 'center',
                                flexWrap: 'wrap',
                              }}
                            >
                              {esAbierta && abiertas.length >= 2 ? (
                                <>
                                  <button
                                    className="chico"
                                    title="Poner primero"
                                    disabled={bloqueado || idx <= 0}
                                    onClick={() => moverParada(p.id, 0)}
                                  >
                                    Primero
                                  </button>
                                  <button
                                    className="chico"
                                    title="Subir uno"
                                    disabled={bloqueado || idx <= 0}
                                    onClick={() => moverParada(p.id, idx - 1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    className="chico"
                                    title="Bajar uno"
                                    disabled={bloqueado || idx >= ultimo}
                                    onClick={() => moverParada(p.id, idx + 1)}
                                  >
                                    ↓
                                  </button>
                                  <button
                                    className="chico"
                                    title="Poner último"
                                    disabled={bloqueado || idx >= ultimo}
                                    onClick={() => moverParada(p.id, ultimo)}
                                  >
                                    Último
                                  </button>
                                </>
                              ) : null}
                              {esAdmin && p.visita?.visitado ? (
                                <button
                                  className="chico"
                                  title="Editar qué hizo el cliente y la observación"
                                  disabled={soloLectura}
                                  onClick={() => setEditandoParte(p)}
                                >
                                  Editar parte
                                </button>
                              ) : null}
                              {esAdmin && esDuplicado(p) ? (
                                <button
                                  className="chico"
                                  title="El cliente está cargado dos veces (misma sucursal): unir en una"
                                  disabled={soloLectura || unir.isPending || !p.cliente_id}
                                  onClick={() => {
                                    if (!p.cliente_id) return
                                    if (
                                      !window.confirm(
                                        'Este cliente está cargado más de una vez en esta sucursal. Se unen en una sola parada, juntando lo que hizo en todas. ¿Seguro?',
                                      )
                                    )
                                      return
                                    unir.mutate({
                                      clienteId: p.cliente_id,
                                      direccionId: p.direccion_id,
                                    })
                                  }}
                                >
                                  Unir duplicado
                                </button>
                              ) : null}
                              <button
                                className="chico peligro"
                                disabled={
                                  soloLectura ||
                                  p.estado === 'visitada' ||
                                  p.estado === 'no_visitada'
                                }
                                onClick={() => {
                                  // Borrar la parada borra en cascada su visita (con
                                  // la observación y el audio). Una parada 'omitida'
                                  // SÍ tiene visita: se confirma antes de perderla.
                                  if (
                                    p.visita &&
                                    !window.confirm(
                                      'Esta parada ya tiene una visita cargada. Si la quitás, se borra también esa visita, con su observación. ¿Seguro?',
                                    )
                                  )
                                    return
                                  quitar.mutate(p.id)
                                }}
                              >
                                Quitar
                              </button>
                            </div>
                          )
                        })()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* ── Agregar clientes ───────────────────────────────────────────── */}
          <section className="tarjeta no-imprimir" style={{ marginTop: 18 }}>
            <h2>Agregar clientes al recorrido</h2>

            <input
              placeholder="Buscar cliente por código o razón social…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              style={{ marginBottom: 14 }}
              aria-label="Buscar cliente"
            />

            {candidatos.length === 0 ? (
              <p className="vacio">
                {termino
                  ? `Ningún cliente ubicado en el mapa coincide con "${termino}".`
                  : 'No hay clientes con dirección cargada. Cargá primero las direcciones desde Clientes.'}
              </p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Cliente Nº</th>
                    <th>Razón social</th>
                    <th>Dirección</th>
                    <th style={{ width: 120 }} />
                  </tr>
                </thead>
                <tbody>
                  {candidatos.map((c) => (
                    <tr key={c.cliente_id}>
                      <td>
                        <code>{c.codigo}</code>
                      </td>
                      <td>{c.razon_social}</td>
                      <td>
                        <small>{c.direccion}</small>
                      </td>
                      <td>
                        <button
                          className="chico primario"
                          disabled={soloLectura || agregar.isPending}
                          onClick={() => agregar.mutate(c)}
                        >
                          Agregar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Recortar la lista sin decirlo se lee como "no hay más": el que
                busca a un cliente que no ve concluye que no está cargado. */}
            {ocultos > 0 ? (
              <p style={{ color: 'var(--tinta-suave)', fontSize: 13 }}>
                Se muestran {candidatos.length} de {disponibles.length}
                {disponibles.length === VENTANA ? ' o más' : ''}. Escribí el código o el nombre para
                achicar la lista.
              </p>
            ) : null}
          </section>
        </>
      )}

      {editandoParte && editandoParte.visita ? (
        <ModalEditarParte
          parada={editandoParte}
          guardando={editarParte.isPending}
          error={editarParte.isError ? (editarParte.error as Error).message : null}
          alCerrar={() => setEditandoParte(null)}
          alGuardar={(d) => editarParte.mutate(d)}
        />
      ) : null}

      {armando && (
        <ArmarRolVendedor
          vendedores={vendedores ?? []}
          vendedorInicial={vendedorId || undefined}
          fechaInicial={fecha}
          onCerrar={() => setArmando(false)}
          onListo={(v, f) => {
            setVendedorId(v)
            setFecha(f)
          }}
        />
      )}
    </>
  )
}

/**
 * El admin corrige el parte de una visita hecha: qué hizo el cliente (vendió,
 * cobró, retiró, entregó, no tenía nada, otras) y la observación. Es el mismo
 * conjunto de casillas que el parte del teléfono. Guarda por la RPC
 * `editar_parte_visita` (que revalida los mismos CHECK de la base).
 */
function ModalEditarParte({
  parada,
  guardando,
  error,
  alCerrar,
  alGuardar,
}: {
  parada: ParadaCompleta
  guardando: boolean
  error: string | null
  alCerrar: () => void
  alGuardar: (d: DatosParte) => void
}) {
  const v = parada.visita!
  const [vendio, setVendio] = useState(v.vendio)
  const [cobro, setCobro] = useState(v.cobro)
  const [retiro, setRetiro] = useState(v.retiro_afilado)
  const [entrego, setEntrego] = useState(v.entrego)
  const [sinPedido, setSinPedido] = useState(v.sin_pedido)
  const [otras, setOtras] = useState(v.otras)
  const [cotizo, setCotizo] = useState(v.cotizo)
  const [otrasDetalle, setOtrasDetalle] = useState(v.otras_detalle ?? '')
  const [observacion, setObservacion] = useState(v.observacion)
  const [contacto, setContacto] = useState(v.contacto_nombre ?? '')

  const algunaAccion = vendio || cobro || retiro || entrego || sinPedido || otras || cotizo
  const faltaDetalle = otras && otrasDetalle.trim() === ''
  // Misma regla que la base (y que el parte del teléfono): ≥12 caracteres y ≥3
  // palabras. Así el botón no habilita algo que la RPC va a rechazar.
  const errorObs = errorObservacion(observacion)
  const puedeGuardar = algunaAccion && !faltaDetalle && !errorObs && !guardando

  const Casilla = ({
    etiqueta,
    valor,
    alCambiar,
  }: {
    etiqueta: string
    valor: boolean
    alCambiar: (v: boolean) => void
  }) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
      <input type="checkbox" checked={valor} onChange={(e) => alCambiar(e.target.checked)} />
      {etiqueta}
    </label>
  )

  return (
    <div
      onClick={alCerrar}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        zIndex: 50,
      }}
    >
      <div
        className="tarjeta"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 480, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <h2 style={{ marginTop: 0 }}>
          Editar parte — {parada.cliente?.razon_social ?? parada.razon_social_snapshot ?? '—'}
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '12px 0' }}>
          <Casilla etiqueta="Vendió" valor={vendio} alCambiar={setVendio} />
          <Casilla etiqueta="Cobró" valor={cobro} alCambiar={setCobro} />
          <Casilla etiqueta="Retiró afilado" valor={retiro} alCambiar={setRetiro} />
          <Casilla etiqueta="Entregó" valor={entrego} alCambiar={setEntrego} />
          <Casilla etiqueta="No tenía nada" valor={sinPedido} alCambiar={setSinPedido} />
          <Casilla etiqueta="Otras" valor={otras} alCambiar={setOtras} />
          <Casilla etiqueta="Cotizó" valor={cotizo} alCambiar={setCotizo} />
        </div>

        {otras ? (
          <div className="campo">
            <label>¿Qué otra cosa pasó?</label>
            <input value={otrasDetalle} onChange={(e) => setOtrasDetalle(e.target.value)} />
          </div>
        ) : null}

        <div className="campo">
          <label>Observación</label>
          <textarea
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            rows={3}
            style={{ width: '100%' }}
          />
        </div>

        <div className="campo">
          <label>Contacto</label>
          <input value={contacto} onChange={(e) => setContacto(e.target.value)} />
        </div>

        {!algunaAccion ? (
          <div className="aviso atencion">Marcá al menos una acción.</div>
        ) : faltaDetalle ? (
          <div className="aviso atencion">Si marcás "Otras", contá qué pasó.</div>
        ) : errorObs ? (
          <div className="aviso atencion">{errorObs}</div>
        ) : null}
        {error ? <div className="aviso error">{error}</div> : null}

        <div className="acciones" style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button
            className="primario"
            disabled={!puedeGuardar}
            onClick={() =>
              alGuardar({
                visitaId: v.id,
                vendio,
                cobro,
                retiro_afilado: retiro,
                entrego,
                sin_pedido: sinPedido,
                otras,
                cotizo,
                otras_detalle: otras ? otrasDetalle : null,
                observacion,
                contacto,
              })
            }
          >
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  )
}
