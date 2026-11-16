import type { PipeMaterial } from '@/api/types'
import type { Palette, ThemeMode } from '@/theme/tokens'

export type PipeColorMode = 'default' | 'material' | 'age' | 'leaks'

/**
 * One hue (violet, not a status colour) from light to dark on a light map, and from dark to
 * light on a dark map, so that "more" always stands out against the background.
 */
const RAMP: Record<ThemeMode, string[]> = {
  light: ['#D9CCF0', '#B49BE0', '#8559C7', '#4F2A8C'],
  dark: ['#5A4585', '#8266BC', '#B197E3', '#E2D4FA'],
}
export const rampFor = (mode: ThemeMode) => RAMP[mode]

/** Materials in the order they are given colours; the common ones come first. */
export const MATERIAL_ORDER: PipeMaterial[] = ['ductile_iron', 'cast_iron', 'pvc', 'pe', 'asbestos_cement', 'steel', 'copper', 'concrete']

/** Categorical colours for materials: the palette series without the four status colours. */
export function materialColors(p: Palette): Record<PipeMaterial, string> {
  const status = new Set([p.normal, p.sleep, p.offline, p.alarm].map((c) => c.toLowerCase()))
  const pool = [...p.series.filter((c) => !status.has(c.toLowerCase())), p.textSecondary, p.text]
  return Object.fromEntries(MATERIAL_ORDER.map((m, i) => [m, pool[i % pool.length]])) as Record<PipeMaterial, string>
}

export const AGE_BANDS = ['< 20 yr', '20–40 yr', '40–60 yr', '> 60 yr'] as const
export const LEAK_BANDS = ['0', '1', '2', '3+'] as const

export const ageStep = (year: number | null | undefined, now = new Date().getFullYear()): number => {
  if (year == null) return 0
  const age = now - year
  return age < 20 ? 0 : age < 40 ? 1 : age < 60 ? 2 : 3
}
export const leakStep = (count: number): number => Math.min(3, Math.max(0, count))
