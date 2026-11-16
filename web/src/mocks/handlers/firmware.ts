/** Firmware images and rollouts. A rollout queues one `firmware_update` command per device and follows them. */
import { http } from 'msw'
import type { DeviceType, Firmware, FirmwareRollout, FirmwareRolloutCreate, FirmwareRolloutPage } from '@/api/types'
import { audit, db, findDevice, nextId, nowIso, queueCommand, refreshCounts, userRef } from '../db'
import { authed, forbidden, hasPermission, invalid, notFound, ok, page, path, query, sorted, created } from '../http'
import { DAY, iso } from '../seed/people'
import { createRng } from '../seed/rng'

const rng = createRng(2601)
const uploaders = db.users.filter((u) => u.status === 'active' && (u.role === 'org_admin' || u.role === 'super_admin' || u.role === 'operator'))
const uploader = () => userRef(uploaders[rng.int(0, Math.max(0, uploaders.length - 1))] ?? db.users[0])
const checksum = () => `sha256:${rng.hex(16)}`

const images: Omit<Firmware, 'deviceCount'>[] = [
  { id: 'fw_001', version: '2.2.4', deviceType: 'noise_logger', releaseNotes: 'Fixes clock drift after long sleep periods.', sizeBytes: 482_304, checksum: checksum(), uploadedBy: uploader(), uploadedAt: iso(db.now - 210 * DAY) },
  { id: 'fw_002', version: '2.3.1', deviceType: 'noise_logger', releaseNotes: 'Lower power use while waiting for the network. Better recovery after weak signal.', sizeBytes: 497_664, checksum: checksum(), uploadedBy: uploader(), uploadedAt: iso(db.now - 120 * DAY) },
  { id: 'fw_003', version: '2.4.0', deviceType: 'noise_logger', releaseNotes: 'Adds night recording schedule per device. Uploads are compressed.', sizeBytes: 513_024, checksum: checksum(), uploadedBy: uploader(), uploadedAt: iso(db.now - 35 * DAY) },
  { id: 'fw_004', version: '1.6.0', deviceType: 'hydrophone', releaseNotes: 'Hydrophone gain calibration update.', sizeBytes: 389_120, checksum: checksum(), uploadedBy: uploader(), uploadedAt: iso(db.now - 60 * DAY) },
]
const uploaded: Firmware[] = []

const withCount = (f: Omit<Firmware, 'deviceCount'>): Firmware => ({
  ...f,
  deviceCount: db.devices.filter((d) => d.firmwareVersion === f.version && d.type === f.deviceType).length,
})
const allFirmware = (): Firmware[] => [...uploaded, ...images].map(withCount)

const rollouts: FirmwareRollout[] = [
  { id: 'ro_001', firmwareId: 'fw_002', version: '2.3.1', status: 'completed', total: 48, succeeded: 46, failed: 2, pending: 0, createdBy: uploader(), createdAt: iso(db.now - 118 * DAY), completedAt: iso(db.now - 116 * DAY) },
  { id: 'ro_002', firmwareId: 'fw_003', version: '2.4.0', status: 'completed', total: 120, succeeded: 117, failed: 3, pending: 0, createdBy: uploader(), createdAt: iso(db.now - 33 * DAY), completedAt: iso(db.now - 30 * DAY) },
  { id: 'ro_003', firmwareId: 'fw_004', version: '1.6.0', status: 'failed', total: 6, succeeded: 0, failed: 6, pending: 0, createdBy: uploader(), createdAt: iso(db.now - 20 * DAY), completedAt: iso(db.now - 19 * DAY) },
]
const rolloutCommands = new Map<string, string[]>()
const timers = new Map<string, ReturnType<typeof setInterval>>()

function follow(rollout: FirmwareRollout) {
  const ids = rolloutCommands.get(rollout.id) ?? []
  const timer = setInterval(() => {
    let succeeded = 0
    let failed = 0
    for (const id of ids) {
      const c = db.commands.find((x) => x.id === id)
      if (!c) { failed++; continue }
      if (c.status === 'executed') {
        succeeded++
        const d = findDevice(c.deviceId)
        if (d && d.firmwareVersion !== rollout.version) d.firmwareVersion = rollout.version
      } else if (c.status === 'failed' || c.status === 'timeout' || c.status === 'cancelled') failed++
    }
    rollout.succeeded = succeeded
    rollout.failed = failed
    rollout.pending = rollout.total - succeeded - failed
    if (rollout.pending <= 0) {
      rollout.status = failed > 0 && succeeded === 0 ? 'failed' : 'completed'
      rollout.completedAt = nowIso()
      clearInterval(timer)
      timers.delete(rollout.id)
    }
  }, 3000)
  timers.set(rollout.id, timer)
}

export default [
  http.get(path('/firmware'), authed(() => ok({ items: allFirmware() }))),

  http.post(path('/firmware'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'devices.firmware')) return forbidden()
    const form = await request.formData()
    const file = form.get('file')
    const version = String(form.get('version') ?? '').trim()
    const deviceType = String(form.get('deviceType') ?? '') as DeviceType
    if (!(file instanceof Blob) || !version || !deviceType) return invalid('File, version and device type are required')
    if (allFirmware().some((f) => f.version === version && f.deviceType === deviceType)) return invalid(`Version ${version} already exists for this device type`)
    const fw: Firmware = {
      id: nextId('fw'),
      version,
      deviceType,
      releaseNotes: String(form.get('releaseNotes') ?? '').trim() || null,
      sizeBytes: file.size,
      checksum: `sha256:${Math.random().toString(16).slice(2, 18).padEnd(16, '0')}`,
      uploadedBy: userRef(user),
      uploadedAt: nowIso(),
      deviceCount: 0,
    }
    uploaded.unshift(fw)
    audit(user, 'create', 'firmware', { id: fw.id, label: fw.version }, `Uploaded firmware ${version}`)
    return created(fw)
  })),

  http.get(path('/firmware-rollouts'), authed(({ request }) => {
    const q = query(request)
    return ok<FirmwareRolloutPage>(page(sorted(rollouts, q.get('sort') ?? '-createdAt'), q))
  })),

  http.post(path('/firmware-rollouts'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'devices.firmware')) return forbidden()
    const body = (await request.json()) as FirmwareRolloutCreate
    const fw = allFirmware().find((f) => f.id === body.firmwareId)
    if (!fw) return notFound('Firmware')
    const devices = db.devices.filter((d) => body.deviceIds?.includes(d.id))
    if (!devices.length) return invalid('Select at least one device')
    const batchId = nextId('batch')
    const ro: FirmwareRollout = { id: nextId('ro'), firmwareId: fw.id, version: fw.version, status: 'in_progress', total: devices.length, succeeded: 0, failed: 0, pending: devices.length, createdBy: userRef(user), createdAt: nowIso(), completedAt: null }
    rolloutCommands.set(ro.id, devices.map((d) => queueCommand(user, d, 'firmware_update', { version: fw.version }, batchId, 7 * 24 * 60).id))
    rollouts.unshift(ro)
    follow(ro)
    refreshCounts()
    audit(user, 'command', 'firmware', { id: ro.id, label: fw.version }, `Started firmware rollout ${fw.version} on ${devices.length} devices`)
    return created(ro)
  })),
]
