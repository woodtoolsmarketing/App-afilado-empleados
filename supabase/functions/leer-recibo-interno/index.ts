import { createClient } from 'jsr:@supabase/supabase-js@2'

import {
  autenticar,
  claveSecreta,
  cors,
  manejarError,
  responder,
  RespuestaError,
  URL_SUPABASE,
} from '../_compartido/comun.ts'

/**
 * Lee un RECIBO INTERNO (PDF) y saca número, vendedor y descripción.
 *
 * El panel manda el PDF del recibo interno ya codificado en base64 y recibe
 * `{ numero, vendedor, descripcion }` para precargar el formulario de carga. Así
 * el pañol no tipea a mano el número ni copia el detalle de cada recibo.
 *
 * Por qué Gemini y no un lector de PDF común: los recibos vienen ESCANEADOS
 * (imagen, sin texto adentro), así que `pdf.js` no saca nada. Gemini 2.5 Flash
 * lee el PDF por visión —aunque sea una foto— y devuelve los campos ya separados.
 * Se reusa el mismo patrón y la misma clave de `transcribir-audio`
 * (`generateContent` + `inlineData` + `responseSchema`); la clave vive sólo acá.
 *
 * Gateado por rol: sólo las cuentas que cargan recibos (admin / administración /
 * pañol = `puede_gestionar_stock`) pueden pedir la lectura. La creación del
 * recibo en sí la sigue gatenado el RPC `crear_recibo_interno`; esto es sólo para
 * no dejar que cualquier cuenta autenticada queme llamadas a Gemini.
 */

const MODELO = Deno.env.get('GEMINI_MODELO') ?? 'gemini-2.5-flash'
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`

/** Roles que cargan recibos (espejo de `puede_gestionar_stock`). */
const ROLES_RECIBOS = new Set(['admin', 'administracion', 'panol'])

/** Formatos que Gemini acepta por `inlineData` para esto: PDF o una foto. */
const MIME_PERMITIDOS = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

/** Tope defensivo: ~15 MB de base64 ≈ 11 MB de PDF. Un recibo pesa menos de 1 MB. */
const MAX_BASE64 = 15_000_000

/**
 * Un recibo puede tardar más que una transcripción (visión sobre un escaneo),
 * así que 40 s por intento y un reintento ante un 503/timeout transitorio.
 */
const TIMEOUT_MS = 40_000
const REINTENTOS = 1
const TRANSITORIOS = new Set([429, 500, 502, 503, 504])

function construirInstruccion(vendedores: string[]): string {
  const lista = vendedores.length
    ? vendedores.map((v) => `"${v}"`).join(', ')
    : '(no se pasó lista)'
  return `Sos un lector de RECIBOS INTERNOS (RI) de WoodTools S.R.L., una empresa de herramientas de carpintería en Argentina. Te paso UN recibo interno (PDF, casi siempre escaneado o una foto). Devolvés ÚNICAMENTE un JSON con tres campos: numero, vendedor, descripcion.

Cómo leer un recibo interno:
- Arriba suele decir "RI DEPOSITO" (u otro "RI ...") y al lado un número con guion, por ejemplo "0000-00031441". Ese es el NUMERO. Devolvelo TAL CUAL está impreso (con los ceros y el guion). Si el mismo número aparece arriba y abajo, devolvelo una sola vez.
- Cerca del pie suele haber una nota escrita tipo "r.i nuevo sebastian" o "r.i <nombre>": ese nombre es el VENDEDOR. Devolvé SOLO el nombre, sin "r.i" ni "nuevo". Si el nombre coincide (ignorando mayúsculas y tildes) con uno de esta lista, devolvelo EXACTAMENTE como figura en la lista: ${lista}. Si no coincide con ninguno, devolvé el nombre tal como lo leíste. Si no hay ninguna nota de vendedor, devolvé "".
- La DESCRIPCION es TODO el resto de la información útil: los renglones de producto (código, descripción con medidas, cantidad, precio, total), la condición de pago (por ejemplo "CHEQ.15 DIAS CONTRAENTREGA"), la fecha del recibo y el total. Armá un texto claro y corto, en líneas, que sirva para identificar el recibo.

Reglas estrictas:
- No traduzcas, no inventes ni completes datos que no estén. Si un dato no aparece, dejalo afuera (no escribas "no especificado").
- "numero" y "vendedor" son strings; "descripcion" es un string (puede tener saltos de línea).
- Si el PDF no es un recibo o no se entiende, devolvé numero "", vendedor "" y en descripcion una línea corta diciendo qué viste.`
}

/** Lo que devuelve Gemini una vez leído el cuerpo entero (bajo el mismo timeout). */
interface RespuestaGemini {
  status: number
  ok: boolean
  texto: string
}

/**
 * Pide la lectura a Gemini con timeout por intento y un reintento transitorio.
 *
 * El cuerpo se lee ENTERO (`r.text()`) todavía adentro del `try`, con el abort
 * activo: si se leyera afuera —después del `clearTimeout` del `finally`— un
 * cuerpo que se cuelga a mitad no lo cortaría nadie, y los 40 s no acotarían el
 * tiempo real (quedaría colgado hasta el tope de la plataforma). Devuelve el
 * texto crudo; el que llama lo parsea.
 */
async function pedirLectura(clave: string, cuerpo: string): Promise<RespuestaGemini> {
  for (let intento = 0; ; intento += 1) {
    const control = new AbortController()
    const corte = setTimeout(() => control.abort(), TIMEOUT_MS)
    try {
      const r = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 'x-goog-api-key': clave, 'Content-Type': 'application/json' },
        body: cuerpo,
        signal: control.signal,
      })
      if (TRANSITORIOS.has(r.status) && intento < REINTENTOS) {
        await r.text().catch(() => undefined)
        await new Promise((res) => setTimeout(res, 1_000 * (intento + 1)))
        continue
      }
      const texto = await r.text()
      return { status: r.status, ok: r.ok, texto }
    } catch (e) {
      if (intento < REINTENTOS) {
        await new Promise((res) => setTimeout(res, 1_000 * (intento + 1)))
        continue
      }
      throw e
    } finally {
      clearTimeout(corte)
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  try {
    const admin = createClient(URL_SUPABASE, claveSecreta(), {
      auth: { persistSession: false },
    })

    // Autenticar SIEMPRE primero (antes de mirar la config o gastar Gemini).
    const llamador = await autenticar(req, admin as never)
    if (!ROLES_RECIBOS.has(llamador.rol)) {
      throw new RespuestaError('No tenés permiso para leer recibos internos', 403)
    }

    const clave = Deno.env.get('GEMINI_API_KEY')
    if (!clave) throw new RespuestaError('Falta configurar GEMINI_API_KEY', 500)

    // Un cuerpo vacío o cortado (p. ej. se cae la red subiendo el base64) es un
    // error DEL PEDIDO, no del servidor: 400, no el 500 de `manejarError`.
    let peticion: { pdfBase64?: unknown; mimeType?: unknown; vendedores?: unknown }
    try {
      peticion = await req.json()
    } catch {
      throw new RespuestaError('No pudimos leer el pedido. Reintentá la importación.', 400)
    }
    const pdfBase64 = peticion?.pdfBase64
    const mimeType = typeof peticion?.mimeType === 'string' ? peticion.mimeType : 'application/pdf'
    const vendedores = peticion?.vendedores

    if (!pdfBase64 || typeof pdfBase64 !== 'string') {
      throw new RespuestaError('Falta el PDF del recibo', 400)
    }
    if (pdfBase64.length > MAX_BASE64) {
      throw new RespuestaError('El PDF es demasiado grande.', 413)
    }
    if (!MIME_PERMITIDOS.has(mimeType)) {
      throw new RespuestaError(`Formato no soportado: ${mimeType}`, 415)
    }

    const listaVendedores: string[] = Array.isArray(vendedores)
      ? vendedores.filter((v): v is string => typeof v === 'string')
      : []

    const cuerpo = JSON.stringify({
      systemInstruction: { parts: [{ text: construirInstruccion(listaVendedores) }] },
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'Leé este recibo interno y devolvé numero, vendedor y descripcion.' },
            { inlineData: { mimeType, data: pdfBase64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          properties: {
            numero: { type: 'string' },
            vendedor: { type: 'string' },
            descripcion: { type: 'string' },
          },
          required: ['numero', 'vendedor', 'descripcion'],
        },
        // Sin `thinkingConfig`: se deja el razonamiento por defecto del modelo.
        // Leer un escaneo y separar los campos se beneficia de algo de visión,
        // y el volumen es bajo (importación manual), así que no se recorta como
        // en la transcripción.
      },
    })

    let respuesta: RespuestaGemini
    try {
      respuesta = await pedirLectura(clave, cuerpo)
    } catch (e) {
      console.error('[leer-recibo-interno] Gemini no respondió a tiempo', e)
      throw new RespuestaError('No pudimos leer el recibo. Cargalo a mano.', 502)
    }

    if (!respuesta.ok) {
      console.error('[leer-recibo-interno] Gemini respondió', respuesta.status, respuesta.texto)
      throw new RespuestaError('No pudimos leer el recibo. Cargalo a mano.', 502)
    }

    let datos: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
    try {
      datos = JSON.parse(respuesta.texto)
    } catch {
      // Gemini contestó 200 pero con un cuerpo que no es JSON (o vacío): se trata
      // como "no se pudo leer" (502), no como un 500 sin control.
      console.error('[leer-recibo-interno] Gemini devolvió un cuerpo no-JSON')
      throw new RespuestaError('No pudimos leer el recibo. Cargalo a mano.', 502)
    }

    const crudo: string = (datos?.candidates?.[0]?.content?.parts ?? [])
      .map((p: { text?: string }) => p.text ?? '')
      .join('')

    let numero = ''
    let vendedor = ''
    let descripcion = ''
    try {
      const parseada = JSON.parse(crudo)
      numero = typeof parseada?.numero === 'string' ? parseada.numero.trim() : ''
      vendedor = typeof parseada?.vendedor === 'string' ? parseada.vendedor.trim() : ''
      descripcion = typeof parseada?.descripcion === 'string' ? parseada.descripcion.trim() : ''
    } catch {
      // Gemini devolvió algo que no es el JSON pedido: lo mandamos como descripción
      // para que el pañol vea qué pasó y complete a mano.
      descripcion = crudo.trim()
    }

    return responder({ numero, vendedor, descripcion })
  } catch (e) {
    return manejarError(e)
  }
})
