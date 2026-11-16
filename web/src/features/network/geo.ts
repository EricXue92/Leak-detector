import type { GeoPoint } from '@/api/types'

/** Parse "latitude, longitude" lines. Returns null when a line is malformed or fewer than 3 points. */
export function parseBoundary(text: string): GeoPoint[] | null {
  const points: GeoPoint[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/)
    if (!m) return null
    const lat = Number(m[1])
    const lng = Number(m[2])
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
    points.push({ lat, lng })
  }
  // The ring is stored open: drop a repeated closing point.
  if (points.length > 1 && points[0].lat === points[points.length - 1].lat && points[0].lng === points[points.length - 1].lng) points.pop()
  return points.length >= 3 ? points : null
}

export const formatBoundary = (points: GeoPoint[]) => points.map((p) => `${p.lat}, ${p.lng}`).join('\n')

export function centroid(points: GeoPoint[]): GeoPoint {
  const n = points.length || 1
  return { lat: points.reduce((s, p) => s + p.lat, 0) / n, lng: points.reduce((s, p) => s + p.lng, 0) / n }
}
