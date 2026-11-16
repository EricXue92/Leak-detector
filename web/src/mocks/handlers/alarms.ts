/** Alarms: list, acknowledge, assign, resolve. */
import { http } from 'msw'
import type { Alarm, AlarmPage, User } from '@/api/types'
import { audit, db, emit, findUser, nowIso, refreshCounts, userRef } from '../db'
import { authed, between, conflict, filterIn, multi, notFound, ok, page, path, query, search, sorted } from '../http'

function acknowledge(alarm: Alarm, user: User, note?: string) {
  alarm.status = 'acknowledged'
  alarm.acknowledgedBy = userRef(user)
  alarm.acknowledgedAt = nowIso()
  if (note) alarm.note = note
  emit('alarm.updated', { alarm })
}

export default [
  http.get(path('/alarms'), authed(({ request }) => {
    const q = query(request)
    let items = db.alarms
    if (q.get('projectId')) items = items.filter((a) => a.projectId === q.get('projectId'))
    if (q.get('zoneId')) {
      const ids = new Set(db.devices.filter((d) => d.zoneId === q.get('zoneId')).map((d) => d.id))
      items = items.filter((a) => a.device && ids.has(a.device.id))
    }
    items = filterIn(items, multi(q, 'severity'), (a) => a.severity)
    items = filterIn(items, multi(q, 'status'), (a) => a.status)
    items = filterIn(items, multi(q, 'type'), (a) => a.type)
    if (q.get('deviceId')) items = items.filter((a) => a.device?.id === q.get('deviceId'))
    if (q.get('assigneeId')) items = items.filter((a) => a.assignee?.id === q.get('assigneeId'))
    items = between(items, q, (a) => a.occurredAt)
    items = search(items, q.get('q'), (a) => [a.message, a.device?.name, a.device?.serialNumber, a.location?.address])
    return ok<AlarmPage>(page(sorted(items, q.get('sort') ?? '-occurredAt'), q))
  })),

  http.post(path('/alarms/bulk-acknowledge'), authed(async ({ request, user }) => {
    const body = (await request.json()) as { ids: string[]; note?: string }
    const targets = db.alarms.filter((a) => body.ids.includes(a.id) && a.status === 'open')
    targets.forEach((a) => acknowledge(a, user, body.note))
    refreshCounts()
    audit(user, 'acknowledge', 'alarm', {}, `Acknowledged ${targets.length} alarms`)
    return ok({ updated: targets.length })
  })),

  http.get(path('/alarms/:alarmId'), authed(({ params }) => {
    const alarm = db.alarms.find((a) => a.id === params.alarmId)
    return alarm ? ok(alarm) : notFound('Alarm')
  })),

  http.post(path('/alarms/:alarmId/acknowledge'), authed(async ({ params, request, user }) => {
    const alarm = db.alarms.find((a) => a.id === params.alarmId)
    if (!alarm) return notFound('Alarm')
    if (alarm.status !== 'open') return conflict('Only open alarms can be acknowledged')
    const body = (await request.json().catch(() => ({}))) as { note?: string }
    acknowledge(alarm, user, body.note)
    audit(user, 'acknowledge', 'alarm', { id: alarm.id, label: alarm.device?.name, projectId: alarm.projectId }, `Acknowledged: ${alarm.message}`)
    return ok(alarm)
  })),

  http.post(path('/alarms/:alarmId/resolve'), authed(async ({ params, request, user }) => {
    const alarm = db.alarms.find((a) => a.id === params.alarmId)
    if (!alarm) return notFound('Alarm')
    if (alarm.status === 'resolved') return conflict('This alarm is already resolved')
    const body = (await request.json().catch(() => ({}))) as { note?: string }
    if (alarm.status === 'open') {
      alarm.acknowledgedBy = userRef(user)
      alarm.acknowledgedAt = nowIso()
    }
    alarm.status = 'resolved'
    alarm.resolvedAt = nowIso()
    if (body.note) alarm.note = body.note
    // A device with no remaining open alarms leaves the alarm state.
    const device = db.devices.find((d) => d.id === alarm.device?.id)
    refreshCounts()
    if (device && device.status === 'alarm' && device.openAlarmCount === 0) device.status = 'normal'
    audit(user, 'update', 'alarm', { id: alarm.id, label: alarm.device?.name, projectId: alarm.projectId }, `Resolved: ${alarm.message}`, [{ field: 'status', before: 'acknowledged', after: 'resolved' }])
    emit('alarm.updated', { alarm })
    return ok(alarm)
  })),

  http.post(path('/alarms/:alarmId/assign'), authed(async ({ params, request, user }) => {
    const alarm = db.alarms.find((a) => a.id === params.alarmId)
    if (!alarm) return notFound('Alarm')
    const body = (await request.json()) as { assigneeId: string | null }
    const assignee = findUser(body.assigneeId)
    alarm.assignee = assignee ? userRef(assignee) : null
    audit(user, 'update', 'alarm', { id: alarm.id, label: alarm.device?.name, projectId: alarm.projectId }, assignee ? `Assigned an alarm to ${assignee.name}` : 'Unassigned an alarm')
    emit('alarm.updated', { alarm })
    return ok(alarm)
  })),
]
