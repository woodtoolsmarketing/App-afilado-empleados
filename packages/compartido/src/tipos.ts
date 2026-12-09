/**
 * Tipos del dominio. Espejo de los enums y tablas de `supabase/migrations`.
 *
 * Cuando cambie el esquema, regenerá `base-de-datos.ts` con:
 *   npm run tipos
 * y ajustá acá lo que haga falta.
 */

/**
 * · vendedor       → usa la app móvil, ve sólo lo suyo
 * · supervisor     → ve a todos los vendedores en vivo, no modifica altas
 * · administracion → ve todas las notas de pedido, asigna códigos de cliente y
 *                    completa los precios que faltan. No maneja recorridos.
 * · admin          → control total
 * · tester         → igual que un vendedor, pero PUEDE sacar capturas de pantalla
 *                    (no se le pone el bloqueo) y figura como "Vendedor (tester)".
 *                    Es para probar la app del vendedor viéndola por dentro.
 * · panol          → el pañolero: ve y carga el stock de herramientas desde el
 *                    panel, y nada más. No hereda los poderes de administración.
 */
export type RolUsuario =
  | 'vendedor'
  | 'supervisor'
  | 'administracion'
  | 'admin'
  | 'tester'
  /**
   * Vendedor de adentro (inside sales): carga fichas técnicas de herramientas y
   * las cotiza. No hace recorrido ni visitas. Entra al panel (PC, con AutoCAD) y
   * a la app. Los 2 internos comparten el código de vendedor '0'.
   */
  | 'vendedor_interno'
  | 'panol'

export const ETIQUETA_ROL: Record<RolUsuario, string> = {
  vendedor: 'Vendedor',
  supervisor: 'Supervisor',
  administracion: 'Administración',
  admin: 'Administrador',
  tester: 'Vendedor (tester)',
  vendedor_interno: 'Vendedor interno',
  panol: 'Pañol',
}

/**
 * Los roles que ven y hacen lo mismo que un VENDEDOR. El tester es un vendedor a
 * todos los efectos (menú, permisos, no entra al panel) salvo que puede sacar
 * capturas. Se usa este predicado en los pocos chequeos `=== 'vendedor'` a mano,
 * para no olvidarse del tester; la visibilidad del menú sale sola de `rolPuedeVer`.
 */
export const esComoVendedor = (rol: RolUsuario | null | undefined): boolean =>
  rol === 'vendedor' || rol === 'tester'

/**
 * Roles que imprimen con su código de vendedor, así que lo necesitan al aprobar:
 * el vendedor, el tester y el vendedor interno (los 2 internos comparten el '0').
 * El vendedor interno NO es `esComoVendedor` (no hace recorrido ni entra como
 * vendedor al panel), pero sí lleva código.
 */
export const necesitaCodigo = (rol: RolUsuario | null | undefined): boolean =>
  rol === 'vendedor' || rol === 'tester' || rol === 'vendedor_interno'

/** Los roles que se pueden tildar en la matriz de permisos. admin NO va: ve todo siempre. */
export const ROLES_CONFIGURABLES: RolUsuario[] = [
  'vendedor',
  'supervisor',
  'administracion',
  'vendedor_interno',
]

// ─────────────────────────────────────────────────────────────────────────────
// Permisos por rol (qué opciones de la app ve cada rol)
//
// Un apartado del panel deja al administrador habilitar o esconder cada opción
// del menú por rol, igual que "Cobranzas del día". La app lee este catálogo y
// esconde lo que el rol no tenga habilitado. admin SIEMPRE ve todo —no se puede
// autobloquear—, y una clave ausente del catálogo se considera visible para
// todos, así una opción nueva no queda escondida hasta configurarla.
// ─────────────────────────────────────────────────────────────────────────────

/** Las opciones de la app que se pueden limitar por rol. */
export type ClaveFuncion =
  | 'visitas'
  | 'notas_pedido'
  | 'calendario'
  | 'lista_semanal'
  | 'mapa_recorrido'
  | 'mapa_clientes'
  | 'clientes_hoy'
  | 'proximas_visitas'
  | 'cobranzas'
  | 'comunicacion_interna'
  // Módulo de Ventas (vendedor interno)
  | 'ventas_datos_tecnicos'
  | 'ventas_reporte_tecnico'
  | 'ventas_cotizacion'

/** Una fila del catálogo de funciones (lo que configura el panel y lee la app). */
export interface Funcion {
  clave: string
  etiqueta: string
  descripcion: string | null
  orden: number
  /** Los roles (además de admin) que ven esta opción. */
  roles_habilitados: RolUsuario[]
  /** 'app' = opción de la app móvil; 'panel' = sección del panel de escritorio. */
  ambito?: 'app' | 'panel'
}

/**
 * Las secciones del PANEL de escritorio que se pueden limitar por rol.
 *
 * El Tablero (landing de todos) y Permisos (sólo admin) quedan afuera a
 * propósito: no se configuran. admin ve todo el panel siempre; vendedor no entra
 * al panel. Lo configurable aplica a administración y supervisor.
 */
export type ClaveFuncionPanel =
  | 'panel_mapa_en_vivo'
  | 'panel_mapa_clientes'
  | 'panel_notas_pedido'
  | 'panel_cola_impresion'
  | 'panel_roles_visita'
  | 'panel_rol_maestro'
  | 'panel_clientes'
  | 'panel_clientes_a_confirmar'
  | 'panel_modificaciones'
  | 'panel_cambios_direccion'
  | 'panel_usuarios'
  | 'panel_articulos_confirmar'
  | 'panel_problemas'
  | 'panel_actualizaciones'
  | 'panel_cobranzas'
  | 'panel_lugares_entrega_cargar'
  | 'panel_stock'
  | 'panel_recibos_internos'
  // Módulo de Ventas (vendedor interno)
  | 'panel_ventas_datos_tecnicos'
  | 'panel_ventas_reporte_tecnico'
  | 'panel_ventas_cotizaciones'

/**
 * El catálogo canónico: la lista de opciones limitables, su etiqueta para el
 * panel, y a quién se le muestran POR DEFECTO. Es la fuente de la semilla de la
 * base (ver la migración) y el respaldo de la app mientras no llegó la config.
 *
 * Por defecto todo se ve para los tres roles; Cobranzas y Mapa arrancan
 * admin-only (roles_habilitados vacío), que es lo pedido.
 */
export const CATALOGO_FUNCIONES: Funcion[] = [
  { clave: 'visitas', etiqueta: 'Visitas', descripcion: 'Los destinos del día y el recorrido', orden: 10, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'notas_pedido', etiqueta: 'Notas de pedido', descripcion: 'Crear, imprimir y ver notas de pedido', orden: 20, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'calendario', etiqueta: 'Calendario de visitas', descripcion: 'La semana entera, a quién ver cada día', orden: 30, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'lista_semanal', etiqueta: 'Lista semanal', descripcion: 'A quién visita cada día, fijo', orden: 40, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'mapa_recorrido', etiqueta: 'Mapa de visitas', descripcion: 'El recorrido de hoy sobre el mapa', orden: 50, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'mapa_clientes', etiqueta: 'Mapa (todos los clientes)', descripcion: 'Todos los clientes ubicados, con buscador', orden: 60, roles_habilitados: [] },
  { clave: 'clientes_hoy', etiqueta: 'Clientes de hoy', descripcion: 'A quién toca visitar, para armar el recorrido', orden: 70, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'proximas_visitas', etiqueta: 'Próximas visitas', descripcion: 'Lo agendado para los próximos días', orden: 80, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  { clave: 'cobranzas', etiqueta: 'Cobranzas del día', descripcion: 'Lo cobrado hoy y la planilla para rendir', orden: 90, roles_habilitados: [] },
  { clave: 'comunicacion_interna', etiqueta: 'Comunicación interna', descripcion: 'Los teléfonos de la oficina', orden: 100, roles_habilitados: ['vendedor', 'supervisor', 'administracion'] },
  // Módulo de Ventas: sólo lo ve el vendedor interno (admin ve todo igual). El
  // respaldo arranca VACÍO a propósito —admin-only en frío—, así un vendedor de
  // campo no ve estas opciones ni por un instante mientras no llegó la config;
  // la base (migración 20261201130300) las habilita para 'vendedor_interno'.
  { clave: 'ventas_datos_tecnicos', etiqueta: 'Cargar datos técnicos', descripcion: 'Cargar la ficha técnica de una herramienta', orden: 110, roles_habilitados: [] },
  { clave: 'ventas_reporte_tecnico', etiqueta: 'Reporte técnico', descripcion: 'Ver las fichas técnicas cargadas y su cotización', orden: 120, roles_habilitados: [] },
  { clave: 'ventas_cotizacion', etiqueta: 'Cotización', descripcion: 'Realizar cotizaciones y ver el historial', orden: 130, roles_habilitados: [] },
]

/** Las claves que arrancan admin-only: el respaldo de la app en el arranque en frío. */
export const FUNCIONES_SOLO_ADMIN_POR_DEFECTO: ClaveFuncion[] = CATALOGO_FUNCIONES.filter(
  (f) => f.roles_habilitados.length === 0,
).map((f) => f.clave as ClaveFuncion)

/**
 * ¿El rol puede ver esta opción, según el catálogo cargado?
 *
 * admin ve todo. Una clave que no está en el catálogo se considera visible para
 * todos. Si `catalogo` es null (todavía no llegó del servidor), se cae al
 * respaldo: admin-only para las que arrancan así, visibles para el resto.
 */
export function rolPuedeVer(
  clave: ClaveFuncion,
  rol: RolUsuario,
  catalogo: Map<ClaveFuncion, RolUsuario[]> | null,
): boolean {
  // El tester ve exactamente lo mismo que un vendedor: se lo trata como tal acá,
  // así hereda todo el menú/permisos sin tocar la matriz ni la base.
  if (rol === 'tester') rol = 'vendedor'
  if (rol === 'admin') return true
  if (!catalogo) return !FUNCIONES_SOLO_ADMIN_POR_DEFECTO.includes(clave)
  const roles = catalogo.get(clave)
  if (!roles) return true
  return roles.includes(rol)
}

export type EstadoUsuario =
  | 'pendiente'
  | 'aprobado'
  | 'rechazado'
  | 'suspendido'
  | 'baja'

export type EstadoRolVisita = 'planificado' | 'en_curso' | 'finalizado' | 'cancelado'

export type PrioridadParada = 'alta' | 'media' | 'baja'

export type EstadoParada =
  | 'pendiente'
  | 'en_camino'
  | 'visitada'
  | 'no_visitada'
  | 'omitida'

export type OrigenParada = 'planificada' | 'agregada_en_ruta'

export type MotivoNoVisita = 'cliente_ausente' | 'direccion_erronea' | 'visitar_mas_tarde'

export type OrigenObservacion = 'texto' | 'voz'

// ─────────────────────────────────────────────────────────────────────────────
// Notas de pedido (Paso 2)
// ─────────────────────────────────────────────────────────────────────────────

export type TipoServicio =
  | 'venta'
  | 'afilado'
  | 'reparacion'
  | 'rectificado'
  | 'hermanado'
  | 'rebaje'
  | 'reclamo'
  /**
   * Mecanizado del agujero: achicar (buje) o agrandar el diámetro interior.
   * Sólo sierras y fresas. Ver `packages/compartido/src/mecanizado.ts`.
   */
  | 'mecanizado'

/** El tipo define si la nota impresa lleva el logo: FACTURA sí, PRESUPUESTO no. */
export type TipoNotaPedido = 'factura' | 'presupuesto'

export type EstadoNotaPedido =
  /** Cargada para un cliente que todavía no existe: sin número definitivo. */
  | 'pendiente_cliente'
  | 'pendiente'
  | 'impresa'
  | 'entregada'
  | 'anulada'

export const ETIQUETA_TIPO_SERVICIO: Record<TipoServicio, string> = {
  venta: 'VENTA',
  afilado: 'AFILADO',
  reparacion: 'REPARACIÓN',
  rectificado: 'RECTIFICADO',
  hermanado: 'HERMANADO',
  rebaje: 'REBAJE',
  reclamo: 'RECLAMO',
  mecanizado: 'MECANIZADO',
}

export const ETIQUETA_TIPO_NOTA: Record<TipoNotaPedido, string> = {
  factura: 'FACTURA',
  presupuesto: 'PRESUPUESTO',
}

export const ETIQUETA_ESTADO_NOTA: Record<EstadoNotaPedido, string> = {
  pendiente_cliente: 'Esperando código de cliente',
  pendiente: 'Pendiente',
  impresa: 'Impresa',
  entregada: 'Entregada',
  anulada: 'Anulada',
}

// ─────────────────────────────────────────────────────────────────────────────
// Etiquetas legibles — se usan en la UI para no repetir strings sueltos
// ─────────────────────────────────────────────────────────────────────────────

export const ETIQUETA_MOTIVO_NO_VISITA: Record<MotivoNoVisita, string> = {
  cliente_ausente: 'El cliente no estaba',
  direccion_erronea: 'Dirección errónea',
  // El único que no cierra la parada: la devuelve a la cola con su hora.
  visitar_mas_tarde: 'Visitar más tarde',
}

export const ETIQUETA_PRIORIDAD: Record<PrioridadParada, string> = {
  alta: 'ALTA',
  media: 'MEDIA',
  baja: 'BAJA',
}

export const DESCRIPCION_PRIORIDAD: Record<PrioridadParada, string> = {
  alta: 'Se visita a continuación, sin importar la distancia',
  media: 'Se intercala unos destinos más adelante',
  baja: 'Se acomoda por cercanía junto al resto',
}

export const ETIQUETA_ESTADO_PARADA: Record<EstadoParada, string> = {
  pendiente: 'Pendiente',
  en_camino: 'En camino',
  visitada: 'Visitada',
  no_visitada: 'No visitada',
  omitida: 'Sin visitar',
}

export const ETIQUETA_ESTADO_USUARIO: Record<EstadoUsuario, string> = {
  pendiente: 'Esperando aprobación',
  aprobado: 'Habilitado',
  rechazado: 'Rechazado',
  suspendido: 'Suspendido',
  baja: 'Dado de baja',
}

// ─────────────────────────────────────────────────────────────────────────────
// Entidades
// ─────────────────────────────────────────────────────────────────────────────

export interface Perfil {
  id: string
  rol: RolUsuario
  estado: EstadoUsuario
  nombre_completo: string
  codigo_vendedor: string | null
  email: string
  /**
   * Nombre corto de ingreso ("asosa"). Sirve para entrar igual que el correo:
   * la base traduce uno en el otro antes de autenticar.
   */
  usuario: string | null
  /**
   * Códigos de zona de venta que cubre. Con esto la nota de pedido completa
   * sola el número de vendedor cuando quien la carga no tiene uno propio.
   */
  zonas: string[]
  /**
   * La cuenta se creó con una contraseña provisoria que vio un administrador.
   * La app obliga a cambiarla antes de dejar entrar: una contraseña que
   * conocen dos personas no identifica a ninguna.
   */
  debe_cambiar_contrasena: boolean
  /**
   * Si el vendedor puede imprimir el rol de visita desde la app. Lo decide la
   * oficina desde el panel. No aplica a admin/supervisor: ellos imprimen siempre.
   */
  imprime_roles: boolean
  /**
   * Si el vendedor puede imprimir la rendición de cobranzas del día desde la app
   * (directo a la impresora de la oficina, como el rol). Lo decide la oficina
   * desde el panel. Arranca APAGADO (opt-in): hoy el teléfono sólo MANDA la
   * rendición a la cola; esto habilita el botón para imprimirla él mismo. No
   * aplica a admin/supervisor: ellos imprimen siempre.
   */
  imprime_cobranzas: boolean
  /**
   * Si este perfil puede AUTORIZAR los retiros ("se retira el día de hoy", #2):
   * cuando un vendedor marca una nota para retiro, le llega para aprobarla o
   * rechazarla, y al aprobar la nota sale con su firma. Hoy sólo lo tiene Ariel.
   */
  aprueba_retiros: boolean
  /**
   * Firma manuscrita del aprobador, como data URI (PNG, idealmente con fondo
   * transparente). La carga cada aprobador desde el panel /retiros. El sello de
   * autorización de la nota (#2) estampa la firma del perfil que aprobó; si es
   * null, cae a la firma embebida por defecto (FIRMA_ARIEL_SOSA).
   */
  firma?: string | null
  /**
   * Si en el panel puede ver DÓNDE se emitió cada nota y desde dónde se registró
   * cada visita (el comando `regedit` de la consola). Permiso por usuario,
   * separado del rol: muestra la ubicación GPS del vendedor, así que no lo tiene
   * cualquiera. A quien no lo tenga, el comando ni se le reconoce.
   */
  ve_ubicacion_de_notas: boolean
  /**
   * Si ve el reporte / mapa de calor de tiempos de uso de TODA la flota. Permiso
   * por usuario (no por rol: hay varios admins y esto lo ven sólo dos personas,
   * Admin Master y Ariel Sosa #12). Se administra desde el panel (Usuarios). La
   * MEDICIÓN de tiempos corre para todos; este flag sólo abre el REPORTE.
   */
  ve_reporte_tiempos: boolean
  /**
   * Si en el panel ve el área de retiros (#2) en SÓLO LECTURA: los pendientes
   * "a autorizar" y el historial de autorizados, sin poder aprobar/rechazar ni
   * firmar. Permiso por usuario (no por rol: hay varios admins y esto lo ven
   * sólo algunos; admin "ve todo" en el catálogo de funciones, así que por rol
   * no se podría distinguir a estos admins de los demás). Quien autoriza retiros
   * (`aprueba_retiros`) ve todo igual, con las acciones.
   */
  ve_retiros: boolean
  telefono: string | null
  foto_url: string | null
  origen_lat: number | null
  origen_lng: number | null
  origen_descripcion: string | null
  aprobado_por: string | null
  aprobado_en: string | null
  motivo_rechazo: string | null
  ultimo_acceso_en: string | null
  creado_en: string
  actualizado_en: string
}

export interface Dispositivo {
  id: string
  perfil_id: string
  instalacion_id: string
  fabricante: string | null
  modelo: string | null
  version_so: string | null
  version_app: string | null
  autorizado: boolean
  autorizado_por: string | null
  autorizado_en: string | null
  push_token: string | null
  ultimo_visto_en: string | null
  creado_en: string
}

/**
 * Condición del cliente frente al IVA. Decide cómo se factura.
 *
 * Se guarda la clave (no la etiqueta) en `clientes.condicion_iva`; para mostrarla
 * usar `etiquetaCondicionIva`. Null en el padrón viejo (importado del Gestión).
 */
export type CondicionIva =
  | 'responsable_inscripto'
  | 'monotributo'
  | 'exento'
  | 'consumidor_final'

export const CONDICIONES_IVA: { valor: CondicionIva; etiqueta: string }[] = [
  { valor: 'responsable_inscripto', etiqueta: 'Responsable Inscripto' },
  { valor: 'monotributo', etiqueta: 'Monotributo' },
  { valor: 'exento', etiqueta: 'Exento' },
  { valor: 'consumidor_final', etiqueta: 'Consumidor Final' },
]

/** Etiqueta legible de una condición frente al IVA (o '—' si no está cargada). */
export function etiquetaCondicionIva(valor: string | null | undefined): string {
  return CONDICIONES_IVA.find((c) => c.valor === valor)?.etiqueta ?? '—'
}

export interface Cliente {
  id: string
  codigo: string
  razon_social: string
  nombre_fantasia: string | null
  cuit: string | null
  /** DNI cuando el cliente no tiene CUIT (el CUIT vive en `cuit`). */
  documento: string | null
  telefono: string | null
  email: string | null
  contacto_nombre: string | null
  /** Condición frente al IVA; null en el padrón viejo. */
  condicion_iva: CondicionIva | null
  /** Domicilio fiscal (texto, para la factura). La dirección de entrega va en `direcciones`. */
  direccion_fiscal: string | null
  vendedor_id: string | null
  activo: boolean
  /**
   * Cliente creado por un vendedor durante el recorrido: tiene un código
   * automático `P-000123` y le faltan los datos fiscales. La oficina lo
   * completa desde el panel.
   */
  provisorio: boolean
  /**
   * Habilitado para operar en la app móvil (vendedores). Lo pone el import del
   * listado de habilitados del Gestión, la confirmación de un provisorio, o el
   * toggle del panel. La oficina (admin/supervisor/administración) ve a todos
   * igual; este flag sólo filtra lo que ve el vendedor.
   */
  habilitado: boolean
  notas: string | null

  /**
   * El domicilio tal como vino del listado del Gestión: texto, sin geocodificar.
   *
   * No es lo mismo que `Direccion`. Esta tabla exige lat/lng porque alimenta el
   * mapa y el optimizador de ruta; el listado no trae coordenadas, así que su
   * domicilio se guarda acá, en la ficha del cliente. Cuando alguien lo ubica
   * en el mapa se crea la fila en `direcciones` y esa pasa a mandar.
   */
  direccion: string | null
  localidad: string | null
  codigo_postal: string | null

  creado_en: string
  actualizado_en: string
}

export interface Direccion {
  id: string
  cliente_id: string | null
  etiqueta: string
  direccion_formateada: string
  calle: string | null
  numero: string | null
  piso: string | null
  depto: string | null
  localidad: string | null
  provincia: string | null
  pais: string
  codigo_postal: string | null
  lat: number
  lng: number
  google_place_id: string | null
  verificada: boolean
  principal: boolean
  observaciones: string | null
}

export interface RolVisita {
  id: string
  vendedor_id: string
  fecha: string
  estado: EstadoRolVisita
  iniciado_en: string | null
  finalizado_en: string | null
  origen_lat: number | null
  origen_lng: number | null
  distancia_total_m: number | null
  duracion_total_seg: number | null
  polilinea: string | null
  optimizado_en: string | null
  observaciones_jornada: string | null
}

export interface Parada {
  id: string
  rol_visita_id: string
  cliente_id: string | null
  /** `null` = parada SIN UBICAR (ver `ParadaCompleta.direccion`). */
  direccion_id: string | null
  orden: number
  prioridad: PrioridadParada
  origen: OrigenParada
  estado: EstadoParada
  hora_estimada: string | null
  distancia_desde_anterior_m: number | null
  duracion_desde_anterior_seg: number | null
  llegada_en: string | null
  salida_en: string | null
  razon_social_snapshot: string | null
  direccion_snapshot: string | null
}

/** Parada con el cliente y la dirección ya resueltos: lo que consume la UI. */
export interface ParadaCompleta extends Parada {
  cliente: Pick<Cliente, 'id' | 'codigo' | 'razon_social' | 'contacto_nombre' | 'telefono'> | null
  /**
   * `null` = parada SIN UBICAR: entró al recorrido sin punto en el mapa.
   *
   * El vendedor puede agregar un cliente que sabe dónde queda sin frenarse a
   * buscarlo en el mapa, y guardar la ubicación recién cuando llega. Mientras
   * tanto lo que hay para mostrar es `direccion_snapshot`, el domicilio de texto
   * que vino del sistema de gestión.
   *
   * Que sea nullable acá es a propósito: obliga a que cada pantalla decida qué
   * hace sin coordenadas en vez de romperse en tiempo de ejecución. Lo que NO es
   * nullable es `Direccion.lat/lng`: si hay dirección, hay punto.
   */
  direccion: Direccion | null
  visita: Visita | null
}

/**
 * Una parada que SÍ tiene punto en el mapa.
 *
 * Existe para que filtrar por "las que están ubicadas" además ESTRECHE el tipo.
 * Sin esto, `paradas.filter((p) => p.direccion)` devuelve `ParadaCompleta[]` y
 * TypeScript sigue exigiendo un `!` en cada `p.direccion.lat` de ahí para
 * abajo — que es justo el `!` que después miente cuando alguien cambia el
 * filtro. Usar `filter(estaUbicada)` deja el dato y el tipo diciendo lo mismo.
 */
export type ParadaUbicada = ParadaCompleta & { direccion: Direccion }

/** Filtro que estrecha: `paradas.filter(estaUbicada)` da `ParadaUbicada[]`. */
export function estaUbicada(parada: ParadaCompleta): parada is ParadaUbicada {
  return parada.direccion !== null
}

export interface Visita {
  id: string
  parada_id: string
  rol_visita_id: string
  vendedor_id: string
  cliente_id: string | null
  visitado: boolean
  vendio: boolean
  cobro: boolean
  retiro_afilado: boolean
  entrego: boolean
  /** "No tenía nada el cliente": se lo visitó, pero no hubo trabajo ni pedido. */
  sin_pedido: boolean
  /** "Otras": se lo visitó y pasó otra cosa, escrita a mano en otras_detalle. */
  otras: boolean
  otras_detalle: string | null
  /** "Cotizó": se lo visitó y se le pasó un precio, aunque no terminara en nota. */
  cotizo: boolean
  motivo_no_visita: MotivoNoVisita | null
  contacto_nombre: string | null
  observacion: string
  observacion_origen: OrigenObservacion
  observacion_audio_url: string | null
  lat: number | null
  lng: number | null
  precision_m: number | null
  desvio_m: number | null
  registrado_en: string
  /**
   * Cuándo se escribió el parte por última vez. A diferencia de `registrado_en`
   * (que queda fijo en el primer guardado), el UPDATE de "visitar más tarde" sí
   * lo mueve, así que es el momento real en que se (re)generó la observación.
   */
  actualizado_en: string
}

export interface PosicionActual {
  vendedor_id: string
  rol_visita_id: string | null
  lat: number
  lng: number
  precision_m: number | null
  velocidad_mps: number | null
  rumbo: number | null
  bateria_pct: number | null
  /** El vendedor tiene un recorrido en curso (distinto de sólo estar en jornada). */
  en_recorrido: boolean
  /** Se lo está rastreando ahora (recorrido o jornada). Es lo que el panel muestra. */
  activo: boolean
  actualizado_en: string
}

export interface ResumenJornada {
  rol_visita_id: string
  vendedor_id: string
  fecha: string
  estado: EstadoRolVisita
  iniciado_en: string | null
  finalizado_en: string | null
  /** Distancia/duración del ESTIMADO de la ruta optimizada (plan). */
  distancia_total_m: number | null
  duracion_total_seg: number | null
  total_paradas: number
  pendientes: number
  en_camino: number
  visitadas: number
  no_visitadas: number
  omitidas: number
  con_venta: number
  con_cobro: number
  con_retiro_afilado: number
  con_entrega: number
  /**
   * Distancia/duración REAL recorrida, de los puntos GPS, dentro de la franja
   * 8-19h local (filtrando saltos de GPS y huecos de señal). `null` si todavía
   * no hay puntos. Es lo que el vendedor anduvo de verdad; el panel lo muestra
   * en "RECORRIDO" en vez del estimado, que se dispara con un cliente lejísimo.
   */
  distancia_real_m: number | null
  duracion_real_seg: number | null
}

// ─────────────────────────────────────────────────────────────────────────────
// Formularios
// ─────────────────────────────────────────────────────────────────────────────

/** Formulario "¿DESTINO VISITADO?" */
export interface FormularioVisita {
  visitado: boolean | null
  vendio: boolean
  cobro: boolean
  retiro_afilado: boolean
  entrego: boolean
  /** "No tenía nada el cliente": se lo visitó, pero no hubo trabajo ni pedido. */
  sin_pedido: boolean
  /** "Otras": habilita el detalle escrito a mano. */
  otras: boolean
  /** Lo que se escribe cuando se marca "Otras". Vacío mientras no esté marcada. */
  otras_detalle: string
  motivo_no_visita: MotivoNoVisita | null
  /**
   * A qué hora vuelve, en formato "HH:MM". Sólo con motivo "visitar más tarde".
   *
   * Se guarda como hora y no como fecha completa porque siempre es hoy: es el
   * mismo recorrido, más tarde. La fecha la pone la app al mandarlo.
   */
  volver_a_las: string
  contacto_nombre: string
  observacion: string
  observacion_origen: OrigenObservacion
}

export const FORMULARIO_VISITA_VACIO: FormularioVisita = {
  visitado: null,
  vendio: false,
  cobro: false,
  retiro_afilado: false,
  entrego: false,
  sin_pedido: false,
  otras: false,
  otras_detalle: '',
  motivo_no_visita: null,
  volver_a_las: '',
  contacto_nombre: '',
  observacion: '',
  observacion_origen: 'texto',
}

/**
 * "AGREGAR NUEVO DESTINO" tiene tres caminos, y piden datos distintos:
 *  · cliente existente → se lo busca y la dirección viene sola de su ficha
 *  · cliente nuevo     → hay que cargar nombre y dirección a mano
 *  · importar          → se eligen clientes de un recorrido de otro día y
 *                        vuelven como paradas nuevas al recorrido de hoy
 */
export type ModoDestino = 'existente' | 'nuevo' | 'importar'

/**
 * Un cliente tal como lo devuelve el buscador, con su dirección principal.
 *
 * Trae código, razón social y CUIT juntos porque el encabezado de la nota de
 * pedido busca por cualquiera de los tres y completa los otros dos.
 */
export interface ClienteBuscado {
  cliente_id: string
  codigo: string
  razon_social: string
  nombre_fantasia: string | null
  cuit: string | null
  contacto_nombre: string | null
  telefono: string | null
  email: string | null
  provisorio: boolean
  vendedor_id: string | null
  direccion_id: string | null
  direccion: string | null
  codigo_postal: string | null
  lat: number | null
  lng: number | null
  /** De la dirección principal. Con esto la nota le asigna la zona sola. */
  localidad: string | null
  provincia: string | null
  /**
   * El código de zona que el Gestión le puso al cliente (`clientes.zona`). Es la
   * fuente de verdad: cuando está, la nota la usa en vez de deducir por la
   * localidad. Null si el cliente no la tiene (ahí la app deduce de la dirección).
   */
  zona: string | null
}

/**
 * Una de las direcciones de un cliente, para elegir a qué sucursal se va.
 *
 * Un cliente puede tener la principal más varios lugares de entrega (se cargan
 * desde el panel). Cuando tiene más de una, el vendedor elige a cuál apunta la
 * parada del recorrido y la nota de pedido. La búsqueda de clientes sólo
 * devuelve la principal; las demás se traen aparte (`direccionesDeCliente`).
 */
export interface SucursalCliente {
  /** id de la fila en `direcciones`. */
  id: string
  etiqueta: string
  direccion_formateada: string
  codigo_postal: string | null
  lat: number
  lng: number
  localidad: string | null
  provincia: string | null
  principal: boolean
}

/** Formulario "AGREGAR NUEVO DESTINO → Cliente existente" */
export interface FormularioDestinoExistente {
  /** Lo que el vendedor tipeó en el campo "Código". */
  codigo: string
  /** Lo que tipeó en "Razón social". Al elegir uno, se completa el otro. */
  razon_social: string
  /** Se llena recién al elegir un cliente de las sugerencias. */
  cliente: ClienteBuscado | null
  prioridad: PrioridadParada | null
}

export const FORMULARIO_DESTINO_EXISTENTE_VACIO: FormularioDestinoExistente = {
  codigo: '',
  razon_social: '',
  cliente: null,
  prioridad: null,
}

/** Formulario "AGREGAR NUEVO DESTINO → Cliente nuevo" */
export interface FormularioDestinoNuevo {
  razon_social: string
  direccion_formateada: string
  codigo_postal: string
  prioridad: PrioridadParada | null
  lat: number | null
  lng: number | null
  google_place_id: string | null
  localidad: string | null
  provincia: string | null
  telefono: string
  contacto_nombre: string
}

export const FORMULARIO_DESTINO_NUEVO_VACIO: FormularioDestinoNuevo = {
  razon_social: '',
  direccion_formateada: '',
  codigo_postal: '',
  prioridad: null,
  lat: null,
  lng: null,
  google_place_id: null,
  localidad: null,
  provincia: null,
  telefono: '',
  contacto_nombre: '',
}

/** Resultado de una validación: qué campos están mal y por qué. */
export interface ResultadoValidacion<C extends string = string> {
  valido: boolean
  errores: Partial<Record<C, string>>
}
