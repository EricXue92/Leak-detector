/** System settings and API keys. */
import { http } from 'msw'
import type { ApiKey, ApiKeyCreate, ApiKeyCreated, SystemSettings, SystemSettingsUpdate } from '@/api/types'
import { audit, db, nextId, nowIso, userRef } from '../db'
import { authed, created, invalid, noContent, notFound, ok, path } from '../http'
import { createRng } from '../seed/rng'

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const rng = createRng(77031)

let settings: SystemSettings = {
  platformName: 'LeakDoc',
  defaultLocale: 'en',
  defaultTimezone: 'Asia/Hong_Kong',
  unitSystem: 'metric',
  dateFormat: 'DD MMM YYYY',
  map: { defaultBasemap: 'streets', defaultCenter: { lat: 22.3193, lng: 114.1694 }, defaultZoom: 11, clusterMarkers: true },
  retention: { telemetryDays: 365, recordingDays: 90, auditLogDays: 730, uplinkMessageDays: 30 },
  alarmDefaults: { noiseThresholdDb: 35, offlineAfterMinutes: 1440, lowBatteryPct: 20, weakSignalDbm: -105 },
  updatedAt: ago(12),
}

const creator = () => db.users.find((u) => u.role === 'super_admin') ?? db.users[0]
const token = (len: number) => Array.from({ length: len }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(rng.next() * 36)]).join('')

const apiKeys: ApiKey[] = [
  { id: 'key_0001', name: 'SCADA integration', prefix: 'ld_live_a3f9', scopes: ['devices.read', 'alarms.read'], createdBy: userRef(creator()), createdAt: ago(210), lastUsedAt: ago(0.02), expiresAt: null },
  { id: 'key_0002', name: 'GIS sync', prefix: 'ld_live_7c21', scopes: ['devices.read', 'leak_points.read'], createdBy: userRef(creator()), createdAt: ago(120), lastUsedAt: ago(1), expiresAt: new Date(Date.now() + 200 * DAY).toISOString() },
  { id: 'key_0003', name: 'Reporting export', prefix: 'ld_live_e08b', scopes: ['reports.read'], createdBy: userRef(creator()), createdAt: ago(400), lastUsedAt: ago(45), expiresAt: ago(20) },
]

const GROUPS = ['map', 'retention', 'alarmDefaults'] as const
const LEAF = ['platformName', 'defaultLocale', 'defaultTimezone', 'unitSystem', 'dateFormat'] as const

export default [
  http.get(path('/settings'), authed(() => ok<SystemSettings>(settings))),

  http.put(path('/settings'), authed(async ({ request, user }) => {
    const body = (await request.json()) as SystemSettingsUpdate
    const changes: { field: string; before: unknown; after: unknown }[] = []
    const next = structuredClone(settings)
    for (const k of LEAF) {
      const v = body[k]
      if (v !== undefined && v !== settings[k]) {
        changes.push({ field: k, before: settings[k], after: v })
        ;(next as Record<string, unknown>)[k] = v
      }
    }
    for (const g of GROUPS) {
      const patch = body[g] as Record<string, unknown> | undefined
      if (!patch) continue
      for (const [k, v] of Object.entries(patch)) {
        const before = (settings[g] as Record<string, unknown>)[k]
        if (v === undefined || JSON.stringify(v) === JSON.stringify(before)) continue
        changes.push({ field: `${g}.${k}`, before, after: v })
        ;(next[g] as Record<string, unknown>)[k] = v
      }
    }
    if (!next.platformName.trim()) return invalid('Platform name is required')
    settings = { ...next, updatedAt: nowIso() }
    audit(user, 'update', 'settings', { label: 'System settings' }, 'Updated system settings', changes)
    return ok<SystemSettings>(settings)
  })),

  http.get(path('/api-keys'), authed(() => ok<{ items: ApiKey[] }>({ items: apiKeys }))),

  http.post(path('/api-keys'), authed(async ({ request, user }) => {
    const body = (await request.json()) as ApiKeyCreate
    if (!body.name?.trim() || !body.scopes?.length) return invalid('Name and at least one scope are required')
    const prefix = `ld_live_${token(4)}`
    const key: ApiKeyCreated = {
      id: nextId('key'), name: body.name.trim(), prefix, scopes: body.scopes, createdBy: userRef(user),
      createdAt: nowIso(), lastUsedAt: null, expiresAt: body.expiresAt ?? null, secret: `${prefix}_${token(32)}`,
    }
    const { secret: _secret, ...stored } = key
    apiKeys.unshift(stored)
    audit(user, 'create', 'settings', { id: key.id, label: key.name }, `Created API key ${key.name}`)
    return created<ApiKeyCreated>(key)
  })),

  http.delete(path('/api-keys/:apiKeyId'), authed(({ params, user }) => {
    const i = apiKeys.findIndex((k) => k.id === params.apiKeyId)
    if (i < 0) return notFound('API key')
    const [key] = apiKeys.splice(i, 1)
    audit(user, 'delete', 'settings', { id: key.id, label: key.name }, `Revoked API key ${key.name}`)
    return noContent()
  })),
]
