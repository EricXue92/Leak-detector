import type { Palette } from './tokens'

/**
 * Single definition of how every status looks: a tone (colour family) and a glyph (shape).
 * Colour is never the only signal — each status also has its own shape and a text label.
 */
export type Tone = 'normal' | 'sleep' | 'offline' | 'alarm' | 'ok'
export type GlyphShape =
  | 'circle'
  | 'moon'
  | 'ring'
  | 'triangle'
  | 'diamond'
  | 'diamondSolid'
  | 'drop'
  | 'check'
  | 'cross'
  | 'dot'

export interface StatusMeta {
  tone: Tone
  glyph: GlyphShape
}

const m = (tone: Tone, glyph: GlyphShape = 'dot'): StatusMeta => ({ tone, glyph })

export const STATUS_META = {
  // Document spec: blue = normal, yellow = sleep, grey = offline, red = alarm.
  deviceStatus: {
    normal: m('normal', 'circle'),
    sleep: m('sleep', 'moon'),
    offline: m('offline', 'ring'),
    alarm: m('alarm', 'triangle'),
  },
  leakStatus: {
    suspected: m('sleep', 'diamond'),
    confirmed: m('alarm', 'drop'),
    repaired: m('ok', 'check'),
    dismissed: m('offline', 'cross'),
  },
  alarmSeverity: {
    critical: m('alarm', 'triangle'),
    warning: m('sleep', 'diamondSolid'),
    info: m('normal', 'circle'),
  },
  alarmStatus: { open: m('alarm'), acknowledged: m('sleep'), resolved: m('ok') },
  workOrderStatus: {
    open: m('offline'),
    assigned: m('normal'),
    in_progress: m('sleep'),
    completed: m('ok'),
    verified: m('ok', 'check'),
    cancelled: m('offline', 'cross'),
  },
  workOrderPriority: {
    low: m('offline'),
    medium: m('normal'),
    high: m('sleep'),
    urgent: m('alarm'),
  },
  commandStatus: {
    queued: m('offline'),
    sent: m('normal'),
    delivered: m('normal'),
    executed: m('ok', 'check'),
    failed: m('alarm', 'cross'),
    timeout: m('sleep'),
    cancelled: m('offline', 'cross'),
  },
  correlationStatus: { pending: m('sleep'), completed: m('ok'), failed: m('alarm') },
  deviceLifecycle: {
    in_stock: m('offline'),
    active: m('ok'),
    maintenance: m('sleep'),
    retired: m('offline', 'cross'),
  },
  userStatus: { active: m('ok'), disabled: m('offline'), invited: m('sleep') },
  deliveryStatus: { pending: m('sleep'), sent: m('ok'), failed: m('alarm') },
  exportStatus: { pending: m('sleep'), ready: m('ok'), failed: m('alarm') },
  rolloutStatus: {
    scheduled: m('offline'),
    in_progress: m('sleep'),
    completed: m('ok'),
    failed: m('alarm'),
    cancelled: m('offline', 'cross'),
  },
  pipeStatus: { in_service: m('ok'), abandoned: m('offline'), planned: m('sleep') },
  assetStatus: { in_service: m('ok'), out_of_service: m('offline') },
} as const

export type StatusGroup = keyof typeof STATUS_META

export function statusMeta(group: StatusGroup, value: string): StatusMeta {
  const g = STATUS_META[group] as Record<string, StatusMeta>
  return g[value] ?? m('offline')
}

export function toneColor(p: Palette, tone: Tone): string {
  return p[tone]
}

/** Inner SVG markup for a glyph on a 16×16 grid. `bg` is the knock-out colour (surface). */
export function glyphPath(shape: GlyphShape, color: string, bg: string): string {
  switch (shape) {
    case 'circle':
      return `<circle cx="8" cy="8" r="5.5" fill="${color}"/>`
    case 'dot':
      return `<circle cx="8" cy="8" r="4" fill="${color}"/>`
    case 'ring':
      return `<circle cx="8" cy="8" r="4.5" fill="${bg}" stroke="${color}" stroke-width="2.2"/>`
    case 'moon':
      return `<path d="M10.9 13A5.6 5.6 0 0 1 8.2 2.4 5.7 5.7 0 1 0 13.6 9.9 5.5 5.5 0 0 1 10.9 13Z" fill="${color}" transform="translate(-.6 .1)"/>`
    case 'triangle':
      return `<path d="M8 1.9 14.6 13.4H1.4Z" fill="${color}" stroke="${color}" stroke-width="1.2" stroke-linejoin="round"/><rect x="7.2" y="5.6" width="1.6" height="4.2" rx=".8" fill="${bg}"/><circle cx="8" cy="11.4" r=".95" fill="${bg}"/>`
    case 'diamond':
      return `<path d="M8 2.2 13.8 8 8 13.8 2.2 8Z" fill="${bg}" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>`
    case 'diamondSolid':
      return `<path d="M8 1.8 14.2 8 8 14.2 1.8 8Z" fill="${color}" stroke="${color}" stroke-width="1" stroke-linejoin="round"/>`
    case 'drop':
      return `<path d="M8 1.5c2.6 3.2 4.6 5.6 4.6 8.1A4.6 4.6 0 0 1 3.400 9.6C3.4 7.100 5.4 4.700 8 1.500Z" fill="${color}"/>`
    case 'check':
      return `<circle cx="8" cy="8" r="6.3" fill="${color}"/><path d="m5 8.200 2.100 2.100L11.100 6" fill="none" stroke="${bg}" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/>`
    case 'cross':
      return `<circle cx="8" cy="8" r="5.400" fill="${bg}" stroke="${color}" stroke-width="1.800"/><path d="m6 6 4 4m0-4-4 4" stroke="${color}" stroke-width="1.600" stroke-linecap="round"/>`
  }
}

/** Standalone SVG document, used for map marker images. */
export function glyphSvg(shape: GlyphShape, color: string, bg: string, size = 32, halo = true): string {
  // A light halo keeps markers legible on satellite imagery.
  const ring = halo ? `<circle cx="8" cy="8" r="7.600" fill="${bg}" opacity=".92"/>` : ''
  const inner = halo
    ? `<g transform="translate(8 8) scale(.78) translate(-8 -8)">${glyphPath(shape, color, bg)}</g>`
    : glyphPath(shape, color, bg)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16">${ring}${inner}</svg>`
}
