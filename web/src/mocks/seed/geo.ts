import type { GeoPoint } from '@/api/types'

/** [lng, lat] */
export type LngLat = [number, number]

const R = 6371000
const rad = (d: number) => (d * Math.PI) / 180

export function haversine(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1])
  const dLng = rad(b[0] - a[0])
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

export function pathLength(path: LngLat[]): number {
  let d = 0
  for (let i = 1; i < path.length; i++) d += haversine(path[i - 1], path[i])
  return d
}

/** Point at `distance` metres from the start of `path`. */
export function pointAlong(path: LngLat[], distance: number): LngLat {
  let left = distance
  for (let i = 1; i < path.length; i++) {
    const seg = haversine(path[i - 1], path[i])
    if (left <= seg && seg > 0) {
      const f = left / seg
      return [
        path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f,
        path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f,
      ]
    }
    left -= seg
  }
  return path[path.length - 1]
}

export const toGeo = (p: LngLat): GeoPoint => ({ lat: round6(p[1]), lng: round6(p[0]) })
export const fromGeo = (p: GeoPoint): LngLat => [p.lng, p.lat]
export const round6 = (n: number) => Math.round(n * 1e6) / 1e6

export interface GraphEdge {
  to: number
  /** metres */
  d: number
  /** index of the pipe this edge belongs to */
  pipe: number
}

export interface Graph {
  /** node id -> coordinate */
  coord: Map<number, LngLat>
  adj: Map<number, GraphEdge[]>
}

export interface RouteStep {
  node: number
  pipe: number
  d: number
}

/** Shortest path over the pipe graph. Returns null when the nodes are not connected. */
export function shortestPath(g: Graph, from: number, to: number): { nodes: number[]; steps: RouteStep[]; length: number } | null {
  if (from === to) return { nodes: [from], steps: [], length: 0 }
  const dist = new Map<number, number>([[from, 0]])
  const prev = new Map<number, { node: number; pipe: number; d: number }>()
  const done = new Set<number>()
  // Small graphs (a few thousand nodes): a simple array-based queue is fast enough.
  const queue: number[] = [from]
  while (queue.length) {
    let bi = 0
    for (let i = 1; i < queue.length; i++) if (dist.get(queue[i])! < dist.get(queue[bi])!) bi = i
    const u = queue.splice(bi, 1)[0]
    if (done.has(u)) continue
    done.add(u)
    if (u === to) break
    for (const e of g.adj.get(u) ?? []) {
      if (done.has(e.to)) continue
      const nd = dist.get(u)! + e.d
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd)
        prev.set(e.to, { node: u, pipe: e.pipe, d: e.d })
        queue.push(e.to)
      }
    }
  }
  if (!prev.has(to)) return null
  const nodes: number[] = [to]
  const steps: RouteStep[] = []
  let cur = to
  while (cur !== from) {
    const p = prev.get(cur)!
    steps.unshift({ node: cur, pipe: p.pipe, d: p.d })
    nodes.unshift(p.node)
    cur = p.node
  }
  return { nodes, steps, length: dist.get(to)! }
}

/** Nodes reachable from `start`. */
export function component(g: Graph, start: number): Set<number> {
  const seen = new Set<number>([start])
  const stack = [start]
  while (stack.length) {
    const u = stack.pop()!
    for (const e of g.adj.get(u) ?? []) {
      if (!seen.has(e.to)) {
        seen.add(e.to)
        stack.push(e.to)
      }
    }
  }
  return seen
}

/** Ray-casting point-in-polygon test. */
export function inPolygon(p: LngLat, ring: LngLat[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Area of a small polygon in km² (equirectangular approximation). */
export function polygonAreaKm2(ring: LngLat[]): number {
  const lat0 = rad(ring[0][1])
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = rad(ring[i][0]) * Math.cos(lat0) * R
    const yi = rad(ring[i][1]) * R
    const xj = rad(ring[j][0]) * Math.cos(lat0) * R
    const yj = rad(ring[j][1]) * R
    a += xj * yi - xi * yj
  }
  return Math.abs(a) / 2 / 1e6
}
