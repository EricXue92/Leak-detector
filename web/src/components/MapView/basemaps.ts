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

/** Font available from the glyph server above; used for labels we draw ourselves. */
export const LABEL_FONT = ['Noto Sans Bold']
