import { type ChangeEvent, type CSSProperties, useRef, useState } from 'react'
import {
  VENDEDORES_RECIBOS,
  etiquetaVendedorRecibo,
  hoyISORecibo,
  proximaFechaRecibo,
} from '@woodtools/compartido'

import { crearRecibo, leerReciboPdf } from '../servicios/recibosInternos'
import { Icono } from './Iconos'

/**
 * Importar recibos internos desde el PDF (o una foto).
 *
 * El pañol elige uno o varios PDF del recibo interno; cada uno se manda al edge
 * `leer-recibo-interno` (Gemini visión, porque vienen escaneados) que devuelve
 * número / vendedor / descripción. Se muestran en una TABLA DE REVISIÓN editable
 * —nunca se guarda a ciegas— y recién con "Guardar" se crean los recibos con el
 * RPC de siempre (`crearRecibo`), poniendo la descripción en las observaciones y
 * las fechas automáticas (hoy + próximo mes), igual que la carga a mano.
 *
 * El vendedor que lee Gemini se empareja contra la lista fija de vendedores
 * (sin tildes ni mayúsculas, y por nombre de pila, que es lo que suele quedar
 * escrito en el recibo). Si no empareja, la fila queda sin vendedor y el pañol
 * lo elige del desplegable; se le muestra qué nombre se leyó como pista.
 */

type EstadoFila = 'leyendo' | 'listo' | 'error'

interface Fila {
  id: string
  archivo: string
  numero: string
  vendedor: string
  /** Lo que Gemini leyó como vendedor (para mostrar si no emparejó con la lista). */
  leido: string
  descripcion: string
  estado: EstadoFila
  nota?: string
}

/** Saca tildes y pasa a minúscula para comparar nombres sin falsos negativos. */
function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

/**
 * Empareja el vendedor leído con uno de la lista. Exacto primero; si no, por
 * palabras: empareja si TODAS las palabras leídas aparecen en el nombre del
 * vendedor (así "sebastian" cae en "Sebastián Pérez"). Si no hay match, "".
 */
function emparejarVendedor(leido: string): string {
  const n = normalizar(leido)
  if (!n) return ''
  const exacto = VENDEDORES_RECIBOS.find((v) => normalizar(v) === n)
  if (exacto) return exacto
  const palabrasLeidas = n.split(/\s+/).filter(Boolean)
  const contiene = VENDEDORES_RECIBOS.find((v) => {
    const palabras = normalizar(v).split(/\s+/)
    return palabrasLeidas.every((p) => palabras.includes(p))
  })
  return contiene ?? ''
}

/** Archivo → base64 SÓLO datos (sin el prefijo `data:...;base64,`). */
function archivoABase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader()
    lector.onerror = () => reject(new Error('No se pudo leer el archivo'))
    lector.onload = () => {
      const res = String(lector.result)
      const coma = res.indexOf(',')
      resolve(coma >= 0 ? res.slice(coma + 1) : res)
    }
    lector.readAsDataURL(file)
  })
}

function puedeGuardarFila(f: Fila): boolean {
  return f.estado === 'listo' && f.numero.trim() !== '' && f.vendedor.trim() !== ''
}

export function ImportarRecibos({ onImportado }: { onImportado: (n: number) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const contador = useRef(0)
  const [abierto, setAbierto] = useState(false)
  const [filas, setFilas] = useState<Fila[]>([])
  const [guardando, setGuardando] = useState(false)
  // Aviso tras guardar: 'error' (rojo) si algo falló de verdad al guardar;
  // 'atencion' (ámbar) si guardó todo lo guardable pero quedan filas sin leer o
  // incompletas para revisar.
  const [aviso, setAviso] = useState<{ tipo: 'error' | 'atencion'; texto: string } | null>(null)

  function actualizarFila(id: string, cambios: Partial<Fila>) {
    setFilas((fs) => fs.map((f) => (f.id === id ? { ...f, ...cambios } : f)))
  }

  async function leerUna(id: string, file: File) {
    try {
      const b64 = await archivoABase64(file)
      const leido = await leerReciboPdf(b64, file.type || 'application/pdf', VENDEDORES_RECIBOS)
      actualizarFila(id, {
        numero: leido.numero,
        vendedor: emparejarVendedor(leido.vendedor),
        leido: leido.vendedor,
        descripcion: leido.descripcion,
        estado: 'listo',
      })
    } catch (e) {
      actualizarFila(id, { estado: 'error', nota: e instanceof Error ? e.message : String(e) })
    }
  }

  async function agregarArchivos(files: File[]) {
    const nuevas: Fila[] = files.map((f) => ({
      id: `fila-${contador.current++}`,
      archivo: f.name,
      numero: '',
      vendedor: '',
      leido: '',
      descripcion: '',
      estado: 'leyendo',
    }))
    setFilas((fs) => [...fs, ...nuevas])
    setAviso(null)
    setAbierto(true)
    await Promise.all(nuevas.map((fila, i) => leerUna(fila.id, files[i])))
  }

  function alElegir(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = '' // permite re-elegir el mismo archivo
    if (files.length) void agregarArchivos(files)
  }

  function cerrar() {
    setAbierto(false)
    setFilas([])
    setAviso(null)
  }

  async function guardarTodo() {
    const listas = filas.filter(puedeGuardarFila)
    if (!listas.length) return
    setGuardando(true)
    setAviso(null)
    const hoy = hoyISORecibo()
    const fin = proximaFechaRecibo(hoy)
    const guardados: string[] = []
    const fallos: string[] = []
    for (const f of listas) {
      try {
        await crearRecibo({
          numero: f.numero.trim(),
          vendedor: f.vendedor.trim(),
          fecha_cargado: hoy,
          fecha_finalizacion: fin,
          observaciones: f.descripcion.trim() || null,
        })
        guardados.push(f.id)
      } catch (e) {
        fallos.push(`N° ${f.numero || f.archivo}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    setGuardando(false)
    if (guardados.length) onImportado(guardados.length)

    // Las guardadas salen de la lista; quedan las incompletas / con error / las
    // que fallaron al guardar, para no perderlas. Sólo se cierra si NO queda
    // ninguna: cerrar con filas pendientes las borraba sin aviso (el fin de esta
    // herramienta es no perder recibos).
    const restantes = filas.filter((f) => !guardados.includes(f.id))
    setFilas(restantes)
    if (restantes.length === 0) {
      cerrar()
      return
    }

    // Quedan filas: armar un aviso que distinga lo que falló al guardar de lo que
    // simplemente está sin leer o sin número/vendedor. `otras` = restantes que no
    // son fallos de guardado (error de lectura o incompletas).
    const otras = restantes.length - fallos.length
    const partes: string[] = []
    if (guardados.length) partes.push(`Se guardaron ${guardados.length}.`)
    if (fallos.length) {
      partes.push(`No se pudieron guardar ${fallos.length}: ${fallos.join(' · ')}.`)
    }
    if (otras > 0) {
      partes.push(`Quedan ${otras} para revisar (sin leer o sin número/vendedor).`)
    }
    setAviso({ tipo: fallos.length ? 'error' : 'atencion', texto: partes.join(' ') })
  }

  const leyendo = filas.some((f) => f.estado === 'leyendo')
  const listos = filas.filter(puedeGuardarFila).length
  const incompletos = filas.filter((f) => f.estado === 'listo' && !puedeGuardarFila(f)).length
  const conError = filas.filter((f) => f.estado === 'error').length

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,image/*"
        multiple
        style={{ display: 'none' }}
        onChange={alElegir}
      />
      <button className="chico" onClick={() => inputRef.current?.click()}>
        <Icono nombre="recibos" tamano={16} /> Importar desde PDF
      </button>

      {abierto && (
        <div style={overlay} role="dialog" aria-modal="true">
          <div className="tarjeta" style={dialogo}>
            <h2 style={{ marginTop: 0 }}>Revisá los recibos antes de guardar</h2>
            <p style={{ color: 'var(--tinta-suave)' }}>
              Leí {filas.length} archivo{filas.length === 1 ? '' : 's'}. Repasá el número y el
              vendedor de cada uno —la descripción va a las observaciones— y guardá. Las fechas se
              ponen solas (hoy y el próximo mes), igual que en la carga a mano.
            </p>

            {aviso && (
              <div
                className={`aviso ${aviso.tipo}`}
                role={aviso.tipo === 'error' ? 'alert' : undefined}
                style={{ marginBottom: 10 }}
              >
                {aviso.texto}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filas.map((f) => (
                <div
                  key={f.id}
                  className="tarjeta"
                  style={{
                    margin: 0,
                    padding: 12,
                    borderColor: f.estado === 'error' ? 'var(--roja, #c0392b)' : undefined,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: f.estado === 'leyendo' ? 0 : 8,
                    }}
                  >
                    <strong style={{ fontSize: 12, color: 'var(--tinta-tenue)', wordBreak: 'break-word' }}>
                      {f.archivo}
                    </strong>
                    <button
                      className="chico"
                      onClick={() => setFilas((fs) => fs.filter((x) => x.id !== f.id))}
                      disabled={guardando}
                      aria-label="Quitar este recibo"
                    >
                      Quitar
                    </button>
                  </div>

                  {f.estado === 'leyendo' && (
                    <p style={{ margin: '6px 0 0', color: 'var(--tinta-suave)' }}>Leyendo el recibo…</p>
                  )}

                  {f.estado === 'error' && (
                    <p className="aviso error" style={{ margin: '6px 0 0' }}>
                      No se pudo leer: {f.nota}. Podés quitarlo y cargarlo a mano.
                    </p>
                  )}

                  {f.estado === 'listo' && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                        gap: 10,
                      }}
                    >
                      <div className="campo" style={{ marginBottom: 0 }}>
                        <label>N° de recibo</label>
                        <input
                          value={f.numero}
                          onChange={(e) => actualizarFila(f.id, { numero: e.target.value })}
                          placeholder="Ej.: 0000-00031441"
                        />
                      </div>

                      <div className="campo" style={{ marginBottom: 0 }}>
                        <label>Vendedor</label>
                        <select
                          value={f.vendedor}
                          onChange={(e) => actualizarFila(f.id, { vendedor: e.target.value })}
                        >
                          <option value="">Elegí un vendedor…</option>
                          {VENDEDORES_RECIBOS.map((v) => (
                            <option key={v} value={v}>
                              {etiquetaVendedorRecibo(v)}
                            </option>
                          ))}
                        </select>
                        {!f.vendedor && f.leido && (
                          <small style={{ color: 'var(--tinta-tenue)' }}>Leí: “{f.leido}”</small>
                        )}
                      </div>

                      <div className="campo" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
                        <label>Descripción (va a observaciones)</label>
                        <textarea
                          value={f.descripcion}
                          onChange={(e) => actualizarFila(f.id, { descripcion: e.target.value })}
                          rows={3}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
              <button className="chico" onClick={() => inputRef.current?.click()} disabled={guardando}>
                ＋ Agregar más
              </button>
              <span style={{ color: 'var(--tinta-suave)', fontSize: 13 }}>
                {listos} listo{listos === 1 ? '' : 's'}
                {incompletos > 0 && ` · ${incompletos} sin número o vendedor`}
                {conError > 0 && ` · ${conError} con error`}
              </span>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
                <button className="chico" onClick={cerrar} disabled={guardando}>
                  Cancelar
                </button>
                <button
                  className="primario"
                  onClick={() => void guardarTodo()}
                  disabled={guardando || leyendo || listos === 0}
                >
                  {guardando ? 'Guardando…' : `Guardar ${listos} recibo${listos === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const overlay: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.5)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: 20,
}
const dialogo: CSSProperties = { maxWidth: 680, width: '100%', maxHeight: '85vh', overflow: 'auto' }
