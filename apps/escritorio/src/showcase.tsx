import { useState } from 'react'
import ReactDOM from 'react-dom/client'
import './estilos.css'
import { Icono, type NombreIcono } from './componentes/Iconos'

/**
 * Vista previa del sistema de diseño del panel (dev-only, no entra al build de
 * producción). Renderiza el estilos.css real con todos los componentes, para
 * verificar el rediseño sin necesidad de iniciar sesión.
 */

const NAV: Array<{ icono: NombreIcono; texto: string; globo?: number; activo?: boolean }> = [
  { icono: 'tablero', texto: 'Tablero', activo: true },
  { icono: 'datos-tecnicos', texto: 'Cargar datos técnicos' },
  { icono: 'reporte-tecnico', texto: 'Reporte técnico' },
  { icono: 'cotizacion', texto: 'Cotización' },
  { icono: 'navegacion', texto: 'Mapa en vivo' },
  { icono: 'mapa', texto: 'Mapa' },
  { icono: 'notas', texto: 'Notas de pedido', globo: 3 },
  { icono: 'cola-impresion', texto: 'Cola de impresión', globo: 1 },
  { icono: 'roles-visita', texto: 'Roles de visita' },
  { icono: 'cobranzas', texto: 'Cobranzas de los vendedores' },
  { icono: 'rol-maestro', texto: 'Rol maestro' },
  { icono: 'clientes', texto: 'Clientes' },
  { icono: 'clientes-nuevos', texto: 'Clientes a confirmar', globo: 2 },
  { icono: 'cambios-direccion', texto: 'Cambios de dirección', globo: 5 },
  { icono: 'lugares-entrega', texto: 'Lugares de entrega a cargar' },
  { icono: 'usuarios', texto: 'Usuarios', globo: 4 },
  { icono: 'permisos', texto: 'Permisos' },
  { icono: 'a-confirmar', texto: 'A confirmar', globo: 7 },
  { icono: 'problemas', texto: 'Problemas', globo: 2 },
  { icono: 'actualizaciones', texto: 'Actualizaciones' },
]

function Showcase() {
  const [activo, setActivo] = useState('Tablero')
  const [vista, setVista] = useState<'panel' | 'ingreso'>('panel')

  if (vista === 'ingreso') {
    return (
      <div className="ingreso">
        <form onSubmit={(e) => e.preventDefault()}>
          <div className="logo" style={{ display: 'grid', placeItems: 'center', minHeight: 70, fontFamily: 'var(--fuente-titulo)', fontWeight: 800, color: 'var(--rojo)', fontSize: 28 }}>
            WOODTOOLS
          </div>
          <h1>Panel de administración</h1>
          <p className="subtitulo">Entrá con tu usuario de oficina</p>
          <div className="campo">
            <label>Correo</label>
            <input type="email" placeholder="vos@woodtools.com.ar" defaultValue="oficina@woodtools.com.ar" />
          </div>
          <div className="campo">
            <label>Contraseña</label>
            <input type="password" placeholder="••••••••" defaultValue="demo1234" />
          </div>
          <button className="primario" style={{ width: '100%' }} type="submit">
            Iniciar sesión
          </button>
          <p style={{ textAlign: 'center', marginTop: 16 }}>
            <a href="#" style={{ color: 'var(--azul)', fontWeight: 600 }}>
              Olvidé mi contraseña
            </a>
          </p>
          <p style={{ textAlign: 'center', marginTop: 20 }}>
            <button className="chico" type="button" onClick={() => setVista('panel')}>
              ← Ver el panel
            </button>
          </p>
        </form>
      </div>
    )
  }

  return (
    <div className="marco">
      {/* ── Barra lateral ─────────────────────────────────────────────── */}
      <nav className="barra-lateral">
        <div className="marca-lateral">
          WOODTOOLS
          <small>Panel de administración</small>
        </div>

        <div className="selector-impresora">
          <div className="selector-impresora-titulo">Impresora a utilizar</div>
          <button className="selector-impresora-boton" type="button">
            <span className="selector-impresora-nombre">EPSON L3250 (oficina)</span>
            <span className="selector-impresora-flecha">▼</span>
          </button>
        </div>

        <div className="barra-lateral-lista">
          {NAV.map((e) => (
            <a
              key={e.texto}
              href="#"
              onClick={(ev) => {
                ev.preventDefault()
                setActivo(e.texto)
              }}
              className={`enlace-lateral${activo === e.texto ? ' activo' : ''}`}
            >
              <span className="enlace-lateral-icono">
                <Icono nombre={e.icono} tamano={19} />
              </span>
              {e.texto}
              {e.globo ? <span className="globo">{e.globo}</span> : null}
            </a>
          ))}
        </div>

        <div className="barra-lateral-pie">
          <div className="barra-lateral-usuario">
            Administrador Master
            <br />
            <span style={{ textTransform: 'capitalize' }}>administrador</span>
          </div>
          <button className="chico boton-salir" type="button">
            <Icono nombre="salir" tamano={16} /> Cerrar sesión
          </button>
        </div>
      </nav>

      {/* ── Contenido ─────────────────────────────────────────────────── */}
      <main className="contenido">
        <div className="encabezado-pagina">
          <div>
            <h1>{activo}</h1>
            <p>Vista previa del rediseño · {new Date().toLocaleDateString('es-AR')}</p>
          </div>
          <div className="acciones">
            <button className="primario">
              <Icono nombre="agregar" tamano={16} /> Nuevo
            </button>
            <button>
              <Icono nombre="descargar" tamano={16} /> Exportar
            </button>
            <button>
              <Icono nombre="imprimir" tamano={16} /> Imprimir
            </button>
          </div>
        </div>

        {/* Switch de vista */}
        <div className="aviso">
          Esto es la <strong>vista previa del rediseño</strong> del panel, con el estilos.css real.{' '}
          <button className="chico" onClick={() => setVista('ingreso')} style={{ marginLeft: 8 }}>
            Ver pantalla de ingreso →
          </button>
        </div>

        {/* Indicadores */}
        <div className="rejilla" style={{ marginBottom: 18 }}>
          {[
            { valor: '128', etiqueta: 'Notas del día' },
            { valor: '36', etiqueta: 'Clientes visitados' },
            { valor: '$ 1.645', etiqueta: 'Dólar oficial' },
            { valor: '7', etiqueta: 'A confirmar' },
          ].map((i) => (
            <div className="indicador" key={i.etiqueta}>
              <div className="valor">{i.valor}</div>
              <div className="etiqueta">{i.etiqueta}</div>
            </div>
          ))}
        </div>

        {/* Tabla dentro de tarjeta */}
        <div className="tarjeta">
          <h2>Últimas notas de pedido</h2>
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Cliente</th>
                <th>Vendedor</th>
                <th>Total</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {[
                { c: '10234', cl: 'Carpintería El Roble', v: 'Ariel', t: '$ 84.500', e: <span className="pastilla verde">Impresa</span> },
                { c: '10235', cl: 'Maderera San Juan', v: 'Gerardo', t: '$ 12.900', e: <span className="pastilla ambar">Pendiente</span> },
                { c: '10236', cl: 'Aberturas del Sur', v: 'Ariel', t: '$ 0', e: <span className="pastilla roja">Sin cliente</span> },
                { c: '10237', cl: 'Mueblería Norte', v: 'Luján', t: '$ 45.200', e: <span className="pastilla azul">En cola</span> },
              ].map((r) => (
                <tr key={r.c}>
                  <td>
                    <strong>{r.c}</strong>
                  </td>
                  <td>{r.cl}</td>
                  <td>{r.v}</td>
                  <td>{r.t}</td>
                  <td>{r.e}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Formulario + botones */}
        <div className="tarjeta">
          <h2>Cargar datos técnicos</h2>
          <div className="fila">
            <div className="campo">
              <label>Cliente</label>
              <input placeholder="Código, razón social o CUIT" />
            </div>
            <div className="campo">
              <label>Tipo de herramienta</label>
              <select defaultValue="sierra">
                <option value="sierra">Sierra</option>
                <option value="fresa">Fresa</option>
                <option value="mecha">Mecha</option>
              </select>
            </div>
          </div>
          <div className="campo">
            <label>Descripción</label>
            <textarea rows={2} placeholder="Qué es la herramienta" />
          </div>
          <div className="acciones">
            <button className="primario">Guardar ficha</button>
            <button>Guardar y cotizar</button>
            <button className="rojo">Acción de marca</button>
            <button className="peligro">
              <Icono nombre="papelera" tamano={15} /> Eliminar
            </button>
            <button className="chico">Chico</button>
            <button disabled>Deshabilitado</button>
          </div>
        </div>

        {/* Avisos */}
        <div className="tarjeta">
          <h2>Avisos</h2>
          <div className="aviso">Información: el dólar se actualizó a las 16:30.</div>
          <div className="aviso exito">Éxito: la nota se imprimió correctamente.</div>
          <div className="aviso atencion">Atención: hay 7 artículos a confirmar precio.</div>
          <div className="aviso error">Error: no se pudo conectar con la impresora.</div>
        </div>

        {/* Pastillas + estado vacío */}
        <div className="confirmar-grilla">
          <div className="tarjeta" style={{ margin: 0 }}>
            <h2>Pastillas de estado</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="pastilla gris">Gris</span>
              <span className="pastilla verde">Verde</span>
              <span className="pastilla roja">Roja</span>
              <span className="pastilla ambar">Ámbar</span>
              <span className="pastilla azul">Azul</span>
            </div>
            <p className="vacio">No hay nada pendiente por acá. 🎉</p>
          </div>
          <div className="confirmar-accion">
            <div className="confirmar-rotulo">Confirmar cliente</div>
            <input placeholder="Código definitivo" />
            <button className="primario">Confirmar</button>
            <button>Rechazar</button>
          </div>
        </div>
      </main>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('raiz-showcase')!).render(<Showcase />)
