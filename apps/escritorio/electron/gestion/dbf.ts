// ── Lectura CONSISTENTE de una tabla DBF (Visual FoxPro), aunque el Gestión esté
// cargando o editando datos en ese momento ───────────────────────────────────
//
// El Gestión (Concepto, VFP9) guarda sus tablas en .dbf, un formato abierto que
// se puede leer SÓLO LECTURA sin la app. El riesgo es leerla justo cuando está
// escribiendo: saldría un registro a medio escribir. Por eso nunca se lee la
// tabla viva directo.
//
// Consistencia por CONTENIDO: se lee el archivo dos veces seguidas y recién se
// acepta si las dos lecturas son byte-a-byte idénticas (nadie escribió en el
// medio). Esto cubre TAMBIÉN las ediciones in-place —un REPLACE que (in)habilita
// un cliente no cambia el tamaño del archivo— y no se deja engañar por el cache
// de atributos de SMB sobre la UNC (compara bytes, no fecha/tamaño). Si no se
// logra una foto estable, se cae a un backup (si hay). Todo en I/O asíncrona
// para no congelar el proceso principal contra un share de red lento.

import fs from 'node:fs'

// Posiciones del formato DBF (dBase/FoxPro), en bytes.
const LARGO_CABECERA = 32 // cabecera fija
const OFF_CANT_REG = 4 // uint32: cantidad de registros
const OFF_LARGO_CABECERA = 8 // uint16: largo de la cabecera entera
const OFF_LARGO_REG = 10 // uint16: largo de cada registro
const LARGO_DESCRIPTOR = 32 // cada descriptor de campo
const LARGO_NOMBRE_CAMPO = 11 // nombre del campo (bytes 0..10 del descriptor)
const OFF_TIPO_CAMPO = 11 // byte de tipo (C/N/D…)
const OFF_LARGO_CAMPO = 16 // byte de largo del campo
const BYTE_TERMINADOR = 0x0d // cierra la lista de descriptores (después puede haber relleno)
const BYTE_ACTIVO = 0x20 // ' ' en el byte 0 del registro = activo
const BYTE_BORRADO = 0x2a // '*' = borrado
const REINTENTOS_DEFECTO = 10
const ESPERA_MS_DEFECTO = 300

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// windows-1252 cubre TODO cp1252, incluido el tramo 0x80-0x9F (comillas curvas,
// guion largo, euro…) que 'latin1' mapea a caracteres de control. Si el runtime
// no trae ICU, cae a latin1 (correcto para Ñ y acentos, que viven en 0xA0-0xFF).
const DECODER = (() => {
  try {
    return new TextDecoder('windows-1252')
  } catch {
    return null
  }
})()

function aTexto(bytes: Uint8Array): string {
  if (DECODER) return DECODER.decode(bytes)
  return Buffer.from(bytes).toString('latin1')
}

export interface InfoDbf {
  ok: boolean
  cantReg: number
  largoCabecera: number
  largoReg: number
  tamano: number
  esperado: number
  diff: number
}

/** Verifica que la copia local tomada sea estructuralmente consistente. */
export function validarDbf(archivo: string): InfoDbf {
  const vacio: InfoDbf = { ok: false, cantReg: 0, largoCabecera: 0, largoReg: 0, tamano: 0, esperado: 0, diff: 0 }
  const fd = fs.openSync(archivo, 'r')
  try {
    const h = Buffer.alloc(LARGO_CABECERA)
    if (fs.readSync(fd, h, 0, LARGO_CABECERA, 0) < LARGO_CABECERA) return vacio
    const cantReg = h.readUInt32LE(OFF_CANT_REG)
    const largoCabecera = h.readUInt16LE(OFF_LARGO_CABECERA)
    const largoReg = h.readUInt16LE(OFF_LARGO_REG)
    const tamano = fs.fstatSync(fd).size
    const esperado = largoCabecera + cantReg * largoReg
    const diff = tamano - esperado
    // Estructura mínima sana + tamaño coherente (diff 0, o 1 por el byte EOF 0x1A).
    // OJO: el chequeo de tamaño NO detecta ediciones in-place (no cambian el
    // tamaño); de eso se encarga la comparación por contenido del snapshot.
    const estructura = largoCabecera > LARGO_CABECERA && largoReg > 0 && (diff === 0 || diff === 1)
    return { ok: estructura, cantReg, largoCabecera, largoReg, tamano, esperado, diff }
  } finally {
    fs.closeSync(fd)
  }
}

export interface Snapshot {
  ok: boolean
  asOf?: Date
  fuente?: 'vivo' | 'backup'
}

async function leerArchivo(p: string): Promise<Buffer | null> {
  try {
    return await fs.promises.readFile(p)
  } catch {
    return null
  }
}

async function mtimeDe(p: string): Promise<Date> {
  try {
    return (await fs.promises.stat(p)).mtime
  } catch {
    return new Date()
  }
}

/**
 * Copia consistente "congelada" del origen, o {ok:false} si no se logró una
 * ventana estable (o esta PC no alcanza el archivo).
 */
export async function snapshotConsistente(
  src: string,
  dst: string,
  opciones: { reintentos?: number; esperaMs?: number } = {},
): Promise<Snapshot> {
  const esperaMs = opciones.esperaMs ?? ESPERA_MS_DEFECTO

  const intentar = async (restan: number): Promise<Snapshot> => {
    if (restan <= 0) return { ok: false }
    const reintentar = async (): Promise<Snapshot> => {
      await dormir(esperaMs)
      return intentar(restan - 1)
    }

    let a: Buffer
    try {
      a = await fs.promises.readFile(src)
    } catch (e) {
      // ENOENT = esta PC no tiene el archivo (no alcanza el Gestión): reintentar
      // acá no sirve, que lo tome otra PC. Otro error (share ocupado) sí reintenta.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ok: false }
      return reintentar()
    }

    const b = await leerArchivo(src)
    if (!b) return reintentar()
    // Dos lecturas independientes idénticas ⇒ nadie escribió en el medio.
    if (!a.equals(b)) return reintentar()

    await fs.promises.writeFile(dst, a)
    if (!validarDbf(dst).ok) return reintentar() // estructura rota / truncada estable

    return { ok: true, asOf: await mtimeDe(src), fuente: 'vivo' }
  }

  return intentar(opciones.reintentos ?? REINTENTOS_DEFECTO)
}

/** Como snapshotConsistente, pero si no estabiliza cae al backup (si hay). */
export async function snapshotConFallback(
  src: string,
  dst: string,
  backup: string | undefined,
  opciones?: { reintentos?: number; esperaMs?: number },
): Promise<Snapshot> {
  const r = await snapshotConsistente(src, dst, opciones)
  if (r.ok) return r
  if (backup) {
    const datos = await leerArchivo(backup)
    if (datos) {
      await fs.promises.writeFile(dst, datos)
      if (validarDbf(dst).ok) return { ok: true, asOf: await mtimeDe(backup), fuente: 'backup' }
    }
  }
  return { ok: false }
}

// ── Parse de la tabla: campos + registros activos ──────────────────────────────

export interface CampoDbf {
  nombre: string
  tipo: string
  largo: number
  pos: number
}

export interface TablaDbf {
  campos: CampoDbf[]
  cantReg: number
  tiene: (campo: string) => boolean
  /** El valor (texto, recortado) de un campo en un registro. Decodifica cp1252. */
  valor: (indice: number, campo: string) => string
  /** Los índices de los registros ACTIVOS (byte 0 === 0x20). */
  activos: () => number[]
}

export function leerTabla(archivo: string): TablaDbf {
  const buf = fs.readFileSync(archivo) // la copia local ya validada: lectura rápida y local
  const cantReg = buf.readUInt32LE(OFF_CANT_REG)
  const largoCabecera = buf.readUInt16LE(OFF_LARGO_CABECERA)
  const largoReg = buf.readUInt16LE(OFF_LARGO_REG)

  // Cuántos descriptores de campo hay: desde el byte 32, de a 32, hasta el
  // terminador 0x0D. OJO: no se puede calcular con aritmética sobre el largo de
  // la cabecera, porque VFP agrega un "backlink" de 263 bytes DESPUÉS del
  // terminador. Hay que buscar el 0x0D en las posiciones alineadas.
  const maxDescriptores = Math.max(0, Math.floor((largoCabecera - LARGO_CABECERA) / LARGO_DESCRIPTOR))
  const posiciones = Array.from({ length: maxDescriptores }, (_, k) => k)
  const cantCampos = posiciones.find((k) => buf[LARGO_CABECERA + k * LARGO_DESCRIPTOR] === BYTE_TERMINADOR) ?? maxDescriptores

  const crudos = Array.from({ length: cantCampos }, (_, k) => {
    const o = LARGO_CABECERA + k * LARGO_DESCRIPTOR
    return {
      nombre: buf.toString('latin1', o, o + LARGO_NOMBRE_CAMPO).split('\u0000')[0].trim(),
      tipo: String.fromCharCode(buf[o + OFF_TIPO_CAMPO]),
      largo: buf[o + OFF_LARGO_CAMPO],
    }
  }).filter((c) => c.nombre.length > 0)

  // La posición de cada campo dentro del registro (el byte 0 es la bandera de
  // borrado, por eso arranca en 1). Suma de los largos anteriores.
  const campos: CampoDbf[] = crudos.map((c, k) => ({
    ...c,
    pos: 1 + crudos.slice(0, k).reduce((s, x) => s + x.largo, 0),
  }))
  const porNombre = new Map(campos.map((c) => [c.nombre, c]))

  const valor = (indice: number, campo: string): string => {
    const c = porNombre.get(campo)
    if (!c) return ''
    const base = largoCabecera + indice * largoReg
    return aTexto(buf.subarray(base + c.pos, base + c.pos + c.largo)).trim()
  }

  // Activo = byte 0 EXACTAMENTE 0x20 (espacio). Exigir 0x20 (en vez de "distinto
  // de 0x2A") evita contar como alta un registro en ceros a medio nacer.
  const activos = (): number[] =>
    Array.from({ length: cantReg }, (_, i) => i).filter((i) => {
      const base = largoCabecera + i * largoReg
      return base + largoReg <= buf.length && buf[base] === BYTE_ACTIVO
    })

  return { campos, cantReg, tiene: (c) => porNombre.has(c), valor, activos }
}

// Exportado para dejar explícito qué byte marca un registro borrado.
export const MARCA_BORRADO = BYTE_BORRADO
