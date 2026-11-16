/** Leak points: list, lifecycle transitions and timeline. */
import { http } from 'msw'
import type { LeakPoint, LeakPointCreate, LeakPointEvent, LeakPointPage, LeakPointUpdate, LeakStatus, User } from '@/api/types'
import { audit, db, deviceRef, emit, findUser, nextCode, nextId, nowIso, refreshCounts, userRef } from '../db'
import { authed, between, conflict, created, filterIn, invalid, multi, noContent, notFound, ok, page, path, query, scoped, search, sorted } from '../http'

/** Allowed status changes. `repaired -> confirmed` reopens a leak when verification fails. */
export const LEAK_TRANSITIONS: Record<LeakStatus, LeakStatus[]> = {
  suspected: ['confirmed', 'dismissed'],
  confirmed: ['repaired', 'dismissed'],
  repaired: ['confirmed'],
  dismissed: ['suspected'],
}

export function addLeakEvent(leak: LeakPoint, type: LeakPointEvent['type'], actor: User | null, note: string | null, fromStatus: LeakStatus | null = null, toStatus: LeakStatus | null = null): LeakPointEvent {
  const event: LeakPointEvent = { id: nextId('lpe'), leakPointId: leak.id, type, fromStatus, toStatus, note, actor: actor ? userRef(actor) : null, occurredAt: nowIso() }
  db.leakEvents.push(event)
  return event
}

/** Shared by POST /leak-points and "create leak point from correlation". */
export function createLeakPoint(user: User, input: LeakPointCreate & { correlationId?: string | null }): LeakPoint {
  const pipe = db.pipes.find((p) => p.id === input.pipeId)
  const leak: LeakPoint = {
    id: nextId('lp'),
    code: nextCode('LP', db.leakPoints.length),
    projectId: input.projectId,
    status: 'suspected',
    source: input.source ?? 'manual',
    location: { lat: input.location.lat, lng: input.location.lng, address: input.location.address ?? null },
    confidencePct: input.confidencePct ?? null,
    estimatedLossLpm: input.estimatedLossLpm ?? null,
    pipeMaterial: input.pipeMaterial ?? pipe?.material ?? null,
    pipeDiameterMm: input.pipeDiameterMm ?? pipe?.diameterMm ?? null,
    correlationId: input.correlationId ?? null,
    devices: (input.deviceIds ?? []).map((id) => db.devices.find((d) => d.id === id)).filter((d) => !!d).map(deviceRef),
    workOrderIds: [],
    detectedAt: nowIso(),
    confirmedAt: null,
    repairedAt: null,
    createdBy: userRef(user),
    assignee: null,
    notes: input.notes ?? null,
    zoneId: pipe?.zoneId ?? null,
    zoneName: pipe?.zoneName ?? null,
    pipeId: pipe?.id ?? null,
  }
  db.leakPoints.unshift(leak)
  addLeakEvent(leak, 'created', user, input.notes ?? null, null, 'suspected')
  refreshCounts()
  audit(user, 'create', 'leak_point', { id: leak.id, label: leak.code, projectId: leak.projectId }, `Created leak point ${leak.code}`)
  emit('leak_point.updated', { leakPoint: leak })
  return leak
}

export default [
  http.get(path('/leak-points'), authed(({ request }) => {
    const q = query(request)
    let items = scoped(db.leakPoints, q)
    items = filterIn(items, multi(q, 'status'), (l) => l.status)
    items = filterIn(items, multi(q, 'source'), (l) => l.source)
    if (q.get('assigneeId')) items = items.filter((l) => l.assignee?.id === q.get('assigneeId'))
    items = between(items, q, (l) => l.detectedAt)
    items = search(items, q.get('q'), (l) => [l.code, l.location.address, l.zoneName, ...l.devices.map((d) => d.name)])
    return ok<LeakPointPage>(page(sorted(items, q.get('sort') ?? '-detectedAt'), q))
  })),

  http.post(path('/leak-points'), authed(async ({ request, user }) => {
    const body = (await request.json()) as LeakPointCreate
    if (!body.projectId || !body.location) return invalid('Project and location are required')
    return created(createLeakPoint(user, body))
  })),

  http.get(path('/leak-points/:leakPointId'), authed(({ params }) => {
    const leak = db.leakPoints.find((l) => l.id === params.leakPointId)
    return leak ? ok(leak) : notFound('Leak point')
  })),

  http.patch(path('/leak-points/:leakPointId'), authed(async ({ params, request, user }) => {
    const leak = db.leakPoints.find((l) => l.id === params.leakPointId)
    if (!leak) return notFound('Leak point')
    const body = (await request.json()) as LeakPointUpdate
    if (body.location) leak.location = { ...leak.location, ...body.location }
    if (body.estimatedLossLpm !== undefined) leak.estimatedLossLpm = body.estimatedLossLpm
    if (body.pipeMaterial !== undefined) leak.pipeMaterial = body.pipeMaterial
    if (body.pipeDiameterMm !== undefined) leak.pipeDiameterMm = body.pipeDiameterMm
    if (body.notes !== undefined) leak.notes = body.notes
    if (body.pipeId !== undefined) leak.pipeId = body.pipeId
    if (body.assigneeId !== undefined) {
      const assignee = findUser(body.assigneeId)
      leak.assignee = assignee ? userRef(assignee) : null
    }
    audit(user, 'update', 'leak_point', { id: leak.id, label: leak.code, projectId: leak.projectId }, `Updated leak point ${leak.code}`)
    emit('leak_point.updated', { leakPoint: leak })
    return ok(leak)
  })),

  http.delete(path('/leak-points/:leakPointId'), authed(({ params, user }) => {
    const i = db.leakPoints.findIndex((l) => l.id === params.leakPointId)
    if (i < 0) return notFound('Leak point')
    const [leak] = db.leakPoints.splice(i, 1)
    refreshCounts()
    audit(user, 'delete', 'leak_point', { id: leak.id, label: leak.code, projectId: leak.projectId }, `Deleted leak point ${leak.code}`)
    return noContent()
  })),

  http.post(path('/leak-points/:leakPointId/transition'), authed(async ({ params, request, user }) => {
    const leak = db.leakPoints.find((l) => l.id === params.leakPointId)
    if (!leak) return notFound('Leak point')
    const body = (await request.json()) as { to: LeakStatus; note?: string }
    if (!LEAK_TRANSITIONS[leak.status].includes(body.to)) return conflict(`A ${leak.status} leak point cannot become ${body.to}`)
    const from = leak.status
    leak.status = body.to
    if (body.to === 'confirmed') {
      leak.confirmedAt = leak.confirmedAt ?? nowIso()
      leak.repairedAt = null
    }
    if (body.to === 'repaired') leak.repairedAt = nowIso()
    if (body.to === 'repaired' || body.to === 'dismissed') {
      // The loggers that heard the leak return to normal, and its alarms close.
      for (const ref of leak.devices) {
        const d = db.devices.find((x) => x.id === ref.id)
        if (d && d.status === 'alarm') {
          d.status = 'normal'
          d.leakScore = 12
          d.noiseLevelDb = 15
        }
      }
      for (const a of db.alarms) if (a.leakPointId === leak.id && a.status !== 'resolved') {
        a.status = 'resolved'
        a.resolvedAt = nowIso()
      }
    }
    addLeakEvent(leak, 'status_changed', user, body.note ?? null, from, body.to)
    refreshCounts()
    audit(user, 'transition', 'leak_point', { id: leak.id, label: leak.code, projectId: leak.projectId }, `Changed ${leak.code} from ${from} to ${body.to}`, [{ field: 'status', before: from, after: body.to }])
    emit('leak_point.updated', { leakPoint: leak })
    return ok(leak)
  })),

  http.get(path('/leak-points/:leakPointId/events'), authed(({ params }) => {
    if (!db.leakPoints.some((l) => l.id === params.leakPointId)) return notFound('Leak point')
    return ok({ items: db.leakEvents.filter((e) => e.leakPointId === params.leakPointId) })
  })),
  http.post(path('/leak-points/:leakPointId/events'), authed(async ({ params, request, user }) => {
    const leak = db.leakPoints.find((l) => l.id === params.leakPointId)
    if (!leak) return notFound('Leak point')
    const body = (await request.json()) as { note?: string }
    if (!body.note?.trim()) return invalid('A comment cannot be empty')
    return created(addLeakEvent(leak, 'comment', user, body.note.trim()))
  })),
]
