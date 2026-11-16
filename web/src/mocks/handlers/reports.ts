/**
 * Reports: analytics overview, export jobs and report schedules.
 *
 * DEMO NOTE: this mock has no PDF or Excel renderer. Whatever format is requested (pdf, xlsx or
 * csv), `GET {apiBase}/mock-export/:id` returns a CSV text built from the in-memory database,
 * so the downloaded file is always named `.csv`. A real backend would render the requested
 * format; only the front end contract (`url` of a ready export) stays the same.
 */
import { http, HttpResponse } from 'msw'
import type {
  AlarmType,
  PipeMaterial,
  ReportExport,
  ReportExportCreate,
  ReportExportPage,
  ReportFormat,
  ReportFrequency,
  ReportOverview,
  ReportSchedule,
  ReportScheduleCreate,
  ReportScheduleUpdate,
  ReportType,
} from '@/api/types'
import { config } from '@/config'
import { toCsv } from '@/lib/csv'
import { audit, db, nextId, nowIso, userRef } from '../db'
import { authed, between, fail, forbidden, hasPermission, invalid, multi, noContent, notFound, ok, page, path, query, created, sorted } from '../http'
import { DAY, HOUR } from '../seed/people'
import { clamp, createRng, round } from '../seed/rng'

type Interval = 'day' | 'week' | 'month'
const REPORT_TYPES: ReportType[] = ['leak_summary', 'device_health', 'work_order_summary', 'alarm_summary']
const FORMATS: ReportFormat[] = ['pdf', 'xlsx', 'csv']
const FREQUENCIES: ReportFrequency[] = ['daily', 'weekly', 'monthly']
const ALARM_TYPES: AlarmType[] = ['leak_suspected', 'noise_threshold', 'device_offline', 'battery_low', 'signal_weak', 'tamper', 'config_changed']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ------------------------------------------------------------------ period helpers (UTC)
const startOfDay = (ms: number) => Math.floor(ms / DAY) * DAY
/** Monday 00:00 UTC of the week containing `ms`. */
const startOfWeek = (ms: number) => {
  const d = startOfDay(ms)
  const dow = (new Date(d).getUTCDay() + 6) % 7
  return d - dow * DAY
}
const startOfMonth = (ms: number) => {
  const d = new Date(ms)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
}
const nextPeriod = (start: number, interval: Interval) => {
  if (interval === 'day') return start + DAY
  if (interval === 'week') return start + 7 * DAY
  const d = new Date(start)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
}
const periodStart = (ms: number, interval: Interval) => (interval === 'day' ? startOfDay(ms) : interval === 'week' ? startOfWeek(ms) : startOfMonth(ms))
const periodKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function buckets(from: number, to: number, interval: Interval): number[] {
  const out: number[] = []
  for (let s = periodStart(from, interval); s <= to && out.length < 800; s = nextPeriod(s, interval)) out.push(s)
  return out
}

const hours = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / HOUR
const mean = (xs: number[]) => (xs.length ? round(xs.reduce((s, x) => s + x, 0) / xs.length, 1) : null)
const inRange = (iso: string | null | undefined, from: number, to: number) => {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return t >= from && t <= to
}

// ------------------------------------------------------------------ overview
function overview(q: URLSearchParams): ReportOverview {
  const to = q.get('to') ? new Date(q.get('to')!).getTime() : Date.now()
  const from = q.get('from') ? new Date(q.get('from')!).getTime() : to - 90 * DAY
  const interval = (['day', 'week', 'month'].includes(q.get('interval') ?? '') ? q.get('interval') : 'week') as Interval
  const projectId = q.get('projectId')
  const zoneId = q.get('zoneId')

  const devices = db.devices.filter((d) => (!projectId || d.projectId === projectId) && (!zoneId || d.zoneId === zoneId))
  const deviceIds = new Set(devices.map((d) => d.id))
  const leaks = db.leakPoints.filter((l) => (!projectId || l.projectId === projectId) && (!zoneId || l.zoneId === zoneId))
  const alarms = db.alarms.filter((a) => (!projectId || a.projectId === projectId) && (!zoneId || (a.device && deviceIds.has(a.device.id))) && inRange(a.occurredAt, from, to))
  const orders = db.workOrders.filter((w) => (!projectId || w.projectId === projectId) && (!zoneId || (w.device && deviceIds.has(w.device.id))))

  const dismissedAt = (leakId: string, fallback: string) => db.leakEvents.find((e) => e.leakPointId === leakId && e.toStatus === 'dismissed')?.occurredAt ?? fallback

  const bs = buckets(from, to, interval)
  const idx = (iso: string | null | undefined) => {
    if (!iso) return -1
    const t = new Date(iso).getTime()
    if (t < from || t > to) return -1
    const s = periodStart(t, interval)
    return bs.indexOf(s)
  }
  const leakTrend = bs.map((s) => ({ period: periodKey(s), suspected: 0, confirmed: 0, repaired: 0, dismissed: 0 }))
  const repairHours: number[][] = bs.map(() => [])
  for (const l of leaks) {
    const a = idx(l.detectedAt)
    if (a >= 0) leakTrend[a].suspected++
    const b = idx(l.confirmedAt)
    if (b >= 0) leakTrend[b].confirmed++
    const c = idx(l.repairedAt)
    if (c >= 0) {
      leakTrend[c].repaired++
      if (l.confirmedAt) repairHours[c].push(hours(l.confirmedAt, l.repairedAt!))
    }
    if (l.status === 'dismissed') {
      const d = idx(dismissedAt(l.id, l.detectedAt))
      if (d >= 0) leakTrend[d].dismissed++
    }
  }
  const repairTimeTrend = bs.map((s, i) => ({ period: periodKey(s), meanHours: mean(repairHours[i]) }))

  const repaired = leaks.filter((l) => inRange(l.repairedAt, from, to))
  const confirmedInRange = leaks.filter((l) => inRange(l.confirmedAt, from, to))
  const savedM3 = repaired.reduce((s, l) => s + ((l.estimatedLossLpm ?? 0) * Math.max(0, (to - new Date(l.repairedAt!).getTime()) / 60_000)) / 1000, 0)
  const availability = (ds: typeof devices) => (ds.length ? round((ds.filter((d) => d.status !== 'offline').length / ds.length) * 100, 1) : 0)
  const nowAvail = availability(devices)

  // No historical uptime in the mock database: a smooth, seeded series that ends at the current value.
  const rng = createRng(77310 + bs.length * 7 + (zoneId ? 13 : 0) + (projectId ? projectId.length : 0))
  const noise: number[] = []
  let v = 0
  for (let i = 0; i < bs.length; i++) {
    v = v * 0.8 + rng.gauss(0, 1.1)
    noise.push(v)
  }
  const last = noise[noise.length - 1] ?? 0
  const availabilityTrend = bs.map((s, i) => ({ period: periodKey(s), onlinePct: round(clamp(nowAvail + noise[i] - last, 60, 100), 1) }))

  const alarmCounts = new Map<AlarmType, number>()
  for (const a of alarms) alarmCounts.set(a.type, (alarmCounts.get(a.type) ?? 0) + 1)
  const alarmsByType = ALARM_TYPES.filter((t) => alarmCounts.has(t)).map((type) => ({ type, count: alarmCounts.get(type)! })).sort((a, b) => b.count - a.count)

  const batteryBuckets = ['0–20%', '20–40%', '40–60%', '60–80%', '80–100%']
  const batteryDistribution = batteryBuckets.map((bucket) => ({ bucket, count: 0 }))
  for (const d of devices) if (d.batteryPct != null) batteryDistribution[Math.min(4, Math.floor(clamp(d.batteryPct, 0, 100) / 20))].count++
  const signalBuckets = ['≥ -80', '-80 to -92', '-92 to -105', '< -105']
  const signalDistribution = signalBuckets.map((bucket) => ({ bucket, count: 0 }))
  for (const d of devices) {
    const s = d.network.signalDbm
    if (s == null) continue
    signalDistribution[s >= -80 ? 0 : s >= -92 ? 1 : s >= -105 ? 2 : 3].count++
  }

  const materials = new Map<PipeMaterial, number>()
  for (const l of leaks) if (l.pipeMaterial && inRange(l.detectedAt, from, to)) materials.set(l.pipeMaterial, (materials.get(l.pipeMaterial) ?? 0) + 1)
  const leaksByMaterial = [...materials].map(([material, count]) => ({ material, count })).sort((a, b) => b.count - a.count)

  const zoneComparison = db.zones
    .filter((z) => !projectId || z.projectId === projectId)
    .map((z) => {
      const zl = db.leakPoints.filter((l) => l.zoneId === z.id)
      const open = zl.filter((l) => l.status === 'suspected' || l.status === 'confirmed').length
      const done = zl.filter((l) => l.status === 'repaired').length
      return {
        zoneId: z.id,
        zoneName: z.name,
        devices: db.devices.filter((d) => d.zoneId === z.id).length,
        pipeLengthKm: z.pipeLengthKm,
        openLeaks: open,
        repairedLeaks: done,
        leaksPerKm: z.pipeLengthKm > 0 ? round((open + done) / z.pipeLengthKm, 2) : 0,
      }
    })

  const projectComparison = db.projects.map((p) => {
    const pl = db.leakPoints.filter((l) => l.projectId === p.id)
    const pd = db.devices.filter((d) => d.projectId === p.id)
    return {
      projectId: p.id,
      projectName: p.name,
      devices: pd.length,
      availabilityPct: availability(pd),
      openLeaks: pl.filter((l) => l.status === 'suspected' || l.status === 'confirmed').length,
      repairedLeaks: pl.filter((l) => l.status === 'repaired').length,
      meanTimeToRepairHours: mean(pl.filter((l) => l.repairedAt && l.confirmedAt).map((l) => hours(l.confirmedAt!, l.repairedAt!))),
    }
  })

  return {
    range: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    kpis: {
      leaksDetected: leaks.filter((l) => inRange(l.detectedAt, from, to)).length,
      leaksRepaired: repaired.length,
      meanTimeToRepairHours: mean(repaired.filter((l) => l.confirmedAt).map((l) => hours(l.confirmedAt!, l.repairedAt!))),
      meanTimeToConfirmHours: mean(confirmedInRange.map((l) => hours(l.detectedAt, l.confirmedAt!))),
      estimatedWaterSavedM3: round(savedM3, 0),
      deviceAvailabilityPct: nowAvail,
      alarmsRaised: alarms.length,
      workOrdersCompleted: orders.filter((w) => inRange(w.completedAt, from, to)).length,
    },
    leakTrend,
    repairTimeTrend,
    availabilityTrend,
    alarmsByType,
    batteryDistribution,
    signalDistribution,
    leaksByMaterial,
    projectComparison,
    zoneComparison,
  }
}

// ------------------------------------------------------------------ export jobs
const exportsStore: ReportExport[] = []
const exportUrl = (id: string) => `${config.apiBaseUrl}/mock-export/${id}`

/** CSV body for an export, generated from the database at download time. */
function csvFor(job: ReportExport): string {
  const from = new Date(job.range.from).getTime()
  const to = new Date(job.range.to).getTime()
  const inProject = (projectId: string) => !job.projectId || projectId === job.projectId
  switch (job.type) {
    case 'leak_summary':
      return toCsv(
        db.leakPoints.filter((l) => inProject(l.projectId) && inRange(l.detectedAt, from, to)),
        [
          { header: 'Code', value: (l) => l.code },
          { header: 'Status', value: (l) => l.status },
          { header: 'Zone', value: (l) => l.zoneName },
          { header: 'Pipe material', value: (l) => l.pipeMaterial },
          { header: 'Estimated loss (L/min)', value: (l) => l.estimatedLossLpm },
          { header: 'Detected at', value: (l) => l.detectedAt },
          { header: 'Confirmed at', value: (l) => l.confirmedAt },
          { header: 'Repaired at', value: (l) => l.repairedAt },
        ],
      )
    case 'device_health':
      return toCsv(
        db.devices.filter((d) => inProject(d.projectId)),
        [
          { header: 'Name', value: (d) => d.name },
          { header: 'Serial number', value: (d) => d.serialNumber },
          { header: 'Status', value: (d) => d.status },
          { header: 'Zone', value: (d) => d.zoneName },
          { header: 'Battery (%)', value: (d) => d.batteryPct },
          { header: 'Signal (dBm)', value: (d) => d.network.signalDbm },
          { header: 'Last seen', value: (d) => d.lastSeenAt },
        ],
      )
    case 'work_order_summary':
      return toCsv(
        db.workOrders.filter((w) => inProject(w.projectId) && inRange(w.createdAt, from, to)),
        [
          { header: 'Code', value: (w) => w.code },
          { header: 'Title', value: (w) => w.title },
          { header: 'Type', value: (w) => w.type },
          { header: 'Priority', value: (w) => w.priority },
          { header: 'Status', value: (w) => w.status },
          { header: 'Created at', value: (w) => w.createdAt },
          { header: 'Completed at', value: (w) => w.completedAt },
        ],
      )
    case 'alarm_summary':
      return toCsv(
        db.alarms.filter((a) => inProject(a.projectId) && inRange(a.occurredAt, from, to)),
        [
          { header: 'Type', value: (a) => a.type },
          { header: 'Severity', value: (a) => a.severity },
          { header: 'Status', value: (a) => a.status },
          { header: 'Device', value: (a) => a.device?.name },
          { header: 'Occurred at', value: (a) => a.occurredAt },
          { header: 'Resolved at', value: (a) => a.resolvedAt },
        ],
      )
  }
}
const csvBytes = (job: ReportExport) => new TextEncoder().encode('﻿' + csvFor(job)).length

;(function seedExports() {
  const rng = createRng(40417)
  const users = db.users.filter((u) => u.status !== 'disabled')
  const plan: { type: ReportType; format: ReportFormat; ageDays: number; spanDays: number; status: ReportExport['status']; project: boolean }[] = [
    { type: 'leak_summary', format: 'pdf', ageDays: 2, spanDays: 30, status: 'ready', project: true },
    { type: 'device_health', format: 'xlsx', ageDays: 6, spanDays: 30, status: 'ready', project: false },
    { type: 'alarm_summary', format: 'csv', ageDays: 11, spanDays: 90, status: 'ready', project: true },
    { type: 'work_order_summary', format: 'pdf', ageDays: 19, spanDays: 60, status: 'failed', project: true },
    { type: 'leak_summary', format: 'xlsx', ageDays: 34, spanDays: 90, status: 'ready', project: false },
  ]
  plan.forEach((p, i) => {
    const requestedAt = db.now - p.ageDays * DAY - rng.int(0, 10) * HOUR
    const job: ReportExport = {
      id: `rex_${String(i + 1).padStart(4, '0')}`,
      type: p.type,
      format: p.format,
      status: p.status,
      range: { from: new Date(requestedAt - p.spanDays * DAY).toISOString(), to: new Date(requestedAt).toISOString() },
      projectId: p.project ? db.projects[rng.int(0, db.projects.length - 1)].id : null,
      requestedBy: userRef(rng.pick(users)),
      requestedAt: new Date(requestedAt).toISOString(),
      readyAt: null,
      url: null,
      sizeBytes: null,
    }
    if (p.status === 'ready') {
      job.readyAt = new Date(requestedAt + rng.int(3, 40) * 1000).toISOString()
      job.url = exportUrl(job.id)
      job.sizeBytes = csvBytes(job)
    }
    exportsStore.push(job)
  })
})()

// ------------------------------------------------------------------ schedules
function nextRun(frequency: ReportFrequency, from = Date.now()): string {
  const day = startOfDay(from)
  const at = 6 * HOUR
  let t: number
  if (frequency === 'daily') t = day + at > from ? day + at : day + DAY + at
  else if (frequency === 'weekly') {
    const monday = startOfWeek(from) + at
    t = monday > from ? monday : monday + 7 * DAY
  } else {
    const first = startOfMonth(from) + at
    t = first > from ? first : nextPeriod(startOfMonth(from), 'month') + at
  }
  return new Date(t).toISOString()
}

const schedules: ReportSchedule[] = (() => {
  const admin = db.users.find((u) => u.role === 'super_admin') ?? db.users[0]
  const mk = (id: string, name: string, type: ReportType, format: ReportFormat, frequency: ReportFrequency, projectId: string | null, recipients: string[], enabled: boolean, lastDays: number | null): ReportSchedule => ({
    id,
    name,
    type,
    format,
    frequency,
    projectId,
    recipients,
    enabled,
    nextRunAt: enabled ? nextRun(frequency) : null,
    lastRunAt: lastDays == null ? null : new Date(db.now - lastDays * DAY).toISOString(),
    createdBy: userRef(admin),
  })
  return [
    mk('rsc_0001', 'Weekly leak summary', 'leak_summary', 'pdf', 'weekly', null, ['ops@leakdoc.io', 'manager@leakdoc.io'], true, 4),
    mk('rsc_0002', 'Monthly sensor health', 'device_health', 'xlsx', 'monthly', db.projects[0]?.id ?? null, ['assets@leakdoc.io'], true, 12),
    mk('rsc_0003', 'Daily alarm digest', 'alarm_summary', 'csv', 'daily', null, ['control-room@leakdoc.io'], false, 31),
  ]
})()

function validSchedule(b: Partial<ReportScheduleCreate>, requireAll: boolean): string | null {
  if ((requireAll || b.name !== undefined) && !b.name?.trim()) return 'A name is required'
  if ((requireAll || b.type !== undefined) && !REPORT_TYPES.includes(b.type as ReportType)) return 'Choose a report type'
  if ((requireAll || b.format !== undefined) && !FORMATS.includes(b.format as ReportFormat)) return 'Choose a format'
  if ((requireAll || b.frequency !== undefined) && !FREQUENCIES.includes(b.frequency as ReportFrequency)) return 'Choose a frequency'
  if (requireAll || b.recipients !== undefined) {
    if (!b.recipients?.length) return 'Add at least one recipient'
    if (b.recipients.some((r) => !EMAIL.test(r))) return 'Every recipient must be a valid email address'
  }
  return null
}

export default [
  http.get(path('/reports/overview'), authed(({ request }) => ok<ReportOverview>(overview(query(request))))),

  http.get(path('/report-exports'), authed(({ request }) => {
    const q = query(request)
    const projectId = q.get('projectId')
    let items = projectId ? exportsStore.filter((e) => !e.projectId || e.projectId === projectId) : exportsStore
    items = between(items, q, (e) => e.requestedAt)
    const term = q.get('q')?.trim().toLowerCase()
    if (term) items = items.filter((e) => e.type.includes(term) || e.format.includes(term) || e.requestedBy.name.toLowerCase().includes(term))
    const status = multi(q, 'status')
    if (status.length) items = items.filter((e) => status.includes(e.status))
    return ok<ReportExportPage>(page(sorted(items, q.get('sort') ?? '-requestedAt'), q))
  })),

  http.post(path('/report-exports'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'reports.export')) return forbidden()
    const body = (await request.json()) as ReportExportCreate
    if (!REPORT_TYPES.includes(body.type)) return invalid('Choose a report type')
    if (!FORMATS.includes(body.format)) return invalid('Choose a format')
    if (!body.from || !body.to || Number.isNaN(Date.parse(body.from)) || Number.isNaN(Date.parse(body.to)) || body.from > body.to) return invalid('Choose a valid date range')
    const job: ReportExport = {
      id: nextId('rex'),
      type: body.type,
      format: body.format,
      status: 'pending',
      range: { from: body.from, to: body.to },
      projectId: body.projectId ?? null,
      requestedBy: userRef(user),
      requestedAt: nowIso(),
      readyAt: null,
      url: null,
      sizeBytes: null,
    }
    exportsStore.unshift(job)
    audit(user, 'export', 'report', { id: job.id, label: job.type, projectId: job.projectId }, `Requested ${job.type.replace(/_/g, ' ')} export (${job.format})`)
    // The file "renders" for a couple of seconds, then becomes downloadable.
    setTimeout(() => {
      job.status = 'ready'
      job.readyAt = nowIso()
      job.url = exportUrl(job.id)
      job.sizeBytes = csvBytes(job)
    }, 2500)
    return created<ReportExport>({ ...job })
  })),

  // Demo download: always CSV, whatever format was requested (see the note at the top).
  http.get(path('/mock-export/:id'), ({ params }) => {
    const job = exportsStore.find((e) => e.id === params.id)
    if (!job) return fail(404, 'not_found', 'Export not found')
    if (job.status !== 'ready') return fail(409, 'conflict', 'This export is not ready')
    const name = `leakdoc-${job.type}-${job.range.from.slice(0, 10)}_${job.range.to.slice(0, 10)}.csv`
    return new HttpResponse('﻿' + csvFor(job), {
      status: 200,
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` },
    })
  }),

  http.get(path('/report-schedules'), authed(() => ok<{ items: ReportSchedule[] }>({ items: schedules }))),

  http.post(path('/report-schedules'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'reports.export')) return forbidden()
    const body = (await request.json()) as ReportScheduleCreate
    const err = validSchedule(body, true)
    if (err) return invalid(err)
    const s: ReportSchedule = {
      id: nextId('rsc'),
      name: body.name.trim(),
      type: body.type,
      format: body.format,
      frequency: body.frequency,
      projectId: body.projectId ?? null,
      recipients: body.recipients,
      enabled: body.enabled ?? true,
      nextRunAt: null,
      lastRunAt: null,
      createdBy: userRef(user),
    }
    s.nextRunAt = s.enabled ? nextRun(s.frequency) : null
    schedules.push(s)
    audit(user, 'create', 'report', { id: s.id, label: s.name, projectId: s.projectId }, `Created report schedule ${s.name}`)
    return created<ReportSchedule>(s)
  })),

  http.patch(path('/report-schedules/:scheduleId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, 'reports.export')) return forbidden()
    const s = schedules.find((x) => x.id === params.scheduleId)
    if (!s) return notFound('Report schedule')
    const body = (await request.json()) as ReportScheduleUpdate
    const err = validSchedule(body, false)
    if (err) return invalid(err)
    const changes = (Object.keys(body) as (keyof ReportScheduleUpdate)[])
      .filter((k) => JSON.stringify(body[k]) !== JSON.stringify(s[k]))
      .map((k) => ({ field: k, before: s[k], after: body[k] }))
    if (body.name !== undefined) s.name = body.name.trim()
    if (body.type !== undefined) s.type = body.type
    if (body.format !== undefined) s.format = body.format
    if (body.frequency !== undefined) s.frequency = body.frequency
    if (body.projectId !== undefined) s.projectId = body.projectId
    if (body.recipients !== undefined) s.recipients = body.recipients
    if (body.enabled !== undefined) s.enabled = body.enabled
    s.nextRunAt = s.enabled ? nextRun(s.frequency) : null
    audit(user, 'update', 'report', { id: s.id, label: s.name, projectId: s.projectId }, `Updated report schedule ${s.name}`, changes)
    return ok<ReportSchedule>(s)
  })),

  http.delete(path('/report-schedules/:scheduleId'), authed(({ params, user }) => {
    if (!hasPermission(user, 'reports.export')) return forbidden()
    const i = schedules.findIndex((x) => x.id === params.scheduleId)
    if (i < 0) return notFound('Report schedule')
    const [s] = schedules.splice(i, 1)
    audit(user, 'delete', 'report', { id: s.id, label: s.name, projectId: s.projectId }, `Deleted report schedule ${s.name}`)
    return noContent()
  })),
]
