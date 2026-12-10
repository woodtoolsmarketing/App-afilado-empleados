// ── IPC del proceso principal para los reportes del Gestión ───────────────────
//
// En su propio módulo (y no en principal.ts) para no mezclarse con la impresión.
// El renderer pide 'generar-reporte'; acá se lee el .dbf (ver reportes.ts), se
// arma el HTML y se pasa por Chromium → PDF. El renderer baja el PDF directo; no
// pasa por la base de datos ni por la cola de impresión.

import { BrowserWindow, ipcMain } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { armarReporte } from './reportes'

export interface ResultadoReporte {
  ok: boolean
  /** true = problema pasajero (Gestión cargando / esta PC no alcanza el share): conviene reintentar. */
  transitorio?: boolean
  motivo?: string
  /** El PDF en base64: el renderer lo baja como archivo. */
  pdfBase64?: string
  nombre?: string
  carpeta?: string
  asOf?: string
  fuente?: 'vivo' | 'backup'
  resumen?: string
}

/**
 * HTML → PDF con Chromium, en una ventana oculta y sin Node.
 *
 * El HTML del reporte (miles de filas) se escribe a un temporal y se abre con
 * loadFile: un data: URL gigante puede no cargar. Sin Node y con javascript:false
 * porque el HTML trae datos del Gestión; no debería ejecutar nada, y no puede.
 */
async function htmlAPdf(html: string, tamano: 'A4' | 'A5'): Promise<Buffer> {
  const temp = path.join(os.tmpdir(), `wt-reporte-${process.pid}-${Date.now()}.html`)
  // Todo dentro del try: así el finally borra el temporal (que trae datos de
  // clientes) aunque falle el writeFileSync o el constructor de la ventana.
  let hoja: BrowserWindow | null = null
  try {
    fs.writeFileSync(temp, html, 'utf8')
    hoja = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, javascript: false },
    })
    await hoja.loadFile(temp)
    return await hoja.webContents.printToPDF({
      pageSize: tamano,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    })
  } finally {
    if (hoja && !hoja.isDestroyed()) hoja.destroy()
    try {
      fs.unlinkSync(temp)
    } catch {
      /* el temporal ya no está (o nunca se escribió): no pasa nada */
    }
  }
}

/** Registra el handler IPC 'generar-reporte'. Lo llama el proceso principal. */
export function registrarIpcReportes(): void {
  ipcMain.handle('generar-reporte', async (_evento, parametros: unknown): Promise<ResultadoReporte> => {
    const armado = await armarReporte(parametros)
    if (!armado.ok || !armado.html) {
      return { ok: false, transitorio: armado.transitorio, motivo: armado.motivo ?? 'No se pudo armar el reporte.' }
    }
    try {
      const pdf = await htmlAPdf(armado.html, armado.tamano ?? 'A4')
      return {
        ok: true,
        pdfBase64: pdf.toString('base64'),
        nombre: armado.nombre,
        carpeta: armado.carpeta,
        asOf: armado.asOf,
        fuente: armado.fuente,
        resumen: armado.resumen,
      }
    } catch (e) {
      // Falla al renderizar el PDF (recurso/Chromium): pasajera, que reintente.
      return { ok: false, transitorio: true, motivo: (e as Error).message }
    }
  })
}
