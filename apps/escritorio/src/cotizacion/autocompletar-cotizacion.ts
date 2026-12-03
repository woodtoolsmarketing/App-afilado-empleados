// Autocompletar de la cotización en el PANEL, INYECTADO EN RUNTIME en el iframe
// (no se hornea en el HTML empaquetado). Espejo del de apps/movil, pero hablando
// por postMessage con la ventana PADRE (como el puente web) en vez de con
// window.ReactNativeWebView. El padre lo inyecta appendeando un <script> al
// documento del iframe (srcDoc = mismo origen) cuando el puente ya está listo.
//
//  · CLIENTE: al tipear en #senores o #cuit-cliente → desplegable de clientes
//    (razón social · #código · CUIT · localidad). Al elegir, precarga la ficha
//    (reusa window.prefillCliente, que el puente web expone) + provincia/país.
//  · HERRAMIENTA: al tipear en la descripción de un ítem (.inp-desc) → catálogo
//    (código · descripción · precio). Al elegir, completa descripción, moneda y
//    precio (neto de lista; no marca ivaAplicado, el form suma el 21% si va).
//
// TODO editable: sólo rellena; el usuario puede pisar cualquier campo.
//
// Canal con el panel:
//  · pide:     window.parent.postMessage({ tipo:'buscarCliente'|'buscarArticulo', q, reqId })
//  · responde: el panel postMessage-ea al iframe { tipo:'resultadoBusqueda', reqId, resultados }

export const AUTOCOMPLETAR_JS = `(function(){
  if (window.parent === window) return;      // sólo embebido en el panel
  if (window.__acListo) return; window.__acListo = true;

  // ── canal pedido/respuesta ──────────────────────────────────────────────
  var pendientes = {}, seq = 0;
  window.__pedirBusqueda = function(tipo, q){
    return new Promise(function(resolve){
      var reqId = 'b' + (++seq);
      pendientes[reqId] = resolve;
      window.parent.postMessage({ tipo: tipo, q: q, reqId: reqId }, '*');
      setTimeout(function(){ if (pendientes[reqId]){ var r = pendientes[reqId]; delete pendientes[reqId]; r([]); } }, 8000);
    });
  };
  window.__responderBusqueda = function(reqId, resultados){
    var r = pendientes[reqId]; if (!r) return; delete pendientes[reqId]; r(resultados || []);
  };
  window.addEventListener('message', function(e){
    var m = e.data; if (!m || typeof m !== 'object' || m.tipo !== 'resultadoBusqueda') return;
    window.__responderBusqueda(m.reqId, m.resultados);
  });

  // ── desplegable (uno solo, compartido) ──────────────────────────────────
  var caja = document.createElement('div');
  caja.id = '__ac_caja';
  caja.style.cssText = 'position:fixed;z-index:99999;background:#fff;border:1px solid #bbb;border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.2);max-height:42vh;overflow-y:auto;font-size:14px;display:none';
  document.body.appendChild(caja);
  var ancla = null;

  function ocultar(){ caja.style.display='none'; caja.innerHTML=''; ancla=null; }
  function posicionar(input){
    var r = input.getBoundingClientRect();
    var ancho = Math.max(r.width, 260);
    caja.style.left = Math.max(4, Math.min(r.left, window.innerWidth - ancho - 4)) + 'px';
    caja.style.width = ancho + 'px';
    var abajo = window.innerHeight - r.bottom;
    if (abajo < 180 && r.top > 200){
      caja.style.top = ''; caja.style.bottom = (window.innerHeight - r.top + 2) + 'px';
    } else {
      caja.style.bottom = ''; caja.style.top = (r.bottom + 2) + 'px';
    }
  }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function pintar(filas, alElegir){
    caja.innerHTML = '';
    if (!filas.length){ ocultar(); return; }
    filas.forEach(function(f){
      var el = document.createElement('div');
      el.style.cssText = 'padding:8px 11px;border-bottom:1px solid #eee;cursor:pointer';
      el.innerHTML = f.html;
      el.addEventListener('mouseover', function(){ el.style.background = '#f1f5f9'; });
      el.addEventListener('mouseout', function(){ el.style.background = '#fff'; });
      el.addEventListener('mousedown', function(e){ e.preventDefault(); alElegir(f.dato); ocultar(); });
      caja.appendChild(el);
    });
    caja.style.display = 'block';
  }

  // ── CLIENTE ─────────────────────────────────────────────────────────────
  function filaCliente(c){
    var sub = ['#'+esc(c.codigo), c.cuit?esc(c.cuit):'', c.localidad?esc(c.localidad):''].filter(Boolean).join(' · ');
    return { html: '<div style="font-weight:600;color:#111">'+esc(c.razon_social)+'</div><div style="color:#666;font-size:12px;margin-top:1px">'+sub+'</div>', dato: c };
  }
  function elegirCliente(c){
    try {
      if (typeof window.prefillCliente === 'function'){
        window.prefillCliente({ senores:c.razon_social, cuit:c.cuit, domicilio:c.direccion, localidad:c.localidad, atsr:c.contacto_nombre });
      }
      var loc = document.getElementById('localidad');
      if (loc && c.provincia) loc.dataset.provincia = c.provincia;
      var pais = document.getElementById('pais');
      if (pais && !pais.value) pais.value = 'Argentina';
      // NO disparamos 'input' en localidad/pais: esos campos tienen su propio
      // sugeridor en el cotizador y se abriría solo, tapando el I.V.A. tras elegir.
      // prefillCliente ya les puso el .value (form vanilla, con eso alcanza).
      ['senores','cuit-cliente','domicilio'].forEach(function(id){
        var el = document.getElementById(id); if (el) el.dispatchEvent(new Event('input',{bubbles:true}));
      });
    } catch(e){}
  }

  // ── HERRAMIENTA ─────────────────────────────────────────────────────────
  function filaArticulo(a){
    var precio = a.sin_precio ? 'a cotizar' : (a.moneda==='USD'?'US$ ':'$ ') + a.precio;
    var sub = [a.medida?esc(a.medida):'', esc(precio)].filter(Boolean).join(' · ');
    return { html: '<div style="font-weight:600;color:#111">'+esc(a.codigo)+' · '+esc(a.descripcion)+'</div><div style="color:#666;font-size:12px;margin-top:1px">'+sub+'</div>', dato: a };
  }
  function elegirArticulo(input, a){
    try {
      var fila = input.closest('tr'); if (!fila) return;
      var desc = fila.querySelector('.inp-desc');
      var mon = fila.querySelector('.inp-moneda');
      var unit = fila.querySelector('.inp-unit');
      if (desc){ desc.value = a.codigo + ' · ' + a.descripcion; desc.dispatchEvent(new Event('input',{bubbles:true})); }
      if (mon){ mon.value = (a.moneda==='USD') ? 'U$' : '$'; mon.dispatchEvent(new Event('change',{bubbles:true})); mon.dispatchEvent(new Event('input',{bubbles:true})); }
      if (unit){
        unit.value = a.sin_precio ? '' : String(a.precio);
        try { delete unit.dataset.ivaAplicado; } catch(e){}
        unit.dispatchEvent(new Event('input',{bubbles:true}));
      }
    } catch(e){}
  }

  // ── debounce + enganches ────────────────────────────────────────────────
  function deb(fn, ms){ var t; return function(){ var a=arguments, c=this; clearTimeout(t); t=setTimeout(function(){ fn.apply(c,a); }, ms); }; }
  function buscar(tipo, input, aFila, alElegir){
    var q = (input.value||'').trim();
    if (q.length < 2){ ocultar(); return; }
    ancla = input; posicionar(input);
    window.__pedirBusqueda(tipo, q).then(function(res){
      if (ancla !== input) return;
      posicionar(input);
      pintar((res||[]).map(aFila), alElegir);
    });
  }

  var buscarCli = deb(function(input){ buscar('buscarCliente', input, filaCliente, elegirCliente); }, 320);
  ['senores','cuit-cliente'].forEach(function(id){
    var input = document.getElementById(id); if (!input) return;
    input.setAttribute('autocomplete','off');
    // Sólo el tecleo REAL abre la lista. El 'input' sintético que dispara
    // elegirCliente (para que el form recalcule) tiene isTrusted=false → se
    // ignora, si no la lista se reabre sola sobre el campo recién cargado.
    input.addEventListener('input', function(e){ if (e && e.isTrusted === false) return; buscarCli(input); });
    input.addEventListener('blur', function(){ setTimeout(function(){ if (ancla===input) ocultar(); }, 180); });
  });

  var cuerpo = document.getElementById('cuerpo-items');
  if (cuerpo){
    var buscarArt = deb(function(input){ buscar('buscarArticulo', input, filaArticulo, function(a){ elegirArticulo(input, a); }); }, 320);
    cuerpo.addEventListener('input', function(e){
      if (e && e.isTrusted === false) return;   // idem: el 'input' sintético de elegirArticulo no re-busca
      var t = e.target; if (t && t.classList && t.classList.contains('inp-desc')) buscarArt(t);
    });
    cuerpo.addEventListener('blur', function(e){
      var t = e.target; if (t && t.classList && t.classList.contains('inp-desc')) setTimeout(function(){ if (ancla===t) ocultar(); }, 180);
    }, true);
  }

  var hoja = document.querySelector('.hoja');
  (hoja || window).addEventListener('scroll', function(){ if (caja.style.display==='block' && ancla) posicionar(ancla); }, true);
  document.addEventListener('mousedown', function(e){ if (caja.style.display==='block' && !caja.contains(e.target) && e.target!==ancla) ocultar(); }, true);
})();
true;`
