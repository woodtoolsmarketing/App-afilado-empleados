import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { ModoDestino, TipoServicio } from '@woodtools/compartido'

/**
 * Las partes de CONFIGURACIÓN que se abren adentro de la pantalla.
 *
 * "Reportar un problema" es la cuarta opción del mockup y no está acá: es una
 * pantalla propia, porque se llega también desde el menú de las tres rayas y
 * desde el enlace "¿No se te actualizó?".
 */
export type SeccionDeConfiguracion = 'tamano' | 'tema' | 'actualizaciones'

/** Rutas de la app y qué parámetros espera cada una. */
export type ParametrosApp = {
  Menu: undefined
  Visitas: undefined
  /** `iniciar` viene en true cuando se llega desde "INICIAR RECORRIDO". */
  Recorrido: { iniciar?: boolean } | undefined
  DestinoVisitado: { paradaId: string }
  /**
   * Proponer una corrección de la dirección/ubicación de un cliente. No pisa la
   * dirección oficial: manda un pedido que la oficina aplica desde el panel.
   */
  CorregirDireccion: {
    clienteId: string
    clienteNombre: string
    direccionId: string | null
    direccionActual: string
    lat: number | null
    lng: number | null
  }
  /** Sin `modo` muestra el selector entre cliente existente y cliente nuevo. */
  /**
   * `fecha` (ISO, "2026-08-28") agenda el destino para OTRO día en vez de para
   * hoy. Es lo que usa el calendario de envíos: la pantalla de agregar es la
   * misma —con su buscador, su alta de cliente nuevo y su ubicación en el
   * mapa—, sólo cambia en qué jornada cae.
   */
  AgregarDestino: {
    volverA?: 'Visitas' | 'Recorrido' | 'CalendarioEnvios' | 'CalendarioVisitas' | 'ClientesDelDia'
    modo?: ModoDestino
    fecha?: string
    /**
     * Con quién arranca escrito el buscador de clientes.
     *
     * Lo usa el calendario cuando ofrece "UBICARLO EN EL MAPA" sobre un cliente
     * que el plan sugiere y todavía no tiene dirección: ese cliente ya está
     * nombrado en la pantalla de la que se viene, y hacérselo tipear de nuevo
     * sería pedirle que busque lo que acaba de señalar.
     */
    buscarA?: string
    /**
     * Abrir el ubicador del mapa apenas se elige el cliente.
     *
     * Lo mandan las acciones que se llaman "UBICAR" o "UBICARLO EN EL MAPA"
     * (calendario y clientes del día). Desde que agregar sin ubicar es lo
     * normal, el ubicador arranca cerrado y debajo del botón de agregar — que
     * es lo correcto para el que viene a agregar, y exactamente lo contrario de
     * lo que vino a hacer el que tocó UBICAR. Sin esto, el botón lleva a una
     * pantalla donde lo que pidió está plegado y abajo de todo.
     */
    abrirUbicador?: boolean
  }
  /**
   * Editar un cliente PROVISORIO recién cargado, desde el recorrido. Sólo
   * mientras la ficha sigue provisoria: apenas la oficina le pone el código real
   * la base cierra la edición. `clienteId` es el provisorio a corregir.
   */
  EditarProspecto: { clienteId: string }
  /** La agenda: qué hay comprometido para los próximos días. */
  CalendarioEnvios: undefined
  /**
   * La semana completa: a quién hay que ver cada día y a qué hora.
   *
   * `fecha` (ISO) abre parado en la semana de ese día en vez de en la de hoy.
   * Lo usa el que viene de otra pantalla mirando una fecha puntual.
   */
  CalendarioVisitas: { fecha?: string } | undefined
  /** Los teléfonos de la oficina, para llamar o escribir por WhatsApp. */
  ComunicacionInterna: undefined
  /** A quién toca visitar hoy según el rol maestro, para armar el recorrido. */
  ClientesDelDia: undefined
  /**
   * La lista semanal fija del vendedor: a quién visita cada día, todas las
   * semanas. `diaSemana` (ISO, 1 lunes … 7 domingo) abre en ese día.
   */
  ListaSemanal: { diaSemana?: number } | undefined
  /** Todos los clientes ubicados sobre el mapa, agrupados, centrado en el GPS. */
  MapaClientes: undefined
  /**
   * La planilla del recorrido de hoy, para imprimir o compartir como PDF.
   *
   * `imprimirAlEntrar` manda la planilla a la impresora apenas se abre, sin
   * pedir otro toque: lo usa "IMPRIMIR ROL DE VISITA" del menú, donde el
   * vendedor ya tocó *imprimir*, no "ver el rol". Es un número y no un booleano
   * a propósito —un sello distinto en cada toque— para que volver a elegir la
   * opción vuelva a imprimir, en vez de que el primer toque deje el flag pegado
   * y los siguientes no hagan nada. Sin recorrido armado no imprime: se ve el
   * estado vacío, igual que cuando se entra a mirar.
   */
  RolDeVisita: { imprimirAlEntrar?: number } | undefined
  /**
   * Ver el rol de visita en pantalla (el HTML real que se imprime, en un
   * WebView), sin mandarlo a imprimir. "IMPRIMIR ROL DE VISITA" es otra entrada
   * del menú y queda como está; ésta es sólo para mirarlo.
   */
  VerRolDeVisita: undefined
  /** Lo que el vendedor mandó a imprimir a la oficina, con su posición en la cola. */
  MisImpresiones: undefined
  /**
   * Consulta de stock disponible, de sólo lectura: el mismo semáforo del
   * buscador de la venta (verde / amarillo / rojo) pero sin precios, con filtro
   * por herramienta y búsqueda por código o nombre. No arma ninguna nota.
   */
  StockDisponible: undefined
  // ── Administración (sólo rol admin; el menú las esconde para el resto) ──────
  /** Altas de usuarios, habilitación de teléfonos y resets de contraseña. */
  AdminUsuarios: undefined
  /** ABM de la cartera de clientes. */
  AdminClientes: undefined
  /** Auditoría de cambios de fichas de clientes, sólo lectura. */
  AdminModificaciones: undefined
  Historial: undefined
  DetalleVisita: { rolVisitaId: string; paradaId: string; fecha: string }
  /**
   * `seccion` abre directo en una de las cuatro partes.
   *
   * Es lo que necesita "BUSCAR ACTUALIZACIÓN" del menú de las tres rayas: si
   * abriera la configuración en su portada, el que la eligió tendría que
   * volver a elegirla adentro.
   */
  Configuracion: { seccion?: SeccionDeConfiguracion } | undefined
  /** Las cuentas guardadas en este teléfono, para cambiar de una a otra. */
  Cuentas: undefined
  /**
   * Contar un problema.
   *
   * `motivo` lo deja elegido de entrada: lo usa el enlace "¿No se te
   * actualizó?", donde el vendedor ya dijo cuál es el problema al tocarlo y
   * volver a preguntárselo sería no haberlo escuchado.
   *
   * `pantalla` deja asentado desde dónde se reportó, y `detalle` arranca el
   * campo de texto ya escrito con el contexto puntual (qué cliente, qué código,
   * qué estaba haciendo). Los ponen los botones "Reportar un problema" que
   * aparecen en cada pantalla, para que el vendedor no tenga que volver a
   * contar lo que la app ya sabe — p. ej. el buscador que no encontró un
   * cliente ya manda el código buscado.
   */
  ReportarProblema:
    | {
        motivo?: string
        pantalla?: string
        detalle?: string
        /**
         * La ruta DESDE la que se reporta. Con ella la pantalla de reporte
         * busca en `problemasPorPantalla` los 3 problemas específicos de esa
         * función + "Otros", en vez del desplegable genérico. Lo mandan el botón
         * del cuerpo (Panel) y el ⚠ del encabezado.
         */
        origen?: string
      }
    | undefined
  EnPreparacion: { modulo: string }

  // ── Notas de pedido (Paso 2) ──────────────────────────────────────────────
  NotasPedido: undefined
  /**
   * Al volver de "Generar nuevo cliente" llega el cliente ya creado. La
   * localidad y la provincia vienen para que la nota le asigne la zona sola,
   * igual que cuando el cliente ya existía.
   */
  GenerarNota:
    | {
        /**
         * Con esto la pantalla abre cargada con una nota que todavía no se
         * imprimió, para corregirla, en vez de empezar una nueva.
         */
        notaId?: string
        /**
         * Edición como ADMINISTRACIÓN: quien autoriza un retiro abre la nota de
         * OTRO vendedor para corregirla antes de aprobarla. Guarda por
         * `modificar_nota_pedido` (DEFINER) en vez de la corrección propia, y al
         * terminar vuelve a la pantalla de autorización. Sólo llega acá desde
         * "RETIROS PARA AUTORIZAR", que ya está gateada por `aprueba_retiros`.
         */
        modoAutorizacion?: boolean
        /**
         * Desde qué parada del rol de visita se está generando.
         *
         * Queda guardado en la nota: es lo que permite después contar en la
         * observación de la visita qué se vendió, y saber si la nota se hizo
         * en el lugar.
         */
        paradaId?: string
        /**
         * El código del cliente de la parada, para que el Paso 1 arranque con
         * ese cliente ya elegido en vez de una pantalla vacía. Se autoselecciona
         * con la misma búsqueda de siempre (trae CUIT, provincia y zona) y queda
         * cambiable con "✕ CAMBIAR" por si la nota es para otro.
         */
        clienteCodigo?: string
        /**
         * El `cliente_id` de la parada, para elegir el cliente DIRECTO por id
         * —sin depender de la búsqueda por código, que no encuentra a los
         * provisorios (clientes nuevos sin confirmar)—.
         */
        clienteId?: string
        /**
         * Dónde visitó el vendedor, cuando la parada tiene PUNTO en el mapa (la
         * dirección del lugar de entrega visitado, con localidad/provincia
         * confiables).
         *
         * La zona de la nota sale de ACÁ, no del domicilio principal del
         * cliente: un cliente puede tener lugares de entrega en zonas distintas
         * y el vendedor estuvo en uno concreto. `paradaDireccionId` ata además
         * la nota a ese lugar de entrega, con su domicilio y CP impresos. Sin
         * punto (parada sin ubicar, o con una corrección de dirección todavía
         * pendiente) NO se mandan: la nota conserva la zona del principal, que
         * es la oficial hasta que la oficina aplique el cambio. Ver `Encabezado`.
         */
        paradaDireccionId?: string
        paradaLocalidad?: string
        paradaProvincia?: string
        paradaDireccion?: string
        paradaCodigoPostal?: string
        /**
         * Servicios con los que arranca la nota, según lo que se tildó en el
         * parte (vendió → venta, retiró afilado → afilado). El vendedor puede
         * sumar o sacar los que quiera.
         */
        serviciosIniciales?: TipoServicio[]
        clienteCreadoId?: string
        clienteCreadoNombre?: string
        clienteCreadoCuit?: string
        clienteCreadoLocalidad?: string
        clienteCreadoProvincia?: string
        clienteCreadoDireccion?: string
      }
    | undefined
  NuevoCliente:
    | {
        nombreInicial?: string
        documentoInicial?: string
        /**
         * La parada de la visita desde la que se abrió la nota, si se abrió
         * desde una. El alta se la devuelve a la nota nueva: sin ella la nota
         * quedaba suelta de la visita y no ofrecía "Volver a la visita".
         */
        paradaId?: string
      }
    | undefined
  NotasPendientes: undefined
  /**
   * La rendición de cobranzas del día.
   *
   * Los parámetros llegan cuando se entra desde una nota: el formulario abre
   * con el cliente y el comprobante ya puestos, que es lo que el vendedor tiene
   * delante cuando cobra.
   */
  Cobranzas:
    | {
        notaId?: string
        clienteId?: string | null
        clienteCodigo?: string | null
        clienteNombre?: string
        tipoComprobante?: 'factura' | 'presupuesto'
      }
    | undefined
  /** Las que ya salieron en papel. Se miran y se reimprimen; no se editan. */
  NotasImpresas: undefined
  HistorialNotas: undefined
  DetalleNota: { notaId: string }
  /**
   * #2: los retiros ("se retira el día de hoy") esperando autorización, para
   * quien autoriza (hoy Ariel). Aprueba —la nota sale con su firma y va a la
   * cola de la oficina— o rechaza con un motivo. El menú la esconde para el resto
   * y la lista viene vacía igual (la RPC la gatea).
   */
  RetirosParaAprobar: { retiroId?: string } | undefined
  /**
   * #5: el cotizador (el mismo formulario de la web/PC, en un WebView). Sin
   * parámetros arranca en blanco. `rehacerId` reabre una guardada editable con la
   * fecha de hoy (guarda una nueva); `verId` reabre una tal cual y re-genera el
   * mismo PDF para compartirlo (no guarda). `clientePrefill` precarga el cliente.
   */
  Cotizacion:
    | {
        rehacerId?: string
        verId?: string
        /**
         * #5: con `verId`, `accion:'guardar'` re-genera el mismo PDF y lo GUARDA
         * en el teléfono (en vez de compartirlo). Lo usa el botón "Guardar" del
         * historial; sin esto, "Ver / enviar" comparte como siempre.
         */
        accion?: 'guardar'
        clientePrefill?: {
          clienteId?: string | null
          senores?: string
          cuit?: string
          domicilio?: string
          localidad?: string
          atsr?: string
        }
        /**
         * Módulo de Ventas: la descripción de la herramienta de la ficha, para
         * dejar escrito el primer ítem del cotizador (el vendedor le pone precio).
         */
        herramientaPrefill?: string
        /**
         * Módulo de Ventas: VARIAS herramientas de una, para dejarlas escritas
         * como ítems del cotizador (cada una con su precio si viene de un
         * antecedente). Es lo que manda "Guardar y cotizar" cuando se cargaron
         * varias fichas del mismo cliente, y el historial de años anteriores.
         */
        herramientasPrefill?: { texto: string; unit?: string; moneda?: string }[]
        /**
         * Módulo de Ventas: la ficha técnica de la que sale esta cotización. Al
         * guardar, la cotización queda enganchada a la ficha (y la ficha a ella).
         */
        fichaId?: string
        /**
         * Módulo de Ventas: VARIAS fichas (cuando la cotización cubre varias
         * herramientas). Se enganchan todas; la primera es la principal.
         */
        fichaIds?: string[]
      }
    | undefined
  /** #5: el historial de cotizaciones, con filtro por cliente y herramienta. */
  HistorialCotizaciones: undefined
  /** Módulo de Ventas (vendedor interno): cargar la ficha técnica de una herramienta. */
  CargarDatosTecnicos: undefined
  /** Módulo de Ventas: las fichas cargadas (propias y del compañero) con su cotización. */
  ReporteTecnicoVentas: undefined
  /** Lo que va a salir en papel, antes de mandarlo a la impresora. */
  VistaPrevia: {
    notaIds: string[]
    incluirRolDeVisita?: boolean
    /** Suma adelante la rendición de cobranzas de esos días (una por comprobante). */
    incluirCobros?: boolean
    /**
     * Si la nota se generó desde una visita, la parada de la que salió. Con
     * esto, al terminar de imprimir/guardar, la Vista Previa vuelve al
     * formulario de la visita (con lo cargado en stand by) en vez de a la lista
     * de notas.
     */
    paradaId?: string
  }
}

export type PropsPantalla<T extends keyof ParametrosApp> = NativeStackScreenProps<ParametrosApp, T>
