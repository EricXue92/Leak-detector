/**
 * Device communication: downlink commands and the log of uplink messages.
 * (Firmware and rollouts: handlers/firmware.ts.)
 */
import { http } from 'msw'
import type { Command, CommandPage, CommandType, CreateCommandsRequest, UplinkMessage, UplinkMessagePage } from '@/api/types'
import { db, emit, nextId, queueCommand, userRef } from '../db'
import { authed, between, conflict, created, filterIn, forbidden, hasPermission, invalid, multi, notFound, ok, page, path, query, search, sorted } from '../http'
import { HOUR, iso, MIN } from '../seed/people'
import { createRng } from '../seed/rng'

// ---- History so the tables are not empty on first load --------------------
;(function seed() {
  const rng = createRng(4711)
  const operators = db.users.filter((u) => u.status === 'active' && (u.role === 'operator' || u.role === 'org_admin'))
  const active = db.devices.filter((d) => d.lifecycle === 'active')
  const types: CommandType[] = ['request_upload', 'set_config', 'sync_time', 'start_recording', 'reboot', 'ping', 'wake']
  for (let i = 0; i < 70; i++) {
    const d = rng.pick(active)
    const at = db.now - rng.int(20, 14 * 24 * 60) * MIN
    const status = rng.weighted<Command['status']>([['executed', 70], ['failed', 8], ['timeout', 8], ['cancelled', 4], ['queued', i < 6 ? 60 : 0]])
    const done = status === 'executed' || status === 'failed'
    const type = rng.pick(types)
    db.commands.push({
      id: nextId('cmd'),
      deviceId: d.id,
      deviceName: d.name,
      type,
      params: type === 'set_config' ? { uploadIntervalMin: 720 } : type === 'start_recording' ? { durationSec: 8 } : {},
      status,
      createdBy: userRef(rng.pick(operators)),
      createdAt: iso(status === 'queued' ? db.now - rng.int(3, 90) * MIN : at),
      sentAt: status === 'queued' || status === 'cancelled' ? null : iso(at + rng.int(1, 600) * MIN),
      ackAt: done ? iso(at + rng.int(601, 700) * MIN) : null,
      expiresAt: iso(at + 24 * HOUR),
      resultMessage: status === 'executed' ? 'OK' : status === 'failed' ? 'Device reported error 0x12 (busy recording)' : status === 'timeout' ? 'Device did not connect before the command expired' : null,
      batchId: null,
    })
  }
  db.commands.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))

  const kinds: UplinkMessage['kind'][] = ['telemetry', 'telemetry', 'telemetry', 'heartbeat', 'recording', 'config_report', 'alarm', 'command_ack']
  for (let i = 0; i < 420; i++) {
    const d = rng.pick(active)
    const kind = rng.pick(kinds)
    const payload: Record<string, unknown> =
      kind === 'telemetry' ? { noiseLevelDb: d.noiseLevelDb, leakScore: d.leakScore, batteryPct: d.batteryPct, temperatureC: rng.int(8, 17) }
      : kind === 'heartbeat' ? { batteryPct: d.batteryPct, signalDbm: d.network.signalDbm, uptimeH: rng.int(20, 9000) }
      : kind === 'recording' ? { recordingId: `rec_${d.id}_${rng.int(0, 6)}`, durationSec: 8, sampleRateHz: 8000, chunks: 12 }
      : kind === 'config_report' ? { uploadIntervalMin: 1440, noiseThresholdDb: 35, firmware: d.firmwareVersion }
      : kind === 'alarm' ? { type: 'noise_threshold', value: rng.int(36, 55), threshold: 35 }
      : { commandId: `cmd_${rng.int(9001, 9070)}`, result: 'ok' }
    db.uplinkMessages.push({ id: nextId('up'), deviceId: d.id, deviceName: d.name, receivedAt: iso(db.now - rng.int(1, 72 * 60) * MIN), kind, sizeBytes: kind === 'recording' ? rng.int(9000, 16000) : rng.int(42, 180), signalDbm: d.network.signalDbm, payload })
  }
  db.uplinkMessages.sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1))
})()

export default [
  http.get(path('/commands'), authed(({ request }) => {
    const q = query(request)
    let items = db.commands
    if (q.get('projectId')) {
      const ids = new Set(db.devices.filter((d) => d.projectId === q.get('projectId')).map((d) => d.id))
      items = items.filter((c) => ids.has(c.deviceId))
    }
    if (q.get('deviceId')) items = items.filter((c) => c.deviceId === q.get('deviceId'))
    items = filterIn(items, multi(q, 'status'), (c) => c.status)
    items = filterIn(items, multi(q, 'type'), (c) => c.type)
    items = between(items, q, (c) => c.createdAt)
    items = search(items, q.get('q'), (c) => [c.deviceName, c.createdBy.name])
    return ok<CommandPage>(page(sorted(items, q.get('sort') ?? '-createdAt'), q))
  })),

  http.post(path('/commands'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'devices.command')) return forbidden()
    const body = (await request.json()) as CreateCommandsRequest
    const devices = db.devices.filter((d) => body.deviceIds?.includes(d.id))
    if (!devices.length) return invalid('Select at least one device')
    const batchId = devices.length > 1 ? nextId('batch') : null
    const items = devices.map((d) => queueCommand(user, d, body.type, (body.params as Record<string, unknown>) ?? {}, batchId, body.expiresInMin ?? 1440))
    return created({ batchId: batchId ?? items[0].id, items })
  })),

  http.get(path('/commands/:commandId'), authed(({ params }) => {
    const c = db.commands.find((x) => x.id === params.commandId)
    return c ? ok(c) : notFound('Command')
  })),

  http.post(path('/commands/:commandId/cancel'), authed(({ params }) => {
    const c = db.commands.find((x) => x.id === params.commandId)
    if (!c) return notFound('Command')
    if (c.status !== 'queued') return conflict('Only queued commands can be cancelled')
    c.status = 'cancelled'
    emit('command.updated', { command: c })
    return ok(c)
  })),

  http.get(path('/uplink-messages'), authed(({ request }) => {
    const q = query(request)
    let items = db.uplinkMessages
    if (q.get('projectId')) {
      const ids = new Set(db.devices.filter((d) => d.projectId === q.get('projectId')).map((d) => d.id))
      items = items.filter((m) => ids.has(m.deviceId))
    }
    if (q.get('deviceId')) items = items.filter((m) => m.deviceId === q.get('deviceId'))
    items = filterIn(items, multi(q, 'kind'), (m) => m.kind)
    items = between(items, q, (m) => m.receivedAt)
    items = search(items, q.get('q'), (m) => [m.deviceName])
    return ok<UplinkMessagePage>(page(sorted(items, q.get('sort') ?? '-receivedAt'), q))
  })),
]
