import L from 'leaflet'
import { useEffect } from 'react'
import { Circle, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet'

import type { PuntoCalor } from '../servicios/estadisticas'

/**
 * Mapa de calor de visitas.
 *
 * Cada punto es una ubicación donde cayeron visitas (de `visitas.lat/lng`,
 * agregadas por coordenada en la RPC). Se dibuja como un círculo geográfico cuyo
 * tamaño y color crecen con la cantidad de visitas; donde se superponen muchos,
 * el área se "calienta" (rojo). Reusa el filtro de vendedor de la página: sin
 * vendedor es el mapa general, con uno es el de ese vendedor.
 *
 * Se usan primitivas de react-leaflet (Circle) en vez de una capa de calor por
 * canvas: es robusto, se reposiciona solo al hacer zoom y no agrega dependencias.
 */

// Centro-este de la provincia de Buenos Aires: fallback si no hay puntos.
const CENTRO_FALLBACK: [number, number] = [-35.3, -59.2]

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t)
}

// Rampa de calor: amarillo -> naranja -> rojo -> rojo oscuro.
const RAMPA = [
  [255, 235, 59],
  [255, 152, 0],
  [229, 57, 53],
  [136, 14, 14],
]

function colorPorIntensidad(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (RAMPA.length - 1)
  const i = Math.min(RAMPA.length - 2, Math.floor(x))
  const f = x - i
  const r = lerp(RAMPA[i][0], RAMPA[i + 1][0], f)
  const g = lerp(RAMPA[i][1], RAMPA[i + 1][1], f)
  const b = lerp(RAMPA[i][2], RAMPA[i + 1][2], f)
  return `rgb(${r}, ${g}, ${b})`
}

/** Encaja la vista a todos los puntos cada vez que cambian (p. ej. al filtrar). */
function AjustarVista({ puntos }: { puntos: PuntoCalor[] }) {
  const map = useMap()
  useEffect(() => {
    if (!puntos.length) return
    const limites = L.latLngBounds(puntos.map((p) => [p.lat, p.lng] as [number, number]))
    map.fitBounds(limites.pad(0.15), { animate: false })
  }, [puntos, map])
  return null
}

export function MapaCalorVisitas({ puntos }: { puntos: PuntoCalor[] }) {
  // La intensidad es relativa al pico del período/filtro actual: así un vendedor
  // con pocas visitas igual muestra contraste entre sus zonas.
  const pico = Math.max(1, ...puntos.map((p) => p.peso))

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ height: 460, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--borde-sutil, #ddd)' }}>
        <MapContainer center={CENTRO_FALLBACK} zoom={8} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {puntos.map((p, i) => {
            const t = p.peso / pico
            const color = colorPorIntensidad(t)
            // Radio geográfico: base + crece (sub-lineal) con la cantidad.
            const radio = 160 + Math.sqrt(p.peso) * 80
            return (
              <Circle
                key={`${p.lat},${p.lng},${i}`}
                center={[p.lat, p.lng]}
                radius={radio}
                pathOptions={{ color, fillColor: color, fillOpacity: 0.5, weight: 0 }}
              >
                <Tooltip>{p.peso === 1 ? '1 visita' : `${p.peso} visitas`}</Tooltip>
              </Circle>
            )
          })}
          <AjustarVista puntos={puntos} />
        </MapContainer>
      </div>

      {/* Leyenda */}
      <div
        style={{
          position: 'absolute',
          right: 12,
          bottom: 12,
          zIndex: 500,
          background: '#fff',
          border: '1px solid #ccc',
          borderRadius: 6,
          padding: '6px 9px',
          fontSize: 11,
          boxShadow: '0 1px 4px rgba(0,0,0,.15)',
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Visitas por zona</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>menos</span>
          <span
            style={{
              display: 'inline-block',
              width: 96,
              height: 10,
              borderRadius: 5,
              background:
                'linear-gradient(90deg, rgb(255,235,59), rgb(255,152,0), rgb(229,57,53), rgb(136,14,14))',
            }}
          />
          <span>más</span>
        </div>
        <div style={{ color: '#888', marginTop: 3 }}>pico: {pico} visitas</div>
      </div>
    </div>
  )
}
