/**
 * Colour tokens. This file is the only place raw hex values live.
 * - CSS reads them as custom properties (written to :root by ThemeProvider).
 * - JS consumers that cannot read CSS variables (ECharts, MapLibre) use `usePalette()`.
 *
 * Rule: the four status colours are reserved for status. The brand / action colour is
 * a dark ink so that a blue button is never mistaken for a "normal" sensor.
 */
export type ThemeMode = 'light' | 'dark'

export interface Palette {
  canvas: string
  surface: string
  surfaceSubtle: string
  surfaceHover: string
  border: string
  borderStrong: string
  text: string
  textSecondary: string
  textTertiary: string
  /** Brand / primary action. */
  ink: string
  inkHover: string
  /** Text placed on top of `ink`. */
  onInk: string
  /** Device status. */
  normal: string
  sleep: string
  offline: string
  alarm: string
  /** Positive outcome (repaired, success). Never used for device status. */
  ok: string
  /** Tinted backgrounds for badges / rows. */
  normalBg: string
  sleepBg: string
  offlineBg: string
  alarmBg: string
  okBg: string
  /** Readable text on the tinted backgrounds. */
  normalText: string
  sleepText: string
  offlineText: string
  alarmText: string
  okText: string
  /** Pipe / network line colours on the map. */
  pipe: string
  zoneFill: string
  /** Chart series that are not statuses (ordered). */
  series: string[]
}

export const light: Palette = {
  canvas: '#F3F5F7',
  surface: '#FFFFFF',
  surfaceSubtle: '#F8FAFB',
  surfaceHover: '#EEF2F5',
  border: '#E0E5EA',
  borderStrong: '#C6CFD8',
  text: '#15212D',
  textSecondary: '#52606D',
  textTertiary: '#8492A0',
  ink: '#16324F',
  inkHover: '#21476D',
  onInk: '#FFFFFF',
  normal: '#2B7DE9',
  sleep: '#E3A008',
  offline: '#8D99A6',
  alarm: '#D92D20',
  ok: '#1B9A66',
  normalBg: '#E8F1FD',
  sleepBg: '#FDF4DC',
  offlineBg: '#EDF0F3',
  alarmBg: '#FDEAE8',
  okBg: '#E3F5EC',
  normalText: '#1A5FB8',
  sleepText: '#8A5E00',
  offlineText: '#5B6875',
  alarmText: '#B42318',
  okText: '#11704A',
  pipe: '#4A6B8A',
  zoneFill: '#16324F',
  series: ['#16324F', '#2B7DE9', '#1B9A66', '#E3A008', '#8B5CC7', '#D9597A', '#3AA7B8', '#8D99A6'],
}

export const dark: Palette = {
  canvas: '#0D1217',
  surface: '#141A20',
  surfaceSubtle: '#192027',
  surfaceHover: '#1F2831',
  border: '#27313B',
  borderStrong: '#3A4652',
  text: '#E6EBF0',
  textSecondary: '#A2AEB9',
  textTertiary: '#72808D',
  ink: '#C9D9E8',
  inkHover: '#E0EAF3',
  onInk: '#0D1217',
  normal: '#5AA2F5',
  sleep: '#F2C037',
  offline: '#7C8894',
  alarm: '#F2645A',
  ok: '#3CC48A',
  normalBg: '#152A44',
  sleepBg: '#3A2E0B',
  offlineBg: '#222B34',
  alarmBg: '#43201D',
  okBg: '#12352A',
  normalText: '#8FC1FA',
  sleepText: '#F5D06B',
  offlineText: '#A2AEB9',
  alarmText: '#F79A92',
  okText: '#6FDAAA',
  pipe: '#7FA3C4',
  zoneFill: '#C9D9E8',
  series: ['#C9D9E8', '#5AA2F5', '#3CC48A', '#F2C037', '#B08BE0', '#EC84A0', '#5CC5D4', '#7C8894'],
}

export const palettes: Record<ThemeMode, Palette> = { light, dark }

export const fontFamily =
  "'IBM Plex Sans', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, -apple-system, 'Segoe UI', sans-serif"
export const fontFamilyTC =
  "'IBM Plex Sans', 'PingFang TC', 'Microsoft JhengHei', 'Noto Sans CJK TC', system-ui, -apple-system, 'Segoe UI', sans-serif"

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())

/** Write the palette to :root as `--c-<name>` custom properties. */
export function applyPalette(mode: ThemeMode) {
  const root = document.documentElement
  const p = palettes[mode]
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'string') root.style.setProperty(`--c-${kebab(k)}`, v)
  }
  root.dataset.theme = mode
  root.style.colorScheme = mode
}
