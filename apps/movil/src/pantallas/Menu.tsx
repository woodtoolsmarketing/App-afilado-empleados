import { compararVersiones, espaciado } from '@woodtools/compartido'
import { useQuery } from '@tanstack/react-query'
import { Text, View } from 'react-native'

import { CeldaIndice, TarjetaConteo, TarjetaLider } from '../componentes/MenuInicio'
import { BarraPanel, Pantalla, Panel } from '../componentes/Pantalla'
import { Encabezado } from '../componentes/Encabezado'
import { usarSesion, VERSION_APP } from '../nucleo/sesion'
import { obtenerResumenDeHoy } from '../servicios/jornada'
import {
  notasPendientes as listarNotasPendientes,
  retirosParaAprobar,
} from '../servicios/notasPedido'
import { usarPermisos } from '../servicios/permisos'
import type { PropsPantalla } from '../navegacion/tipos'
import { hojaDeTema } from '../nucleo/tema'

/**
 * Menú principal: "el parte del día".
 *
 * La pantalla contesta una sola pregunta —¿qué hago hoy?—. Arriba va la BANDA
 * VIVA: VISITAS como líder a ancho completo (el conteo grande en rojo sobre la
 * regla de acero con el progreso real del recorrido) y, debajo, el par con
 * conteo (NOTAS y, para quien autoriza, RETIROS). Lo demás baja a un ÍNDICE
 * plano de dos columnas —sólo el rótulo, sin subtítulos— separado del trabajo de
 * hoy por el contraste elevado-vs-plano. El rojo es acento sobre las cantidades,
 * nunca pared (ver marca.ts y los componentes en MenuInicio).
 *
 * Degradación por permisos: cada opción se esconde si el rol no tiene su
 * función. Un rol sin VISITAS (pañol, vendedor interno) entra directo al índice.
 */
interface Opcion {
  t: string
  ir: () => void
}

/** Columnas del índice: un ítem impar al final ocupa el ancho completo. */
const COLUMNAS = 2

export function PantallaMenu({ navigation }: PropsPantalla<'Menu'>) {
  const estilos = usarEstilos()
  const perfil = usarSesion((s) => s.perfil)
  // Qué opciones ve este rol. La oficina lo configura desde el panel; admin ve
  // todo. Cada opción de abajo se esconde si el rol no tiene su función.
  const { puedeVer } = usarPermisos()

  const { data: resumen } = useQuery({
    queryKey: ['resumen-hoy', perfil?.id],
    queryFn: () => obtenerResumenDeHoy(perfil!.id),
    enabled: !!perfil,
    refetchOnWindowFocus: true,
  })
  // `undefined` mientras viaja el dato; `null` = cargado pero sin recorrido.
  const cargandoResumen = resumen === undefined
  const totalParadas = resumen?.total_paradas ?? 0
  const visitadas = resumen?.visitadas ?? 0
  // "Destinos por visitar": pendientes + en camino (lo que todavía no se
  // resolvió), igual que el conteo que mostraba el menú anterior.
  const porVisitar = resumen ? resumen.total_paradas - resumen.visitadas - resumen.no_visitadas : 0

  const { data: notas } = useQuery({
    queryKey: ['notas-pendientes'],
    queryFn: listarNotasPendientes,
    enabled: !!perfil,
  })

  // #2: los retiros esperando la firma. Sólo lo consulta quien autoriza (Ariel);
  // para el resto la RPC devuelve [] igual, pero ni se pregunta.
  const apruebaRetiros = perfil?.aprueba_retiros === true
  const { data: retiros } = useQuery({
    queryKey: ['retiros-para-aprobar'],
    queryFn: retirosParaAprobar,
    enabled: !!perfil && apruebaRetiros,
    refetchOnWindowFocus: true,
  })

  // El índice: todo lo que no es el trabajo en vivo de hoy. El orden agrupa por
  // cercanía a la calle (clientes y mapas antes que herramientas de venta).
  const indice: Opcion[] = []
  if (puedeVer('clientes_hoy'))
    indice.push({ t: 'CLIENTES DE HOY', ir: () => navigation.navigate('ClientesDelDia') })
  if (puedeVer('mapa_recorrido'))
    indice.push({ t: 'MAPA DE VISITAS', ir: () => navigation.navigate('Recorrido') })
  if (puedeVer('proximas_visitas'))
    indice.push({ t: 'PRÓXIMAS VISITAS', ir: () => navigation.navigate('CalendarioEnvios') })
  if (puedeVer('calendario'))
    indice.push({ t: 'CALENDARIO DE VISITAS', ir: () => navigation.navigate('CalendarioVisitas') })
  if (puedeVer('lista_semanal'))
    indice.push({ t: 'LISTA SEMANAL', ir: () => navigation.navigate('ListaSemanal') })
  // "MAPA" sólo en los APK con la clave de Google Maps (nativa, de 1.0.9 en
  // adelante): sin ella la vista del mapa congela la app, y el OTA no puede
  // falsear la versión nativa. Ver el historial de este archivo.
  if (compararVersiones(VERSION_APP, '1.0.9') >= 0 && puedeVer('mapa_clientes'))
    indice.push({ t: 'MAPA', ir: () => navigation.navigate('MapaClientes') })
  // Stock y Cotización no se gatean por la matriz todavía (sólo lectura / en
  // productización): al productizarlos se suma su `puedeVer`, como el resto.
  indice.push({ t: 'STOCK DISPONIBLE', ir: () => navigation.navigate('StockDisponible') })
  indice.push({ t: 'COTIZACIÓN', ir: () => navigation.navigate('HistorialCotizaciones') })
  if (puedeVer('ventas_datos_tecnicos'))
    indice.push({ t: 'DATOS TÉCNICOS', ir: () => navigation.navigate('CargarDatosTecnicos') })
  if (puedeVer('ventas_reporte_tecnico'))
    indice.push({ t: 'REPORTE TÉCNICO', ir: () => navigation.navigate('ReporteTecnicoVentas') })
  if (puedeVer('cobranzas'))
    indice.push({ t: 'COBRANZAS', ir: () => navigation.navigate('Cobranzas') })

  // El par callado del pie: la app y el contacto, separados del trabajo por el
  // único divisor. Es la única agrupación, porque es la única que codifica algo.
  const abajo: Opcion[] = []
  if (puedeVer('comunicacion_interna'))
    abajo.push({ t: 'COMUNICACIÓN INTERNA', ir: () => navigation.navigate('ComunicacionInterna') })
  abajo.push({ t: 'CONFIGURACIÓN', ir: () => navigation.navigate('Configuracion') })

  const verVisitas = puedeVer('visitas')
  const verNotas = puedeVer('notas_pedido')
  const hayBandaViva = verVisitas || verNotas || apruebaRetiros

  return (
    <Pantalla>
      <Encabezado />

      <Panel contentStyle={estilos.contenido}>
        <BarraPanel />

        {hayBandaViva ? (
          <View style={estilos.banda}>
            {verVisitas ? (
              <TarjetaLider
                cargando={cargandoResumen}
                total={totalParadas}
                visitadas={visitadas}
                pendientes={porVisitar}
                alTocar={() => navigation.navigate('Recorrido')}
              />
            ) : null}

            {verNotas || apruebaRetiros ? (
              <View style={estilos.par}>
                {verNotas ? (
                  <TarjetaConteo
                    titulo="NOTAS DE PEDIDO"
                    cargando={notas === undefined}
                    cantidad={notas?.length ?? 0}
                    unidad="por enviar"
                    vacio="Todo enviado"
                    alTocar={() => {
                      // Con notas por imprimir, derecho a la lista para imprimirlas;
                      // sin nada, al menú de notas como estaba.
                      if ((notas?.length ?? 0) > 0) navigation.navigate('NotasPendientes')
                      else navigation.navigate('NotasPedido')
                    }}
                  />
                ) : null}
                {apruebaRetiros ? (
                  <TarjetaConteo
                    titulo="RETIROS PARA AUTORIZAR"
                    cargando={retiros === undefined}
                    cantidad={retiros?.length ?? 0}
                    unidad="esperan tu firma"
                    vacio="Nada para autorizar"
                    tono="ambar"
                    alTocar={() => navigation.navigate('RetirosParaAprobar')}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={estilos.grilla}>
          {indice.map((o, i) => (
            <CeldaIndice
              key={o.t}
              titulo={o.t}
              ancho={i === indice.length - 1 && indice.length % COLUMNAS === 1 ? 'completa' : 'media'}
              alTocar={o.ir}
            />
          ))}
        </View>

        <View style={estilos.bloqueAbajo}>
          <View style={estilos.divisor} />
          <View style={estilos.grilla}>
            {abajo.map((o, i) => (
              <CeldaIndice
                key={o.t}
                titulo={o.t}
                ancho={i === abajo.length - 1 && abajo.length % COLUMNAS === 1 ? 'completa' : 'media'}
                alTocar={o.ir}
              />
            ))}
          </View>
        </View>

        <View style={estilos.pie}>
          <Text style={estilos.pieTexto}>WoodTools S.R.L.</Text>
          <Text style={estilos.pieTexto}>Uso interno</Text>
        </View>
      </Panel>
    </Pantalla>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenido: {
    gap: espaciado.base,
  },
  banda: {
    gap: espaciado.md,
  },
  par: {
    flexDirection: 'row',
    gap: espaciado.md,
  },
  grilla: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: espaciado.md,
  },
  bloqueAbajo: {
    gap: espaciado.md,
  },
  divisor: {
    height: 1,
    backgroundColor: t.colores.borde,
  },
  pie: {
    alignItems: 'center',
    paddingTop: espaciado.sm,
  },
  pieTexto: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaTenue,
    textAlign: 'center',
  },
}))
