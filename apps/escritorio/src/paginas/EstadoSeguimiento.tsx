import {
  describirHorarioSeguimiento,
  enHorarioDeSeguimiento,
  HORARIO_SEGUIMIENTO_DEFECTO,
  horarioSeguimientoDesde,
  versionAtrasada,
} from '@woodtools/compartido'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { supabase } from '../nucleo/supabase'

/**
 * Estado de geolocalización (diagnóstico).
 *
 * El "Mapa en vivo" muestra sólo a quien SÍ se está rastreando. Esta pantalla es
 * la otra mitad: la lista completa de la flota con, para cada uno, si lo estamos
 * geolocalizando ahora y —si no— el motivo más probable y qué revisar en el
 * teléfono.
 *
 * Para rastrear hacen falta CINCO cosas a la vez (así lo decide la app en
 * `revisarSeguimiento`): sesión iniciada + flag `seguimiento_24_7` + estar dentro
 * del horario + permiso de ubicación "Permitir siempre" + una app ≥ 2.3.0 (las
 * viejas ni siquiera traen el código). Si falta una, no manda ubicación y hoy
 * NADA lo avisa: el teléfono simplemente no aparece. Esta pantalla infiere cuál
 * de las cinco falta con lo que el servidor sí puede ver (versión de la app,
 * última señal, último ingreso), para poder ir a arreglar cada teléfono.
 *
 * El permiso de ubicación NO se puede ver desde el servidor: cuando la app está
 * al día pero no manda nada, es el sospechoso número uno, pero no es certeza —por
 * eso el detalle dice "revisá" y no "es". Para tenerlo exacto habría que que el
 * propio teléfono lo reporte (pendiente, ver notas de la sesión).
 */

/** Versión mínima de la app que trae el seguimiento. Debajo de esto, no rastrea. */
const APK_MINIMA = '2.3.0'

/** Hasta cuántos minutos de la última señal lo damos por geolocalizado ahora. */
const UMBRAL_OK_MIN = 15

/**
 * Hasta cuántos minutos seguimos llamándolo "señal perdida" (venía reportando y
 * se cortó) antes de pasarlo a "no geolocaliza". Igual que la red de seguridad
 * del mapa en vivo contra pines fantasma.
 */
const UMBRAL_PERDIDA_MIN = 180

/** ¿Las dos fechas caen en el mismo día local? (el panel corre en hora AR). */
function mismoDiaLocal(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

interface FilaCruda {
  id: string
  nombre_completo: string
  codigo_vendedor: string | null
  rol: string
  seguimiento_24_7: boolean | null
}

interface Dispositivo {
  perfil_id: string
  version_app: string | null
  ultimo_visto_en: string | null
  modelo: string | null
}

interface PosActual {
  vendedor_id: string
  actualizado_en: string
  bateria_pct: number | null
  velocidad_mps: number | null
  activo: boolean
  en_recorrido: boolean
}

/**
 * El reporte que sube el PROPIO teléfono (tabla `seguimiento_estado`). Da el
 * motivo EXACTO —sobre todo el permiso—, que el servidor no puede ver. Sólo lo
 * traen las apps nuevas; para las demás se cae a la inferencia.
 */
interface ReporteSeguimiento {
  vendedor_id: string
  motivo: string
  permiso_fondo: boolean
  rastreando: boolean
  version_app: string | null
  reportado_en: string
}

/** Un reporte del teléfono más viejo que esto ya no se cree (la app se cerró). */
const REPORTE_FRESCO_MIN = 15

type ColorPastilla = 'verde' | 'azul' | 'ambar' | 'roja' | 'gris'
type Severidad = 'ok' | 'aviso' | 'problema' | 'neutro'

interface Diagnostico {
  estado: string
  color: ColorPastilla
  severidad: Severidad
  detalle: string
}

/** Orden en la tabla: primero lo que hay que arreglar. */
const ORDEN_SEVERIDAD: Record<Severidad, number> = { problema: 0, aviso: 1, ok: 2, neutro: 3 }

/** "5 min", "3 h", "2 días". */
function textoAntiguedad(min: number): string {
  if (min < 1) return 'menos de 1 min'
  if (min < 60) return `${min} min`
  if (min < 60 * 24) return `${Math.round(min / 60)} h`
  return `${Math.round(min / (60 * 24))} día${Math.round(min / (60 * 24)) === 1 ? '' : 's'}`
}

/**
 * El diagnóstico de una persona. Es una función pura (recibe el reloj) para que
 * el motivo sea fácil de leer y de ajustar sin pelearse con el render.
 */
function diagnosticar(
  flag: boolean,
  disp: Dispositivo | null,
  pos: PosActual | null,
  reporte: ReporteSeguimiento | null,
  ahoraMs: number,
  dentroDeHorario: boolean,
): Diagnostico {
  const minDesde = pos ? Math.floor((ahoraMs - new Date(pos.actualizado_en).getTime()) / 60_000) : null
  // El teléfono reportó hace poco: su motivo es EXACTO, no inferido. Un reporte
  // viejo (la app se cerró) no se cree y se cae a la inferencia.
  const reporteVivo =
    reporte !== null && ahoraMs - new Date(reporte.reportado_en).getTime() < REPORTE_FRESCO_MIN * 60_000
      ? reporte
      : null

  // El permiso lo confirma el propio teléfono: es lo más valioso del reporte,
  // porque desde el servidor no se ve. Gana por encima de toda inferencia.
  if (reporteVivo && reporteVivo.motivo === 'sin_permiso') {
    return {
      estado: 'Sin permiso',
      color: 'roja',
      severidad: 'problema',
      detalle:
        'El teléfono confirma que le falta el permiso de Ubicación en "Permitir siempre". ' +
        'Activalo en Ajustes → Apps → WoodTools → Permisos → Ubicación → "Permitir siempre".',
    }
  }
  const apk = disp?.version_app ?? null
  const apkVieja = apk ? versionAtrasada(apk, APK_MINIMA) : false
  // "Se usó hoy" = inició sesión o mandó una señal en el día local de hoy. Un
  // ingreso/señal de ayer NO cuenta (si no, alguien que rastreó bien hasta ayer
  // a la tarde quedaría marcado como problema de permiso, cuando en realidad
  // sólo no arrancó la app hoy).
  const hoy = new Date(ahoraMs)
  const usadoHoy =
    (!!disp?.ultimo_visto_en && mismoDiaLocal(new Date(disp.ultimo_visto_en), hoy)) ||
    (!!pos && mismoDiaLocal(new Date(pos.actualizado_en), hoy))

  // La oficina lo tiene apagado: no es una falla, es una decisión.
  if (!flag) {
    return {
      estado: 'Desactivado',
      color: 'gris',
      severidad: 'neutro',
      detalle:
        'La oficina tiene el seguimiento apagado para esta persona. Si querés verla en el mapa, prendé "Seguimiento" en Usuarios.',
    }
  }

  // Fuera del horario no se rastrea a nadie: es lo esperado, no un problema.
  if (!dentroDeHorario) {
    return {
      estado: 'Fuera de horario',
      color: 'gris',
      severidad: 'neutro',
      detalle:
        minDesde !== null
          ? `Última señal hace ${textoAntiguedad(minDesde)}. Fuera del horario de seguimiento no se rastrea a nadie.`
          : 'Fuera del horario de seguimiento no se rastrea a nadie.',
    }
  }

  // Sin dispositivo: nunca presentó un teléfono con este usuario.
  if (!disp) {
    return {
      estado: 'Sin teléfono',
      color: 'roja',
      severidad: 'problema',
      detalle:
        'No hay ningún teléfono con la app iniciado con este usuario. Instalá la app en el teléfono e iniciá sesión con esta cuenta.',
    }
  }

  // App vieja: literalmente no trae el código de seguimiento.
  if (apkVieja) {
    return {
      estado: 'App vieja',
      color: 'roja',
      severidad: 'problema',
      detalle: `El teléfono tiene la app ${apk ?? '—'}. El seguimiento recién funciona desde la ${APK_MINIMA}: hay que actualizar la app a la de la flota más nueva.`,
    }
  }

  // Mandando ubicación ahora mismo.
  if (minDesde !== null && minDesde < UMBRAL_OK_MIN) {
    return {
      estado: 'Geolocalizado',
      color: minDesde < 3 ? 'verde' : 'azul',
      severidad: 'ok',
      detalle:
        minDesde < 1
          ? 'Mandando ubicación. Última señal: recién.'
          : `Mandando ubicación. Última señal hace ${textoAntiguedad(minDesde)}.`,
    }
  }

  // Venía reportando hoy y se cortó: túnel, detenido, o el servicio cayó.
  if (minDesde !== null && minDesde < UMBRAL_PERDIDA_MIN) {
    return {
      estado: 'Señal perdida',
      color: 'ambar',
      severidad: 'aviso',
      detalle: `Venía mandando ubicación; la última fue hace ${textoAntiguedad(minDesde)}. Puede estar detenido, sin señal (túnel o subsuelo), o Android cortó el seguimiento en segundo plano. Si sigue así, revisá el permiso y el ahorro de batería.`,
    }
  }

  // App al día, con flag, en horario, pero no manda ubicación. El sospechoso
  // número uno es el permiso "Permitir siempre" (no se puede ver desde acá).
  // Si el teléfono reportó y el permiso está OK, el problema NO es el permiso:
  // es la señal o que Android cortó el GPS. Si no reportó, se infiere por el uso.
  const pista =
    reporteVivo && reporteVivo.permiso_fondo
      ? ' El teléfono confirma que el permiso está bien: el problema es la señal o que Android cortó el GPS en segundo plano.'
      : usadoHoy
        ? ' El teléfono se usó hoy, así que está prendido: lo más probable es el permiso de ubicación.'
        : ' No registramos actividad de la app en el día: puede estar apagado o la app sin abrir.'
  return {
    estado: 'No geolocaliza',
    color: 'roja',
    severidad: 'problema',
    detalle:
      `La app está al día (${apk ?? '—'}) pero no manda ubicación. Revisá en el teléfono, en orden: ` +
      '1) que la app esté abierta y con la sesión iniciada; ' +
      '2) el permiso de Ubicación en "Permitir siempre" (Ajustes → Apps → WoodTools → Permisos → Ubicación); ' +
      '3) que no esté en ahorro de batería agresivo para la app.' +
      (minDesde !== null ? ` Última señal hace ${textoAntiguedad(minDesde)}.` : ' Nunca mandó ubicación.') +
      pista,
  }
}

export function PaginaEstadoSeguimiento() {
  // Reloj que tic-tac cada 30 s para recomputar el horario y las antigüedades.
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])

  const { data: horario } = useQuery({
    queryKey: ['seguimiento-horario'],
    queryFn: async () => {
      const { data } = await supabase
        .from('configuracion')
        .select('valor')
        .eq('clave', 'seguimiento_horario')
        .maybeSingle()
      return horarioSeguimientoDesde((data as { valor: unknown } | null)?.valor)
    },
  })
  const horarioVigente = horario ?? HORARIO_SEGUIMIENTO_DEFECTO
  const dentroDeHorario = enHorarioDeSeguimiento(ahora, horarioVigente)

  const { data, isLoading } = useQuery({
    queryKey: ['estado-seguimiento'],
    refetchInterval: 30_000,
    queryFn: async () => {
      // La flota que la oficina puede querer rastrear: todos los aprobados que
      // hacen calle (vendedor/tester) más los admin/supervisor (los teléfonos de
      // prueba son admin). Se muestra el flag de cada uno por fila.
      const { data: perfiles, error: e1 } = await supabase
        .from('perfiles')
        .select('id, nombre_completo, codigo_vendedor, rol, seguimiento_24_7')
        .eq('estado', 'aprobado')
        .in('rol', ['vendedor', 'tester', 'supervisor', 'admin'])
      if (e1) throw e1

      const { data: disps, error: e2 } = await supabase
        .from('dispositivos')
        .select('perfil_id, version_app, ultimo_visto_en, modelo')
        .order('ultimo_visto_en', { ascending: false, nullsFirst: false })
      if (e2) throw e2

      const { data: poss, error: e3 } = await supabase
        .from('posiciones_actuales')
        .select('vendedor_id, actualizado_en, bateria_pct, velocidad_mps, activo, en_recorrido')
      if (e3) throw e3

      // Lo que el propio teléfono reporta (apps nuevas): motivo exacto.
      const { data: reportes, error: e4 } = await supabase
        .from('seguimiento_estado')
        .select('vendedor_id, motivo, permiso_fondo, rastreando, version_app, reportado_en')
      if (e4) throw e4

      // El dispositivo más reciente de cada perfil (ya viene ordenado desc).
      const dispPorPerfil = new Map<string, Dispositivo>()
      for (const d of (disps ?? []) as Dispositivo[]) {
        if (!dispPorPerfil.has(d.perfil_id)) dispPorPerfil.set(d.perfil_id, d)
      }
      const posPorVendedor = new Map<string, PosActual>()
      for (const p of (poss ?? []) as PosActual[]) posPorVendedor.set(p.vendedor_id, p)
      const reportePorVendedor = new Map<string, ReporteSeguimiento>()
      for (const r of (reportes ?? []) as ReporteSeguimiento[]) reportePorVendedor.set(r.vendedor_id, r)

      return { perfiles: (perfiles ?? []) as FilaCruda[], dispPorPerfil, posPorVendedor, reportePorVendedor }
    },
  })

  const ahoraMs = ahora.getTime()
  const filas = (data?.perfiles ?? [])
    .map((p) => {
      // `perfiles.id` ES el `vendedor_id` de posiciones_actuales (misma clave).
      const disp = data?.dispPorPerfil.get(p.id) ?? null
      const pos = data?.posPorVendedor.get(p.id) ?? null
      const reporte = data?.reportePorVendedor.get(p.id) ?? null
      const diag = diagnosticar(!!p.seguimiento_24_7, disp, pos, reporte, ahoraMs, dentroDeHorario)
      return { perfil: p, disp, pos, diag }
    })
    // Primero lo que hay que arreglar; dentro de cada grupo, por código.
    .sort((a, b) => {
      const s = ORDEN_SEVERIDAD[a.diag.severidad] - ORDEN_SEVERIDAD[b.diag.severidad]
      if (s !== 0) return s
      return (a.perfil.codigo_vendedor ?? '').localeCompare(b.perfil.codigo_vendedor ?? '', 'es', { numeric: true })
    })

  const conteo = {
    ok: filas.filter((f) => f.diag.severidad === 'ok').length,
    problema: filas.filter((f) => f.diag.severidad === 'problema').length,
    aviso: filas.filter((f) => f.diag.severidad === 'aviso').length,
  }

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>Estado de geolocalización</h1>
          <p>
            {!dentroDeHorario
              ? `Fuera del horario de seguimiento (${describirHorarioSeguimiento(horarioVigente)}). Ahora mismo no se rastrea a nadie —es lo esperado.`
              : isLoading
                ? 'Cargando…'
                : `${conteo.ok} geolocalizado${conteo.ok === 1 ? '' : 's'}, ${conteo.problema} con problema${conteo.aviso ? `, ${conteo.aviso} con señal débil` : ''}, de ${filas.length}.`}
          </p>
        </div>
      </header>

      <section className="tarjeta">
        {filas.length === 0 ? (
          <p className="vacio">{isLoading ? 'Cargando…' : 'No hay vendedores para mostrar.'}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Persona</th>
                <th>Estado</th>
                <th>Última señal</th>
                <th>App</th>
                <th>Batería</th>
                <th>Qué pasa / qué revisar</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(({ perfil, disp, pos, diag }) => {
                const minDesde = pos
                  ? Math.floor((ahoraMs - new Date(pos.actualizado_en).getTime()) / 60_000)
                  : null
                return (
                  <tr key={perfil.id}>
                    <td>
                      {perfil.nombre_completo}
                      {perfil.codigo_vendedor ? ` (#${perfil.codigo_vendedor})` : ''}
                      {disp?.modelo ? (
                        <>
                          <br />
                          <span style={{ color: 'var(--tinta-tenue)', fontSize: 12 }}>{disp.modelo}</span>
                        </>
                      ) : null}
                    </td>
                    <td>
                      <span className={`pastilla ${diag.color}`}>{diag.estado}</span>
                    </td>
                    <td>
                      {minDesde === null
                        ? '—'
                        : minDesde < 1
                          ? 'Recién'
                          : `Hace ${textoAntiguedad(minDesde)}`}
                    </td>
                    <td>{disp?.version_app ?? '—'}</td>
                    <td>{pos?.bateria_pct != null ? `${pos.bateria_pct}%` : '—'}</td>
                    <td style={{ maxWidth: 440, fontSize: 13, color: 'var(--tinta)' }}>{diag.detalle}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <p style={{ marginTop: 14, color: 'var(--tinta-tenue)', fontSize: 12, maxWidth: 760 }}>
        Los teléfonos con la app nueva confirman solos el permiso y el estado; para los demás, el motivo se
        infiere con lo que el servidor puede ver (versión, última señal, último ingreso), así que "falta
        permiso" es lo más probable, no certeza.
      </p>
    </>
  )
}
