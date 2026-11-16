import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '@/api/client'
import type { NetworkRoute, PipeMaterial, PipeSegment, PipeSegmentInput } from '@/api/types'

/** One editable line of the pipe segment table. */
export interface SegRow {
  key: string
  pipeId: string | null
  material: PipeMaterial
  diameterMm: number
  lengthM: number
  velocityMps: number
}

let seq = 0
export const newKey = () => `seg${(seq += 1)}`

export const toRows = (segments: PipeSegment[]): SegRow[] => segments.map((s) => ({ key: newKey(), pipeId: s.pipeId, material: s.material, diameterMm: s.diameterMm, lengthM: s.lengthM, velocityMps: s.velocityMps }))

export const emptyRow = (velocity = 1200): SegRow => ({ key: newKey(), pipeId: null, material: 'ductile_iron', diameterMm: 200, lengthM: 100, velocityMps: velocity })

export const toInput = (rows: SegRow[]): PipeSegmentInput[] => rows.map((r) => ({ pipeId: r.pipeId, material: r.material, diameterMm: r.diameterMm, lengthM: r.lengthM, velocityMps: r.velocityMps }))

export const rowsValid = (rows: SegRow[]) => rows.length > 0 && rows.every((r) => r.lengthM > 0 && r.diameterMm > 0 && r.velocityMps > 0)

/** Typical sound velocity per material. */
export function useMaterials() {
  const q = useQuery({ queryKey: ['pipe-materials'], queryFn: () => unwrap(api.GET('/pipe-materials')), staleTime: Infinity })
  const velocity = (m: PipeMaterial) => q.data?.items.find((x) => x.material === m)?.typicalVelocityMps
  return { velocity }
}

/** Route between two sensors along the pipe network. Rejects when the endpoint is missing or finds nothing. */
export async function fetchRoute(fromDeviceId: string, toDeviceId: string): Promise<NetworkRoute> {
  const r = await unwrap(api.GET('/network/route', { params: { query: { fromDeviceId, toDeviceId } } }))
  if (!r.found || r.pipeSegments.length === 0) throw new Error('no route')
  return r
}
