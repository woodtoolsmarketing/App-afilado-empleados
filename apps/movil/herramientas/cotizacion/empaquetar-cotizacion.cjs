// Genera apps/movil/src/cotizacion/web-cotizacion-empaquetada.ts: el cotizador
// web (el mismo de proyecto-cotización) metido en UN string autocontenido, para
// que el WebView lo cargue sin archivos sueltos, con MI puente nativo adentro.
//
// El origen es el proyecto externo `proyecto-cotización}` (fuera del monorepo).
// Se toca su `js/app.js` una vez y cambia en la web, la PC y la app. Para
// regenerar acá: node apps/movil/herramientas/cotizacion/empaquetar-cotizacion.cjs
// (o con COTIZACION_SRC=/otra/ruta si el proyecto está en otro lado).
//
// Es el ESPEJO de proyecto-cotización}/movil/scripts/empaquetar_web.js: misma
// lógica de embebido, cambiando sólo el puente (puente-cotizacion.js, que además
// del PDF manda los datos y sabe rehacer) y la salida (un módulo .ts).

const fs = require('fs')
const path = require('path')

const RAIZ_WEB =
  process.env.COTIZACION_SRC ||
  path.join('C:', 'Users', 'WoodTools-02', 'Desktop', 'vscode', 'proyecto-cotización}')
const PUENTE = path.join(__dirname, 'puente-cotizacion.js')
const SALIDA = path.join(__dirname, '..', '..', 'src', 'cotizacion', 'web-cotizacion-empaquetada.ts')

const leer = (...partes) => fs.readFileSync(path.join(RAIZ_WEB, ...partes), 'utf8')

// Mismo orden que en index.html: app.js necesita que jsPDF y los datos ya estén.
const SCRIPTS = [
  ['js', 'lib', 'jspdf.umd.min.js'],
  ['js', 'lib', 'jspdf.plugin.autotable.min.js'],
  ['js', 'logos.js'],
  ['js', 'paises.js'],
  ['js', 'localidades_ar.js'],
  ['js', 'app.js'],
]

// El parser de HTML corta un <script> en el primer "</script" que ve, aunque esté
// dentro de un string. "<\/script" es idéntico para el motor de JS y no lo corta.
const escaparCierre = (codigo) => codigo.replace(/<\/script/gi, '<\\/script')

const reemplazar = (html, buscado, contenido, queEs) => {
  const apariciones = html.split(buscado).length - 1
  if (apariciones === 0) {
    throw new Error('No encontré ' + queEs + ' (buscaba: ' + buscado + ').')
  }
  if (apariciones > 1) {
    throw new Error(queEs + ' aparece ' + apariciones + ' veces (buscaba: ' + buscado + ').')
  }
  return html.replace(buscado, () => contenido)
}

const PUENTE_PDF =
  '<script>\n' + escaparCierre(fs.readFileSync(PUENTE, 'utf8')) + '\n<' + '/script>'

let html = leer('index.html')

// 1) La hoja de estilos, embebida.
html = reemplazar(
  html,
  '<link rel="stylesheet" href="css/styles.css">',
  '<style>\n' + leer('css', 'styles.css') + '\n</style>',
  'la etiqueta del CSS',
)

// 2) El favicon apunta a un archivo que no se empaqueta; en una app no se usa.
html = html.replace(/[ \t]*<link rel="icon"[^>]*>\n?/, '')

// 3) Los logos de la cabecera: se reusan los que ya están en base64 para el PDF.
const logos = new Function(
  leer('js', 'logos.js') + '\nreturn { LOGO_WOODTOOLS, LOGO_DIAMANTE };',
)()
html = reemplazar(html, 'src="Imagenes/WoodTools.png"', 'src="' + logos.LOGO_WOODTOOLS + '"', 'el logo de WoodTools')
html = reemplazar(html, 'src="Imagenes/WoodTools Diamante.png"', 'src="' + logos.LOGO_DIAMANTE + '"', 'el logo Diamante')

// 4) El puente va último, para que jsPDF ya exista. Se inserta mientras </body>
//    todavía es único (antes de embeber las librerías, que traen otros </body>).
html = reemplazar(html, '</body>', PUENTE_PDF + '\n</body>', 'el cierre de <body>')

// 5) Cada <script src="..."> pasa a ser el código escrito ahí mismo.
for (const partes of SCRIPTS) {
  const etiqueta = '<script src="' + partes.join('/') + '"></script>'
  html = reemplazar(html, etiqueta, '<script>\n' + escaparCierre(leer(...partes)) + '\n</script>', 'el script ' + partes.join('/'))
}

fs.mkdirSync(path.dirname(SALIDA), { recursive: true })
fs.writeFileSync(
  SALIDA,
  '// ARCHIVO GENERADO — no editarlo a mano.\n' +
    '// Lo produce apps/movil/herramientas/cotizacion/empaquetar-cotizacion.cjs a\n' +
    '// partir del proyecto-cotización externo. Para regenerarlo: ver ese script.\n' +
    '/* eslint-disable */\n' +
    'export const HTML_COTIZACION: string = ' + JSON.stringify(html) + '\n',
)

console.log('web-cotizacion-empaquetada.ts: ' + (Buffer.byteLength(html) / 1024).toFixed(0) + ' KB de HTML autocontenido.')
