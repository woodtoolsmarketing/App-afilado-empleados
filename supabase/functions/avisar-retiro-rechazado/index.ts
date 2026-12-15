import { createClient } from 'jsr:@supabase/supabase-js@2'

/**
 * Avisa al VENDEDOR que le rechazaron un retiro ("se retira el día de hoy"), para
 * que lo vea aunque no tenga la app abierta y pueda corregirlo y volver a pedir
 * autorización (o eliminarlo).
 *
 * Es el espejo de `pedir-aprobacion-retiro`: aquélla la dispara el vendedor para
 * avisarle a quien autoriza; ésta la dispara QUIEN AUTORIZA (o la oficina) para
 * avisarle al vendedor. El cuerpo se arma acá con el token de servicio leyendo
 * las notas rechazadas de ese retiro, así el que llama manda sólo el `retiroId`.
 *
 * Gatea por `aprueba_retiros` (o rol de oficina): el rechazo en sí ya lo gatea la
 * RPC `rechazar_retiro`; esto evita que un tercero use la función para molestar a
 * un vendedor. Si en ese retiro no hay nada rechazado, no manda nada.
 */

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send'
const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-aplicacion',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function claveSecreta(): string {
  const nueva = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (nueva) {
    try {
      const parseada = JSON.parse(nueva)
      if (Array.isArray(parseada)) return parseada[0]
      if (typeof parseada === 'object' && parseada !== null) return Object.values(parseada)[0] as string
    } catch {
      return nueva
    }
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!legacy) throw new Error('Falta SUPABASE_SECRET_KEYS en el entorno de la función')
  return legacy
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (cuerpo: unknown, estado = 200) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...cors, 'Content-Type': 'application/json' } })

  try {
    const admin = createClient(URL_SUPABASE, claveSecreta(), { auth: { persistSession: false } })

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!token) return json({ error: 'Falta el token de sesión' }, 401)
    const { data: auth, error: errAuth } = await admin.auth.getUser(token)
    if (errAuth || !auth?.user) return json({ error: 'Sesión inválida' }, 401)

    const { data: perfil } = await admin
      .from('perfiles')
      .select('rol, estado, aprueba_retiros')
      .eq('id', auth.user.id)
      .maybeSingle()
    if (!perfil || perfil.estado !== 'aprobado') return json({ error: 'Cuenta no habilitada' }, 403)
    const esOficina = perfil.rol === 'admin' || perfil.rol === 'administracion'
    if (!perfil.aprueba_retiros && !esOficina) return json({ error: 'No tenés permiso para avisar rechazos' }, 403)

    const { retiroId } = await req.json()
    if (!retiroId) return json({ error: 'Falta el retiro' }, 400)

    const { data: notas } = await admin
      .from('notas_pedido')
      .select('vendedor_id, cliente_nombre, aprobacion_motivo')
      .eq('retiro_id', retiroId)
      .eq('aprobacion', 'rechazada')
    const filas = (notas ?? []) as Array<{ vendedor_id: string | null; cliente_nombre: string | null; aprobacion_motivo: string | null }>
    if (filas.length === 0) return json({ enviados: 0, motivo: 'no hay notas rechazadas en ese retiro' })

    const vendedorId = filas[0].vendedor_id
    if (!vendedorId) return json({ enviados: 0, motivo: 'la nota no tiene vendedor' })
    const cliente = filas[0].cliente_nombre?.trim() || 'Cliente'
    const motivo = filas.map((f) => f.aprobacion_motivo?.trim()).find((m) => m) || ''

    const { data: disp } = await admin
      .from('dispositivos')
      .select('push_token')
      .eq('perfil_id', vendedorId)
      .eq('autorizado', true)
      .not('push_token', 'is', null)
    const tokens = [
      ...new Set(
        (disp ?? [])
          .map((d: { push_token: string | null }) => d.push_token)
          .filter((t): t is string => !!t),
      ),
    ]
    if (tokens.length === 0) return json({ enviados: 0, motivo: 'el vendedor no tiene token de push' })

    const cuerpo = motivo ? `${cliente} · ${motivo}` : `${cliente} · revisala y volvé a pedir autorización`
    const mensajes = tokens.map((to) => ({
      to,
      sound: 'default',
      title: 'Te rechazaron un retiro',
      body: cuerpo,
      data: { tipo: 'retiro_rechazado', retiroId },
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
      console.error('[avisar-retiro-rechazado] Expo respondió', r.status, resultado)
      return json({ error: 'No se pudo mandar el aviso' }, 502)
    }
    return json({ enviados: tokens.length, resultado })
  } catch (e) {
    console.error('[avisar-retiro-rechazado] error', e)
    return json({ error: 'Error interno', detalle: String(e) }, 500)
  }
})
