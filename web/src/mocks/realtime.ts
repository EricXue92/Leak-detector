/**
 * Mock of the realtime channel (`GET /ws`) plus a small simulation that keeps the demo alive:
 * loggers wake up and go back to sleep, queued commands progress, and now and then an alarm arrives.
 */
import { ws } from 'msw'
import type { Alarm, UplinkMessage } from '@/api/types'
import { config } from '@/config'
import { db, deviceRef, emit, nextId, nowIso, onEmit } from './db'
import { markConfigReported } from './handlers/devices'

const channel = ws.link(`*${config.wsUrl}`)

export const realtimeHandlers = [
  channel.addEventListener('connection', ({ client }) => {
    const off = onEmit((event) => client.send(JSON.stringify(event)))
    client.addEventListener('close', off)
  }),
]

function uplink(deviceId: string, deviceName: string, kind: UplinkMessage['kind'], payload: Record<string, unknown>, signalDbm: number | null) {
  db.uplinkMessages.unshift({ id: nextId('up'), deviceId, deviceName, receivedAt: nowIso(), kind, sizeBytes: 40 + JSON.stringify(payload).length, signalDbm, payload })
  if (db.uplinkMessages.length > 2000) db.uplinkMessages.length = 2000
}

/** Move commands along: queued -> sent -> delivered -> executed. */
function progressCommands() {
  for (const c of db.commands) {
    if (c.status === 'executed' || c.status === 'failed' || c.status === 'cancelled' || c.status === 'timeout') continue
    const device = db.devices.find((d) => d.id === c.deviceId)
    if (!device) continue
    if (c.expiresAt && c.expiresAt < nowIso()) {
      c.status = 'timeout'
      c.resultMessage = 'Device did not connect before the command expired'
    } else if (c.status === 'queued') {
      // Sleeping and offline loggers only take commands at their next upload window.
      if (device.status === 'sleep' || device.status === 'offline') continue
      c.status = 'sent'
      c.sentAt = nowIso()
    } else if (c.status === 'sent') {
      c.status = 'delivered'
    } else if (c.status === 'delivered') {
      const failed = Math.random() < 0.06
      c.status = failed ? 'failed' : 'executed'
      c.ackAt = nowIso()
      c.resultMessage = failed ? 'Device reported error 0x12 (busy recording)' : 'OK'
      uplink(device.id, device.name, 'command_ack', { commandId: c.id, type: c.type, result: failed ? 'error' : 'ok' }, device.network.signalDbm)
      if (!failed && c.type === 'set_config') markConfigReported(device)
      if (!failed && c.type === 'sleep') device.status = 'sleep'
    }
    emit('command.updated', { command: c })
  }
}

function tick(n: number) {
  progressCommands()

  // A logger wakes up or goes back to sleep.
  const candidates = db.devices.filter((d) => d.lifecycle === 'active' && (d.status === 'normal' || d.status === 'sleep'))
  const d = candidates[Math.floor(Math.random() * candidates.length)]
  if (d) {
    if (d.status === 'sleep') {
      d.status = 'normal'
      d.lastSeenAt = nowIso()
      uplink(d.id, d.name, 'heartbeat', { batteryPct: d.batteryPct, signalDbm: d.network.signalDbm }, d.network.signalDbm)
    } else if (n % 2 === 0) {
      d.status = 'sleep'
    } else {
      d.lastSeenAt = nowIso()
      uplink(d.id, d.name, 'telemetry', { noiseLevelDb: d.noiseLevelDb, leakScore: d.leakScore, batteryPct: d.batteryPct }, d.network.signalDbm)
      emit('device.telemetry', { deviceId: d.id, noiseLevelDb: d.noiseLevelDb, leakScore: d.leakScore })
    }
    emit('device.status_changed', { deviceId: d.id, status: d.status })
  }

  // Occasionally raise a new alarm so the bell and the alarm list visibly update.
  if (n % 9 === 4) {
    const target = db.devices.filter((x) => x.status === 'normal' && x.lifecycle === 'active')[Math.floor(Math.random() * 50)]
    if (target) {
      const alarm: Alarm = {
        id: nextId('alm'),
        projectId: target.projectId,
        type: 'noise_threshold',
        severity: 'warning',
        status: 'open',
        message: `Night noise level above threshold on ${target.name}`,
        device: deviceRef(target),
        location: { ...target.location },
        occurredAt: nowIso(),
        acknowledgedBy: null,
        acknowledgedAt: null,
        resolvedAt: null,
        assignee: null,
        leakPointId: null,
        value: 37 + Math.round(Math.random() * 6),
        threshold: 35,
        note: null,
      }
      db.alarms.unshift(alarm)
      target.openAlarmCount += 1
      const notification = { id: nextId('ntf'), eventType: 'alarm' as const, severity: alarm.severity, title: alarm.message, message: target.location.address ?? '', read: false, createdAt: alarm.occurredAt, device: alarm.device, alarmId: alarm.id, leakPointId: null, workOrderId: null, ruleId: null, ruleName: null }
      db.notifications.unshift(notification)
      emit('alarm.created', { alarm })
      emit('notification.created', { notification })
    }
  }
}

let timer: ReturnType<typeof setInterval> | undefined
export function startSimulation(intervalMs = 7000) {
  if (timer) return
  let n = 0
  timer = setInterval(() => tick(++n), intervalMs)
}
