import type { StyleSpecification } from 'maplibre-gl'
import type { ThemeMode } from '@/theme/tokens'

/**
 * Basemap sources — the only place tile providers are configured.
 * - Streets: OpenFreeMap vector tiles (OpenStreetMap data, no API key).
 * - Satellite: Esri World Imagery. Check Esri's terms before commercial use, or point
 *   `SATELLITE_TILES` at your own imagery.
 */
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
const STREETS: Record<ThemeMode, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}
const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'

const satellite: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS,
  sources: {
    imagery: {
      type: 'raster',
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [{ id: 'imagery', type: 'raster', source: 'imagery' }],
}

export type Basemap = 'streets' | 'satellite'

export function basemapStyle(basemap: Basemap, mode: ThemeMode): string | StyleSpecification {
  return basemap === 'satellite' ? satellite : STREETS[mode]
}

/**
 * The part of the world the map covers. The camera cannot leave `bounds` (so it cannot zoom
 * out to the globe), and `center`/`zoom` are the view before any data arrives.
 * Currently Hong Kong; widen `bounds` here when other regions are added.
 */
export const MAP_REGION = {
  /** [west, south, east, north] */
  bounds: [113.65, 21.95, 114.65, 22.75] as [number, number, number, number],
  center: { lat: 22.3193, lng: 114.1694 },
  zoom: 11,
}

/** Font available from the glyph server above; used for labels we draw ourselves. */
export const LABEL_FONT = ['Noto Sans Bold']
