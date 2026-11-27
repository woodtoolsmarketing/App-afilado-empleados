import { useState, type ChangeEvent } from 'react'

import {
  backupASql,
  contarBackup,
  descargar,
  exportarBackup,
  restaurarBackup,
  TABLAS_BACKUP,
  type Backup,
} from '../servicios/backup'

/** YYYY-MM-DD en hora local (la PC de oficina está en Argentina). */
function diaLocal(desplazarDias = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + desplazarDias)
  return d.toLocaleDateString('en-CA')
}

const ETIQUETA_TABLA: Record<string, string> = {
  roles_visita: 'Roles de visita',
  paradas: 'Paradas',
  visitas: 'Visitas',
  notas_pedido: 'Notas de pedido',
  notas_pedido_items: 'Renglones de notas',
  cobranzas: 'Cobranzas',
  clientes_modificaciones: 'Modificaciones de clientes',
}

/**
 * Backup (sólo admin). Baja los datos operativos de un rango de fechas para poder
 * reestablecerlos si Supabase tiene un problema. El `.sql` se restaura pegándolo
 * en el SQL Editor de Supabase; el `.json` se restaura acá con "Restaurar".
 */
export function PaginaBackup() {
  const [desde, setDesde] = useState(() => diaLocal(-30))
  const [hasta, setHasta] = useState(() => diaLocal(0))
  const [backup, setBackup] = useState<Backup | null>(null)
  const [generando, setGenerando] = useState(false)
  const [restaurando, setRestaurando] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const conteo = backup ? contarBackup(backup) : null
  const totalFilas = conteo ? Object.values(conteo).reduce((a, b) => a + b, 0) : 0
  const selloArchivo = `${desde}_a_${hasta}`

  async function generar() {
    setError(null)
    setMensaje(null)
    setBackup(null)
    setGenerando(true)
    try {
      const b = await exportarBackup(desde, hasta)
      setBackup(b)
      const total = Object.values(contarBackup(b)).reduce((a, c) => a + c, 0)
      setMensaje(`Backup generado: ${total.toLocaleString('es-AR')} filas del ${desde} al ${hasta}.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGenerando(false)
    }
  }

  async function alElegirArchivo(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (!archivo) return
    setError(null)
    setMensaje(null)
    let datos: Backup
    try {
      datos = JSON.parse(await archivo.text()) as Backup
    } catch {
      setError('Ese archivo no es un backup .json válido.')
      return
    }
    const total = Object.values(contarBackup(datos)).reduce((a, c) => a + c, 0)
    if (
      !window.confirm(
        `Vas a restaurar ${total.toLocaleString('es-AR')} filas del backup ` +
          `(${datos.meta?.desde ?? '?'} a ${datos.meta?.hasta ?? '?'}).\n\n` +
          'No pisa lo que ya existe (sólo rellena lo que falta). ¿Seguir?',
      )
    )
      return
    setRestaurando(true)
    try {
      const r = await restaurarBackup(datos)
      const sumadas = Object.values(r).reduce((a, c) => a + (c || 0), 0)
      setMensaje(`Restauración lista: se agregaron ${sumadas.toLocaleString('es-AR')} filas que faltaban.`)
    } catch (err) {
      setError(`No se pudo restaurar: ${(err as Error).message}`)
    } finally {
      setRestaurando(false)
    }
  }

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Backup</h1>
          <p>
            Bajá una copia de los datos operativos (notas, roles hechos, cobranzas y modificaciones)
            de un rango de fechas. Sirve para reestablecerlos si Supabase tiene un problema.
          </p>
        </div>
      </header>

      {mensaje && <div className="aviso exito">{mensaje}</div>}
      {error && (
        <div className="aviso error" role="alert">
          {error}
        </div>
      )}

      <section className="tarjeta">
        <h2>Generar backup</h2>
        <div className="fila" style={{ alignItems: 'flex-end' }}>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="desde">Desde</label>
            <input id="desde" type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
          </div>
          <div className="campo" style={{ marginBottom: 0 }}>
            <label htmlFor="hasta">Hasta</label>
            <input id="hasta" type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
          </div>
          <button className="primario" onClick={generar} disabled={generando || !desde || !hasta || hasta < desde}>
            {generando ? 'Generando…' : 'Generar backup'}
          </button>
        </div>

        {backup && conteo && (
          <div style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Qué</th>
                  <th style={{ textAlign: 'right', width: 120 }}>Filas</th>
                </tr>
              </thead>
              <tbody>
                {TABLAS_BACKUP.map((t) => (
                  <tr key={t}>
                    <td>{ETIQUETA_TABLA[t] ?? t}</td>
                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {(conteo[t] ?? 0).toLocaleString('es-AR')}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Total</strong>
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    <strong>{totalFilas.toLocaleString('es-AR')}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="acciones" style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                className="primario"
                onClick={() => descargar(`backup_${selloArchivo}.sql`, backupASql(backup), 'application/sql')}
              >
                Descargar .sql (para Supabase)
              </button>
              <button
                onClick={() =>
                  descargar(`backup_${selloArchivo}.json`, JSON.stringify(backup), 'application/json')
                }
              >
                Descargar .json (para restaurar acá)
              </button>
            </div>
            <p style={{ color: 'var(--tinta-tenue)', fontSize: 12, marginTop: 8 }}>
              Guardá el archivo en un lugar seguro (fuera de esta PC). El <code>.sql</code> se restaura pegándolo
              en el SQL Editor de Supabase; el <code>.json</code>, con el botón "Restaurar" de abajo.
            </p>
          </div>
        )}
      </section>

      <section className="tarjeta" style={{ marginTop: 14 }}>
        <h2>Restaurar</h2>
        <div className="aviso atencion">
          Restaurar <strong>agrega lo que falte</strong> (no pisa ni borra lo que ya está) y no re-numera notas
          ni toca el stock. Usalo sólo si se perdieron datos. Las tablas de base (clientes, catálogo) tienen que
          seguir existiendo.
        </div>
        <label className="primario" style={{ display: 'inline-block', cursor: restaurando ? 'wait' : 'pointer' }}>
          {restaurando ? 'Restaurando…' : 'Elegir backup .json y restaurar'}
          <input
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            disabled={restaurando}
            onChange={alElegirArchivo}
          />
        </label>
      </section>
    </>
  )
}
