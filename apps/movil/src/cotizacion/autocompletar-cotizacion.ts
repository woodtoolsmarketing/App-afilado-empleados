// Autocompletar de la cotización, INYECTADO EN RUNTIME en el WebView (no se
// hornea en el HTML empaquetado, así no hay que regenerar web-cotizacion-
// empaquetada.ts ni tener a mano el proyecto externo). Se inyecta una sola vez,
// cuando el puente ya está listo (window.prefillCliente existe).
//
// Qué hace:
//  · CLIENTE: al tipear en #senores o #cuit-cliente, muestra un desplegable con
//    los clientes que matchean (razón social · #código · CUIT · localidad). Al
//    elegir, precarga la ficha (reusa window.prefillCliente) + provincia/país.
//  · HERRAMIENTA: al tipear en la descripción de un ítem (.inp-desc), muestra el
//    catálogo (código · descripción · precio). Al elegir, completa descripción,
//    moneda y precio. NO marca ivaAplicado: el precio es neto de lista y el form
//    le suma el 21% si corresponde.
//
// TODO queda EDITABLE: el autocompletar sólo rellena los inputs; el vendedor
// puede pisar cualquier campo después.
//
// Canal con la app (window.ReactNativeWebView):
//  · pide:     postMessage({ tipo:'buscarCliente'|'buscarArticulo', q, reqId })
//  · responde: la app inyecta window.__responderBusqueda(reqId, resultados)

export const AUTOCOMPLETAR_JS = `(function(){
  if (!window.ReactNativeWebView) return;
  if (window.__acListo) return; window.__acListo = true;

  // ── canal pedido/respuesta ──────────────────────────────────────────────
  var pendientes = {}, seq = 0;
  window.__pedirBusqueda = function(tipo, q){
    return new Promise(function(resolve){
      var reqId = 'b' + (++seq);
      pendientes[reqId] = resolve;
      window.ReactNativeWebView.postMessage(JSON.stringify({ tipo: tipo, q: q, reqId: reqId }));
      setTimeout(function(){ if (pendientes[reqId]){ var r = pendientes[reqId]; delete pendientes[reqId]; r([]); } }, 8000);
    });
  };
  window.__responderBusqueda = function(reqId, resultados){
    var r = pendientes[reqId]; if (!r) return; delete pendientes[reqId]; r(resultados || []);
  };

  // ── desplegable (uno solo, compartido) ──────────────────────────────────
  var caja = document.createElement('div');
  caja.id = '__ac_caja';
  caja.style.cssText = 'position:fixed;z-index:9999;background:#fff;border:1px solid #bbb;border-radius:6px;box-shadow:0 6px 18px rgba(0,0,0,.2);max-height:42vh;overflow-y:auto;-webkit-overflow-scrolling:touch;font-size:15px;display:none';
  document.body.appendChild(caja);
  var ancla = null;

  function ocultar(){ caja.style.display='none'; caja.innerHTML=''; ancla=null; }
  function posicionar(input){
    var r = input.getBoundingClientRect();
    var ancho = Math.max(r.width, 240);
    caja.style.left = Math.max(4, Math.min(r.left, window.innerWidth - ancho - 4)) + 'px';
    caja.style.width = ancho + 'px';
    // Abajo del campo; si no entra (teclado/borde), arriba.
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
      el.style.cssText = 'padding:10px 12px;border-bottom:1px solid #eee;cursor:pointer';
      el.innerHTML = f.html;
      var elegir = function(e){ e.preventDefault(); e.stopPropagation(); alElegir(f.dato); ocultar(); };
      el.addEventListener('mousedown', elegir);
      el.addEventListener('touchstart', elegir, { passive:false });
      caja.appendChild(el);
    });
    caja.style.display = 'block';
  }

  // ── CLIENTE ─────────────────────────────────────────────────────────────
  function filaCliente(c){
    var sub = ['#'+esc(c.codigo), c.cuit?esc(c.cuit):'', c.localidad?esc(c.localidad):''].filter(Boolean).join(' · ');
    return { html: '<div style="font-weight:600;color:#111">'+esc(c.razon_social)+'</div><div style="color:#666;font-size:13px;margin-top:1px">'+sub+'</div>', dato: c };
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
    return { html: '<div style="font-weight:600;color:#111">'+esc(a.codigo)+' · '+esc(a.descripcion)+'</div><div style="color:#666;font-size:13px;margin-top:1px">'+sub+'</div>', dato: a };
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
        // El precio es NETO de lista: no se marca ivaAplicado para que el form
        // sume el 21% cuando corresponde (Consumidor final/Exento).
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
      if (ancla !== input) return;      // el foco ya se fue a otro campo
      posicionar(input);
      pintar((res||[]).map(aFila), alElegir);
    });
  }

  var buscarCli = deb(function(input){ buscar('buscarCliente', input, filaCliente, elegirCliente); }, 350);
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
    var buscarArt = deb(function(input){ buscar('buscarArticulo', input, filaArticulo, function(a){ elegirArticulo(input, a); }); }, 350);
    cuerpo.addEventListener('input', function(e){
      if (e && e.isTrusted === false) return;   // idem: el 'input' sintético de elegirArticulo no re-busca
      var t = e.target; if (t && t.classList && t.classList.contains('inp-desc')) buscarArt(t);
    });
    cuerpo.addEventListener('blur', function(e){
      var t = e.target; if (t && t.classList && t.classList.contains('inp-desc')) setTimeout(function(){ if (ancla===t) ocultar(); }, 180);
    }, true);
  }

  // Reposicionar/cerrar al mover la hoja o tocar afuera.
  var hoja = document.querySelector('.hoja');
  (hoja || window).addEventListener('scroll', function(){ if (caja.style.display==='block' && ancla) posicionar(ancla); }, true);
  document.addEventListener('mousedown', function(e){ if (caja.style.display==='block' && !caja.contains(e.target) && e.target!==ancla) ocultar(); }, true);
})();
true;`
