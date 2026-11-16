/**
 * In-memory database behind the mock API. Built once per page load from a fixed seed,
 * so the demo always starts from the same state; handlers mutate it freely.
 *
 * Shared collections live here. A collection used by a single feature (for example
 * notification rules) is seeded next to that feature's handlers in ./handlers.
 */
import type { AuditLog, Command, Device, RealtimeEvent, RealtimeEventType, UplinkMessage, User, UserRef } from '@/api/types'
import { seedDevices } from './seed/devices'
import { seedNetwork } from './seed/network'
import { devRef, ref, seedOperations } from './seed/operations'
import { iso, seedPeople } from './seed/people'
import { createRng, pad } from './seed/rng'

const now = Date.now()
const rng = createRng(20260423)

const people = seedPeople(rng, now)
const net = seedNetwork(rng, people.projects, now)
const dev = seedDevices(rng, people.projects, net, now)
const ops = seedOperations(rng, { projects: people.projects, users: people.users, devices: dev.devices, deviceNode: dev.deviceNode, net, now })

export const db = {
  /** Wall-clock time the data was generated; "recent" timestamps are relative to it. */
  now,
  /** Extra randomness for handlers that create data at runtime. */
  rng,
  ...people,
  net,
  zones: net.zones,
  pipes: net.pipes,
  assets: net.assets,
  devices: dev.devices,
  deviceGroups: dev.groups,
  deviceNode: dev.deviceNode,
  ...ops,
  /** Downlink commands, newest first. History is seeded in handlers/device-comm.ts. */
  commands: [] as Command[],
  /** Uplink messages received from devices, newest first. */
  uplinkMessages: [] as UplinkMessage[],
}

// Roll-ups that depend on several collections.
export function refreshCounts() {
  for (const p of db.projects) {
    p.deviceCount = db.devices.filter((d) => d.projectId === p.id).length
    p.openLeakCount = db.leakPoints.filter((l) => l.projectId === p.id && (l.status === 'suspected' || l.status === 'confirmed')).length
  }
  for (const o of db.organizations) {
    const ids = db.projects.filter((p) => p.organizationId === o.id).map((p) => p.id)
    o.projectCount = ids.length
    o.deviceCount = db.devices.filter((d) => ids.includes(d.projectId)).length
    o.userCount = db.users.filter((u) => u.organizationId === o.id).length
  }
  for (const z of db.zones) {
    z.deviceCount = db.devices.filter((d) => d.zoneId === z.id).length
    z.openLeakCount = db.leakPoints.filter((l) => l.zoneId === z.id && (l.status === 'suspected' || l.status === 'confirmed')).length
    const ids = new Set(db.devices.filter((d) => d.zoneId === z.id).map((d) => d.id))
    z.openAlarmCount = db.alarms.filter((a) => a.status !== 'resolved' && a.device && ids.has(a.device.id)).length
  }
  for (const d of db.devices) d.openAlarmCount = db.alarms.filter((a) => a.device?.id === d.id && a.status !== 'resolved').length
  for (const r of db.roles) r.userCount = db.users.filter((u) => u.role === r.key).length
  for (const g of db.deviceGroups) {
    const childIds = db.deviceGroups.filter((c) => c.parentId === g.id).map((c) => c.id)
    g.deviceCount = db.devices.filter((d) => d.groupId === g.id || (d.groupId && childIds.includes(d.groupId))).length
  }
}
refreshCounts()

const counters = new Map<string, number>()
/** New id with the given prefix, e.g. nextId('dev') -> "dev_9001". */
export function nextId(prefix: string): string {
  const n = (counters.get(prefix) ?? 9000) + 1
  counters.set(prefix, n)
  return `${prefix}_${n}`
}
/** Next human-readable code in a yearly sequence, e.g. nextCode('WO', db.workOrders.length). */
export function nextCode(prefix: string, existing: number): string {
  return `${prefix}-${new Date().getUTCFullYear()}-${pad(existing + 1, 4)}`
}

export const userRef = (u: User): UserRef => ref(u)
export const deviceRef = (d: Device) => devRef(d)
export const nowIso = () => new Date().toISOString()
export { iso }

export function findUser(id: string | null | undefined): User | undefined {
  return id ? db.users.find((u) => u.id === id) : undefined
}
export function findDevice(id: string | null | undefined): Device | undefined {
  return id ? db.devices.find((d) => d.id === id) : undefined
}

/** Append an audit entry. Call from every handler that changes data. */
export function audit(
  actor: User | null,
  action: AuditLog['action'],
  resourceType: string,
  resource: { id?: string | null; label?: string | null; projectId?: string | null },
  summary: string,
  changes: AuditLog['changes'] = [],
) {
  db.auditLogs.unshift({
    id: nextId('aud'),
    occurredAt: nowIso(),
    actor: actor ? userRef(actor) : null,
    action,
    resourceType,
    resourceId: resource.id ?? null,
    resourceLabel: resource.label ?? null,
    summary,
    ipAddress: '203.0.113.24',
    projectId: resource.projectId ?? null,
    changes,
  })
}

/**
 * Queue a downlink command. A device that is awake picks it up within seconds; a sleeping
 * NB-IoT logger keeps it queued until its next upload window (see mocks/realtime.ts).
 */
export function queueCommand(actor: User, device: Device, type: Command['type'], params: Record<string, unknown> = {}, batchId: string | null = null, expiresInMin = 1440): Command {
  const command: Command = {
    id: nextId('cmd'),
    deviceId: device.id,
    deviceName: device.name,
    type,
    params,
    status: 'queued',
    createdBy: userRef(actor),
    createdAt: nowIso(),
    sentAt: null,
    ackAt: null,
    expiresAt: new Date(Date.now() + expiresInMin * 60_000).toISOString(),
    resultMessage: null,
    batchId,
  }
  db.commands.unshift(command)
  audit(actor, 'command', 'command', { id: command.id, label: device.name, projectId: device.projectId }, `Sent "${type.replace(/_/g, ' ')}" to ${device.name}`)
  emit('command.updated', { command })
  return command
}

// ---------------------------------------------------------------- realtime bus
type Listener = (event: RealtimeEvent) => void
const listeners = new Set<Listener>()

/** Push an event to every connected client of the mock WebSocket. */
export function emit(type: RealtimeEventType, data: Record<string, unknown>) {
  const event = { type, occurredAt: nowIso(), data } as RealtimeEvent
  listeners.forEach((l) => l(event))
}
export function onEmit(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
