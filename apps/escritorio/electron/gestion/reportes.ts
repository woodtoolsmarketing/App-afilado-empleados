// ── Armado de los reportes del Gestión ────────────────────────────────────────
//
// Lee las tablas .dbf del Gestión (FoxPro) por una copia consistente (ver dbf.ts)
// y devuelve el HTML del reporte + metadatos. El PDF lo arma el proceso principal
// con Chromium (printToPDF), igual que las notas de la cola: misma letra y tamaño
// siempre, sin fuentes externas que empaquetar.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { leerTabla, snapshotConFallback } from './dbf'

const ANCHO_PAD = 2 // dd / mm / HH / MM
const MAX_DECIMALES_CANT = 3 // tope de decimales al mostrar una cantidad de stock

// Dónde vive el Gestión en la red de la oficina. Configurable por si cambia; el
// default apunta al servidor siempre-prendido por UNC.
const DIR_GESTION_DEFECTO = '\\\\SERVERWTS\\concepto1\\VG\\TABLAS\\000'
const dirGestion = (): string => process.env.WOODTOOLS_GESTION_DIR || DIR_GESTION_DEFECTO
const dirBackup = (): string | undefined => process.env.WOODTOOLS_GESTION_BACKUP_DIR || undefined

// Sufijo único por invocación para el temporal del snapshot: si un timeout del
// agente deja la generación anterior todavía corriendo en el main, la próxima no
// pisa su archivo.
let contadorSnap = 0

export interface ReporteArmado {
  ok: boolean
  /** true = problema pasajero (Gestión ocupado, carga en curso, o esta PC no lo
   *  alcanza): conviene soltar y reintentar, NO marcar la orden fallida.
   *  false/undefined = error permanente (reporte desconocido, columnas cambiadas). */
  transitorio?: boolean
  motivo?: string
  /** El HTML listo para que el main lo pase por Chromium → PDF. */
  html?: string
  tamano?: 'A4' | 'A5'
  /** Nombre del archivo, con la tarea y la fecha. */
  nombre?: string
  /** Carpeta lógica dentro del bucket de Storage. */
  carpeta?: string
  /** De cuándo son los datos (ISO). */
  asOf?: string
  fuente?: 'vivo' | 'backup'
  /** Resumen corto para el panel. */
  resumen?: string
}

const dos = (n: number): string => String(n).padStart(ANCHO_PAD, '0')
const fechaArchivo = (d: Date): string => `${dos(d.getDate())}-${dos(d.getMonth() + 1)}-${d.getFullYear()}`
const fechaCarpeta = (d: Date): string => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`
const hhmm = (d: Date): string => `${dos(d.getHours())}:${dos(d.getMinutes())}`

// Cantidades en formato es-AR (miles con punto, decimales con coma), sin forzar
// decimales: 1 → "1", 70.8 → "70,8", 1234 → "1.234". Los números del Gestión
// vienen como texto con punto decimal; parsear con Number, NaN → 0.
const aNum = (s: string): number => {
  const n = Number((s || '').trim())
  return Number.isFinite(n) ? n : 0
}
const fmtCant = (n: number): string =>
  n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: MAX_DECIMALES_CANT })

// Un servicio (afilado, reparación, tensionado, balanceo…) se reconoce por su
// código: en el Gestión los servicios/cómputos son numéricos y cortos (6xxx–10xxx).
// Acepta 1 a 6 dígitos y nada más: matchea "6001" y "9115"; rechaza "LI13MD DA3"
// (tiene letras) y "92708063521" (EAN de 11 dígitos, que es un producto).
// Tester: https://regex101.com/?regex=%5E%5Cd%7B1%2C6%7D%24
const RE_CODIGO_SERVICIO = /^\d{1,6}$/

const MAPA_ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
// /[&<>]/g acepta los 3 caracteres que rompen el HTML: matchea el "<" de "a<b";
// rechaza "20-30" (sin match). Tester: https://regex101.com/?regex=%5B%26%3C%3E%5D&flags=g
const escapar = (s: string): string => (s || '').replace(/[&<>]/g, (c) => MAPA_ESCAPE[c] ?? c)

/** Punto de entrada: decide qué reporte armar según parametros.reporte. */
export async function armarReporte(parametros: unknown): Promise<ReporteArmado> {
  const p = (parametros && typeof parametros === 'object' ? parametros : {}) as Record<string, unknown>
  const reporte = typeof p.reporte === 'string' ? p.reporte : ''
  if (reporte === 'clientes_habilitados') return armarClientesHabilitados()
  if (reporte === 'existencias') return armarExistencias()
  return { ok: false, transitorio: false, motivo: `Reporte desconocido: ${reporte || '(vacío)'}` }
}

interface FilaCliente {
  fein: string
  cod: string
  nom: string
  loc: string
  tel: string
  cuit: string
}

async function armarClientesHabilitados(): Promise<ReporteArmado> {
  const origen = path.join(dirGestion(), 'GVF001.DBF')
  const backup = dirBackup() ? path.join(dirBackup() as string, 'GVF001.DBF') : undefined

  const snapPath = path.join(os.tmpdir(), `wt-gvf001-${process.pid}-${contadorSnap++}.dbf`)
  const snap = await snapshotConFallback(origen, snapPath, backup)
  if (!snap.ok) {
    // No distingue "Gestión ocupado" de "esta PC no alcanza el share": ambos son
    // transitorios y conviene que la orden la tome otra PC (la de la oficina),
    // no marcarla fallida.
    return {
      ok: false,
      transitorio: true,
      motivo: 'El Gestión está cargando datos, o esta PC no lo alcanza en este momento; se reintenta solo.',
    }
  }

  try {
    const t = leerTabla(snapPath)
    if (!t.tiene('D1CLIE') || !t.tiene('D1NOMB') || !t.tiene('D1FEIN')) {
      return { ok: false, transitorio: false, motivo: 'La tabla de clientes del Gestión no tiene las columnas esperadas.' }
    }

    const filas: FilaCliente[] = t.activos().map((i) => ({
      fein: t.valor(i, 'D1FEIN'),
      cod: t.valor(i, 'D1CLIE'),
      nom: t.valor(i, 'D1NOMB'),
      loc: t.valor(i, 'D1LOCA'),
      tel: t.valor(i, 'D1TELE'),
      cuit: t.valor(i, 'D1CUIT'),
    }))
    // Una tabla sin NINGÚN cliente activo no es un estado real (hay miles): es una
    // recarga/ZAP del Gestión en curso. Transitorio: no subir un PDF vacío.
    if (filas.length === 0) {
      return { ok: false, transitorio: true, motivo: 'El Gestión devolvió 0 clientes (¿carga en curso?); se reintenta solo.' }
    }
    // Habilitado = sin fecha de baja (D1FEIN vacío). Con fecha = inhabilitado.
    const habilitados = filas.filter((f) => !f.fein).sort((a, b) => a.cod.localeCompare(b.cod))
    const inhabilitados = filas.length - habilitados.length

    const ahora = new Date()
    const asOf = snap.asOf ?? ahora
    const fuente = snap.fuente ?? 'vivo'
    const nombre = `Listado_Clientes_Habilitados_${fechaArchivo(ahora)}.pdf`
    const carpeta = `clientes_habilitados/${fechaCarpeta(ahora)}`
    const resumen = `${habilitados.length} clientes habilitados (y ${inhabilitados} inhabilitados), al ${fechaArchivo(asOf)} ${hhmm(asOf)}`

    return {
      ok: true,
      html: htmlClientes(habilitados, asOf, fuente),
      tamano: 'A4',
      nombre,
      carpeta,
      asOf: asOf.toISOString(),
      fuente,
      resumen,
    }
  } finally {
    try {
      fs.unlinkSync(snapPath)
    } catch {
      /* el temporal ya no está: no pasa nada */
    }
  }
}

function htmlClientes(filas: FilaCliente[], asOf: Date, fuente: 'vivo' | 'backup'): string {
  const cuerpo = filas
    .map(
      (r) =>
        `<tr><td>${escapar(r.cod)}</td><td>${escapar(r.nom)}</td><td>${escapar(r.loc)}</td>` +
        `<td>${escapar(r.tel)}</td><td>${escapar(r.cuit)}</td></tr>`,
    )
    .join('')
  const sello = `${dos(asOf.getDate())}-${dos(asOf.getMonth() + 1)}-${asOf.getFullYear()} ${hhmm(asOf)}`
  const marca = fuente === 'backup' ? 'backup' : 'base viva'

  // Chromium repite el <thead> en cada página al imprimir: el encabezado de
  // columnas sale arriba de cada hoja sin que haya que paginar a mano.
  return `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><style>
 @page { size: A4; margin: 14mm 10mm; }
 * { -webkit-print-color-adjust: exact; }
 body { font: 8px/1.35 'Courier New', monospace; color: #000; margin: 0; }
 h1 { font: 700 15px system-ui, sans-serif; text-align: center; margin: 0; }
 .sub { font: 11px system-ui, sans-serif; text-align: center; margin: 2px 0 0; }
 .meta { font: 8px system-ui, sans-serif; text-align: center; color: #666; margin: 2px 0 8px; }
 table { width: 100%; border-collapse: collapse; }
 thead th { font: 700 7px system-ui, sans-serif; text-align: left; border-bottom: 1px solid #000; padding: 2px 5px; }
 tbody td { padding: 1px 5px; white-space: nowrap; overflow: hidden; vertical-align: top; }
 tbody tr:nth-child(even) { background: #f3f3f3; }
</style></head><body>
<h1>WOOD TOOLS SRL</h1>
<div class="sub">Listado de Clientes Habilitados</div>
<div class="meta">Total: ${filas.length} clientes habilitados &nbsp;·&nbsp; Datos al ${sello} (fuente: ${marca})</div>
<table>
<thead><tr><th>Código</th><th>Razón Social</th><th>Localidad</th><th>Teléfono</th><th>CUIT</th></tr></thead>
<tbody>${cuerpo}</tbody>
</table>
</body></html>`
}

// ── Existencias (stock) ───────────────────────────────────────────────────────
//
// Replica el reporte que la oficina ya saca a mano ("EXISTENCIAS POR DEPOSITO"):
// artículos con su existencia, ordenados por código. Acá se consolida el total de
// todos los depósitos (D6ACTU, que es exactamente la suma de D6ACT0..D6ACT9) y se
// listan sólo los que tienen stock ≠ 0 —el "registro de las existencias", lo que
// hay. La unidad y el proveedor se resuelven contra GVF021 y GVF005.

interface FilaExistencia {
  cod: string
  desc: string
  desc2: string
  um: string
  prov: string
  existencia: number
}

/**
 * Copia consistente de una tabla chica de catálogo (unidades, proveedores) y la
 * vuelve un Map clave→valor. Best-effort: si no estabiliza o no alcanza el share,
 * devuelve un Map vacío (el reporte degrada a mostrar el código crudo), sin tirar
 * abajo todo el reporte —GVF006 es lo único imprescindible.
 */
async function snapshotMapa(
  archivo: string,
  prefijoTmp: string,
  claveCampo: string,
  valorCampo: string,
): Promise<Map<string, string>> {
  const mapa = new Map<string, string>()
  const origen = path.join(dirGestion(), archivo)
  const backup = dirBackup() ? path.join(dirBackup() as string, archivo) : undefined
  const snapPath = path.join(os.tmpdir(), `${prefijoTmp}-${process.pid}-${contadorSnap++}.dbf`)
  try {
    const snap = await snapshotConFallback(origen, snapPath, backup)
    if (!snap.ok) return mapa
    const t = leerTabla(snapPath)
    if (!t.tiene(claveCampo) || !t.tiene(valorCampo)) return mapa
    // Primer valor gana si un código se repite (no debería en una tabla maestra).
    return t.activos().reduce((m, i) => {
      const k = t.valor(i, claveCampo)
      if (k && !m.has(k)) m.set(k, t.valor(i, valorCampo))
      return m
    }, mapa)
  } catch {
    return mapa
  } finally {
    try {
      fs.unlinkSync(snapPath)
    } catch {
      /* el temporal ya no está */
    }
  }
}

async function armarExistencias(): Promise<ReporteArmado> {
  const origen = path.join(dirGestion(), 'GVF006.DBF')
  const backup = dirBackup() ? path.join(dirBackup() as string, 'GVF006.DBF') : undefined

  const snapPath = path.join(os.tmpdir(), `wt-gvf006-${process.pid}-${contadorSnap++}.dbf`)
  const snap = await snapshotConFallback(origen, snapPath, backup)
  if (!snap.ok) {
    return {
      ok: false,
      transitorio: true,
      motivo: 'El Gestión está cargando datos, o esta PC no lo alcanza en este momento; se reintenta solo.',
    }
  }

  try {
    const t = leerTabla(snapPath)
    // La existencia que importa es la del depósito 0001 (PAÑOL): D6ACT1.
    if (!t.tiene('D6PROD') || !t.tiene('D6ACT1') || !t.tiene('D6ACTI')) {
      return { ok: false, transitorio: false, motivo: 'La tabla de artículos del Gestión no tiene las columnas esperadas.' }
    }

    const activos = t.activos()
    // Sin NINGÚN artículo activo (hay miles) = recarga/ZAP en curso, no un estado
    // real: transitorio, que lo reintente la PC de la oficina.
    if (activos.length === 0) {
      return { ok: false, transitorio: true, motivo: 'El Gestión devolvió 0 artículos (¿carga en curso?); se reintenta solo.' }
    }

    // Unidad de medida (GVF021) y proveedor (GVF005): enriquecen, no son críticos.
    const unidades = await snapshotMapa('GVF021.DBF', 'wt-gvf021', 'D21UNME', 'D21DESC')
    const proveedores = await snapshotMapa('GVF005.DBF', 'wt-gvf005', 'D5PROV', 'D5NOMB')

    const tieneDes2 = t.tiene('D6DES2')
    const filas: FilaExistencia[] = activos
      .filter((i) => t.valor(i, 'D6ACTI') === 'S')
      // Sólo PRODUCTOS: fuera los servicios (afilado, reparación, tensionado…), que
      // en el Gestión llevan código numérico corto.
      .filter((i) => !RE_CODIGO_SERVICIO.test(t.valor(i, 'D6PROD').trim()))
      .map((i) => {
        const umCod = t.valor(i, 'D6UMVE')
        const provCod = t.valor(i, 'D6PROV')
        return {
          cod: t.valor(i, 'D6PROD'),
          desc: t.valor(i, 'D6DESC'),
          desc2: tieneDes2 ? t.valor(i, 'D6DES2') : '',
          um: unidades.get(umCod) || umCod,
          prov: proveedores.get(provCod) || '',
          // Existencia = stock en el depósito 0001 (PAÑOL), no el total consolidado.
          existencia: aNum(t.valor(i, 'D6ACT1')),
        }
      })
      // Lo que hay en PAÑOL: stock ≠ 0 (incluye negativos, que la oficina quiere ver).
      .filter((f) => f.existencia !== 0)
      .sort((a, b) => a.cod.localeCompare(b.cod))

    const ahora = new Date()
    const asOf = snap.asOf ?? ahora
    const fuente = snap.fuente ?? 'vivo'
    const nombre = `Existencias_${fechaArchivo(ahora)}.pdf`
    const carpeta = `existencias/${fechaCarpeta(ahora)}`
    const resumen = `${filas.length} productos con stock en PAÑOL (dep. 0001), al ${fechaArchivo(asOf)} ${hhmm(asOf)}`

    return {
      ok: true,
      html: htmlExistencias(filas, asOf, fuente),
      tamano: 'A4',
      nombre,
      carpeta,
      asOf: asOf.toISOString(),
      fuente,
      resumen,
    }
  } finally {
    try {
      fs.unlinkSync(snapPath)
    } catch {
      /* el temporal ya no está */
    }
  }
}

function htmlExistencias(filas: FilaExistencia[], asOf: Date, fuente: 'vivo' | 'backup'): string {
  const cuerpo = filas
    .map((r) => {
      const segunda = r.desc2 ? ` <span class="d2">${escapar(r.desc2)}</span>` : ''
      return (
        `<tr><td class="cod">${escapar(r.cod)}</td>` +
        `<td class="desc">${escapar(r.desc)}${segunda}</td>` +
        `<td>${escapar(r.um)}</td><td class="prov">${escapar(r.prov)}</td>` +
        `<td class="num">${fmtCant(r.existencia)}</td></tr>`
      )
    })
    .join('')
  const sello = `${dos(asOf.getDate())}-${dos(asOf.getMonth() + 1)}-${asOf.getFullYear()} ${hhmm(asOf)}`
  const marca = fuente === 'backup' ? 'backup' : 'base viva'

  return `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><style>
 @page { size: A4; margin: 14mm 10mm; }
 * { -webkit-print-color-adjust: exact; }
 body { font: 8px/1.35 'Courier New', monospace; color: #000; margin: 0; }
 h1 { font: 700 15px system-ui, sans-serif; text-align: center; margin: 0; }
 .sub { font: 11px system-ui, sans-serif; text-align: center; margin: 2px 0 0; }
 .meta { font: 8px system-ui, sans-serif; text-align: center; color: #666; margin: 2px 0 8px; }
 table { width: 100%; border-collapse: collapse; table-layout: fixed; }
 thead th { font: 700 7px system-ui, sans-serif; text-align: left; border-bottom: 1px solid #000; padding: 2px 5px; }
 thead th.num { text-align: right; }
 tbody td { padding: 1px 5px; vertical-align: top; overflow: hidden; }
 tbody td.cod, tbody td.num { white-space: nowrap; }
 tbody td.num { text-align: right; }
 tbody td.desc .d2 { color: #555; }
 tbody td.prov { white-space: nowrap; text-overflow: ellipsis; }
 tbody tr:nth-child(even) { background: #f3f3f3; }
 tfoot td { font: 700 8px system-ui, sans-serif; border-top: 1px solid #000; padding: 3px 5px; }
</style></head><body>
<h1>WOOD TOOLS SRL</h1>
<div class="sub">Existencias de stock — Depósito PAÑOL (0001)</div>
<div class="meta">${filas.length} productos con stock en PAÑOL &nbsp;·&nbsp; Datos al ${sello} (fuente: ${marca})</div>
<table>
<colgroup><col style="width:14%"><col style="width:46%"><col style="width:9%"><col style="width:21%"><col style="width:10%"></colgroup>
<thead><tr><th>Código</th><th>Descripción</th><th>U.M.</th><th>Proveedor</th><th class="num">Existencia</th></tr></thead>
<tbody>${cuerpo}</tbody>
<tfoot><tr><td colspan="5">Total: ${filas.length} renglones</td></tr></tfoot>
</table>
</body></html>`
}
