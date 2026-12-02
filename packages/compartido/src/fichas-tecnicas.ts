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
export type TipoHerramientaVenta = 'otros' | 'sierra' | 'mecha' | 'cuchilla' | 'cabezal' | 'fresa'

export const TIPOS_HERRAMIENTA_VENTA: { valor: TipoHerramientaVenta; etiqueta: string }[] = [
  { valor: 'otros', etiqueta: 'Otros' },
  { valor: 'sierra', etiqueta: 'Sierra' },
  { valor: 'mecha', etiqueta: 'Mecha' },
  { valor: 'cuchilla', etiqueta: 'Cuchilla' },
  { valor: 'cabezal', etiqueta: 'Cabezal' },
  { valor: 'fresa', etiqueta: 'Fresa' },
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
