import { useUi } from '@/stores/ui'
import { palettes, type Palette } from './tokens'

/** Current palette as JS values, for canvas-based renderers (ECharts, MapLibre). */
export function usePalette(): Palette {
  return palettes[useUi((s) => s.theme)]
}
