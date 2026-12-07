import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { Icono } from '../componentes/Iconos'
import { AUTOCOMPLETAR_JS } from '../cotizacion/autocompletar-cotizacion'
import { HTML_COTIZACION } from '../cotizacion/web-cotizacion-empaquetada'
import { supabase } from '../nucleo/supabase'
import { guardarCotizacion, obtenerCotizacion } from '../servicios/cotizaciones'
import { buscarArticulos, buscarClientes, obtenerCotizacion as obtenerDolarHoy } from '../servicios/notasPedido'

/**
 * "Cotización" en el panel (módulo de ventas).
 *
 * El MISMO cotizador de la web/PC/app corriendo adentro de un <iframe>, con el
 * puente web (puente-cotizacion-web.js, embebido por el empaquetador). El panel
 * le habla por postMessage: precarga el cliente y la herramienta de la ficha,
 * y al generar el PDF recibe el snapshot (se guarda en el historial) + el PDF
 * (se descarga / se manda).
 *
 * Tres modos, por el estado de la navegación (location.state):
 *   · nueva   → formulario en blanco (o precargado con la ficha).
 *   · rehacer → reabre una guardada, editable, con la fecha de hoy (guarda nueva).
 *   · ver     → reabre una tal cual y re-genera el mismo PDF para bajarlo.
 */

interface EstadoNavegacion {
  fichaId?: string
  rehacerId?: string
  verId?: string
  clientePrefill?: {
    clienteId?: string | null
    senores?: string
    cuit?: string
    domicilio?: string
    localidad?: string
    atsr?: string
  }
  herramientaPrefill?: string
}

interface MensajePdf {
  tipo: 'pdf'
  nombre: string
  base64: string
  datos: unknown
  herramientas: string[]
  cliente: string
  total: string
}

export function PaginaCotizacionVentas() {
  const navegar = useNavigate()
  const qc = useQueryClient()
  const { state } = useLocation() as { state: EstadoNavegacion | null }
  const { fichaId, rehacerId, verId, clientePrefill, herramientaPrefill } = state ?? {}
  const modo: 'nueva' | 'rehacer' | 'ver' = verId ? 'ver' : rehacerId ? 'rehacer' : 'nueva'
  const cotizacionId = verId ?? rehacerId

  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [puenteListo, setPuenteListo] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [pdf, setPdf] = useState<{ nombre: string; base64: string } | null>(null)
  const inyectado = useRef(false)
  const procesandoPdf = useRef(false)
  const cambioEnviado = useRef(false)
  const autocompletarInyectado = useRef(false)

  const { data: previa } = useQuery({
    queryKey: ['cotizacion-panel', cotizacionId],
    queryFn: () => obtenerCotizacion(cotizacionId!),
    enabled: !!cotizacionId,
  })

  // El dólar oficial de hoy (el MISMO que usa la app en las notas), para precargar
  // el tipo de cambio del cotizador en una cotización nueva.
  const { data: dolar } = useQuery({
    queryKey: ['cotizacion-hoy'],
    queryFn: () => obtenerDolarHoy(),
    staleTime: 5 * 60_000,
  })

  // El mail del cliente (si lo eligieron del padrón), para precargar el "Para:"
  // del Outlook. Si es cliente a mano o sin mail, el vendedor lo escribe.
  const clienteIdMail = clientePrefill?.clienteId ?? previa?.cliente_id ?? null
  const { data: emailCliente } = useQuery({
    queryKey: ['cliente-email', clienteIdMail],
    queryFn: async () => {
      const { data } = await supabase.from('clientes').select('email').eq('id', clienteIdMail!).maybeSingle()
      return ((data as { email?: string } | null)?.email ?? '').trim()
    },
    enabled: !!clienteIdMail,
  })
  const clienteNombre = clientePrefill?.senores ?? previa?.cliente_nombre ?? ''

  function aIframe(obj: unknown) {
    iframeRef.current?.contentWindow?.postMessage(obj, '*')
  }

  // Cuando el puente avisó 'listo' (y, si hace falta, llegó la cotización previa),
  // se precarga: cliente + herramienta (nueva) o los datos guardados (ver/rehacer).
  useEffect(() => {
    if (!puenteListo || inyectado.current) return
    if (cotizacionId && !previa) return
    inyectado.current = true

    if (clientePrefill) aIframe({ tipo: 'prefillCliente', cliente: clientePrefill })
    if (herramientaPrefill) aIframe({ tipo: 'prefillHerramienta', texto: herramientaPrefill })
    if (previa) {
      aIframe({ tipo: 'cargarCotizacion', datos: previa.datos, opciones: { fechaHoy: modo === 'rehacer' } })
      if (modo === 'ver') setTimeout(() => aIframe({ tipo: 'terminar' }), 250)
    }
  }, [puenteListo, previa, cotizacionId, clientePrefill, herramientaPrefill, modo])

  // El tipo de cambio del dólar de hoy, al cotizador. El puente sólo lo pone si el
  // campo está vacío (cotización nueva); no pisa el de una guardada.
  useEffect(() => {
    if (!puenteListo || cambioEnviado.current || !dolar?.venta) return
    cambioEnviado.current = true
    aIframe({ tipo: 'tipoCambio', valor: dolar.venta })
  }, [puenteListo, dolar])

  // Autocompletar (cliente + herramienta): se inyecta en el iframe una sola vez,
  // apenas el puente está listo. srcDoc es del mismo origen, así que el padre
  // puede appendear el <script> al documento del iframe.
  useEffect(() => {
    if (!puenteListo || autocompletarInyectado.current) return
    autocompletarInyectado.current = true
    const doc = iframeRef.current?.contentDocument
    if (doc) {
      const s = doc.createElement('script')
      s.textContent = AUTOCOMPLETAR_JS
      ;(doc.body || doc.documentElement).appendChild(s)
    }
  }, [puenteListo])

  // Escuchar al iframe (sólo los mensajes que vienen de ÉL).
  useEffect(() => {
    async function alMensaje(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return
      const m = e.data as { tipo?: string } | null
      if (!m || typeof m !== 'object') return

      if (m.tipo === 'listo') {
        setPuenteListo(true)
        return
      }
      if (m.tipo === 'error') {
        setMensaje('No se pudo armar el PDF: ' + String((m as { mensaje?: string }).mensaje ?? ''))
        return
      }

      // Autocompletar: el iframe pide buscar un cliente o una herramienta y el
      // panel responde con la lista (los mismos servicios que la nota de pedido).
      if (m.tipo === 'buscarCliente') {
        const reqId = String((m as { reqId?: string }).reqId ?? '')
        let resultados: unknown[] = []
        try {
          const r = await buscarClientes(String((m as { q?: string }).q ?? ''))
          resultados = r.slice(0, 12).map((c) => ({
            razon_social: c.razon_social,
            codigo: c.codigo,
            cuit: c.cuit,
            contacto_nombre: c.contacto_nombre,
            direccion: c.direccion,
            localidad: c.localidad,
            provincia: c.provincia,
          }))
        } catch {
          // Sin señal o error: lista vacía.
        }
        aIframe({ tipo: 'resultadoBusqueda', reqId, resultados })
        return
      }
      if (m.tipo === 'buscarArticulo') {
        const reqId = String((m as { reqId?: string }).reqId ?? '')
        let resultados: unknown[] = []
        try {
          const r = await buscarArticulos(String((m as { q?: string }).q ?? ''))
          resultados = r.slice(0, 12).map((a) => ({
            codigo: a.codigo,
            descripcion: a.descripcion,
            medida: a.medida,
            precio: a.precio,
            moneda: a.moneda,
            sin_precio: a.sin_precio,
          }))
        } catch {
          // idem
        }
        aIframe({ tipo: 'resultadoBusqueda', reqId, resultados })
        return
      }

      if (m.tipo !== 'pdf') return

      if (procesandoPdf.current) return // doble "Terminar"
      procesandoPdf.current = true
      const msg = m as unknown as MensajePdf
      try {
        if (modo !== 'ver') {
          await guardarCotizacion({
            clienteId: clientePrefill?.clienteId ?? previa?.cliente_id ?? null,
            clienteNombre: String(msg.cliente || previa?.cliente_nombre || ''),
            datos: msg.datos as never,
            herramientas: msg.herramientas ?? [],
            total: msg.total || null,
            fichaId: fichaId ?? null,
          })
          void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
          void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
          void qc.invalidateQueries({ queryKey: ['contadores-ventas'] })
          setMensaje('Cotización guardada en el historial.')
        }
        setPdf({ nombre: msg.nombre, base64: msg.base64 })
      } catch (err) {
        setMensaje('No se pudo guardar: ' + (err as Error).message)
      } finally {
        procesandoPdf.current = false
      }
    }
    window.addEventListener('message', alMensaje)
    return () => window.removeEventListener('message', alMensaje)
  }, [modo, clientePrefill, previa, fichaId, qc])

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>{modo === 'rehacer' ? 'Rehacer cotización' : modo === 'ver' ? 'Cotización' : 'Nueva cotización'}</h1>
          <p>El cotizador, con el formato de siempre. El PDF se guarda en el historial al terminar.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="chico" onClick={() => navegar('/ventas/datos-tecnicos')}>
            <Icono nombre="datos-tecnicos" tamano={16} /> Ficha técnica
          </button>
          <button className="chico" onClick={() => navegar(-1)}>
            Volver
          </button>
        </div>
      </header>

      {mensaje ? (
        <div className="aviso exito" role="status" style={{ marginBottom: 12 }}>
          {mensaje}
        </div>
      ) : null}

      {pdf ? (
        <AccionesPdf
          pdf={pdf}
          para={emailCliente ?? ''}
          clienteNombre={clienteNombre}
          alCerrar={() => setPdf(null)}
        />
      ) : null}

      <section className="tarjeta" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
        {!puenteListo ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--tinta-tenue)', background: 'var(--panel, #fff)', zIndex: 2 }}>
            Cargando el cotizador…
          </div>
        ) : null}
        <iframe
          ref={iframeRef}
          title="Cotizador"
          srcDoc={HTML_COTIZACION}
          style={{ width: '100%', height: 'calc(100vh - 170px)', minHeight: 480, border: 0, display: 'block' }}
        />
      </section>
    </>
  )
}

/** Qué hacer con el PDF recién generado: bajarlo, mandarlo por mail (Outlook) o WhatsApp. */
function AccionesPdf({
  pdf,
  para,
  clienteNombre,
  alCerrar,
}: {
  pdf: { nombre: string; base64: string }
  para: string
  clienteNombre: string
  alCerrar: () => void
}) {
  const [aviso, setAviso] = useState<string | null>(null)

  function descargar() {
    const bin = atob(pdf.base64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    const a = document.createElement('a')
    a.href = url
    a.download = pdf.nombre || 'Cotizacion.pdf'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  async function mandarPorMail() {
    const asunto = `Cotización${clienteNombre ? ' — ' + clienteNombre : ''} · WoodTools`
    // Cerramos con "Saludos," nada más: el nombre y los datos los pone la FIRMA
    // que tiene configurada ese Outlook (no la hardcodeamos, así cada uno manda
    // con la suya). Dejamos un par de saltos para que la firma caiga debajo.
    const cuerpo = `Hola,\n\nTe adjuntamos la cotización solicitada.\n\nSaludos,\n`
    const api = window.woodtools?.abrirMailOutlook
    if (!api) {
      // Fuera de Electron (dev/navegador): abrir el compose del cliente por defecto.
      window.open(`mailto:${para}?subject=${encodeURIComponent(asunto)}`, '_blank')
      return
    }
    const r = await api(pdf.base64, pdf.nombre, para, asunto, cuerpo)
    if (r?.ok && r.adjunto) {
      setAviso('Se abrió Outlook con la cotización adjunta. Revisá el destinatario y tocá Enviar.')
    } else if (r?.ok) {
      descargar()
      setAviso('No encontramos Outlook: abrimos tu programa de mail y te descargamos el PDF para adjuntarlo a mano.')
    } else {
      setAviso('No se pudo abrir el mail: ' + (r?.motivo ?? ''))
    }
  }

  return (
    <div className="aviso atencion" role="status" style={{ marginBottom: 12 }}>
      <strong>Cotización lista.</strong> Mandala por mail (desde ventas@) o descargala.
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="primario" onClick={mandarPorMail}>
          <Icono nombre="mail" tamano={16} /> Mandar por mail (Outlook)
        </button>
        <button className="chico" onClick={descargar}>
          <Icono nombre="descargar" tamano={16} /> Descargar PDF
        </button>
        <button className="chico" onClick={() => window.open('https://web.whatsapp.com/', '_blank')}>
          <Icono nombre="whatsapp" tamano={16} /> WhatsApp Web
        </button>
        <button className="chico" onClick={alCerrar}>
          Listo
        </button>
      </div>
      {aviso ? <small style={{ color: 'var(--tinta-tenue)', display: 'block', marginTop: 6 }}>{aviso}</small> : null}
    </div>
  )
}
