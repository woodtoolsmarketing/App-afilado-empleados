import { useState } from 'react'

import { supabase } from '../nucleo/supabase'

/**
 * Reportes del Gestión (sólo admin).
 *
 * El admin pide un reporte; esta PC —la de la oficina, la única con acceso al
 * Gestión en la red— lo genera en el proceso principal leyendo las tablas .dbf
 * (FoxPro) SÓLO LECTURA por una copia consistente, arma el PDF y lo baja acá.
 *
 * Es directo a PDF: NO pasa por la base de datos ni por la cola de impresión. Si
 * el Gestión está cargando datos en ese momento, avisa y se puede reintentar.
 */

// Cuánto esperar antes de soltar el object URL del PDF: lo justo para que el
// navegador arranque la descarga sin cortarla.
const MS_REVOCAR_URL = 10_000

const REPORTES = [
  {
    clave: 'clientes_habilitados',
    titulo: 'Listado de clientes habilitados',
    detalle:
      'Todos los clientes habilitados del Gestión: código, razón social, dirección fiscal, localidad, zona, teléfono, CUIT, vendedor y direcciones de envío.',
  },
  {
    clave: 'existencias',
    titulo: 'Existencias de stock (PAÑOL)',
    detalle:
      'Productos con stock en el depósito 0001 (PAÑOL), sin servicios de afilado/reparación. Código, descripción, U.M., proveedor y existencia.',
  },
] as const

/** base64 → Blob y dispara la descarga del PDF con el nombre que trae el reporte. */
function bajarPdf(pdfBase64: string, nombre: string): void {
  const binario = atob(pdfBase64)
  const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const ancla = document.createElement('a')
  ancla.href = url
  ancla.download = nombre
  document.body.appendChild(ancla)
  ancla.click()
  ancla.remove()
  // El object URL se suelta un rato después: revocarlo ya mismo puede cancelar
  // la descarga en algunos navegadores.
  setTimeout(() => URL.revokeObjectURL(url), MS_REVOCAR_URL)
}

export function PaginaReportesGestion() {
  const [generando, setGenerando] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const disponible = Boolean(window.woodtools?.generarReporte)

  const generar = async (clave: string): Promise<void> => {
    setMensaje(null)
    const generarReporte = window.woodtools?.generarReporte
    if (!generarReporte) {
      setMensaje('Esto se genera desde la PC de la oficina (la que tiene acceso al Gestión).')
      return
    }
    setGenerando(clave)
    try {
      // La zona y las direcciones de envío no viven en el Gestión: las trae la base
      // de la app (RPC reporte_datos_clientes) y se las pasamos al proceso principal,
      // que arma el PDF. Si la RPC falla, el reporte sale igual —sin esas columnas.
      const parametros: {
        reporte: string
        zonasPorCodigo?: Record<string, string>
        zonasPorLocalidad?: Record<string, string>
        direccionesPorCodigo?: Record<string, Array<{ d: string; t: string; p: boolean }>>
      } = { reporte: clave }
      if (clave === 'clientes_habilitados') {
        const { data, error } = await supabase.rpc('reporte_datos_clientes')
        if (!error) {
          const mapa = (data ?? {}) as {
            porCodigo?: Record<string, string>
            porLocalidad?: Record<string, string>
            direccionesPorCodigo?: Record<string, Array<{ d: string; t: string; p: boolean }>>
          }
          parametros.zonasPorCodigo = mapa.porCodigo ?? {}
          parametros.zonasPorLocalidad = mapa.porLocalidad ?? {}
          parametros.direccionesPorCodigo = mapa.direccionesPorCodigo ?? {}
        }
      }
      const r = await generarReporte(parametros)
      if (!r.ok || !r.pdfBase64 || !r.nombre) {
        const pasajero = r.motivo ?? 'El Gestión está cargando datos; probá de nuevo en un momento.'
        const permanente = r.motivo ?? 'No se pudo generar el reporte.'
        setMensaje(r.transitorio ? pasajero : permanente)
        return
      }
      bajarPdf(r.pdfBase64, r.nombre)
      setMensaje(r.resumen ? `Listo: ${r.resumen}.` : 'Reporte generado.')
    } catch (e) {
      setMensaje((e as Error).message)
    } finally {
      setGenerando(null)
    }
  }

  return (
    <section>
      <header className="encabezado-pagina">
        <h1>Reportes del Gestión</h1>
        <p>
          Esta PC lee el Gestión (sólo lectura) y arma el PDF al toque. Los datos quedan sellados con
          la fecha y hora de cuándo se leyeron. Si el Gestión está cargando datos en ese momento,
          probá de nuevo en unos segundos.
        </p>
      </header>

      {mensaje ? <p className="aviso">{mensaje}</p> : null}

      {!disponible ? (
        <p className="aviso">
          Estás viendo esto fuera de la PC de la oficina: los reportes se generan desde la PC que
          tiene acceso al Gestión en la red.
        </p>
      ) : null}

      <div className="tarjeta">
        {REPORTES.map((r) => (
          <div
            key={r.clave}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '16px',
              padding: '10px 0',
              borderBottom: '1px solid var(--linea, #eee)',
            }}
          >
            <div>
              <strong>{r.titulo}</strong>
              <br />
              <small style={{ color: 'var(--tinta-suave)' }}>{r.detalle}</small>
            </div>
            <button
              className="primario"
              disabled={generando !== null || !disponible}
              onClick={() => void generar(r.clave)}
            >
              {generando === r.clave ? 'Generando…' : 'Generar PDF'}
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
