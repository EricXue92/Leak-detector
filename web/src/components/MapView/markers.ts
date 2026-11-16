import type { Map as MapLibreMap } from 'maplibre-gl'
import { STATUS_META, glyphSvg } from '@/theme/status'
import { palettes, type ThemeMode } from '@/theme/tokens'

/**
 * Marker images for the map, rendered from the same glyphs as the status badges.
 * Image ids: `dev-<status>-<theme>` and `leak-<status>-<theme>`.
 */
const images = new Map<string, HTMLImageElement>()
let loading: Promise<void> | null = null

function build(): Promise<void> {
  const jobs: Promise<void>[] = []
  const add = (id: string, svg: string) => {
    jobs.push(
      new Promise((resolve) => {
        const img = new Image(48, 48)
        img.onload = () => {
          images.set(id, img)
          resolve()
        }
        img.onerror = () => resolve()
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      }),
    )
  }
  for (const mode of ['light', 'dark'] as ThemeMode[]) {
    const p = palettes[mode]
    for (const [status, meta] of Object.entries(STATUS_META.deviceStatus)) {
      add(`dev-${status}-${mode}`, glyphSvg(meta.glyph, p[meta.tone], p.surface, 48))
    }
    for (const [status, meta] of Object.entries(STATUS_META.leakStatus)) {
      add(`leak-${status}-${mode}`, glyphSvg(meta.glyph, p[meta.tone], p.surface, 48))
    }
  }
  return Promise.all(jobs).then(() => undefined)
}

export function loadMarkerImages(): Promise<void> {
  loading ??= build()
  return loading
}

/** Register every marker image on a map. Safe to call repeatedly (after each style change). */
export function addMarkerImages(map: MapLibreMap) {
  for (const [id, img] of images) {
    if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 })
  }
}
