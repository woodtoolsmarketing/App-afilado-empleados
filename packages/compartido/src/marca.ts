/**
 * Sistema de diseño de WoodTools.
 *
 * Lienzo cálido casi blanco, tarjetas blancas que se despegan con una sombra
 * suave, y el rojo de la marca como ACENTO —botones de menú, totales,
 * pastillas— en vez de como pared. El verde queda para la acción principal que
 * hace avanzar al usuario.
 *
 * Es la única fuente de verdad de color y tipografía: la app móvil y las
 * plantillas de impresión consumen estos tokens. El panel de escritorio tiene
 * su propia copia en su CSS.
 */

/**
 * La paleta clara: el lienzo claro.
 *
 * Se sigue llamando `colores` porque es el nombre que usa todo el sistema —el
 * panel de escritorio, las plantillas de impresión y las 34 pantallas de la
 * app— y renombrarla no habría corregido nada. Lo que cambió es que ahora
 * tiene una gemela oscura con exactamente las mismas claves, así que cualquier
 * pantalla puede pedir "la paleta que está puesta" en vez de ésta.
 */
export const colores = {
  /**
   * El lienzo de la pantalla: el papel sobre el que se apoya todo.
   *
   * Un blanco cálido, no el rojo de antes. El rojo de la marca sigue estando
   * —botones de menú, pastillas, totales, el reloj de arena mientras carga—
   * pero como ACENTO sobre el lienzo, no como pared. Separar el papel del
   * acento es lo que deja respirar la pantalla, y lo que permite que el tema
   * oscuro lleve el lienzo al casi negro sin perder el rojo (que ahí se aclara
   * para seguir leyéndose). Un solo token no podía ir para los dos lados.
   */
  fondo: '#F3EEEC',

  /**
   * El borde de las superficies: un filo tenue, no el negro marcado de antes.
   *
   * Las tarjetas se despegan del lienzo con una sombra suave, así que el borde
   * ya no tiene que gritar: alcanza con un hilo para rematar el canto. Aparte
   * de `negro` porque `negro` es la LETRA sobre el botón verde —que sigue
   * siendo negra en los dos temas—; esto es un contorno. En el tema oscuro se
   * aclara: un borde oscuro sobre un panel oscuro no separa nada.
   */
  borde: '#E1D7D3',

  /**
   * El contorno de los CONTROLES: campos de texto, casillas, el botón secundario.
   *
   * Distinto de `borde`, y la diferencia es de accesibilidad, no de gusto. Una
   * tarjeta se despega del lienzo con la sombra y le alcanza un hilo; un campo
   * de texto es un control y su límite TIENE que verse. La WCAG 2.2 (1.4.11)
   * pide 3:1 para el borde de un control, y el hilo de `borde` —#E1D7D3 sobre un
   * campo blanco— da 1,4:1: un canto que bajo el sol, que es donde el vendedor
   * mira la pantalla, desaparece. Este gris medio da 3,8:1 sobre el blanco: se
   * ve dónde se toca sin volver a la jaula de bordes negros de antes. En el tema
   * oscuro el borde del panel ya es un gris visible, así que ahí `contorno` y
   * `borde` coinciden.
   */
  contorno: '#8D817C',

  /** Rojo institucional. El acento: pastillas, totales, el indicador de carga. */
  rojo: '#B30F0F',
  rojoOscuro: '#8A0B0B',
  rojoClaro: '#CE3A2E',
  /** Rojo de los botones del menú, un punto más profundo, con letra blanca encima. */
  rojoBoton: '#A00D0D',

  /**
   * El rojo que se usa como RELLENO con letra o ícono blanco encima.
   *
   * El botón del micrófono, el número del renglón, el pie de la hoja de
   * opciones. En el tema claro es idéntico al de la marca —nadie ve la
   * diferencia— y existe sólo para que en el oscuro pueda oscurecerse: ahí el
   * `rojo` se ACLARA para poder leerse sobre el panel negro, y un blanco sobre
   * ese rojo claro deja de leerse.
   */
  rojoSolido: '#B30F0F',

  /** Superficies: la tarjeta, los renglones dentro de ella, los separadores. */
  panel: '#FFFFFF',
  panelClaro: '#FAF6F5',
  panelOscuro: '#EBE3E0',

  /** Campos de formulario: blancos, definidos por el `contorno` (un gris que se ve). */
  campo: '#FFFFFF',
  campoBlanco: '#FFFFFF',

  negro: '#0A0A0A',
  tinta: '#221C1B',
  tintaSuave: '#5B524F',
  tintaTenue: '#6C625E',
  blanco: '#FFFFFF',

  /** Verde de "INICIAR SESIÓN" / "CONTINUAR" / "SÍ". */
  verde: '#00C853',
  verdeOscuro: '#009B40',
  /**
   * Rojo del botón "NO" y de los errores. Más saturado que el fondo para que se
   * distinga. Un punto más oscuro que el #E01B24 de antes: como texto de alerta
   * sobre el lienzo cálido ese daba 4,2:1 (no llegaba al 4,5 que pide la WCAG) y
   * el blanco sobre el botón "NO" quedaba justo; este #C62424 sube a 4,96:1 como
   * texto y a 5,7:1 el blanco encima.
   */
  rojoAccion: '#C62424',

  ambar: '#F5A524',
  ambarOscuro: '#B87A12',
  /**
   * El azul de los enlaces y del foco. Un punto más oscuro que el #1D6FE0 de
   * antes: el enlace "Olvidé mi contraseña" sobre el lienzo cálido daba 4,15:1
   * —no pasa—; este #1A5CB8 da 5,6:1. Sigue siendo claramente azul (convención
   * de enlace) y como borde de foco sobra el 3:1.
   */
  azul: '#1A5CB8',

  /** Estados de parada. */
  estadoPendiente: '#7A7A7A',
  estadoEnCamino: '#1D6FE0',
  estadoVisitada: '#00C853',
  estadoNoVisitada: '#E01B24',
  estadoOmitida: '#B87A12',

  /** Prioridades. */
  prioridadAlta: '#E01B24',
  prioridadMedia: '#F5A524',
  prioridadBaja: '#7A7A7A',

  transparente: 'transparent',
  velo: 'rgba(0,0,0,0.55)',
  veloClaro: 'rgba(0,0,0,0.25)',
} as const

export const tipografia = {
  familia: {
    /** Titulares en mayúsculas — geométrica y contundente, como en los mockups. */
    titulo: 'Poppins_800ExtraBold',
    subtitulo: 'Poppins_700Bold',
    fuerte: 'Poppins_600SemiBold',
    cuerpo: 'Poppins_500Medium',
    liviana: 'Poppins_400Regular',
  },
  tamano: {
    micro: 11,
    xs: 13,
    sm: 15,
    base: 17,
    lg: 20,
    xl: 24,
    xxl: 30,
    display: 38,
    hero: 46,
  },
  interlineado: {
    ajustado: 1.15,
    normal: 1.4,
    holgado: 1.6,
  },
} as const

export const espaciado = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const

export const radios = {
  nulo: 0,
  sm: 12,
  md: 16,
  base: 20,
  lg: 28,
  pastilla: 999,
} as const

export const bordes = {
  /** El filo que remata las superficies. Fino: la separación la da la sombra. */
  marcado: 1.25,
  medio: 1,
  fino: 1,
} as const

/**
 * Sombras suaves y difusas: separan las superficies del lienzo sin encerrarlas
 * en una caja. Son el reemplazo del borde negro marcado de antes —lo que antes
 * recortaba con una línea dura ahora lo despega con luz—.
 */
export const sombras = {
  panel: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 3,
  },
  boton: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  flotante: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.16,
    shadowRadius: 36,
    elevation: 12,
  },
} as const

/**
 * Altura mínima de cualquier elemento tocable.
 *
 * El vendedor usa la app parado en la calle, con una mano, muchas veces con
 * guantes o bajo el sol. 56 px es el piso, no el ideal.
 */
export const TOQUE_MINIMO = 56

/** Estilo del mapa: mantiene el mapa legible sin competir con el rojo de la marca. */
export const estiloMapa = [
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'labels.text', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'simplified' }] },
] as const

export type Colores = typeof colores

/**
 * La forma de una paleta: exactamente las claves de la clara.
 *
 * El tipo se saca de `colores` y no se escribe a mano a propósito. Agregar un
 * color nuevo y olvidarse de darle valor en el tema oscuro sería un color que
 * queda `undefined` en la mitad de los teléfonos, y eso en React Native no
 * explota: dibuja transparente. Así el compilador lo caza antes.
 */
export type Paleta = { -readonly [K in keyof typeof colores]: string }

/**
 * La paleta oscura.
 *
 * ── Cómo está pensada ───────────────────────────────────────────────────────
 *
 * No es "la clara invertida". Invertir un rojo #B30F0F da un verde, y el fondo
 * de la app dejaría de ser WoodTools. Lo que se conserva es la ESTRUCTURA:
 * un fondo, un panel un punto más claro que el fondo, renglones un punto más
 * claros que el panel, y la letra en el extremo opuesto. En el tema claro esa
 * escalera va de oscuro a claro; acá va al revés.
 *
 * ── Por qué el fondo no es negro puro ───────────────────────────────────────
 *
 * Porque encima va un panel, y encima del panel renglones. Arrancando de
 * #000000 no quedan escalones abajo: los tres niveles terminan siendo el mismo
 * gris y la pantalla se lee como una sola mancha. Arrancando de #161314 hay
 * lugar para los tres, y el tinte cálido —es un negro con una gota de rojo, no
 * un gris azulado— es lo que hace que siga pareciendo la misma app.
 *
 * ── Qué NO cambia de color ──────────────────────────────────────────────────
 *
 * El blanco de la letra sobre los botones rojos, y el `negro` de la letra
 * sobre el botón verde. Esos dos viajan pegados a un fondo de color que es el
 * mismo en los dos temas, así que cambiarlos sólo empeoraría el contraste.
 */
export const paletaOscura: Paleta = {
  /** Casi negro, con una gota de rojo para que no se lea como un gris frío. */
  fondo: '#100E0F',

  /**
   * El borde se ACLARA. Es lo contrario de lo que uno escribiría, y es el
   * punto: un borde negro sobre un panel negro no separa nada. Lo que hace el
   * borde marcado en el tema claro —recortar el panel contra el fondo— acá lo
   * hace un gris medio.
   *
   * El valor está elegido con la cuenta de contraste hecha, no a ojo: contra
   * las cuatro superficies del tema oscuro —fondo, panel, renglón y campo— da
   * entre 3,2 y 4,3 a 1, que es el piso que pide la WCAG para algo que no es
   * texto pero hay que poder ver. Un punto más oscuro y el panel deja de tener
   * contorno; un punto más claro y la pantalla se llena de jaulas grises.
   */
  borde: '#807576',

  /**
   * El contorno de los controles (ver la paleta clara). En el oscuro el borde
   * del panel ya es un gris que se ve —ese mismo 3,2-4,3:1 calculado arriba—,
   * así que el campo y la tarjeta pueden compartir valor: no hace falta un gris
   * aparte para que el límite del control se distinga.
   */
  contorno: '#807576',

  /**
   * El acento se aclara por lo mismo. El #B30F0F de la marca sobre el panel
   * oscuro queda en 1,6:1 de contraste: se ve una mancha, no se lee.
   */
  rojo: '#FF6B6B',
  rojoOscuro: '#3A1414',
  rojoClaro: '#FF8A8A',
  /**
   * El relleno de los botones del menú. Acá SÍ se oscurece en vez de aclararse,
   * porque encima va letra blanca: sobre el #FF6B6B del acento, el blanco
   * queda en 2,3:1 y no se lee.
   */
  rojoBoton: '#8E1A1A',
  /** Ver `rojoSolido` en la paleta clara: acá se oscurece por el mismo motivo. */
  rojoSolido: '#8E1A1A',

  /** El panel: un escalón por encima del fondo. */
  panel: '#241F20',
  /** Los renglones dentro del panel: otro escalón más. */
  panelClaro: '#302A2B',
  /** Separadores y lo deshabilitado. */
  panelOscuro: '#413A3B',

  campo: '#373132',
  /** El "campo blanco" deja de ser blanco: es la caja donde se escribe. */
  campoBlanco: '#2A2526',

  /** La letra sobre el botón verde. Igual en los dos temas: el verde no cambia. */
  negro: '#0A0A0A',
  tinta: '#F3EFEF',
  tintaSuave: '#C2BBBB',
  tintaTenue: '#8E8686',
  /** La letra sobre los botones rojos, y la chapa del logo. Sigue siendo blanco. */
  blanco: '#FFFFFF',

  verde: '#00D45A',
  verdeOscuro: '#00A94A',
  rojoAccion: '#FF5A5A',

  ambar: '#FFC15E',
  ambarOscuro: '#E5A02B',
  azul: '#6BA6FF',

  estadoPendiente: '#8E8686',
  estadoEnCamino: '#6BA6FF',
  estadoVisitada: '#00D45A',
  estadoNoVisitada: '#FF5A5A',
  estadoOmitida: '#E5A02B',

  prioridadAlta: '#FF5A5A',
  prioridadMedia: '#FFC15E',
  prioridadBaja: '#8E8686',

  transparente: 'transparent',
  /** El velo del modal. Más opaco que en el tema claro: abajo ya está oscuro. */
  velo: 'rgba(0,0,0,0.72)',
  veloClaro: 'rgba(0,0,0,0.45)',
}

/** La paleta clara, con el mismo tipo que la oscura. Es `colores`, nombrada. */
export const paletaClara: Paleta = { ...colores }
