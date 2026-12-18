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
    // El plazo es un <select> + casillero de días: guardamos el texto final
    // ("Inmediato" / "15 días"), no el value crudo del <select>.
    if (typeof textoPlazo === 'function') datos.campos['plazo'] = textoPlazo()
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
      // Plazo: pasó a ser <select> + casillero de días. Reconstruir desde el
      // texto guardado (cotizaciones viejas lo tienen como texto libre).
      var selPlazo = document.getElementById('plazo')
      var plazoDias = document.getElementById('plazo-dias')
      if (selPlazo && plazoDias) {
        var txtPlazo = ((campos['plazo'] || '') + '').trim()
        var prev = selPlazo.querySelector('option[value="__raw__"]')
        if (prev) prev.remove()
        // "15 días" / "7 dias" → captura el número; "Inmediato" o "a convenir" no matchea.
        var mDias = txtPlazo.match(/^(\d+)\s*d[ií]as?$/i)
        if (!txtPlazo || txtPlazo.toLowerCase() === 'inmediato') {
          selPlazo.value = 'Inmediato'
          plazoDias.value = ''
          plazoDias.classList.add('oculto')
        } else if (mDias) {
          selPlazo.value = 'dias'
          plazoDias.value = mDias[1] + ' días'
          plazoDias.classList.remove('oculto')
        } else {
          var oRaw = document.createElement('option')
          oRaw.value = '__raw__'
          oRaw.textContent = txtPlazo
          selPlazo.appendChild(oRaw)
          selPlazo.value = '__raw__'
          plazoDias.value = ''
          plazoDias.classList.add('oculto')
        }
      }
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

  // Normaliza el argumento de herramienta: un string (sólo descripción) o un
  // objeto { texto, unit, moneda } (descripción + precio al que se cotizó antes).
  function itemDe(arg) {
    if (typeof arg === 'string') return { texto: arg }
    return arg || {}
  }

  function recalc() {
    try { if (typeof actualizarTotal === 'function') actualizarTotal() } catch (e) { /* no global */ }
  }

  // Pone la descripción y, si viene, el precio unitario + moneda en una fila.
  // El precio se carga como PRE-IVA (sin ivaAplicado): el cotizador le suma el
  // 21% igual que a un precio tipeado a mano. En Consumidor final / Exento se
  // pliega el 21% en el unitario (aplicarIvaEnUnitario); en Responsable inscripto
  // el 21% va en el total. El vendedor igual revisa el precio.
  function ponerEnFila(fila, it) {
    if (!fila) return
    var d = fila.querySelector('.inp-desc')
    if (d) {
      d.value = it.texto || ''
      d.dispatchEvent(new Event('input', { bubbles: true }))
    }
    var tienePrecio = it.unit != null && String(it.unit) !== ''
    if (tienePrecio) {
      var u = fila.querySelector('.inp-unit')
      if (u) {
        delete u.dataset.ivaAplicado
        var n = Number(it.unit)
        u.value = typeof numeroAInput === 'function' && isFinite(n) ? numeroAInput(n) : String(it.unit)
        var m = fila.querySelector('.inp-moneda')
        if (m && it.moneda) m.value = it.moneda
        try { if (typeof aplicarIvaEnUnitario === 'function') aplicarIvaEnUnitario(u) } catch (e) { /* no global */ }
      }
    }
  }

  // Primera herramienta: en el primer ítem (si está vacío). String u objeto.
  function prefillHerramienta(arg) {
    try {
      var it = itemDe(arg)
      var c = document.getElementById('cuerpo-items')
      var r = c && c.rows[0]
      var d = r && r.querySelector('.inp-desc')
      if (r && d && !d.value) {
        ponerEnFila(r, it)
        recalc()
      }
    } catch (e) { /* comodidad */ }
  }

  // Varias herramientas de una: la primera en el primer ítem, el resto como
  // filas nuevas (cada una con su precio si lo tiene).
  function prefillHerramientas(items) {
    try {
      ;(items || []).forEach(function (arg, i) {
        if (i === 0) prefillHerramienta(arg)
        else agregarHerramienta(arg)
      })
    } catch (e) { /* comodidad */ }
  }

  // Agrega UNA herramienta como fila nueva del cotizador (al registrar otra
  // herramienta desde la cotización). Si la única fila está vacía, la usa.
  function agregarHerramienta(arg) {
    try {
      var it = itemDe(arg)
      var c = document.getElementById('cuerpo-items')
      if (!c || typeof agregarFila !== 'function') return
      var primera = c.rows[0]
      var descPrimera = primera && primera.querySelector('.inp-desc')
      if (c.rows.length === 1 && descPrimera && !descPrimera.value) {
        ponerEnFila(primera, it)
      } else {
        agregarFila()
        ponerEnFila(c.rows[c.rows.length - 1], it)
      }
      recalc()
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
      case 'prefillHerramienta': prefillHerramienta(m.item != null ? m.item : m.texto); break
      case 'prefillHerramientas': prefillHerramientas(m.items); break
      case 'agregarHerramienta': agregarHerramienta(m.item != null ? m.item : m.texto); break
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
