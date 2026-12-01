// Puente entre el cotizador web (el mismo de proyecto-cotización, embebido en un
// IFRAME del panel) y el panel. Espejo de apps/movil/.../puente-cotizacion.js,
// pero hablando por postMessage con la VENTANA PADRE en vez de con
// window.ReactNativeWebView. Se inyecta al final del HTML empaquetado del panel.
//
// Sólo corre cuando está embebido en un iframe (window.parent !== window); en el
// cotizador suelto (web/PC) no hace nada.
//
// Hace lo mismo que el puente del móvil:
//  1. Intercepta doc.save() (jsPDF): en vez de descargar, le manda al panel el
//     PDF en base64 + los datos del formulario + la lista de herramientas.
//  2. Escucha mensajes del panel para precargar cliente, cargar una cotización
//     guardada (rehacer), dejar la herramienta escrita y setear el tipo de cambio.
//  3. Avisa 'listo' cuando el puente quedó montado.
(function () {
  if (window.parent === window) return // no está embebido: no hace nada

  function enviar(obj) {
    try {
      window.parent.postMessage(obj, '*')
    } catch (e) {
      /* el padre se fue */
    }
  }

  var CAMPOS = [
    'fecha', 'senores', 'atsr', 'domicilio', 'pais', 'localidad',
    'condicion-iva', 'cuit-cliente', 'plazo', 'vigencia', 'pago',
    'pago-otros', 'flete', 'tipo-cambio',
  ]

  function recolectarDatos() {
    var datos = { campos: {}, provincia: '', items: [] }
    CAMPOS.forEach(function (id) {
      var el = document.getElementById(id)
      if (el) datos.campos[id] = el.value
    })
    var loc = document.getElementById('localidad')
    if (loc) datos.provincia = loc.dataset.provincia || ''
    var items = typeof recolectarItems === 'function' ? recolectarItems() : []
    datos.items = items.map(function (it) {
      return { cant: it.cant, desc: it.desc, descu: it.descu, moneda: it.moneda, unit: it.unit }
    })
    return datos
  }

  function listaHerramientas(datos) {
    return (datos.items || [])
      .map(function (it) { return (it.desc || '').trim() })
      .filter(Boolean)
  }

  // ── 1) Interceptar el save del PDF ─────────────────────────────────────────
  var jspdf = window.jspdf
  if (jspdf && jspdf.jsPDF) {
    var Original = jspdf.jsPDF
    function JsPDFPanel() {
      var doc = Reflect.construct(Original, arguments)
      doc.save = function (nombre) {
        try {
          var base64 = this.output('datauristring').replace(/^data:[^,]*,/, '')
          var datos = recolectarDatos()
          var total = ''
          try { if (typeof calcularTotal === 'function') total = calcularTotal().texto } catch (e) {}
          enviar({
            tipo: 'pdf',
            nombre: nombre,
            base64: base64,
            datos: datos,
            herramientas: listaHerramientas(datos),
            cliente: datos.campos['senores'] || '',
            total: total,
          })
        } catch (e) {
          enviar({ tipo: 'error', mensaje: String((e && e.message) || e) })
        }
        return this
      }
      return doc
    }
    JsPDFPanel.prototype = Original.prototype
    Object.getOwnPropertyNames(Original).forEach(function (k) {
      if (k === 'prototype' || k === 'length' || k === 'name') return
      try { JsPDFPanel[k] = Original[k] } catch (e) { /* sólo lectura */ }
    })
    jspdf.jsPDF = JsPDFPanel
  }

  // ── 2) Rehacer una cotización guardada ─────────────────────────────────────
  function cargarCotizacion(datos, opciones) {
    opciones = opciones || {}
    try {
      var campos = (datos && datos.campos) || {}
      Object.keys(campos).forEach(function (id) {
        if (id === 'fecha' && opciones.fechaHoy) return
        var el = document.getElementById(id)
        if (el) el.value = campos[id]
      })
      var pago = document.getElementById('pago')
      var otros = document.getElementById('pago-otros')
      if (pago && otros) otros.classList.toggle('oculto', pago.value !== 'Otros')
      var loc = document.getElementById('localidad')
      if (loc) {
        if (datos.provincia) loc.dataset.provincia = datos.provincia
        else delete loc.dataset.provincia
      }
      var cuerpo = document.getElementById('cuerpo-items')
      var items = (datos && datos.items) || []
      if (cuerpo && typeof agregarFila === 'function') {
        cuerpo.innerHTML = ''
        if (items.length === 0) agregarFila()
        items.forEach(function (it) {
          agregarFila()
          var fila = cuerpo.rows[cuerpo.rows.length - 1]
          fila.querySelector('.inp-cant').value = it.cant || ''
          fila.querySelector('.inp-desc').value = it.desc || ''
          fila.querySelector('.inp-descu').value = it.descu || ''
          fila.querySelector('.inp-moneda').value = it.moneda || '$'
          var u = fila.querySelector('.inp-unit')
          u.value = it.unit || ''
          u.dataset.ivaAplicado = '1'
        })
      }
      try { recargoUnitarioPrevio = recargoUnitarioActivo() } catch (e) { /* no global */ }
      if (typeof actualizarTotal === 'function') actualizarTotal()
    } catch (e) {
      enviar({ tipo: 'error', mensaje: 'cargar: ' + String((e && e.message) || e) })
    }
  }

  function prefillCliente(c) {
    try {
      c = c || {}
      var set = function (id, v) {
        if (v == null) return
        var el = document.getElementById(id)
        if (el) el.value = v
      }
      set('senores', c.senores)
      set('cuit-cliente', c.cuit)
      set('domicilio', c.domicilio)
      set('localidad', c.localidad)
      set('atsr', c.atsr)
    } catch (e) { /* precargar es una comodidad */ }
  }

  // Dejar la herramienta escrita en el primer ítem (el vendedor le pone precio).
  // No marca ivaAplicado: el 21% se calcula normal sobre el precio que cargue.
  function prefillHerramienta(texto) {
    try {
      var c = document.getElementById('cuerpo-items')
      var r = c && c.rows[0]
      var d = r && r.querySelector('.inp-desc')
      if (d && !d.value) {
        d.value = texto || ''
        d.dispatchEvent(new Event('input', { bubbles: true }))
      }
    } catch (e) { /* comodidad */ }
  }

  function setTipoCambio(valor) {
    try {
      var el = document.getElementById('tipo-cambio')
      if (el && !el.value && valor) {
        el.value = String(valor)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
    } catch (e) { /* comodidad */ }
  }

  function terminar() {
    var b = document.getElementById('btn-terminar')
    if (b) b.click()
  }

  // ── 3) Escuchar los comandos del panel ─────────────────────────────────────
  window.addEventListener('message', function (e) {
    var m = e.data || {}
    if (!m || typeof m !== 'object') return
    switch (m.tipo) {
      case 'prefillCliente': prefillCliente(m.cliente); break
      case 'prefillHerramienta': prefillHerramienta(m.texto); break
      case 'cargarCotizacion': cargarCotizacion(m.datos, m.opciones); break
      case 'tipoCambio': setTipoCambio(m.valor); break
      case 'terminar': terminar(); break
    }
  })

  // Exponer también en window por si el padre prefiere llamarlas directo.
  window.cargarCotizacion = cargarCotizacion
  window.prefillCliente = prefillCliente

  enviar({ tipo: 'listo' })
})()
