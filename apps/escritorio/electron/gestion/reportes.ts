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
  if (reporte === 'clientes_habilitados') return armarClientesHabilitados(p)
  if (reporte === 'existencias') return armarExistencias()
  return { ok: false, transitorio: false, motivo: `Reporte desconocido: ${reporte || '(vacío)'}` }
}

/** Una dirección de envío del cliente (de la tabla `direcciones` de la app). */
interface Envio {
  texto: string
  principal: boolean
}

interface FilaCliente {
  cod: string
  nom: string
  dirFiscal: string
  loc: string
  zona: string
  /** La zona no salió por código sino estimada por la localidad (se marca distinto). */
  zonaEstim: boolean
  tel: string
  cuit: string
  vendedor: string
  /** Direcciones de envío (tabla `direcciones` de la app). Vacío = no tiene. */
  envios: Envio[]
}

// Código del Gestión (D1CLIE) → código de la app: la app lo guarda SIN ceros a la
// izquierda, así matchea los mapas de la app. /^0+/ matchea sólo los ceros iniciales:
// "00000011702" → "11702"; "11702" no tiene match (queda igual). El `|| '0'` cubre
// el borde de un código todo ceros. Tester: https://regex101.com/?regex=%5E0%2B&flags=g
const sinCeros = (c: string): string => c.replace(/^0+/, '') || '0'
const normLoc = (s: string): string => s.trim().toUpperCase()

/**
 * La zona NO vive en el Gestión: sale de la base de la app, que el renderer trae y
 * pasa en `parametros` (ver ReportesGestion.tsx → RPC `reporte_datos_clientes`):
 *   - `zonasPorCodigo`: código-sin-ceros → zona (la de la ficha del cliente).
 *   - `zonasPorLocalidad`: LOCALIDAD → zona dominante, para estimar la de los pocos
 *     clientes sin zona propia ("en todo caso que consulte por la dirección").
 * Devuelve el resolvedor; `estim` marca cuando salió por localidad, no por código.
 */
function armarZona(p: Record<string, unknown>): (cod: string, loc: string) => { zona: string; estim: boolean } {
  const porCodigo = (p.zonasPorCodigo && typeof p.zonasPorCodigo === 'object' ? p.zonasPorCodigo : {}) as Record<string, unknown>
  const porLocalidad = (p.zonasPorLocalidad && typeof p.zonasPorLocalidad === 'object' ? p.zonasPorLocalidad : {}) as Record<string, unknown>
  return (cod, loc) => {
    const directa = porCodigo[sinCeros(cod)]
    if (typeof directa === 'string' && directa) return { zona: directa, estim: false }
    const estimada = porLocalidad[normLoc(loc)]
    if (typeof estimada === 'string' && estimada) return { zona: estimada, estim: true }
    return { zona: '', estim: false }
  }
}

/**
 * Direcciones de envío del cliente. NO están en el Gestión: salen de la tabla
 * `direcciones` de la app (lugares de entrega curados y geocodificados), que el
 * renderer trae por `parametros.direccionesPorCodigo` (código-sin-ceros → lista de
 * `{ d: formateada, t: etiqueta, p: principal }`, con la principal primero).
 */
function armarEnvios(p: Record<string, unknown>): (cod: string) => Envio[] {
  const mapa = (p.direccionesPorCodigo && typeof p.direccionesPorCodigo === 'object' ? p.direccionesPorCodigo : {}) as Record<string, unknown>
  return (cod) => {
    const lista = mapa[sinCeros(cod)]
    if (!Array.isArray(lista)) return []
    return lista
      .map((x) => x as { d?: unknown; t?: unknown; p?: unknown })
      .map((o) => {
        const dir = typeof o.d === 'string' ? o.d : ''
        const etiqueta = typeof o.t === 'string' ? o.t : ''
        // "Principal" es redundante (ya se resalta); para el resto se muestra la etiqueta.
        const prefijo = etiqueta && etiqueta.toLowerCase() !== 'principal' ? etiqueta + ': ' : ''
        return { texto: prefijo + dir, principal: o.p === true }
      })
      .filter((e) => e.texto.length > 0)
  }
}

async function armarClientesHabilitados(p: Record<string, unknown>): Promise<ReporteArmado> {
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

    const activos = t.activos()
    // Una tabla sin NINGÚN cliente activo no es un estado real (hay miles): es una
    // recarga/ZAP del Gestión en curso. Transitorio: no subir un PDF vacío.
    if (activos.length === 0) {
      return { ok: false, transitorio: true, motivo: 'El Gestión devolvió 0 clientes (¿carga en curso?); se reintenta solo.' }
    }

    // Enriquecimiento (no crítico): nombre del vendedor (GVF002). La zona y las
    // direcciones de envío vienen de la base de la app, por `parametros`.
    const vendedores = await snapshotMapa('GVF002.DBF', 'wt-gvf002', 'D2CODI', 'D2NOMB')
    const zonaDe = armarZona(p)
    const envioDe = armarEnvios(p)
    const tieneDir1 = t.tiene('D1DIR1')
    const tieneVend = t.tiene('D1VEND')

    // Habilitado = sin fecha de baja (D1FEIN vacío). Con fecha = inhabilitado.
    const habilitados: FilaCliente[] = activos
      .filter((i) => !t.valor(i, 'D1FEIN'))
      .map((i) => {
        const cod = t.valor(i, 'D1CLIE')
        const loc = t.valor(i, 'D1LOCA')
        const z = zonaDe(cod, loc)
        // D1VEND "000" = WOOD TOOLS SRL (cuenta de la casa): no es un vendedor asignado.
        const vendCod = tieneVend ? t.valor(i, 'D1VEND') : ''
        return {
          cod,
          nom: t.valor(i, 'D1NOMB'),
          dirFiscal: tieneDir1 ? t.valor(i, 'D1DIR1') : '',
          loc,
          zona: z.zona,
          zonaEstim: z.estim,
          tel: t.valor(i, 'D1TELE'),
          cuit: t.valor(i, 'D1CUIT'),
          vendedor: vendCod && vendCod !== '000' ? vendedores.get(vendCod) ?? '' : '',
          envios: envioDe(cod),
        }
      })
      .sort((a, b) => a.cod.localeCompare(b.cod))
    const inhabilitados = activos.length - habilitados.length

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

// Celda de zona: vacía si no hay; la estimada por localidad va en gris/itálica.
function celdaZona(zona: string, estim: boolean): string {
  if (!zona) return ''
  const texto = escapar(zona)
  return estim ? `<span class="zest">${texto}</span>` : texto
}

function htmlClientes(filas: FilaCliente[], asOf: Date, fuente: 'vivo' | 'backup'): string {
  const COLS = 8
  const estimadas = filas.filter((f) => f.zonaEstim).length
  const conEnvio = filas.filter((f) => f.envios.length > 0).length

  const cuerpo = filas
    .map((r) => {
      const zonaCell = celdaZona(r.zona, r.zonaEstim)
      const fila =
        `<tr>` +
        `<td class="cod">${escapar(r.cod)}</td>` +
        `<td>${escapar(r.nom)}</td>` +
        `<td>${escapar(r.dirFiscal)}</td>` +
        `<td>${escapar(r.loc)}</td>` +
        `<td class="zona">${zonaCell}</td>` +
        `<td class="tel">${escapar(r.tel)}</td>` +
        `<td class="cuit">${escapar(r.cuit)}</td>` +
        `<td>${escapar(r.vendedor)}</td>` +
        `</tr>`
      // Las direcciones de envío van en un renglón aparte a lo ancho, sólo cuando el
      // cliente tiene. El primer <td> vacío deja la sangría bajo la razón social; la
      // principal se resalta.
      const envioRow = r.envios.length
        ? `<tr class="ent"><td></td><td colspan="${COLS - 1}">` +
          `<span class="etq">Envío:</span> ` +
          r.envios
            .map((e) => `<span class="dir${e.principal ? ' pr' : ''}">${escapar(e.texto)}</span>`)
            .join('<span class="sep"> · </span>') +
          `</td></tr>`
        : ''
      return `<tbody class="cli">${fila}${envioRow}</tbody>`
    })
    .join('')

  const sello = `${dos(asOf.getDate())}-${dos(asOf.getMonth() + 1)}-${asOf.getFullYear()} ${hhmm(asOf)}`
  const marca = fuente === 'backup' ? 'backup' : 'base viva'
  const notaZona =
    estimadas > 0
      ? ` &nbsp;·&nbsp; <span class="zest">zona en gris</span> = estimada por la localidad (${estimadas})`
      : ''

  // Chromium repite el <thead> en cada página al imprimir. Un <tbody class="cli">
  // por cliente, con `break-inside: avoid`, mantiene su fila de datos y el renglón
  // de entrega juntos en la misma hoja —el default `break-inside: auto` los
  // separaría, dejando el "Envío:" huérfano arriba de la página siguiente— y
  // permite rayar por cliente.
  return `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><style>
 @page { size: A4 landscape; margin: 10mm 8mm; }
 * { -webkit-print-color-adjust: exact; }
 body { font: 8px/1.3 'Courier New', monospace; color: #000; margin: 0; }
 h1 { font: 700 15px system-ui, sans-serif; text-align: center; margin: 0; }
 .sub { font: 11px system-ui, sans-serif; text-align: center; margin: 2px 0 0; }
 .meta { font: 8px system-ui, sans-serif; text-align: center; color: #666; margin: 2px 0 8px; }
 table { width: 100%; border-collapse: collapse; table-layout: fixed; }
 col.cod { width: 6%; } col.nom { width: 20%; } col.fis { width: 21%; } col.loc { width: 12%; }
 col.zona { width: 5%; } col.tel { width: 10%; } col.cuit { width: 11%; } col.ven { width: 15%; }
 thead th { font: 700 7px system-ui, sans-serif; text-align: left; border-bottom: 1px solid #000; padding: 2px 5px; }
 tbody.cli { break-inside: avoid; }
 tbody.cli td { padding: 1px 5px; vertical-align: top; overflow: hidden; overflow-wrap: anywhere; }
 tbody.cli td.cod, tbody.cli td.zona, tbody.cli td.tel, tbody.cli td.cuit { white-space: nowrap; }
 tbody.cli:nth-of-type(even) td { background: #f3f3f3; }
 .zest { color: #999; font-style: italic; }
 tr.ent td { padding: 0 5px 2px 5px; font: 7px/1.25 system-ui, sans-serif; color: #444; white-space: normal; }
 tr.ent .etq { font-weight: 700; color: #222; }
 tr.ent .dir.pr { font-weight: 700; color: #000; }
 tr.ent .sep { color: #aaa; }
</style></head><body>
<h1>WOOD TOOLS SRL</h1>
<div class="sub">Listado de Clientes Habilitados</div>
<div class="meta">Total: ${filas.length} habilitados &nbsp;·&nbsp; ${conEnvio} con dirección de envío &nbsp;·&nbsp; Datos al ${sello} (fuente: ${marca})${notaZona}</div>
<table>
<colgroup><col class="cod"><col class="nom"><col class="fis"><col class="loc"><col class="zona"><col class="tel"><col class="cuit"><col class="ven"></colgroup>
<thead><tr><th>Código</th><th>Razón Social</th><th>Dirección fiscal</th><th>Localidad</th><th>Zona</th><th>Teléfono</th><th>CUIT</th><th>Vendedor</th></tr></thead>
${cuerpo}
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
