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
 * Avisa a quien autoriza retiros (hoy Ariel, #12) que un vendedor marcó una nota
 * como "se retira el día de hoy" y espera su firma.
 *
 * A diferencia de `enviar-push` —que la dispara la oficina para avisarle a un
 * vendedor—, ésta la dispara el VENDEDOR. Por eso no mira el rol del que llama:
 * sólo pushea a los teléfonos de los perfiles con `aprueba_retiros = true`, así
 * que un vendedor no puede usarla para molestar a nadie más.
 *
 * El cuerpo del aviso se arma ACÁ con el token de servicio, leyendo las notas de
 * ese retiro: el vendedor manda sólo el `retiroId`, no el texto, así no hay forma
 * de falsear de quién es ni cuánto es. Si no hay notas de ese retiro a nombre del
 * que llama, no se manda nada (nadie puede pedir aprobación de notas ajenas).
 */

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send'

function pesos(total: number): string {
  // Entero, con punto de miles: "$ 120.000". El comprobante lleva el detalle.
  return '$ ' + Math.round(total).toLocaleString('es-AR')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  try {
    const admin = createClient(URL_SUPABASE, claveSecreta(), {
      auth: { persistSession: false },
    })

    const llamador = await autenticar(req, admin as never)

    const { retiroId } = await req.json()
    if (!retiroId) throw new RespuestaError('Falta el retiro', 400)

    // Las notas de ese retiro, SÓLO si son del que llama. Con el token de
    // servicio (salta la RLS), pero el filtro por vendedor_id garantiza que nadie
    // pida aprobación de notas que no son suyas.
    const { data: notas } = await admin
      .from('notas_pedido')
      .select('cliente_nombre, total, aprobacion, vendedor:perfiles!notas_pedido_vendedor_id_fkey(nombre_completo)')
      .eq('retiro_id', retiroId)
      .eq('vendedor_id', llamador.id)

    const filas = (notas ?? []) as Array<{
      cliente_nombre: string | null
      total: number | null
      aprobacion: string | null
      vendedor: { nombre_completo: string | null } | null
    }>

    if (filas.length === 0) {
      throw new RespuestaError('No hay notas tuyas en ese retiro', 404)
    }

    const vendedor = filas[0].vendedor?.nombre_completo?.trim() || 'Un vendedor'
    const cliente = filas[0].cliente_nombre?.trim() || 'Cliente'
    const total = filas.reduce((s, f) => s + (Number(f.total) || 0), 0)

    // Los teléfonos de los que autorizan retiros.
    const { data: aprobadores } = await admin
      .from('perfiles')
      .select('id')
      .eq('aprueba_retiros', true)

    const ids = (aprobadores ?? []).map((a: { id: string }) => a.id)
    if (ids.length === 0) {
      return responder({ enviados: 0, motivo: 'no hay quién autorice retiros' })
    }

    const { data: disp } = await admin
      .from('dispositivos')
      .select('push_token')
      .in('perfil_id', ids)
      .eq('autorizado', true)
      .not('push_token', 'is', null)

    const tokens = [
      ...new Set(
        (disp ?? [])
          .map((d: { push_token: string | null }) => d.push_token)
          .filter((t): t is string => !!t),
      ),
    ]

    if (tokens.length === 0) {
      // El que autoriza no tiene token (no dio permiso de notificaciones). No es
      // un error: el vendedor igual ve su nota "esperando aprobación", y Ariel la
      // encuentra en el panel / la lista de pendientes aunque no le haya sonado.
      return responder({ enviados: 0, motivo: 'el que autoriza no tiene token de push' })
    }

    const cuerpo = total > 0 ? `${cliente} · ${pesos(total)}` : cliente
    const mensajes = tokens.map((to) => ({
      to,
      sound: 'default',
      title: `${vendedor} pide autorizar un retiro`,
      body: cuerpo,
      data: { tipo: 'aprobacion_retiro', retiroId },
      channelId: 'recorrido',
      priority: 'high',
    }))

    const r = await fetch(EXPO_PUSH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(mensajes),
    })
    const resultado = await r.json().catch(() => null)

    if (!r.ok) {
      console.error('[pedir-aprobacion-retiro] Expo respondió', r.status, resultado)
      throw new RespuestaError('No se pudo mandar el aviso', 502)
    }

    return responder({ enviados: tokens.length, resultado })
  } catch (e) {
    return manejarError(e)
  }
})
