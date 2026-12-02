/**
 * Fichas técnicas del módulo de Ventas (vendedor interno).
 *
 * Una ficha es una herramienta a fabricar/cotizar: a qué cliente, qué tipo, con
 * qué medidas, su código, para qué aplicación y en qué máquina, su plano de
 * AutoCAD y —cuando sale— la cotización que la acompaña.
 *
 * Espejo de la tabla `public.fichas_tecnicas` (migración 20261201130200).
 */

import type { ClienteBuscado, ResultadoValidacion } from './tipos'

/** Los tipos de herramienta del desplegable. "Otros" va primero (pedido del dueño). */
export type TipoHerramientaVenta =
  | 'otros'
  | 'sierra'
  | 'mecha'
  | 'cuchilla'
  | 'cabezal'
  | 'fresa'
  | 'incisor'
  | 'inserto'

export const TIPOS_HERRAMIENTA_VENTA: { valor: TipoHerramientaVenta; etiqueta: string }[] = [
  { valor: 'otros', etiqueta: 'Otros' },
  { valor: 'sierra', etiqueta: 'Sierra' },
  { valor: 'mecha', etiqueta: 'Mecha' },
  { valor: 'cuchilla', etiqueta: 'Cuchilla' },
  { valor: 'cabezal', etiqueta: 'Cabezal' },
  { valor: 'fresa', etiqueta: 'Fresa' },
  { valor: 'incisor', etiqueta: 'Incisor' },
  { valor: 'inserto', etiqueta: 'Inserto / Placa' },
]

/**
 * Las medidas de la herramienta. Numéricas y estructuradas (como el catálogo de
 * artículos) más un campo libre `otras` para lo que no entre en el molde.
 * Se guarda como jsonb; los campos ausentes simplemente no están.
 */
export interface MedidasFicha {
  /** Diámetro exterior (mm). */
  diametro_exterior?: number | null
  /** Ancho de corte (mm). */
  ancho?: number | null
  /** Espesor (mm). */
  espesor?: number | null
  /** Agujero / diámetro interior (mm). */
  diametro_interior?: number | null
  /** Cantidad de dientes (entero). */
  dientes?: number | null
  /** Largo (mm). */
  largo?: number | null
  /** Cualquier otra medida, a mano. */
  otras?: string | null
}

/** Las claves numéricas de `MedidasFicha` (todas menos `otras`). */
export type CampoMedida = Exclude<keyof MedidasFicha, 'otras'>

export const CAMPOS_MEDIDA: {
  clave: CampoMedida
  etiqueta: string
  sufijo?: string
  /** Si sólo admite enteros (los dientes). */
  entero?: boolean
}[] = [
  { clave: 'diametro_exterior', etiqueta: 'Ø exterior', sufijo: 'mm' },
  { clave: 'ancho', etiqueta: 'Ancho', sufijo: 'mm' },
  { clave: 'espesor', etiqueta: 'Espesor', sufijo: 'mm' },
  { clave: 'diametro_interior', etiqueta: 'Agujero (Ø int.)', sufijo: 'mm' },
  { clave: 'dientes', etiqueta: 'Dientes' },
  { clave: 'largo', etiqueta: 'Largo', sufijo: 'mm' },
]

/**
 * Qué medidas tiene sentido pedir según el tipo. "Otros" no muestra ninguna
 * estructurada: va todo al campo libre. El campo `otras` se ofrece siempre.
 */
export const CAMPOS_MEDIDA_POR_TIPO: Record<TipoHerramientaVenta, CampoMedida[]> = {
  sierra: ['diametro_exterior', 'ancho', 'espesor', 'diametro_interior', 'dientes'],
  fresa: ['diametro_exterior', 'ancho', 'diametro_interior', 'dientes', 'largo'],
  cabezal: ['diametro_exterior', 'ancho', 'diametro_interior', 'dientes'],
  cuchilla: ['largo', 'ancho', 'espesor'],
  mecha: ['diametro_exterior', 'largo'],
  incisor: ['diametro_exterior', 'ancho', 'espesor', 'diametro_interior', 'dientes'],
  inserto: ['largo', 'ancho', 'espesor'],
  otros: [],
}

/** Una fila de `fichas_tecnicas` tal como viene de la base. */
export interface FichaTecnica {
  id: string
  vendedor_id: string
  cliente_id: string | null
  cliente_codigo: string | null
  cliente_cuit: string | null
  cliente_nombre: string
  tipo_herramienta: TipoHerramientaVenta
  tipo_otros: string | null
  medidas: MedidasFicha
  codigo_herramienta: string | null
  aplicacion: string | null
  maquina: string | null
  descripcion: string | null
  plano_numero: string | null
  plano_dwg_ruta: string | null
  plano_preview_url: string | null
  cotizacion_id: string | null
  creado_en: string
  actualizado_en: string
}

/**
 * El formulario de "Cargar datos técnicos".
 *
 * Los números de las medidas se editan como texto en la UI y se parsean al
 * guardar (`medidasDesdeFormulario`); por eso acá viven como strings.
 */
export interface FormularioFicha {
  /** Cliente del padrón, si se eligió uno del buscador (si no, va a mano). */
  cliente: ClienteBuscado | null
  cliente_nombre: string
  cliente_codigo: string
  cliente_cuit: string
  tipo_herramienta: TipoHerramientaVenta
  /** Sólo cuando el tipo es "otros": el nombre escrito a mano. */
  tipo_otros: string
  /** Las medidas como texto (lo que se tipea). */
  medidas: Record<CampoMedida, string>
  medidas_otras: string
  codigo_herramienta: string
  aplicacion: string
  maquina: string
  /** Descripción libre de la herramienta (la precarga un antecedente; texto). */
  descripcion: string
  /** El número de plano de AutoCAD (lo único que se guarda del AutoCAD). */
  plano_numero: string
}

export const MEDIDAS_FORM_VACIO: Record<CampoMedida, string> = {
  diametro_exterior: '',
  ancho: '',
  espesor: '',
  diametro_interior: '',
  dientes: '',
  largo: '',
}

export const FORMULARIO_FICHA_VACIO: FormularioFicha = {
  cliente: null,
  cliente_nombre: '',
  cliente_codigo: '',
  cliente_cuit: '',
  tipo_herramienta: 'sierra',
  tipo_otros: '',
  medidas: { ...MEDIDAS_FORM_VACIO },
  medidas_otras: '',
  codigo_herramienta: '',
  aplicacion: '',
  maquina: '',
  descripcion: '',
  plano_numero: '',
}

/** Etiqueta legible del tipo (para "otros" usa lo escrito a mano, si hay). */
export function etiquetaTipoHerramienta(
  tipo: TipoHerramientaVenta,
  tipoOtros?: string | null,
): string {
  if (tipo === 'otros') return tipoOtros?.trim() || 'Otros'
  return TIPOS_HERRAMIENTA_VENTA.find((t) => t.valor === tipo)?.etiqueta ?? tipo
}

/** Un número de medida a partir de lo tipeado ("3,2" o "3.2" → 3.2; vacío → null). */
export function parsearMedida(texto: string, entero = false): number | null {
  const limpio = (texto ?? '').trim().replace(',', '.')
  if (limpio === '') return null
  const n = entero ? parseInt(limpio, 10) : parseFloat(limpio)
  return Number.isFinite(n) ? n : null
}

/** Arma el objeto `MedidasFicha` (lo que se guarda) desde el formulario. */
export function medidasDesdeFormulario(form: FormularioFicha): MedidasFicha {
  const medidas: MedidasFicha = {}
  for (const campo of CAMPOS_MEDIDA_POR_TIPO[form.tipo_herramienta]) {
    const meta = CAMPOS_MEDIDA.find((c) => c.clave === campo)
    const valor = parsearMedida(form.medidas[campo], meta?.entero)
    if (valor !== null) medidas[campo] = valor
  }
  const otras = form.medidas_otras.trim()
  if (otras !== '') medidas.otras = otras
  return medidas
}

/** Carga el formulario de medidas (texto) desde un `MedidasFicha` guardado. */
export function medidasAFormulario(medidas: MedidasFicha | null | undefined): Record<CampoMedida, string> {
  const base = { ...MEDIDAS_FORM_VACIO }
  if (!medidas) return base
  for (const campo of Object.keys(base) as CampoMedida[]) {
    const v = medidas[campo]
    if (v !== null && v !== undefined) base[campo] = String(v)
  }
  return base
}

/** Resumen compacto de las medidas para mostrar en listas ("Ø300 × 3.2 · 72 dientes"). */
export function resumenMedidas(medidas: MedidasFicha | null | undefined): string {
  if (!medidas) return ''
  const partes: string[] = []
  const dim = [medidas.diametro_exterior, medidas.ancho, medidas.espesor]
    .filter((x) => x !== null && x !== undefined)
    .join(' × ')
  if (medidas.diametro_exterior != null) partes.push('Ø' + dim)
  else if (dim) partes.push(dim)
  if (medidas.diametro_interior != null) partes.push('ag. ' + medidas.diametro_interior)
  if (medidas.dientes != null) partes.push(`${medidas.dientes} dientes`)
  if (medidas.largo != null) partes.push(`${medidas.largo} largo`)
  if (medidas.otras) partes.push(medidas.otras)
  return partes.join(' · ')
}

/** Lo que se inserta/actualiza en `fichas_tecnicas` (sin id ni vendedor). */
export interface PayloadFicha {
  cliente_id: string | null
  cliente_codigo: string | null
  cliente_cuit: string | null
  cliente_nombre: string
  tipo_herramienta: TipoHerramientaVenta
  tipo_otros: string | null
  medidas: MedidasFicha
  codigo_herramienta: string | null
  aplicacion: string | null
  maquina: string | null
  descripcion: string | null
  plano_numero: string | null
}

const limpio = (s: string): string | null => {
  const t = s.trim()
  return t === '' ? null : t
}

/**
 * Arma el payload de la ficha (lo que va a la base) desde el formulario. Toma los
 * datos del cliente elegido del buscador si hay uno; si no, los escritos a mano.
 */
export function payloadFichaDesdeFormulario(form: FormularioFicha): PayloadFicha {
  const c = form.cliente
  return {
    cliente_id: c?.cliente_id ?? null,
    cliente_codigo: c?.codigo ?? limpio(form.cliente_codigo),
    cliente_cuit: c?.cuit ?? limpio(form.cliente_cuit),
    cliente_nombre: (c?.razon_social ?? form.cliente_nombre).trim(),
    tipo_herramienta: form.tipo_herramienta,
    tipo_otros: form.tipo_herramienta === 'otros' ? limpio(form.tipo_otros) : null,
    medidas: medidasDesdeFormulario(form),
    codigo_herramienta: limpio(form.codigo_herramienta),
    aplicacion: limpio(form.aplicacion),
    maquina: limpio(form.maquina),
    descripcion: limpio(form.descripcion),
    plano_numero: limpio(form.plano_numero),
  }
}

/** Carga el formulario desde una ficha guardada (para editar / rehacer). */
export function formularioDesdeFicha(ficha: FichaTecnica): FormularioFicha {
  return {
    cliente: null,
    cliente_nombre: ficha.cliente_nombre ?? '',
    cliente_codigo: ficha.cliente_codigo ?? '',
    cliente_cuit: ficha.cliente_cuit ?? '',
    tipo_herramienta: ficha.tipo_herramienta,
    tipo_otros: ficha.tipo_otros ?? '',
    medidas: medidasAFormulario(ficha.medidas),
    medidas_otras: ficha.medidas?.otras ?? '',
    codigo_herramienta: ficha.codigo_herramienta ?? '',
    aplicacion: ficha.aplicacion ?? '',
    maquina: ficha.maquina ?? '',
    descripcion: ficha.descripcion ?? '',
    plano_numero: ficha.plano_numero ?? '',
  }
}

export type CampoFicha = 'cliente_nombre' | 'tipo_herramienta' | 'tipo_otros'

/** Lo mínimo para guardar una ficha: a quién y qué tipo (y el nombre si es "otros"). */
export function validarFicha(form: FormularioFicha): ResultadoValidacion<CampoFicha> {
  const errores: Partial<Record<CampoFicha, string>> = {}
  if (!form.cliente && form.cliente_nombre.trim() === '') {
    errores.cliente_nombre = 'Elegí un cliente o escribí el nombre'
  }
  if (form.tipo_herramienta === 'otros' && form.tipo_otros.trim() === '') {
    errores.tipo_otros = 'Escribí qué tipo de herramienta es'
  }
  return { valido: Object.keys(errores).length === 0, errores }
}

// ─────────────────────────────────────────────────────────────────────────────
// Autocompletado desde la descripción de una cotización anterior (historial).
// Reglas sacadas de la revisión del historial real (2/12/2026).
// ─────────────────────────────────────────────────────────────────────────────

/** Minúsculas, sin tildes, espacios colapsados (para comparar palabras). */
function normalizarTexto(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Un número "3,2"/"3.2" → "3.2" (string para el formulario); "" si no hay. */
function numDe(m: RegExpMatchArray | null, i = 1): string {
  if (!m || m[i] == null) return ''
  return String(m[i]).replace(',', '.')
}

/**
 * Adivina el tipo de herramienta a partir del texto de la descripción.
 *
 * La PALABRA explícita manda (una fresa que menciona "placa" sigue siendo fresa);
 * el Ø / D= / Z= / # es la seña de sierra circular cuando no hay palabra. Ojo:
 * Ø/∅ también aparecen en fresa, cabezal y mecha, por eso van DESPUÉS de las
 * palabras. Reglas del dueño: "chipera" = cuchilla, una medida NxNxN sin Ø ni Z =
 * cuchilla, "8x70 pasante" = mecha.
 */
export function inferirTipo(desc: string): TipoHerramientaVenta {
  const raw = desc ?? ''
  const d = normalizarTexto(raw)
  if (/\binserto\b|placa de widia/.test(d)) return 'inserto'
  if (/\bfresa/.test(d)) return 'fresa'
  if (/cabezal/.test(d)) return 'cabezal'
  if (/\bmecha|\bbroca\b|avellanador/.test(d)) return 'mecha'
  if (/incisor/.test(d)) return 'incisor'
  if (/cuchilla|\bcuch\b|chipera|dorso ranurad/.test(d)) return 'cuchilla'
  if (/sierra|circular|seccionadora|refiladora|despuntadora|escuadradora|canteadora|partidora|diamante|\bsc\b/.test(d))
    return 'sierra'
  // Plantilla / calibre no son herramienta de corte → Otros (antes del NxNxN).
  if (/\bplantilla\b|\bcalibre\b/.test(d)) return 'otros'
  // Señas de sierra circular sin palabra: Ø/∅, D=/D:, Z=/Z:, #ancho.
  if (
    /[Ø∅]/.test(raw) ||
    /(^|[^a-z])d\s*[=:]\s*\d/i.test(raw) ||
    /(^|[^a-z])z\s*[=:]?\s*\d/i.test(raw) ||
    /#\s*\d/.test(raw)
  )
    return 'sierra'
  // Mecha escrita como "8x70 pasante / no pasante".
  if (/pasante/.test(d) && /\d+\s*x\s*\d+/.test(d)) return 'mecha'
  // Tres medidas NxNxN (sin Ø ni Z) = cuchilla (regla del dueño).
  if (/\d{2,4}\s*x\s*\d{1,3}\s*x\s*\d{1,2}([.,]\d+)?/.test(d)) return 'cuchilla'
  return 'otros'
}

/**
 * Intenta separar las medidas de la descripción EN SUS CASILLAS, pero SÓLO cuando
 * están claras: etiquetadas (`D=`/`d=`/`Z=`/`#`), escritas con todas las letras,
 * o una medida `NxNxN` limpia para cuchilla/inserto. Si no está claro, devuelve
 * lo que haya podido (o {}) y el resto queda para cargar a mano. Nunca inventa.
 */
export function medidasDeDescripcion(
  desc: string,
  tipo: TipoHerramientaVenta,
): Partial<Record<CampoMedida, string>> {
  const raw = desc ?? ''
  const d = normalizarTexto(raw)
  const out: Partial<Record<CampoMedida, string>> = {}

  // Cuchilla / inserto: Largo x Ancho x Espesor (ej. "650x55x6", "80 x 40 x 4").
  if (tipo === 'cuchilla' || tipo === 'inserto') {
    const m = d.match(/(\d{2,4})\s*x\s*(\d{1,3})\s*x\s*(\d{1,2}(?:[.,]\d+)?)/)
    if (m) {
      out.largo = numDe(m, 1)
      out.ancho = numDe(m, 2)
      out.espesor = numDe(m, 3)
    }
    return out
  }

  // Mecha: Ø + largo. "∅6 ... largo útil 27" o "8x70" (con pasante/cabo/largo).
  if (tipo === 'mecha') {
    const dext = raw.match(/[Ø∅]\s*(\d{1,3}(?:[.,]\d+)?)/)
    if (dext) out.diametro_exterior = numDe(dext, 1)
    const largo = d.match(/largo\s*(?:util|total)?\s*:?\s*(\d{1,3})/)
    if (largo) out.largo = numDe(largo, 1)
    if (!out.diametro_exterior) {
      // Sobre el texto normalizado (minúsculas): atrapa "8x70" y "8X70".
      const dl = d.match(/(?:^|[^\d])(\d{1,2})\s*x\s*(\d{2,3})(?!\s*x)/)
      if (dl && /pasante|cabo|largo/.test(d)) {
        out.diametro_exterior = dl[1]
        out.largo = dl[2]
      }
    }
    return out
  }

  // Sierra / cabezal / fresa / incisor: medidas etiquetadas (circulares). Cortamos
  // antes de "agujero" para NO confundir los Ø de la medida con la separación de
  // los agujeros de fijación (ej. "...a D:110mm"), que si no se cuela como Ø ext.
  const rawMain = raw.split(/agujero/i)[0]
  const dMain = normalizarTexto(rawMain)
  // Ø exterior: "D=350" / "D:350" / "Ø350" / "diametro exterior 350".
  const dext =
    rawMain.match(/(?:^|[^a-z])D\s*[=:]\s*(\d{2,4}(?:[.,]\d+)?)/) ||
    rawMain.match(/[Ø∅]\s*(\d{2,4}(?:[.,]\d+)?)/) ||
    dMain.match(/diametro\s*(?:exterior|ext)\s*:?\s*(\d{2,4}(?:[.,]\d+)?)/)
  if (dext) out.diametro_exterior = numDe(dext, 1)
  // Ø interior: "d=90" / "d:90" / "diametro interior 90".
  const dint =
    rawMain.match(/(?:^|[^a-zA-Z])d\s*[=:]\s*(\d{2,3}(?:[.,]\d+)?)/) ||
    dMain.match(/diametro\s*(?:interior|int)\s*:?\s*(\d{2,3}(?:[.,]\d+)?)/)
  if (dint) out.diametro_interior = numDe(dint, 1)
  // Dientes: "Z=72" / "Z72" / "Z:60" / "z 80".
  const z = rawMain.match(/(?:^|[^a-z])z\s*[=:]?\s*(\d{1,3})/i)
  if (z) out.dientes = numDe(z, 1)
  // Ancho de corte: "#4,5/3" (ancho 4.5, espesor 3) o "ancho de corte 5.1".
  const hash = rawMain.match(/#\s*(\d{1,2}(?:[.,]\d+)?)(?:\s*\/\s*(\d{1,2}(?:[.,]\d+)?))?/)
  if (hash) {
    out.ancho = numDe(hash, 1)
    if (hash[2] != null) out.espesor = numDe(hash, 2)
  } else {
    const anc = dMain.match(/ancho\s*de\s*corte\s*:?\s*(\d{1,2}(?:[.,]\d+)?)/)
    if (anc) out.ancho = numDe(anc, 1)
    const esp = dMain.match(/espesor\s*:?\s*(\d{1,2}(?:[.,]\d+)?)/)
    if (esp) out.espesor = numDe(esp, 1)
  }
  return out
}
