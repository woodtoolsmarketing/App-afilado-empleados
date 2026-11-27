// Puente entre el cotizador web (el mismo de proyecto-cotización, embebido en un
// WebView) y la app nativa. Se inyecta al final del HTML empaquetado; no corre en
// la web ni en la PC, porque ahí window.ReactNativeWebView no existe.
//
// Hace tres cosas:
//  1. Intercepta doc.save() (jsPDF) y, en vez de descargar, le manda a la app el
//     PDF en base64 JUNTO con TODOS los datos del formulario y la lista de
//     herramientas, para guardar la cotización en el historial y compartirla.
//  2. Expone window.cargarCotizacion(datos, {fechaHoy}) para REHACER una guardada:
//     reconstruye los ítems y rellena los campos (reusa las funciones de app.js).
//  3. Expone window.prefillCliente(c) para precargar el cliente desde la app.
(function () {
  if (!window.ReactNativeWebView) return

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
    // recolectarItems() es global (app.js). Devuelve también el nodo `fila`, que
    // no se puede serializar: se copian sólo los valores.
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

  // ── 1) Interceptar el save del PDF (igual que el puente del proyecto) ──────
  var jspdf = window.jspdf
  if (jspdf && jspdf.jsPDF) {
    var Original = jspdf.jsPDF
    function JsPDFCelular() {
      var doc = Reflect.construct(Original, arguments)
      doc.save = function (nombre) {
        try {
          var base64 = this.output('datauristring').replace(/^data:[^,]*,/, '')
          var datos = recolectarDatos()
          var total = ''
          try { if (typeof calcularTotal === 'function') total = calcularTotal().texto } catch (e) {}
          window.ReactNativeWebView.postMessage(JSON.stringify({
            tipo: 'pdf',
            nombre: nombre,
            base64: base64,
            datos: datos,
            herramientas: listaHerramientas(datos),
            cliente: datos.campos['senores'] || '',
            total: total,
          }))
        } catch (e) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            tipo: 'error', mensaje: String((e && e.message) || e),
          }))
        }
        return this
      }
      return doc
    }
    JsPDFCelular.prototype = Original.prototype
    Object.getOwnPropertyNames(Original).forEach(function (k) {
      if (k === 'prototype' || k === 'length' || k === 'name') return
      try { JsPDFCelular[k] = Original[k] } catch (e) { /* sólo lectura */ }
    })
    jspdf.jsPDF = JsPDFCelular
  }

  // ── 2) Rehacer una cotización guardada ────────────────────────────────────
  window.cargarCotizacion = function (datos, opciones) {
    opciones = opciones || {}
    try {
      var campos = (datos && datos.campos) || {}
      Object.keys(campos).forEach(function (id) {
        if (id === 'fecha' && opciones.fechaHoy) return // la fecha se rehace con hoy
        var el = document.getElementById(id)
        if (el) el.value = campos[id]
      })
      // Mostrar/ocultar el detalle de "Otros" según la condición de pago.
      var pago = document.getElementById('pago')
      var otros = document.getElementById('pago-otros')
      if (pago && otros) otros.classList.toggle('oculto', pago.value !== 'Otros')
      // Provincia (para la exención de Tierra del Fuego).
      var loc = document.getElementById('localidad')
      if (loc) {
        if (datos.provincia) loc.dataset.provincia = datos.provincia
        else delete loc.dataset.provincia
      }
      // Ítems: limpiar y reconstruir con agregarFila() (global de app.js).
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
          // El precio guardado ya está como se mostraba (con el 21% adentro si
          // era Consumidor final/Exento): se marca para que no se re-sume.
          u.dataset.ivaAplicado = '1'
        })
      }
      // Dejar el "estado previo" del recargo en sintonía con lo cargado, para que
      // un cambio posterior de IVA/localidad no re-aplique el 21% ya incluido.
      try { recargoUnitarioPrevio = recargoUnitarioActivo() } catch (e) { /* no global */ }
      if (typeof actualizarTotal === 'function') actualizarTotal()
    } catch (e) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        tipo: 'error', mensaje: 'cargar: ' + String((e && e.message) || e),
      }))
    }
  }

  // ── 3) Precargar el cliente desde la app ──────────────────────────────────
  window.prefillCliente = function (c) {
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

  // Avisar que el puente quedó listo (la app aprovecha para precargar/rehacer).
  window.ReactNativeWebView.postMessage(JSON.stringify({ tipo: 'listo' }))
})()
