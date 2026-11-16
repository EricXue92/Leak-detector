/** Correlation analysis: list, run, recompute with new pipe data, and raise a leak point. */
import { http } from 'msw'
import type { Correlation, CorrelationCreate, CorrelationDetail, CorrelationPage, CorrelationStatus, CorrelationUpdate, Device, GeoPoint, LeakPoint, PipeMaterial, PipeSegment, PipeSegmentInput } from '@/api/types'
import { audit, db, deviceRef, emit, nextId, nowIso, refreshCounts, userRef } from '../db'
import { authed, between, conflict, created, forbidden, hasPermission, invalid, noContent, notFound, num, ok, page, path, query, scoped, search, sorted } from '../http'
import { fromGeo, pathLength, pointAlong, toGeo, type LngLat } from '../seed/geo'
import { routeBetween, VELOCITY } from '../seed/network'
import { effectiveVelocity, lagFor, type CorrelationExtra } from '../seed/operations'
import { clamp, createRng, hash, round } from '../seed/rng'
import { correlationDetail } from '../signal'
import { addLeakEvent, createLeakPoint } from './leak-points'

const detail = (c: Correlation): CorrelationDetail => correlationDetail(c, db.correlationExtra.get(c.id)!)

function toSegments(input: PipeSegmentInput[]): PipeSegment[] {
  return input.map((s) => ({
    pipeId: s.pipeId ?? null,
    material: s.material as PipeMaterial,
    diameterMm: s.diameterMm,
    lengthM: round(s.lengthM, 1),
    velocityMps: s.velocityMps && s.velocityMps > 0 ? s.velocityMps : VELOCITY[s.material as PipeMaterial] ?? 1000,
  }))
}

function validSegments(input: PipeSegmentInput[] | undefined): string | null {
  if (!input?.length) return 'Add at least one pipe segment'
  if (input.some((s) => !s.material || !(s.lengthM > 0) || !(s.diameterMm > 0))) return 'Every segment needs a material, a diameter and a length above zero'
  return null
}

/** Set distance, lag and location from a leak position `ratio` (0..1) along the pipeline. */
function place(c: Correlation, extra: CorrelationExtra, ratio: number) {
  const length = round(extra.pipeSegments.reduce((s, x) => s + x.lengthM, 0), 1)
  const dA = round(length * ratio, 1)
  c.pipeLengthM = length
  c.distanceFromAM = dA
  c.distanceFromBM = round(length - dA, 1)
  c.timeLagMs = round(lagFor(extra.pipeSegments, dA), 2)
  c.location = c.location === null && (c.confidencePct ?? 0) < 30 ? null : toGeo(pointAlong(extra.path, pathLength(extra.path) * ratio))
}

function straightPath(a: Device, b: Device): LngLat[] {
  return [fromGeo(a.location), fromGeo(b.location)]
}

function leakLocation(c: Correlation): GeoPoint | null {
  return c.location
}

export default [
  http.get(path('/correlations'), authed(({ request }) => {
    const q = query(request)
    let items = scoped(db.correlations, q)
    const deviceId = q.get('deviceId')
    if (deviceId) items = items.filter((c) => c.deviceA.id === deviceId || c.deviceB.id === deviceId)
    const groupId = q.get('groupId')
    if (groupId) {
      const inGroup = new Set(db.devices.filter((d) => d.groupId === groupId).map((d) => d.id))
      items = items.filter((c) => inGroup.has(c.deviceA.id) || inGroup.has(c.deviceB.id))
    }
    const min = num(q, 'minConfidence')
    if (min !== undefined) items = items.filter((c) => (c.confidencePct ?? -1) >= min)
    const status = q.get('status') as CorrelationStatus | null
    if (status) items = items.filter((c) => c.status === status)
    items = between(items, q, (c) => c.recordedAt)
    items = search(items, q.get('q'), (c) => [c.deviceA.name, c.deviceB.name, c.deviceA.serialNumber, c.deviceB.serialNumber])
    return ok<CorrelationPage>(page(sorted(items, q.get('sort') ?? '-createdAt'), q))
  })),

  http.post(path('/correlations'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'correlations.write')) return forbidden()
    const body = (await request.json()) as CorrelationCreate
    const a = db.devices.find((d) => d.id === body.deviceAId)
    const b = db.devices.find((d) => d.id === body.deviceBId)
    if (!a || !b) return invalid('Both sensors must exist')
    if (a.id === b.id) return invalid('Choose two different sensors')
    const bad = validSegments(body.pipeSegments)
    if (bad) return invalid(bad)
    const segments = toSegments(body.pipeSegments)

    const rng = createRng(hash(`${a.id}|${b.id}`))
    const hot = (a.leakScore ?? 0) > 60 && (b.leakScore ?? 0) > 60
    const warm = (a.leakScore ?? 0) > 60 || (b.leakScore ?? 0) > 60
    const confidence = hot ? rng.int(72, 96) : warm ? rng.int(48, 78) : rng.int(8, 45)
    const ratio = round(rng.float(0.2, 0.8), 3)

    const na = db.deviceNode.get(a.id)
    const nb = db.deviceNode.get(b.id)
    const route = na !== undefined && nb !== undefined ? routeBetween(db.net, na, nb) : null
    const line = route?.path ?? straightPath(a, b)

    const id = nextId('cor')
    const extra: CorrelationExtra = {
      pipeSegments: segments,
      filter: body.filter ?? { lowHz: 100, highHz: 1200 },
      path: line,
      recordingAId: `rec_${a.id}_0`,
      recordingBId: `rec_${b.id}_0`,
    }
    const c: Correlation = {
      id,
      projectId: a.projectId,
      deviceA: deviceRef(a),
      deviceB: deviceRef(b),
      recordedAt: body.recordedAt ?? nowIso(),
      createdAt: nowIso(),
      createdBy: userRef(user),
      status: 'completed',
      confidencePct: confidence,
      timeLagMs: 0,
      pipeLengthM: 0,
      distanceFromAM: 0,
      distanceFromBM: 0,
      location: { lat: 0, lng: 0 },
      leakPointId: null,
    }
    place(c, extra, ratio)
    if (confidence < 30) c.location = null
    db.correlations.unshift(c)
    db.correlationExtra.set(id, extra)
    audit(user, 'create', 'correlation', { id, label: `${a.name} – ${b.name}`, projectId: c.projectId }, `Ran correlation ${a.name} – ${b.name}`)
    return created<CorrelationDetail>(detail(c))
  })),

  http.get(path('/correlations/:correlationId'), authed(({ params }) => {
    const c = db.correlations.find((x) => x.id === params.correlationId)
    return c ? ok<CorrelationDetail>(detail(c)) : notFound('Correlation')
  })),

  http.patch(path('/correlations/:correlationId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, 'correlations.write')) return forbidden()
    const c = db.correlations.find((x) => x.id === params.correlationId)
    const extra = c && db.correlationExtra.get(c.id)
    if (!c || !extra) return notFound('Correlation')
    const body = (await request.json()) as CorrelationUpdate
    if (body.pipeSegments) {
      const bad = validSegments(body.pipeSegments)
      if (bad) return invalid(bad)
    }
    if (body.filter && !(body.filter.lowHz > 0 && body.filter.highHz > body.filter.lowHz)) return invalid('The high frequency must be above the low frequency')
    const ratio = c.distanceFromAM !== null && c.pipeLengthM > 0 ? clamp(c.distanceFromAM / c.pipeLengthM, 0, 1) : null
    if (body.pipeSegments) extra.pipeSegments = toSegments(body.pipeSegments)
    if (body.filter) extra.filter = { lowHz: body.filter.lowHz, highHz: body.filter.highHz }
    if (ratio !== null) place(c, extra, ratio)
    else c.pipeLengthM = round(extra.pipeSegments.reduce((s, x) => s + x.lengthM, 0), 1)
    audit(user, 'update', 'correlation', { id: c.id, label: `${c.deviceA.name} – ${c.deviceB.name}`, projectId: c.projectId }, `Recalculated correlation ${c.deviceA.name} – ${c.deviceB.name} at ${Math.round(effectiveVelocity(extra.pipeSegments))} m/s`)
    return ok<CorrelationDetail>(detail(c))
  })),

  http.delete(path('/correlations/:correlationId'), authed(({ params, user }) => {
    if (!hasPermission(user, 'correlations.write')) return forbidden()
    const i = db.correlations.findIndex((x) => x.id === params.correlationId)
    if (i < 0) return notFound('Correlation')
    const [c] = db.correlations.splice(i, 1)
    db.correlationExtra.delete(c.id)
    audit(user, 'delete', 'correlation', { id: c.id, label: `${c.deviceA.name} – ${c.deviceB.name}`, projectId: c.projectId }, `Deleted correlation ${c.deviceA.name} – ${c.deviceB.name}`)
    return noContent()
  })),

  http.post(path('/correlations/:correlationId/leak-point'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, 'leak_points.write')) return forbidden()
    const c = db.correlations.find((x) => x.id === params.correlationId)
    if (!c) return notFound('Correlation')
    if (c.leakPointId) return conflict('A leak point was already created from this correlation')
    const location = leakLocation(c)
    if (c.status !== 'completed' || !location) return invalid('This correlation has no leak position')
    const body = (await request.json().catch(() => ({}))) as { note?: string }
    const extra = db.correlationExtra.get(c.id)
    let walked = 0
    const seg = extra?.pipeSegments.find((s) => (walked += s.lengthM) >= (c.distanceFromAM ?? 0)) ?? extra?.pipeSegments[0]
    const leak: LeakPoint = createLeakPoint(user, {
      projectId: c.projectId,
      location: { ...location, address: null },
      source: 'correlation',
      correlationId: c.id,
      deviceIds: [c.deviceA.id, c.deviceB.id],
      confidencePct: c.confidencePct,
      pipeId: seg?.pipeId ?? null,
      pipeMaterial: seg?.material ?? null,
      pipeDiameterMm: seg?.diameterMm ?? null,
      notes: body.note ?? null,
    })
    c.leakPointId = leak.id
    addLeakEvent(leak, 'correlation_linked', user, `Correlation ${c.deviceA.name} – ${c.deviceB.name}, confidence ${c.confidencePct ?? 0}%.`)
    refreshCounts()
    emit('leak_point.updated', { leakPoint: leak })
    return created<LeakPoint>(leak)
  })),

  http.get(path('/pipe-materials'), authed(() => ok({ items: (Object.keys(VELOCITY) as PipeMaterial[]).map((material) => ({ material, typicalVelocityMps: VELOCITY[material] })) }))),
]
