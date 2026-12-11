import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { Icono } from '../componentes/Iconos'
import { AUTOCOMPLETAR_JS } from '../cotizacion/autocompletar-cotizacion'
import { HTML_COTIZACION } from '../cotizacion/web-cotizacion-empaquetada'
import { supabase } from '../nucleo/supabase'
import { guardarCotizacion, obtenerCotizacion } from '../servicios/cotizaciones'
import { obtenerFicha, type FichaConRelaciones } from '../servicios/fichasTecnicas'
import { buscarArticulos, buscarClientes, obtenerCotizacion as obtenerDolarHoy } from '../servicios/notasPedido'
import { FichaEnModal, type ItemPrefill } from './fichaCampos'

/**
 * "Cotización" en el panel (módulo de ventas).
 *
 * El MISMO cotizador de la web/PC/app corriendo adentro de un <iframe>, con el
 * puente web (puente-cotizacion-web.js, embebido por el empaquetador). El panel
 * le habla por postMessage: precarga el cliente y la(s) herramienta(s) de la
 * ficha (con el precio de la cotización anterior si lo hay), y al generar el PDF
 * recibe el snapshot (se guarda en el historial) + el PDF.
 *
 * Desde acá, sin salir del cotizador, se puede:
 *   · Editar la ficha de esta cotización (✏️), o
 *   · Registrar otra herramienta (➕) que se agrega como un ítem más.
 *
 * Tres modos, por el estado de la navegación (location.state):
 *   · nueva   → formulario en blanco (o precargado con la/s ficha/s).
 *   · rehacer → reabre una guardada, editable, con la fecha de hoy (guarda nueva).
 *   · ver     → reabre una tal cual y re-genera el mismo PDF para bajarlo.
 */

interface EstadoNavegacion {
  fichaId?: string
  fichaIds?: string[]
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
  herramientasPrefill?: ItemPrefill[]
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

export function PaginaCotizacionVentas({ vendedorId }: { vendedorId: string }) {
  const navegar = useNavigate()
  const qc = useQueryClient()
  const { state } = useLocation() as { state: EstadoNavegacion | null }
  const { fichaId, fichaIds: fichaIdsNav, rehacerId, verId, clientePrefill, herramientaPrefill, herramientasPrefill } =
    state ?? {}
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

  // Todas las fichas de esta cotización. Arranca con la/s que vino/vinieron por
  // navegación y crece cuando se agrega otra herramienta desde acá. Un ref para
  // que el handler del PDF siempre vea la lista al día sin re-suscribirse.
  const [fichaIds, setFichaIds] = useState<string[]>(
    fichaIdsNav && fichaIdsNav.length > 0 ? fichaIdsNav : fichaId ? [fichaId] : [],
  )
  const fichaIdsRef = useRef(fichaIds)
  useEffect(() => {
    fichaIdsRef.current = fichaIds
  }, [fichaIds])

  // El panel superpuesto de la ficha (editar la de esta cotización / agregar otra).
  const [overlay, setOverlay] = useState<
    null | { modo: 'nueva' } | { modo: 'editar'; ficha: FichaConRelaciones }
  >(null)
  const [abriendoFicha, setAbriendoFicha] = useState(false)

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

  // El cliente ya fijado, para sembrar la ficha del panel superpuesto.
  const clienteSeed = {
    clienteId: clientePrefill?.clienteId ?? previa?.cliente_id ?? null,
    nombre: clientePrefill?.senores ?? previa?.cliente_nombre ?? '',
    cuit: clientePrefill?.cuit,
    domicilio: clientePrefill?.domicilio,
    localidad: clientePrefill?.localidad,
  }

  function aIframe(obj: unknown) {
    iframeRef.current?.contentWindow?.postMessage(obj, '*')
  }

  async function abrirEditarFicha() {
    const id = fichaIds[0]
    if (!id) return
    setAbriendoFicha(true)
    try {
      const f = await obtenerFicha(id)
      setOverlay({ modo: 'editar', ficha: f })
    } catch (e) {
      setMensaje('No se pudo abrir la ficha: ' + (e as Error).message)
    } finally {
      setAbriendoFicha(false)
    }
  }

  // Cuando el puente avisó 'listo' (y, si hace falta, llegó la cotización previa),
  // se precarga: cliente + herramienta/s (nueva) o los datos guardados (ver/rehacer).
  useEffect(() => {
    if (!puenteListo || inyectado.current) return
    if (cotizacionId && !previa) return
    inyectado.current = true

    if (clientePrefill) aIframe({ tipo: 'prefillCliente', cliente: clientePrefill })
    if (herramientasPrefill && herramientasPrefill.length > 0) {
      aIframe({ tipo: 'prefillHerramientas', items: herramientasPrefill })
    } else if (herramientaPrefill) {
      aIframe({ tipo: 'prefillHerramienta', texto: herramientaPrefill })
    }
    if (previa) {
      aIframe({ tipo: 'cargarCotizacion', datos: previa.datos, opciones: { fechaHoy: modo === 'rehacer' } })
      if (modo === 'ver') setTimeout(() => aIframe({ tipo: 'terminar' }), 250)
    }
  }, [puenteListo, previa, cotizacionId, clientePrefill, herramientaPrefill, herramientasPrefill, modo])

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
            fichaIds: fichaIdsRef.current,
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
  }, [modo, clientePrefill, previa, qc])

  return (
    <>
      <header className="encabezado-pagina">
        <div>
          <h1>{modo === 'rehacer' ? 'Rehacer cotización' : modo === 'ver' ? 'Cotización' : 'Nueva cotización'}</h1>
          <p>El cotizador, con el formato de siempre. El PDF se guarda en el historial al terminar.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {fichaIds[0] ? (
            <button className="chico" onClick={abrirEditarFicha} disabled={abriendoFicha}>
              <Icono nombre="datos-tecnicos" tamano={16} /> Editar ficha
            </button>
          ) : null}
          <button className="chico" onClick={() => setOverlay({ modo: 'nueva' })}>
            ➕ Agregar herramienta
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

      {overlay ? (
        <FichaEnModal
          vendedorId={vendedorId}
          modo={overlay.modo}
          fichaInicial={overlay.modo === 'editar' ? overlay.ficha : null}
          clienteSeed={clienteSeed}
          onCerrar={() => setOverlay(null)}
          onGuardada={(id, item, modoGuardado) => {
            if (modoGuardado === 'nueva') {
              setFichaIds((ids) => (ids.includes(id) ? ids : [...ids, id]))
              aIframe({ tipo: 'agregarHerramienta', item })
              setMensaje('Herramienta agregada a la cotización.')
            } else {
              void qc.invalidateQueries({ queryKey: ['fichas-todas'] })
              void qc.invalidateQueries({ queryKey: ['fichas-mias'] })
              setMensaje('Ficha actualizada.')
            }
            setOverlay(null)
          }}
        />
      ) : null}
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
