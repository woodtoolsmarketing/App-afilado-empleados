/**
 * Notas de pedido: formularios, catálogos y validaciones.
 *
 * Cada tipo de servicio pide datos distintos, y dentro del afilado cada
 * herramienta pide los suyos. En vez de una tabla de cuarenta columnas casi
 * siempre vacías, el renglón tiene los campos comunes tipados y los propios de
 * cada herramienta en `detalle` (jsonb en la base).
 *
 * Qué campos son obligatorios lo decide `CAMPOS_POR_HERRAMIENTA`, que es la
 * misma fuente que usa el formulario para saber qué dibujar. Así no puede pasar
 * que la pantalla muestre un campo que el validador ignora, ni al revés.
 */

import {
  aPesos,
  PRECIO_SIN_CARGO,
  resumenCaracteristicas,
  type CaracteristicasArticulo,
  type Moneda,
} from './catalogo'
import {
  ETIQUETA_TIPO_SERVICIO,
  type EstadoNotaPedido,
  type ResultadoValidacion,
  type TipoNotaPedido,
  type TipoServicio,
} from './tipos'
import { ETIQUETA_AFILADO_MECHA, pideTipoAfiladoMecha } from './afilado-mecha'
import type { AfiladoMecha, MaterialMecha } from './afilado-mecha'
import { operacionMecanizado } from './mecanizado'
import { etiquetaTipoDePieza, unaPieza } from './tipos-de-pieza'
import { CODIGO_POSTAL } from './validaciones'

// ─────────────────────────────────────────────────────────────────────────────
// Herramientas
// ─────────────────────────────────────────────────────────────────────────────

export type Herramienta =
  | 'sierra'
  | 'fresa'
  | 'cabezal'
  | 'incisor'
  | 'sierra_sin_fin'
  | 'mecha'
  | 'cuchilla'
  | 'inserto'
  | 'diamante'

export const ETIQUETA_HERRAMIENTA: Record<Herramienta, string> = {
  sierra: 'SIERRAS',
  fresa: 'FRESAS',
  cabezal: 'CABEZALES',
  incisor: 'INCISORES',
  sierra_sin_fin: 'SIERRA SIN FIN',
  mecha: 'MECHAS',
  cuchilla: 'CUCHILLAS',
  inserto: 'INSERTOS',
  diamante: 'DIAMANTE',
}

/** Singular, para los rótulos "CANTIDAD DE [HERRAMIENTA]". */
export const SINGULAR_HERRAMIENTA: Record<Herramienta, string> = {
  sierra: 'SIERRAS',
  fresa: 'FRESAS',
  cabezal: 'CABEZALES',
  incisor: 'INCISORES',
  sierra_sin_fin: 'SIERRAS',
  mecha: 'MECHAS',
  cuchilla: 'CUCHILLAS',
  inserto: 'INSERTOS',
  diamante: 'DIAMANTE',
}

/**
 * Rótulo del botón que repite el sub-formulario para cargar otra herramienta
 * igual. Sale del mockup de mechas ("SUMAR OTRA MECHA") y se extiende al resto.
 *
 * Está escrito entero en vez de armarse con un artículo y un sustantivo: son
 * siete casos fijos y resolver el género con código sólo agrega una tabla más.
 */
export const SUMAR_OTRA: Record<Herramienta, string> = {
  sierra: 'SUMAR OTRA SIERRA',
  fresa: 'SUMAR OTRA FRESA',
  cabezal: 'SUMAR OTRO CABEZAL',
  incisor: 'SUMAR OTRO INCISOR',
  sierra_sin_fin: 'SUMAR OTRA SIERRA SIN FIN',
  mecha: 'SUMAR OTRA MECHA',
  cuchilla: 'SUMAR OTRA CUCHILLA',
  inserto: 'SUMAR OTRO INSERTO',
  diamante: 'SUMAR OTRA DE DIAMANTE',
}

// ─────────────────────────────────────────────────────────────────────────────
// Sierra o incisor
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cuál de los dos discos trajeron.
 *
 * El incisor es el disco chico que va DELANTE de la sierra y marca el corte
 * para que no se astille. Son dos piezas distintas, se afilan por separado y
 * cada una va en su propio renglón —eso no cambia—, pero entran por la misma
 * puerta: el vendedor elige SIERRAS y acá adentro aclara cuál es.
 *
 * **El código de cómputo no se entera.** Los dos salen de la misma lista, por
 * ancho de corte, y ésa es la razón por la que el incisor entraba como sierra:
 * el precio daba bien igual. Lo que salía mal era la hoja. La fábrica recibía
 * dos renglones que decían los dos "S.C." y tenía que adivinar cuál de los dos
 * era el disco chico.
 *
 * Se pregunta siempre y arranca sin contestar, a propósito: poner "sierra" por
 * defecto sería volver a lo de antes, con la diferencia de que ahora la nota
 * afirmaría que alguien lo miró.
 */
export type SierraClase = 'sierra' | 'incisor'

export const ETIQUETA_SIERRA_CLASE: Record<SierraClase, string> = {
  sierra: 'SIERRA CIRCULAR',
  incisor: 'INCISOR',
}

/** Una línea que diga qué es cada uno, para no elegir por el nombre solo. */
export const QUE_ES_EL_DISCO: Record<SierraClase, string> = {
  sierra: 'El disco principal, el que hace el corte',
  incisor: 'El disco chico que va delante y marca el corte',
}

/**
 * Con qué nombre se anuncia este renglón, que no siempre es el de la
 * herramienta con la que se cargó.
 *
 * Un incisor se carga en SIERRAS —comparte la lista de precios y el ancho de
 * corte— pero en la nota tiene que decir "incisor". Es lo único que la fábrica
 * lee para saber qué disco le llegó.
 */
export function herramientaEnLaDescripcion(
  herramienta: Herramienta | null,
  sierraClase: SierraClase | null = null,
): Herramienta | null {
  if (herramienta === 'sierra' && sierraClase === 'incisor') return 'incisor'
  return herramienta
}

/**
 * Cómo se llama la herramienta en la descripción del renglón.
 *
 * Es lo que la fábrica lee para saber qué le llegó, y lo escribe siempre igual:
 * "S.C." una sierra circular, "SSF" una sierra sin fin. Se completa sola al
 * elegir la herramienta —el vendedor la puede cambiar— porque tipearlo a mano
 * en cada renglón terminaba en "sierra", "Sierra", "s.c." y "SC" para la misma
 * cosa.
 */
export const DESCRIPCION_SERVICIO: Record<Herramienta, string> = {
  sierra: 'S.C.',
  fresa: 'Fresa',
  cabezal: 'Cabezal',
  incisor: 'Incisor',
  sierra_sin_fin: 'SSF',
  mecha: 'Mecha',
  cuchilla: 'Cuchilla',
  inserto: 'Inserto',
  diamante: 'Diamante',
}

/** Lo mismo, para cuando se vende: la herramienta sale nueva. */
export const DESCRIPCION_VENTA: Record<Herramienta, string> = {
  sierra: 'SC nueva',
  fresa: 'Fresa nueva',
  cabezal: 'Cabezal nuevo',
  incisor: 'Incisor nuevo',
  sierra_sin_fin: 'SSF nueva',
  mecha: 'Mecha nueva',
  cuchilla: 'Cuchilla nueva',
  inserto: 'Inserto nuevo',
  diamante: 'Diamante nuevo',
}

/**
 * Marcas de sierra conocidas, para el desplegable de la marca.
 *
 * Freud y Shark primero —son las que más se ven, y así lo pidió la casa—, el
 * resto alfabético. El desplegable igual deja escribir una marca que no esté en
 * la lista (ver el componente de marca): esto son atajos, no la lista cerrada.
 */
export const SIERRA_MARCAS: string[] = [
  'Freud',
  'Shark',
  'AKE',
  'CMT',
  'Dimar',
  'GUHDO',
  'Kanefusa',
  'Leitz',
  'Leuco',
  'Stehle',
  'UdineTools',
]

/**
 * De qué marca es un código del catálogo, por su prefijo.
 *
 * Sirve para completar sola la marca en una VENTA, donde el código ya identifica
 * el producto (LG3D es Freud, SSK es Shark). En afilado, rectificado y reclamo la
 * marca la elige el vendedor: la trae el cliente y no hay código nuestro.
 *
 * Sólo mapea lo que se puede afirmar por el prefijo —las líneas de catálogo de
 * Freud y los códigos de Shark—; para cualquier otro devuelve null y el vendedor
 * la elige a mano, que es preferible a autocompletar una marca equivocada.
 */
export function marcaDeCodigo(codigo: string | null | undefined): string | null {
  const c = String(codigo ?? '').trim().toUpperCase()
  if (!c) return null
  if (c.startsWith('SSK')) return 'Shark'
  // Líneas de catálogo de Freud: LU, LM, LG, LI, LP, FI, LC…
  if (/^(LU|LM|LG|LI|LP|FI|LC)/.test(c)) return 'Freud'
  return null
}

/** Las descripciones a las que se les pega la marca: sólo las de sierra. */
const BASES_CON_MARCA = ['S.C.', 'Incisor', 'SC nueva', 'Incisor nuevo']

/**
 * La descripción que corresponde a esa herramienta en ese servicio.
 *
 * `sierraClase` es lo que hace que un incisor salga diciendo "Incisor" y no
 * "S.C.": es el mismo renglón de sierras, pero no es la misma pieza.
 *
 * `marca` se le pega a la descripción de la sierra —"S.C. Freud", "Incisor
 * Shark"— porque la casa quiere ver la marca en la nota. Sólo a las sierras, y
 * sólo si hay una marca cargada; el resto de las herramientas no la lleva.
 */
export function descripcionSugerida(
  herramienta: Herramienta | null,
  servicio: TipoServicio,
  sierraClase: SierraClase | null = null,
  marca: string | null = null,
): string {
  const nombra = herramientaEnLaDescripcion(herramienta, sierraClase)
  if (!nombra) return ''
  const base = servicio === 'venta' ? DESCRIPCION_VENTA[nombra] : DESCRIPCION_SERVICIO[nombra]
  const esSierra = nombra === 'sierra' || nombra === 'incisor'
  const m = String(marca ?? '').trim()
  return esSierra && m ? `${base} ${m}` : base
}

/**
 * ¿La descripción es una de las que ponemos solos?
 *
 * Sirve para saber si se puede reemplazar al cambiar de herramienta: lo que
 * escribió el vendedor no se pisa nunca.
 */
/**
 * Descripciones que pusimos solos en versiones anteriores.
 *
 * Sin esto, una nota a medio cargar cuando se actualiza la app se queda con la
 * descripción vieja para siempre: `esDescripcionSugerida` no la reconocería
 * como nuestra y la trataría como algo que escribió el vendedor.
 */
const DESCRIPCIONES_ANTERIORES = ['S.C. nueva', 'S.C.']

export function esDescripcionSugerida(texto: string): boolean {
  const t = texto.trim()
  if (!t) return true
  if (
    Object.values(DESCRIPCION_SERVICIO).includes(t) ||
    Object.values(DESCRIPCION_VENTA).includes(t) ||
    DESCRIPCIONES_ANTERIORES.includes(t)
  ) {
    return true
  }
  // "S.C. Freud", "Incisor Shark", "SC nueva CMT": una base de sierra con una
  // marca CONOCIDA pegada. Se reconoce como nuestra para poder rehacerla al
  // cambiar la marca.
  //
  // La marca tiene que ser una de la lista, no cualquier texto: si sólo se
  // pidiera que EMPIECE con "S.C. ", una descripción que el vendedor escribió a
  // mano —"S.C. widia 300x30 gastada", que es justo lo que esa columna guarda—
  // pasaría por nuestra y se pisaría al tocar la marca. Una marca escrita a mano
  // que no está en la lista queda como texto del vendedor y no se toca: es el
  // precio de no perder lo que escribió, y el caso raro.
  return BASES_CON_MARCA.some((b) => SIERRA_MARCAS.some((m) => t === `${b} ${m}`))
}

/** Familia del catálogo de precios contra la que se busca el código de cómputo. */
export const FAMILIA_CATALOGO: Record<Herramienta, string> = {
  sierra: 'afilado_general',
  fresa: 'afilado_general',
  cabezal: 'afilado_general',
  incisor: 'afilado_general',
  sierra_sin_fin: 'sierra_sin_fin',
  mecha: 'mecha',
  cuchilla: 'cuchilla',
  // El inserto se afila a cotización: no hay familia de servicio, nunca matchea
  // un código (no hay es_servicio en 'inserto'). Queda por cubrir el tipo.
  inserto: 'inserto',
  // El afilado de diamante se cobra por diente contra la lista de la propia
  // familia 'diamante' (rubro 210, sub-rubros 220/225, en dólares). Hasta que
  // esos cómputos entren al catálogo como es_servicio, no matchea y el precio
  // va a mano.
  diamante: 'diamante',
}

/**
 * Familia del catálogo donde está el PRODUCTO que se vende.
 *
 * No es la misma que `FAMILIA_CATALOGO`, y la diferencia no es un detalle: al
 * afilar una sierra el precio sale de `afilado_general` —el trabajo—, y al
 * venderla sale de `sierra` —la pieza—. Con la familia equivocada, elegir
 * "SIERRA" en QUÉ SE VENDE le ofrecería al vendedor los códigos de afilado.
 *
 * El incisor no está: no se vende suelto, y por eso tampoco figura en
 * `HERRAMIENTAS_POR_SERVICIO.venta`. Queda igual para que el mapa cubra el tipo
 * entero y nadie tenga que acordarse de este caso al agregar una herramienta.
 */
export const FAMILIA_PRODUCTO: Record<Herramienta, string> = {
  sierra: 'sierra',
  fresa: 'fresa',
  cabezal: 'cabezal',
  incisor: 'sierra',
  sierra_sin_fin: 'sierra_sin_fin',
  mecha: 'mecha',
  cuchilla: 'cuchilla',
  // El inserto se vende por su propia familia: los códigos CG, reclasificados
  // de 'cabezal' a 'inserto' para que salgan aparte de las cabezas.
  inserto: 'inserto',
  diamante: 'diamante',
}

/** Qué herramientas se ofrecen según el servicio elegido. */
export const HERRAMIENTAS_POR_SERVICIO: Record<TipoServicio, Herramienta[]> = {
  // La venta también pide herramienta, y no por prolijidad: de ella depende en
  // qué nota de pedido cae el artículo. Ver `grupoDeFacturacion`.
  venta: ['sierra', 'fresa', 'cabezal', 'sierra_sin_fin', 'mecha', 'cuchilla', 'inserto', 'diamante'],
  afilado: ['sierra', 'fresa', 'cabezal', 'sierra_sin_fin', 'mecha', 'cuchilla', 'inserto', 'diamante'],
  reparacion: ['sierra', 'fresa', 'cabezal', 'diamante'],
  rectificado: ['sierra', 'fresa', 'cabezal'],
  // Hermanado siempre es sobre incisores: no hay nada que elegir.
  hermanado: ['incisor'],
  // Rebaje sólo aplica a cuchillas.
  rebaje: ['cuchilla'],
  /**
   * El reclamo es sobre un trabajo anterior, así que puede recaer sobre
   * cualquier herramienta que se afile o se venda.
   *
   * Estaba en `[]`, y con la lista vacía el renglón quedaba sin desplegable de
   * herramienta —no se dibujaba ninguno— pero el validador la seguía exigiendo:
   * "Elegí la herramienta", sobre un campo que no existía en la pantalla. Con
   * RECLAMO tildado la nota no se podía crear de ninguna manera.
   */
  reclamo: ['sierra', 'fresa', 'cabezal', 'sierra_sin_fin', 'mecha', 'cuchilla'],
  // El mecanizado del agujero sólo tiene precio de lista para sierras y fresas
  // (códigos 6105/6103 y 7903/7902). El vendedor elige cuál de las dos es.
  mecanizado: ['sierra', 'fresa'],
}

/**
 * ¿El renglón se carga como un ARTÍCULO del catálogo —código de artículo,
 * unidades y precio unitario— y no como un trabajo cobrado por diente?
 *
 * La VENTA y el RECLAMO comparten esa forma: los dos parten de un artículo del
 * catálogo, elegido con el buscador. Se diferencian en dos cosas que NO se
 * deciden acá: el reclamo va SIEMPRE sin cargo, y cae en la nota de SERVICIO
 * —en pesos, nunca en la de venta en dólares— (ver `grupoDeFacturacion`, que por
 * eso sigue mirando `=== 'venta'`, no este predicado). Este predicado decide
 * sólo la FORMA de los campos.
 */
export function esRenglonDeArticulo(servicio: TipoServicio): boolean {
  return servicio === 'venta' || servicio === 'reclamo'
}

/**
 * El código de cómputo de un RECLAMO: el del trabajo SIN CARGO que se rehace, no
 * el modelo del artículo.
 *
 * Un reclamo se carga como artículo —con el buscador, para traer marca y
 * medidas— pero lo que se computa no es el modelo de la herramienta (una Freud
 * "LU3F 0300") sino el afilado o la reparación que se rehace sin cobrar. La lista
 * de precios tiene uno por (herramienta, trabajo reclamado):
 *
 *   · sierra + afilado    → 8060  ("AFILADO S.C. SIN CARGO")
 *   · sierra + reparación → 6009  ("REP. DTE. DE SIERRA SIN CARGO")
 *   · fresa  + afilado    → 9123  ("AFIL.SIN CARGO DTE FRESA")
 *   · fresa  + reparación → 7901  ("REPOSICION SIN CARGO")
 *
 * Son un código único por trabajo, no por ancho de corte: a diferencia del
 * afilado que se cobra (8001/8002/8005…), el sin cargo no se desglosa por medida.
 *
 * Para el resto —otra herramienta, un rectificado/hermanado/rebaje reclamado, o
 * una pieza que "vino fallada" (`servicio_reclamado === 'venta'`)— la lista no
 * tiene un código sin cargo, así que se deja el del artículo (como era antes).
 */
const CODIGO_RECLAMO_SIN_CARGO: Record<string, Record<string, string>> = {
  sierra: { afilado: '8060', reparacion: '6009' },
  fresa: { afilado: '9123', reparacion: '7901' },
}
export function codigoReclamoSinCargo(
  herramienta: string | null | undefined,
  servicioReclamado: string | null | undefined,
): string | null {
  if (!herramienta || !servicioReclamado) return null
  return CODIGO_RECLAMO_SIN_CARGO[herramienta]?.[servicioReclamado] ?? null
}

// ─────────────────────────────────────────────────────────────────────────────
// Tipos de mecha
// ─────────────────────────────────────────────────────────────────────────────

export type TipoMecha =
  | 'pasante'
  | 'ciega'
  | 'barreno'
  | 'bisagra'
  | 'malletadora'
  | 'compresion'
  | 'caja_cerradura'
  | 'integral_widia'
  | 'practiwall'
  | 'plegado'

export const ETIQUETA_TIPO_MECHA: Record<TipoMecha, string> = {
  pasante: 'PASANTE',
  ciega: 'CIEGA',
  barreno: 'BARRENO',
  bisagra: 'BISAGRA',
  malletadora: 'MALLETADORA',
  compresion: 'COMPRESIÓN',
  caja_cerradura: 'CAJA DE CERRADURA',
  integral_widia: 'INTEGRAL DE WIDIA',
  practiwall: 'PRACTIWALL',
  plegado: 'PLEGADO',
}

/**
 * Los tipos que vienen de las dos manos, y por eso hay que preguntar cuál es.
 *
 * Contado sobre los modelos de la lista: pasante 16 y 16, ciega 25 y 25,
 * bisagra 13 y 12, integral de widia 14 derechas y 3 izquierdas (las MIIR).
 *
 * La integral faltaba. No era inocuo: sus tres izquierdas quedaban sin poder
 * declararse, y el taller recibía una mecha izquierda con la nota muda.
 *
 * Los que no están es porque no hay de dos manos: la caja de cerradura y las de
 * compresión son todas derechas, y la practiwall y la punta de plegado no
 * tienen mano. Preguntarlo ahí es un campo que el vendedor completa al pedo.
 */
export const MECHAS_CON_MANO: TipoMecha[] = ['pasante', 'ciega', 'bisagra', 'integral_widia']

export type ManoMecha = 'derecha' | 'izquierda'

// ─────────────────────────────────────────────────────────────────────────────
// Campos de cada herramienta
// ─────────────────────────────────────────────────────────────────────────────

export type CampoItem =
  | 'sierra_clase'
  | 'sierra_marca'
  | 'cantidad'
  | 'diametro_exterior'
  | 'diametro_interior'
  /** El agujero que hay que dejarle: sólo en el mecanizado. Ver `mecanizado.ts`. */
  | 'diametro_interior_destino'
  | 'diametro'
  | 'ancho_corte'
  | 'largo'
  | 'ancho'
  /**
   * El desarrollo de la sierra sin fin, en METROS (con decimales): el largo de
   * la hoja desplegada. Los metros que se cobran son las hojas × este desarrollo.
   */
  | 'desarrollo'
  | 'largo_util'
  | 'largo_rebajado'
  | 'espesor'
  | 'paso'
  | 'descripcion'
  | 'cantidad_dientes'
  | 'tipo_pieza'
  | 'tipo_mecha'
  | 'mano'
  | 'dientes_rotos'
  | 'dientes_rotos_cantidad'
  | 'reparar_dientes'
  | 'rascadores'
  | 'afilado_reparacion'
  | 'codigos_computo'
  | 'precio_por_diente'
  | 'precio_total'

/**
 * Campos que pide cada herramienta, en el orden en que aparecen en pantalla.
 * Sale de los mockups, con una sola alteración deliberada:
 *
 * **`codigos_computo` va inmediatamente después de la medida que lo determina.**
 * En los mockups estaba más abajo, junto a los precios, y en la práctica el
 * vendedor cargaba el ancho de corte y tenía que seguir bajando por descripción
 * y dientes para recién ahí ver los códigos que esa medida había disparado. El
 * ancho de corte es lo único que decide el código: la respuesta tiene que
 * aparecer donde se hace la pregunta.
 *
 * Qué medida manda en cada herramienta está en `MEDIDA_PARA_CODIGO`, y los dos
 * mapas tienen que seguir coincidiendo.
 */
export const CAMPOS_POR_HERRAMIENTA: Record<Herramienta, CampoItem[]> = {
  /*
   * SIERRA o INCISOR va primero, antes de la cantidad.
   *
   * Es la misma razón por la que el tipo de pieza abre el renglón de la fresa:
   * es lo que dice QUÉ hay en la mano, no un dato que salga de medirlo. Y va
   * arriba de todo porque de él sale la descripción del renglón, que el
   * vendedor ve completarse sola apenas contesta.
   */
  sierra: [
    'sierra_clase', 'sierra_marca',
    'cantidad', 'diametro_exterior', 'ancho_corte', 'codigos_computo',
    'diametro_interior', 'descripcion', 'cantidad_dientes', 'rascadores',
    'dientes_rotos', 'dientes_rotos_cantidad', 'reparar_dientes',
    'precio_por_diente', 'precio_total',
  ],
  /*
   * El tipo va ANTES de todo, y ese es el punto.
   *
   * "FRESA" no es una herramienta: son veintinueve. Preguntando primero cuál es,
   * la app puede traer las medidas que el catálogo fija para ese tipo —todas
   * llevan diámetro interior 40, casi todas tienen exterior fijo— y el vendedor
   * escribe sólo lo que de verdad cambia de pieza a pieza. Ver `TIPOS_DE_PIEZA`.
   */
  fresa: [
    'tipo_pieza',
    'cantidad', 'diametro_exterior', 'ancho_corte', 'codigos_computo',
    'diametro_interior', 'descripcion', 'cantidad_dientes',
    'dientes_rotos', 'dientes_rotos_cantidad', 'reparar_dientes',
    'precio_por_diente', 'precio_total',
  ],
  cabezal: [
    'tipo_pieza',
    'cantidad', 'diametro_exterior', 'ancho_corte', 'codigos_computo',
    'diametro_interior', 'descripcion', 'cantidad_dientes',
    'dientes_rotos', 'dientes_rotos_cantidad', 'reparar_dientes',
    'precio_por_diente', 'precio_total',
  ],
  incisor: [
    'cantidad', 'diametro_exterior', 'ancho_corte', 'codigos_computo',
    'diametro_interior', 'descripcion', 'cantidad_dientes', 'afilado_reparacion',
    'precio_por_diente', 'precio_total',
  ],
  /*
   * La sierra sin fin se afila POR METRO LINEAL: el precio del ancho (por metro)
   * × los metros, y los metros son las hojas (cantidad) × el desarrollo de cada
   * una. Por eso lleva CANTIDAD (hojas), ANCHO —que resuelve el código y, con él,
   * el precio por metro— y DESARROLLO (en metros, con decimales).
   *
   * El PASO y el ESPESOR ya no se piden: no cambian el código —que sale del
   * ancho— ni el precio, y exigirlos obligaba a completar dos datos que no hacían
   * falta. Era el "faltan datos" que trababa la nota sin que el vendedor supiera
   * qué le faltaba.
   */
  sierra_sin_fin: [
    'cantidad', 'ancho', 'codigos_computo', 'desarrollo', 'descripcion',
    'precio_total',
  ],
  /*
   * La MANO va pegada al tipo, y las medidas después.
   *
   * Estaba al final, después del código de cómputo: el vendedor contestaba de
   * qué mano era la mecha cuando ya había cargado todo lo demás. Es parte de
   * decir QUÉ pieza es —como el tipo—, no un dato que salga de medirla, y sólo
   * se pregunta en los tipos que vienen de las dos (ver `MECHAS_CON_MANO`).
   *
   * El código va después de las medidas y no antes: ya no sale de ellas —lo
   * elige el selector de afilado por tipo, material y filos— así que ponerlo
   * en el medio partía el bloque de medidas en dos.
   */
  mecha: [
    'tipo_mecha', 'mano', 'cantidad', 'diametro', 'largo_util',
    'codigos_computo', 'descripcion', 'precio_total',
  ],
  /*
   * El LARGO REBAJADO va pegado al largo, y sólo aparece en un rebaje.
   *
   * Rebajar una cuchilla es sacarle largo. Para cotizarlo hay que saber las dos
   * puntas —de cuánto es y a cuánto la quiere— y con una sola no alcanza: no es
   * lo mismo llevar una de 640 a 630 que a 320.
   */
  cuchilla: [
    'cantidad', 'largo', 'largo_rebajado', 'ancho', 'codigos_computo',
    'descripcion', 'espesor', 'precio_total',
  ],
  /*
   * El INSERTO (plaquita CG) se afila A COTIZACIÓN del vendedor: no hay lista de
   * precios por medida, así que no lleva `codigos_computo` ni `precio_por_diente`.
   * El vendedor lo identifica y pone el precio a mano. En VENTA no usa estos
   * campos: entra por el buscador de artículos (familia 'inserto', los códigos
   * CG del catálogo), igual que el resto de las ventas.
   */
  inserto: [
    'cantidad', 'descripcion', 'precio_total',
  ],
  /*
   * El DIAMANTE va, por ahora, A COTIZACIÓN: el vendedor identifica la pieza en
   * la descripción y pone el precio a mano, igual que el inserto. NO lleva
   * `codigos_computo` todavía, y es a propósito: `validarItemNota` exige un
   * código cuando el campo está (salvo rebaje/mecanizado), y en el catálogo
   * todavía no hay cómputos de afilado de diamante —son el rubro 210, sub-rubros
   * 220/225, en dólares, que faltan exportar de la lista—. Tampoco lleva medidas
   * obligatorias (Ø, ancho de corte, dientes): la familia mezcla sierras
   * circulares de diamante y mechas de diamante, y una mecha no tiene ancho de
   * corte ni dientes, así que exigirlos bloquearía la mitad de la familia. En
   * VENTA no usa estos campos: entra por el buscador de artículos (familia
   * 'diamante', las 41 filas del catálogo). Cuando entren los cómputos 220/225
   * como es_servicio, acá se le da la forma de la sierra —`diametro_exterior`,
   * `ancho_corte`, `codigos_computo`, `precio_por_diente`— y
   * `MEDIDA_PARA_CODIGO.diamante` pasa a 'ancho_corte': el precio por diente
   * sale solo, sin tocar nada más.
   */
  diamante: [
    'cantidad', 'descripcion', 'precio_total',
  ],
}

/**
 * Los campos de un cabezal que se afila como cuchillas.
 *
 * Son los de la cuchilla —largo, ancho, espesor, precio por 100 mm— sin el
 * `largo_rebajado`, que es sólo del rebaje. Deja afuera el ancho de corte, los
 * dientes y el precio por diente del cabezal: acá no se cobra por diente. El
 * TIPO DE CABEZAL no va en la lista porque, cuando está tildado "es de
 * cuchillas", ya no hace falta elegirlo para cotizar; si el vendedor lo eligió
 * antes de tildar, queda guardado igual.
 */
const CAMPOS_CABEZAL_CUCHILLA: CampoItem[] = [
  'cantidad', 'largo', 'ancho', 'codigos_computo',
  'descripcion', 'espesor', 'precio_total',
]

/**
 * Los campos de un renglón de MECANIZADO.
 *
 * Primero QUÉ herramienta es —lo elige el desplegable de sierra/fresa, fuera de
 * esta lista—; después las medidas que la identifican (diámetro exterior y
 * cantidad de dientes son datos del taller, no cambian el precio), el agujero
 * que tiene hoy —con el desplegable del catálogo, igual que una sierra— y el
 * que hay que dejarle. De la diferencia entre esos dos sale la operación (buje
 * o agrandado) y el código, que no se cotiza por medida sino por herramienta +
 * operación. El precio es PLANO por pieza: no lleva `precio_por_diente`, lleva
 * `precio_total` como las mechas y las cuchillas.
 *
 * `codigos_computo` va pegado al destino, que es la respuesta que lo dispara.
 */
const CAMPOS_MECANIZADO: CampoItem[] = [
  'cantidad', 'diametro_exterior', 'cantidad_dientes',
  'diametro_interior', 'diametro_interior_destino', 'codigos_computo',
  'descripcion', 'precio_total',
]

/** ¿Este renglón es un mecanizado del agujero (sierra o fresa)? */
export function esMecanizado(item: FormularioItemNota): boolean {
  return item.servicio === 'mecanizado'
}

/**
 * ¿Este renglón es un cabezal que se afila como cuchillas?
 *
 * Sólo en el afilado: en venta, reparación o rectificado el cabezal sigue
 * siendo un cabezal. Es la única señal que hace que el renglón —sus campos, su
 * código y su precio— tome la forma de una cuchilla en vez de la del cabezal.
 */
export function cabezalAfiladoComoCuchilla(item: FormularioItemNota): boolean {
  return (
    item.herramienta === 'cabezal' &&
    item.servicio === 'afilado' &&
    item.cabezal_de_cuchillas === true
  )
}

/**
 * Qué campos tiene ESTE renglón, que no siempre son los de su herramienta.
 *
 * Es la fuente única que tienen que mirar el formulario, el validador y la
 * impresión: si la forma del renglón dependiera de una condición que sólo
 * conoce la pantalla, el validador terminaría exigiendo un campo que no se
 * mostró —o al revés—. El único caso hoy es el cabezal portacuchillas, que se
 * carga como cuchilla.
 */
export function camposDelItem(item: FormularioItemNota): CampoItem[] {
  if (cabezalAfiladoComoCuchilla(item)) return CAMPOS_CABEZAL_CUCHILLA
  // El mecanizado tiene sus propios campos, no los del afilado de sierra/fresa:
  // no cobra por diente ni por ancho de corte, y suma el agujero a hacer.
  if (esMecanizado(item)) return CAMPOS_MECANIZADO
  return item.herramienta ? CAMPOS_POR_HERRAMIENTA[item.herramienta] : []
}

/**
 * En qué máquina trabaja la herramienta.
 *
 * La lista sale de la que usa la página pública para clasificar el catálogo
 * (`ruta-productos/JS/filtros.js`), abierta en máquinas sueltas: allá una regla
 * devuelve "Tupí, machimbradora o moldurera" porque describe a qué sirve un
 * artículo, y acá hay que elegir UNA, que es la que el cliente tiene en el
 * taller.
 */
export const MAQUINAS: string[] = [
  'Escuadradora',
  'Mesa de banco',
  'Seccionadora',
  'Tupí',
  'Machimbradora',
  'Moldurera',
  'Cepilladora',
  'Centro de perforado',
  'Agujereadora múltiple',
  'Barreno',
  'Pantógrafo o CNC',
  'Ingletadora',
  'Máquina de mano',
  'Trituradora',
  'Máquina múltiple',
]

/**
 * La máquina que se propone según la herramienta.
 *
 * Es el mismo criterio que el `switch (categoria)` con el que cierra
 * `maquinaDeProducto` en la página: cuando no se sabe el modelo exacto, la
 * familia de la herramienta ya dice cuál es la máquina habitual. El vendedor la
 * puede cambiar; la sierra sin fin no propone ninguna porque va en su propia
 * máquina y no hay nada que adivinar.
 */
export const MAQUINA_SUGERIDA: Record<Herramienta, string> = {
  sierra: 'Escuadradora',
  fresa: 'Tupí',
  cabezal: 'Machimbradora',
  incisor: 'Escuadradora',
  mecha: 'Centro de perforado',
  cuchilla: 'Cepilladora',
  sierra_sin_fin: '',
  // El inserto va en muchas máquinas distintas (ranuradoras, machimbradoras,
  // tupís): no hay una habitual, así que no se propone ninguna.
  inserto: '',
  // La S.C. de diamante corta tableros: su casa es la escuadradora.
  diamante: 'Escuadradora',
}

/**
 * Las máquinas donde puede ir cada herramienta.
 *
 * Sale de las mismas reglas de `maquinaDeProducto` en la página pública, leídas
 * al revés: si ninguna regla de sierras devuelve nunca un tupí, entonces una
 * sierra no va en un tupí y ofrecerlo es ofrecer un error. Antes el desplegable
 * mostraba las quince máquinas para cualquier herramienta, y una sierra de 300
 * con 96 dientes se podía mandar a una tupí sin que nada dijera nada.
 *
 * Cada lista abre en máquinas sueltas lo que allá es una frase: "Escuadradora,
 * mesa de banco o seccionadora horizontal" son tres opciones acá, porque el
 * cliente tiene una sola en el taller y hay que elegirla.
 *
 * Las de la sierra sin fin quedan todas: va en su propia máquina, que no está
 * en esta lista, así que no hay contra qué filtrar y esconder opciones sería
 * peor que mostrarlas.
 */
export const MAQUINAS_POR_HERRAMIENTA: Record<Herramienta, string[]> = {
  // Escuadradora / mesa de banco / seccionadora es el destino de casi todas.
  // Se suman la múltiple —ahí van las Franzoi y las S.C. de múltiple—, la
  // ingletadora y la máquina de mano, y la trituradora, que también usa discos.
  sierra: [
    'Escuadradora',
    'Mesa de banco',
    'Seccionadora',
    'Panelera',
    'Máquina múltiple',
    'Ingletadora',
    'Máquina de mano',
    'Trituradora',
  ],
  // El incisor es el disco chico que va DELANTE de la sierra principal, así que
  // vive en las mismas máquinas que la acompañan.
  incisor: ['Escuadradora', 'Seccionadora', 'Panelera'],
  fresa: ['Tupí', 'Machimbradora', 'Moldurera', 'Pantógrafo o CNC', 'Ingletadora', 'Máquina de mano'],
  cabezal: ['Machimbradora', 'Moldurera', 'Cepilladora', 'Tupí'],
  cuchilla: ['Cepilladora', 'Moldurera', 'Machimbradora', 'Trituradora'],
  mecha: ['Centro de perforado', 'Agujereadora múltiple', 'Barreno', 'Pantógrafo o CNC'],
  sierra_sin_fin: MAQUINAS,
  // El inserto entra en demasiadas máquinas para filtrar con criterio: se
  // muestran todas, como en la sierra sin fin.
  inserto: MAQUINAS,
  // El diamante son sierras circulares de tablero y, algunas, mechas: las
  // máquinas de corte de panel más el perforado.
  diamante: ['Escuadradora', 'Seccionadora', 'Panelera', 'Mesa de banco', 'Máquina múltiple', 'Centro de perforado'],
}

/**
 * Las máquinas que se le ofrecen a esta herramienta.
 *
 * Sin herramienta elegida todavía no hay con qué filtrar, y la lista completa
 * es la respuesta honesta.
 */
export function maquinasDeLaHerramienta(herramienta: Herramienta | ''): string[] {
  if (!herramienta) return MAQUINAS
  return MAQUINAS_POR_HERRAMIENTA[herramienta] ?? MAQUINAS
}

/** Contra qué medida se busca el código de cómputo en cada herramienta. */
export const MEDIDA_PARA_CODIGO: Record<Herramienta, CampoItem | null> = {
  sierra: 'ancho_corte',
  fresa: 'ancho_corte',
  cabezal: 'ancho_corte',
  incisor: 'ancho_corte',
  sierra_sin_fin: 'ancho',
  mecha: 'diametro',
  // El largo: es lo que multiplica el precio del afilado, que se cotiza
  // por cada 100 mm. El ancho no interviene en el importe.
  cuchilla: 'largo',
  // El inserto se cotiza a mano: no hay medida que dispare un código.
  inserto: null,
  // El diamante va a cotización hasta que entren los cómputos 220/225: todavía
  // no dispara código por medida. Cuando entren pasa a 'ancho_corte' (como la
  // sierra), junto con agregarle `codigos_computo` a sus campos.
  diamante: null,
}

// ─────────────────────────────────────────────────────────────────────────────
// Condición de venta
//
// Va en su columna del talonario y hasta ahora salía siempre vacía: no había
// dónde cargarla. Es un dato de cobranza, así que se guarda como opción y no
// como texto libre —"ctdo", "contado", "CONTADO" son tres condiciones distintas
// para cualquier planilla— con un detalle aparte para los dos casos que lo
// necesitan.
// ─────────────────────────────────────────────────────────────────────────────

export type CondicionVenta =
  | 'contado'
  | 'transferencia'
  | 'link_de_pago'
  | 'cheque'
  | 'cuenta_corriente'
  | 'otro'

export const ETIQUETA_CONDICION_VENTA: Record<CondicionVenta, string> = {
  contado: 'Contado',
  transferencia: 'Transferencia bancaria',
  link_de_pago: 'Link de pago',
  cheque: 'Cheque',
  cuenta_corriente: 'Cuenta corriente',
  otro: 'Otro',
}

/** Las que piden algo más: el plazo del cheque y de la cuenta corriente, y el texto de "Otro". */
export const CONDICIONES_CON_DETALLE: CondicionVenta[] = ['cheque', 'cuenta_corriente', 'otro']

/** Las que llevan plazo de pago: un rango de días. */
export const CONDICIONES_CON_PLAZO: CondicionVenta[] = ['cheque', 'cuenta_corriente']

/** Tope de días. Sale de lo que se negocia en la calle. */
export const DIAS_CHEQUE_MAXIMO = 60

/**
 * Desde cuándo puede empezar el plazo, y hasta cuándo puede llegar.
 *
 * Dos listas cerradas y distintas a propósito: el "desde" arranca en 0 —hay
 * cheques que se cobran al día— y el "hasta" no, porque un plazo que termina el
 * mismo día en que empieza no es un plazo.
 */
export const PLAZO_DESDE_DIAS: number[] = [0, 15, 30]
export const PLAZO_HASTA_DIAS: number[] = [15, 30, 45, 60]

/**
 * Los "hasta" que se pueden elegir para un "de" dado.
 *
 * Las dos listas se pisan —15 y 30 están en las dos— y por eso el desplegable
 * del "hasta" no puede ofrecerlas enteras: elegir "de 30 a 30" es elegir un
 * plazo que no existe.
 */
export function plazosHastaPara(desde: number | undefined | null): number[] {
  const d = Number(desde ?? 0)
  return PLAZO_HASTA_DIAS.filter((v) => v > d)
}

/**
 * Los "hasta" para el desplegable, incluyendo el valor guardado aunque ya no
 * sea elegible.
 *
 * ─── El caso que arregla ─────────────────────────────────────────────────────
 *
 * Hay notas viejas guardadas con las dos puntas iguales —"30-30"— de cuando la
 * versión anterior las fabricaba sola. Al abrir una de esas para corregirla, o
 * cuando la tendencia del cliente trae ese plazo a una nota nueva,
 * `plazosHastaPara(30)` da [45, 60]: el "30" guardado no está en la lista y el
 * desplegable quedaba EN BLANCO. El vendedor veía un campo vacío que él no
 * tocó, y el error rojo ("el hasta tiene que ser mayor que el de") apuntaba a
 * algo que no se veía.
 *
 * Con esto el campo muestra "30 días" —el valor real de la nota—, el error se
 * corresponde con lo que está en pantalla, y el vendedor decide qué punta
 * mueve. No se le cambia el plazo por atrás: la decisión es suya.
 *
 * En una nota nueva bien cargada esto nunca agrega nada: el "hasta" siempre
 * sale de `armarPlazoDePago`, que jamás produce un valor fuera de la lista.
 */
export function opcionesHasta(
  desde: number | undefined | null,
  hastaActual: number | undefined | null,
): number[] {
  const validos = plazosHastaPara(desde)
  const h = hastaActual === undefined || hastaActual === null ? null : Number(hastaActual)
  return h !== null && !validos.includes(h) ? [h, ...validos] : validos
}

/**
 * Arma el plazo guardado —"15-45"— a partir de las dos puntas elegidas.
 *
 * Vive acá y no adentro de cada formulario porque hay dos que lo arman, el de
 * la app y el del probador, y la regla es una sola: el "hasta" tiene que ser
 * MAYOR que el "de".
 *
 * Antes esto hacía `Math.max(hasta, desde)`, que corregía el caso al revés
 * —"de 30 a 15"— dejando las dos puntas iguales: "30-30". O sea que la
 * corrección FABRICABA el plazo inválido. Ahora sube el "hasta" al primer valor
 * que de verdad esté más adelante.
 */
export function armarPlazoDePago(
  desde: number | undefined | null,
  hasta: number | undefined | null,
): string {
  const d = Number(desde ?? 0)
  const posibles = plazosHastaPara(d)
  const h =
    hasta !== undefined && hasta !== null && Number(hasta) > d
      ? Number(hasta)
      : // Siempre hay uno: el "de" llega hasta 30 y el "hasta" hasta 60. El
        // `?? d` es por si mañana alguien toca las listas y las deja sin salida.
        (posibles[0] ?? d)
  return `${d}-${h}`
}

/** El plazo guardado, "15-45", partido en sus dos números. */
export function plazoDePago(detalle?: string | null): { desde: number; hasta: number } | null {
  const texto = String(detalle ?? '').trim()
  if (!texto) return null

  const rango = /^(\d{1,2})-(\d{1,2})$/.exec(texto)
  if (rango) {
    const desde = Number(rango[1])
    const hasta = Number(rango[2])
    return desde <= hasta ? { desde, hasta } : null
  }

  // Formato viejo: un número suelto de días de cheque. Se lee como "hasta".
  const suelto = /^(\d{1,2})$/.exec(texto)
  if (suelto) return { desde: 0, hasta: Number(suelto[1]) }

  return null
}

/**
 * Los plazos que se pueden tildar para un CHEQUE.
 *
 * El cheque dejó de ser una ventana "de X a Y" y pasó a ser una LISTA de plazos
 * —el pago escalonado clásico, "cheques a 15, 30, 45 y 60 días"—. Se guardan
 * como lista separada por comas y ordenada: "15,30,45,60". Un solo cheque es una
 * lista de uno: "30". Las notas viejas guardadas con el rango "15-45" se siguen
 * leyendo e imprimiendo bien (ver `plazoDePago` / `describirCondicionVenta`).
 */
export const PLAZOS_CHEQUE: number[] = [15, 30, 45, 60]

/** La lista de plazos de un cheque: "15,30,45,60" → [15,30,45,60]. [] si no es una lista (p.ej. un rango viejo "15-45" o vacío). */
export function plazosChequeDe(detalle?: string | null): number[] {
  const texto = String(detalle ?? '').trim()
  if (!/^\d{1,2}(,\d{1,2})*$/.test(texto)) return []
  return [...new Set(texto.split(',').map((n) => Number(n)))]
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= DIAS_CHEQUE_MAXIMO)
    .sort((a, b) => a - b)
}

/** Arma el detalle guardado de un cheque con los plazos tildados: [45,15,30] → "15,30,45". Ignora los fuera de rango y los repetidos. */
export function armarPlazosCheque(plazos: number[]): string {
  return [...new Set(plazos.map((n) => Number(n)))]
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= DIAS_CHEQUE_MAXIMO)
    .sort((a, b) => a - b)
    .join(',')
}

/** "15, 30, 45 y 60" — una lista de números escrita en castellano. */
export function listaDiasEnTexto(nums: number[]): string {
  if (nums.length === 0) return ''
  if (nums.length === 1) return String(nums[0])
  return `${nums.slice(0, -1).join(', ')} y ${nums[nums.length - 1]}`
}

/**
 * Los plazos que ofrece CUENTA CORRIENTE.
 *
 * El rango histórico "0 a 30 días" se mantiene, y se suman los plazos FIJOS
 * "a N días" (un vencimiento neto: la cuenta se paga a los N días). El cheque
 * NO usa esta lista: lo que se negocia con un cheque es una ventana —"de 15 a
 * 45 días"—, así que sigue con sus dos puntas (ver `PLAZO_DESDE_DIAS` /
 * `PLAZO_HASTA_DIAS`).
 *
 * El valor guardado distingue el rango ("0-30") del plazo fijo ("a30") para que
 * el papel escriba "de 0 a 30 días" o "a 30 días" según corresponda, sin
 * confundir una ventana con un vencimiento.
 */
export const PLAZOS_CUENTA_CORRIENTE: { valor: string; etiqueta: string }[] = [
  { valor: 'a15', etiqueta: 'a 15 días' },
  { valor: 'a30', etiqueta: 'a 30 días' },
  { valor: 'a45', etiqueta: 'a 45 días' },
  { valor: 'a60', etiqueta: 'a 60 días' },
  { valor: 'a90', etiqueta: 'a 90 días' },
]

/** Un plazo fijo "a N días" partido en su número: "a30" → 30. null si no lo es. */
export function plazoFijoDeDias(detalle?: string | null): number | null {
  const m = /^a(\d{1,3})$/.exec(String(detalle ?? '').trim())
  return m ? Number(m[1]) : null
}

/**
 * El plazo de CUENTA CORRIENTE, llevado al formato fijo "aN".
 *
 * Una cuenta corriente es un vencimiento: lo único que dice el plazo es a
 * cuántos días vence la cuenta. Las notas viejas lo guardaban como un rango
 * —"0-15", "15-30"— de cuando el desplegable era el mismo que el del cheque, y
 * la tendencia del cliente arrastra ese formato viejo a las notas nuevas, así
 * que sin normalizar el papel sigue diciendo "de 0 a 15 días". Para una cuenta
 * corriente la punta de abajo no significa nada —se paga al vencimiento—, así
 * que el rango se lee por su "hasta": "0-15" es "a 15 días", y "0-30" y "15-30"
 * son los dos "a 30 días" (comparten el "hasta").
 * Un suelto "15" es el hasta a secas; un "aN" ya está fijo y pasa igual.
 *
 * SÓLO para cuenta corriente. El cheque NO se normaliza: ahí el rango es una
 * ventana negociada y las dos puntas importan.
 *
 * Devuelve null si no hay con qué (vacío) o si el número cae fuera de 1..180
 * (el tope del CHECK de la base), para que el que llama muestre el valor crudo
 * en vez de fabricar un "a0" inválido.
 */
export function plazoCuentaCorrienteNormalizado(detalle?: string | null): string | null {
  const fijo = plazoFijoDeDias(detalle)
  const dias = fijo !== null ? fijo : (plazoDePago(detalle)?.hasta ?? null)
  if (dias === null || dias < 1 || dias > 180) return null
  return `a${dias}`
}

/**
 * Las opciones de plazo de cuenta corriente para el desplegable, incluyendo el
 * valor guardado aunque ya no esté en la lista.
 *
 * Mismo criterio que `opcionesHasta` para el cheque: una nota vieja guardada con
 * un rango que la lista nueva no ofrece (p.ej. "15-45") se muestra tal cual para
 * que el campo no quede en blanco al corregirla. No se le cambia el plazo por
 * atrás: la decisión es del que la carga.
 */
export function opcionesPlazoCuentaCorriente(
  detalleActual?: string | null,
): { valor: string; etiqueta: string }[] {
  const actual = String(detalleActual ?? '').trim()
  if (!actual || PLAZOS_CUENTA_CORRIENTE.some((o) => o.valor === actual)) {
    return PLAZOS_CUENTA_CORRIENTE
  }
  // Un plazo fijo fuera de la lista —"a45", que sale de normalizar un rango
  // viejo "30-45"— se escribe "a 45 días"; un rango crudo que no se pudo
  // normalizar, "de X a Y días". Así el valor guardado nunca queda como código.
  const fijo = plazoFijoDeDias(actual)
  const plazo = plazoDePago(actual)
  const etiqueta =
    fijo !== null ? `a ${fijo} días` : plazo ? `de ${plazo.desde} a ${plazo.hasta} días` : actual
  return [{ valor: actual, etiqueta }, ...PLAZOS_CUENTA_CORRIENTE]
}

/**
 * Cómo se escribe la condición en la nota impresa.
 *
 * `Cheque de 15 a 45 días`, `Cuenta corriente de 0 a 30 días`,
 * `Otro: retira y paga en fábrica`, `Contado`.
 */
/**
 * Las mismas condiciones, escritas para una columna angosta.
 *
 * Sólo se usan al imprimir. La casilla "Condicion de Venta" del talonario mide
 * 18 % de la tabla y no envuelve —recorta con puntos suspensivos—, así que
 * "Cuenta corriente de 15 a 45 días" no entraba y lo que se perdía era el
 * plazo, que es todo lo que esa casilla tiene para decir. Son abreviaturas
 * corrientes en una factura; en la app se sigue leyendo el nombre completo.
 */
const ETIQUETA_CONDICION_COMPACTA: Partial<Record<CondicionVenta, string>> = {
  cuenta_corriente: 'Cta. cte.',
  transferencia: 'Transf. bancaria',
}

export function describirCondicionVenta(
  condicion: CondicionVenta | null,
  detalle?: string | null,
  opciones?: {
    /** Para el papel: nombres abreviados y el plazo como "15-45 días". */
    compacto?: boolean
  },
): string {
  if (!condicion) return ''
  const texto = String(detalle ?? '').trim()
  const compacto = opciones?.compacto === true

  if (condicion === 'otro') return texto || 'Otro'

  const nombre = compacto
    ? (ETIQUETA_CONDICION_COMPACTA[condicion] ?? ETIQUETA_CONDICION_VENTA[condicion])
    : ETIQUETA_CONDICION_VENTA[condicion]

  if (CONDICIONES_CON_PLAZO.includes(condicion)) {
    // El cheque es una LISTA de plazos —"a 15, 30, 45 y 60 días"—. Una nota vieja
    // guardada con el rango "15-45" no es una lista y cae al formato de abajo.
    if (condicion === 'cheque') {
      const plazos = plazosChequeDe(texto)
      if (plazos.length > 0) {
        // En el papel la casilla es angosta y recorta: compacto "15/30/45/60 d".
        // En la app, el nombre completo.
        return compacto
          ? `${nombre} ${plazos.join('/')} d`
          : `${nombre} a ${listaDiasEnTexto(plazos)} días`
      }
    }
    // La cuenta corriente es un vencimiento: cualquier plazo guardado —incluso
    // un rango viejo "0-15"— se lee como "a N días" (el "hasta").
    const paraLeer =
      condicion === 'cuenta_corriente' ? (plazoCuentaCorrienteNormalizado(texto) ?? texto) : texto
    // Un plazo fijo —"a 30 días"— se escribe igual en el papel angosto que
    // completo: ya es corto.
    const fijo = plazoFijoDeDias(paraLeer)
    if (fijo !== null) return `${nombre} a ${fijo} días`
    const plazo = plazoDePago(paraLeer)
    if (!plazo) return nombre
    return compacto
      ? `${nombre} ${plazo.desde}-${plazo.hasta} días`
      : `${nombre} de ${plazo.desde} a ${plazo.hasta} días`
  }

  return nombre
}

// ─────────────────────────────────────────────────────────────────────────────
// Formularios
// ─────────────────────────────────────────────────────────────────────────────

/** Encabezado de la nota: los datos del cliente. */
/*
 * El IVA salió de la nota de pedido.
 *
 * Vivía acá: la situación del cliente, la alícuota, la excepción de Tierra
 * del Fuego y el cálculo del total con impuesto. El papel decía tres cosas
 * distintas según a quién se le emitiera —el consumidor final lo llevaba
 * sumado adentro sin decirlo, el exento no lo llevaba, y el responsable
 * inscripto veía el neto y el total uno debajo del otro—, y eso obligaba a
 * que una nota de pedido supiera de impuestos para poder imprimir un número.
 *
 * Ahora cotiza el trabajo y nada más: un SUBTOTAL, con los descuentos ya
 * aplicados. El impuesto es cosa de la factura, que sale de otro sistema.
 *
 * La columna `notas_pedido.situacion_iva` queda en la base con lo que se
 * cargó los dos días que esto estuvo activo. No se borra: son nueve notas
 * reales y el dato no le molesta a nadie donde está.
 */

export interface FormularioNotaEncabezado {
  cliente_id: string | null
  cliente_codigo: string
  cliente_nombre: string
  cliente_cuit: string
  /**
   * A qué dirección/sucursal del cliente va el pedido.
   *
   * Un cliente puede tener la principal más lugares de entrega. Si tiene más de
   * una, el vendedor elige a cuál apunta la nota y el id queda guardado (para
   * reportar por sucursal); el texto de `datos_cliente` se arma con esa misma
   * dirección. Con una sola dirección es, sin más, la principal.
   */
  direccion_id: string | null
  /**
   * Con 2+ sucursales, elegir a cuál va el pedido es OBLIGATORIO: hasta que el
   * vendedor elija una, esto queda en true y el validador no deja seguir. Lo
   * maneja `PasoCliente` (se prende al elegir a mano un cliente con varias
   * direcciones —y ahí se vacía la zona, que sale de la sucursal elegida—, y se
   * apaga al elegir una). Es estado del formulario: no se guarda en la nota.
   */
  sucursal_pendiente?: boolean
  vendedor: string
  /**
   * El número que va en "Vendedor Nº". Sale del perfil, pero se puede corregir:
   * hay altas viejas sin código cargado y el comprobante lo necesita igual.
   */
  vendedor_numero: string
  /** El código de zona, que es lo que se imprime en la nota ("107"). */
  zona: string
  /**
   * Cuál de las zonas del catálogo se eligió. No se guarda: existe porque el
   * código no es único —el 121 está dos veces— y el selector tiene que saber
   * cuál de las dos está marcada.
   */
  zona_id: string
  datos_cliente: string
  datos_cliente_origen: 'texto' | 'voz'
  descripcion_herramienta: string
  descripcion_herramienta_origen: 'texto' | 'voz'
  /** true cuando el vendedor tocó "¿Es nuevo cliente?". */
  cliente_nuevo: boolean
  /**
   * true cuando el cliente existe en la base pero todavía es provisorio.
   *
   * La nota igual queda sin número: un código automático `P-000123` no es un
   * código de cliente, y ponerlo en un comprobante sería peor que dejarlo en
   * blanco.
   */
  cliente_provisorio: boolean
  /**
   * La provincia del domicilio del cliente.
   *
   * No se imprime: la necesita el cálculo del IVA, porque "exento" sólo vale en
   * Tierra del Fuego. Sale de la dirección principal cuando el cliente se elige
   * del buscador, y de Google cuando se lo acaba de crear.
   */
  cliente_provincia: string
  /**
   * Datos del cliente NUEVO a mano (sólo cuando `cliente_nuevo`): el vendedor los
   * escribe en campos separados, como en el alta, pero sin geolocalizar ni crear
   * la ficha. Se arman solos dentro de `datos_cliente` (lo que la oficina ya lee
   * para dar de alta al cliente y lo que sale impreso); no se guardan en columnas
   * propias. Vacíos para un cliente ya elegido o provisorio.
   */
  cliente_direccion: string
  cliente_contacto: string
  cliente_telefono: string
  cliente_email: string
}

export const ENCABEZADO_VACIO: FormularioNotaEncabezado = {
  cliente_id: null,
  cliente_codigo: '',
  cliente_nombre: '',
  cliente_cuit: '',
  direccion_id: null,
  sucursal_pendiente: false,
  vendedor: '',
  vendedor_numero: '',
  zona: '',
  zona_id: '',
  datos_cliente: '',
  datos_cliente_origen: 'texto',
  descripcion_herramienta: '',
  descripcion_herramienta_origen: 'texto',
  cliente_nuevo: false,
  cliente_provisorio: false,
  cliente_provincia: '',
  cliente_direccion: '',
  cliente_contacto: '',
  cliente_telefono: '',
  cliente_email: '',
}

/**
 * Arma el texto de "DATOS DEL CLIENTE" de un cliente nuevo cargado a mano, con
 * los campos separados que escribió el vendedor. Mismo formato que el que se
 * compone solo para un cliente ya elegido (nombre — dirección — Tel — email —
 * Contacto), para que la oficina lo lea igual y salga impreso igual. '' si no
 * cargó nada (ahí el campo de "datos" libre sigue valiendo).
 */
export function datosDeClienteNuevoAMano(
  enc: Pick<
    FormularioNotaEncabezado,
    'cliente_nombre' | 'cliente_direccion' | 'cliente_telefono' | 'cliente_email' | 'cliente_contacto'
  >,
): string {
  const tel = enc.cliente_telefono.trim()
  const contacto = enc.cliente_contacto.trim()
  return [
    enc.cliente_nombre.trim(),
    enc.cliente_direccion.trim(),
    tel ? `Tel ${tel}` : '',
    enc.cliente_email.trim(),
    contacto ? `Contacto: ${contacto}` : '',
  ]
    .filter(Boolean)
    .join(' — ')
}

// ─────────────────────────────────────────────────────────────────────────────
// Alta de cliente nuevo desde la nota de pedido
// ─────────────────────────────────────────────────────────────────────────────

export interface FormularioClienteNuevo {
  razon_social: string
  documento: string
  /** Dirección de ENTREGA: geolocalizada (Google/GPS). Es `direccion` + lat/lng. */
  direccion: string
  codigo_postal: string
  /** Nombre de la persona de contacto en el taller. */
  contacto_nombre: string
  /** Varios: el formulario los agrega de a uno con el botón ⊕. */
  telefonos: string[]
  email: string
  nombre_fantasia: string
  /** Domicilio fiscal (texto, para la factura). Opcional; puede diferir de la entrega. */
  direccion_fiscal: string
  lat: number | null
  lng: number | null
  google_place_id: string | null
  localidad: string | null
  provincia: string | null
}

export const CLIENTE_NUEVO_VACIO: FormularioClienteNuevo = {
  razon_social: '',
  documento: '',
  direccion: '',
  codigo_postal: '',
  contacto_nombre: '',
  telefonos: [''],
  email: '',
  nombre_fantasia: '',
  direccion_fiscal: '',
  lat: null,
  lng: null,
  google_place_id: null,
  localidad: null,
  provincia: null,
}

export type CampoClienteNuevo =
  | 'razon_social'
  | 'documento'
  | 'direccion'
  | 'codigo_postal'
  | 'contacto_nombre'
  | 'email'

/** 7 u 8 dígitos = DNI; 11 = CUIT. */
const SOLO_DIGITOS = /\D/g

export function validarClienteNuevo(
  form: FormularioClienteNuevo,
): ResultadoValidacion<CampoClienteNuevo> {
  const errores: Partial<Record<CampoClienteNuevo, string>> = {}

  const nombre = form.razon_social.trim()
  if (!nombre) errores.razon_social = 'Ingresá el nombre y apellido o la razón social'
  else if (nombre.length < 3) errores.razon_social = 'El nombre es demasiado corto'

  const doc = form.documento.replace(SOLO_DIGITOS, '')
  if (!doc) {
    errores.documento = 'Ingresá el DNI o el CUIT'
  } else if (doc.length !== 7 && doc.length !== 8 && doc.length !== 11) {
    // Es el error más común al tipear: conviene decir qué se esperaba.
    errores.documento = 'Un DNI tiene 7 u 8 dígitos y un CUIT 11'
  }

  if (!form.direccion.trim()) {
    errores.direccion = 'Ingresá la dirección del taller'
  } else if (form.lat === null || form.lng === null) {
    // Sin coordenadas el cliente sirve para la nota, pero no se lo puede meter
    // en un recorrido. Conviene resolverlo ahora y no cuando haga falta.
    errores.direccion = 'Elegí una dirección de la lista de sugerencias'
  }

  // El código postal es OPCIONAL: Google no siempre lo devuelve al geolocalizar
  // y no tenerlo no impide el alta (la base lo guarda null). Si vino algo
  // —autocompletado o tipeado— se valida el formato; vacío, se deja pasar.
  const cp = form.codigo_postal.trim()
  if (cp && !CODIGO_POSTAL.test(cp)) {
    errores.codigo_postal = 'El código postal no parece válido (ej. 1704 o B1704ARQ)'
  }

  if (!form.contacto_nombre.trim()) {
    errores.contacto_nombre = 'Ingresá el nombre del contacto'
  }

  // El email pasó a ser obligatorio: la oficina lo necesita para facturar y
  // avisar. (La dirección fiscal, en cambio, queda opcional.)
  const mail = form.email.trim()
  if (!mail) {
    errores.email = 'Ingresá el correo electrónico'
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
    errores.email = 'El correo no tiene un formato válido'
  }

  return { valido: Object.keys(errores).length === 0, errores }
}

/**
 * De dónde viene la fresa que se vende.
 *
 * No es un dato descriptivo: decide en qué nota de pedido cae. Las importadas
 * se cotizan en dólares y van con el resto de la venta; las de producción
 * nacional se facturan en pesos y llevan nota propia.
 */
// ─────────────────────────────────────────────────────────────────────────────
// El afilado de cuchillas
//
// Se cotiza por LARGO, no por unidad suelta ni por diente: la lista dice
// "AF X100 CUCHILLA PLANA HSS", y ese x100 son 100 milímetros de cuchilla. Una
// plana HSS de 640 mm son 6,4 tramos.
//
// Cuál de los seis códigos corresponde lo deciden tres respuestas, y ninguna
// es una medida. El perfilado sólo existe en las de dorso ranurado: una plana
// no se perfila y por eso ese par no tiene código.
// ─────────────────────────────────────────────────────────────────────────────

export type CuchillaTipo = 'plana' | 'dorso_ranurado'
export type CuchillaMaterial = 'hss' | 'md'
export type CuchillaTrabajo = 'afilado' | 'perfilado'

export const ETIQUETA_CUCHILLA_TIPO: Record<CuchillaTipo, string> = {
  plana: 'PLANA',
  dorso_ranurado: 'DORSO RANURADO',
}

export const ETIQUETA_CUCHILLA_MATERIAL: Record<CuchillaMaterial, string> = {
  hss: 'HSS (acero rápido)',
  md: 'M.D. (metal duro)',
}

export const ETIQUETA_CUCHILLA_TRABAJO: Record<CuchillaTrabajo, string> = {
  afilado: 'AFILADO',
  perfilado: 'PERFILADO',
}

/**
 * Las medidas que puede tener cada tipo de cuchilla.
 *
 * ─── Por qué hace falta ──────────────────────────────────────────────────────
 *
 * Porque el ancho y el espesor no son cualquier número: los decide el tipo. Una
 * cuchilla plana es de 30 ó 35 mm de ancho y no existe de otra medida; una de
 * dorso ranurado va de 40 a 70. Hasta ahora los dos campos se tipeaban libres y
 * las sugerencias salían del catálogo entero, así que al que estaba cargando una
 * plana la app le ofrecía los anchos de las de dorso ranurado y al revés.
 *
 * ─── De dónde salen los números ──────────────────────────────────────────────
 *
 * Del corte real de la lista de precios del 20/03/2026, contado sobre las 127
 * cuchillas que tiene cargadas:
 *
 *   plana (sub-rubros 040 y 041)           anchos 30 y 35
 *   dorso ranurado (sub-rubros 044 y 045)  anchos 40, 50, 55, 60 y 70
 *                                          espesores 4, 5, 6, 8 y 10
 *
 * ─── El espesor de las planas ────────────────────────────────────────────────
 *
 * Va 5 mm por indicación de la oficina, que es la que tiene la cuchilla en la
 * mano. La lista del 20/03/2026 dice 3 mm en las 69 —todas las descripciones
 * terminan en "x3", "100x30x3", "1080x35x3"— así que los dos no podían ser
 * ciertos y se resolvió a favor de la oficina.
 *
 * Las 69 filas de `catalogo_medidas` quedaron corregidas en la migración
 * 20260902135928, que deja escrito de dónde sale el número. `catalogo_articulos`
 * no se tocó: ahí vive la copia del documento, y tiene que seguir diciendo lo
 * que dice el papel.
 *
 * No cambia ningún precio: el afilado de cuchilla se cobra por cada 100 mm de
 * LARGO. El espesor es un dato para el taller.
 */
export const MEDIDAS_POR_TIPO_CUCHILLA: Record<CuchillaTipo, { anchos: number[]; espesores: number[] }> = {
  plana: { anchos: [30, 35], espesores: [5] },
  dorso_ranurado: { anchos: [40, 50, 55, 60, 70], espesores: [4, 5, 6, 8, 10] },
}

/**
 * Las medidas del tipo elegido, o `null` si todavía no eligió.
 *
 * Sin tipo no se sugiere nada: mostrar las de los dos juntas es justamente lo
 * que se vino a arreglar.
 */
export function medidasDeLaCuchilla(
  tipo: CuchillaTipo | null,
): { anchos: number[]; espesores: number[] } | null {
  return tipo ? MEDIDAS_POR_TIPO_CUCHILLA[tipo] : null
}

/** Los milímetros que cubre el precio de lista de un afilado de cuchilla. */
export const TRAMO_CUCHILLA_MM = 100

/**
 * Lo que cuesta afilar cuchillas, en la moneda del precio de lista.
 *
 * `precioPorTramo` es el de la lista —por cada 100 mm— y el largo dice cuántos
 * tramos entran. No se redondea a tramos enteros: media cuchilla de 50 mm es
 * medio tramo, no uno.
 */
export function totalAfiladoCuchilla(
  precioPorTramo: number,
  largoMm: number,
  unidades: number,
): number {
  if (!Number.isFinite(precioPorTramo) || !Number.isFinite(largoMm)) return 0
  if (precioPorTramo <= 0 || largoMm <= 0) return 0
  const cuantas = Number.isFinite(unidades) && unidades > 0 ? unidades : 1
  return redondear((precioPorTramo * largoMm * cuantas) / TRAMO_CUCHILLA_MM)
}

export type OrigenFresa = 'nacional' | 'importada'

export const ETIQUETA_ORIGEN_FRESA: Record<OrigenFresa, string> = {
  nacional: 'PRODUCCIÓN NACIONAL',
  importada: 'IMPORTADA',
}

/** Un renglón de la nota. Los campos que no apliquen quedan vacíos. */
export interface FormularioItemNota {
  servicio: TipoServicio
  /**
   * El servicio que tenía el renglón antes de que los dientes rotos lo pasaran
   * a RECTIFICADO.
   *
   * Existe para poder volver atrás: si el vendedor destilda "tiene dientes
   * rotos", el renglón recupera el servicio que había elegido. Sin esto no
   * habría forma de distinguir un rectificado que puso la app de uno que el
   * vendedor eligió a propósito, y destildar lo dejaría rectificado para
   * siempre.
   */
  servicio_antes_de_rotos: TipoServicio | null
  /**
   * En qué máquina trabaja la herramienta.
   *
   * Va en la descripción general de la nota —"AFILADO de SIERRAS para
   * ESCUADRADORA"— porque es lo que le dice al taller de qué pieza se trata
   * cuando dos herramientas comparten medidas.
   */
  maquina: string
  /**
   * ¿La operación de este renglón la eligió el vendedor?
   *
   * Cuando la nota lleva una sola operación no hay nada que elegir y esto no se
   * mira. Cuando lleva varias —afilado y venta en la misma visita— el renglón
   * nuevo arrancaba en la primera de la lista y el desplegable aparecía ya
   * resuelto: el vendedor cargaba una venta adentro de un renglón de afilado
   * sin enterarse. `servicio` sigue teniendo un valor siempre —de él dependen
   * los campos que se dibujan— pero mientras esto sea false la pantalla lo
   * muestra sin elegir y el validador lo pide.
   */
  servicio_elegido: boolean
  herramienta: Herramienta | null

  /**
   * En un RECLAMO, sobre qué trabajo se reclama.
   *
   * El reclamo es sobre algo que ya hicimos —un afilado que volvió mal, una
   * reparación que no cerró, o una herramienta vendida que vino fallada—, así
   * que además de qué pieza es hay que decir por qué se reclama. Sólo se usa
   * cuando `servicio === 'reclamo'`; el valor `venta` acá significa "vino
   * fallada".
   */
  servicio_reclamado: TipoServicio | null

  // Venta
  codigo_herramienta: string
  unidades: string
  precio: string
  /** Sólo en la venta de fresas: define en qué nota de pedido cae. */
  origen_fresa: OrigenFresa | null
  /**
   * En qué moneda está `precio`.
   *
   * Media lista de precios está en dólares, y ahí el renglón se cotiza en
   * dólares —precio unitario × unidades, todo en U$S— con el tipo de cambio
   * impreso en la nota para convertir. Convertirlo nosotros a pesos escondería
   * el precio de lista, que es el que el cliente reconoce.
   */
  moneda: Moneda

  // Comunes de servicio
  cantidad: string
  /**
   * Lo que sale impreso en la columna "Descripción" del talonario.
   *
   * Es corta a propósito —"SC nueva", "Fresa"— porque esa columna tiene el
   * ancho que tiene: el renglón del papel entra en una línea. Lo que identifica
   * al artículo con precisión es el código, que va en su propia columna, y las
   * medidas, que van en la técnica.
   */
  descripcion: string
  /**
   * El texto largo de la lista de precios, tal cual viene.
   *
   * No se imprime: sirve para mostrar en pantalla qué se eligió y para leerle
   * las características (diámetro, ancho de corte, dientes). Antes se copiaba
   * a `descripcion` y llenaba el renglón de la nota con una línea de catálogo.
   */
  descripcion_catalogo: string
  cantidad_dientes: string
  codigos_computo: string[]
  /**
   * El código de cómputo que el vendedor confirmó como correcto, o `null`.
   *
   * El código se propone solo por la medida —y en las sierras finas de 3,1 y
   * 3,2 mm se fuerza el 8001, ver la regla en el formulario—, así que puede
   * quedar puesto uno que no es el del trabajo. Para que un código propuesto no
   * se imprima sin que nadie lo haya mirado, el renglón no se cierra hasta que
   * el vendedor lo confirme.
   *
   * Guarda el código confirmado y no un sí/no: si después cambia el código, deja
   * de coincidir con `codigos_computo[0]` y la confirmación se cae sola, sin que
   * haya que acordarse de apagarla en cada lugar que toca el código.
   */
  codigo_confirmado: string | null
  precio_por_diente: string
  precio_total: string

  // Medidas
  diametro_exterior: string
  /**
   * El agujero. **Opcional**: la lista de precios ya lo trae, y lo normal es
   * que la herramienta venga con el de fábrica.
   *
   * Se carga sólo cuando difiere, que es justamente el dato que importa: más
   * grande significa que la agrandaron, más chico que lleva buje reductor. Ver
   * `ajusteDeAgujero`.
   */
  diametro_interior: string
  /** El de fábrica, que trae el catálogo. No lo tipea nadie. */
  diametro_interior_catalogo: string
  /**
   * El agujero que hay que DEJARLE: sólo en el mecanizado.
   *
   * Es el otro extremo del trabajo —el `diametro_interior` es el que la pieza
   * tiene hoy, éste es el que va a tener—. De comparar los dos sale la operación
   * (más chico → buje, más grande → agrandado) y, con la herramienta, el código.
   * Ver `operacionMecanizado` y `codigoMecanizado`.
   */
  diametro_interior_destino: string
  diametro: string
  ancho_corte: string
  largo: string
  ancho: string
  /**
   * El desarrollo de la sierra sin fin, en METROS (con decimales): el largo de
   * la hoja desplegada. Los metros que se cobran son las hojas (`cantidad`) ×
   * este desarrollo, y el total es el precio por metro (el del ancho) × esos
   * metros. Sólo en los renglones de SIERRA SIN FIN.
   */
  desarrollo: string
  largo_util: string
  espesor: string
  paso: string

  /**
   * A qué largo se rebaja la cuchilla.
   *
   * Sólo en los renglones de REBAJE. El `largo` es el que tiene la cuchilla hoy
   * y éste es el que va a tener cuando vuelva: los dos hacen falta para
   * cotizar, porque el trabajo es la diferencia.
   */
  largo_rebajado: string

  /**
   * Sierra o incisor.
   *
   * Sólo en los renglones de SIERRAS. No toca el código de cómputo —los dos
   * salen de la misma lista por ancho de corte— pero sí cambia con qué nombre
   * sale el renglón en la hoja. Ver `SierraClase`.
   */
  sierra_clase: SierraClase | null

  /**
   * La marca de la sierra —"Freud", "Shark", o una escrita a mano—.
   *
   * Sólo en sierras. En una venta se completa sola por el código elegido (ver
   * `marcaDeCodigo`) y queda editable; en afilado, rectificado y reclamo la elige
   * el vendedor, porque la trae el cliente. Se pega a la descripción del renglón
   * ("S.C. Freud"). Opcional: la sierra puede venir sin marca.
   */
  sierra_marca: string | null

  /**
   * Qué tipo de pieza es, dentro de su herramienta.
   *
   * Guarda el mismo valor que `catalogo_medidas.geometria`, así que el renglón
   * y el catálogo hablan el mismo idioma. Sale de `TIPOS_DE_PIEZA`; por ahora
   * lo tienen las fresas y los cabezales, y las demás herramientas no muestran
   * el campo.
   */
  tipo_pieza: string | null

  /**
   * Este cabezal es un portacuchillas y se afila como cuchillas.
   *
   * Un cabezal portacuchillas entra como cabezal —eso es lo que trae el
   * cliente— pero lo que se afila son sus cuchillas, y en la lista de precios el
   * afilado de cuchilla se cotiza por largo, no por diente. Con esto en `true`
   * el renglón toma la forma y la cuenta de una cuchilla suelta (tipo, material,
   * trabajo, largo × cada 100 mm) en vez de la del cabezal entero. Sólo cuenta
   * en el afilado; ver `cabezalAfiladoComoCuchilla`.
   */
  cabezal_de_cuchillas: boolean

  // Mechas
  tipo_mecha: TipoMecha | null

  /**
   * De qué material es el filo, y cuántos filos tiene.
   *
   * No son medidas: son las dos respuestas que, junto con el tipo, eligen el
   * código de afilado. Van fuera de `CAMPOS_POR_HERRAMIENTA` como las tres del
   * afilado de cuchilla, porque no se tipean ni se validan de a una: lo que se
   * exige es el código, y sin contestarlas no hay código.
   *
   * Los filos sólo se piden en las integrales, que es donde cambian el precio.
   */
  mecha_material: MaterialMecha | null
  mecha_dientes: string
  /**
   * Qué se afila en una mecha integral: la punta, la hélice o las dos.
   *
   * Sólo cuenta en las integrales de metal duro (códigos 10101/10102/10103): es
   * lo que el taller necesita saber para trabajar sobre el filo correcto. En el
   * resto de las mechas no se pregunta y queda en `null`. Ver `AfiladoMecha` y
   * `pideTipoAfiladoMecha`.
   */
  mecha_afilado: AfiladoMecha | null
  mano: ManoMecha | null

  // Si/No con "no" por defecto, como pidieron
  dientes_rotos: boolean
  afilado_reparacion: boolean

  // ── Dientes rotos ─────────────────────────────────────────────────────────
  //
  // Un diente roto no se afila: se descuenta del total a afilar. Y si además
  // se lo repara, esa reparación se cobra aparte, con su propio código de
  // cómputo —el de reparación por ancho de corte— y su propio precio.
  /** Cuántos, en números. Sólo cuenta si `dientes_rotos` está en sí. */
  dientes_rotos_cantidad: string
  /**
   * `null` mientras no lo contesten: es una pregunta que cambia el precio, así
   * que no puede tener un default silencioso.
   */
  reparar_dientes: boolean | null
  /** Código de cómputo de la reparación. Se busca solo por el ancho de corte. */
  codigo_reparacion: string
  precio_reparacion_por_diente: string

  // ── Rascadores ────────────────────────────────────────────────────────────
  //
  // Las sierras de máquina múltiple —las Franzoi entre ellas— llevan, además de
  // los dientes, unos rascadores, y la lista los anuncia juntos: "Z=18+4" son
  // 18 dientes y 4 rascadores. Se afilan los dos pero NO valen lo mismo: el
  // diente sale $ 248,85 y el rascador $ 319,95, cada uno con su código. Meter
  // los 22 al precio del diente cobraría de menos todas las veces.
  //
  // Van en un campo aparte y no adentro del de dientes: "18+4" habría que
  // interpretarlo, y un dedo de más en el signo cambia la cuenta sin avisar.
  /** Cuántos rascadores tiene la pieza. Vacío en las que no llevan. */
  rascadores: string
  /** Código de cómputo del afilado del rascador. Se busca solo. */
  codigo_rascador: string
  precio_rascador_unitario: string

  // ── Trabajos que no se cobran ─────────────────────────────────────────────
  //
  // Se marcan al elegir el código: la lista de precios lo dice en la
  // descripción ("AFILADO S.C. SIN CARGO"). Es una marca y no un precio porque
  // el importe no se multiplica: son $ 0,10 la nota entera, no por diente.
  // ── El afilado de cuchillas ───────────────────────────────────────────────
  //
  // El código no sale de una medida sino de tres respuestas. El largo no
  // elige: multiplica, porque el precio de la lista es por cada 100 mm.
  /** Plana o de dorso ranurado. */
  cuchilla_tipo: CuchillaTipo | null
  /** Acero rápido o metal duro. */
  cuchilla_material: CuchillaMaterial | null
  /** Afilar o perfilar. El perfilado sólo existe en las de dorso ranurado. */
  cuchilla_trabajo: CuchillaTrabajo | null

  /** El trabajo principal del renglón va sin cargo. */
  sin_cargo: boolean
  /** La reparación de los dientes rotos va sin cargo. Se decide aparte. */
  reparacion_sin_cargo: boolean

  // ── Descuento ─────────────────────────────────────────────────────────────
  //
  // Antes esto era otra cosa: una casilla PROMOCIÓN con un texto libre al lado
  // ("llevando 3") que no tocaba ningún precio. Se guardaba, se mostraba como
  // pastilla en el detalle y no llegaba nunca al papel. Ahora es plata.
  //
  // Vale en TODOS los renglones, no sólo en los de venta: un cliente grande
  // negocia el afilado igual que la sierra.
  //
  // Son dos campos y no uno porque la casilla es el interruptor —el desplegable
  // recién aparece cuando la marcan— y porque un porcentaje en cero tiene que
  // poder distinguirse de "no hay descuento".
  /** Si el renglón lleva descuento. */
  promocion: boolean
  /** El porcentaje elegido, como texto: '5', '10' … '65'. Vacío si no hay. */
  descuento: string
}

/**
 * Los descuentos que el vendedor puede elegir: de 5 en 5, hasta 65 %.
 *
 * Es una lista cerrada y no un campo libre a propósito. Un descuento tipeado a
 * mano admite el 7 %, el 12,5 % y el 110 %, y los tres terminan en una nota que
 * la oficina tiene que salir a preguntar. De 5 en 5 también es como se habla:
 * nadie negocia un 13 %.
 *
 * El tope es 65 y no 100: regalar el renglón entero no es un descuento, es un
 * trabajo sin cargo, y para eso el sistema ya tiene su propia marca —que
 * además se imprime distinto y no se multiplica.
 */
export const DESCUENTOS_DISPONIBLES: number[] = Array.from({ length: 13 }, (_, i) => (i + 1) * 5)

/** El máximo que admite el desplegable. Fuera de esto el número no es válido. */
export const DESCUENTO_MAXIMO = DESCUENTOS_DISPONIBLES[DESCUENTOS_DISPONIBLES.length - 1]

/**
 * El porcentaje efectivo de un renglón: 0 si no tiene descuento o es inválido.
 *
 * Se acota acá y no en cada consumidor porque el número viaja como texto desde
 * el formulario y como `numeric` desde la base, y las dos vías pueden traer
 * cualquier cosa. Un descuento que no se pueda creer vale cero: cobrar de más
 * es un reclamo, cobrar de menos por un dato corrupto es una pérdida muda.
 */
export function descuentoDelRenglon(item: FormularioItemNota): number {
  if (!item.promocion) return 0
  const n = aNumero(item.descuento)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(n, DESCUENTO_MAXIMO)
}

export const ITEM_VACIO: FormularioItemNota = {
  servicio: 'afilado',
  servicio_antes_de_rotos: null,
  maquina: '',
  servicio_elegido: false,
  herramienta: null,
  servicio_reclamado: null,
  codigo_herramienta: '',
  unidades: '',
  precio: '',
  origen_fresa: null,
  moneda: 'ARS',
  cantidad: '',
  descripcion: '',
  descripcion_catalogo: '',
  cantidad_dientes: '',
  codigos_computo: [],
  codigo_confirmado: null,
  precio_por_diente: '',
  precio_total: '',
  diametro_exterior: '',
  diametro_interior: '',
  diametro_interior_catalogo: '',
  diametro_interior_destino: '',
  diametro: '',
  ancho_corte: '',
  largo: '',
  ancho: '',
  desarrollo: '',
  largo_util: '',
  espesor: '',
  paso: '',
  largo_rebajado: '',
  sierra_clase: null,
  sierra_marca: null,
  tipo_pieza: null,
  cabezal_de_cuchillas: false,
  tipo_mecha: null,
  mecha_material: null,
  mecha_dientes: '',
  mecha_afilado: null,
  mano: null,
  dientes_rotos: false,
  afilado_reparacion: false,
  dientes_rotos_cantidad: '',
  reparar_dientes: null,
  codigo_reparacion: '',
  precio_reparacion_por_diente: '',
  rascadores: '',
  codigo_rascador: '',
  precio_rascador_unitario: '',
  cuchilla_tipo: null,
  cuchilla_material: null,
  cuchilla_trabajo: null,
  sin_cargo: false,
  reparacion_sin_cargo: false,
  promocion: false,
  descuento: '',
}

// ─────────────────────────────────────────────────────────────────────────────
// Validación
// ─────────────────────────────────────────────────────────────────────────────

const ETIQUETA_CAMPO: Record<CampoItem, string> = {
  cantidad: 'la cantidad',
  diametro_exterior: 'el diámetro exterior',
  diametro_interior: 'el diámetro interior',
  diametro_interior_destino: 'el diámetro interior a hacer',
  diametro: 'el diámetro',
  ancho_corte: 'el ancho de corte',
  largo: 'el largo',
  ancho: 'el ancho',
  desarrollo: 'el desarrollo (en metros)',
  largo_util: 'el largo útil',
  largo_rebajado: 'a qué largo se rebaja',
  espesor: 'el espesor',
  paso: 'el paso',
  descripcion: 'la descripción',
  cantidad_dientes: 'la cantidad de dientes',
  sierra_clase: 'si es sierra o incisor',
  sierra_marca: 'la marca',
  tipo_pieza: 'el tipo de pieza',
  tipo_mecha: 'el tipo de mecha',
  mano: 'si es derecha o izquierda',
  dientes_rotos: '',
  dientes_rotos_cantidad: 'cuántos dientes están rotos',
  reparar_dientes: 'si querés reparar los dientes',
  rascadores: 'cuántos rascadores tiene',
  afilado_reparacion: '',
  codigos_computo: 'el código de cómputo',
  precio_por_diente: 'el precio por diente',
  precio_total: 'el precio total',
}

/**
 * Campos que el validador no exige por sí solos.
 *
 * Los Si/No tienen "no" por defecto, así que nunca están "sin completar". Los
 * dos de dientes rotos sí se exigen, pero condicionalmente —sólo cuando el
 * vendedor marcó que hay dientes rotos— y esa regla está escrita aparte.
 */
const NO_OBLIGATORIOS: CampoItem[] = [
  // La marca es opcional: la sierra puede venir sin marca o el vendedor no
  // saberla. Se ofrece, no se exige.
  'sierra_marca',
  // La mayoría de las sierras no lleva rascadores: se pregunta por si acaso y
  // vacío quiere decir que no tiene, que es el caso normal.
  'rascadores',
  'dientes_rotos',
  'afilado_reparacion',
  'dientes_rotos_cantidad',
  'reparar_dientes',
  // El agujero lo trae la lista de precios: sólo se carga cuando difiere del
  // de fábrica. Exigirlo sería pedir que copien un dato que ya tenemos.
  'diametro_interior',
  // La descripción ya no se muestra ni se tipea: se arma sola y sale impresa
  // igual (y si queda vacía, el papel cae al código de la herramienta). Dejó de
  // ser un campo obligatorio del formulario.
  'descripcion',
]

function esNumeroValido(v: string): boolean {
  // Vale lo mismo que lee `aNumero`: un precio escrito a la argentina con
  // separador de miles ("1.234,56") que `aNumero` entiende no puede quedar
  // rechazado acá, o el vendedor no puede guardar la nota con un precio válido.
  return aNumero(v) > 0
}

const CAMPOS_NUMERICOS = new Set<CampoItem>([
  'cantidad', 'diametro_exterior', 'diametro_interior', 'diametro_interior_destino',
  'diametro', 'ancho_corte',
  'largo', 'ancho', 'desarrollo', 'largo_util', 'largo_rebajado', 'espesor', 'paso', 'cantidad_dientes',
  'precio_por_diente', 'precio_total', 'dientes_rotos_cantidad',
])

export interface OpcionesValidacionItem {
  /**
   * La nota lleva más de una operación, así que cuál le toca a este renglón es
   * una pregunta de verdad y hay que contestarla.
   */
  pedirServicio?: boolean
  /**
   * ¿Hay que tener confirmado el código de cómputo para que el renglón valga?
   *
   * El vendedor pidió confirmar el código "para poder continuar" —o sea, para
   * CERRAR la nota (CONTINUAR de la página de renglones, CREAR)—. Pero agregar
   * OTRO renglón no es continuar: exigir la confirmación ahí lo dejaba trabado
   * ("no me deja agregar el tercer ítem") y lo empujaba a partir el pedido en
   * dos notas. Así que al sumar un renglón esto va en `false`: se puede seguir
   * cargando sin confirmar, y la confirmación se exige recién al salir de la
   * página (donde `validarRenglones` lo deja en `true`, su valor por defecto).
   */
  exigirConfirmacionCodigo?: boolean
}

export function validarItemNota(
  item: FormularioItemNota,
  opciones: OpcionesValidacionItem = {},
): ResultadoValidacion<string> {
  const errores: Record<string, string> = {}

  // El descuento se controla acá arriba, antes de bifurcar por servicio: vale
  // en la venta y en el afilado por igual, y las dos ramas de abajo terminan en
  // su propio `return`. Puesto en una sola, la otra dejaba pasar un renglón con
  // la casilla marcada y sin porcentaje.
  //
  // El reclamo queda afuera: va siempre sin cargo, así que no lleva promoción ni
  // descuento, y su pantalla ni siquiera dibuja la casilla. Sin esta excepción,
  // un renglón que venía de venta con la promo tildada y sin % y se pasa a
  // reclamo quedaba inválido por un campo que ya no se ve —imposible de arreglar.
  if (item.servicio !== 'reclamo' && item.promocion && descuentoDelRenglon(item) <= 0) {
    errores.descuento = 'Elegí cuánto descuento lleva'
  }

  // Se pide antes que nada: de la operación dependen la herramienta y los
  // campos, así que marcar errores de campos que todavía no se sabe si
  // corresponden sería mandar a completar cosas al pedo.
  if (opciones.pedirServicio && !item.servicio_elegido) {
    errores.servicio = 'Elegí con qué operación va este renglón'
    return { valido: false, errores }
  }

  if (esRenglonDeArticulo(item.servicio)) {
    const esVenta = item.servicio === 'venta'
    if (!item.herramienta) {
      errores.herramienta = esVenta ? 'Elegí qué se vende' : 'Elegí qué se reclama'
    }
    // En un reclamo hay que decir sobre qué trabajo es: un afilado que volvió
    // mal no es lo mismo que una herramienta que vino fallada.
    if (!esVenta && !item.servicio_reclamado) {
      errores.servicio_reclamado = 'Elegí por qué se reclama'
    }
    // De qué origen es la fresa decide en qué nota de pedido cae: sin eso no se
    // puede armar el comprobante. Sólo en la venta: un reclamo cae en la nota de
    // servicio (en pesos) sea la fresa nacional o importada, así que no importa.
    if (esVenta && item.herramienta === 'fresa' && !item.origen_fresa) {
      errores.origen_fresa = 'Indicá si la fresa es de producción nacional o importada'
    }
    if (!item.codigo_herramienta.trim()) {
      errores.codigo_herramienta = 'Ingresá el código de la herramienta'
    }
    if (!esNumeroValido(item.unidades)) {
      errores.unidades = 'Ingresá cuántas unidades'
    }
    // El precio sólo se exige en la venta: el reclamo va siempre sin cargo.
    if (esVenta && !esNumeroValido(item.precio)) {
      errores.precio = 'Ingresá el precio unitario'
    }
    return { valido: Object.keys(errores).length === 0, errores }
  }

  if (!item.herramienta) {
    errores.herramienta = 'Elegí la herramienta'
    return { valido: false, errores }
  }

  // ── Mecanizado del agujero ──────────────────────────────────────────────────
  // El diámetro interior que la pieza tiene HOY no es opcional acá —sí lo es en
  // el afilado, por eso está en NO_OBLIGATORIOS—: es uno de los dos extremos del
  // trabajo. El destino lo exige el recorrido de campos (numérico, obligatorio);
  // acá se controla que exista una operación posible, o sea que los dos agujeros
  // sean distintos: achicarlo o agrandarlo hasta la misma medida no es un trabajo.
  if (item.servicio === 'mecanizado') {
    if (!esNumeroValido(item.diametro_interior)) {
      errores.diametro_interior = 'Elegí el diámetro interior que tiene hoy'
    } else if (
      esNumeroValido(item.diametro_interior_destino) &&
      operacionMecanizado(
        aNumero(item.diametro_interior),
        aNumero(item.diametro_interior_destino),
      ) === null
    ) {
      errores.diametro_interior_destino =
        'El diámetro a hacer tiene que ser distinto del que tiene hoy (más chico lleva buje, más grande se agranda)'
    }
  }

  // ── Dientes rotos ─────────────────────────────────────────────────────────
  // Se valida aparte porque es condicional: los campos existen siempre pero
  // sólo se exigen cuando el vendedor marcó que hay dientes rotos.
  if (item.dientes_rotos && camposDelItem(item).includes('dientes_rotos')) {
    const rotos = aNumero(item.dientes_rotos_cantidad)
    const totales = aNumero(item.cantidad_dientes) * Math.max(1, aNumero(item.cantidad))

    if (!esNumeroValido(item.dientes_rotos_cantidad)) {
      errores.dientes_rotos_cantidad = 'Ingresá cuántos dientes están rotos'
    } else if (totales > 0 && rotos > totales) {
      // Restar más dientes de los que hay dejaría el renglón en negativo.
      errores.dientes_rotos_cantidad = `No pueden ser más de ${totales}, que es el total de dientes`
    }

    if (item.reparar_dientes === null) {
      errores.reparar_dientes = 'Contestá si querés reparar los dientes'
    }
    /**
     * Reparar los dientes es un trabajo aparte, y sin su código no se puede
     * cobrar: la línea saldría con cantidad y sin precio.
     *
     * Se busca solo apenas contestan que sí; este error es para el caso en que
     * el catálogo no tenga ninguno para esa medida.
     */
    if (item.reparar_dientes === true && !item.codigo_reparacion.trim()) {
      errores.codigo_reparacion =
        'Falta el código de cómputo de la reparación. Completá el ancho de corte para que se busque solo.'
    }
  }

  for (const campo of camposDelItem(item)) {
    if (NO_OBLIGATORIOS.includes(campo)) continue

    /*
     * Sierra o incisor: sin respuesta por defecto, y por eso se exige.
     *
     * Poner "sierra" de arranque dejaría la nota igual que antes —todo entra
     * como sierra circular— con el agravante de que ahora afirmaría que
     * alguien lo miró. Son dos discos distintos y la fábrica los trata
     * distinto.
     */
    if (campo === 'sierra_clase') {
      if (!item.sierra_clase) {
        errores.sierra_clase = 'Aclará si es una sierra o un incisor'
      }
      continue
    }

    // El tipo se elige de una lista, no se tipea: el mensaje tiene que decir
    // "elegí" y nombrar la pieza, que es lo que el vendedor tiene en la mano.
    if (campo === 'tipo_pieza') {
      if (!item.tipo_pieza) {
        errores.tipo_pieza = `Elegí qué tipo de ${unaPieza(item.herramienta)} es`
      }
      continue
    }

    // La mano sólo se pide en las mechas que la tienen.
    if (campo === 'mano') {
      const pide = item.tipo_mecha && MECHAS_CON_MANO.includes(item.tipo_mecha)
      if (pide && !item.mano) errores.mano = 'Indicá si es derecha o izquierda'
      continue
    }

    if (campo === 'codigos_computo') {
      /*
       * El REBAJE va sin código, y no es un olvido.
       *
       * No existe ninguno: no figura en la lista de cuchillas ni en la de
       * afilado y reparación, y el precio se cotiza a mano cada vez. Exigirlo
       * obligaba al vendedor a poner cualquiera con tal de guardar, y eso fue
       * lo que pasó: hay una nota con el código de un CABEZAL en el renglón de
       * rebaje, y dos cotizadas con la tarifa del afilado. La oficina le pone
       * el código al facturar.
       */
      if (item.servicio === 'rebaje') continue
      // El mecanizado no pide confirmación del código: no se propone por medida
      // ni hay ambigüedad —sale fijo de la herramienta y la operación—, así que
      // sólo se exige que esté puesto (lo resuelve el selector con los dos
      // diámetros). Exigir el tilde de confirmación sería fricción sin nada que
      // revisar.
      if (item.servicio === 'mecanizado') {
        if (item.codigos_computo.length === 0) {
          errores.codigos_computo =
            'Falta el código del mecanizado. Completá el diámetro interior que tiene y el que hay que hacer.'
        }
        continue
      }
      if (item.codigos_computo.length === 0) {
        errores.codigos_computo =
          'Falta el código de cómputo. Completá la medida para que se busque solo, o elegilo de la lista.'
      } else if (
        opciones.exigirConfirmacionCodigo !== false &&
        item.codigo_confirmado !== item.codigos_computo[0]
      ) {
        /*
         * El código se propone solo (y en las sierras finas se fuerza el 8001):
         * para que uno propuesto no se imprima sin que nadie lo mire, el renglón
         * no se cierra hasta que el vendedor toque la casilla de confirmación.
         * Al cambiar el código la confirmación se cae sola —`codigo_confirmado`
         * deja de coincidir— y hay que volver a confirmarlo.
         */
        errores.codigos_computo =
          'Confirmá el código de cómputo para continuar: revisá que sea el correcto y tocá la casilla.'
      }
      // En las integrales de metal duro (10101/10102/10103) falta decir QUÉ se
      // afila: punta, hélice o las dos. El taller lo necesita para trabajar sobre
      // el filo correcto, así que se exige igual que el código. En el resto de las
      // mechas la pregunta no aparece y no se valida.
      if (pideTipoAfiladoMecha(item.codigos_computo[0]) && !item.mecha_afilado) {
        errores.mecha_afilado = 'Elegí qué se afila: punta, hélice o punta y hélice.'
      }
      continue
    }

    // A qué largo se rebaja: sólo se pide —y sólo tiene sentido— en un rebaje.
    if (campo === 'largo_rebajado') {
      if (item.servicio !== 'rebaje') continue
      if (!esNumeroValido(item.largo_rebajado)) {
        errores.largo_rebajado = 'Ingresá a qué largo se rebaja'
      } else if (aNumero(item.largo_rebajado) >= aNumero(item.largo)) {
        // Rebajar es sacar material: el largo de vuelta tiene que ser menor.
        errores.largo_rebajado = 'Tiene que ser menor que el largo que tiene hoy'
      }
      continue
    }

    // El precio total no se tipea: sale de la cuenta. Se valida el resultado y
    // no el casillero, porque el casillero puede estar todavía vacío mientras
    // el formulario termina de calcular y eso no es un error del vendedor.
    if (campo === 'precio_total') {
      /*
       * El REBAJE va A COTIZAR, sin importe.
       *
       * No hay tarifa en ninguna lista —por eso tampoco tiene código— y el
       * precio no lo pone el vendedor parado en el taller: lo cotiza la
       * oficina, mirando cuánto material hay que sacar. Exigirle un número acá
       * lo obligaba a inventar uno, y un importe inventado en un comprobante
       * es peor que un renglón que dice que falta cotizarlo.
       *
       * La nota se guarda igual y el renglón suma cero al total.
       */
      if (item.servicio === 'rebaje') continue
      if (totalDelRenglon(item) <= 0) {
        errores.precio_total = 'Falta el precio total. Revisá el precio y las cantidades.'
      }
      continue
    }

    const valor = (item as unknown as Record<string, string>)[campo] ?? ''

    if (CAMPOS_NUMERICOS.has(campo)) {
      if (!esNumeroValido(valor)) {
        errores[campo] = `Ingresá ${ETIQUETA_CAMPO[campo]}`
      }
    } else if (!String(valor).trim()) {
      errores[campo] = `Ingresá ${ETIQUETA_CAMPO[campo]}`
    }
  }

  return { valido: Object.keys(errores).length === 0, errores }
}

// ─────────────────────────────────────────────────────────────────────────────
// Varios renglones en una misma nota
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Un renglón en blanco para el mismo servicio.
 *
 * Conserva la herramienta cuando se pidió "sumar otra mecha" y la deja sin
 * elegir cuando se agrega una distinta. Nada más se copia: repetir el diámetro
 * de la mecha anterior sería adivinar, y un valor heredado sin querer es más
 * difícil de ver que uno vacío.
 */
/**
 * El servicio que le corresponde a una herramienta, normalizado.
 *
 * En la FRESA el trabajo normal es RECTIFICAR el diámetro exterior (9xxx "AFIL.
 * D.EXT."), no el afilado de la cara del diente (9101-9110): por eso un afilado
 * de fresa se trata como rectificado —misma plata, el código 9xxx correcto— y la
 * palabra "afilado" no aparece para fresas, dice "rectificado".
 *
 * La REPARACIÓN (reponer dientes, 7xxx "REP. DTE.") es OTRO trabajo y SE RESPETA:
 * NO se pisa a rectificado. Si el vendedor elige "reparación" tiene que ver los
 * códigos de reparación (7701-7703), no los de rectificado. Antes esto se
 * colapsaba y la reparación mostraba códigos 9xxx —el bug que reportó el dueño—.
 *
 * La regla vive en UN solo lugar: la usan `renglonNuevo`, `cambiarItem`, la
 * normalización al reabrir y el efecto de los renglones, para que afilado→
 * rectificado no se escape por ningún camino (y reparación quede intacta).
 */
export function servicioNormalizadoDeFresa(
  herramienta: Herramienta | null,
  servicio: TipoServicio,
): TipoServicio {
  return herramienta === 'fresa' && servicio === 'afilado' ? 'rectificado' : servicio
}

/**
 * Pasa una lista de renglones por `servicioNormalizadoDeFresa`, para usar al
 * REABRIR una nota (corrección o borrador): una fresa guardada en afilado vuelve
 * a rectificado (la reparación guardada se respeta tal cual), y se limpia un
 * `servicio_antes_de_rotos` en 'afilado' —que si no repondría ese servicio viejo
 * al destildar "¿tiene dientes rotos?"—.
 */
export function normalizarItemsDeFresa(items: FormularioItemNota[]): FormularioItemNota[] {
  return items.map((it) => {
    const servicio = servicioNormalizadoDeFresa(it.herramienta, it.servicio)
    if (servicio === it.servicio) return it
    return {
      ...it,
      servicio,
      servicio_elegido: true,
      servicio_antes_de_rotos:
        it.servicio_antes_de_rotos === 'afilado' ? null : it.servicio_antes_de_rotos,
    }
  })
}

export function renglonNuevo(
  servicio: TipoServicio,
  herramienta: Herramienta | null = null,
  /**
   * true cuando el vendedor dijo con qué operación va este renglón —tocó
   * "AGREGAR RENGLÓN DE VENTA", o la nota lleva una sola operación—. false
   * cuando el servicio es sólo el que había que poner para dibujar algo.
   */
  servicioElegido = false,
): FormularioItemNota {
  // Una fresa arranca en RECTIFICADO (ver `servicioNormalizadoDeFresa`); reparar
  // (7xxx) queda para reponer un diente roto. Vale para todos los caminos que
  // crean un renglón de fresa —SUMAR OTRA, AGREGAR OTRAS HERRAMIENTAS—; el
  // selector de herramienta hace lo mismo en `cambiarItem`.
  const servicioFinal = servicioNormalizadoDeFresa(herramienta, servicio)
  return {
    ...ITEM_VACIO,
    servicio: servicioFinal,
    herramienta,
    // Si la fresa se pasó a rectificado, es una decisión (como en el selector).
    servicio_elegido: servicioElegido || servicioFinal !== servicio,
  }
}

/**
 * ¿El renglón está todavía en blanco?
 *
 * Se mira todo menos la operación: un renglón recién abierto tiene una puesta
 * —de algo hay que dibujar los campos— pero eso no es una decisión del
 * vendedor.
 *
 * Sirve para saber si hay que volver a preguntarle la operación cuando la nota
 * pasa a llevar más de una. Sin esto, marcar AFILADO y después VENTA dejaba el
 * primer renglón como "ya decidido en afilado", porque durante un instante
 * hubo una sola operación tildada — y marcar de a una es justamente cómo se
 * usa el desplegable.
 */
export function renglonEnBlanco(item: FormularioItemNota): boolean {
  for (const clave of Object.keys(ITEM_VACIO) as Array<keyof FormularioItemNota>) {
    if (clave === 'servicio' || clave === 'servicio_elegido') continue
    const actual = item[clave]
    const vacio = ITEM_VACIO[clave]
    if (Array.isArray(actual)) {
      if (actual.length > 0) return false
      continue
    }
    if (actual !== vacio) return false
  }
  return true
}

/** Cómo se nombra cada medida en el resumen de una línea. */
const ABREVIATURA_MEDIDA: Partial<Record<CampoItem, string>> = {
  diametro_exterior: 'Ø ext',
  diametro: 'Ø',
  ancho_corte: 'corte',
  // Los dientes van en el resumen para poder controlar que el Z cargado sea el
  // correcto sin abrir el renglón. Sólo aparece en las herramientas que lo
  // llevan (sierra/fresa/cabezal/incisor); el mecanizado arma su propio resumen.
  cantidad_dientes: 'Z',
  largo: 'largo',
  ancho: 'ancho',
  largo_util: 'útil',
  // "largo 640 · rebaja a 320": las dos puntas del trabajo en una línea.
  largo_rebajado: 'rebaja a',
  espesor: 'esp',
  paso: 'paso',
}

/**
 * Una línea que identifique al renglón en la lista, sin tener que abrirlo.
 * Ej.: `MECHAS · PASANTE · Ø 10 · útil 90 · × 2`.
 */
export function resumenRenglon(item: FormularioItemNota): string {
  if (esRenglonDeArticulo(item.servicio)) {
    const unidades = aNumero(item.unidades)
    // La medida del artículo (Ø/corte/agujero/Z, o largo×ancho×esp) sale de los
    // campos que el buscador dejó cargados al elegirlo. Antes la tarjeta sólo
    // mostraba el código y no se podía controlar que fuera la pieza correcta.
    const medida = resumenCaracteristicas(caracteristicasDeItem(item))
    return [
      item.servicio === 'venta' ? 'VENTA' : 'RECLAMO',
      item.herramienta ? ETIQUETA_HERRAMIENTA[item.herramienta] : null,
      item.origen_fresa ? ETIQUETA_ORIGEN_FRESA[item.origen_fresa] : null,
      item.codigo_herramienta || 'Sin código',
      medida || null,
      unidades > 0 ? `× ${unidades}` : null,
    ]
      .filter(Boolean)
      .join(' · ')
  }

  if (!item.herramienta) return 'Renglón sin herramienta'

  // El mecanizado se resume por su operación y los dos agujeros, no por las
  // medidas sueltas: "FRESAS · MECANIZADO · Ø int 30→40 · agrandar · × 2".
  if (item.servicio === 'mecanizado') {
    const op = operacionMecanizado(
      aNumero(item.diametro_interior),
      aNumero(item.diametro_interior_destino),
    )
    const partes = [ETIQUETA_HERRAMIENTA[item.herramienta], 'MECANIZADO']
    if (item.diametro_exterior) partes.push(`Ø ext ${item.diametro_exterior}`)
    if (item.diametro_interior && item.diametro_interior_destino) {
      partes.push(`Ø int ${item.diametro_interior}→${item.diametro_interior_destino}`)
    }
    if (op) partes.push(op === 'buje' ? 'buje' : 'agrandar')
    const cuantas = aNumero(item.cantidad)
    if (cuantas > 1) partes.push(`× ${cuantas}`)
    return partes.join(' · ')
  }

  // Un incisor se anuncia como incisor, aunque se haya cargado en SIERRAS.
  const partes: string[] = [
    ETIQUETA_HERRAMIENTA[
      herramientaEnLaDescripcion(item.herramienta, item.sierra_clase) ?? item.herramienta
    ],
  ]
  // El tipo va pegado a la herramienta: "FRESAS · MACHIMBRE DOBLE" dice de qué
  // pieza se trata, y "FRESAS" solo no dice nada.
  const tipo = etiquetaTipoDePieza(item.herramienta, item.tipo_pieza)
  if (tipo) partes.push(tipo)
  if (item.tipo_mecha) partes.push(ETIQUETA_TIPO_MECHA[item.tipo_mecha])
  // En las integrales de metal duro, qué filo se afila (punta / hélice / las dos).
  // Atado a codigos_computo: si la herramienta cambió, ese arreglo se vació y un
  // afilado que quedó pegado en el formulario ya no corresponde —no se muestra—.
  if (item.mecha_afilado && pideTipoAfiladoMecha(item.codigos_computo[0]))
    partes.push(ETIQUETA_AFILADO_MECHA[item.mecha_afilado])

  for (const campo of camposDelItem(item)) {
    const abreviatura = ABREVIATURA_MEDIDA[campo]
    if (!abreviatura) continue
    const valor = (item as unknown as Record<string, string>)[campo]
    if (valor) partes.push(`${abreviatura} ${valor}`)
  }

  const cantidad = aNumero(item.cantidad)
  if (cantidad > 1) partes.push(`× ${cantidad}`)

  // El rebaje no lleva importe: lo cotiza la oficina.
  if (item.servicio === 'rebaje') partes.push('a cotizar')

  return partes.join(' · ')
}

/**
 * Lo que se factura por la nota entera, **en pesos**.
 *
 * `tipoCambio` sólo hace falta cuando hay renglones cotizados en dólares; sin
 * ellos el resultado es el mismo con cualquier valor.
 */
export function totalDeRenglones(items: FormularioItemNota[], tipoCambio = 0): number {
  return redondear(items.reduce((suma, i) => suma + totalDelRenglonEnPesos(i, tipoCambio), 0))
}

/**
 * Cuántos renglones de producto entran en una nota.
 *
 * Es el alto del talonario en papel: la tabla técnica tiene doce filas y cada
 * renglón cargado ocupa una. Pasarse no lo resuelve la impresión —la tabla
 * crece y se estira la hoja— pero deja de ser el comprobante que la fábrica
 * sabe leer, así que el tope se pone donde se carga y no donde se imprime.
 *
 * Si el cliente trae más, van en otra nota.
 */
export const MAXIMO_RENGLONES = 12

/**
 * Cuánto se tarda en devolver el trabajo, cuando nadie dice otra cosa.
 *
 * Una semana es el plazo normal de la casa, y es la fecha que el vendedor
 * terminaba eligiendo a mano en el calendario, nota tras nota. Viene puesta y
 * se cambia con un toque: preseleccionar es ahorrar trabajo, no decidir por el
 * otro.
 */
export const DIAS_ENTREGA_POR_DEFECTO = 7

/** La fecha de entrega que corresponde a una nota cargada hoy. */
export function fechaEntregaPorDefecto(desde: Date = new Date()): Date {
  const fecha = new Date(desde)
  fecha.setDate(fecha.getDate() + DIAS_ENTREGA_POR_DEFECTO)
  return fecha
}

/**
 * Un tope de cordura para lo que el vendedor escribe en observaciones, NO una
 * garantía de que todo se imprima.
 *
 * "Observaciones" es, por diseño, la columna que la maqueta deja recortar (ver
 * COLUMNAS_COMERCIALES en nota-pedido-impresion.ts): se queda con lo que sobra
 * después de repartir las columnas con dato duro, y lo que no entra sale con
 * puntos suspensivos. No se puede prometer un número exacto de caracteres
 * porque depende de la fuente del teléfono y de si el texto va en mayúscula.
 *
 * Con la columna en 31 % (223 px de casilla a 9 pt, ver el mismo archivo)
 * entran del orden de 40 caracteres en minúscula y unos 33 en MAYÚSCULA. El
 * tope se deja en 46 —un poco por encima— por dos razones: el promedio real es
 * de 24 caracteres, y ya hay notas guardadas con observaciones más largas (una
 * de 86) que se imprimen recortadas sin que eso rompa nada. Bajarlo no
 * recuperaría esas ni cambiaría lo que se imprime; sólo le sacaría margen al
 * caso raro que sí entra.
 */
export const OBSERVACION_MAXIMO_CARACTERES = 46

export interface ValidacionRenglones {
  valido: boolean
  /** Índice del primer renglón con problemas, para llevar al vendedor ahí. */
  indice: number
  errores: Record<string, string>
}

/**
 * Valida la nota completa. Devuelve el primer renglón que falla en vez de
 * juntar todos los errores: la pantalla muestra uno por vez, y una lista de
 * problemas de un renglón que no se está viendo no ayuda a nadie.
 */
export function validarRenglones(
  items: FormularioItemNota[],
  opciones: OpcionesValidacionItem = {},
): ValidacionRenglones {
  if (items.length === 0) {
    return {
      valido: false,
      indice: 0,
      errores: { herramienta: 'La nota necesita al menos un renglón' },
    }
  }

  if (items.length > MAXIMO_RENGLONES) {
    return {
      valido: false,
      indice: MAXIMO_RENGLONES,
      errores: {
        herramienta: `La nota entra hasta ${MAXIMO_RENGLONES} renglones y tiene ${items.length}. Sacá ${items.length - MAXIMO_RENGLONES} y armá otra nota con el resto.`,
      },
    }
  }

  for (let i = 0; i < items.length; i++) {
    const { valido, errores } = validarItemNota(items[i], opciones)
    if (!valido) return { valido: false, indice: i, errores: errores as Record<string, string> }
  }

  return { valido: true, indice: 0, errores: {} }
}

export type CampoEncabezado =
  | 'cliente'
  | 'cliente_nombre'
  | 'zona'
  | 'sucursal'
  | 'vendedor_numero'
  | 'datos_cliente'
  | 'tipo_nota'
  | 'servicios'
  | 'fecha_entrega'
  | 'condicion_venta'
  | 'condicion_venta_detalle'

/**
 * Las tres páginas en que se carga la nota.
 *
 * El formulario entero no entra en un teléfono y tampoco se completa de una
 * sentada: el vendedor identifica al cliente, después carga lo que trajo, y
 * recién al final acuerda cómo se cobra. Cada página se valida sola —al pasar a
 * la siguiente— y no toda la nota, que es lo que hacía que tocar CONTINUAR en
 * la primera marcara en rojo campos que todavía no se habían mostrado.
 */
export type ParteDeLaNota = 'cliente' | 'operacion' | 'facturacion'

const CAMPOS_DE_LA_PARTE: Record<ParteDeLaNota, CampoEncabezado[]> = {
  cliente: [
    'cliente',
    'cliente_nombre',
    'zona',
    'sucursal',
    'vendedor_numero',
    'datos_cliente',
    'fecha_entrega',
  ],
  operacion: ['servicios'],
  facturacion: ['tipo_nota', 'condicion_venta', 'condicion_venta_detalle'],
}

export function validarEncabezadoNota(
  enc: FormularioNotaEncabezado,
  extra: {
    servicios: TipoServicio[]
    tipoNota: TipoNotaPedido | null
    fechaEntrega: string | null
    condicionVenta?: CondicionVenta | null
    condicionVentaDetalle?: string
    /** Frente a quién se emite. Sólo se exige en factura. */
    /**
     * La versión de prueba carga el cliente a mano, sin buscarlo en la base.
     * Ahí no se puede exigir un `cliente_id` que no va a existir nunca.
     */
    clienteAMano?: boolean
    /**
     * Qué páginas mirar. Sin esto se miran todas, que es lo que necesita el
     * chequeo final antes de crear la nota.
     */
    partes?: ParteDeLaNota[]
  },
): ResultadoValidacion<CampoEncabezado> {
  const errores: Partial<Record<CampoEncabezado, string>> = {}

  // La condición de venta es cómo se cobra: sin eso la nota no se puede pasar
  // a cobranzas. Las dos que piden detalle lo exigen.
  const detalle = String(extra.condicionVentaDetalle ?? '').trim()
  if (!extra.condicionVenta) {
    errores.condicion_venta = 'Elegí la condición de venta'
  } else if (extra.condicionVenta === 'cuenta_corriente') {
    // La cuenta corriente lleva un plazo FIJO —"a 30 días"— o el rango histórico
    // "0 a 30 días". Alcanza con que haya uno u otro; la lista cerrada de la
    // pantalla garantiza que sea válido, y una nota vieja con otro rango
    // (p.ej. "15-45") se respeta tal cual. No corre el tope del cheque: "a 90
    // días" es un vencimiento legítimo.
    if (plazoFijoDeDias(detalle) === null && !plazoDePago(detalle)) {
      errores.condicion_venta_detalle = 'Elegí el plazo'
    }
  } else if (extra.condicionVenta === 'cheque') {
    // El cheque lleva uno o VARIOS plazos —"a 15, 30, 45 y 60 días"—. Tiene que
    // haber al menos uno y ninguno pasar el tope. Una nota vieja guardada con el
    // rango "15-45" se respeta (no es lista, pero `plazoDePago` la lee).
    const plazos = plazosChequeDe(detalle)
    const rangoViejo = plazoDePago(detalle)
    if (plazos.length === 0 && !rangoViejo) {
      errores.condicion_venta_detalle = 'Elegí al menos un plazo'
    } else if (
      plazos.some((d) => d > DIAS_CHEQUE_MAXIMO) ||
      (rangoViejo !== null && rangoViejo.hasta > DIAS_CHEQUE_MAXIMO)
    ) {
      errores.condicion_venta_detalle = `El plazo llega hasta ${DIAS_CHEQUE_MAXIMO} días`
    }
  } else if (extra.condicionVenta === 'otro' && !detalle) {
    errores.condicion_venta_detalle = 'Contá cuál es la condición'
  }

  if (extra.clienteAMano) {
    // Versión de prueba: no hay padrón contra el cual buscar, así que lo único
    // exigible es que el cliente quede identificado. El código no se pide —hay
    // clientes que todavía no lo tienen— pero sin él la nota queda sin número,
    // y eso se avisa en la pantalla, no acá.
    if (!enc.cliente_nombre.trim()) {
      errores.cliente_nombre = 'Ingresá el nombre o la razón social'
    }
  } else {
    // Un cliente nuevo todavía no tiene código: la nota se guarda igual y queda
    // esperando que Administración se lo asigne.
    if (!enc.cliente_nuevo && !enc.cliente_id) {
      errores.cliente = 'Buscá el cliente por código, nombre o CUIT'
    }
    if (enc.cliente_nuevo && !enc.cliente_nombre.trim()) {
      errores.cliente_nombre = 'Ingresá el nombre o la razón social'
    }
  }
  if (!enc.zona.trim()) errores.zona = 'Falta la zona'

  /**
   * Con 2+ sucursales, elegir a cuál va el pedido es obligatorio: `PasoCliente`
   * deja `sucursal_pendiente` en true hasta que el vendedor elija una. Antes el
   * default era la principal y la zona salía de ahí, aunque la entrega fuera a
   * otra sucursal en otra zona.
   */
  if (enc.sucursal_pendiente) errores.sucursal = 'Elegí a qué sucursal va el pedido'

  /**
   * El número de vendedor va IMPRESO en el comprobante, y hasta ahora no se
   * exigía.
   *
   * La app lo completa sola —con el del que carga, o con el que tiene a cargo
   * la zona— pero las dos cosas pueden fallar: un administrativo no tiene
   * código propio, y la zona sólo lo resuelve si está asignada a un único
   * vendedor. Cuando fallaban las dos, la nota se creaba igual y salía impresa
   * con "Vendedor Nº ___" en blanco. Pasó de verdad: dos de las diecinueve
   * notas cargadas quedaron así, y en la oficina no hay forma de saber de quién
   * son.
   *
   * El campo se puede escribir a mano, así que exigirlo no traba a nadie: pide
   * el dato que el comprobante necesita, donde se puede resolver.
   */
  if (!enc.vendedor_numero.trim()) {
    errores.vendedor_numero = 'Falta el número de vendedor: va impreso en la nota'
  }
  if (!enc.datos_cliente.trim()) errores.datos_cliente = 'Completá los datos del cliente'
  if (extra.servicios.length === 0) errores.servicios = 'Elegí al menos un tipo de operación'
  if (!extra.tipoNota) errores.tipo_nota = 'Elegí si es factura o presupuesto'
  if (!extra.fechaEntrega) errores.fecha_entrega = 'Elegí la fecha de entrega'

  // Se calculan todos y después se filtra, para que el texto de cada error
  // tenga un solo dueño: repetir las reglas por página es la forma segura de
  // que dos páginas terminen exigiendo cosas distintas del mismo campo.
  if (!extra.partes) return { valido: Object.keys(errores).length === 0, errores }

  const miradas = new Set(extra.partes.flatMap((p) => CAMPOS_DE_LA_PARTE[p]))
  const filtrados: Partial<Record<CampoEncabezado, string>> = {}
  for (const [campo, mensaje] of Object.entries(errores) as Array<[CampoEncabezado, string]>) {
    if (miradas.has(campo)) filtrados[campo] = mensaje
  }

  return { valido: Object.keys(filtrados).length === 0, errores: filtrados }
}

// ─────────────────────────────────────────────────────────────────────────────
// Cálculo
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lee un número escrito de cualquiera de las dos formas que aparecen en la app.
 *
 * El vendedor tipea a la argentina —`1.234,56`, con el punto de miles— pero los
 * valores que vienen del catálogo llegan como `String(6656.65)`, con el punto
 * decimal. Borrar todos los puntos, que era lo que hacía antes, servía para lo
 * primero y **multiplicaba por cien** lo segundo:
 *
 *   `3.2` de ancho de corte → 32 → buscaba el código de una fresa de 30 a 39 mm
 *   `6656.65` de precio     → 665665 → cotizaba cien veces de más
 *
 * Las dos cosas salieron en la misma nota de prueba, así que no es teórico.
 *
 * La regla: si hay coma, la coma manda y los puntos son de miles. Si no hay
 * coma, un único punto seguido de una o dos cifras es decimal; el resto son
 * separadores de miles.
 *
 * Queda una ambigüedad real que no se puede resolver mirando el texto: `1.234`
 * es mil doscientos treinta y cuatro para un argentino y uno coma doscientos
 * treinta y cuatro para el catálogo. Gana la lectura argentina, que es la que
 * el vendedor tipea, salvo que la parte entera sea cero (`0.750` es 0,75).
 */
export function aNumero(v: string): number {
  const texto = String(v ?? '').trim()
  if (!texto) return 0

  let normalizado: string

  if (texto.includes(',')) {
    normalizado = texto.replace(/\./g, '').replace(',', '.')
  } else {
    const partes = texto.split('.')
    const decimales = partes.length === 2 ? partes[1] : ''
    const entero = partes[0]
    const esDecimal =
      partes.length === 2 &&
      decimales.length > 0 &&
      (decimales.length !== 3 || entero === '' || Number(entero) === 0)

    normalizado = esDecimal ? texto : texto.replace(/\./g, '')
  }

  const n = Number(normalizado)
  return Number.isFinite(n) ? n : 0
}

/** Dos decimales, que es como se factura. */
function redondear(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/**
 * Precio total de un renglón de afilado: precio por diente × cantidad de
 * dientes. Es la cuenta que pidieron y la que evita que el vendedor la haga a
 * mano en la calle.
 */
export function calcularTotalPorDientes(
  precioPorDiente: number,
  cantidadDientes: number,
  cantidadHerramientas = 1,
): number {
  if (!Number.isFinite(precioPorDiente) || !Number.isFinite(cantidadDientes)) return 0
  // Los dientes son POR herramienta. Dos sierras de 96 dientes son 192 dientes
  // para afilar: sin este factor la nota cobraba la mitad.
  const unidades = Number.isFinite(cantidadHerramientas) && cantidadHerramientas > 0
    ? cantidadHerramientas
    : 1
  return redondear(precioPorDiente * cantidadDientes * unidades)
}

// ─────────────────────────────────────────────────────────────────────────────
// Cómputo del renglón
//
// Un renglón puede dar MÁS DE UNA línea de cómputo. El caso es el de los
// dientes rotos: un diente roto no se afila, así que se descuenta del total a
// afilar, y si además se lo repara esa reparación se cobra aparte, con el
// código de reparación que corresponde al ancho de corte.
//
//   2 sierras de 96 dientes, 5 rotos, con reparación
//     → AFILADO      187 dientes × $ 248,85
//     → REPARACIÓN     5 dientes × $ 1.500,35
//
// Si el cliente NO quiere repararlos, los 5 simplemente no se cobran.
//
// La cuenta vive acá y no en la pantalla porque la usan cuatro lugares —el
// formulario, la vista previa, el alta en la base y la impresión— y ya pasó
// una vez que una copia se quedara atrás y cotizara la mitad.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Qué trabajo es cada línea de cómputo.
 *
 * El rectificado va aparte del afilado aunque los dos se cobren por diente:
 * son casillas distintas en la tabla técnica y rótulos distintos en la
 * comercial. Un renglón puede tener dos —los dientes sanos rectificados y los
 * rotos reparados— y en fábrica hay que poder ver cuál es cuál.
 */
export type ConceptoComputo =
  | 'afilado'
  | 'rectificado'
  | 'reparacion'
  | 'rascador'
  | 'venta'
  /** El mecanizado del agujero: no es un afilado, va en su propia línea. */
  | 'mecanizado'

export interface LineaComputo {
  concepto: ConceptoComputo
  /** Los códigos de cómputo de esta línea, ya unidos por coma. */
  codigo: string
  /** Lo que se computa: dientes en el afilado, unidades en la venta. */
  cantidad: number
  precioUnitario: number
  total: number
  /** La moneda de esta línea. El afilado siempre en pesos. */
  moneda: Moneda
  /**
   * El trabajo no se cobra y el importe es simbólico.
   *
   * La cantidad se sigue informando —la fábrica tiene que saber cuántos
   * dientes se afilaron— pero no multiplica: el total es $ 0,10 y punto.
   */
  sinCargo: boolean
  /**
   * El descuento aplicado a esta línea, en por ciento. 0 si no lleva.
   *
   * `precioUnitario` queda SIN tocar: es el precio de lista, el que el cliente
   * reconoce y el que se imprime. El descuento vive en `total` y se muestra
   * aparte, en su propia columna. Por eso `cantidad × precioUnitario` no da
   * `total` cuando hay descuento — y está bien que no dé: la hoja muestra los
   * tres números para que la cuenta se pueda seguir.
   */
  descuento: number
}

/**
 * Los datos que alimentan la cuenta, sin depender de si vienen del formulario
 * o de una fila de la base. Las dos formas existen y tienen nombres distintos.
 */
export interface DatosComputo {
  concepto: ConceptoComputo
  /** Cuántas herramientas: el factor que multiplica a los dientes. */
  cantidad: number
  /** Dientes POR herramienta. 0 en lo que no se cobra por diente. */
  dientesPorHerramienta: number
  precioUnitario: number
  codigos: string[]
  dientesRotos: number
  /**
   * Si los dientes rotos se reparan, y por lo tanto llevan su propia línea.
   *
   * La reparación es un trabajo aparte sobre los mismos dientes que la línea
   * principal deja afuera: otro código, otro precio y otra cantidad.
   */
  repararDientes: boolean
  /**
   * Los rascadores de la pieza, que se afilan aparte de los dientes.
   *
   * Otro código y otro precio sobre la misma herramienta, igual que la
   * reparación: por eso son su propia línea y no un número que se suma a los
   * dientes.
   */
  rascadores: number
  codigoRascador: string
  precioRascadorUnitario: number
  codigoReparacion: string
  precioReparacionPorDiente: number
  /**
   * Para lo que no se cobra por diente (mechas, cuchillas, sierras sin fin):
   * el precio total que tipeó el vendedor. El unitario se deduce de ahí.
   */
  precioTotalDirecto: number
  /** La moneda del renglón. El afilado siempre es en pesos. */
  moneda: Moneda
  /** El trabajo principal no se cobra. */
  sinCargo?: boolean
  /** La reparación de los rotos no se cobra. Se decide aparte del principal. */
  reparacionSinCargo?: boolean
  /**
   * El descuento del renglón, en por ciento. 0 o ausente si no lleva.
   *
   * Se aplica a TODAS las líneas del renglón —el afilado, los rascadores y la
   * reparación de los rotos—, porque es un descuento sobre el trabajo de esa
   * herramienta, no sobre uno de sus conceptos. Descontar sólo la línea
   * principal dejaría al rascador a precio de lista adentro de una pieza que se
   * negoció con descuento.
   */
  descuentoPorcentaje?: number
}

/**
 * Lo que se cobra por un trabajo sin cargo: **el total, no el unitario**.
 *
 * En realidad es cero. El importe simbólico existe para que el renglón no se
 * confunda con uno al que le falta cargar el precio, y por eso no se
 * multiplica: afilar una sierra de 96 dientes sin cargo son $ 0,10, y afilar
 * cuatro sierras de 96 también.
 */
function totalSinCargo(): number {
  return PRECIO_SIN_CARGO
}

/**
 * Aplica el descuento del renglón a cada línea ya calculada.
 *
 * Va al final y no adentro de cada cuenta para que la aritmética del trabajo
 * —dientes sanos, rascadores, rotos— quede escrita en un solo lugar y el
 * descuento sea lo último que pasa. Es también el orden en que se negocia: se
 * arma el trabajo y recién después se acuerda cuánto se rebaja.
 *
 * Lo que NO se descuenta: las líneas sin cargo. Su total es un importe
 * simbólico de $ 0,10 que no sale de multiplicar nada; rebajarle un 20 %
 * daría $ 0,08, un número que no significa absolutamente nada y que además
 * rompería la regla de que dos sin cargo del mismo código siguen siendo $ 0,10.
 */
function conDescuento(lineas: LineaComputo[], porcentaje: number | undefined): LineaComputo[] {
  const p = Math.min(Math.max(0, porcentaje || 0), DESCUENTO_MAXIMO)
  if (p <= 0) return lineas
  return lineas.map((l) =>
    l.sinCargo ? l : { ...l, descuento: p, total: redondear(l.total * (1 - p / 100)) },
  )
}

export function lineasDeComputo(d: DatosComputo): LineaComputo[] {
  const unidades = Math.max(1, d.cantidad || 1)
  const codigo = d.codigos.filter(Boolean).join(', ')
  const sinCargo = d.sinCargo === true

  // Sin dientes no hay nada que descontar: la línea es una sola y el unitario
  // sale de dividir, que es la única lectura posible de un total tipeado.
  if (!d.dientesPorHerramienta) {
    const total = sinCargo
      ? totalSinCargo()
      : redondear(d.precioTotalDirecto || d.precioUnitario * unidades)
    return conDescuento(
      [
        {
          concepto: d.concepto,
          codigo,
          cantidad: unidades,
          // Sin cargo no hay precio unitario que mostrar: el importe no sale de
          // multiplicar nada, y un "$ 0,03 c/u" sería una cuenta inventada.
          precioUnitario: sinCargo ? 0 : redondear(total / unidades),
          total,
          moneda: sinCargo ? 'ARS' : d.moneda,
          sinCargo,
          descuento: 0,
        },
      ],
      d.descuentoPorcentaje,
    )
  }

  const dientesTotales = d.dientesPorHerramienta * unidades
  const rotos = Math.min(Math.max(0, d.dientesRotos), dientesTotales)
  const aAfilar = dientesTotales - rotos

  /**
   * La línea principal se cobra por los dientes SANOS.
   *
   * Un diente roto no se afila ni se rectifica: se repara, y eso es la segunda
   * línea, con su propio código y su propio precio. Cobrarlo en las dos sería
   * cobrar dos veces el mismo diente.
   *
   * Una sierra de 96 con 6 rotos se afila por 90. Si además piden repararlos,
   * esos 90 pasan a rectificado y los 6 van aparte.
   */
  const cobrados = aAfilar

  const lineas: LineaComputo[] = [
    {
      concepto: d.concepto,
      codigo,
      cantidad: cobrados,
      precioUnitario: sinCargo ? 0 : d.precioUnitario,
      total: sinCargo ? totalSinCargo() : redondear(cobrados * d.precioUnitario),
      moneda: sinCargo ? 'ARS' : d.moneda,
      sinCargo,
      descuento: 0,
    },
  ]

  /**
   * Los rascadores, si los tiene.
   *
   * Van antes de la reparación porque son parte del trabajo normal de la pieza
   * —se afilan siempre que estén—, y la reparación es lo excepcional.
   */
  const rascadores = Math.max(0, d.rascadores || 0)
  if (rascadores > 0) {
    lineas.push({
      concepto: 'rascador',
      codigo: d.codigoRascador,
      cantidad: rascadores,
      precioUnitario: sinCargo ? 0 : d.precioRascadorUnitario,
      total: sinCargo ? totalSinCargo() : redondear(rascadores * d.precioRascadorUnitario),
      // El afilado del rascador se cobra en pesos, como el del diente.
      moneda: 'ARS',
      sinCargo,
      descuento: 0,
    })
  }

  if (rotos > 0 && d.repararDientes) {
    // La reparación puede ir sin cargo aunque el afilado se cobre: es
    // justamente el caso de "REP. DTE. DE SIERRA SIN CARGO", el diente que se
    // rompió en nuestro taller.
    const repSinCargo = d.reparacionSinCargo === true
    lineas.push({
      concepto: 'reparacion',
      codigo: d.codigoReparacion,
      cantidad: rotos,
      precioUnitario: repSinCargo ? 0 : d.precioReparacionPorDiente,
      total: repSinCargo ? totalSinCargo() : redondear(rotos * d.precioReparacionPorDiente),
      // El afilado y su reparación se cobran los dos en pesos.
      moneda: 'ARS',
      sinCargo: repSinCargo,
      descuento: 0,
    })
  }

  return conDescuento(lineas, d.descuentoPorcentaje)
}

/**
 * Junta en una sola fila las líneas que se computan igual.
 *
 * La tabla de CARACTERISTICAS COMERCIALES no discrimina por herramienta: sus
 * columnas son código de cómputo, cantidad y precio. Dos sierras distintas
 * —otro diámetro, otro agujero, otra cantidad de dientes— cuyo ancho de corte
 * cae en el mismo rango comparten el código y el precio por diente, y ahí son
 * la misma línea. Separadas, el mismo código aparecía dos veces y en fábrica
 * había que sumarlas a mano.
 *
 * Lo que las distingue sigue estando: la tabla técnica de arriba conserva un
 * renglón por herramienta, con sus medidas y sus dientes. Esta cuenta es la
 * comercial.
 *
 * **Sólo se juntan las que además comparten precio unitario y moneda.** Si el
 * vendedor pisó el precio de una de las dos, sumarlas daría una fila donde
 * cantidad × unitario no da el total: una nota que no cierra es peor que una
 * con el código repetido. En ese caso quedan separadas a propósito.
 */
export function consolidarLineasDeComputo(lineas: LineaComputo[]): LineaComputo[] {
  const salida: LineaComputo[] = []
  const porClave = new Map<string, LineaComputo>()

  for (const linea of lineas) {
    // Sin código no hay contra qué agrupar: pasa tal cual.
    // El descuento entra en la clave: dos líneas del mismo código con
    // porcentajes distintos no se pueden fusionar, porque la fila resultante
    // tendría que imprimir un solo número en la columna de descuento y
    // cualquiera de los dos sería mentira.
    const clave = linea.codigo
      ? `${linea.concepto}|${linea.codigo}|${linea.moneda}|${linea.precioUnitario}|${linea.sinCargo}|${linea.descuento}`
      : ''

    const previa = clave ? porClave.get(clave) : undefined
    if (!previa) {
      const copia = { ...linea }
      if (clave) porClave.set(clave, copia)
      salida.push(copia)
      continue
    }

    previa.cantidad += linea.cantidad
    // Dos renglones sin cargo que caen en el mismo código siguen siendo $ 0,10:
    // sumarlos daría $ 0,20, que es exactamente la multiplicación que la regla
    // dice que no hay que hacer.
    previa.total = previa.sinCargo ? totalSinCargo() : redondear(previa.total + linea.total)
  }

  return salida
}

/** Adaptador del formulario a la cuenta. */
export function computoDeRenglon(item: FormularioItemNota): DatosComputo {
  const esVenta = item.servicio === 'venta'
  // La venta y el reclamo comparten la forma de artículo: unidades, precio
  // unitario y el código del artículo en lugar de dientes y código de cómputo.
  const comoArticulo = esRenglonDeArticulo(item.servicio)
  // Sólo cuentan los campos que la herramienta de ESTE renglón realmente pide.
  // Al cambiar de herramienta u operación pueden quedar cargados —pero
  // invisibles— los dientes, el precio por diente o los rascadores de la
  // anterior; sin esto una cuchilla, una mecha o una sierra sin fin se cobraría
  // por diente en vez de por su precio total. Con datos limpios no cambia nada.
  const campos = camposDelItem(item)
  const tiene = (c: CampoItem) => campos.includes(c)
  // En un reclamo lo que se computa es el trabajo sin cargo que se rehace (8060
  // en una sierra que se afila, etc.), no el modelo del artículo que se eligió
  // con el buscador sólo para traer marca y medidas.
  const codigoReclamo =
    item.servicio === 'reclamo'
      ? codigoReclamoSinCargo(item.herramienta, item.servicio_reclamado)
      : null
  return {
    concepto: comoArticulo
      ? 'venta'
      : item.servicio === 'reparacion'
        ? 'reparacion'
        : item.servicio === 'rectificado'
          ? 'rectificado'
          : item.servicio === 'mecanizado'
            ? 'mecanizado'
            : 'afilado',
    cantidad: Math.max(1, Math.round(aNumero(comoArticulo ? item.unidades : item.cantidad)) || 1),
    // Un cabezal que se afila como cuchillas se cobra por largo, no por diente:
    // aunque el tipo de pieza haya dejado un número de dientes cargado, acá vale
    // 0 para que la cuenta caiga en la rama del precio total (por 100 mm).
    // El mecanizado carga la cantidad de dientes como dato del taller, pero se
    // cobra PLANO por pieza (como la mecha): forzar 0 lo manda a la rama de
    // precio total en `lineasDeComputo`, no a la cuenta por diente.
    dientesPorHerramienta:
      comoArticulo || cabezalAfiladoComoCuchilla(item) || esMecanizado(item) || !tiene('cantidad_dientes')
        ? 0
        : aNumero(item.cantidad_dientes),
    precioUnitario: comoArticulo
      ? aNumero(item.precio)
      : tiene('precio_por_diente')
        ? aNumero(item.precio_por_diente)
        : 0,
    codigos: comoArticulo
      ? codigoReclamo
        ? [codigoReclamo]
        : item.codigo_herramienta
          ? [item.codigo_herramienta]
          : []
      : item.codigos_computo,
    dientesRotos: tiene('dientes_rotos') && item.dientes_rotos ? aNumero(item.dientes_rotos_cantidad) : 0,
    /**
     * Con dientes rotos el renglón ENTERO ya es la reparación.
     *
     * El código de cómputo del renglón pasa a ser REP.PARCIAL o REP.TOTAL, así
     * que la línea aparte que antes se sumaba por los rotos cobraría el mismo
     * trabajo dos veces y saldría impreso el código de reparación repetido.
     */
    repararDientes: tiene('reparar_dientes') && item.reparar_dientes === true,
    codigoReparacion: item.codigo_reparacion,
    precioReparacionPorDiente: aNumero(item.precio_reparacion_por_diente),
    // Los rascadores son POR HERRAMIENTA, como los dientes: cuatro sierras de
    // 18+4 llevan 16 rascadores.
    rascadores: tiene('rascadores')
      ? aNumero(item.rascadores) * Math.max(1, aNumero(item.cantidad) || 1)
      : 0,
    codigoRascador: item.codigo_rascador,
    precioRascadorUnitario: aNumero(item.precio_rascador_unitario),
    // En un renglón de artículo el precio tipeado es UNITARIO, así que no hay
    // total directo: dejarlo acá haría que 3 unidades a $100 se facturaran $100.
    precioTotalDirecto: comoArticulo || !tiene('precio_total') ? 0 : aNumero(item.precio_total),
    // El afilado se cobra en pesos siempre; sólo la venta puede ir en dólares.
    // El reclamo va sin cargo, en pesos: nunca en dólares.
    moneda: esVenta ? item.moneda : 'ARS',
    // El reclamo va SIEMPRE sin cargo, lo tenga marcado o no: es la razón de ser
    // de la operación (se rehace un trabajo sin cobrarlo).
    sinCargo: item.sin_cargo === true || item.servicio === 'reclamo',
    reparacionSinCargo: item.reparacion_sin_cargo === true,
    descuentoPorcentaje: descuentoDelRenglon(item),
  }
}

export function lineasDelRenglon(item: FormularioItemNota): LineaComputo[] {
  return lineasDeComputo(computoDeRenglon(item))
}

/**
 * Lo que se cobra por el renglón, **en su moneda**: afilado + reparación de los
 * rotos, o unidades × precio en la venta.
 */
export function totalDelRenglon(item: FormularioItemNota): number {
  return redondear(lineasDelRenglon(item).reduce((s, l) => s + l.total, 0))
}

/**
 * Lo mismo, pero a precio de LISTA: sin aplicar el descuento del renglón.
 *
 * Existe para que `precio_total` no pueda envenenarse. Ese campo es a la vez
 * una salida —tres `useEffect` lo reescriben con la cuenta hecha— y una
 * ENTRADA: en las mechas, las cuchillas y las sierras sin fin no hay precio por
 * diente y el importe del renglón sale exclusivamente de ahí, por
 * `precioTotalDirecto`.
 *
 * Si se le escribiera el total ya descontado, la próxima vuelta lo tomaría como
 * precio de lista y le descontaría otra vez. Un 20 % aplicado tres renders
 * seguidos no es un 20 %: es un 49 %, y nadie lo vería pasar.
 *
 * La regla, entonces: `precio_unitario` y `precio_total` viven siempre en
 * precio de lista; el descuento vive en su porcentaje y en el total de la nota.
 * Así la nota impresa puede mostrar los tres números y que la cuenta cierre.
 */
export function totalDeListaDelRenglon(item: FormularioItemNota): number {
  return totalDelRenglon({ ...item, promocion: false })
}

/**
 * Lo mismo, pasado a pesos.
 *
 * Existe porque el total de la nota es un solo número y una nota de venta puede
 * mezclar artículos de lista en dólares con otros en pesos. Sumar los dos como
 * si fueran lo mismo daría un total que no es plata de ninguna moneda.
 */
export function totalDelRenglonEnPesos(item: FormularioItemNota, tipoCambio: number): number {
  return redondear(
    lineasDelRenglon(item).reduce((s, l) => s + aPesos(l.total, l.moneda, tipoCambio), 0),
  )
}

/** ¿Hay algún renglón cotizado en dólares? */
export function tieneRenglonesEnDolares(items: FormularioItemNota[]): boolean {
  return items.some((i) => lineasDelRenglon(i).some((l) => l.moneda === 'USD'))
}

/** Dientes que quedan para afilar, ya descontados los rotos. */
export function dientesAAfilar(item: FormularioItemNota): number {
  const unidades = Math.max(1, aNumero(item.cantidad) || 1)
  const totales = aNumero(item.cantidad_dientes) * unidades
  const rotos = item.dientes_rotos ? aNumero(item.dientes_rotos_cantidad) : 0
  return Math.max(0, totales - Math.min(rotos, totales))
}

// ─────────────────────────────────────────────────────────────────────────────
// El agujero de la herramienta
//
// La lista de precios trae el diámetro interior de fábrica (`d=30`). Cuando el
// cliente trae una con otro agujero, eso cambia el trabajo y hay que decirlo en
// la nota:
//
//   · más grande  → alguien se lo AGRANDÓ
//   · más chico   → lleva un BUJE REDUCTOR
//
// Es un dato del taller, no un precio, así que va a la descripción general de
// la herramienta y no a la tabla de cómputo.
// ─────────────────────────────────────────────────────────────────────────────

export type AjusteAgujero = 'agrandado' | 'buje_reductor' | 'de_fabrica'

export const ETIQUETA_AJUSTE_AGUJERO: Record<AjusteAgujero, string> = {
  agrandado: 'agrandado',
  buje_reductor: 'buje reductor',
  de_fabrica: 'de fábrica',
}

export interface AgujeroDelRenglon {
  /** La medida que va a la nota: la cargada, o la de catálogo si no cargaron. */
  medida: string
  ajuste: AjusteAgujero
  /** Sin medida de catálogo no hay con qué comparar. */
  comparable: boolean
}

/**
 * Qué agujero lleva el renglón y si difiere del de fábrica.
 *
 * Sin nada cargado se usa el del catálogo. Cargar la misma medida que el
 * catálogo también sirve —queda escrita— y no es un ajuste.
 *
 * **En una VENTA no hay ajuste posible.** La herramienta sale nueva, con el
 * agujero que trae de fábrica: no hay una pieza del cliente contra la cual
 * comparar. La medida se toma del artículo elegido y se escribe sola; el campo
 * para cargarla a mano es de los renglones de servicio, que es donde el
 * cliente puede traer una con el agujero agrandado o con buje.
 */
export function agujeroDelRenglon(item: FormularioItemNota): AgujeroDelRenglon {
  const catalogo = item.diametro_interior_catalogo.trim()
  const cargado = item.diametro_interior.trim()

  // La venta y el reclamo salen del catálogo con su agujero de fábrica: no hay
  // pieza del cliente contra la cual comparar, así que no se genera ajuste.
  if (esRenglonDeArticulo(item.servicio)) {
    return { medida: catalogo || cargado, ajuste: 'de_fabrica', comparable: false }
  }

  // El mecanizado no compara contra el de fábrica: su "agrandado / buje" es la
  // OPERACIÓN —del agujero de hoy al que hay que hacer—, y la cuenta esa la
  // escribe `avisosDeMecanizado`. Acá sólo se reporta el agujero que tiene hoy,
  // sin disparar el aviso de ajuste de fábrica (que sería otra cosa).
  if (item.servicio === 'mecanizado') {
    return { medida: cargado || catalogo, ajuste: 'de_fabrica', comparable: false }
  }

  if (!cargado) {
    return { medida: catalogo, ajuste: 'de_fabrica', comparable: !!catalogo }
  }
  if (!catalogo) {
    // No hay contra qué comparar: se respeta lo cargado y no se inventa ajuste.
    return { medida: cargado, ajuste: 'de_fabrica', comparable: false }
  }

  const a = aNumero(cargado)
  const b = aNumero(catalogo)
  if (!a || !b || Math.abs(a - b) < 0.001) {
    return { medida: cargado, ajuste: 'de_fabrica', comparable: true }
  }
  return {
    medida: cargado,
    ajuste: a > b ? 'agrandado' : 'buje_reductor',
    comparable: true,
  }
}

/**
 * Cómo se nombra cada herramienta DENTRO DE UNA FRASE.
 *
 * Tabla aparte de `ETIQUETA_HERRAMIENTA` a propósito, y no por prolijidad:
 * aquélla está hecha para los títulos de la pantalla, donde "SIERRAS" a secas
 * se entiende porque arriba dice de qué se está hablando. Metida en una frase
 * miente: una nota con sierras circulares y sierras sin fin salía
 * "AFILADO DE SIERRAS Y SIERRA SIN FIN", que se lee como un error de tipeo —y
 * donde "sierras" no quiere decir "todas las sierras" sino justamente las
 * circulares, que es lo que el renglón imprime como "S.C."—.
 *
 * En minúscula porque es dato cargado, no rótulo del formulario: en el
 * talonario la mayúscula sostenida es de la hoja preimpresa.
 */
export const EN_LA_DESCRIPCION: Record<Herramienta, string> = {
  sierra: 'sierras circulares',
  fresa: 'fresas',
  cabezal: 'cabezales',
  incisor: 'incisores',
  sierra_sin_fin: 'sierras sin fin',
  mecha: 'mechas',
  cuchilla: 'cuchillas',
  inserto: 'insertos',
  diamante: 'herramientas de diamante',
}

/**
 * El nombre de la herramienta en singular, para cuando se cuenta de a una.
 *
 * `EN_LA_DESCRIPCION` está en plural —"afilado de sierras circulares"— y pegarle
 * un número adelante daba "Venta 1 sierras circulares". En la venta, que lleva
 * cantidad, se usa el singular cuando es una sola.
 */
const EN_SINGULAR: Record<Herramienta, string> = {
  sierra: 'sierra circular',
  fresa: 'fresa',
  cabezal: 'cabezal',
  incisor: 'incisor',
  sierra_sin_fin: 'sierra sin fin',
  mecha: 'mecha',
  cuchilla: 'cuchilla',
  inserto: 'inserto',
  diamante: 'herramienta de diamante',
}

// ─────────────────────────────────────────────────────────────────────────────
// Resumen de "lo que se hizo", para la observación de la visita
//
// Cuando el vendedor hace la nota DESDE una parada del recorrido, la observación
// del parte de visita se escribe sola y termina con esto. Un renglón por lo que
// hizo:
//   · Servicio (afilado, rectificado, reparación, …): "[servicio] [herramienta/s]",
//     agrupado por servicio. Nada más: en el taller alcanza con saber qué trabajo
//     se mandó y sobre qué.
//   · Venta: uno por renglón, con la cantidad y las medidas del artículo —
//     "[servicio] [cantidad] [herramienta] [medidas]"—, porque una venta se
//     factura y conviene que quede dicho qué, cuánto y de qué medida.
//
// Es PURO —sin red— para poder probarlo y para que diga lo mismo donde se use.
// `detalle` es el jsonb del renglón; sólo la venta mira sus medidas.
// ─────────────────────────────────────────────────────────────────────────────

export interface RenglonParaResumen {
  servicio: TipoServicio | null
  herramienta: Herramienta | null
  cantidad: number | null
  /**
   * Los dientes del renglón. Es COLUMNA propia de `notas_pedido_items` (no viaja
   * en `detalle`), así que la consulta que alimenta el resumen tiene que pedirla
   * aparte. Es el "96" de "300x96" en el listado de afilado.
   */
  cantidad_dientes?: number | null
  /**
   * El `detalle` jsonb del renglón. La venta lo usa para las medidas; los
   * servicios (afilado, rectificado, …) leen de acá el Ø/ancho/etc. y la
   * `sierra_clase` (para distinguir sierra de incisor) al listar las medidas.
   */
  detalle?: Record<string, unknown> | null
}

/** "AFILADO" → "Afilado", "REPARACIÓN" → "Reparación": en una frase, no a los gritos. */
function servicioEnFrase(servicio: TipoServicio): string {
  const e = ETIQUETA_TIPO_SERVICIO[servicio]
  return e.charAt(0) + e.slice(1).toLowerCase()
}

/** Las medidas del artículo vendido, como las muestra el buscador del catálogo. */
function medidasDelDetalle(detalle: Record<string, unknown> | null | undefined): string {
  if (!detalle) return ''
  const texto = (v: unknown): string | undefined => {
    if (v === null || v === undefined) return undefined
    const s = String(v).trim()
    return s === '' ? undefined : s
  }
  const c: CaracteristicasArticulo = {}
  const ext = texto(detalle.diametro_exterior)
  const corte = texto(detalle.ancho_corte)
  const agujero = texto(detalle.diametro_interior)
  const dientes = texto(detalle.cantidad_dientes)
  const largo = texto(detalle.largo)
  const ancho = texto(detalle.ancho)
  const espesor = texto(detalle.espesor)
  if (ext) c.diametro_exterior = ext
  if (corte) c.ancho_corte = corte
  if (agujero) c.diametro_interior = agujero
  if (dientes) c.dientes = dientes
  if (largo) c.largo = largo
  if (ancho) c.ancho = ancho
  if (espesor) c.espesor = espesor
  return resumenCaracteristicas(c)
}

/**
 * Las mismas medidas, pero leídas del renglón en edición en vez del `detalle`
 * guardado. El buscador del catálogo deja las características del artículo en los
 * campos del ítem (el agujero en `diametro_interior_catalogo`, para no pisar el
 * del afilado). Sirve para mostrar la medida en la tarjeta del renglón de venta
 * y en el preview del buscador, sin volver a parsear el texto de la lista.
 */
export function caracteristicasDeItem(item: FormularioItemNota): CaracteristicasArticulo {
  const c: CaracteristicasArticulo = {}
  if (item.diametro_exterior) c.diametro_exterior = item.diametro_exterior
  if (item.ancho_corte) c.ancho_corte = item.ancho_corte
  if (item.diametro_interior_catalogo) c.diametro_interior = item.diametro_interior_catalogo
  if (item.cantidad_dientes) c.dientes = item.cantidad_dientes
  if (item.largo) c.largo = item.largo
  if (item.ancho) c.ancho = item.ancho
  if (item.espesor) c.espesor = item.espesor
  return c
}

/**
 * La gramática de una medida compacta: "300x96", "80x3,2", "250x40x3", "300".
 * Números (con coma decimal) unidos por 'x'. Se comparte entre el formateador
 * `medidaCompacta` y el reconocedor `LINEA_DE_SERVICIO`: así toda medida que se
 * imprime se puede volver a reconocer, y la línea de servicio nunca queda sin
 * matchear (que es lo que duplicaría la línea al reabrir la nota).
 */
const MEDIDA_TOKEN = String.raw`\d+(?:,\d+)?(?:x\d+(?:,\d+)?)*`
const ES_MEDIDA = new RegExp(`^${MEDIDA_TOKEN}$`)

/** Las medidas de un renglón, de donde salga (jsonb `detalle` o formulario). */
interface MedidasCompactas {
  diametro_exterior?: unknown
  diametro?: unknown
  largo_util?: unknown
  largo?: unknown
  ancho?: unknown
  espesor?: unknown
  paso?: unknown
  /** Los dientes (columna `cantidad_dientes`, no va en `detalle`). */
  dientes?: unknown
}

const textoDeMedida = (v: unknown): string =>
  v === null || v === undefined ? '' : String(v).trim()

/**
 * La medida de una pieza en forma compacta, para listarla en el resumen:
 *   · sierra / incisor / fresa / cabezal → Ø exterior × dientes  ("300x96")
 *   · sierra sin fin                     → ancho × paso          ("80x3,2")
 *   · mecha                              → Ø × largo útil         ("12x300")
 *   · cuchilla                           → largo × ancho × espesor ("250x40x3")
 *
 * Devuelve '' si no hay con qué (ahí el resumen cae al nombre del tipo, como
 * antes). Valida el resultado contra `ES_MEDIDA`: si un valor cargado no fuera
 * numérico, se descarta en vez de emitir una medida que el reconocedor no
 * podría volver a matchear.
 */
function medidaCompacta(
  herramienta: Herramienta | null,
  m: MedidasCompactas,
  cabezalDeCuchillas = false,
): string {
  const ext = textoDeMedida(m.diametro_exterior)
  const diam = textoDeMedida(m.diametro)
  const largoUtil = textoDeMedida(m.largo_util)
  const largo = textoDeMedida(m.largo)
  const ancho = textoDeMedida(m.ancho)
  const espesor = textoDeMedida(m.espesor)
  const paso = textoDeMedida(m.paso)
  const dientes = textoDeMedida(m.dientes)

  // Un cabezal portacuchillas se afila —y se mide— como una cuchilla
  // (largo×ancho×espesor), no por Ø×dientes: toma la forma de cuchilla.
  const forma: Herramienta | null =
    herramienta === 'cabezal' && cabezalDeCuchillas ? 'cuchilla' : herramienta

  let token = ''
  switch (forma) {
    case 'sierra':
    case 'incisor':
    case 'fresa':
    case 'cabezal':
      token = ext && dientes ? `${ext}x${dientes}` : ext
      break
    case 'sierra_sin_fin':
      token = ancho && paso ? `${ancho}x${paso}` : ancho
      break
    case 'mecha':
      token = diam && largoUtil ? `${diam}x${largoUtil}` : diam
      break
    case 'cuchilla':
      token = [largo, ancho, espesor].filter(Boolean).join('x')
      break
    default:
      token = ''
  }
  return ES_MEDIDA.test(token) ? token : ''
}

export function resumenDeRenglonesDeVisita(renglones: RenglonParaResumen[]): string[] {
  // Servicios (afilado, rectificado, …): agrupados por servicio y, dentro, por
  // tipo de herramienta, con la CANTIDAD adelante de cada medida —"Afilado de
  // sierras circulares: 3× 300x96, 1× 250x80"—. Las piezas con la misma medida
  // se SUMAN (tres sierras 300x96 → "3× 300x96"), no se deduplican. La venta
  // tampoco se agrupa: cada renglón lleva su cantidad y su medida.
  const porServicio = new Map<TipoServicio, Map<Herramienta, Map<string, number>>>()
  const ventas: string[] = []

  for (const r of renglones) {
    if (!r.servicio) continue

    if (r.servicio === 'venta') {
      const cantidad = r.cantidad && r.cantidad > 0 ? r.cantidad : 1
      const nombre = r.herramienta
        ? (cantidad === 1 ? EN_SINGULAR[r.herramienta] : EN_LA_DESCRIPCION[r.herramienta]) ?? ''
        : ''
      const medidas = medidasDelDetalle(r.detalle)
      const base = ['Venta', String(cantidad), nombre].filter(Boolean).join(' ')
      ventas.push(medidas ? `${base} ${medidas}` : base)
      continue
    }

    // El servicio queda registrado aunque todavía no tenga herramienta elegida.
    const porHerramienta =
      porServicio.get(r.servicio) ?? new Map<Herramienta, Map<string, number>>()
    porServicio.set(r.servicio, porHerramienta)

    // "sierra" con clase incisor se nombra —y agrupa— como incisor.
    const clase = (r.detalle?.sierra_clase as SierraClase | undefined) ?? null
    const herramienta = herramientaEnLaDescripcion(r.herramienta, clase)
    if (!herramienta) continue

    // El reclamo no lleva medida: es un reclamo POR la pieza, no un trabajo sobre
    // ella; alcanza con nombrar el tipo y la cantidad.
    const medida =
      r.servicio === 'reclamo'
        ? ''
        : medidaCompacta(
            herramienta,
            {
              diametro_exterior: r.detalle?.diametro_exterior,
              diametro: r.detalle?.diametro,
              largo_util: r.detalle?.largo_util,
              largo: r.detalle?.largo,
              ancho: r.detalle?.ancho,
              espesor: r.detalle?.espesor,
              paso: r.detalle?.paso,
              dientes: r.cantidad_dientes,
            },
            r.detalle?.cabezal_de_cuchillas === true,
          )
    const cantidad = r.cantidad && r.cantidad > 0 ? r.cantidad : 1
    const porMedida = porHerramienta.get(herramienta) ?? new Map<string, number>()
    porMedida.set(medida, (porMedida.get(medida) ?? 0) + cantidad)
    porHerramienta.set(herramienta, porMedida)
  }

  const servicios = [...porServicio].map(([servicio, porHerramienta]) => {
    const etiqueta = servicioEnFrase(servicio)
    const prep = PREPOSICION[servicio] ?? 'de'
    if (porHerramienta.size === 0) return etiqueta
    const grupos = [...porHerramienta].map(([herramienta, porMedida]) => {
      const nombre = EN_LA_DESCRIPCION[herramienta] ?? ''
      // La cantidad va adelante de cada medida, sumando las repetidas: "3× 300x96".
      // Sin medida (reclamo) va sólo la cantidad: "sierras circulares: 2".
      const piezas = [...porMedida].map(([m, cant]) => (m ? `${cant}× ${m}` : `${cant}`))
      return piezas.length > 0 ? `${nombre}: ${piezas.join(', ')}` : nombre
    })
    return `${etiqueta} ${prep} ${grupos.join('; ')}`
  })

  return [...servicios, ...ventas]
}

/**
 * La preposición de cada servicio.
 *
 * Seis de los siete son un trabajo sobre la pieza y van con "de". El reclamo
 * no: no se le hace un reclamo a la sierra, se reclama POR la sierra. Escrito
 * "RECLAMO de sierras circulares", en el taller se lee como una orden de
 * trabajo más, que es exactamente lo que no es.
 */
const PREPOSICION: Partial<Record<TipoServicio, string>> = { reclamo: 'por' }

/** "sierras circulares", "sierras circulares y fresas", "a, b y c". */
export function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes[0] ?? ''
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
}

// ─────────────────────────────────────────────────────────────────────────────
// Notas "sueltas": las que no salieron del botón de la parada
//
// La observación del parte sólo trae el "qué se vendió" cuando la nota se hizo
// DESDE la parada (queda con `parada_id`). En la práctica el ~80 % de las notas
// se cargan desde la pestaña "Notas de pedido", sin parada, así que el rol de
// visita las muestra en blanco. Esto las engancha por cliente+día para que el
// panel y el impreso las puedan mostrar igual, sin depender de cómo se cargaron.
// ─────────────────────────────────────────────────────────────────────────────

/** Una parada del rol, con lo justo para enganchar sus notas. */
export interface ParadaParaResumen {
  id: string
  cliente_id: string | null
  direccion_id: string | null
  /**
   * Cuándo se escribió el parte por última vez (`visitas.actualizado_en`), o null
   * si todavía no hay parte. Se usa `actualizado_en` y NO `registrado_en` porque
   * "visitar más tarde" reescribe la observación en un segundo guardado y sólo
   * `actualizado_en` se mueve con él; con `registrado_en` (congelado en el primer
   * guardado) la venta cargada entremedio se mostraba duplicada.
   */
  visitaGuardadaEn?: string | null
  /**
   * Si el parte quedó como "visitado". El resumen del "qué vendió" sólo se hornea
   * en la observación cuando SÍ se visitó; si no (parada diferida / no visitada),
   * la nota no quedó escrita ahí y hay que mostrarla igual aunque sea anterior.
   */
  visitaVisitada?: boolean
}

/** Una nota del día de ese vendedor, con lo justo para armar el "qué vendió". */
export interface NotaSuelta {
  parada_id: string | null
  cliente_id: string | null
  direccion_id: string | null
  /** Cuándo se creó, para no duplicar las que ya están en la observación. */
  creado_en: string
  items: RenglonParaResumen[]
}

/**
 * Para cada parada, la frase de "qué se vendió/hizo" con las notas que todavía NO
 * están en la observación del parte.
 *
 * Dos casos:
 *  · Nota ENGANCHADA (`parada_id`, incluidas las que el trigger ata a la visita
 *    del día): va a SU parada, pero sólo si se creó DESPUÉS de guardar el parte.
 *    Las de antes ya se escribieron en la observación al guardar la visita.
 *  · Nota SUELTA vieja (sin `parada_id`): se engancha por cliente (y por
 *    dirección si hay varias sucursales). Nunca estuvo en la observación, así que
 *    va siempre.
 */
export function resumenesDePedidoSueltoPorParada(
  paradas: ParadaParaResumen[],
  notas: NotaSuelta[],
): Map<string, string> {
  const paradaPorId = new Map<string, ParadaParaResumen>()
  const paradasPorCliente = new Map<string, ParadaParaResumen[]>()
  for (const p of paradas) {
    paradaPorId.set(p.id, p)
    if (!p.cliente_id) continue
    const arr = paradasPorCliente.get(p.cliente_id) ?? []
    arr.push(p)
    paradasPorCliente.set(p.cliente_id, arr)
  }

  const renglonesPorParada = new Map<string, RenglonParaResumen[]>()
  for (const n of notas) {
    let destino: ParadaParaResumen | undefined
    if (n.parada_id) {
      destino = paradaPorId.get(n.parada_id)
      if (!destino) continue
      // La nota ya está escrita en la observación (y la duplicaríamos) SÓLO si el
      // parte quedó "visitado" —ahí se hornea el resumen— Y la nota es anterior a
      // esa escritura. Si no se visitó, o la nota es posterior, no está en la
      // observación: hay que mostrarla.
      if (
        destino.visitaVisitada &&
        destino.visitaGuardadaEn &&
        !esPosterior(n.creado_en, destino.visitaGuardadaEn)
      )
        continue
    } else {
      if (!n.cliente_id) continue
      const candidatas = paradasPorCliente.get(n.cliente_id)
      if (!candidatas || candidatas.length === 0) continue
      destino =
        candidatas.length === 1
          ? candidatas[0]
          : (candidatas.find((p) => p.direccion_id && p.direccion_id === n.direccion_id) ??
            candidatas[0])
    }
    const arr = renglonesPorParada.get(destino.id) ?? []
    arr.push(...n.items)
    renglonesPorParada.set(destino.id, arr)
  }

  const out = new Map<string, string>()
  for (const [paradaId, renglones] of renglonesPorParada) {
    const partes = resumenDeRenglonesDeVisita(renglones)
      .map((r) => r.trim())
      .filter(Boolean)
    if (partes.length > 0) out.set(paradaId, enumerar(partes))
  }
  return out
}

/**
 * Para cada parada, los RENGLONES de TODAS las notas de ese día de ese cliente
 * —las que ya están horneadas en la observación y las sueltas—, enganchadas a su
 * parada.
 *
 * A diferencia de `resumenesDePedidoSueltoPorParada`, NO excluye las notas que ya
 * se hornearon en la observación: con estos renglones `observacionConCantidades`
 * recalcula el resumen y lo reemplaza DENTRO de la observación del rol para que
 * salga con las cantidades al día ("3× 300x96"), aunque la visita se haya
 * registrado con una versión vieja de la app que lo guardaba sin contar. Devuelve
 * los renglones crudos (no el resumen armado) justamente porque el que reemplaza
 * necesita calcular las DOS versiones —la vieja y la nueva— desde los mismos datos.
 */
export function resumenesDePedidoPorParada(
  paradas: Pick<ParadaParaResumen, 'id' | 'cliente_id' | 'direccion_id'>[],
  notas: NotaSuelta[],
): Map<string, RenglonParaResumen[]> {
  type P = Pick<ParadaParaResumen, 'id' | 'cliente_id' | 'direccion_id'>
  const paradaPorId = new Map<string, P>()
  const paradasPorCliente = new Map<string, P[]>()
  for (const p of paradas) {
    paradaPorId.set(p.id, p)
    if (!p.cliente_id) continue
    const arr = paradasPorCliente.get(p.cliente_id) ?? []
    arr.push(p)
    paradasPorCliente.set(p.cliente_id, arr)
  }

  const renglonesPorParada = new Map<string, RenglonParaResumen[]>()
  for (const n of notas) {
    let destino: P | undefined
    if (n.parada_id) {
      destino = paradaPorId.get(n.parada_id)
      if (!destino) continue
    } else {
      // Misma regla de enganche que las sueltas: por cliente, y por dirección
      // cuando hay varias sucursales.
      if (!n.cliente_id) continue
      const candidatas = paradasPorCliente.get(n.cliente_id)
      if (!candidatas || candidatas.length === 0) continue
      destino =
        candidatas.length === 1
          ? candidatas[0]
          : (candidatas.find((p) => p.direccion_id && p.direccion_id === n.direccion_id) ??
            candidatas[0])
    }
    const arr = renglonesPorParada.get(destino.id) ?? []
    arr.push(...n.items)
    renglonesPorParada.set(destino.id, arr)
  }

  return renglonesPorParada
}

/**
 * El resumen de los renglones en el formato VIEJO —el que guardaban en la
 * observación las versiones de la app anteriores a 1.7.2—: lista las medidas sin
 * la cantidad adelante y SIN repetir una medida idéntica ("Afilado de sierras
 * circulares: 300x96, 250x80").
 *
 * No es código muerto: es el "antes" que `observacionConCantidades` busca dentro
 * de la observación congelada para reemplazarlo por el formato nuevo (con la
 * cantidad). Tiene que reproducir EXACTO lo que se horneó, así que es una copia
 * fiel de la rama de servicios de `resumenDeRenglonesDeVisita` de aquella época.
 * La venta nunca cambió de formato (ya llevaba la cantidad), así que se arma igual
 * y sus frases coinciden con las del formato nuevo (no se reemplazan).
 */
export function resumenFormatoAnterior(renglones: RenglonParaResumen[]): string[] {
  const porServicio = new Map<TipoServicio, Map<Herramienta, string[]>>()
  const ventas: string[] = []

  for (const r of renglones) {
    if (!r.servicio) continue

    if (r.servicio === 'venta') {
      const cantidad = r.cantidad && r.cantidad > 0 ? r.cantidad : 1
      const nombre = r.herramienta
        ? (cantidad === 1 ? EN_SINGULAR[r.herramienta] : EN_LA_DESCRIPCION[r.herramienta]) ?? ''
        : ''
      const medidas = medidasDelDetalle(r.detalle)
      const base = ['Venta', String(cantidad), nombre].filter(Boolean).join(' ')
      ventas.push(medidas ? `${base} ${medidas}` : base)
      continue
    }

    const porHerramienta = porServicio.get(r.servicio) ?? new Map<Herramienta, string[]>()
    porServicio.set(r.servicio, porHerramienta)

    const clase = (r.detalle?.sierra_clase as SierraClase | undefined) ?? null
    const herramienta = herramientaEnLaDescripcion(r.herramienta, clase)
    if (!herramienta) continue

    const medida =
      r.servicio === 'reclamo'
        ? ''
        : medidaCompacta(
            herramienta,
            {
              diametro_exterior: r.detalle?.diametro_exterior,
              diametro: r.detalle?.diametro,
              largo_util: r.detalle?.largo_util,
              largo: r.detalle?.largo,
              ancho: r.detalle?.ancho,
              espesor: r.detalle?.espesor,
              paso: r.detalle?.paso,
              dientes: r.cantidad_dientes,
            },
            r.detalle?.cabezal_de_cuchillas === true,
          )
    const lista = porHerramienta.get(herramienta) ?? []
    lista.push(medida)
    porHerramienta.set(herramienta, lista)
  }

  const servicios = [...porServicio].map(([servicio, porHerramienta]) => {
    const etiqueta = servicioEnFrase(servicio)
    const prep = PREPOSICION[servicio] ?? 'de'
    if (porHerramienta.size === 0) return etiqueta
    const grupos = [...porHerramienta].map(([herramienta, medidas]) => {
      const nombre = EN_LA_DESCRIPCION[herramienta] ?? ''
      // El "antes": sin repetir una medida idéntica (dos sierras 300x96 → "300x96").
      const unicas = [...new Set(medidas.filter(Boolean))]
      return unicas.length > 0 ? `${nombre}: ${unicas.join(', ')}` : nombre
    })
    return `${etiqueta} ${prep} ${grupos.join('; ')}`
  })

  return [...servicios, ...ventas]
}

/** `a` es posterior a `b` (dos timestamps ISO). Ante la duda (fecha ilegible), muestra. */
function esPosterior(a: string, b: string): boolean {
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  if (Number.isNaN(ta) || Number.isNaN(tb)) return true
  return ta > tb
}

/**
 * Pega el resumen del pedido al final del texto del resultado, como una frase
 * más. Respeta el formato que ya arma la app en la observación: una oración
 * terminada en punto.
 */
export function combinarObservacionYResumen(
  base: string,
  resumen: string | undefined | null,
): string {
  if (!resumen) return base
  const b = base.trim()
  if (!b) return `${resumen}.`
  const sep = /[.!?]$/.test(b) ? ' ' : '. '
  return `${b}${sep}${resumen}.`
}

/**
 * Cuánto puede medir la línea antes de comerse dos renglones del recuadro.
 *
 * El recuadro de la descripción general tiene alto fijo y recorta sin avisar
 * (ver `ALTO_DESCRIPCION_MM` en la plantilla de impresión). A 7,5 pt entran
 * unos 125 caracteres por renglón; con 120 queda margen y la línea nunca pasa
 * de uno.
 */
const LARGO_MAXIMO_LINEA = 120

/**
 * Qué trabajo hay que hacer, y sobre qué. Encabeza la descripción general.
 *
 * Sale de los renglones y no de una casilla aparte: el servicio y la
 * herramienta ya se cargan renglón por renglón, y pedirle al vendedor que los
 * vuelva a escribir en la descripción es pedirle que copie a mano algo que la
 * app ya sabe —y que va a quedar desactualizado en cuanto agregue un renglón—.
 *
 * Va una parte por servicio, porque una misma nota puede llevar más de uno:
 *
 *     AFILADO de sierras circulares y fresas
 *     AFILADO de sierras circulares · VENTA de mechas
 *     RECLAMO por fresas
 *
 * El servicio en mayúscula y la herramienta en minúscula: el servicio es lo
 * único que en fábrica hace falta leer sin acercarse, y la minúscula deja claro
 * que eso es dato cargado y no un rótulo del formulario.
 *
 * Se arma con los renglones DE ESA NOTA, no con todos los de la carga. Cuando
 * la carga se parte en varias notas por grupo de facturación, cada una se lleva
 * los suyos: una nota de afilado que dijera "VENTA de mechas" porque el
 * vendedor cargó mechas en la nota hermana estaría mintiendo sobre lo que
 * fábrica tiene que hacer con esas piezas.
 *
 * Devuelve '' mientras no haya ningún renglón con herramienta elegida: al
 * principio de la carga no hay nada que anunciar, y una línea a medio armar es
 * peor que ninguna.
 */
/**
 * Cómo se anuncia el trabajo de un renglón.
 *
 * Casi siempre es su operación a secas. La excepción es el renglón que además
 * repara sus dientes rotos: ahí son DOS trabajos sobre la misma pieza —los
 * rotos se reparan, los sanos se rectifican— y los dos tienen que estar en la
 * descripción. Es lo primero que se lee en fábrica, y leer sólo RECTIFICADO
 * manda a hacer la mitad del trabajo.
 *
 * Un renglón que ya ES una reparación no se duplica: diría REPARACIÓN Y
 * REPARACIÓN.
 */
function etiquetaDelTrabajo(item: FormularioItemNota): string {
  const propia = ETIQUETA_TIPO_SERVICIO[item.servicio]
  const reparaAparte =
    item.dientes_rotos && item.reparar_dientes === true && item.servicio !== 'reparacion'
  return reparaAparte ? `${ETIQUETA_TIPO_SERVICIO.reparacion} Y ${propia}` : propia
}

export function lineaDeServicio(items: FormularioItemNota[]): string {
  /**
   * Agrupado por lo que ANUNCIA cada renglón, no por su operación.
   *
   * Dos rectificados se juntan en una sola frase, como antes. Pero uno que
   * además repara anuncia otra cosa, así que va en su propio grupo: mezclarlos
   * pondría los dos bajo el mismo rótulo y uno de los dos quedaría mal dicho.
   */
  const porTrabajo = new Map<
    string,
    { servicio: TipoServicio; destinos: Map<string, Herramienta[]>; medidas: string[] }
  >()

  for (const item of items) {
    if (!item.herramienta) continue
    const etiqueta = etiquetaDelTrabajo(item)
    const grupo = porTrabajo.get(etiqueta) ?? {
      servicio: item.servicio,
      destinos: new Map<string, Herramienta[]>(),
      medidas: [] as string[],
    }
    // En minúscula, como las herramientas: la línea es una frase, no un rótulo.
    const maquina = (item.maquina || '').trim().toLowerCase()
    const suyas = grupo.destinos.get(maquina) ?? []
    // Con qué nombre se anuncia, que en el incisor no es el de la herramienta:
    // "AFILADO DE SIERRAS CIRCULARES E INCISORES" es lo que hay en la caja.
    const nombra = herramientaEnLaDescripcion(item.herramienta, item.sierra_clase)
    if (nombra && !suyas.includes(nombra)) suyas.push(nombra)
    grupo.destinos.set(maquina, suyas)
    // La medida de la pieza, para listarla después del tipo. La venta y el
    // reclamo no la llevan: la venta sale del catálogo y el reclamo es POR la
    // pieza, no un trabajo sobre ella.
    if (!esRenglonDeArticulo(item.servicio)) {
      const medida = medidaCompacta(
        nombra,
        {
          diametro_exterior: item.diametro_exterior,
          diametro: item.diametro,
          largo_util: item.largo_util,
          largo: item.largo,
          ancho: item.ancho,
          espesor: item.espesor,
          paso: item.paso,
          dientes: item.cantidad_dientes,
        },
        item.cabezal_de_cuchillas === true,
      )
      if (medida) grupo.medidas.push(medida)
    }
    porTrabajo.set(etiqueta, grupo)
  }

  if (porTrabajo.size === 0) return ''

  const grupos = [...porTrabajo].map(([etiqueta, { servicio, destinos, medidas }]) => {
    /**
     * Cada herramienta con su destino, no todas las máquinas al final.
     *
     * "sierras circulares para escuadradora y máquina múltiple" se lee como
     * una sierra que sirve para las dos, y son dos sierras distintas que van
     * a máquinas distintas. Emparejadas queda dicho cuál va a dónde, que es
     * lo que en fábrica hay que saber para repartirlas.
     *
     * Cuando el destino cambia pero la herramienta es la misma no se repite
     * —"para escuadradora y para máquina múltiple"—: nombrarla dos veces no
     * agrega nada y come el renglón, que es corto.
     */
    const partes: string[] = []
    let anterior = ''
    for (const [maquina, herramientas] of destinos) {
      const nombres = enumerar(herramientas.map((h) => EN_LA_DESCRIPCION[h]))
      const mismas = nombres === anterior
      anterior = nombres
      // La máquina es un agregado: mientras no la elijan, la línea dice lo
      // esencial igual y no queda un "para" colgado.
      partes.push(maquina ? `${mismas ? '' : nombres + ' '}para ${maquina}` : nombres)
    }
    // Con `enumerar` y no con " y " suelto: tres destinos daban "y ... y ..."
    // y se lee como una lista mal escrita.
    const prep = PREPOSICION[servicio] ?? 'de'
    const base = `${etiqueta} ${prep} ${enumerar(partes)}`
    // El listado de medidas va al final del grupo, después del "para máquina":
    // "AFILADO de sierras circulares para escuadradora: 300x96, 250x80". Sin
    // repetir una medida idéntica.
    const unicas = [...new Set(medidas)]
    // Sólo los tipos, sin máquina ni medidas —"AFILADO de sierras circulares"—:
    // el recurso informativo cuando lo demás no entra en el renglón.
    const tiposDelGrupo = [...new Set([...destinos.values()].flat())]
    const tipos = `${etiqueta} ${prep} ${enumerar(tiposDelGrupo.map((h) => EN_LA_DESCRIPCION[h]))}`
    return { tipos, base, conMedida: unicas.length > 0 ? `${base}: ${unicas.join(', ')}` : base }
  })

  // Se elige la forma más completa que entre en el renglón (el recuadro tiene
  // alto fijo y recorta sin avisar): con medidas; si no, con máquinas; si no,
  // sólo los tipos; y como último recurso los servicios pelados. Las cuatro
  // formas las reconoce `LINEA_DE_SERVICIO`, así que ninguna se duplica al
  // reabrir la nota. Qué medida tiene cada pieza ya está renglón por renglón en
  // la tabla de abajo.
  const conMedidas = grupos.map((g) => g.conMedida).join(' · ')
  if (conMedidas.length <= LARGO_MAXIMO_LINEA) return conMedidas

  const sinMedidas = grupos.map((g) => g.base).join(' · ')
  if (sinMedidas.length <= LARGO_MAXIMO_LINEA) return sinMedidas

  const tiposSolos = grupos.map((g) => g.tipos).join(' · ')
  if (tiposSolos.length <= LARGO_MAXIMO_LINEA) return tiposSolos

  return [...porTrabajo.keys()].join(' · ')
}

const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Cómo se reconoce la línea que pone `lineaDeServicio`.
 *
 * Matchea la línea ENTERA, no un prefijo, y se arma con las tablas de verdad
 * —servicios y herramientas— así que no se puede desincronizar.
 *
 * Que sea la línea entera importa: con un reconocedor por prefijo, un vendedor
 * que escribiera "AFILADO de urgencia, el cliente pasa el jueves" perdía
 * también "el cliente pasa el jueves" al reabrir la nota para corregirla, sin
 * que nada avisara. Esa frase empieza igual que la línea automática pero no lo
 * es, y así no matchea.
 */
const LINEA_DE_SERVICIO = (() => {
  const etiquetas = Object.values(ETIQUETA_TIPO_SERVICIO).map(escaparRegex)
  /**
   * También la forma compuesta, "REPARACIÓN Y RECTIFICADO".
   *
   * Va PRIMERO en la alternancia: si "RECTIFICADO" se probara antes, matchearía
   * la mitad de la frase y el reconocedor —que exige la línea entera— diría que
   * no es suya. Esa línea volvería al campo del vendedor y cada corrección de
   * la nota agregaría una copia.
   */
  const compuestas = etiquetas.map(
    (e) => `${escaparRegex(ETIQUETA_TIPO_SERVICIO.reparacion)} Y ${e}`,
  )
  const servicios = [...compuestas, ...etiquetas].join('|')
  const herramientas = Object.values(EN_LA_DESCRIPCION).map(escaparRegex).join('|')
  const lista = `(?:${herramientas})(?:, (?:${herramientas}))*(?: y (?:${herramientas}))?`
  // La máquina también sale de su tabla de verdad, así que sumar una máquina
  // nueva no puede dejar el reconocedor atrás.
  const maquinas = MAQUINAS.map((m) => escaparRegex(m.toLowerCase())).join('|')
  const listaMaquinas = `(?:${maquinas})(?:, (?:${maquinas}))*(?: y (?:${maquinas}))?`
  /**
   * La forma emparejada: "... para escuadradora y para máquina múltiple", y
   * también "... para escuadradora y fresas para tupí".
   *
   * El `(?:${lista} )?` de la repetición es el que hace las dos: con la
   * herramienta cuando cambia, sin ella cuando se repite.
   */
  // El listado de medidas que `lineaDeServicio` agrega al final del grupo
  // ("…: 300x96, 250x80"). Mismo token que emite `medidaCompacta`, así que toda
  // línea generada se reconoce. Opcional: las líneas viejas no lo traen.
  const listaMedidas = `${MEDIDA_TOKEN}(?:, ${MEDIDA_TOKEN})*`
  const parte =
    `(?:${servicios}) (?:de|por) ${lista}(?: para ${listaMaquinas})?` +
    `(?:(?:, | y )(?:${lista} )?para ${listaMaquinas})*` +
    `(?:: ${listaMedidas})?`
  // La segunda forma es la corta, la que sale cuando la completa no entra en un
  // renglón: los servicios solos. El `*` (no `+`) es a propósito: el último
  // recurso de `lineaDeServicio`, con UN solo servicio, es una palabra sola
  // ("AFILADO"); con `+` no se reconocía y se duplicaba al reabrir la nota.
  const corta = `(?:${servicios})`
  return new RegExp(`^(?:${parte}(?: · ${parte})*|${corta}(?: · ${corta})*)$`)
})()

/**
 * La descripción general **como la escribió el vendedor**, sin la línea de
 * servicio que le pega la app al guardar.
 *
 * Mismo motivo que `sinAvisosDeAgujero`: al reabrir una nota para corregirla,
 * la línea automática volvía al campo como si fuera texto del vendedor y al
 * guardar se agregaba otra. Cada corrección dejaba una línea más.
 */
export function sinLineaDeServicio(texto: string | null | undefined): string {
  return String(texto ?? '')
    .split('\n')
    .filter((linea) => !LINEA_DE_SERVICIO.test(linea.trim()))
    .join('\n')
    .trim()
}

/**
 * La descripción general que va guardada en la nota, con sus tres partes.
 *
 *  1. **Qué hay que hacer y sobre qué** — "AFILADO de sierras circulares". Lo
 *     arma la app con los renglones; el vendedor ya lo cargó ahí y no tiene por
 *     qué escribirlo dos veces.
 *  2. **Los avisos de agujero.** Dato de taller: si la pieza no trae el agujero
 *     de fábrica, hay que saberlo antes de tocarla.
 *  3. **Lo que agrega el vendedor**, tal cual lo escribió o lo dictó.
 *
 * En ese orden, y el orden es una decisión: el recuadro del papel tiene alto
 * fijo y lo que no entra se recorta en silencio, así que último va lo que menos
 * duele perder. El servicio y el agujero los necesita fábrica para trabajar; el
 * comentario del vendedor es un agregado. Antes el texto del vendedor iba
 * primero y lo que se caía eran los avisos de agujero.
 *
 * Vive acá y no en la app porque la usan los tres caminos que crean notas —la
 * app, la corrección de una nota ya creada y el probador— y ya pasó que una
 * copia quedara atrás.
 *
 * Los `items` son los de ESA nota, no los de toda la carga.
 */
export function descripcionGeneralDeLaNota(
  textoDelVendedor: string,
  items: FormularioItemNota[],
): string {
  return [
    lineaDeServicio(items),
    ...avisosDeAgujero(items),
    ...avisosDeMecanizado(items),
    textoDelVendedor.trim(),
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * Los avisos de agujero que van a la descripción general de la herramienta.
 * Uno por renglón que difiera, con la herramienta y las dos medidas, para que
 * en el taller se sepa a cuál de las piezas corresponde.
 */
export function avisosDeAgujero(items: FormularioItemNota[]): string[] {
  const avisos: string[] = []
  for (const item of items) {
    // La venta y el reclamo no generan avisos: la herramienta sale del catálogo
    // con su agujero de fábrica, no hay una pieza del cliente para comparar.
    if (esRenglonDeArticulo(item.servicio)) continue
    const a = agujeroDelRenglon(item)
    if (a.ajuste === 'de_fabrica' || !a.comparable) continue
    // Con el mismo nombre que usa el resto de la nota: un incisor con el
    // agujero agrandado decía "S.C. con agujero agrandado", justo debajo de
    // una línea que ya hablaba de incisores.
    const nombra = herramientaEnLaDescripcion(item.herramienta, item.sierra_clase)
    const que = nombra ? DESCRIPCION_SERVICIO[nombra] : 'Herramienta'
    const como = a.ajuste === 'agrandado' ? 'con agujero agrandado' : 'con buje reductor'
    avisos.push(
      `${que} ${como}: ${a.medida} mm (de fábrica ${item.diametro_interior_catalogo.trim()} mm)`,
    )
  }
  return avisos
}

/**
 * Los avisos del mecanizado que van a la descripción general.
 *
 * Uno por renglón de mecanizado, con la herramienta, qué se le hace al agujero
 * y las dos medidas —la que tiene y la que hay que dejarle—. Es lo que el taller
 * lee para saber qué pieza mecanizar y hasta dónde: "S.C.: agrandar el agujero
 * de 30 mm a 40 mm", "Fresa: achicar con buje el agujero de 40 mm a 30 mm".
 */
export function avisosDeMecanizado(items: FormularioItemNota[]): string[] {
  const avisos: string[] = []
  for (const item of items) {
    if (item.servicio !== 'mecanizado' || !item.herramienta) continue
    const actual = aNumero(item.diametro_interior)
    const destino = aNumero(item.diametro_interior_destino)
    const op = operacionMecanizado(actual, destino)
    if (!op) continue
    const que = DESCRIPCION_SERVICIO[item.herramienta]
    const verbo = op === 'buje' ? 'achicar con buje' : 'agrandar'
    avisos.push(
      `${que}: ${verbo} el agujero de ${item.diametro_interior.trim()} mm a ${item.diametro_interior_destino.trim()} mm`,
    )
  }
  return avisos
}

/** Cómo empiezan las líneas que agrega `avisosDeAgujero`. */
const LINEA_DE_AGUJERO = /\bcon (agujero agrandado|buje reductor):\s/

/** Cómo se reconoce una línea que agrega `avisosDeMecanizado`. */
const LINEA_DE_MECANIZADO = /: (achicar con buje|agrandar) el agujero de /

/**
 * La descripción general **como la escribió el vendedor**, sin los avisos de
 * agujero que le pegamos al guardar.
 *
 * Hace falta al volver a abrir una nota para corregirla: sin esto, los avisos
 * vuelven al campo como si fueran texto del vendedor y al guardar se agregan de
 * nuevo, así que cada corrección duplicaba la línea.
 */
export function sinAvisosDeAgujero(texto: string | null | undefined): string {
  return String(texto ?? '')
    .split('\n')
    .filter((linea) => !LINEA_DE_AGUJERO.test(linea) && !LINEA_DE_MECANIZADO.test(linea))
    .join('\n')
    .trim()
}

/**
 * Cómo empieza la observación que escribe el servidor cuando una carga produjo
 * varias notas ("Va con nota de pedido 000011, 000012").
 *
 * No es del vendedor: se aparta al abrir la nota para corregirla y se vuelve a
 * poner al guardar. Si quedara en la lista editable, alcanzaría con borrarla
 * sin querer para que dos notas hermanas dejaran de referenciarse.
 */
export const OBSERVACION_HERMANAS = 'Va con nota de pedido '

export function esObservacionDelSistema(texto: string): boolean {
  return texto.trimStart().startsWith(OBSERVACION_HERMANAS)
}

// ─────────────────────────────────────────────────────────────────────────────
// En qué nota de pedido cae cada renglón
//
// Un mismo cliente puede traer una sierra a afilar y llevarse una fresa: son
// dos comprobantes distintos porque se facturan distinto. El afilado se cobra
// en pesos y la venta se cotiza en dólares, y adentro de la venta hay dos
// cosas que la empresa factura por separado: las sierras sin fin y las fresas
// de producción nacional.
//
// El vendedor carga todo junto, como lo trae el cliente. El reparto en notas
// lo hace la app.
// ─────────────────────────────────────────────────────────────────────────────

export type GrupoNota =
  | 'servicio'
  | 'venta_general'
  | 'venta_sierra_sin_fin'
  | 'venta_fresa_nacional'

export const ETIQUETA_GRUPO_NOTA: Record<GrupoNota, string> = {
  servicio: 'AFILADO Y SERVICIOS',
  venta_general: 'VENTA',
  venta_sierra_sin_fin: 'VENTA · SIERRAS SIN FIN',
  venta_fresa_nacional: 'VENTA · FRESAS NACIONALES',
}

export const DESCRIPCION_GRUPO_NOTA: Record<GrupoNota, string> = {
  servicio: 'Se cobra en pesos. La nota sale sin tipo de cambio.',
  venta_general: 'Productos cotizados en dólares. La nota lleva el tipo de cambio.',
  venta_sierra_sin_fin: 'Van en su propia nota. Cotizadas en dólares.',
  venta_fresa_nacional: 'Van en su propia nota y se facturan en pesos.',
}

/**
 * ¿La nota lleva el tipo de cambio impreso?
 *
 * El afilado se cobra en pesos, así que poner una cotización sólo confunde: el
 * recuadro va vacío. Las fresas de producción nacional también se facturan en
 * pesos, por definición.
 */
export function grupoLlevaTipoDeCambio(grupo: GrupoNota): boolean {
  return grupo === 'venta_general' || grupo === 'venta_sierra_sin_fin'
}

export function grupoDeFacturacion(item: FormularioItemNota): GrupoNota {
  if (item.servicio !== 'venta') return 'servicio'
  if (item.herramienta === 'sierra_sin_fin') return 'venta_sierra_sin_fin'
  if (item.herramienta === 'fresa' && item.origen_fresa === 'nacional') {
    return 'venta_fresa_nacional'
  }
  return 'venta_general'
}

export interface NotaAgrupada {
  grupo: GrupoNota
  items: FormularioItemNota[]
  /** Los servicios que quedan dentro de esta nota, para su encabezado. */
  servicios: TipoServicio[]
  /** En pesos, para poder compararlo entre notas y guardarlo en una columna. */
  total: number
  llevaTipoDeCambio: boolean
  /** true cuando alguno de sus renglones se cotiza en dólares. */
  tieneDolares: boolean
}

/**
 * Reparte los renglones en las notas que correspondan, conservando el orden en
 * que el vendedor los cargó.
 */
export function agruparParaNotas(
  items: FormularioItemNota[],
  tipoCambio = 0,
): NotaAgrupada[] {
  const orden: GrupoNota[] = []
  const porGrupo = new Map<GrupoNota, FormularioItemNota[]>()

  for (const item of items) {
    const grupo = grupoDeFacturacion(item)
    if (!porGrupo.has(grupo)) {
      porGrupo.set(grupo, [])
      orden.push(grupo)
    }
    porGrupo.get(grupo)!.push(item)
  }

  return orden.map((grupo) => {
    const suyos = porGrupo.get(grupo)!
    const servicios: TipoServicio[] = []
    for (const i of suyos) if (!servicios.includes(i.servicio)) servicios.push(i.servicio)
    return {
      grupo,
      items: suyos,
      servicios,
      total: totalDeRenglones(suyos, tipoCambio),
      llevaTipoDeCambio: grupoLlevaTipoDeCambio(grupo),
      tieneDolares: tieneRenglonesEnDolares(suyos),
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// Medidas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Toda medida se escribe con coma decimal, y el punto se acepta como si fuera
 * coma: el vendedor tipea `3.2` o `3,2` según el teclado que le tocó y las dos
 * cosas significan lo mismo. Deja pasar un solo separador.
 */
export function normalizarMedida(texto: string): string {
  const limpio = String(texto ?? '').replace(/[^\d.,]/g, '').replace(/\./g, ',')
  const [entero, ...resto] = limpio.split(',')
  return resto.length ? `${entero},${resto.join('')}` : entero
}

/** "3,2 mm" — con la unidad, que es lo que evita la duda de si son mm o pulgadas. */
export function formatearMedida(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return ''
  const n = typeof valor === 'number' ? valor : aNumero(valor)
  if (!Number.isFinite(n) || n === 0) return ''
  return `${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })} mm`
}

/** "de 3 a 4 mm", "hasta 4 mm", "de 130 mm en adelante". */
export function describirRango(
  rangoMin: number | null | undefined,
  rangoMax: number | null | undefined,
): string {
  const min = rangoMin ?? null
  const max = rangoMax ?? null
  if (min === null && max === null) return 'sin rango'
  if (min === null || min === 0) return `hasta ${formatearMedida(max)}`
  if (max === null) return `de ${formatearMedida(min)} en adelante`
  return `de ${formatearMedida(min)} a ${formatearMedida(max)}`
}

// ─────────────────────────────────────────────────────────────────────────────
// El número de vendedor
// ─────────────────────────────────────────────────────────────────────────────

/**
 * El número de vendedor como va impreso en la nota: **sin los ceros de
 * adelante**.
 *
 * El Gestión los guarda rellenados a tres dígitos (`007`, `010`, `100`) y en el
 * talonario se escriben como el número que son. Quitar el relleno no cambia el
 * número: `007` y `7` son el mismo vendedor, y `010` y `100` quedan intactos
 * porque su cero no es relleno.
 *
 * `excepciones` lleva los códigos que conservan el cero de adelante porque en
 * la casa se los nombra así. Va como parámetro y no como una lista acá adentro
 * para que se pueda cambiar sin tocar esta función.
 */
/**
 * Códigos de vendedor que conservan el cero de adelante.
 *
 * PENDIENTE: son los de Valentín y Carlos, que en la casa se nombran con el
 * cero. Hasta saber cuáles son exactamente, la lista va vacía y todos los
 * códigos se imprimen sin relleno. Completar acá y no en la base: es una
 * convención de cómo se los llama, no un dato del vendedor.
 */
export const VENDEDORES_CON_CERO: string[] = []

export function numeroDeVendedorImpreso(
  codigo: string | null | undefined,
  excepciones: string[] = [],
): string {
  const t = String(codigo ?? '').trim()
  if (!t) return ''
  if (excepciones.includes(t)) return t
  // Sólo se sacan ceros de adelante, y nunca todos: "000" queda en "0".
  const sinCeros = t.replace(/^0+(?=\d)/, '')
  return sinCeros || t
}

/**
 * Cuántos dígitos lleva el número de nota cuando va con el vendedor adelante.
 *
 * Cuatro: el talonario va por la 81 y así entra hasta la 9999, que a este
 * ritmo son años. Con seis, `02-000081` ocupaba tres caracteres más que el
 * casillero del talonario, que es angosto.
 */
export const DIGITOS_NUMERO_DE_NOTA = 4

/**
 * El número de nota como va impreso: **el vendedor adelante**.
 *
 * `02-0081` es la nota 81 del vendedor 2. El prefijo son dos dígitos, con el
 * cero de relleno si hace falta, y sale del número de vendedor de ESA nota
 * —no del que la está mirando—, que es el mismo que se imprime en el casillero
 * "Vendedor Nº".
 *
 * Sin número de vendedor se escribe como siempre, `000081`. Pasa con notas
 * viejas, cargadas antes de que el campo fuera obligatorio: inventarles un
 * prefijo sería atribuírselas a alguien, y `0081` a secas se lee como otra
 * nota.
 *
 * `VENDEDORES_CON_CERO` **no** se pasa acá a propósito, y la diferencia sólo
 * aparecería con un código de tres dígitos que arranque en cero: el casillero
 * "Vendedor Nº" escribiría `007` y el prefijo `07`. Del lado de la base,
 * `interno.numero_de_nota_impreso` no conoce esa lista de excepciones —es una
 * convención de cómo se nombra a cada vendedor, no un dato de la tabla— así
 * que hacerle caso acá pondría a las dos mitades a escribir números distintos
 * para la misma nota, que es peor. Hoy la lista está vacía y no cambia nada.
 */
export function numeroDeNotaImpreso(
  numero: number | string | null | undefined,
  vendedorNumero?: string | null,
): string | null {
  if (numero === null || numero === undefined || numero === '') return null

  const vendedor = numeroDeVendedorImpreso(vendedorNumero)
  if (!vendedor) return String(numero).padStart(6, '0')

  return `${vendedor.padStart(2, '0')}-${String(numero).padStart(DIGITOS_NUMERO_DE_NOTA, '0')}`
}

/*
 * "Va con nota de pedido 000011, 000012" —el aviso que lleva cada nota cuando
 * la carga produjo varias— ya no se arma acá.
 *
 * Lo escribe `crear_notas_pedido` en la misma transacción que las crea, que es
 * el único momento en que los números existen y no puede fallar por separado.
 * Se saca la copia de TypeScript para que el formato tenga un solo dueño: dos
 * versiones de la misma frase terminan divergiendo y nadie se entera hasta que
 * sale distinta en dos comprobantes del mismo cliente.
 */

/** "$ 1.234,56" — formato argentino, que es como se lee la nota. */
export function formatearPesos(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return ''
  return `$ ${valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Deja sólo dígitos, coma y punto: el campo de precio no acepta letras. */
export function soloNumeros(texto: string): string {
  return texto.replace(/[^\d.,]/g, '')
}

// ─────────────────────────────────────────────────────────────────────────────
// Mapeo entre el formulario y las filas de `notas_pedido_items`
//
// `filaDeItem` arma la fila que se guarda; `itemDeFila` la reabre como renglón
// del formulario. Son PUROS —sin red, sin React— y viven acá, en compartido,
// para que el móvil y el panel de escritorio compartan EXACTAMENTE el mismo
// mapeo. Si divergieran, la misma nota corregida desde el teléfono y desde el
// panel saldría con precios o medidas distintos, y las dos cobran plata real.
// Antes vivían (privadas) en apps/movil/src/servicios/notasPedido.ts.
// ─────────────────────────────────────────────────────────────────────────────

/** Un número de la base al texto que el formulario sabe leer y escribir. */
export function comoTexto(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return ''
  // Con coma: el resto de la app tipea a la argentina y `aNumero` desambigua
  // mirando la coma primero. Un "1234.56" que vuelve de la base se leería como
  // mil doscientos treinta y cuatro con la lectura de miles.
  return String(valor).replace('.', ',')
}

export function comoCadena(valor: unknown): string {
  return valor === null || valor === undefined ? '' : String(valor)
}

/**
 * La fila de `notas_pedido_items` que corresponde a un renglón del formulario.
 *
 * Sin `nota_id`: la nota todavía no existe cuando esto se arma. Lo completa el
 * servidor, que es el único que sabe con qué id quedó cada nota.
 */
export function filaDeItem(i: FormularioItemNota, orden: number) {
  /**
   * De qué campo sale cada número lo decide el SERVICIO, no cuál está lleno.
   *
   * Antes era un `||`: `i.cantidad || i.unidades` y `i.precio_por_diente ||
   * i.precio`. Eso da por sentado que un renglón de venta nunca tiene cargados
   * los campos del afilado, y deja de ser cierto en cuanto el vendedor cambia
   * la operación del renglón —que es justamente para lo que está el
   * desplegable—: al pasar de AFILADO a VENTA se limpian la herramienta y el
   * código, pero la cantidad y el precio por diente quedan pegados, y como van
   * primero en el `||`, **ganan** sobre las unidades y el precio que el
   * vendedor acaba de cargar.
   *
   * El total de la nota salía bien —lo calcula `computoDeRenglon`, que sí mira
   * el servicio— pero la fila guardada quedaba con la cantidad y el unitario
   * del afilado, y la impresión los lee de ahí. La nota impresa no cerraba
   * contra su propio total.
   */
  // La venta y el reclamo se cargan como artículo: la cantidad son UNIDADES y el
  // unitario es PRECIO. El resto (afilado, etc.) usa CANTIDAD y PRECIO POR DIENTE.
  const comoArticulo = esRenglonDeArticulo(i.servicio)
  const cuantas = aNumero(comoArticulo ? i.unidades : i.cantidad)
  const unitario = aNumero(comoArticulo ? i.precio : i.precio_por_diente)
  // Qué campos son de ESTA herramienta: una cuchilla, una mecha o una sierra
  // sin fin no tiene dientes ni precio por diente (ni como plata ni como
  // característica). Si quedaron pegados de otra herramienta no se guardan, para
  // que la reimpresión no los tome y cobre por diente lo que se cotizó por largo.
  const campos = camposDelItem(i)

  return {
    orden,
    servicio: i.servicio,
    herramienta: i.herramienta,
    codigo_herramienta: i.codigo_herramienta || null,
    descripcion: i.descripcion || null,
    cantidad: Math.max(1, Math.round(cuantas) || 1),
    /**
     * Los dientes van SIEMPRE, también en la venta.
     *
     * Estaban en null: "los dientes son del afilado". Es cierto para lo que se
     * COBRA —una sierra de 72 dientes se vende por unidad, no por diente— y ese
     * riesgo ya está atajado donde corresponde: `computoDeRenglon` y
     * `computoDeFila` ponen `dientesPorHerramienta: 0` cuando el servicio es
     * venta, así que el precio no se multiplica por 72 venga o no el número.
     *
     * Pero además de un precio los dientes son una CARACTERÍSTICA de la pieza,
     * como el diámetro o el ancho de corte, y van a la columna Z-Paso de la
     * tabla técnica igual que las otras. Nulos acá, la nota de una venta de
     * sierras salía impresa sin decir de cuántos dientes eran, que es
     * justamente lo que la fábrica necesita para saber qué le llegó. Los pone
     * solo el buscador de la lista, del "Z=72" de la descripción: 124 de las
     * 130 sierras del catálogo lo traen.
     */
    cantidad_dientes: campos.includes('cantidad_dientes') ? aNumero(i.cantidad_dientes) || null : null,
    // El unitario es lo que sale de la lista de precios —por diente en el
    // afilado, por unidad en la venta— y el total es la multiplicación.
    precio_unitario: comoArticulo
      ? unitario || null
      : campos.includes('precio_por_diente')
        ? unitario || null
        : null,
    // A precio de LISTA, igual que el unitario. Lo que se cobra de verdad sale
    // de aplicarle `descuento_porcentaje`, y el total ya descontado de la nota
    // entera esta en `notas_pedido.total`.
    //
    // Guardarlo ya descontado rompia la reimpresion: al volver a imprimir, esta
    // columna alimenta `precioTotalDirecto` en las herramientas que no se
    // cobran por diente, y el descuento se habria aplicado dos veces.
    precio_total: totalDeListaDelRenglon(i) || null,
    // En qué moneda están esos dos. El afilado siempre en pesos; la venta,
    // en la de la lista de precios de la que salió el artículo.
    moneda: i.servicio === 'venta' ? i.moneda : 'ARS',
    codigos_computo: i.codigos_computo,
    promocion: i.promocion,
    // El porcentaje va a su propia columna: es plata, y la oficina tiene que
    // poder preguntar cuanto se desconto sin abrir el jsonb renglon por
    // renglon. `precio_unitario` y `precio_total` se quedan en precio de
    // lista: son los que se imprimen, y son los que hacen que la cuenta de la
    // hoja cierre contra el porcentaje.
    descuento_porcentaje: descuentoDelRenglon(i) || null,
    dientes_rotos: i.dientes_rotos,
    // Las medidas propias de cada herramienta. Se guardan sólo las que tienen
    // valor, para que el detalle no se llene de campos vacíos.
    detalle: Object.fromEntries(
      Object.entries({
        diametro_exterior: i.diametro_exterior,
        // El agujero que lleva la pieza: el cargado, o el de fábrica si no lo
        // cargaron. Va siempre, para que la fábrica no tenga que buscarlo.
        diametro_interior: agujeroDelRenglon(i).medida,
        diametro_interior_catalogo: i.diametro_interior_catalogo,
        // El agujero a hacer: sólo en el mecanizado. Es el otro extremo del
        // trabajo, y de él (contra el de arriba) sale la operación y el código.
        diametro_interior_destino: i.diametro_interior_destino,
        ajuste_agujero: agujeroDelRenglon(i).ajuste,
        diametro: i.diametro,
        ancho_corte: i.ancho_corte,
        largo: i.largo,
        ancho: i.ancho,
        // El desarrollo de la sierra sin fin, en metros. Va al detalle para que
        // la nota reabra con el dato y la cuenta por metro se pueda rehacer.
        desarrollo: i.desarrollo,
        // El precio POR METRO de la sierra sin fin. No es el total (ése es hojas
        // × desarrollo × este precio) ni el unitario que se imprime, así que no
        // cabe en `precio_unitario`; se guarda acá —sólo en la sierra sin fin—
        // para poder recalcular el total al reabrir la nota y cambiar las hojas
        // o el desarrollo. El filtro de abajo lo descarta cuando viene vacío.
        precio_por_metro: i.herramienta === 'sierra_sin_fin' ? i.precio : '',
        largo_util: i.largo_util,
        // A qué largo se rebaja. Es la mitad del trabajo —la otra es el largo
        // que tiene hoy— así que sin esto la fábrica no sabe qué hacer.
        largo_rebajado: i.largo_rebajado,
        espesor: i.espesor,
        paso: i.paso,
        // Qué tipo de pieza es. Va guardado y no derivado de la descripción:
        // al reabrir la nota el desplegable tiene que volver contestado, y de
        // un texto ya armado no se saca de vuelta el valor que lo generó.
        tipo_pieza: i.tipo_pieza,
        // Que este cabezal se afila como cuchillas. Se guarda para reabrir el
        // renglón con la forma correcta y —clave— para que la reimpresión sepa
        // que se cobra por largo y no por diente. Sólo cuando es cierto: el
        // filtro de abajo descarta el `null`.
        cabezal_de_cuchillas: i.cabezal_de_cuchillas ? true : null,
        // Sierra o incisor. Va guardado por lo mismo que el tipo de pieza: la
        // descripción del renglón sale de acá —"Incisor" en vez de "S.C."— y
        // de un texto ya armado no se saca de vuelta la respuesta que lo
        // generó. Al reabrir la nota el desplegable tiene que volver
        // contestado.
        sierra_clase: i.sierra_clase,
        // La marca de la sierra. El filtro de abajo la descarta si está vacía
        // (herramientas que no son sierra, o sierra sin marca).
        sierra_marca: i.sierra_marca,
        tipo_mecha: i.tipo_mecha,
        // Las dos respuestas que eligen el código de afilado de la mecha. Se
        // guardan por lo mismo que las tres de la cuchilla: al reabrir la nota
        // el selector tiene que volver contestado, no en blanco con el código
        // puesto y sin que se vea de dónde salió.
        mecha_material: i.mecha_material,
        mecha_dientes: aNumero(i.mecha_dientes) || null,
        // Qué se afila en una integral de metal duro: punta / hélice / las dos.
        // Sólo si el renglón SIGUE siendo esa integral: su código vive en
        // codigos_computo, y al cambiar de herramienta ese arreglo se vacía. Así un
        // afilado que quedó pegado en el formulario no viaja al detalle ni termina
        // impreso sobre una sierra. El filtro de abajo descarta el null resultante.
        mecha_afilado: pideTipoAfiladoMecha(i.codigos_computo?.[0]) ? i.mecha_afilado : null,
        mano: i.mano,
        // Las tres respuestas que eligen el código de afilado de cuchilla. No
        // se imprimen: se guardan para que al volver a abrir la nota el
        // selector aparezca contestado y no en blanco con el código puesto.
        cuchilla_tipo: i.cuchilla_tipo,
        cuchilla_material: i.cuchilla_material,
        cuchilla_trabajo: i.cuchilla_trabajo,
        afilado_reparacion: i.afilado_reparacion,
        origen_fresa: i.origen_fresa,
        // En un reclamo, sobre qué trabajo se reclama. El filtro de abajo lo
        // descarta cuando es null (los renglones que no son reclamo).
        servicio_reclamado: i.servicio_reclamado,
        // En qué máquina trabaja la pieza. Va guardado porque la descripción
        // general se rearma al corregir la nota, y sin esto la línea perdería
        // el "para escuadradora" en cada corrección.
        maquina: i.maquina,
        // De qué servicio venía antes de que los dientes rotos lo pasaran a
        // rectificado: sin esto, al reabrir la nota destildar "dientes rotos"
        // no sabría a qué servicio volver.
        servicio_antes_de_rotos: i.servicio_antes_de_rotos,
        // Los dientes rotos y su reparación. La impresión los necesita para
        // separar la línea de afilado de la de reparación.
        dientes_rotos_cantidad: i.dientes_rotos ? aNumero(i.dientes_rotos_cantidad) || null : null,
        reparar_dientes: i.dientes_rotos ? i.reparar_dientes : null,
        codigo_reparacion: i.codigo_reparacion,
        precio_reparacion_unitario: aNumero(i.precio_reparacion_por_diente) || null,
        // Los rascadores: cuántos, con qué código y a qué precio. Sin esto la
        // nota impresa no puede rehacer su línea, que es plata aparte de la de
        // los dientes.
        rascadores: aNumero(i.rascadores) || null,
        codigo_rascador: i.codigo_rascador,
        precio_rascador_unitario: aNumero(i.precio_rascador_unitario) || null,
        // Sólo se guardan cuando son ciertas: `null` lo descarta el filtro de
        // abajo, y así el detalle no se llena de "sin_cargo: false". El reclamo
        // va sin cargo siempre, tenga la marca puesta o no.
        sin_cargo: i.sin_cargo || i.servicio === 'reclamo' ? true : null,
        reparacion_sin_cargo: i.reparacion_sin_cargo ? true : null,
      }).filter(([, v]) => v !== '' && v !== null && v !== undefined),
    ),
  }
}

/** Los estados en los que una nota todavía se puede corregir. */
export const ESTADOS_EDITABLES: EstadoNotaPedido[] = ['pendiente', 'pendiente_cliente']

/**
 * ¿Se puede corregir?
 *
 * **Lo que cierra la puerta es el papel, no el estado.** Hay un caso, hecho a
 * propósito, donde la nota se imprime y el estado no cambia: las que esperan el
 * código de cliente quedan en `pendiente_cliente` con `impresa_en` sellado,
 * para no caerse de la cola de Administración. Mirando sólo el estado, ésas
 * salían en papel y se seguían pudiendo editar: la fábrica con un comprobante
 * y la base con otro.
 *
 * `impresaEn` es opcional para no romper a quien todavía llame con el estado
 * solo, pero todas las pantallas se lo pasan.
 */
export function sePuedeCorregir(
  estado: string | null | undefined,
  impresaEn?: string | null,
): boolean {
  if (impresaEn) return false
  return ESTADOS_EDITABLES.includes(estado as EstadoNotaPedido)
}

/** Una nota traída de la base, lista para volver a abrirse en el formulario. */
export interface BorradorNota {
  notaId: string
  numero: number | null
  estado: EstadoNotaPedido
  encabezado: FormularioNotaEncabezado
  servicios: TipoServicio[]
  tipoNota: TipoNotaPedido | null
  /** ISO corto (`2026-08-20`), como lo guarda la base. */
  fechaEntrega: string | null
  condicionVenta: CondicionVenta | null
  condicionDetalle: string
  /** Sólo las del vendedor: las que escribe el servidor van aparte. */
  observaciones: string[]
  /** Las del servidor ("Va con nota de pedido…"), para devolverlas al guardar. */
  observacionesDelSistema: string[]
  items: FormularioItemNota[]
  /** Vacío cuando la nota no lleva tipo de cambio (las de afilado). */
  tipoCambio: string
  cotizacionFecha: string | null
}

/** Reverso de `filaDeItem`: una fila de la base vuelta renglón del formulario. */
export function itemDeFila(fila: Record<string, unknown>): FormularioItemNota {
  const detalle = (fila.detalle ?? {}) as Record<string, unknown>
  const servicio = (fila.servicio as TipoServicio) ?? 'afilado'
  // La venta y el reclamo se guardaron como artículo (la cantidad son UNIDADES);
  // el resto como servicio (CANTIDAD y PRECIO POR DIENTE). Se reabre con la
  // misma forma con que se guardó.
  const comoArticulo = esRenglonDeArticulo(servicio)

  /**
   * El agujero se guarda siempre —el cargado, o el de fábrica si no cargaron—
   * así que al volver hay que distinguir cuál de los dos era. Si coincide con
   * el de catálogo, el vendedor no había cargado nada: el campo vuelve vacío,
   * que es como estaba.
   */
  const agujeroGuardado = comoCadena(detalle.diametro_interior)
  const agujeroCatalogo = comoCadena(detalle.diametro_interior_catalogo)
  /**
   * En el MECANIZADO el agujero actual NO es el "opcional que cae al de fábrica"
   * del afilado: es el punto de partida obligatorio del trabajo, y lo normal es
   * que coincida con el de fábrica (la pieza viene como salió y el trabajo lo
   * cambia). Si se colapsara a '' como en el afilado, al reabrir la nota la
   * operación quedaría sin resolver y el selector borraría el código y el precio
   * ya cotizados. Por eso acá vuelve tal cual se guardó.
   */
  const agujeroCargado =
    servicio === 'mecanizado'
      ? agujeroGuardado
      : agujeroGuardado && agujeroGuardado !== agujeroCatalogo
        ? agujeroGuardado
        : ''

  return {
    ...ITEM_VACIO,
    servicio,
    // Ya fue decidida cuando se creó la nota: no se vuelve a preguntar.
    servicio_elegido: true,
    herramienta: (fila.herramienta as Herramienta | null) ?? null,

    codigo_herramienta: comoCadena(fila.codigo_herramienta),
    unidades: comoArticulo ? comoCadena(fila.cantidad) : '',
    promocion: fila.promocion === true,
    // `numeric` vuelve como '10.00'; el desplegable trabaja con '10'.
    descuento:
      fila.descuento_porcentaje == null ? '' : String(Number(fila.descuento_porcentaje)),
    /**
     * El unitario va a los dos campos a propósito.
     *
     * En la base es una sola columna, pero el formulario lo lee de dos lugares
     * según la herramienta: `precio_por_diente` en las que se cobran por
     * diente, `precio` en las mechas —donde el total se recalcula al cambiar
     * las unidades—. Dejarlo sólo en el primero hacía que una mecha corregida
     * no volviera a calcular su total. Para la cuenta es inocuo: en un renglón
     * de servicio `precio` no interviene.
     */
    // En la sierra sin fin `precio` es el precio POR METRO, que se guardó en el
    // detalle (no en `precio_unitario`, que ahí va nulo): así, al reabrir, la
    // cuenta por metro vuelve a tener su base y recalcula si cambian las hojas o
    // el desarrollo. En el resto, sigue siendo el unitario de la lista.
    precio: comoCadena(detalle.precio_por_metro) || comoTexto(fila.precio_unitario),
    origen_fresa: (detalle.origen_fresa as OrigenFresa | null) ?? null,
    servicio_reclamado: (detalle.servicio_reclamado as TipoServicio | null) ?? null,
    maquina: comoCadena(detalle.maquina),
    servicio_antes_de_rotos:
      (detalle.servicio_antes_de_rotos as TipoServicio | null) ?? null,
    moneda: fila.moneda === 'USD' ? 'USD' : 'ARS',

    cantidad: comoArticulo ? '' : comoCadena(fila.cantidad),
    descripcion: comoCadena(fila.descripcion),
    cantidad_dientes: comoCadena(fila.cantidad_dientes),
    codigos_computo: Array.isArray(fila.codigos_computo) ? (fila.codigos_computo as string[]) : [],
    precio_por_diente: comoArticulo ? '' : comoTexto(fila.precio_unitario),
    precio_total: comoArticulo ? '' : comoTexto(fila.precio_total),

    diametro_exterior: comoCadena(detalle.diametro_exterior),
    diametro_interior: agujeroCargado,
    diametro_interior_catalogo: agujeroCatalogo,
    diametro_interior_destino: comoCadena(detalle.diametro_interior_destino),
    diametro: comoCadena(detalle.diametro),
    ancho_corte: comoCadena(detalle.ancho_corte),
    largo: comoCadena(detalle.largo),
    ancho: comoCadena(detalle.ancho),
    desarrollo: comoCadena(detalle.desarrollo),
    largo_util: comoCadena(detalle.largo_util),
    largo_rebajado: comoCadena(detalle.largo_rebajado),
    espesor: comoCadena(detalle.espesor),
    paso: comoCadena(detalle.paso),

    tipo_pieza: (detalle.tipo_pieza as string | null) || null,
    cabezal_de_cuchillas: detalle.cabezal_de_cuchillas === true,
    // En las notas cargadas antes de que existiera el desplegable no está, y
    // vuelve en blanco: es honesto, nadie contestó esa pregunta todavía.
    sierra_clase: (detalle.sierra_clase as SierraClase | null) ?? null,
    sierra_marca: comoCadena(detalle.sierra_marca) || null,
    tipo_mecha: (detalle.tipo_mecha as TipoMecha | null) ?? null,
    mecha_material: (detalle.mecha_material as MaterialMecha | null) ?? null,
    mecha_dientes: comoCadena(detalle.mecha_dientes),
    // En las notas cargadas antes de que existiera la pregunta no está, y vuelve
    // en null: nadie eligió el afilado todavía, que es lo honesto.
    mecha_afilado: (detalle.mecha_afilado as AfiladoMecha | null) ?? null,
    mano: (detalle.mano as ManoMecha | null) ?? null,

    dientes_rotos: fila.dientes_rotos === true,
    afilado_reparacion: detalle.afilado_reparacion === true,
    dientes_rotos_cantidad: comoCadena(detalle.dientes_rotos_cantidad),
    reparar_dientes:
      detalle.reparar_dientes === null || detalle.reparar_dientes === undefined
        ? null
        : detalle.reparar_dientes === true,
    codigo_reparacion: comoCadena(detalle.codigo_reparacion),
    precio_reparacion_por_diente: comoTexto(detalle.precio_reparacion_unitario),
    rascadores: comoTexto(detalle.rascadores),
    codigo_rascador: comoCadena(detalle.codigo_rascador),
    precio_rascador_unitario: comoTexto(detalle.precio_rascador_unitario),

    // Sólo en el afilado de cuchillas: son las tres respuestas que eligen el
    // código. En las notas viejas no están guardadas y el selector va a
    // aparecer en blanco; el código y el precio vuelven igual.
    cuchilla_tipo: (detalle.cuchilla_tipo as CuchillaTipo | null) ?? null,
    cuchilla_material: (detalle.cuchilla_material as CuchillaMaterial | null) ?? null,
    cuchilla_trabajo: (detalle.cuchilla_trabajo as CuchillaTrabajo | null) ?? null,

    sin_cargo: detalle.sin_cargo === true || servicio === 'reclamo',
    reparacion_sin_cargo: detalle.reparacion_sin_cargo === true,
  }
}

/** Una nota a entregar (o ya entregada) de ese día, para el bloque "entregué" del rol. */
export interface NotaEntrega {
  id: string
  numero: number | null
  /**
   * La parada donde se creó la nota. Casi siempre es de OTRO día (la nota se hizo
   * días antes que la entrega), así que no suele caer en el rol de hoy; por eso el
   * enganche es principalmente por cliente. Se usa sólo para desempatar cuando la
   * nota sí apunta a una parada del rol de hoy (entrega el mismo día).
   */
  parada_id: string | null
  cliente_id: string | null
  direccion_id: string | null
  cliente_codigo: string | null
  fecha_entrega: string | null
  /** Cuándo se marcó entregada, o null si todavía no. */
  entregada_en: string | null
  items: RenglonParaResumen[]
}

/** Lo que el rol muestra por cada nota a entregar, ya resumida. */
export interface EntregaDeParada {
  id: string
  numero: number | null
  /** Ya entregada (tiene `entregada_en`). */
  entregada: boolean
  /** Qué es, resumido como en la observación ("Afilado de sierras: 3× 300x96"). */
  detalle: string
}

/**
 * Para cada parada, las notas cuya fecha de entrega cae ese día —lo que hay que
 * entregarle al cliente—. Engancha por cliente (y por dirección cuando hay varias
 * sucursales); las notas de entrega casi nunca tienen `parada_id` apuntando al rol
 * de hoy (se crearon días antes), así que el enganche es siempre por cliente.
 */
export function entregasDePedidoPorParada(
  paradas: Pick<ParadaParaResumen, 'id' | 'cliente_id' | 'direccion_id'>[],
  notas: NotaEntrega[],
): Map<string, EntregaDeParada[]> {
  type P = Pick<ParadaParaResumen, 'id' | 'cliente_id' | 'direccion_id'>
  const paradaPorId = new Map<string, P>()
  const paradasPorCliente = new Map<string, P[]>()
  for (const p of paradas) {
    paradaPorId.set(p.id, p)
    if (!p.cliente_id) continue
    const arr = paradasPorCliente.get(p.cliente_id) ?? []
    arr.push(p)
    paradasPorCliente.set(p.cliente_id, arr)
  }

  const out = new Map<string, EntregaDeParada[]>()
  for (const n of notas) {
    // Mismo criterio que `resumenesDePedidoPorParada`, para que "Servicios" y
    // "Entregué" caigan siempre en la MISMA fila: primero por `parada_id` cuando
    // apunta a una parada del rol de hoy (entrega el mismo día); si no —el caso
    // normal, nota de días antes—, por cliente (y por sucursal si hay varias).
    let destino: P | undefined
    if (n.parada_id && paradaPorId.has(n.parada_id)) {
      destino = paradaPorId.get(n.parada_id)
    } else {
      if (!n.cliente_id) continue
      const candidatas = paradasPorCliente.get(n.cliente_id)
      if (!candidatas || candidatas.length === 0) continue
      destino =
        candidatas.length === 1
          ? candidatas[0]
          : (candidatas.find((p) => p.direccion_id && p.direccion_id === n.direccion_id) ??
            candidatas[0])
    }
    if (!destino) continue
    const detalle = enumerar(
      resumenDeRenglonesDeVisita(n.items)
        .map((r) => r.trim())
        .filter(Boolean),
    )
    const arr = out.get(destino.id) ?? []
    arr.push({ id: n.id, numero: n.numero, entregada: !!n.entregada_en, detalle })
    out.set(destino.id, arr)
  }
  return out
}
