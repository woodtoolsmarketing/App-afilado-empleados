import {
  espaciado,
  radios,
  type CampoClienteNuevo,
  type FormularioClienteNuevo,
} from '@woodtools/compartido'
import { useMutation } from '@tanstack/react-query'
import * as Crypto from 'expo-crypto'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'

import { BotonMenu, BotonSecundario } from './Botones'
import { Campo } from './Formulario'
import { Aviso } from './Estado'
import { AvisoDuplicadosInline } from './AvisoDuplicadosInline'
import {
  detallarDireccion,
  sugerirDirecciones,
  ubicacionComoDireccion,
  type DireccionResuelta,
  type SugerenciaDireccion,
} from '../servicios/mapas'
import { permisoDeUbicacionPuntual, ubicacionActual } from '../servicios/ubicacion'
import { buscarPosiblesDuplicados, type PosibleDuplicado } from '../servicios/clientes'
import { hojaDeTema, usarTema } from '../nucleo/tema'

/**
 * Mínimo de caracteres tipeados para que valga la pena una dirección: debajo de
 * esto no se buscan sugerencias de Google ni se ofrece guardarla a mano (no hay
 * dirección que valga con tres letras).
 */
const MINIMO_CARACTERES_DIRECCION = 4

/**
 * Arma el guión del DNI o CUIT a medida que se tipea.
 *
 * Hasta el octavo dígito todavía podría ser un DNI (7 u 8 dígitos, sin guiones),
 * así que no se toca. Recién al noveno queda claro que es un CUIT: ahí van 11 en
 * total y el XX-XXXXXXXX-X se arma solo, sin que el vendedor tipee los guiones.
 */
function formatearDocumento(digitos: string): string {
  const limitados = digitos.slice(0, 11)
  if (limitados.length <= 8) return limitados
  const prefijo = limitados.slice(0, 2)
  const cuerpo = limitados.slice(2, 10)
  const verificador = limitados.slice(10, 11)
  return [prefijo, cuerpo, verificador].filter(Boolean).join('-')
}

/**
 * Los campos del alta de cliente nuevo, en un solo lugar.
 *
 * Es el MISMO formulario que usan los dos caminos de alta —"GENERAR NUEVO
 * CLIENTE" desde la nota y "CLIENTE NUEVO" al agregar al recorrido—, para que
 * pidan exactamente lo mismo y la oficina reciba la ficha completa en los dos
 * casos. Cada pantalla pone su propio título y su botón de guardar; acá viven
 * sólo los campos y la búsqueda de dirección.
 *
 * La DIRECCIÓN DE ENTREGA se respalda en Google: al elegir una sugerencia o usar
 * el GPS, el texto que queda es el que Google devuelve para esas coordenadas. Si
 * el vendedor edita el texto, vuelve a buscarse en Google (y hay que reconfirmar
 * eligiendo una sugerencia), porque sin coordenadas el cliente no entra a un
 * recorrido.
 */
export function CamposClienteNuevo({
  form,
  actualizar,
  errores,
  chequearDuplicados = true,
}: {
  form: FormularioClienteNuevo
  actualizar: (cambios: Partial<FormularioClienteNuevo>) => void
  errores: Partial<Record<CampoClienteNuevo, string>>
  /**
   * Chequear contra el padrón si el cliente ya existe (el aviso temprano). Se
   * apaga al EDITAR un provisorio ya cargado: ahí el cliente está en el padrón
   * y el chequeo se encontraría a sí mismo.
   */
  chequearDuplicados?: boolean
}) {
  const { colores } = usarTema()
  const estilos = usarEstilos()

  const [texto, setTexto] = useState(form.direccion)
  const [sugerencias, setSugerencias] = useState<SugerenciaDireccion[]>([])
  const [buscando, setBuscando] = useState(false)
  // "Elegida" corta la búsqueda de sugerencias: ya hay dirección resuelta, sea
  // por Google (lat) o escrita a mano (direccion_manual, que no trae punto).
  const [elegida, setElegida] = useState(form.lat !== null || form.direccion_manual === true)

  const sesion = useRef(Crypto.randomUUID())
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ultimaFirma = useRef('')
  const vigente = useRef(0)
  const [candidatos, setCandidatos] = useState<PosibleDuplicado[] | null>(null)
  const [chequeando, setChequeando] = useState(false)

  useEffect(() => {
    if (elegida) return
    if (temporizador.current) clearTimeout(temporizador.current)
    if (texto.trim().length < MINIMO_CARACTERES_DIRECCION) {
      setSugerencias([])
      return
    }
    temporizador.current = setTimeout(async () => {
      setBuscando(true)
      try {
        setSugerencias(await sugerirDirecciones(texto, sesion.current))
      } catch {
        setSugerencias([])
      } finally {
        setBuscando(false)
      }
    }, 350)
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current)
    }
  }, [texto, elegida])

  async function elegirSugerencia(s: SugerenciaDireccion) {
    setElegida(true)
    setSugerencias([])
    setTexto(s.texto)
    setBuscando(true)
    try {
      const d = await detallarDireccion(s.place_id, sesion.current)
      sesion.current = Crypto.randomUUID()
      // El texto final es el que Google da para esas coordenadas, no el que se
      // tipeó: así lo que ve el vendedor coincide con el punto que se guarda.
      setTexto(d.direccion_formateada)
      actualizar({
        direccion: d.direccion_formateada,
        codigo_postal: d.codigo_postal ?? '',
        lat: d.lat,
        lng: d.lng,
        google_place_id: d.google_place_id,
        localidad: d.localidad,
        provincia: d.provincia,
      })
    } catch (e) {
      Alert.alert('No pudimos leer esa dirección', (e as Error).message)
      setElegida(false)
    } finally {
      setBuscando(false)
    }
  }

  const desdeGps = useMutation<DireccionResuelta, Error, void>({
    mutationFn: async () => {
      if (!(await permisoDeUbicacionPuntual())) {
        throw new Error(
          'Necesitamos permiso de ubicación para usar dónde estás. Podés activarlo en los ajustes del teléfono.',
        )
      }
      const coords = await ubicacionActual()
      return ubicacionComoDireccion({ lat: coords.lat, lng: coords.lng })
    },
    onSuccess: (d) => {
      setElegida(true)
      setSugerencias([])
      setTexto(d.direccion_formateada)
      actualizar({
        direccion: d.direccion_formateada,
        codigo_postal: d.codigo_postal ?? '',
        lat: d.lat,
        lng: d.lng,
        google_place_id: d.google_place_id,
        localidad: d.localidad,
        provincia: d.provincia,
      })
    },
    onError: (e) => Alert.alert('No pudimos usar tu ubicación', e.message),
  })

  /**
   * ESCRIBIR LA DIRECCIÓN A MANO: cuando el taller no está en Google y el
   * vendedor no está parado ahí para usar el GPS. Guarda el texto tal cual, sin
   * punto en el mapa: el cliente entra "sin ubicar" y la oficina lo geolocaliza
   * después (ver clientes.direccion / agregar_parada). Deja de buscar sugerencias.
   */
  function usarDireccionAMano() {
    const escrita = texto.trim()
    if (!escrita) return
    setElegida(true)
    setSugerencias([])
    actualizar({
      direccion: escrita,
      direccion_manual: true,
      lat: null,
      lng: null,
      google_place_id: null,
      codigo_postal: '',
      localidad: null,
      provincia: null,
    })
  }

  function cambiarTelefono(indice: number, valor: string) {
    const telefonos = [...form.telefonos]
    telefonos[indice] = valor
    actualizar({ telefonos })
  }
  function agregarTelefono() {
    actualizar({ telefonos: [...form.telefonos, ''] })
  }
  function quitarTelefono(indice: number) {
    actualizar({ telefonos: form.telefonos.filter((_, i) => i !== indice) })
  }

  // Corroboración incremental: apenas el vendedor sale de un campo clave (CUIT,
  // email, teléfono o nombre), se chequea contra el padrón para avisar TEMPRANO
  // si ya existe, y no perder el tiempo de cargar todo un cliente que ya está.
  // Best-effort: sin señal no pasa nada (el chequeo al guardar es la red de
  // seguridad). La firma evita repetir la consulta si no cambió ningún dato.
  async function chequear() {
    if (!chequearDuplicados) return
    const dig = form.documento.replace(/\D/g, '')
    const hayDato =
      form.razon_social.trim().length >= 3 ||
      dig.length >= 7 ||
      form.email.trim().length > 0 ||
      form.telefonos.some((t) => t.trim())
    const firma = [form.razon_social, dig, form.email, form.telefonos.join('|')].join('~')
    if (!hayDato || firma === ultimaFirma.current) return
    ultimaFirma.current = firma
    // Con señal lenta las respuestas vuelven en cualquier orden: numeramos cada
    // consulta y sólo dejamos valer la más nueva, para que una respuesta vieja
    // (p. ej. sólo del nombre) no pise el aviso fuerte del CUIT.
    const mia = ++vigente.current
    setChequeando(true)
    try {
      const encontrados = await buscarPosiblesDuplicados(form)
      if (mia !== vigente.current) return
      setCandidatos(encontrados)
    } catch {
      // Sin señal: no avisamos nada (el chequeo al guardar es la red de
      // seguridad). Olvidamos la firma para reintentar apenas vuelva la señal.
      if (mia === vigente.current) ultimaFirma.current = ''
    } finally {
      if (mia === vigente.current) setChequeando(false)
    }
  }

  // Si el vendedor empieza a cambiar un dato clave, el cartel anterior ya no
  // corresponde a lo que tiene en pantalla: lo bajamos hasta el próximo chequeo
  // (que corre al salir del campo), para no afirmar "ya existe" sobre un dato
  // que justo está corrigiendo.
  useEffect(() => {
    const dig = form.documento.replace(/\D/g, '')
    const firma = [form.razon_social, dig, form.email, form.telefonos.join('|')].join('~')
    if (candidatos && firma !== ultimaFirma.current) setCandidatos(null)
  }, [candidatos, form.razon_social, form.documento, form.email, form.telefonos])

  return (
    <>
      <Campo
        etiqueta="NOMBRE Y APELLIDO O RAZÓN SOCIAL"
        obligatorio
        value={form.razon_social}
        onChangeText={(t) => actualizar({ razon_social: t })}
        onBlur={() => void chequear()}
        placeholder="Como figura o como lo conocen"
        autoCapitalize="words"
        error={errores.razon_social}
      />

      <Campo
        etiqueta="DNI O CUIT"
        obligatorio
        value={form.documento}
        onChangeText={(t) => {
          // Si el texto se achicó es un borrado: se deja pasar tal cual, porque
          // reformatear ahí reinserta el guión recién borrado y traba el cursor.
          if (t.length < form.documento.length) {
            actualizar({ documento: t.replace(/[^\d-]/g, '') })
            return
          }
          const digitosNuevos = t.replace(/\D/g, '')
          const digitosPrevios = form.documento.replace(/\D/g, '')
          if (digitosNuevos.startsWith(digitosPrevios)) {
            actualizar({ documento: formatearDocumento(digitosNuevos) })
          } else {
            actualizar({ documento: t.replace(/[^\d-]/g, '') })
          }
        }}
        placeholder="30-12345678-9"
        keyboardType="numbers-and-punctuation"
        contenedorStyle={estilos.medio}
        error={errores.documento}
        onBlur={() => void chequear()}
      />

      {/* Aviso TEMPRANO de duplicado: aparece apenas se completa el nombre o el
          CUIT (el CUIT exacto da el aviso fuerte), para no cargar de gusto. */}
      <AvisoDuplicadosInline candidatos={candidatos} chequeando={chequeando} />

      <Campo
        etiqueta="DIRECCIÓN DE ENTREGA"
        obligatorio
        value={texto}
        onChangeText={(t) => {
          setTexto(t)
          setElegida(false)
          if (form.lat !== null || form.direccion_manual) {
            // Editar el texto invalida tanto el punto de Google como una dirección
            // ya confirmada a mano: hay que volver a elegir, usar el GPS o
            // reconfirmar que va escrita a mano.
            actualizar({
              lat: null,
              lng: null,
              google_place_id: null,
              direccion: t,
              direccion_manual: false,
            })
          }
        }}
        placeholder="Calle, número, localidad"
        autoCapitalize="words"
        error={errores.direccion}
        ayuda="Elegí una sugerencia, usá tu ubicación, o escribila a mano si el taller no aparece en Google."
        accesorio={buscando ? <ActivityIndicator size="small" color={colores.rojo} /> : undefined}
      />

      {sugerencias.length > 0 ? (
        <View style={estilos.sugerencias}>
          {sugerencias.map((s) => (
            <Pressable
              key={s.place_id}
              onPress={() => elegirSugerencia(s)}
              accessibilityRole="button"
              accessibilityLabel={s.texto}
              style={({ pressed }) => [estilos.sugerencia, pressed && estilos.tocado]}
            >
              <Text style={estilos.sugerenciaPrincipal} numberOfLines={1}>
                {s.principal || s.texto}
              </Text>
              {s.secundario ? (
                <Text style={estilos.sugerenciaSecundaria} numberOfLines={1}>
                  {s.secundario}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      {form.lat === null && !form.direccion_manual ? (
        <>
          <Text style={estilos.separadorO}>— o —</Text>
          <BotonMenu
            titulo="UTILIZAR MI UBICACIÓN ACTUAL"
            subtitulo="Guarda el punto donde estás parado ahora"
            alTocar={() => desdeGps.mutate()}
            cargando={desdeGps.isPending}
            deshabilitado={buscando}
          />
          {/* Último recurso: el taller no está en Google y el vendedor no está
              parado ahí. Escribe la dirección y la oficina la ubica después.
              Sólo cuando ya hay algo tipeado (si no, no hay qué guardar). */}
          {texto.trim().length >= MINIMO_CARACTERES_DIRECCION ? (
            <BotonSecundario
              titulo="✎  Escribir la dirección a mano"
              alTocar={usarDireccionAMano}
              deshabilitado={buscando || desdeGps.isPending}
            />
          ) : null}
        </>
      ) : null}

      {form.lat !== null ? (
        <Aviso tono="exito" titulo="Dirección de entrega confirmada">
          {form.direccion}
        </Aviso>
      ) : null}

      {/* Dirección escrita a mano: queda sin punto, la oficina la ubica. Va en
          tono de atención (no "éxito") para que se entienda que falta ubicarla. */}
      {form.lat === null && form.direccion_manual ? (
        <Aviso tono="atencion" titulo="Dirección anotada (la ubica la oficina)">
          {form.direccion}
          {'\n\n'}
          Queda sin punto en el mapa: el cliente entra al recorrido igual y la oficina lo ubica. Si querés ubicarlo ahora, editá el texto y elegí una sugerencia o usá tu ubicación.
        </Aviso>
      ) : null}

      <Campo
        etiqueta="CÓDIGO POSTAL"
        value={form.codigo_postal}
        onChangeText={(t) => actualizar({ codigo_postal: t })}
        placeholder="1704"
        autoCapitalize="characters"
        maxLength={8}
        contenedorStyle={estilos.corto}
        error={errores.codigo_postal}
        ayuda={
          form.lat !== null
            ? form.codigo_postal
              ? 'Lo completó Google. Podés corregirlo.'
              : 'Google no lo trajo. Podés dejarlo en blanco.'
            : 'Opcional.'
        }
      />

      <Campo
        etiqueta="DIRECCIÓN FISCAL"
        value={form.direccion_fiscal}
        onChangeText={(t) => actualizar({ direccion_fiscal: t })}
        placeholder="Sólo si factura en otro domicilio"
        autoCapitalize="words"
        ayuda="Opcional. El domicilio de la factura, si es distinto al de entrega."
      />

      <Campo
        etiqueta="CONTACTO"
        obligatorio
        value={form.contacto_nombre}
        onChangeText={(t) => actualizar({ contacto_nombre: t })}
        placeholder="Quién atiende en el taller"
        autoCapitalize="words"
        error={errores.contacto_nombre}
      />

      {/* ── Teléfonos: se agregan de a uno con el ⊕ ─────────────────────────── */}
      <View style={estilos.bloque}>
        <Text style={estilos.rotulo}>TELÉFONO/S</Text>
        {form.telefonos.map((tel, i) => (
          <View key={i} style={estilos.filaTelefono}>
            <Campo
              value={tel}
              onChangeText={(t) => cambiarTelefono(i, t)}
              onBlur={() => void chequear()}
              placeholder="11 4444 5555"
              keyboardType="phone-pad"
              contenedorStyle={estilos.flex}
            />
            {i === form.telefonos.length - 1 ? (
              <Pressable
                onPress={agregarTelefono}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Agregar otro teléfono"
                style={({ pressed }) => [estilos.botonRedondo, pressed && estilos.tocado]}
              >
                <Text style={estilos.botonRedondoTexto}>+</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => quitarTelefono(i)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Quitar el teléfono ${i + 1}`}
                style={({ pressed }) => [
                  estilos.botonRedondo,
                  estilos.botonQuitar,
                  pressed && estilos.tocado,
                ]}
              >
                <Text style={[estilos.botonRedondoTexto, estilos.botonQuitarTexto]}>−</Text>
              </Pressable>
            )}
          </View>
        ))}
      </View>

      <Campo
        etiqueta="CORREO ELECTRÓNICO"
        obligatorio
        value={form.email}
        onChangeText={(t) => actualizar({ email: t })}
        onBlur={() => void chequear()}
        placeholder="cliente@correo.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        error={errores.email}
      />

      <Campo
        etiqueta="NOMBRE DE FANTASÍA"
        value={form.nombre_fantasia}
        onChangeText={(t) => actualizar({ nombre_fantasia: t })}
        placeholder="Cómo lo conocen en la zona"
        autoCapitalize="words"
      />
    </>
  )
}

const usarEstilos = hojaDeTema((t) => ({
  flex: { flex: 1 },
  medio: { maxWidth: 240 },
  corto: { maxWidth: 180 },

  separadorO: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tintaTenue,
    textAlign: 'center',
    marginVertical: -espaciado.xs,
  },

  bloque: { gap: espaciado.xs },
  rotulo: {
    fontFamily: t.tipografia.familia.cuerpo,
    fontSize: t.tipografia.tamano.base,
    color: t.colores.tinta,
  },
  filaTelefono: { flexDirection: 'row', alignItems: 'flex-start', gap: espaciado.sm },

  botonRedondo: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2.5,
    borderColor: t.colores.borde,
    backgroundColor: t.colores.verde,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botonQuitar: { backgroundColor: t.colores.panelOscuro },
  botonRedondoTexto: {
    fontFamily: t.tipografia.familia.titulo,
    fontSize: 24,
    lineHeight: 28,
    color: t.colores.negro,
  },
  botonQuitarTexto: { color: t.colores.tinta },

  sugerencias: {
    borderWidth: 2,
    borderColor: t.colores.borde,
    borderRadius: radios.sm,
    backgroundColor: t.colores.campoBlanco,
    overflow: 'hidden',
  },
  sugerencia: {
    paddingHorizontal: espaciado.md,
    paddingVertical: espaciado.md,
    borderBottomWidth: 1,
    borderBottomColor: t.colores.panelOscuro,
    minHeight: 60,
    justifyContent: 'center',
  },
  tocado: { opacity: 0.7 },
  sugerenciaPrincipal: {
    fontFamily: t.tipografia.familia.fuerte,
    fontSize: t.tipografia.tamano.sm,
    color: t.colores.tinta,
  },
  sugerenciaSecundaria: {
    fontFamily: t.tipografia.familia.liviana,
    fontSize: t.tipografia.tamano.xs,
    color: t.colores.tintaSuave,
  },
}))
