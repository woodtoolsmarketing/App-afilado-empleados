import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Linking, Platform } from 'react-native'

import { BotonMenu, BotonSecundario } from '../componentes/Botones'
import { Aviso } from '../componentes/Estado'
import { Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import { estadoUbicacion, pedirPermisosUbicacion, revisarSeguimiento } from '../servicios/ubicacion'

/** En qué anda la ubicación, para la navegación. */
export type EstadoUbicacion = 'verificando' | 'ok' | 'falta'
/** Qué falta cuando el estado es 'falta': el GPS del teléfono o el permiso de la app. */
export type MotivoBloqueo = 'gps' | 'permiso'

/**
 * Bloqueo por ubicación (pedido del dueño, para TODOS los que usan la app).
 *
 * Mientras la ubicación no esté lista —el GPS del teléfono apagado, o la app sin el
 * permiso "Permitir todo el tiempo"— la app NO deja avanzar (ver
 * `PantallaBloqueoUbicacion`, que la tapa). Se re-chequea al volver la app al frente
 * —cuando el vendedor vuelve de Ajustes de prenderla— y ahí se destraba solo.
 *
 * Arranca en 'verificando' a propósito: el chequeo es asíncrono, y si arrancara en
 * 'ok' habría un instante —entre que la cuenta queda habilitada y que resuelve— en el
 * que la app se dibuja y se puede tocar. Para un bloqueo "que no deje avanzar a nadie"
 * eso es una rendija: la navegación trata 'verificando' como "todavía no".
 *
 * `activo` lo pasa la navegación como `estado === 'habilitado'`: antes de loguearse no
 * se bloquea.
 */
export function usarBloqueoUbicacion(activo: boolean): {
  estado: EstadoUbicacion
  motivo: MotivoBloqueo | null
  revisar: () => void
} {
  const [estado, setEstado] = useState<EstadoUbicacion>('verificando')
  const [motivo, setMotivo] = useState<MotivoBloqueo | null>(null)
  // Último estado RESUELTO, para detectar la transición falta→ok (la prendieron).
  const estadoPrevioRef = useRef<EstadoUbicacion>('verificando')

  const revisar = useCallback(() => {
    if (!activo) {
      setEstado('ok')
      setMotivo(null)
      estadoPrevioRef.current = 'ok'
      return
    }
    void estadoUbicacion().then(({ permiso, servicios }) => {
      // GPS primero: si está apagado, hay que prenderlo antes que nada (sin GPS el
      // permiso no alcanza).
      let nuevo: EstadoUbicacion
      let nuevoMotivo: MotivoBloqueo | null
      if (!servicios) {
        nuevo = 'falta'
        nuevoMotivo = 'gps'
      } else if (!permiso) {
        nuevo = 'falta'
        nuevoMotivo = 'permiso'
      } else {
        nuevo = 'ok'
        nuevoMotivo = null
      }
      setEstado(nuevo)
      setMotivo(nuevoMotivo)
      // Si la ubicación VOLVIÓ (falta→ok) —p. ej. la prendieron desde el panel rápido
      // sin minimizar, que no dispara un evento de foco—, reanudar el seguimiento y
      // cancelar el aviso YA. `revisarSeguimiento(_, true)` fuerza el rearme.
      if (nuevo === 'ok' && estadoPrevioRef.current === 'falta') {
        void revisarSeguimiento(activo, true)
      }
      estadoPrevioRef.current = nuevo
    })
  }, [activo])

  useEffect(() => {
    // Al (re)activarse la cuenta, volver a 'verificando' hasta confirmar: así un 'ok'
    // viejo no deja entrar un instante antes de que resuelva el chequeo. Los re-chequeos
    // del frente NO pasan por acá (llaman a `revisar` directo), así que no parpadean.
    if (activo) setEstado('verificando')
    revisar()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') revisar()
    })
    // Además, re-chequea cada 20s mientras la app está en primer plano: si apagan el
    // GPS desde el panel rápido SIN minimizar, el muro aparece igual (no sólo al volver
    // a la app). En segundo plano el JS está en pausa, así que el interval no corre.
    const poll = setInterval(() => {
      if (activo && AppState.currentState === 'active') revisar()
    }, 20_000)
    return () => {
      sub.remove()
      clearInterval(poll)
    }
  }, [activo, revisar])

  return { estado, motivo, revisar }
}

/** Abre los ajustes que corresponden: el GPS del sistema, o los permisos de la app. */
async function abrirAjustes(motivo: MotivoBloqueo | null): Promise<void> {
  try {
    if (motivo === 'gps' && Platform.OS === 'android') {
      await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS')
      return
    }
  } catch {
    // Si el intent no existe en este teléfono, cae a los ajustes de la app.
  }
  await Linking.openSettings()
}

/**
 * Pantalla que tapa la app hasta que la ubicación esté lista. Según lo que falte,
 * guía a prender el GPS o a dar el permiso "Permitir todo el tiempo".
 *
 * Se devuelve en vez de la app (no un modal encima), igual que el candado: así no
 * queda nada montado detrás.
 */
export function PantallaBloqueoUbicacion({
  motivo,
  alRevisar,
}: {
  motivo: MotivoBloqueo | null
  alRevisar: () => void
}) {
  useEffect(() => {
    // Pedir el permiso tiene sentido sólo cuando lo que falta es el permiso; si lo
    // apagado es el GPS, el cartel del sistema no lo prende, así que no se pide.
    if (motivo === 'gps') return
    void pedirPermisosUbicacion()
      .catch(() => {})
      .finally(alRevisar)
  }, [motivo, alRevisar])

  const esGps = motivo === 'gps'

  return (
    <Pantalla>
      <Panel sinReporte>
        <TituloPanel>WOODTOOLS</TituloPanel>
        <Aviso tono="atencion" titulo={esGps ? 'Prendé la ubicación' : 'Activá "Permitir todo el tiempo"'}>
          {esGps
            ? 'La ubicación (GPS) del teléfono está apagada. Prendela para poder usar la app: la oficina necesita verte durante el horario de trabajo.'
            : 'Para usar la app, la ubicación tiene que estar en "Permitir todo el tiempo". Abrí Ajustes → Permisos → Ubicación, elegí "Permitir todo el tiempo" y volvé.'}
        </Aviso>
        <BotonMenu
          titulo={esGps ? 'ABRIR UBICACIÓN' : 'ABRIR AJUSTES'}
          alTocar={() => void abrirAjustes(motivo)}
        />
        <BotonSecundario titulo={esGps ? 'Ya la prendí' : 'Ya le di permiso'} alTocar={alRevisar} />
      </Panel>
    </Pantalla>
  )
}
