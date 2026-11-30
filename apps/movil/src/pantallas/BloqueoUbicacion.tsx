import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking } from 'react-native'

import { BotonMenu, BotonSecundario } from '../componentes/Botones'
import { Aviso } from '../componentes/Estado'
import { Pantalla, Panel, TituloPanel } from '../componentes/Pantalla'
import { pedirPermisosUbicacion, permisoDeFondo } from '../servicios/ubicacion'

/** En qué anda el permiso de ubicación de fondo, para la navegación. */
export type EstadoUbicacion = 'verificando' | 'ok' | 'falta'

/**
 * Bloqueo por "Permitir todo el tiempo" (pedido del dueño, para TODOS los que
 * usan la app).
 *
 * Mientras falte el permiso de ubicación en segundo plano, la app NO deja
 * avanzar (ver `PantallaBloqueoUbicacion`, que la tapa). Se re-chequea al volver
 * la app al frente —cuando el vendedor vuelve de Ajustes con el permiso dado— y
 * ahí se destraba solo.
 *
 * Arranca en 'verificando' a propósito: el chequeo del permiso es asíncrono, y
 * si arrancara en 'ok' habría un instante —entre que la cuenta queda habilitada
 * y que resuelve el chequeo— en el que la app se dibuja y se puede tocar. Para un
 * bloqueo "que no deje avanzar a nadie" eso es una rendija: la navegación trata
 * 'verificando' como "todavía no" y no dibuja la app hasta tener respuesta.
 *
 * `activo` lo pasa la navegación como `estado === 'habilitado'`: antes de
 * loguearse no se bloquea (no hay app que usar todavía).
 */
export function usarBloqueoUbicacion(activo: boolean): { estado: EstadoUbicacion; revisar: () => void } {
  const [estado, setEstado] = useState<EstadoUbicacion>('verificando')

  const revisar = useCallback(() => {
    if (!activo) {
      setEstado('ok')
      return
    }
    void permisoDeFondo().then((ok) => setEstado(ok ? 'ok' : 'falta'))
  }, [activo])

  useEffect(() => {
    // Al (re)activarse la cuenta, volver a 'verificando' hasta confirmar: así un
    // 'ok' viejo (de una sesión anterior) no deja entrar un instante antes de que
    // resuelva el chequeo. Los re-chequeos del frente NO pasan por acá (llaman a
    // `revisar` directo), así que no parpadean a 'verificando' en cada vuelta.
    if (activo) setEstado('verificando')
    revisar()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') revisar()
    })
    return () => sub.remove()
  }, [activo, revisar])

  return { estado, revisar }
}

/**
 * Pantalla que tapa la app hasta que se da "Permitir todo el tiempo".
 *
 * Se devuelve en vez de la app (no un modal encima), igual que el candado: así
 * no queda nada montado detrás. Al aparecer pide el permiso —muestra el cartel
 * del sistema si Android lo deja; si ya no lo pregunta (Android 11+), el botón
 * "Abrir Ajustes" es la única salida— y re-chequea al terminar.
 */
export function PantallaBloqueoUbicacion({ alRevisar }: { alRevisar: () => void }) {
  useEffect(() => {
    void pedirPermisosUbicacion()
      .catch(() => {})
      .finally(alRevisar)
  }, [alRevisar])

  return (
    <Pantalla>
      <Panel sinReporte>
        <TituloPanel>WOODTOOLS</TituloPanel>
        <Aviso tono="atencion" titulo={'Activá "Permitir todo el tiempo"'}>
          Para usar la app, la ubicación tiene que estar en "Permitir todo el tiempo". Abrí Ajustes →
          Permisos → Ubicación, elegí "Permitir todo el tiempo" y volvé.
        </Aviso>
        <BotonMenu titulo="ABRIR AJUSTES" alTocar={() => void Linking.openSettings()} />
        <BotonSecundario titulo="Ya le di permiso" alTocar={alRevisar} />
      </Panel>
    </Pantalla>
  )
}
