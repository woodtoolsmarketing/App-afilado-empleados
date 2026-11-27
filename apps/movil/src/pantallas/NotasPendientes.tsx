import {
  esComoVendedor,
  espaciado,
  ETIQUETA_TIPO_NOTA,
  formatearHora,
  formatearPesos,
  numeroDeNotaImpreso,
  radios,
  TOQUE_MINIMO,
} from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'

import { BotonMenu, BotonSecundario } from '../componentes/Botones'
import { Aviso, Cargando, Pastilla, Vacio } from '../componentes/Estado'
import { Campo, Casilla, comparable } from '../componentes/Formulario'
import { Encabezado } from '../componentes/Encabezado'
import { BarraPanel, Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import {
  anularNota,
  encolarImpresion,
  marcarImpresas,
  notasPendientes,
  pedirAutorizacionRetiro,
  sePuedeCorregir,
  type NotaResumen,
} from '../servicios/notasPedido'
import { imprimirNotas, type ResultadoImpresion } from '../servicios/impresion'
import type { PropsPantalla } from '../navegacion/tipos'
import { usarSesion } from '../nucleo/sesion'
import { hojaDeTema, usarTema } from '../nucleo/tema'

/**
 * "VER NOTAS DE PEDIDO PENDIENTES"
 *
 * Lista para seleccionar. Desde acá se puede imprimir en la impresora de la
 * oficina o exportar a PDF —esa segunda opción existe sólo en esta pantalla,
 * no en el botón de "imprimir todas" del menú.
 */
export function PantallaNotasPendientes({ navigation }: PropsPantalla<'NotasPendientes'>) {
  const estilos = usarEstilos()
  const cliente = useQueryClient()
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())
  // Imprimir el rol de visita junto con las notas es sólo para quien lo tiene
  // habilitado: un vendedor con `imprime_roles=false` no lo ve (mismo criterio
  // que oculta "IMPRIMIR ROL DE VISITA" en el menú lateral). Admin/supervisor
  // siempre pueden.
  const perfil = usarSesion((s) => s.perfil)
  const puedeImprimirRoles = !(esComoVendedor(perfil?.rol) && perfil?.imprime_roles === false)
  // Arranca TILDADA (si puede): lo normal es que el vendedor quiera que, junto
  // con las notas, salga el rol de visita de los días en que las hizo. Se puede
  // destildar si esta vez sólo quiere las notas.
  const [conRolDeVisita, setConRolDeVisita] = useState(puedeImprimirRoles)
  // Arranca TILDADA, a pedido: lo habitual es cerrar el día imprimiendo las
  // notas con el rol Y la rendición de cobranzas, todo junto. Se puede destildar
  // si esta vez sólo se imprime una nota suelta y no se quiere la planilla.
  const [conCobros, setConCobros] = useState(true)
  const [busqueda, setBusqueda] = useState('')

  const { data: notas, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['notas-pendientes'],
    queryFn: notasPendientes,
  })

  const todas = notas ?? []
  const seleccionadas = todas.filter((n) => elegidas.has(n.id))
  // Una nota de retiro (#2: aprobacion != null) NO se imprime por acá: va por la
  // autorización de la oficina. En 'esperando'/'rechazada' todavía no debe salir,
  // y la 'aprobada' ya quedó en la cola de la oficina (la imprime la PC de allá).
  // Se excluye del objetivo de impresión para que ni "imprimir todas" ni "mandar
  // a la oficina" la toquen; igual sigue listada, con su pastilla de estado.
  const esRetiro = (n: NotaResumen) => n.aprobacion != null
  // Sin selección explícita, "imprimir todas" manda sólo lo que todavía no salió
  // en papel. Las notas de cliente nuevo quedan en 'pendiente_cliente' con
  // `impresa_en` puesto (no cambian de estado, para no salir de la cola de
  // Administración): sin este filtro se reimprimían cada día. Una ya impresa se
  // reimprime sólo si el vendedor la elige a mano.
  const noImpresas = todas.filter((n) => !n.impresa_en && !esRetiro(n))
  const objetivo = (seleccionadas.length > 0 ? seleccionadas : noImpresas).filter((n) => !esRetiro(n))
  const hayParaImprimir = objetivo.length > 0

  // El buscador sólo filtra lo que se ve en la lista, para encontrar una nota
  // entre muchas. La selección y el "imprimir todas" siguen operando sobre el
  // total: buscar ayuda a ubicar, no cambia qué se manda a imprimir.
  const filtro = comparable(busqueda)
  const visibles = filtro
    ? todas.filter(
        (n) =>
          comparable(n.cliente_nombre).includes(filtro) ||
          comparable(n.cliente_codigo ?? '').includes(filtro) ||
          comparable(numeroDeNotaImpreso(n.numero, n.vendedor_numero) ?? '').includes(filtro),
      )
    : todas

  function alternar(id: string) {
    setElegidas((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  /**
   * El vendedor confirmó que el papel salió: recién ahí se sellan las notas.
   *
   * Va aparte de la impresión porque puede fallar sola —se imprimió bien y la
   * red se cayó al marcarlas— y ahí lo que corresponde es decirlo y dejarlas
   * pendientes, no dar por perdida la impresión.
   */
  /**
   * Eliminar una nota pendiente (p. ej. una que se duplicó o salió mal).
   *
   * No la borra: la anula —queda el registro— y la saca de pendientes. El
   * servidor sólo lo permite en notas propias sin imprimir; el botón ya aparece
   * únicamente en ésas (`sePuedeCorregir`).
   */
  const eliminar = useMutation({
    mutationFn: (id: string) => anularNota(id),
    onSuccess: (_r, id) => {
      void cliente.invalidateQueries({ queryKey: ['notas-pendientes'] })
      // Si estaba tildada, sacarla de la selección: ya no existe para imprimir.
      setElegidas((s) => {
        const n = new Set(s)
        n.delete(id)
        return n
      })
      Alert.alert('Nota eliminada', 'Se sacó de tus notas pendientes.')
    },
    onError: (e: Error) => {
      // Si el rechazo vino de una carrera (la oficina la imprimió o la anuló
      // entremedio), refrescar sincroniza la lista con el estado real: la fila
      // vieja —con su 🗑— desaparece en vez de invitar a reintentar en falso.
      // Ante un error de red el refetch falla y la caché queda igual, sin daño.
      void cliente.invalidateQueries({ queryKey: ['notas-pendientes'] })
      Alert.alert('No pudimos eliminarla', e.message)
    },
  })

  function confirmarEliminar(nota: NotaResumen) {
    const nro = numeroDeNotaImpreso(nota.numero, nota.vendedor_numero)
    Alert.alert(
      `Eliminar la nota ${nro ? `Nº ${nro}` : 'pendiente'}`,
      `${nota.cliente_nombre}\n\nSe saca de tus pendientes y no se va a imprimir. Queda anulada (la oficina la ve así). No se puede deshacer desde el teléfono.`,
      [
        { text: 'Volver', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: () => eliminar.mutate(nota.id) },
      ],
    )
  }

  /**
   * Volver a pedir autorización de una nota de retiro rechazada (#2): tras
   * corregir lo que la oficina objetó, el vendedor la vuelve a mandar a autorizar
   * (queda 'esperando' de nuevo y le llega el aviso a quien autoriza).
   */
  const volverAPedir = useMutation({
    mutationFn: (id: string) => pedirAutorizacionRetiro([id]),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['notas-pendientes'] })
      Alert.alert('Enviado a autorizar', 'Le avisamos de nuevo a la oficina. Queda esperando la firma.')
    },
    onError: (e: Error) => Alert.alert('No se pudo pedir la autorización', e.message),
  })

  const confirmar = useMutation({
    mutationFn: (ids: string[]) => marcarImpresas(ids),
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ['notas-pendientes'] })
      Alert.alert('Listo', 'Las notas quedaron como impresas.')
    },
    onError: (e: Error) =>
      Alert.alert(
        'No pudimos marcarlas',
        `${e.message}\n\nEl papel salió igual. Siguen figurando como pendientes: volvé a imprimirlas cuando tengas señal, o avisá a la oficina.`,
      ),
  })

  // Los genéricos van explícitos porque `onError` vuelve a llamar a
  // `imprimir` —el reintento— y TypeScript no puede inferir un tipo que se
  // referencia a sí mismo mientras lo está construyendo.
  const imprimir = useMutation<
    ResultadoImpresion & { ids: string[]; selladoFallo: boolean },
    Error,
    void
  >({
    mutationFn: async () => {
      // Los ids se congelan ACÁ, antes de imprimir: entre el envío y el refresco
      // de la lista el vendedor puede haber tocado la selección.
      const ids = objetivo.map((n) => n.id)
      const resultado = await imprimirNotas({
        notaIds: ids,
        incluirRolDeVisita: conRolDeVisita && puedeImprimirRoles,
        incluirCobros: conCobros,
      })
      // El sellado es un UPDATE por internet que puede fallar aunque el papel
      // (IPP, red local) ya haya salido. Si falla NO se trata como error de
      // impresión —el "Reintentar" del onError volvería a sacar el papel—: se
      // marca `selladoFallo` y el onSuccess ofrece sellar sin reimprimir.
      let selladoFallo = false
      if (resultado.confirmado) {
        try {
          await marcarImpresas(ids)
        } catch {
          selladoFallo = true
        }
      }
      return { ...resultado, ids, selladoFallo }
    },
    onSuccess: (r) => {
      void cliente.invalidateQueries({ queryKey: ['notas-pendientes'] })
      // El papel salió pero no se pudo sellar: se avisa y se ofrece sellar sin
      // volver a imprimir (la mutación `confirmar` sólo marca, no saca papel).
      if (r.selladoFallo) {
        Alert.alert(
          'El papel salió',
          'Salió el papel, pero no pudimos marcarlas como impresas (parece falta de señal). Siguen en pendientes.',
          [
            { text: 'Marcar ahora', onPress: () => confirmar.mutate(r.ids) },
            { text: 'Después', style: 'cancel' },
          ],
        )
        return
      }
      // Que el rol no saliera no invalida la impresión: se cuenta, sin convertirlo en error.
      const texto = r.advertencia ? `${r.mensaje}\n\n${r.advertencia}` : r.mensaje
      Alert.alert('Enviado a la impresora', texto)
    },
    // Es la pantalla del "llego a la oficina e imprimo todo lo del día": el
    // reintento tiene que estar a un toque. Ya no hay "Elegir otra impresora"
    // (el diálogo de Android dejaba guardar PDF): la única salida es la oficina.
    onError: (e: Error) => {
      Alert.alert('No pudimos imprimir', e.message, [
        { text: 'Reintentar', onPress: () => imprimir.mutate() },
        { text: 'Cancelar', style: 'cancel' },
      ])
    },
  })

  /**
   * Mandar las notas seleccionadas (o todas las pendientes) a la COLA de la
   * oficina, en vez de imprimirlas directo por IPP.
   *
   * Es la salida para cuando el teléfono no está en el wifi de la oficina —en la
   * calle, casi siempre—: la PC de la oficina las imprime sola. No se marca nada
   * acá; cada nota se sella cuando la oficina confirma el papel, así que después
   * del envío siguen figurando como pendientes (no es un error).
   *
   * Va SÓLO la nota, igual que el botón del detalle. A propósito NO arrastra el
   * rol ni los cobros aunque sus casillas estén tildadas (ésas son para el
   * IMPRIMIR directo): mandar los cobros desde acá los cerraría —`impreso_en`—
   * sin querer, mientras el vendedor todavía los edita en la calle. El rol y los
   * cobros se mandan a la oficina desde sus propias pantallas, donde cerrarlos es
   * una decisión explícita.
   */
  const aLaOficina = useMutation<
    { nuevas: number; repetidas: number; problemas: string[] },
    Error,
    void
  >({
    mutationFn: async () => {
      // Se congela el objetivo ACÁ, como en `imprimir`: entre el toque y el
      // refresco de la lista el vendedor pudo tocar la selección.
      const notas = objetivo
      if (notas.length === 0) throw new Error('No hay notas para mandar.')

      let nuevas = 0
      let repetidas = 0
      const problemas: string[] = []
      for (const nf of notas) {
        const r = await encolarImpresion(nf.id)
        if (r.encolada) {
          nuevas++
        } else if (r.motivo === 'Esta nota ya está en la cola de la oficina.') {
          repetidas++
        } else if (r.motivo && !problemas.includes(r.motivo)) {
          // No se encoló y NO estaba en la cola: anulada por Administración, o
          // sin sesión. Se junta el motivo para avisarlo (no es una "repetida").
          problemas.push(r.motivo)
        }
      }
      return { nuevas, repetidas, problemas }
    },
    onSuccess: ({ nuevas, repetidas, problemas }) => {
      void cliente.invalidateQueries({ queryKey: ['notas-pendientes'] })
      const notaRepetidas =
        repetidas > 0
          ? ` (${repetidas} ya ${repetidas === 1 ? 'estaba pedida' : 'estaban pedidas'}.)`
          : ''
      const notaProblemas =
        problemas.length > 0 ? `\n\nNo se pudieron mandar: ${problemas.join(' ')}` : ''
      if (nuevas > 0) {
        Alert.alert(
          'Van a la oficina',
          `${nuevas} nota${nuevas === 1 ? '' : 's'} ${nuevas === 1 ? 'quedó' : 'quedaron'} en la cola. Las imprime la PC de la oficina y recién ahí quedan marcadas como impresas.${notaRepetidas}${notaProblemas}`,
        )
      } else if (problemas.length > 0) {
        Alert.alert('No se mandó ninguna', `No se pudieron mandar: ${problemas.join(' ')}${notaRepetidas}`)
      } else {
        Alert.alert('Ya estaban pedidas', 'Esas notas ya estaban en la cola de la oficina.')
      }
    },
    onError: (e: Error) =>
      Alert.alert('No pudimos mandarlas', e.message, [
        { text: 'Reintentar', onPress: () => aLaOficina.mutate() },
        { text: 'Cancelar', style: 'cancel' },
      ]),
  })

  return (
    <Pantalla>
      <Encabezado />

      <Panel contentStyle={estilos.contenido}>
        <BarraPanel alVolver={() => navigation.goBack()} />

        {/*
          El contador sólo se muestra cuando efectivamente se contaron. Si la
          consulta falló —o todavía está cargando, cuando `todas` es [] porque
          `data` no llegó—, un "0" grande al lado del título es una afirmación
          falsa sobre el trabajo del vendedor.
        */}
        <TituloPanel destacado={isLoading || error ? undefined : String(todas.length)}>
          NOTAS DE PEDIDO PENDIENTES:
        </TituloPanel>

        {isLoading ? (
          <Cargando texto="Buscando tus notas…" />
        ) : error ? (
          /*
            "No pude preguntar" no es "no hay".
            Sin señal, la pantalla decía "No tenés notas pendientes" y mostraba
            un 0: el vendedor podía tener cinco notas sin imprimir y creer que
            ya estaba. Ahora dice lo que pasó y deja reintentar.
          */
          <>
            <Aviso tono="error" titulo="No pudimos consultar tus notas">
              Revisá la conexión. Puede que tengas notas pendientes sin imprimir: esta pantalla no
              llegó a preguntarlo.
            </Aviso>
            <BotonSecundario
              titulo="Reintentar"
              alTocar={() => void refetch()}
              cargando={isRefetching}
            />
          </>
        ) : todas.length === 0 ? (
          <Vacio titulo="No tenés notas pendientes" icono="📄" />
        ) : (
          <>
            {/* Mientras no se impriman se pueden corregir enteras: cliente,
                renglones y precios. El ✎ de cada fila abre el mismo formulario
                con lo que la nota ya dice. */}
            <Aviso tono="info">
              Tocá el ✎ para corregir una nota antes de imprimirla. Una vez impresa pasa a NOTAS DE
              PEDIDO IMPRESAS y ya no se puede tocar.
            </Aviso>

            {/* Con pocas notas no hace falta; con muchas, ubicar la de un
                cliente a ojo es peor que escribir su nombre o su número. El
                `|| filtro` es para no esconder el campo si la lista bajó de 5
                con una búsqueda puesta: dejaría el filtro pegado sin nada para
                borrarlo. */}
            {todas.length > 5 || filtro ? (
              <Campo
                value={busqueda}
                onChangeText={setBusqueda}
                placeholder="Buscar por cliente o número…"
                autoCorrect={false}
              />
            ) : null}

            {filtro && visibles.length === 0 ? (
              <Aviso tono="info">Ninguna nota pendiente coincide con “{busqueda}”.</Aviso>
            ) : null}

            {visibles.map((n) => (
              <FilaNota
                key={n.id}
                nota={n}
                elegida={elegidas.has(n.id)}
                alAlternar={() => alternar(n.id)}
                alVer={() => navigation.navigate('DetalleNota', { notaId: n.id })}
                // `push` y no `navigate`: si el formulario quedara montado más
                // abajo en la pila, `navigate` volvería a ése —cargado con la
                // nota anterior— en vez de abrir el que se pidió.
                alCorregir={() => navigation.push('GenerarNota', { notaId: n.id })}
                alEliminar={() => confirmarEliminar(n)}
                // La mutación es compartida por todas las filas: el spinner va
                // sólo en la que se está eliminando.
                eliminando={eliminar.isPending && eliminar.variables === n.id}
                alVolverAPedir={() => volverAPedir.mutate(n.id)}
                pidiendoAutorizacion={volverAPedir.isPending && volverAPedir.variables === n.id}
              />
            ))}

            {seleccionadas.length > 0 ? (
              <Aviso tono="info">
                {`${seleccionadas.length} nota${seleccionadas.length === 1 ? '' : 's'} seleccionada${seleccionadas.length === 1 ? '' : 's'}. Si no elegís ninguna se imprimen todas.`}
              </Aviso>
            ) : null}

            {/*
              Sale todo en un solo trabajo de impresión: las planillas de rol
              adelante y las notas atrás. Arranca TILDADA, y suma el rol de
              visita de CADA DÍA en que se hicieron las notas que se imprimen
              (no sólo el de hoy): el que imprime a la noche lo de varios días se
              lleva la planilla de cada uno.
            */}
            {puedeImprimirRoles ? (
              <Casilla
                etiqueta="SUMAR EL ROL DE VISITA DE ESOS DÍAS"
                valor={conRolDeVisita}
                alCambiar={setConRolDeVisita}
              />
            ) : null}

            {/*
              La rendición de cobranzas de esos días: la misma planilla que la
              oficina imprime del panel, pero sale del teléfono junto con las
              notas, una hoja por factura y otra por presupuesto. Arranca
              destildada (ver el estado): no se quiere con cada impresión suelta.
            */}
            <Casilla
              etiqueta="SUMAR LOS COBROS DEL DÍA"
              valor={conCobros}
              alCambiar={setConCobros}
            />

            {/* Antes de imprimir se puede mirar. Va arriba del botón de
                imprimir porque es el orden en que conviene hacerlo. */}
            <BotonSecundario
              titulo="👁  Ver antes de imprimir"
              alTocar={() => {
                if (!hayParaImprimir) return
                navigation.navigate('VistaPrevia', {
                  notaIds: objetivo.map((n) => n.id),
                  incluirRolDeVisita: conRolDeVisita && puedeImprimirRoles,
                  incluirCobros: conCobros,
                })
              }}
            />

            <BotonMenu
              titulo={'IMPRIMIR NOTAS\nDE PEDIDO'}
              subtitulo={(() => {
                if (!hayParaImprimir) return 'Ya salieron todas: tocá una para volver a imprimirla'
                const partes = [`${objetivo.length} nota${objetivo.length === 1 ? '' : 's'}`]
                if (conRolDeVisita) partes.push('el rol de visita')
                if (conCobros) partes.push('los cobros del día')
                const texto =
                  partes.length === 1
                    ? partes[0]
                    : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
                return `${texto}, a la impresora de la oficina`
              })()}
              alTocar={() => {
                if (!hayParaImprimir) return
                imprimir.mutate()
              }}
              cargando={imprimir.isPending}
            />

            {/* La salida para cuando el teléfono NO está en el wifi de la
                oficina —en la calle, casi siempre—: en vez de imprimir directo,
                las notas van a la cola y la PC de la oficina las imprime sola. Va
                sólo la nota (como el botón del detalle); el rol y los cobros se
                mandan desde sus propias pantallas. No se deshabilita: si no hay
                ninguna para mandar, guía en vez de quedar gris y mudo —como hace
                el IMPRIMIR directo con su subtítulo—. */}
            <BotonSecundario
              titulo="🖨  Mandar a imprimir a la oficina"
              cargando={aLaOficina.isPending}
              alTocar={() => {
                if (!hayParaImprimir) {
                  Alert.alert(
                    'No hay notas para mandar',
                    'Ya salieron todas. Tocá una nota de la lista para volver a mandarla a la oficina.',
                  )
                  return
                }
                aLaOficina.mutate()
              }}
            />
            <Text style={estilos.colaAyuda}>
              Manda las notas a la cola; las imprime la PC de la oficina. Sirve aunque no estés en su
              wifi; cada nota se marca como impresa cuando allá sale el papel.
            </Text>
          </>
        )}
      </Panel>
    </Pantalla>
  )
}

function FilaNota({
  nota,
  elegida,
  alAlternar,
  alVer,
  alCorregir,
  alEliminar,
  eliminando,
  alVolverAPedir,
  pidiendoAutorizacion,
}: {
  nota: NotaResumen
  elegida: boolean
  alAlternar: () => void
  alVer: () => void
  alCorregir: () => void
  alEliminar: () => void
  eliminando: boolean
  alVolverAPedir: () => void
  pidiendoAutorizacion: boolean
}) {
  const { colores } = usarTema()
  const estilos = usarEstilos()
  const sinNumero = nota.numero === null

  return (
    <View style={[estilos.fila, elegida && estilos.filaElegida]}>
      {/*
        El recuadro se ve de 36 —igual que el del componente `Casilla`— pero lo
        que se toca es el Pressable que lo envuelve, de TOQUE_MINIMO (56): el
        área táctil queda al estándar de la app sin depender del hitSlop para
        llegar al tamaño.
      */}
      <Pressable
        onPress={alAlternar}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: elegida }}
        accessibilityLabel={`Seleccionar nota ${nota.numero ?? 'pendiente'}`}
        style={estilos.casillaToque}
      >
        <View style={[estilos.casilla, elegida && estilos.casillaMarcada]}>
          {elegida ? <Text style={estilos.tilde}>✓</Text> : null}
        </View>
      </Pressable>

      <Pressable style={estilos.filaCuerpo} onPress={alVer} accessibilityRole="button">
        <Text style={[estilos.numero, sinNumero && estilos.numeroPendiente]}>
          NOTA DE PEDIDO{' '}
          {sinNumero ? '— — —' : `Nº ${numeroDeNotaImpreso(nota.numero, nota.vendedor_numero)}`}
        </Text>

        <Text style={estilos.cliente} numberOfLines={2}>
          {nota.cliente_codigo ? `${nota.cliente_codigo} · ` : ''}
          {nota.cliente_nombre}
        </Text>

        <View style={estilos.pastillas}>
          {nota.tipo_nota ? (
            <Pastilla
              texto={ETIQUETA_TIPO_NOTA[nota.tipo_nota]}
              color={nota.tipo_nota === 'factura' ? colores.azul : colores.tintaSuave}
            />
          ) : null}
          {sinNumero ? <Pastilla texto="ESPERA CÓD. CLIENTE" color={colores.ambarOscuro} /> : null}
          {/* #2: estado de la autorización del retiro. */}
          {nota.aprobacion === 'esperando' ? (
            <Pastilla texto="ESPERANDO AUTORIZACIÓN" color={colores.ambarOscuro} />
          ) : nota.aprobacion === 'aprobada' ? (
            <Pastilla texto="AUTORIZADA" color={colores.verde} />
          ) : nota.aprobacion === 'rechazada' ? (
            <Pastilla texto="RETIRO RECHAZADO" color={colores.rojo} />
          ) : null}
          {nota.total ? (
            <Text style={estilos.total}>{formatearPesos(Number(nota.total))}</Text>
          ) : null}
          <Text style={estilos.hora}>{formatearHora(nota.creado_en)}</Text>
        </View>
        {/* El motivo del rechazo, para que el vendedor sepa qué corregir antes de
            volver a pedir la autorización (o si conviene eliminar la nota). */}
        {nota.aprobacion === 'rechazada' && nota.aprobacion_motivo ? (
          <Text style={estilos.motivoRechazo}>Rechazada: {nota.aprobacion_motivo}</Text>
        ) : null}
      </Pressable>

      {/*
        Corregir (✎) y eliminar (🗑) desaparecen cuando la nota ya salió en papel.

        Puede pasar acá, en la lista de PENDIENTES: las notas que esperan el
        código de cliente se imprimen sin cambiar de estado —para no caerse de
        la cola de Administración— así que siguen figurando como pendientes.
        Ofrecerlas era mandar al vendedor a cargar cambios (o a borrar algo) que
        el servidor iba a rechazar: la nota impresa es un comprobante.
      */}
      {sePuedeCorregir(nota.estado, nota.impresa_en) ? (
        <View style={estilos.acciones}>
          {/* #2: una nota de retiro RECHAZADA se puede corregir y volver a pedir
              autorización (↻), o eliminar. El ↻ sólo aparece en las rechazadas. */}
          {nota.aprobacion === 'rechazada' ? (
            <Pressable
              onPress={alVolverAPedir}
              disabled={eliminando || pidiendoAutorizacion}
              accessibilityRole="button"
              accessibilityLabel={`Volver a pedir autorización de la nota ${nota.numero ?? 'pendiente'}`}
              style={({ pressed }) => [
                estilos.botonFila,
                pressed && estilos.botonFilaTocado,
                (eliminando || pidiendoAutorizacion) && estilos.botonFilaApagado,
              ]}
            >
              {pidiendoAutorizacion ? (
                <ActivityIndicator size="small" />
              ) : (
                <Text style={estilos.reintentarTexto}>↻</Text>
              )}
            </Pressable>
          ) : null}
          <Pressable
            onPress={alCorregir}
            disabled={eliminando}
            accessibilityRole="button"
            accessibilityLabel={`Corregir la nota ${nota.numero ?? 'pendiente'} de ${nota.cliente_nombre}`}
            style={({ pressed }) => [
              estilos.botonFila,
              pressed && estilos.botonFilaTocado,
              eliminando && estilos.botonFilaApagado,
            ]}
          >
            <Text style={estilos.corregirTexto}>✎</Text>
          </Pressable>
          {/* Para la nota duplicada o que salió mal. Pide confirmación antes de
              sacarla, así un toque al pasar no borra nada. Mientras anula se
              bloquea y muestra el spinner, para que un segundo toque no dispare
              un "ya salió" falso. */}
          <Pressable
            onPress={alEliminar}
            disabled={eliminando}
            accessibilityRole="button"
            accessibilityState={{ disabled: eliminando }}
            accessibilityLabel={`Eliminar la nota ${nota.numero ?? 'pendiente'} de ${nota.cliente_nombre}`}
            style={({ pressed }) => [
              estilos.botonFila,
              pressed && estilos.botonFilaTocado,
              eliminando && estilos.botonFilaApagado,
            ]}
          >
            {eliminando ? (
              <ActivityIndicator size="small" />
            ) : (
              <Text style={estilos.eliminarTexto}>🗑</Text>
            )}
          </Pressable>
        </View>
      ) : (
        <View style={estilos.corregirVacio}>
          <Text style={estilos.corregirVacioTexto}>ya{'\n'}salió</Text>
        </View>
      )}
    </View>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: { gap: espaciado.sm },

  colaAyuda: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaTenue,
    textAlign: 'center',
  },

  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espaciado.md,
    backgroundColor: t.colores.campoBlanco,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    padding: espaciado.md,
    minHeight: 78,
  },
  filaElegida: { backgroundColor: t.colores.panelClaro, borderColor: t.colores.rojo },

  // El área que se toca para marcar la nota: un cuadrado de TOQUE_MINIMO (56)
  // que centra el recuadro de 36. Así el toque llega al estándar de la app sin
  // depender del hitSlop, y el recuadro visible queda del tamaño del `Casilla`.
  casillaToque: {
    width: TOQUE_MINIMO,
    height: TOQUE_MINIMO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  casilla: {
    width: 36,
    height: 36,
    borderWidth: 2.5,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  casillaMarcada: { backgroundColor: t.colores.verde },
  tilde: { fontFamily: t.tipografia.familia.titulo, fontSize: 19, lineHeight: 23 },

  filaCuerpo: { flex: 1, gap: 2 },
  numero: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  // Sin código de cliente todavía no es un comprobante: se muestra apagado.
  numeroPendiente: { color: t.colores.tintaTenue },
  cliente: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  pastillas: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espaciado.xs,
    flexWrap: 'wrap',
    marginTop: 3,
  },
  motivoRechazo: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.rojo,
    marginTop: 3,
  },
  total: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tinta,
  },
  hora: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaTenue,
    marginLeft: 'auto',
  },

  /**
   * Los botones ✎ (corregir) y 🗑 (eliminar), uno ARRIBA del otro y más chicos
   * (a pedido): así la fila deja más ancho para el nombre y el número del
   * cliente y de la nota, que es lo que se busca al mirar la lista. Achicarlos no
   * hace peligroso el 🗑: ya pide confirmación antes de borrar y el ✎ sólo abre
   * el formulario.
   */
  acciones: { flexDirection: 'column', gap: espaciado.xs, alignItems: 'center' },
  botonFila: {
    width: 44,
    minHeight: 32,
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    backgroundColor: t.colores.panelClaro,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonFilaTocado: { backgroundColor: t.colores.campo },
  botonFilaApagado: { opacity: 0.5 },
  eliminarTexto: { fontSize: t.tipografia.tamano.base },
  /** El hueco del ✎ cuando la nota ya se imprimió: dice por qué no está. */
  corregirVacio: { width: 46, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  corregirVacioTexto: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaTenue,
    textAlign: 'center',
  },
  corregirTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.lg,
    color: t.colores.rojo,
  },
  reintentarTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.lg,
    color: t.colores.verdeOscuro,
  },
}))
