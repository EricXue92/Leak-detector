/** Devices: registry, map, telemetry, recordings, configuration and groups. */
import { http } from 'msw'
import type { Device, DeviceConfig, DeviceConfigValues, DeviceCreate, DeviceGroup, DeviceMapItem, DevicePage, DeviceUpdate, ImportResult, RecordingPage } from '@/api/types'
import { audit, db, emit, findDevice, nextId, nowIso, queueCommand, refreshCounts } from '../db'
import { authed, between, conflict, created, filterIn, invalid, multi, noContent, notFound, ok, page, path, query, scoped, search, sorted } from '../http'
import { DAY } from '../seed/people'
import { createRng, hash } from '../seed/rng'
import { recordingsFor, telemetrySeries } from '../signal'
import { deviceStats } from '../stats'

const configs = new Map<string, DeviceConfig>()

function configOf(d: Device): DeviceConfig {
  let c = configs.get(d.id)
  if (!c) {
    const rng = createRng(hash(d.id + 'cfg'))
    const reported: DeviceConfigValues = {
      recordingStartTime: rng.pick(['01:30', '02:00', '02:30']),
      recordingDurationSec: 8,
      recordingsPerNight: 3,
      uploadIntervalMin: rng.pick([720, 1440, 1440]),
      noiseThresholdDb: 35,
      sampleRateHz: 8000,
      sleepEnabled: true,
      timezone: db.projects.find((p) => p.id === d.projectId)?.timezone ?? 'UTC',
    }
    const desired = d.configInSync ? { ...reported } : { ...reported, uploadIntervalMin: 360, noiseThresholdDb: 32 }
    c = { deviceId: d.id, desired, reported, inSync: d.configInSync, desiredUpdatedAt: new Date(db.now - 3 * DAY).toISOString(), reportedAt: d.lastUploadAt }
    configs.set(d.id, c)
  }
  return c
}

const mapItem = (d: Device): DeviceMapItem => ({
  id: d.id,
  name: d.name,
  serialNumber: d.serialNumber,
  type: d.type,
  status: d.status,
  lat: d.location.lat,
  lng: d.location.lng,
  batteryPct: d.batteryPct,
  signalDbm: d.network.signalDbm,
  leakScore: d.leakScore,
  groupId: d.groupId,
  zoneId: d.zoneId,
})

function filtered(q: URLSearchParams): Device[] {
  let items = scoped(db.devices, q)
  items = filterIn(items, multi(q, 'status'), (d) => d.status)
  items = filterIn(items, multi(q, 'type'), (d) => d.type)
  items = filterIn(items, multi(q, 'lifecycle'), (d) => d.lifecycle)
  const groupId = q.get('groupId')
  if (groupId) {
    const ids = [groupId, ...db.deviceGroups.filter((g) => g.parentId === groupId).map((g) => g.id)]
    items = items.filter((d) => d.groupId && ids.includes(d.groupId))
  }
  if (q.get('networkType')) items = items.filter((d) => d.network.type === q.get('networkType'))
  return search(items, q.get('q'), (d) => [d.name, d.serialNumber, d.location.address, d.network.imei, d.zoneName])
}

function applyRefs(d: Device) {
  const project = db.projects.find((p) => p.id === d.projectId)
  const group = db.deviceGroups.find((g) => g.id === d.groupId)
  const zone = db.zones.find((z) => z.id === d.zoneId)
  d.projectName = project?.name ?? d.projectName
  d.groupName = group?.name ?? null
  d.zoneName = zone?.name ?? null
}

export default [
  http.get(path('/devices'), authed(({ request }) => {
    const q = query(request)
    return ok<DevicePage>(page(sorted(filtered(q), q.get('sort') ?? 'name'), q))
  })),
  http.get(path('/devices/map'), authed(({ request }) => ok({ items: filtered(query(request)).map(mapItem) }))),
  http.get(path('/devices/stats'), authed(({ request }) => ok(deviceStats(scoped(db.devices, query(request)))))),

  http.post(path('/devices'), authed(async ({ request, user }) => {
    const body = (await request.json()) as DeviceCreate
    if (!body.serialNumber?.trim() || !body.name?.trim()) return invalid('Serial number and name are required')
    if (db.devices.some((d) => d.serialNumber === body.serialNumber)) return conflict(`A device with serial number ${body.serialNumber} already exists`)
    const project = db.projects.find((p) => p.id === body.projectId)
    if (!project) return invalid('Unknown project')
    const device: Device = {
      id: nextId('dev'),
      serialNumber: body.serialNumber.trim(),
      name: body.name.trim(),
      type: body.type,
      status: 'offline',
      lifecycle: body.lifecycle ?? 'in_stock',
      projectId: project.id,
      projectName: project.name,
      groupId: body.groupId ?? null,
      groupName: null,
      zoneId: body.zoneId ?? null,
      zoneName: null,
      assetId: body.assetId ?? null,
      location: { lat: body.location?.lat ?? project.center.lat, lng: body.location?.lng ?? project.center.lng, address: body.location?.address ?? null },
      installationPoint: body.installationPoint ?? 'valve',
      network: { type: body.network?.type ?? 'nb_iot', imei: body.network?.imei ?? '', iccid: body.network?.iccid ?? '', operator: null, signalDbm: null, snrDb: null },
      batteryPct: null,
      batteryVoltage: null,
      firmwareVersion: '2.4.0',
      hardwareVersion: 'B2',
      noiseLevelDb: null,
      leakScore: null,
      lastSeenAt: null,
      lastUploadAt: null,
      installedAt: null,
      configInSync: true,
      openAlarmCount: 0,
      notes: body.notes ?? null,
      createdAt: nowIso(),
    }
    applyRefs(device)
    db.devices.unshift(device)
    refreshCounts()
    audit(user, 'create', 'device', { id: device.id, label: device.name, projectId: device.projectId }, `Added device ${device.name}`)
    return created(device)
  })),

  http.post(path('/devices/import'), authed(({ user }) => {
    // The demo does not parse the file; it reports a plausible result.
    const result: ImportResult = { created: 12, skipped: 2, errors: [{ row: 7, message: 'Serial number already exists' }, { row: 11, message: 'Latitude is out of range' }] }
    audit(user, 'create', 'device', {}, 'Imported 12 devices from a file')
    return ok(result)
  })),

  http.get(path('/devices/:deviceId'), authed(({ params }) => {
    const d = findDevice(params.deviceId)
    return d ? ok(d) : notFound('Device')
  })),
  http.patch(path('/devices/:deviceId'), authed(async ({ params, request, user }) => {
    const d = findDevice(params.deviceId)
    if (!d) return notFound('Device')
    const body = (await request.json()) as DeviceUpdate
    const changes = []
    for (const k of ['serialNumber', 'name', 'type', 'projectId', 'groupId', 'zoneId', 'assetId', 'installationPoint', 'notes', 'lifecycle'] as const) {
      if (body[k] !== undefined && body[k] !== d[k]) {
        changes.push({ field: k, before: d[k], after: body[k] })
        ;(d as Record<string, unknown>)[k] = body[k]
      }
    }
    if (body.location) d.location = { ...d.location, ...body.location }
    if (body.network) d.network = { ...d.network, ...body.network }
    applyRefs(d)
    refreshCounts()
    audit(user, 'update', 'device', { id: d.id, label: d.name, projectId: d.projectId }, `Updated device ${d.name}`, changes)
    return ok(d)
  })),
  http.delete(path('/devices/:deviceId'), authed(({ params, user }) => {
    const i = db.devices.findIndex((d) => d.id === params.deviceId)
    if (i < 0) return notFound('Device')
    const [d] = db.devices.splice(i, 1)
    for (const a of db.assets) if (a.device?.id === d.id) a.device = null
    refreshCounts()
    audit(user, 'delete', 'device', { id: d.id, label: d.name, projectId: d.projectId }, `Removed device ${d.name}`)
    return noContent()
  })),

  http.get(path('/devices/:deviceId/telemetry'), authed(({ params, request }) => {
    const d = findDevice(params.deviceId)
    if (!d) return notFound('Device')
    const q = query(request)
    const metric = q.get('metric') as Parameters<typeof telemetrySeries>[1] | null
    if (!metric) return invalid('metric is required')
    const to = q.get('to') ? Date.parse(q.get('to')!) : Date.now()
    const from = q.get('from') ? Date.parse(q.get('from')!) : to - 30 * DAY
    return ok(telemetrySeries(d, metric, from, to, (q.get('interval') as 'raw' | 'hour' | 'day' | null) ?? 'raw'))
  })),

  http.get(path('/devices/:deviceId/recordings'), authed(({ params, request }) => {
    const d = findDevice(params.deviceId)
    if (!d) return notFound('Device')
    const q = query(request)
    return ok<RecordingPage>(page(between(recordingsFor(d), q, (r) => r.recordedAt), q))
  })),
  http.get(path('/recordings/:recordingId'), authed(({ params }) => {
    const m = params.recordingId.match(/^rec_(.+)_(\d+)$/)
    const d = m ? findDevice(m[1]) : undefined
    const rec = d ? recordingsFor(d, Number(m![2]) + 1).at(-1) : undefined
    return rec ? ok(rec) : notFound('Recording')
  })),

  http.get(path('/devices/:deviceId/config'), authed(({ params }) => {
    const d = findDevice(params.deviceId)
    return d ? ok(configOf(d)) : notFound('Device')
  })),
  http.put(path('/devices/:deviceId/config'), authed(async ({ params, request, user }) => {
    const d = findDevice(params.deviceId)
    if (!d) return notFound('Device')
    const c = configOf(d)
    c.desired = { ...c.desired, ...((await request.json()) as DeviceConfigValues) }
    c.desiredUpdatedAt = nowIso()
    c.inSync = JSON.stringify(c.desired) === JSON.stringify(c.reported)
    d.configInSync = c.inSync
    if (!c.inSync) queueCommand(user, d, 'set_config', { ...c.desired })
    return ok(c)
  })),

  http.get(path('/device-groups'), authed(({ request }) => ok({ items: scoped(db.deviceGroups, query(request)) }))),
  http.post(path('/device-groups'), authed(async ({ request }) => {
    const body = (await request.json()) as Partial<DeviceGroup>
    if (!body.name?.trim() || !body.projectId) return invalid('Name and project are required')
    const g: DeviceGroup = { id: nextId('grp'), projectId: body.projectId, name: body.name.trim(), parentId: body.parentId ?? null, deviceCount: 0 }
    db.deviceGroups.push(g)
    return created(g)
  })),
  http.patch(path('/device-groups/:groupId'), authed(async ({ params, request }) => {
    const g = db.deviceGroups.find((x) => x.id === params.groupId)
    if (!g) return notFound('Group')
    const body = (await request.json()) as Partial<DeviceGroup>
    if (body.name !== undefined) g.name = body.name
    if (body.parentId !== undefined) g.parentId = body.parentId
    return ok(g)
  })),
  http.delete(path('/device-groups/:groupId'), authed(({ params }) => {
    const i = db.deviceGroups.findIndex((x) => x.id === params.groupId)
    if (i < 0) return notFound('Group')
    db.deviceGroups.splice(i, 1)
    for (const d of db.devices) if (d.groupId === params.groupId) d.groupId = d.groupName = null
    return noContent()
  })),
]

/** Called by the realtime simulation when a device reports its configuration. */
export function markConfigReported(d: Device) {
  const c = configOf(d)
  c.reported = { ...c.desired }
  c.reportedAt = nowIso()
  c.inSync = true
  d.configInSync = true
  emit('device.status_changed', { deviceId: d.id, status: d.status })
}
