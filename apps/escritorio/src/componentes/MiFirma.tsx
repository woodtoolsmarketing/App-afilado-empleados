import { FIRMA_ARIEL_SOSA } from '@woodtools/compartido'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { supabase } from '../nucleo/supabase'

/**
 * "Mi firma" — la firma de autorización del aprobador, configurable desde el panel.
 *
 * Lo ve quien autoriza retiros (la página /retiros ya está gateada por
 * `aprueba_retiros`). Sube una imagen de su firma; acá se le saca el fondo claro
 * (queda el trazo sobre transparente), se recorta al contenido y se achica a un
 * PNG chico, para estamparla limpia en el pie de la nota. Se guarda en
 * `perfiles.firma` (data URI). Si nunca cargó una, la nota usa la firma embebida
 * por defecto (la de Ariel).
 *
 * El tamaño final es chico a propósito (se lee en cada impresión): la base tiene
 * un tope de 300 KB como backstop.
 */

/** Carga un data URI en un <img> ya decodificado. */
function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => no(new Error('No se pudo leer la imagen.'))
    img.src = src
  })
}

/**
 * Deja la firma lista para estampar: fondo claro → transparente, recorte al
 * trazo y reescalado a ~180 px de alto. Devuelve un data URI PNG.
 */
async function procesarImagenFirma(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as string)
    r.onerror = () => no(new Error('No se pudo leer el archivo.'))
    r.readAsDataURL(file)
  })
  const img = await cargarImagen(dataUrl)

  // Cota de entrada: no dibujar una foto de 4000 px (memoria), igual se achica después.
  const MAX_LADO = 1400
  const escIn = Math.min(1, MAX_LADO / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * escIn))
  const h = Math.max(1, Math.round(img.height * escIn))
  const lienzo = document.createElement('canvas')
  lienzo.width = w
  lienzo.height = h
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('El navegador no permitió procesar la imagen.')
  ctx.drawImage(img, 0, 0, w, h)

  const imgData = ctx.getImageData(0, 0, w, h)
  const d = imgData.data
  // Luminancia > UMBRAL = papel → transparente. El resto (el trazo) queda, y se
  // mide su recuadro para recortar.
  const UMBRAL = 200
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (d[i + 3] < 8) continue // ya transparente
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      if (lum > UMBRAL) {
        d[i + 3] = 0 // fondo claro → transparente
      } else {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) {
    throw new Error(
      'No se detectó el trazo de la firma (la imagen quedó en blanco). Probá con una foto más nítida sobre papel claro, o una imagen ya con fondo transparente.',
    )
  }
  ctx.putImageData(imgData, 0, 0)

  // Recorte con un margen chico alrededor del trazo.
  const margen = Math.round(Math.max(w, h) * 0.02)
  minX = Math.max(0, minX - margen)
  minY = Math.max(0, minY - margen)
  maxX = Math.min(w - 1, maxX + margen)
  maxY = Math.min(h - 1, maxY + margen)
  const recX = maxX - minX + 1
  const recY = maxY - minY + 1

  // Reescalar a ~180 px de alto: el sello mide 11 mm, con eso sobra y la fila
  // queda liviana.
  const ALTO_OBJ = 180
  const escOut = Math.min(1, ALTO_OBJ / recY)
  const outW = Math.max(1, Math.round(recX * escOut))
  const outH = Math.max(1, Math.round(recY * escOut))
  const salida = document.createElement('canvas')
  salida.width = outW
  salida.height = outH
  const octx = salida.getContext('2d')
  if (!octx) throw new Error('El navegador no permitió procesar la imagen.')
  octx.drawImage(lienzo, minX, minY, recX, recY, 0, 0, outW, outH)
  return salida.toDataURL('image/png')
}

export function MiFirma() {
  const qc = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [previa, setPrevia] = useState<string | null>(null) // nueva firma, sin guardar
  const [procesando, setProcesando] = useState(false)

  const { data, isLoading } = useQuery({
    queryKey: ['mi-firma'],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser()
      const id = u.user?.id
      if (!id) throw new Error('Sin sesión.')
      const { data, error } = await supabase
        .from('perfiles')
        .select('firma')
        .eq('id', id)
        .maybeSingle<{ firma: string | null }>()
      if (error) throw error
      return { id, firma: data?.firma ?? null }
    },
  })

  const guardar = useMutation({
    mutationFn: async (firma: string | null) => {
      if (!data?.id) throw new Error('Sin sesión.')
      const { error } = await supabase.from('perfiles').update({ firma }).eq('id', data.id)
      if (error) throw error
    },
    onSuccess: () => {
      setPrevia(null)
      void qc.invalidateQueries({ queryKey: ['mi-firma'] })
    },
    onError: (e: Error) => window.alert('No se pudo guardar la firma: ' + e.message),
  })

  async function alElegirArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // permitir volver a elegir el mismo archivo
    if (!file) return
    setProcesando(true)
    try {
      setPrevia(await procesarImagenFirma(file))
    } catch (err) {
      window.alert((err as Error).message)
    } finally {
      setProcesando(false)
    }
  }

  const tienePropia = !!data?.firma
  const aMostrar = previa ?? data?.firma ?? FIRMA_ARIEL_SOSA
  const esPorDefecto = !previa && !tienePropia

  return (
    <div
      style={{
        border: '1px solid var(--borde-sutil, #ddd)',
        borderRadius: 8,
        padding: 12,
        background: 'var(--campo-blanco, #fff)',
        display: 'flex',
        gap: 14,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <div>
        <div style={{ fontWeight: 600, marginBottom: 2 }}>Tu firma</div>
        <div style={{ fontSize: '.8rem', color: 'var(--tinta-tenue, #888)', maxWidth: 360 }}>
          {previa
            ? 'Vista previa de la nueva firma. Revisá que se vea bien y guardá.'
            : esPorDefecto
              ? 'Todavía no cargaste tu firma: la nota usa la firma por defecto. Subí una imagen de tu firma para usar la tuya.'
              : 'Esta es tu firma. Se estampa en las notas que autorizás.'}
        </div>
      </div>

      {/* La firma se ve sobre blanco, como va a salir impresa en la nota. */}
      <div
        style={{
          background: '#fff',
          border: '1px dashed var(--borde-sutil, #ccc)',
          borderRadius: 6,
          padding: 6,
          minWidth: 160,
          height: 64,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {isLoading ? (
          <span style={{ color: '#999', fontSize: '.8rem' }}>…</span>
        ) : (
          <img src={aMostrar} alt="Firma" style={{ maxHeight: 52, maxWidth: 240, objectFit: 'contain' }} />
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          onChange={alElegirArchivo}
          style={{ display: 'none' }}
        />
        {previa ? (
          <>
            <button
              className="chico"
              disabled={guardar.isPending}
              onClick={() => guardar.mutate(previa)}
              style={{ background: 'var(--verde, #2e7d32)', color: '#fff' }}
            >
              {guardar.isPending ? 'Guardando…' : 'Guardar firma'}
            </button>
            <button className="chico" disabled={guardar.isPending} onClick={() => setPrevia(null)}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button className="chico" disabled={procesando} onClick={() => inputRef.current?.click()}>
              {procesando ? 'Procesando…' : tienePropia ? 'Cambiar firma' : 'Subir imagen de tu firma'}
            </button>
            {tienePropia ? (
              <button
                className="chico"
                disabled={guardar.isPending}
                onClick={() => {
                  if (window.confirm('¿Quitar tu firma? Las notas que autorices van a usar la firma por defecto.')) {
                    guardar.mutate(null)
                  }
                }}
              >
                Quitar
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
