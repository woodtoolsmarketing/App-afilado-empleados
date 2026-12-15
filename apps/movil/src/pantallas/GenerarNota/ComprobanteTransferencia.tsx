import { espaciado, radios, TOQUE_MINIMO } from '@woodtools/compartido'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { hojaDeTema } from '../../nucleo/tema'
import {
  elegirComprobantesDeGaleria,
  elegirPdfComprobante,
  MAX_COMPROBANTES,
  sacarComprobanteConCamara,
  type ComprobanteElegido,
  type ResultadoComprobantes,
} from '../../servicios/comprobanteNota'

const LADO_MINIATURA = 78
const BORDE = 2
const LADO_QUITAR = 24
const RADIO_QUITAR = 12
const OPACIDAD_INHABIL = 0.4
const HIT_SLOP = 8

/**
 * "COMPROBANTE DE LA TRANSFERENCIA (OPCIONAL)".
 *
 * Aparece sólo cuando la condición de venta es transferencia bancaria. Deja
 * adjuntar una foto (cámara o galería) o un PDF del comprobante del pago. Es
 * opcional y NO bloquea emitir: el componente sólo junta lo elegido y se lo
 * pasa al padre con `onCambio`; la subida la hace el padre, best-effort,
 * después de crear la nota.
 *
 * Tiene su propio estado en vez de levantarlo al formulario gigante: lo único
 * que el padre necesita es la lista para subirla al terminar, y eso viaja por
 * `onCambio`. Al cambiar la condición a otra cosa el componente se desmonta y
 * la lista queda en blanco, que es lo correcto: el comprobante es de la
 * transferencia.
 */
export function ComprobanteTransferencia({
  onCambio,
}: {
  onCambio: (comprobantes: ComprobanteElegido[]) => void
}) {
  const estilos = usarEstilos()
  const [comprobantes, setComprobantes] = useState<ComprobanteElegido[]>([])

  // Le avisa al padre la lista actual, incluido el montaje (lista vacía): así
  // si el vendedor había elegido un comprobante, cambió a otra condición y
  // volvió a transferencia, el padre arranca en blanco en vez de arrastrar lo
  // viejo. Es la única fuente: los handlers sólo tocan el estado.
  useEffect(() => {
    onCambio(comprobantes)
    // onCambio queda afuera a propósito: el padre lo recrea en cada render y
    // meterlo acá dispararía el aviso en cada render del formulario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comprobantes])

  const lleno = comprobantes.length >= MAX_COMPROBANTES

  function aplicar(nuevos: ComprobanteElegido[]) {
    setComprobantes([...comprobantes, ...nuevos].slice(0, MAX_COMPROBANTES))
  }

  function manejar(resultado: ResultadoComprobantes, titulo: string) {
    if (!resultado.ok) {
      Alert.alert(titulo, resultado.motivo)
      return
    }
    if (resultado.elegidos.length > 0) aplicar(resultado.elegidos)
  }

  async function conCamara() {
    if (lleno) return
    manejar(await sacarComprobanteConCamara(), 'Cámara')
  }

  async function deGaleria() {
    const libres = MAX_COMPROBANTES - comprobantes.length
    if (libres <= 0) return
    manejar(await elegirComprobantesDeGaleria(libres), 'Fotos')
  }

  async function dePdf() {
    if (lleno) return
    manejar(await elegirPdfComprobante(), 'PDF')
  }

  function quitar(uri: string) {
    setComprobantes(comprobantes.filter((c) => c.uri !== uri))
  }

  return (
    <View style={estilos.contenedor}>
      <Text style={estilos.titulo}>COMPROBANTE DE LA TRANSFERENCIA (OPCIONAL)</Text>
      <Text style={estilos.ayuda}>
        Si tenés el ticket de la transferencia, adjuntalo. No hace falta para emitir la nota.
      </Text>

      <View style={estilos.botonesFila}>
        <BotonAdjunto etiqueta="📷 Foto" alTocar={conCamara} deshabilitado={lleno} />
        <BotonAdjunto etiqueta="🖼 Galería" alTocar={deGaleria} deshabilitado={lleno} />
        <BotonAdjunto etiqueta="📄 PDF" alTocar={dePdf} deshabilitado={lleno} />
      </View>

      {comprobantes.length > 0 ? (
        <View style={estilos.lista}>
          {comprobantes.map((c) =>
            c.tipo === 'foto' ? (
              <View key={c.uri} style={estilos.miniaturaMarco}>
                <Image source={{ uri: c.uri }} style={estilos.miniatura} contentFit="cover" />
                <BotonQuitar alTocar={() => quitar(c.uri)} />
              </View>
            ) : (
              <View key={c.uri} style={estilos.pdfMarco}>
                <Text style={estilos.pdfIcono}>📄</Text>
                <Text style={estilos.pdfNombre} numberOfLines={2}>
                  {c.nombre ?? 'Comprobante.pdf'}
                </Text>
                <BotonQuitar alTocar={() => quitar(c.uri)} />
              </View>
            ),
          )}
        </View>
      ) : null}
    </View>
  )
}

/** Un botón chico para adjuntar (foto / galería / PDF), tres por fila. */
function BotonAdjunto({
  etiqueta,
  alTocar,
  deshabilitado,
}: {
  etiqueta: string
  alTocar: () => void
  deshabilitado?: boolean
}) {
  const estilos = usarEstilos()
  return (
    <Pressable
      onPress={alTocar}
      disabled={deshabilitado}
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      style={({ pressed }) => [
        estilos.botonAdjunto,
        pressed && estilos.botonAdjuntoTocado,
        deshabilitado && estilos.botonAdjuntoInhabil,
      ]}
    >
      <Text style={estilos.botonAdjuntoTexto}>{etiqueta}</Text>
    </Pressable>
  )
}

/** La cruz para sacar un comprobante ya elegido. */
function BotonQuitar({ alTocar }: { alTocar: () => void }) {
  const estilos = usarEstilos()
  return (
    <Pressable
      onPress={alTocar}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel="Quitar el comprobante"
      style={estilos.quitar}
    >
      <Text style={estilos.quitarTexto}>✕</Text>
    </Pressable>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  contenedor: { gap: espaciado.sm },
  titulo: {
    fontFamily: t.tipografia.familia.subtitulo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tintaSuave,
    letterSpacing: 1,
  },
  ayuda: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaTenue,
  },
  botonesFila: { flexDirection: 'row', gap: espaciado.sm },
  botonAdjunto: {
    flex: 1,
    minHeight: TOQUE_MINIMO,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colores.campoBlanco,
    borderWidth: BORDE,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    paddingVertical: espaciado.sm,
  },
  botonAdjuntoTocado: { backgroundColor: t.colores.panelOscuro },
  botonAdjuntoInhabil: { opacity: OPACIDAD_INHABIL },
  botonAdjuntoTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  lista: { flexDirection: 'row', flexWrap: 'wrap', gap: espaciado.sm },
  miniaturaMarco: {
    width: LADO_MINIATURA,
    height: LADO_MINIATURA,
    borderRadius: radios.sm,
    overflow: 'hidden',
    borderWidth: BORDE,
    borderColor: t.colores.borde,
  },
  miniatura: { width: '100%', height: '100%' },
  pdfMarco: {
    width: LADO_MINIATURA,
    height: LADO_MINIATURA,
    borderRadius: radios.sm,
    borderWidth: BORDE,
    borderColor: t.colores.borde,
    backgroundColor: t.colores.campoBlanco,
    alignItems: 'center',
    justifyContent: 'center',
    padding: espaciado.xs,
    gap: espaciado.xs,
  },
  pdfIcono: { fontSize: t.tipografia.tamano.base },
  pdfNombre: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.micro,
    color: t.colores.tintaSuave,
    textAlign: 'center',
  },
  quitar: {
    position: 'absolute',
    top: espaciado.xs,
    right: espaciado.xs,
    width: LADO_QUITAR,
    height: LADO_QUITAR,
    borderRadius: RADIO_QUITAR,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colores.panelOscuro,
    borderWidth: BORDE,
    borderColor: t.colores.borde,
  },
  quitarTexto: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
}))
