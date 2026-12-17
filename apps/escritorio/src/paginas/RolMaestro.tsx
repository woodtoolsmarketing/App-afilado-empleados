import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ExcelJS from 'exceljs'
import { useMemo, useState, type ChangeEvent } from 'react'

import { supabase } from '../nucleo/supabase'
import { ArmarRolVendedor } from '../componentes/ArmarRolVendedor'

/**
 * "CARGAR ROL MAESTRO" — carga de VARIOS Excel juntos.
 *
 * El plan de visitas de cada vendedor, cargado de los Excel de la oficina: a qué
 * clientes tiene que ver. No crea paradas (eso lo decide el vendedor cada día);
 * crea el PLAN, de donde salen los candidatos.
 *
 * ── Cómo se arma ────────────────────────────────────────────────────────────
 *
 * Elegís TODOS los Excel juntos. De cada archivo:
 *  · El VENDEDOR sale del apellido del nombre del archivo ("Saad - Concordia 1"
 *    → Saad). Se puede corregir en la tabla. "Golik" NO es vendedor: sus clientes
 *    van a un LISTADO GENERAL aparte (sin dueño), para repartir después.
 *  · El CÓDIGO del cliente sale de la columna "CLIENTE Nº" (o "Cod"), por el
 *    nombre del encabezado, no por la posición.
 *  · La HORA, de la columna "HORA" si está. El ORIGEN (zona o día) es el nombre
 *    de la solapa ("Rosario 1", "Jueves").
 *  · La razón social sale del PADRÓN cruzando por el código; la del Excel no hace
 *    falta.
 *
 * Se ve todo antes de guardar (lo que entra y lo que no: códigos que no existen,
 * clientes de baja, repetidos) y recién ahí se carga. Cargar REEMPLAZA el rol de
 * cada vendedor (es una foto, no se acumula); se desactiva el plan viejo, no se
 * borra.
 */

interface FilaLeida {
  linea: number
  codigo: string
  hora: string | null
  clienteId: string | null
  razonSocial: string | null
  problema: string | null
}

interface ArchivoLeido {
  nombre: string
  apellido: string
  origen: string
  filas: FilaLeida[]
}

const GENERAL = 'general'

export function PaginaRolMaestro({ soloLectura }: { soloLectura: boolean }) {
  const cliente = useQueryClient()
  const [archivos, setArchivos] = useState<ArchivoLeido[]>([])
  const [mapeo, setMapeo] = useState<Record<string, string>>({})
  const [leyendo, setLeyendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  // Opción aparte (ítem 10): armar el rol de un vendedor eligiendo clientes por zona.
  const [armando, setArmando] = useState(false)

  const { data: vendedores } = useQuery({
    queryKey: ['vendedores-para-rol'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('perfiles')
        .select('id, nombre_completo, codigo_vendedor, rol')
        .in('rol', ['vendedor', 'tester'])
        .eq('estado', 'aprobado')
        .order('codigo_vendedor')
      if (err) throw err
      return (data ?? []) as Array<{
        id: string
        nombre_completo: string
        codigo_vendedor: string | null
        rol: string
      }>
    },
  })

  /** Apellidos detectados en los archivos (únicos). */
  const apellidos = useMemo(
    () => [...new Set(archivos.map((a) => a.apellido))].sort((a, b) => a.localeCompare(b, 'es')),
    [archivos],
  )

  async function alElegirArchivos(e: ChangeEvent<HTMLInputElement>) {
    const lista = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (lista.length === 0) return
    setError(null)
    setMensaje(null)
    setLeyendo(true)
    try {
      const leidos: ArchivoLeido[] = []
      for (const f of lista) leidos.push(await leerArchivo(f))
      const conPadron = await cruzarTodoContraElPadron(leidos)
      setArchivos(conPadron)
      // Mapeo por defecto: apellido → vendedor por coincidencia de apellido en el
      // nombre; "Golik" → general. El usuario lo puede corregir.
      const nuevos: Record<string, string> = {}
      for (const ap of [...new Set(conPadron.map((a) => a.apellido))]) {
        nuevos[ap] = destinoPorDefecto(ap, vendedores ?? [])
      }
      setMapeo(nuevos)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos leer los archivos.')
    } finally {
      setLeyendo(false)
    }
  }

  // Agrupa lo leído por destino (vendedor o general), combinando los archivos de
  // un mismo apellido y descartando clientes repetidos (se queda el primero).
  const porDestino = useMemo(() => {
    const out = new Map<string, { items: Array<{ cliente_id: string; origen: string; hora: string | null }>; vistos: Set<string>; problemas: number; archivos: string[] }>()
    for (const ar of archivos) {
      const destino = mapeo[ar.apellido] ?? ''
      if (!destino) continue
      const g = out.get(destino) ?? { items: [], vistos: new Set<string>(), problemas: 0, archivos: [] }
      g.archivos.push(ar.origen)
      for (const f of ar.filas) {
        if (f.problema || !f.clienteId) {
          g.problemas += f.problema ? 1 : 0
          continue
        }
        if (g.vistos.has(f.clienteId)) continue
        g.vistos.add(f.clienteId)
        g.items.push({ cliente_id: f.clienteId, origen: ar.origen, hora: f.hora })
      }
      out.set(destino, g)
    }
    return out
  }, [archivos, mapeo])

  const totalItems = useMemo(
    () => [...porDestino.values()].reduce((a, g) => a + g.items.length, 0),
    [porDestino],
  )
  const sinMapear = apellidos.filter((ap) => !mapeo[ap])

  const nombreDestino = (destino: string): string => {
    if (destino === GENERAL) return 'Listado general (Golik, sin vendedor)'
    const v = (vendedores ?? []).find((x) => x.id === destino)
    return v ? `${v.codigo_vendedor ? `#${v.codigo_vendedor} ` : ''}${v.nombre_completo}` : destino
  }

  const guardar = useMutation({
    mutationFn: async () => {
      const cargas = [...porDestino.entries()]
        .map(([destino, g]) => ({
          vendedor_id: destino === GENERAL ? null : destino,
          items: g.items.map((it, i) => ({ ...it, orden: i + 1 })),
        }))
        // No le vaciamos el rol maestro a un destino que quedó sin clientes
        // válidos (todo problemas): no se toca.
        .filter((c) => c.items.length > 0)
      if (cargas.length === 0) throw new Error('No hay clientes válidos para cargar. Revisá el mapeo y los códigos.')
      const { data, error: err } = await supabase.rpc('cargar_rol_maestro_masivo', { p_cargas: cargas })
      if (err) throw err
      return data as Record<string, number>
    },
    onSuccess: (r) => {
      const total = Object.values(r).reduce((a, c) => a + (c || 0), 0)
      void cliente.invalidateQueries({ queryKey: ['rol-maestro'] })
      setArchivos([])
      setMapeo({})
      setMensaje(`Rol maestro cargado: ${total.toLocaleString('es-AR')} clientes en ${Object.keys(r).length} destino(s).`)
    },
    onError: (e: Error) => setError(e.message),
  })

  return (
    <div>
      <div className="encabezado-pagina">
        <h1>Rol maestro</h1>
        <p>
          A qué clientes tiene que visitar cada vendedor. De acá salen los candidatos que le aparecen
          en el teléfono, todos deseleccionados. Elegí todos los Excel juntos.
        </p>
      </div>

      {mensaje && <div className="aviso exito">{mensaje}</div>}
      {error && (
        <div className="aviso error" role="alert">
          {error}
        </div>
      )}
      {soloLectura && (
        <div className="aviso atencion">Estás de sólo lectura: el rol maestro lo carga Administración.</div>
      )}

      {/* Opción aparte (ítem 10): armar el rol de un vendedor a mano, por zona. */}
      {!soloLectura && (
        <section
          className="tarjeta"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
        >
          <div>
            <h2 style={{ margin: '0 0 2px' }}>Armar rol de visita a vendedor</h2>
            <p style={{ margin: 0, color: 'var(--tinta-suave)', fontSize: 13 }}>
              Elegí un vendedor y un día, filtrá los clientes por zona o nombre y agregalos juntos al recorrido.
            </p>
          </div>
          <button type="button" className="primario" onClick={() => setArmando(true)}>
            Armar rol de visita
          </button>
        </section>
      )}

      <div className="tarjeta">
        <label className="primario" style={{ display: 'inline-block', cursor: soloLectura ? 'not-allowed' : 'pointer' }}>
          {leyendo ? 'Leyendo…' : 'Elegir los Excel (varios juntos)'}
          <input
            type="file"
            accept=".xlsx,.csv"
            multiple
            style={{ display: 'none' }}
            disabled={soloLectura || leyendo}
            onChange={alElegirArchivos}
          />
        </label>
        {archivos.length > 0 && (
          <button type="button" className="secundario chico" style={{ marginLeft: 8 }} onClick={() => { setArchivos([]); setMapeo({}) }}>
            Descartar
          </button>
        )}
      </div>

      {archivos.length > 0 && (
        <>
          <section className="tarjeta">
            <h2>Vendedor de cada archivo</h2>
            <p style={{ color: 'var(--tinta-tenue)', fontSize: 13, marginTop: 0 }}>
              Se dedujo por el apellido del nombre del archivo. Corregilo si hace falta.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Apellido (del archivo)</th>
                  <th style={{ width: 320 }}>Va a</th>
                  <th>Archivos / zonas</th>
                </tr>
              </thead>
              <tbody>
                {apellidos.map((ap) => (
                  <tr key={ap} style={!mapeo[ap] ? { background: 'rgba(227,15,15,0.06)' } : undefined}>
                    <td>
                      <strong>{ap}</strong>
                    </td>
                    <td>
                      <select value={mapeo[ap] ?? ''} onChange={(e) => setMapeo((m) => ({ ...m, [ap]: e.target.value }))}>
                        <option value="">— Elegir —</option>
                        <option value={GENERAL}>Listado general (sin vendedor)</option>
                        {(vendedores ?? []).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.codigo_vendedor ? `#${v.codigo_vendedor} ` : ''}
                            {v.nombre_completo}
                            {v.rol === 'tester' ? ' (tester)' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <small>{archivos.filter((a) => a.apellido === ap).map((a) => a.origen).join(' · ')}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="tarjeta">
            <h2>Qué se va a cargar</h2>
            {sinMapear.length > 0 && (
              <div className="aviso atencion">
                Falta elegir el destino de: <strong>{sinMapear.join(', ')}</strong>. Esos archivos no se cargan.
              </div>
            )}
            {porDestino.size === 0 ? (
              <p className="vacio">Elegí el destino de los archivos arriba.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Destino</th>
                    <th style={{ width: 120, textAlign: 'right' }}>Clientes</th>
                    <th style={{ width: 120, textAlign: 'right' }}>Problemas</th>
                  </tr>
                </thead>
                <tbody>
                  {[...porDestino.entries()].map(([destino, g]) => (
                    <tr key={destino}>
                      <td>{nombreDestino(destino)}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{g.items.length}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: g.problemas ? 'var(--rojo-accion)' : undefined }}>
                        {g.problemas}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <ListaProblemas archivos={archivos} mapeo={mapeo} />

            <div className="acciones" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="primario"
                onClick={() => {
                  const destinos = [...porDestino.entries()]
                    .filter(([, g]) => g.items.length > 0)
                    .map(([d]) => nombreDestino(d))
                    .join(', ')
                  if (
                    window.confirm(
                      `Esto REEMPLAZA el rol maestro de: ${destinos}.\nEl plan viejo se desactiva (no se borra). ¿Seguir?`,
                    )
                  ) {
                    guardar.mutate()
                  }
                }}
                disabled={soloLectura || totalItems === 0 || guardar.isPending}
              >
                {guardar.isPending ? 'Cargando…' : `Cargar ${totalItems.toLocaleString('es-AR')} clientes`}
              </button>
            </div>
          </section>
        </>
      )}

      {armando && (
        <ArmarRolVendedor vendedores={vendedores ?? []} onCerrar={() => setArmando(false)} />
      )}
    </div>
  )
}

/** Lista desplegable de las filas con problema (código que no existe, etc.). */
function ListaProblemas({ archivos, mapeo }: { archivos: ArchivoLeido[]; mapeo: Record<string, string> }) {
  const problemas = archivos
    .filter((a) => mapeo[a.apellido])
    .flatMap((a) => a.filas.filter((f) => f.problema).map((f) => ({ archivo: a.origen, ...f })))
  if (problemas.length === 0) return null
  return (
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: 'pointer' }}>Ver {problemas.length} fila(s) con problema</summary>
      <table style={{ marginTop: 8 }}>
        <thead>
          <tr>
            <th style={{ width: 120 }}>Archivo</th>
            <th style={{ width: 70 }}>Fila</th>
            <th style={{ width: 90 }}>Código</th>
            <th>Problema</th>
          </tr>
        </thead>
        <tbody>
          {problemas.slice(0, 200).map((p, i) => (
            <tr key={i}>
              <td>
                <small>{p.archivo}</small>
              </td>
              <td>{p.linea}</td>
              <td>
                <code>{p.codigo}</code>
              </td>
              <td>
                <small>{p.problema}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

// ── Mapeo apellido → vendedor ─────────────────────────────────────────────────

/** Deja un texto comparable: sin acentos, sin puntuación, en minúscula. */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** El destino por defecto de un apellido: Golik → general; si no, el vendedor cuyo nombre contiene el apellido. */
function destinoPorDefecto(
  apellido: string,
  vendedores: Array<{ id: string; nombre_completo: string }>,
): string {
  const ap = normalizar(apellido)
  if (ap === 'golik') return GENERAL
  const match = vendedores.find((v) => normalizar(v.nombre_completo).split(' ').includes(ap))
  return match?.id ?? ''
}

// ── Lectura de los Excel ──────────────────────────────────────────────────────

function esEncabezadoCodigo(texto: string): boolean {
  const n = normalizar(texto)
  return /^cod(igo)?( de)?( cliente)?$/.test(n) || /^cliente( n(ro|umero)?)?$/.test(n)
}

function esEncabezadoHora(texto: string): boolean {
  return normalizar(texto) === 'hora'
}

/** Lee un archivo: deriva apellido (del nombre), origen (solapa) y las filas. */
async function leerArchivo(archivo: File): Promise<ArchivoLeido> {
  const apellido = (archivo.name.split(' - ')[0] ?? archivo.name).replace(/\.(xlsx|csv)$/i, '').trim()
  const { grilla, tab } = await grillaDeTexto(archivo)

  // La columna del código es la candidata con MÁS códigos numéricos debajo: así
  // una etiqueta suelta en un rincón ("Codigo:", arriba a la derecha de algunas
  // planillas) pierde contra la verdadera columna "CLIENTE Nº".
  let filaEncabezado = -1
  let colCodigo = -1
  let mejorNum = -1
  for (let i = 0; i < grilla.length; i++) {
    const fila = grilla[i] ?? []
    for (let j = 0; j < fila.length; j++) {
      if (!esEncabezadoCodigo(fila[j] ?? '')) continue
      let num = 0
      for (let k = i + 1; k < grilla.length; k++) {
        if (/^\d+$/.test((grilla[k]?.[j] ?? '').trim())) num++
      }
      if (num > mejorNum) {
        mejorNum = num
        filaEncabezado = i
        colCodigo = j
      }
    }
  }
  // La hora, en la misma fila de encabezados que el código.
  let colHora = -1
  if (filaEncabezado >= 0) {
    const h = grilla[filaEncabezado] ?? []
    for (let j = 0; j < h.length; j++) if (esEncabezadoHora(h[j] ?? '')) colHora = j
  }

  if (colCodigo < 0) {
    throw new Error(
      `En "${archivo.name}" no encontramos la columna del código: tiene que haber un encabezado "CLIENTE Nº" (o "Cod").`,
    )
  }

  const filas: FilaLeida[] = []
  for (let i = filaEncabezado + 1; i < grilla.length; i++) {
    const codigo = (grilla[i]?.[colCodigo] ?? '').trim()
    if (!codigo) continue
    const hora = colHora >= 0 ? (grilla[i]?.[colHora] ?? '').trim() || null : null
    filas.push({ linea: i + 1, codigo, hora, clienteId: null, razonSocial: null, problema: null })
  }

  return { nombre: archivo.name, apellido, origen: tab, filas }
}

/** Cruza TODOS los códigos de TODOS los archivos contra el padrón, en una consulta. */
async function cruzarTodoContraElPadron(archivos: ArchivoLeido[]): Promise<ArchivoLeido[]> {
  const codigos = [...new Set(archivos.flatMap((a) => a.filas.map((f) => f.codigo)).filter(Boolean))]
  if (codigos.length === 0) return archivos

  const porCodigo = new Map<string, { id: string; razon_social: string; activo: boolean }>()
  // De a tandas, por si son muchos códigos.
  for (let i = 0; i < codigos.length; i += 500) {
    const { data, error } = await supabase
      .from('clientes')
      .select('id, codigo, razon_social, activo')
      .in('codigo', codigos.slice(i, i + 500))
    if (error) throw error
    for (const c of (data ?? []) as Array<{ id: string; codigo: string; razon_social: string; activo: boolean }>) {
      porCodigo.set(c.codigo, { id: c.id, razon_social: c.razon_social, activo: c.activo })
    }
  }

  return archivos.map((a) => ({
    ...a,
    filas: a.filas.map((f) => {
      const c = porCodigo.get(f.codigo)
      return {
        ...f,
        clienteId: c?.id ?? null,
        razonSocial: c?.razon_social ?? null,
        problema: !c ? 'Ese código no está en el padrón' : !c.activo ? 'El cliente está dado de baja' : null,
      }
    }),
  }))
}

/** Arma la grilla de texto + el nombre de la solapa, desde .xlsx o .csv. */
async function grillaDeTexto(archivo: File): Promise<{ grilla: string[][]; tab: string }> {
  const buffer = await archivo.arrayBuffer()

  if (archivo.name.toLowerCase().endsWith('.csv')) {
    const texto = new TextDecoder('utf-8').decode(buffer)
    const grilla = texto.split(/\r?\n/).map((linea) => linea.split(/[;,\t]/).map((c) => c.trim()))
    return { grilla, tab: archivo.name.replace(/\.csv$/i, '') }
  }

  const libro = new ExcelJS.Workbook()
  await libro.xlsx.load(buffer)
  const hoja = libro.worksheets[0]
  if (!hoja) throw new Error(`"${archivo.name}" no tiene ninguna hoja.`)

  const grilla: string[][] = []
  hoja.eachRow({ includeEmpty: true }, (fila, numero) => {
    const celdas: string[] = []
    fila.eachCell({ includeEmpty: true }, (celda, columna) => {
      celdas[columna - 1] = textoDeCelda(celda)
    })
    grilla[numero - 1] = celdas
  })
  return { grilla, tab: (hoja.name ?? '').trim() || archivo.name.replace(/\.(xlsx)$/i, '') }
}

function textoDeCelda(celda: ExcelJS.Cell): string {
  const v = celda.value
  if (v === null || v === undefined) return ''
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '')
  if (typeof v === 'object' && 'richText' in v) return (v.richText ?? []).map((t) => t.text).join('')
  return String(v)
}
