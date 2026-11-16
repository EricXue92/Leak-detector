import dayjs from 'dayjs'
import { useMemo } from 'react'
import { useUi } from '@/stores/ui'

const DASH = '—'

export interface Formatters {
  /** 23 Apr 2025, 14:35 */
  dateTime: (iso: string | null | undefined) => string
  /** 23 Apr 2025 */
  date: (iso: string | null | undefined) => string
  /** 23 Apr — for chart axes */
  dayMonth: (iso: string | null | undefined) => string
  /** 14:35:20 */
  time: (iso: string | null | undefined) => string
  /** "3 minutes ago" in the current language */
  relative: (iso: string | null | undefined) => string
  /** Locale-aware number. `digits` fixes the number of decimals. */
  number: (n: number | null | undefined, digits?: number) => string
  /** 0–100 value as "73%". */
  percent: (n: number | null | undefined, digits?: number) => string
  /** Bytes as kB / MB. */
  bytes: (n: number | null | undefined) => string
  /** Seconds as "1 h 20 min". */
  duration: (seconds: number | null | undefined) => string
  /** Metres as "66.1 m" or "1.37 km". */
  distance: (metres: number | null | undefined) => string
  /** 31.2034, 121.4737 */
  coords: (lat: number, lng: number) => string
}

export function createFormatters(locale: string): Formatters {
  const dt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const d = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  const tm = new Intl.DateTimeFormat(locale, { timeStyle: 'medium' })
  const dm = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  const num = (n: number, digits?: number) =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits ?? 2,
    }).format(n)
  const safe = (iso: string | null | undefined, f: Intl.DateTimeFormat) => {
    if (!iso) return DASH
    const date = new Date(iso)
    return Number.isNaN(date.getTime()) ? DASH : f.format(date)
  }
  return {
    dateTime: (iso) => safe(iso, dt),
    date: (iso) => safe(iso, d),
    dayMonth: (iso) => safe(iso, dm),
    time: (iso) => safe(iso, tm),
    relative: (iso) => (iso ? dayjs(iso).fromNow() : DASH),
    number: (n, digits) => (n == null || Number.isNaN(n) ? DASH : num(n, digits)),
    percent: (n, digits = 0) => (n == null || Number.isNaN(n) ? DASH : `${num(n, digits)}%`),
    bytes: (n) => {
      if (n == null) return DASH
      if (n < 1024) return `${n} B`
      if (n < 1024 ** 2) return `${num(n / 1024, 1)} kB`
      if (n < 1024 ** 3) return `${num(n / 1024 ** 2, 1)} MB`
      return `${num(n / 1024 ** 3, 2)} GB`
    },
    duration: (s) => {
      if (s == null) return DASH
      if (s < 60) return `${Math.round(s)} s`
      if (s < 3600) return `${Math.round(s / 60)} min`
      if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
      return `${num(s / 86400, 1)} d`
    },
    distance: (m) => {
      if (m == null) return DASH
      return m >= 1000 ? `${num(m / 1000, 2)} km` : `${num(m, 1)} m`
    },
    coords: (lat, lng) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
  }
}

/** Formatters bound to the current interface language. */
export function useFormat(): Formatters {
  const locale = useUi((s) => s.locale)
  return useMemo(() => createFormatters(locale), [locale])
}
