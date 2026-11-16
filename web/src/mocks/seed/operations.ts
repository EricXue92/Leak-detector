import type {
  Alarm,
  AlarmType,
  AuditLog,
  BandFilter,
  Correlation,
  Device,
  LeakPoint,
  LeakPointEvent,
  LeakStatus,
  Notification,
  PipeSegment,
  Project,
  User,
  UserRef,
  WorkOrder,
  WorkOrderActivity,
  WorkOrderStatus,
} from '@/api/types'
import { haversine, pointAlong, toGeo, type LngLat } from './geo'
import { routeBetween, type Network } from './network'
import { DAY, HOUR, MIN, iso } from './people'
import { pad, round, type Rng } from './rng'

export interface CorrelationExtra {
  pipeSegments: PipeSegment[]
  filter: BandFilter
  path: LngLat[]
  recordingAId: string | null
  recordingBId: string | null
}

const LEAK_PLAN: Record<string, LeakStatus[]> = {
  prj_rtm: ['confirmed', 'suspected', 'confirmed', 'repaired', 'suspected', 'confirmed', 'repaired', 'suspected', 'dismissed', 'repaired'],
  prj_dlf: ['confirmed', 'suspected', 'repaired'],
  prj_sgp: ['suspected', 'confirmed', 'repaired'],
}

export const ref = (u: User): UserRef => ({ id: u.id, name: u.name, avatarUrl: u.avatarUrl })
export const devRef = (d: Device) => ({ id: d.id, name: d.name, serialNumber: d.serialNumber })

/** Effective sound velocity over a route made of several pipe segments. */
export function effectiveVelocity(segments: PipeSegment[]): number {
  const length = segments.reduce((s, x) => s + x.lengthM, 0)
  const time = segments.reduce((s, x) => s + x.lengthM / x.velocityMps, 0)
  return time > 0 ? length / time : 1000
}

/** Time lag (ms) for a leak `dA` metres from sensor A along the segments. Positive = reaches B later. */
export function lagFor(segments: PipeSegment[], dA: number): number {
  let tA = 0
  let tTotal = 0
  let walked = 0
  for (const s of segments) {
    const inA = Math.max(0, Math.min(s.lengthM, dA - walked))
    tA += inA / s.velocityMps
    tTotal += s.lengthM / s.velocityMps
    walked += s.lengthM
  }
  return (tA - (tTotal - tA)) * 1000
}

export function seedOperations(
  rng: Rng,
  ctx: { projects: Project[]; users: User[]; devices: Device[]; deviceNode: Map<string, number>; net: Network; now: number },
) {
  const { projects, users, devices, deviceNode, net, now } = ctx
  const leakPoints: LeakPoint[] = []
  const leakEvents: LeakPointEvent[] = []
  const correlations: Correlation[] = []
  const correlationExtra = new Map<string, CorrelationExtra>()
  const alarms: Alarm[] = []
  const workOrders: WorkOrder[] = []
  const workOrderActivities: WorkOrderActivity[] = []
  const auditLogs: AuditLog[] = []
  const year = new Date(now).getUTCFullYear()

  const staff = (projectId: string, role: User['role']) => {
    const list = users.filter((u) => u.status === 'active' && u.role === role && u.organizationId && u.projectIds.includes(projectId))
    return list.length ? list : users.filter((u) => u.role === 'super_admin')
  }
  const seq = { leak: 0, corr: 0, alarm: 0, wo: 0, evt: 0, act: 0, audit: 0 }
  const audit = (at: number, actor: User | null, action: AuditLog['action'], resourceType: string, resourceId: string | null, resourceLabel: string | null, summary: string, projectId: string | null, changes: AuditLog['changes'] = []) => {
    seq.audit += 1
    auditLogs.push({ id: `aud_${pad(seq.audit, 5)}`, occurredAt: iso(at), actor: actor ? ref(actor) : null, action, resourceType, resourceId, resourceLabel, summary, ipAddress: actor ? `10.${rng.int(0, 40)}.${rng.int(0, 255)}.${rng.int(2, 250)}` : null, projectId, changes })
  }
  const leakEvent = (leak: LeakPoint, at: number, type: LeakPointEvent['type'], actor: User | null, note: string | null, fromStatus: LeakStatus | null = null, toStatus: LeakStatus | null = null) => {
    seq.evt += 1
    leakEvents.push({ id: `lpe_${pad(seq.evt, 5)}`, leakPointId: leak.id, type, fromStatus, toStatus, note, actor: actor ? ref(actor) : null, occurredAt: iso(at) })
  }
  const addAlarm = (a: Omit<Alarm, 'id'>) => {
    seq.alarm += 1
    const alarm = { id: `alm_${pad(seq.alarm, 5)}`, ...a }
    alarms.push(alarm)
    return alarm
  }
  const activity = (wo: WorkOrder, at: number, type: WorkOrderActivity['type'], actor: User | null, note: string | null, fromStatus: WorkOrderStatus | null = null, toStatus: WorkOrderStatus | null = null) => {
    seq.act += 1
    workOrderActivities.push({ id: `woa_${pad(seq.act, 5)}`, workOrderId: wo.id, type, fromStatus, toStatus, note, actor: actor ? ref(actor) : null, occurredAt: iso(at), attachments: [] })
  }

  /** Create a work order and walk it through its history up to `status`. */
  const addWorkOrder = (o: { project: Project; title: string; description: string; type: WorkOrder['type']; priority: WorkOrder['priority']; status: WorkOrderStatus; createdAt: number; leak?: LeakPoint; device?: Device; dueInDays: number; fieldNote?: string }) => {
    seq.wo += 1
    const creator = rng.pick(staff(o.project.id, 'operator'))
    const tech = rng.pick(staff(o.project.id, 'technician'))
    const hasAssignee = o.status !== 'open'
    const t1 = o.createdAt + rng.int(20, 180) * MIN
    const t2 = t1 + rng.int(3, 30) * HOUR
    const t3 = t2 + rng.int(2, 9) * HOUR
    const t4 = t3 + rng.int(6, 40) * HOUR
    const reached = (s: WorkOrderStatus) => ['open', 'assigned', 'in_progress', 'completed', 'verified'].indexOf(o.status) >= ['open', 'assigned', 'in_progress', 'completed', 'verified'].indexOf(s)
    const dueAt = o.createdAt + o.dueInDays * DAY
    const done = o.status === 'completed' || o.status === 'verified'
    const wo: WorkOrder = {
      id: `wo_${pad(seq.wo, 4)}`,
      code: `WO-${year}-${pad(seq.wo, 4)}`,
      projectId: o.project.id,
      title: o.title,
      description: o.description,
      type: o.type,
      priority: o.priority,
      status: o.status,
      leakPointId: o.leak?.id ?? null,
      leakPointCode: o.leak?.code ?? null,
      device: o.device ? devRef(o.device) : null,
      location: o.leak?.location ?? o.device?.location ?? null,
      assignee: hasAssignee ? ref(tech) : null,
      createdBy: ref(creator),
      createdAt: iso(o.createdAt),
      dueAt: iso(dueAt),
      startedAt: o.status !== 'cancelled' && reached('in_progress') ? iso(t2) : null,
      completedAt: o.status !== 'cancelled' && reached('completed') ? iso(t3) : null,
      verifiedAt: o.status === 'verified' ? iso(t4) : null,
      overdue: !done && o.status !== 'cancelled' && dueAt < now,
      attachments: [],
    }
    workOrders.push(wo)
    activity(wo, o.createdAt, 'created', creator, null, null, 'open')
    audit(o.createdAt, creator, 'create', 'work_order', wo.id, wo.code, `Created work order ${wo.code}`, o.project.id)
    if (o.status === 'cancelled') {
      activity(wo, t1, 'status_changed', creator, 'Duplicate of an existing order.', 'open', 'cancelled')
      return wo
    }
    if (reached('assigned')) activity(wo, t1, 'assigned', creator, `Assigned to ${tech.name}.`, 'open', 'assigned')
    if (reached('in_progress')) activity(wo, t2, 'status_changed', tech, 'On site.', 'assigned', 'in_progress')
    if (reached('completed')) {
      activity(wo, t3 - 20 * MIN, 'field_report', tech, o.fieldNote ?? 'Work carried out as described. Site left clean and safe.')
      activity(wo, t3, 'status_changed', tech, null, 'in_progress', 'completed')
    }
    if (o.status === 'verified') {
      activity(wo, t4, 'status_changed', creator, 'Noise levels back to baseline on both loggers.', 'completed', 'verified')
      audit(t4, creator, 'transition', 'work_order', wo.id, wo.code, `Verified work order ${wo.code}`, o.project.id, [{ field: 'status', before: 'completed', after: 'verified' }])
    }
    if (o.leak) {
      o.leak.workOrderIds.push(wo.id)
      leakEvent(o.leak, o.createdAt, 'work_order_created', creator, `${wo.code}: ${wo.title}`)
    }
    return wo
  }

  // ------------------------------------------------------------------ leaks
  const usedDevices = new Set<string>()
  for (const project of projects) {
    const pool = devices.filter((d) => d.projectId === project.id && d.lifecycle === 'active' && d.status !== 'offline' && d.type !== 'pressure_logger')
    const operators = staff(project.id, 'operator')
    for (const status of LEAK_PLAN[project.id]) {
      // Find two loggers that bracket a stretch of pipe.
      let found: { a: Device; b: Device; route: NonNullable<ReturnType<typeof routeBetween>> } | null = null
      for (const a of rng.shuffle(pool)) {
        if (usedDevices.has(a.id)) continue
        const pa: LngLat = [a.location.lng, a.location.lat]
        for (const b of pool) {
          if (b === a || usedDevices.has(b.id)) continue
          const straight = haversine(pa, [b.location.lng, b.location.lat])
          if (straight < 90 || straight > 330) continue
          const route = routeBetween(net, deviceNode.get(a.id)!, deviceNode.get(b.id)!)
          if (route && route.lengthM >= 100 && route.lengthM <= 430 && route.segments.length <= 3) {
            found = { a, b, route }
            break
          }
        }
        if (found) break
      }
      if (!found) continue
      const { a, b, route } = found
      usedDevices.add(a.id)
      usedDevices.add(b.id)

      const dA = round(route.lengthM * rng.float(0.22, 0.78), 1)
      const at = pointAlong(route.path, dA)
      let walked = 0
      let segIdx = 0
      route.segments.forEach((s, i) => {
        if (dA >= walked) segIdx = i
        walked += s.lengthM
      })
      const pipe = net.pipes[route.pipeIndexes[segIdx]]
      const open = status === 'suspected' || status === 'confirmed'
      const detected = now - (status === 'suspected' ? rng.int(3, 70) * HOUR : status === 'confirmed' ? rng.int(3, 12) * DAY : status === 'repaired' ? rng.int(16, 75) * DAY : 10 * DAY)
      const confirmed = status === 'suspected' || status === 'dismissed' ? null : detected + rng.int(6, 40) * HOUR
      const repaired = status === 'repaired' ? confirmed! + rng.int(2, 9) * DAY : null
      const confidence = status === 'suspected' ? rng.int(64, 88) : status === 'dismissed' ? 52 : rng.int(84, 97)
      const operator = rng.pick(operators)

      seq.leak += 1
      const leak: LeakPoint = {
        id: `lp_${pad(seq.leak, 4)}`,
        code: `LP-${year}-${pad(seq.leak, 4)}`,
        projectId: project.id,
        status,
        source: 'correlation',
        location: { ...toGeo(at), address: net.address(project.id, route.pipeIndexes[segIdx], rng) },
        confidencePct: confidence,
        estimatedLossLpm: status === 'dismissed' ? null : round(rng.float(4, 46), 1),
        pipeMaterial: pipe.material,
        pipeDiameterMm: pipe.diameterMm,
        correlationId: null,
        devices: [devRef(a), devRef(b)],
        workOrderIds: [],
        detectedAt: iso(detected),
        confirmedAt: confirmed ? iso(confirmed) : null,
        repairedAt: repaired ? iso(repaired) : null,
        createdBy: null,
        assignee: open ? ref(operator) : null,
        notes: null,
        zoneId: pipe.zoneId,
        zoneName: pipe.zoneName,
        pipeId: pipe.id,
      }
      leakPoints.push(leak)
      pipe.leakCount += 1
      pipe.lastLeakAt = leak.detectedAt

      // Correlation that located it.
      seq.corr += 1
      const corr: Correlation = {
        id: `cor_${pad(seq.corr, 4)}`,
        projectId: project.id,
        deviceA: devRef(a),
        deviceB: devRef(b),
        recordedAt: iso(detected - rng.int(1, 5) * HOUR),
        createdAt: iso(detected),
        createdBy: null,
        status: 'completed',
        confidencePct: confidence,
        timeLagMs: round(lagFor(route.segments, dA), 2),
        pipeLengthM: route.lengthM,
        distanceFromAM: dA,
        distanceFromBM: round(route.lengthM - dA, 1),
        location: toGeo(at),
        leakPointId: leak.id,
      }
      correlations.push(corr)
      correlationExtra.set(corr.id, { pipeSegments: route.segments, filter: { lowHz: pipe.material === 'pvc' || pipe.material === 'pe' ? 20 : 200, highHz: pipe.material === 'pvc' || pipe.material === 'pe' ? 400 : 1600 }, path: route.path, recordingAId: `rec_${a.id}_0`, recordingBId: `rec_${b.id}_0` })
      leak.correlationId = corr.id

      // Timeline.
      leakEvent(leak, detected, 'created', null, 'Created automatically from the nightly correlation run.', null, 'suspected')
      leakEvent(leak, detected + 2 * MIN, 'correlation_linked', null, `Correlation ${a.name} – ${b.name}, confidence ${confidence}%.`)
      if (confirmed) {
        leakEvent(leak, confirmed, 'status_changed', operator, 'Ground microphone survey confirms a leak at the predicted position.', 'suspected', 'confirmed')
        audit(confirmed, operator, 'transition', 'leak_point', leak.id, leak.code, `Confirmed leak point ${leak.code}`, project.id, [{ field: 'status', before: 'suspected', after: 'confirmed' }])
      }
      if (status === 'dismissed') {
        leakEvent(leak, detected + 30 * HOUR, 'status_changed', operator, 'Noise source identified as a pressure-reducing valve. No leak.', 'suspected', 'dismissed')
        audit(detected + 30 * HOUR, operator, 'transition', 'leak_point', leak.id, leak.code, `Dismissed leak point ${leak.code}`, project.id, [{ field: 'status', before: 'suspected', after: 'dismissed' }])
      }
      if (repaired) {
        leakEvent(leak, repaired, 'status_changed', operator, 'Repair clamp fitted. Verification recording scheduled.', 'confirmed', 'repaired')
        audit(repaired, operator, 'transition', 'leak_point', leak.id, leak.code, `Marked leak point ${leak.code} as repaired`, project.id, [{ field: 'status', before: 'confirmed', after: 'repaired' }])
      }

      // Sensors next to an open leak are in alarm.
      if (open) {
        for (const d of [a, b]) {
          d.status = 'alarm'
          d.noiseLevelDb = round(rng.float(41, 58), 1)
          d.leakScore = rng.int(76, 97)
          d.lastSeenAt = iso(now - rng.int(2, 40) * MIN)
        }
      }
      const loc = (d: Device) => ({ ...d.location })
      addAlarm({ projectId: project.id, type: 'leak_suspected', severity: 'critical', status: status === 'suspected' ? 'open' : open ? 'acknowledged' : 'resolved', message: `Leak suspected between ${a.name} and ${b.name}`, device: devRef(a), location: loc(a), occurredAt: iso(detected), acknowledgedBy: status === 'suspected' ? null : ref(operator), acknowledgedAt: status === 'suspected' ? null : iso(detected + rng.int(10, 200) * MIN), resolvedAt: open ? null : iso(repaired ?? detected + 30 * HOUR), assignee: open ? ref(operator) : null, leakPointId: leak.id, value: a.leakScore, threshold: 70, note: null })
      addAlarm({ projectId: project.id, type: 'noise_threshold', severity: 'warning', status: open ? 'open' : 'resolved', message: `Night noise level above threshold on ${b.name}`, device: devRef(b), location: loc(b), occurredAt: iso(detected - 40 * MIN), acknowledgedBy: null, acknowledgedAt: null, resolvedAt: open ? null : iso(repaired ?? detected + 30 * HOUR), assignee: null, leakPointId: leak.id, value: open ? b.noiseLevelDb : round(rng.float(38, 52), 1), threshold: 35, note: null })

      // Work orders that follow from the leak.
      const where = leak.location.address
      if (status === 'suspected' && rng.chance(0.65)) {
        addWorkOrder({ project, leak, title: `Survey suspected leak at ${where}`, description: `Pinpoint with ground microphone. Predicted position is ${dA} m from ${a.name}.`, type: 'inspection', priority: 'high', status: rng.pick(['open', 'assigned'] as const), createdAt: detected + 3 * HOUR, dueInDays: 3 })
      }
      if (status === 'confirmed') {
        addWorkOrder({ project, leak, title: `Survey suspected leak at ${where}`, description: `Pinpoint with ground microphone.`, type: 'inspection', priority: 'high', status: 'verified', createdAt: detected + 2 * HOUR, dueInDays: 3, fieldNote: 'Leak noise strongest above the predicted position. Marked on the road surface.' })
        addWorkOrder({ project, leak, title: `Repair leak on DN${pipe.diameterMm} main at ${where}`, description: `Excavate and repair. Pipe material: ${pipe.material.replace('_', ' ')}.`, type: 'repair', priority: rng.pick(['high', 'urgent'] as const), status: rng.pick(['assigned', 'in_progress', 'in_progress'] as const), createdAt: confirmed! + 2 * HOUR, dueInDays: rng.pick([2, 5, 8]) })
      }
      if (status === 'repaired') {
        addWorkOrder({ project, leak, title: `Repair leak on DN${pipe.diameterMm} main at ${where}`, description: `Excavate and repair. Pipe material: ${pipe.material.replace('_', ' ')}.`, type: 'repair', priority: 'high', status: 'verified', createdAt: confirmed! + 3 * HOUR, dueInDays: 7, fieldNote: 'Circumferential crack. Fitted a 300 mm repair clamp, backfilled and reinstated.' })
        addWorkOrder({ project, leak, title: `Verify repair at ${where}`, description: 'Compare night noise levels before and after the repair.', type: 'verification', priority: 'medium', status: rng.pick(['completed', 'verified'] as const), createdAt: repaired! + 5 * HOUR, dueInDays: 5, fieldNote: 'Noise level dropped from 49 dB to 14 dB on both loggers.' })
      }
      if (status === 'dismissed') {
        addWorkOrder({ project, leak, title: `Survey suspected leak at ${where}`, description: 'Pinpoint with ground microphone.', type: 'inspection', priority: 'medium', status: 'completed', createdAt: detected + 4 * HOUR, dueInDays: 3, fieldNote: 'No leak. Constant noise from a pressure-reducing valve 12 m away.' })
      }
    }
  }

  // ------------------------------------------------- other correlations
  for (const project of projects) {
    const pool = devices.filter((d) => d.projectId === project.id && d.lifecycle === 'active' && d.type !== 'pressure_logger')
    const want = project.id === 'prj_rtm' ? 16 : 5
    let made = 0
    for (const a of rng.shuffle(pool)) {
      if (made >= want) break
      const b = pool.find((x) => x !== a && haversine([a.location.lng, a.location.lat], [x.location.lng, x.location.lat]) < 300 && haversine([a.location.lng, a.location.lat], [x.location.lng, x.location.lat]) > 80)
      if (!b) continue
      const route = routeBetween(net, deviceNode.get(a.id)!, deviceNode.get(b.id)!)
      if (!route || route.lengthM > 480) continue
      made += 1
      seq.corr += 1
      const failed = made % 9 === 0
      const pending = made === 2 && project.id === 'prj_rtm'
      const confidence = rng.int(6, 44)
      const dA = round(route.lengthM * rng.float(0.1, 0.9), 1)
      const created = now - rng.int(2, 26 * 24) * HOUR
      const by = rng.chance(0.35) ? rng.pick(staff(project.id, 'operator')) : null
      const corr: Correlation = {
        id: `cor_${pad(seq.corr, 4)}`,
        projectId: project.id,
        deviceA: devRef(a),
        deviceB: devRef(b),
        recordedAt: iso(created - rng.int(1, 6) * HOUR),
        createdAt: iso(pending ? now - 3 * MIN : created),
        createdBy: by ? ref(by) : null,
        status: pending ? 'pending' : failed ? 'failed' : 'completed',
        confidencePct: pending || failed ? null : confidence,
        timeLagMs: pending || failed ? null : round(lagFor(route.segments, dA), 2),
        pipeLengthM: route.lengthM,
        distanceFromAM: pending || failed ? null : dA,
        distanceFromBM: pending || failed ? null : round(route.lengthM - dA, 1),
        location: pending || failed || confidence < 30 ? null : toGeo(pointAlong(route.path, dA)),
        leakPointId: null,
      }
      correlations.push(corr)
      correlationExtra.set(corr.id, { pipeSegments: route.segments, filter: { lowHz: 100, highHz: 1200 }, path: route.path, recordingAId: `rec_${a.id}_0`, recordingBId: `rec_${b.id}_0` })
    }
  }
  correlations.sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))

  // ------------------------------------------------------ device alarms
  for (const d of devices) {
    if (d.lifecycle === 'in_stock') continue
    const project = projects.find((p) => p.id === d.projectId)!
    const operator = rng.pick(staff(project.id, 'operator'))
    const base = { projectId: d.projectId, device: devRef(d), location: { ...d.location }, leakPointId: null, note: null }
    if (d.status === 'offline') {
      const acked = rng.chance(0.5)
      addAlarm({ ...base, type: 'device_offline', severity: 'warning', status: acked ? 'acknowledged' : 'open', message: `${d.name} has not reported for more than 24 hours`, occurredAt: iso(Date.parse(d.lastSeenAt!) + DAY), acknowledgedBy: acked ? ref(operator) : null, acknowledgedAt: acked ? iso(Date.parse(d.lastSeenAt!) + DAY + 5 * HOUR) : null, resolvedAt: null, assignee: acked ? ref(operator) : null, value: null, threshold: 24 })
    }
    if ((d.batteryPct ?? 100) < 20) {
      addAlarm({ ...base, type: 'battery_low', severity: (d.batteryPct ?? 0) < 10 ? 'warning' : 'info', status: 'open', message: `Battery at ${d.batteryPct}% on ${d.name}`, occurredAt: iso(now - rng.int(1, 9) * DAY), acknowledgedBy: null, acknowledgedAt: null, resolvedAt: null, assignee: null, value: d.batteryPct, threshold: 20 })
    }
    if ((d.network.signalDbm ?? 0) < -106) {
      addAlarm({ ...base, type: 'signal_weak', severity: 'info', status: 'open', message: `Weak signal (${d.network.signalDbm} dBm) on ${d.name}`, occurredAt: iso(now - rng.int(1, 14) * DAY), acknowledgedBy: null, acknowledgedAt: null, resolvedAt: null, assignee: null, value: d.network.signalDbm, threshold: -105 })
    }
  }
  // A tamper alarm that is still open puts its device in alarm too.
  const tamperTarget = devices.find((d) => d.projectId === 'prj_rtm' && d.status === 'normal' && !usedDevices.has(d.id))
  if (tamperTarget) {
    tamperTarget.status = 'alarm'
    addAlarm({ projectId: tamperTarget.projectId, type: 'tamper', severity: 'critical', status: 'open', message: `${tamperTarget.name} was moved from its mounting position`, device: devRef(tamperTarget), location: { ...tamperTarget.location }, occurredAt: iso(now - 95 * MIN), acknowledgedBy: null, acknowledgedAt: null, resolvedAt: null, assignee: null, leakPointId: null, value: null, threshold: null, note: null })
  }
  // History: resolved alarms over the last 30 days.
  const historyTypes: [AlarmType, Alarm['severity'], (d: Device) => string][] = [
    ['noise_threshold', 'warning', (d) => `Night noise level above threshold on ${d.name}`],
    ['device_offline', 'warning', (d) => `${d.name} has not reported for more than 24 hours`],
    ['battery_low', 'info', (d) => `Battery below 20% on ${d.name}`],
    ['signal_weak', 'info', (d) => `Weak signal on ${d.name}`],
    ['config_changed', 'info', (d) => `Configuration updated on ${d.name}`],
    ['tamper', 'critical', (d) => `${d.name} was moved from its mounting position`],
  ]
  for (let i = 0; i < 96; i++) {
    const d = rng.pick(devices)
    if (d.lifecycle === 'in_stock') continue
    const [type, severity, msg] = rng.weighted(historyTypes.map((h, k) => [h, [30, 18, 14, 14, 20, 2][k]] as const))
    const at = now - rng.int(2 * 24, 30 * 24) * HOUR
    const op = rng.pick(staff(d.projectId, 'operator'))
    addAlarm({ projectId: d.projectId, type, severity, status: 'resolved', message: msg(d), device: devRef(d), location: { ...d.location }, occurredAt: iso(at), acknowledgedBy: ref(op), acknowledgedAt: iso(at + rng.int(10, 300) * MIN), resolvedAt: iso(at + rng.int(5, 70) * HOUR), assignee: null, leakPointId: null, value: null, threshold: null, note: null })
  }
  alarms.sort((x, y) => (x.occurredAt < y.occurredAt ? 1 : -1))
  for (const d of devices) d.openAlarmCount = alarms.filter((a) => a.device?.id === d.id && a.status !== 'resolved').length

  // -------------------------------------------- device maintenance orders
  const offline = devices.filter((d) => d.status === 'offline' && d.lifecycle !== 'in_stock').slice(0, 6)
  offline.forEach((d, i) => {
    const project = projects.find((p) => p.id === d.projectId)!
    addWorkOrder({ project, device: d, title: `Check offline logger ${d.name}`, description: 'Logger stopped reporting. Check antenna, battery and chamber for flooding.', type: 'device_maintenance', priority: 'medium', status: (['assigned', 'open', 'in_progress', 'cancelled', 'assigned', 'completed'] as const)[i], createdAt: now - (i + 1) * 2 * DAY, dueInDays: i === 0 ? 1 : 7, fieldNote: 'Chamber was flooded. Replaced logger and resealed the lid.' })
  })
  devices
    .filter((d) => (d.batteryPct ?? 100) < 15 && d.status !== 'offline')
    .slice(0, 3)
    .forEach((d, i) => {
      const project = projects.find((p) => p.id === d.projectId)!
      addWorkOrder({ project, device: d, title: `Replace battery in ${d.name}`, description: `Battery at ${d.batteryPct}%.`, type: 'device_maintenance', priority: 'low', status: (['open', 'assigned', 'open'] as const)[i], createdAt: now - (i + 2) * DAY, dueInDays: 14 })
    })
  workOrders.sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))

  // ------------------------------------------------------- notifications
  const notifications: Notification[] = []
  alarms.slice(0, 46).forEach((a, i) => {
    notifications.push({ id: `ntf_${pad(i + 1, 5)}`, eventType: a.type === 'leak_suspected' ? 'leak' : a.type === 'battery_low' ? 'battery' : a.type === 'device_offline' ? 'device_status' : 'alarm', severity: a.severity, title: a.message, message: a.device ? [a.device.name, a.location?.address].filter(Boolean).join(', ') : '', read: a.status !== 'open' || i > 14, createdAt: a.occurredAt, device: a.device, alarmId: a.id, leakPointId: a.leakPointId, workOrderId: null, ruleId: null, ruleName: null })
  })
  workOrders.slice(0, 10).forEach((w, i) => {
    notifications.push({ id: `ntf_${pad(100 + i, 5)}`, eventType: 'work_order', severity: 'info', title: w.overdue ? `Work order ${w.code} is overdue` : `Work order ${w.code} was ${w.status === 'open' ? 'created' : 'updated'}`, message: w.title, read: i > 2, createdAt: w.createdAt, device: w.device, alarmId: null, leakPointId: w.leakPointId, workOrderId: w.id, ruleId: null, ruleName: null })
  })
  notifications.push({ id: 'ntf_00200', eventType: 'report', severity: 'info', title: 'Weekly leak summary is ready', message: 'The scheduled report has been generated and emailed to 4 recipients.', read: true, createdAt: iso(now - 2 * DAY), device: null, alarmId: null, leakPointId: null, workOrderId: null, ruleId: null, ruleName: null })
  notifications.push({ id: 'ntf_00201', eventType: 'system', severity: 'info', title: 'Firmware 2.4.0 rollout completed', message: '137 of 140 loggers updated. 3 will retry at their next upload window.', read: true, createdAt: iso(now - 5 * DAY), device: null, alarmId: null, leakPointId: null, workOrderId: null, ruleId: null, ruleName: null })
  notifications.sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))

  // --------------------------------------------- remaining audit entries
  const admins = users.filter((u) => u.status === 'active' && (u.role === 'org_admin' || u.role === 'super_admin'))
  for (let i = 0; i < 60; i++) {
    const at = now - rng.int(1, 30 * 24) * HOUR
    const u = rng.pick(users.filter((x) => x.status === 'active'))
    const d = rng.pick(devices)
    const kind = rng.int(0, 5)
    if (kind === 0) audit(at, u, 'login', 'session', null, null, `${u.name} signed in`, null)
    else if (kind === 1) audit(at, rng.pick(admins), 'update', 'device', d.id, d.name, `Changed upload interval on ${d.name}`, d.projectId, [{ field: 'uploadIntervalMin', before: 1440, after: 720 }])
    else if (kind === 2) audit(at, u, 'command', 'command', d.id, d.name, `Sent "request upload" to ${d.name}`, d.projectId)
    else if (kind === 3) audit(at, u, 'acknowledge', 'alarm', null, d.name, `Acknowledged an alarm on ${d.name}`, d.projectId)
    else if (kind === 4) audit(at, rng.pick(admins), 'update', 'notification_rule', 'rule_1', 'Leak alarm rule', 'Changed recipients of "Leak alarm rule"', null, [{ field: 'recipients.roleKeys', before: ['operator'], after: ['operator', 'org_admin'] }])
    else audit(at, u, 'export', 'report', null, 'Leak summary', 'Exported "Leak summary" as PDF', d.projectId)
  }
  auditLogs.sort((x, y) => (x.occurredAt < y.occurredAt ? 1 : -1))
  leakEvents.sort((x, y) => (x.occurredAt < y.occurredAt ? -1 : 1))
  workOrderActivities.sort((x, y) => (x.occurredAt < y.occurredAt ? -1 : 1))

  return { leakPoints, leakEvents, correlations, correlationExtra, alarms, workOrders, workOrderActivities, notifications, auditLogs }
}
