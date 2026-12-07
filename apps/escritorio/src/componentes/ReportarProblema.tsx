import { useMutation } from '@tanstack/react-query'
import { type CSSProperties, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { MOTIVOS_DE_PROBLEMA_PANEL, MOTIVO_OTRO } from '@woodtools/compartido'

import { supabase } from '../nucleo/supabase'
import { Icono } from './Iconos'

/**
 * Reportar un problema DESDE EL PANEL.
 *
 * El equivalente de "REPORTAR UN PROBLEMA" del teléfono, para la oficina. Antes
 * sólo el vendedor en la calle podía reportar; el que labura en el panel no
 * tenía a dónde avisar que una sección no carga o que un total no cierra, y eso
 * terminaba en un mensaje suelto que se perdía. Ahora cae en la MISMA tabla
 * (`reportes_problema`, vía la RPC `reportar_problema`) y se atiende en la misma
 * pantalla de Problemas que los de la app.
 *
 * El contexto se completa solo: la sección desde la que se abrió, la versión del
 * panel y que el reporte vino del "Panel de escritorio" (no de un teléfono). Así
 * el que atiende sabe dónde mirar sin tener que preguntar.
 */

/** Nombre legible de cada ruta del panel, para el campo que se ve en Problemas. */
const PANTALLA_PANEL: Record<string, string> = {
  '/': 'Tablero',
  '/retiros': 'Retiros a autorizar',
  '/reporte-tiempos': 'Reporte de tiempos',
  '/ventas/datos-tecnicos': 'Cargar datos técnicos',
  '/ventas/reporte-tecnico': 'Reporte técnico',
  '/ventas/cotizacion': 'Cotización',
  '/mapa': 'Mapa en vivo',
  '/estado-seguimiento': 'Estado de geolocalización',
  '/clientes-mapa': 'Mapa',
  '/notas': 'Notas de pedido',
  '/cola-impresion': 'Cola de impresión',
  '/roles': 'Roles de visita',
  '/cobranzas': 'Cobranzas de los vendedores',
  '/rol-maestro': 'Rol maestro',
  '/clientes': 'Clientes',
  '/permisos-edicion': 'Ediciones de clientes',
  '/clientes-a-confirmar': 'Clientes a confirmar',
  '/modificaciones': 'Modificaciones',
  '/cambios-direccion': 'Cambios de dirección',
  '/lugares-entrega': 'Lugares de entrega a cargar',
  '/usuarios': 'Usuarios',
  '/permisos': 'Permisos',
  '/backup': 'Backup',
  '/a-confirmar': 'A confirmar',
  '/stock': 'Stock',
  '/recibos': 'Recibos internos',
  '/problemas': 'Problemas',
  '/actualizaciones': 'Actualizaciones',
}

export function ReportarProblema() {
  const { pathname } = useLocation()
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [detalle, setDetalle] = useState('')
  const [enviado, setEnviado] = useState(false)
  // La versión del panel la expone el puente de Electron; en el navegador (dev)
  // no existe, así que queda vacía y el reporte sale sin versión.
  const [version, setVersion] = useState('')

  useEffect(() => {
    let vivo = true
    window.woodtools
      ?.version?.()
      .then((v) => {
        if (vivo) setVersion(v)
      })
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [])

  function abrir() {
    setMotivo('')
    setDetalle('')
    setEnviado(false)
    enviar.reset()
    setAbierto(true)
  }

  const enviar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('reportar_problema', {
        p_motivo: motivo,
        p_detalle: detalle.trim() || undefined,
        p_pantalla: PANTALLA_PANEL[pathname] ?? pathname,
        p_version_app: version || undefined,
        p_modelo: 'Panel de escritorio',
      })
      if (error) throw error
    },
    onSuccess: () => setEnviado(true),
  })

  // Con "Otro" hay que contar qué pasó; con un motivo de la lista, el detalle es
  // opcional (el motivo ya dice bastante).
  const puedeEnviar = motivo !== '' && (motivo !== MOTIVO_OTRO || detalle.trim() !== '')

  return (
    <>
      <button className="chico" style={{ width: '100%' }} onClick={abrir}>
        <Icono nombre="problemas" tamano={16} /> Reportar un problema
      </button>

      {abierto && (
        <div style={overlay} role="dialog" aria-modal="true">
          <div className="tarjeta" style={dialogo}>
            {enviado ? (
              <>
                <h2 style={{ marginTop: 0 }}>¡Gracias! Lo recibimos.</h2>
                <p style={{ color: 'var(--tinta-suave)' }}>
                  El reporte quedó cargado. Lo vas a ver en la sección{' '}
                  <strong>Problemas</strong> cuando lo revisemos.
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                  <button className="primario" onClick={() => setAbierto(false)}>
                    Cerrar
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 style={{ marginTop: 0 }}>Reportar un problema</h2>
                <p style={{ color: 'var(--tinta-suave)', marginTop: 0 }}>
                  Contanos qué pasó en el panel. Se guarda desde qué sección lo mandás, así lo
                  podemos ubicar.
                </p>

                {enviar.isError && (
                  <div className="aviso error" role="alert" style={{ marginBottom: 10 }}>
                    No se pudo enviar: {(enviar.error as Error).message}
                  </div>
                )}

                <div className="campo">
                  <label htmlFor="problema-motivo">¿Qué pasó?</label>
                  <select
                    id="problema-motivo"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                  >
                    <option value="">Elegí el problema…</option>
                    {MOTIVOS_DE_PROBLEMA_PANEL.map((m) => (
                      <option key={m.valor} value={m.valor}>
                        {m.etiqueta}
                      </option>
                    ))}
                  </select>
                  {motivo !== '' && (
                    <small style={{ color: 'var(--tinta-tenue)' }}>
                      {MOTIVOS_DE_PROBLEMA_PANEL.find((m) => m.valor === motivo)?.descripcion ?? ''}
                    </small>
                  )}
                </div>

                <div className="campo">
                  <label htmlFor="problema-detalle">
                    {motivo === MOTIVO_OTRO ? 'Contá qué pasó' : 'Detalle (opcional)'}
                  </label>
                  <textarea
                    id="problema-detalle"
                    value={detalle}
                    onChange={(e) => setDetalle(e.target.value)}
                    rows={4}
                    placeholder="Qué estabas haciendo, qué esperabas y qué pasó."
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                  <button className="chico" onClick={() => setAbierto(false)} disabled={enviar.isPending}>
                    Cancelar
                  </button>
                  <button
                    className="primario"
                    onClick={() => enviar.mutate()}
                    disabled={!puedeEnviar || enviar.isPending}
                  >
                    {enviar.isPending ? 'Enviando…' : 'Enviar'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}

const overlay: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.5)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: 20,
}
const dialogo: CSSProperties = { maxWidth: 480, width: '100%', maxHeight: '85vh', overflow: 'auto' }
