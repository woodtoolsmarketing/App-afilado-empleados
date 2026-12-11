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
 * Transcripción del dictado de observaciones (el micrófono del formulario).
 *
 * La clave de Gemini vive únicamente acá: el teléfono manda el audio ya
 * codificado en base64 y recibe el texto. Así la clave nunca viaja en el APK,
 * donde sería trivial de extraer (Hermes no ofusca strings).
 *
 * Notas de implementación:
 *  · Se usa `generateContent` (`/v1beta/models/<modelo>:generateContent`), la
 *    API estable de Gemini. OJO: una versión anterior apuntaba a un supuesto
 *    `/v1beta/interactions` con el modelo `gemini-3.5-flash-lite`; ese endpoint
 *    NO responde (la request se cuelga hasta el timeout), así que la
 *    transcripción nunca funcionó. `generateContent` + `gemini-2.5-flash`
 *    contesta en ~3-4 s y transcribe bien (audio por `inlineData`).
 *  · La respuesta viene en `candidates[0].content.parts[].text`.
 *  · `thinkingConfig.thinkingBudget: 0` — transcribir no necesita razonamiento,
 *    y el "thinking" de 2.5 se cobra y agrega latencia.
 *  · `responseMimeType: application/json` + `responseSchema` — fuerza a que
 *    devuelva `{ transcripcion }` y no texto suelto.
 */

const MODELO = Deno.env.get('GEMINI_MODELO') ?? 'gemini-2.5-flash'
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`

const INSTRUCCION = `Sos un motor de transcripción para una empresa de herramientas de carpintería en Argentina.
Devolvés ÚNICAMENTE la transcripción literal del audio, en español rioplatense (voseo: vos, tenés, querés, decime).
Reglas estrictas:
- No traduzcas, no resumas, no corrijas la gramática.
- No agregues comillas, ni prefijos como "Transcripción:", ni comentarios, ni descripciones del ruido de fondo.
- Respetá la puntuación natural y los nombres propios.
- Vocabulario del rubro que puede aparecer: afilado, sierra, disco, fresa, cuchilla, widia, pastilla, cinta, plaqueta, machimbre, melamina, MDF, tupí, escuadradora.
- Si el audio está vacío, en silencio o es ininteligible, devolvé exactamente: [inaudible]`

/** Formatos que la documentación de Gemini lista explícitamente. */
const MIME_PERMITIDOS = new Set([
  'audio/wav',
  'audio/mp3',
  'audio/aiff',
  'audio/aac',
  'audio/ogg',
  'audio/flac',
  // No figura en la lista del Gemini API pero sí en la de Firebase AI Logic,
  // que usa el mismo backend. Es lo que produce expo-av (m4a/AAC) en Android/iOS.
  'audio/mp4',
])

/** Tope defensivo: ~7 MB de base64 ≈ 5 MB de audio, muy por encima de 60 s. */
const MAX_BASE64 = 7_000_000

/**
 * Gemini a veces devuelve 503 "high demand" (transitorio) o tarda de más. Con
 * `generateContent` + `gemini-2.5-flash` una transcripción normal contesta en
 * ~3-5 s, así que 25 s por intento es holgado; y ante un 503/timeout puntual
 * reintentamos una vez (el propio mensaje de Gemini dice que "spikes in demand
 * are usually temporary"). El tope existe para no dejar el ENVIAR colgado si
 * Gemini no contesta.
 */
const TIMEOUT_MS = 25_000
const REINTENTOS = 1
const TRANSITORIOS = new Set([429, 500, 502, 503, 504])

/** Lo que devuelve Gemini una vez leído el cuerpo entero (bajo el mismo timeout). */
interface RespuestaGemini {
  status: number
  ok: boolean
  texto: string
}

/**
 * Pide la transcripción a Gemini con timeout por intento y un reintento ante
 * errores transitorios (503/429/… o corte por timeout).
 *
 * El cuerpo se lee ENTERO (`r.text()`) todavía adentro del `try`, con el abort
 * activo: si se leyera afuera —después del `clearTimeout` del `finally`— un
 * cuerpo que se cuelga a mitad (Gemini manda las cabeceras y después se traba)
 * no lo cortaría nadie, y los 25 s no acotarían el tiempo real (quedaría colgado
 * hasta el tope de la plataforma, y el vendedor viendo el spinner). Devuelve el
 * texto crudo aunque no sea ok, para que el handler lo reporte como siempre.
 */
async function pedirTranscripcion(clave: string, cuerpo: string): Promise<RespuestaGemini> {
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
        await r.text().catch(() => undefined) // liberar el cuerpo antes de reintentar
        await new Promise((res) => setTimeout(res, 1_000 * (intento + 1)))
        continue
      }
      const texto = await r.text()
      return { status: r.status, ok: r.ok, texto }
    } catch (e) {
      // Abort por timeout, o error de red: reintentar si quedan intentos.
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

    // Autenticar SIEMPRE primero. Chequear la configuración antes le contaría
    // a cualquiera que tenga la clave publicable qué secretos están cargados.
    await autenticar(req, admin as never)

    const clave = Deno.env.get('GEMINI_API_KEY')
    if (!clave) throw new RespuestaError('Falta configurar GEMINI_API_KEY', 500)

    const { audioBase64, mimeType = 'audio/mp4' } = await req.json()

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      throw new RespuestaError('Falta el audio', 400)
    }
    if (audioBase64.length > MAX_BASE64) {
      throw new RespuestaError('El audio es demasiado largo. Grabá menos de un minuto.', 413)
    }
    if (!MIME_PERMITIDOS.has(mimeType)) {
      throw new RespuestaError(`Formato de audio no soportado: ${mimeType}`, 415)
    }

    const cuerpo = JSON.stringify({
      systemInstruction: { parts: [{ text: INSTRUCCION }] },
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'Transcribí este audio.' },
            { inlineData: { mimeType, data: audioBase64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          properties: { transcripcion: { type: 'string' } },
          required: ['transcripcion'],
        },
        thinkingConfig: { thinkingBudget: 0 },
      },
    })

    let respuesta: RespuestaGemini
    try {
      respuesta = await pedirTranscripcion(clave, cuerpo)
    } catch (e) {
      console.error('[transcribir-audio] Gemini no respondió a tiempo', e)
      throw new RespuestaError('No pudimos transcribir el audio. Escribí la observación a mano.', 502)
    }

    if (!respuesta.ok) {
      console.error('[transcribir-audio] Gemini respondió', respuesta.status, respuesta.texto)
      throw new RespuestaError('No pudimos transcribir el audio. Escribí la observación a mano.', 502)
    }

    // El cuerpo ya se leyó dentro de pedirTranscripcion, con el timeout armado.
    // Un 200 con cuerpo no-JSON (raro) se degrada a "no se entendió" (abajo) en vez
    // de tirar un 500: la transcripción es best-effort y el vendedor puede escribir.
    let datos: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> } | null = null
    try {
      datos = JSON.parse(respuesta.texto)
    } catch {
      // cae a crudo vacío → aviso de "no se entendió"
    }

    // generateContent: el texto está en candidates[0].content.parts[].text.
    const crudo: string = (datos?.candidates?.[0]?.content?.parts ?? [])
      .map((p: { text?: string }) => p.text ?? '')
      .join('')

    let transcripcion = crudo.trim()
    try {
      const parseada = JSON.parse(crudo)
      if (typeof parseada?.transcripcion === 'string') transcripcion = parseada.transcripcion.trim()
    } catch {
      // El modelo devolvió texto plano en vez del JSON: nos sirve igual.
    }

    if (!transcripcion || transcripcion === '[inaudible]') {
      return responder({
        transcripcion: '',
        aviso: 'No se entendió el audio. Probá grabar de nuevo o escribí la observación.',
      })
    }

    return responder({ transcripcion })
  } catch (e) {
    return manejarError(e)
  }
})
