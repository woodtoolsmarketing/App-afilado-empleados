import type { ComprobanteNota } from '@woodtools/compartido'
import * as FileSystem from 'expo-file-system'

import { supabase } from '../nucleo/supabase'
import { elegirFotosDeGaleria, sacarFotoConCamara } from './adjuntosReporte'

/**
 * Comprobante de pago adjunto a la nota de pedido (sobre todo transferencia).
 *
 * Reusa los selectores de fotos de `adjuntosReporte` —cámara y galería ya
 * funcionan en el APK de la flota— y suma el PDF con `expo-document-picker`,
 * que es un módulo nativo NUEVO y por eso se carga en diferido (ver el servicio
 * de abajo). Es OPCIONAL: la nota se emite sin comprobante, y la subida corre
 * best-effort después de crearla.
 *
 * Las claves nunca viajan: la subida usa la sesión del vendedor contra el
 * bucket `comprobantes-notas`, que sólo lo deja escribir en su propia carpeta.
 */

const BUCKET = 'comprobantes-notas'

/** Cuántos comprobantes como mucho: un pago no es un álbum. */
export const MAX_COMPROBANTES = 4

const RADIX_36 = 36
const SUFIJO_INICIO = 2
const SUFIJO_FIN = 8

/** Un comprobante elegido en el teléfono, todavía sin subir. */
export interface ComprobanteElegido {
  uri: string
  tipo: 'foto' | 'pdf'
  /** Nombre original del archivo (sobre todo del PDF). */
  nombre?: string
}

export type ResultadoComprobantes =
  | { ok: true; elegidos: ComprobanteElegido[] }
  | { ok: false; motivo: string }

// ─────────────────────────────────────────────────────────────────────────────
// Elegir (foto o PDF)
// ─────────────────────────────────────────────────────────────────────────────

/** Saca una foto con la cámara para adjuntarla como comprobante. */
export async function sacarComprobanteConCamara(): Promise<ResultadoComprobantes> {
  const res = await sacarFotoConCamara()
  if (!res.ok) return res
  return { ok: true, elegidos: res.uris.map((uri) => ({ uri, tipo: 'foto' as const })) }
}

/** Elige fotos de la galería para adjuntarlas como comprobante. */
export async function elegirComprobantesDeGaleria(cuposLibres: number): Promise<ResultadoComprobantes> {
  const res = await elegirFotosDeGaleria(cuposLibres)
  if (!res.ok) return res
  return { ok: true, elegidos: res.uris.map((uri) => ({ uri, tipo: 'foto' as const })) }
}

/**
 * Carga `expo-document-picker` en diferido.
 *
 * Es un módulo nativo: un `import` arriba reventaría al CARGAR el bundle en un
 * teléfono cuyo APK todavía no lo trae (ver [[modulo-nativo-nuevo-rompe-el-ota]]).
 * Con el import adentro de una función y cacheado, el peor caso pasa a ser
 * "elegir PDF no está disponible" y la app sigue funcionando; las fotos no
 * dependen de esto.
 */
let documentPicker: typeof import('expo-document-picker') | null | undefined
async function cargarDocumentPicker(): Promise<typeof import('expo-document-picker') | null> {
  if (documentPicker !== undefined) return documentPicker
  try {
    documentPicker = await import('expo-document-picker')
  } catch {
    documentPicker = null
  }
  return documentPicker
}

/** Elige un PDF como comprobante. */
export async function elegirPdfComprobante(): Promise<ResultadoComprobantes> {
  const dp = await cargarDocumentPicker()
  if (!dp) {
    return { ok: false, motivo: 'Para adjuntar un PDF actualizá la app. Igual podés adjuntar una foto del comprobante.' }
  }
  const res = await dp.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (res.canceled) return { ok: true, elegidos: [] }
  const archivo = res.assets[0]
  if (!archivo) return { ok: true, elegidos: [] }
  return { ok: true, elegidos: [{ uri: archivo.uri, tipo: 'pdf', nombre: archivo.name }] }
}

// ─────────────────────────────────────────────────────────────────────────────
// Subir y adjuntar
// ─────────────────────────────────────────────────────────────────────────────

/**
 * base64 → bytes sin bucle: supabase-js sube bien un `Uint8Array`; en React
 * Native pasarle el `uri` o un Blob sube 0 bytes. `atob` es global desde RN
 * 0.74.
 */
function base64ABytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}

const MIME_FOTO: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
}
const EXTENSIONES_FOTO = Object.keys(MIME_FOTO)

/** La extensión de la uri de una foto; 'jpg' si no se reconoce. */
function extensionDeFoto(uri: string): string {
  const limpio = uri.split('?')[0]
  const partes = limpio.split('.')
  const ext = partes.length > 1 ? partes[partes.length - 1].toLowerCase() : ''
  return EXTENSIONES_FOTO.includes(ext) ? ext : 'jpg'
}

function idCorto(): string {
  return Math.random().toString(RADIX_36).slice(SUFIJO_INICIO, SUFIJO_FIN)
}

async function subirUno(carpeta: string, elegido: ComprobanteElegido): Promise<ComprobanteNota> {
  const base64 = await FileSystem.readAsStringAsync(elegido.uri, {
    encoding: FileSystem.EncodingType.Base64,
  })
  const ext = elegido.tipo === 'pdf' ? 'pdf' : extensionDeFoto(elegido.uri)
  const contentType = elegido.tipo === 'pdf' ? 'application/pdf' : (MIME_FOTO[ext] ?? 'image/jpeg')
  const ruta = `${carpeta}/${Date.now()}-${idCorto()}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, base64ABytes(base64), {
    contentType,
    upsert: false,
  })
  if (error) throw error
  return elegido.nombre
    ? { tipo: elegido.tipo, ruta, nombre: elegido.nombre }
    : { tipo: elegido.tipo, ruta }
}

/**
 * Sube los comprobantes elegidos y los adjunta a las notas del emit.
 *
 * Best-effort: se llama DESPUÉS de crear la nota, nunca antes, y el que llama
 * lo envuelve en try/catch — si falla, la nota ya está creada y no se pierde
 * nada (ver [[create-nota-no-awaitear-best-effort]]). Los archivos se guardan
 * una sola vez (carpeta del vendedor + la primera nota) y la referencia se
 * escribe en TODAS las notas del emit: la transferencia cubre todo lo que se
 * emitió junto.
 */
export async function subirYAdjuntarComprobantes(
  notaIds: string[],
  elegidos: ComprobanteElegido[],
): Promise<void> {
  if (elegidos.length === 0 || notaIds.length === 0) return
  const { data } = await supabase.auth.getSession()
  const vendedorId = data.session?.user.id
  if (!vendedorId) return

  const carpeta = `${vendedorId}/${notaIds[0]}`
  const comprobantes = await Promise.all(elegidos.map((elegido) => subirUno(carpeta, elegido)))

  const { error } = await supabase.rpc('adjuntar_comprobante_nota', {
    p_nota_ids: notaIds,
    p_comprobantes: comprobantes,
  })
  if (error) throw error
}
