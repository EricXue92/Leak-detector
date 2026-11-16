/** Sign-in, current user, dashboard summary, global search, inbox and demo audio. */
import { http, HttpResponse } from 'msw'
import type { AuthSession, CurrentUser, DashboardSummary, Notification, NotificationPage, User } from '@/api/types'
import { audit, db, nowIso } from '../db'
import { authed, between, bool, fail, filterIn, multi, noContent, notFound, ok, page, patch, path, query, scoped, search, tokenFor, userFromRequest } from '../http'
import { DAY } from '../seed/people'
import { createRng, round } from '../seed/rng'
import { wavFor } from '../signal'
import { deviceStats } from '../stats'

export const DEMO_PASSWORD = 'demo1234'

export function currentUser(u: User): CurrentUser {
  const all = u.role === 'super_admin'
  const projects = db.projects.filter((p) => all || u.projectIds.includes(p.id))
  const orgIds = new Set(projects.map((p) => p.organizationId))
  return {
    ...u,
    permissions: db.roles.find((r) => r.key === u.role)?.permissions ?? [],
    organizations: db.organizations.filter((o) => orgIds.has(o.id)).map((o) => ({ id: o.id, name: o.name })),
    projects: projects.map((p) => ({ id: p.id, name: p.name, organizationId: p.organizationId })),
  }
}

const session = (u: User): AuthSession => ({ accessToken: tokenFor(u), refreshToken: tokenFor(u), expiresIn: 3600, user: currentUser(u) })

export default [
  http.post(path('/auth/login'), async ({ request }) => {
    const body = (await request.json()) as { email?: string; password?: string }
    const user = db.users.find((u) => u.email.toLowerCase() === body.email?.trim().toLowerCase())
    if (!user || body.password !== DEMO_PASSWORD) return fail(401, 'invalid_credentials', 'Email or password is incorrect')
    if (user.status === 'disabled') return fail(403, 'account_disabled', 'This account is disabled')
    user.lastLoginAt = nowIso()
    audit(user, 'login', 'session', {}, `${user.name} signed in`)
    return ok(session(user))
  }),
  http.post(path('/auth/refresh'), ({ request }) => {
    const user = userFromRequest(request)
    return user ? ok(session(user)) : fail(401, 'unauthorized', 'Sign in to continue')
  }),
  http.post(path('/auth/logout'), () => noContent()),
  http.post(path('/auth/forgot-password'), () => noContent()),

  http.get(path('/me'), authed(({ user }) => ok(currentUser(user)))),
  http.patch(path('/me'), authed(async ({ request, user }) => {
    patch(user, (await request.json()) as Partial<User>, ['name', 'phone', 'locale', 'timezone', 'avatarUrl'])
    return ok(currentUser(user))
  })),
  http.post(path('/me/password'), authed(async ({ request }) => {
    const body = (await request.json()) as { currentPassword?: string; newPassword?: string }
    if (body.currentPassword !== DEMO_PASSWORD) return fail(422, 'validation_error', 'Current password is incorrect')
    return noContent()
  })),

  http.get(path('/dashboard/summary'), authed(({ request }) => {
    const q = query(request)
    const devices = scoped(db.devices, q)
    const leaks = scoped(db.leakPoints, q)
    const deviceIds = new Set(devices.map((d) => d.id))
    const alarms = scoped(db.alarms, new URLSearchParams(q.get('projectId') ? { projectId: q.get('projectId')! } : {})).filter((a) => !q.get('zoneId') || (a.device && deviceIds.has(a.device.id)))
    const orders = scoped(db.workOrders, new URLSearchParams(q.get('projectId') ? { projectId: q.get('projectId')! } : {}))
    const open = alarms.filter((a) => a.status === 'open')
    const monthStart = new Date()
    monthStart.setUTCDate(1)
    monthStart.setUTCHours(0, 0, 0, 0)
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    const stats = deviceStats(devices)
    const onlineNow = stats.total ? ((stats.total - stats.byStatus.offline) / stats.total) * 100 : 100
    const rng = createRng(77)
    const summary: DashboardSummary = {
      devices: stats,
      leaks: {
        total: leaks.length,
        suspected: leaks.filter((l) => l.status === 'suspected').length,
        confirmed: leaks.filter((l) => l.status === 'confirmed').length,
        repaired: leaks.filter((l) => l.status === 'repaired').length,
        dismissed: leaks.filter((l) => l.status === 'dismissed').length,
      },
      alarms: {
        open: open.length,
        critical: open.filter((a) => a.severity === 'critical').length,
        warning: open.filter((a) => a.severity === 'warning').length,
        info: open.filter((a) => a.severity === 'info').length,
        acknowledged: alarms.filter((a) => a.status === 'acknowledged').length,
      },
      workOrders: {
        open: orders.filter((w) => w.status === 'open').length,
        assigned: orders.filter((w) => w.status === 'assigned').length,
        inProgress: orders.filter((w) => w.status === 'in_progress').length,
        overdue: orders.filter((w) => w.overdue).length,
        completedThisMonth: orders.filter((w) => w.completedAt && w.completedAt >= monthStart.toISOString()).length,
      },
      leakTrend: Array.from({ length: 30 }, (_, i) => {
        const date = day(Date.now() - (29 - i) * DAY)
        return {
          date,
          suspected: leaks.filter((l) => l.detectedAt.slice(0, 10) === date).length,
          confirmed: leaks.filter((l) => l.confirmedAt?.slice(0, 10) === date).length,
          repaired: leaks.filter((l) => l.repairedAt?.slice(0, 10) === date).length,
        }
      }),
      availabilityTrend: Array.from({ length: 30 }, (_, i) => ({
        date: day(Date.now() - (29 - i) * DAY),
        onlinePct: round(Math.min(100, i === 29 ? onlineNow : onlineNow + rng.gauss(0.4, 1.1)), 1),
      })),
      updatedAt: nowIso(),
    }
    return ok(summary)
  })),

  http.get(path('/search'), authed(({ request }) => {
    const q = query(request)
    const term = q.get('q')
    if (!term?.trim()) return ok({ items: [] })
    const take = <T,>(items: T[], fields: (i: T) => (string | null | undefined)[]) => search(items, term, fields).slice(0, 5)
    const items = [
      ...take(scoped(db.devices, q), (d) => [d.name, d.serialNumber, d.location.address]).map((d) => ({ type: 'device' as const, id: d.id, title: d.name, subtitle: d.location.address })),
      ...take(scoped(db.leakPoints, q), (l) => [l.code, l.location.address]).map((l) => ({ type: 'leak_point' as const, id: l.id, title: l.code, subtitle: l.location.address })),
      ...take(scoped(db.workOrders, q), (w) => [w.code, w.title]).map((w) => ({ type: 'work_order' as const, id: w.id, title: w.code, subtitle: w.title })),
      ...take(scoped(db.zones, q), (z) => [z.name, z.code]).map((z) => ({ type: 'zone' as const, id: z.id, title: z.name, subtitle: z.code })),
      ...take(scoped(db.pipes, q), (p) => [p.code]).map((p) => ({ type: 'pipe' as const, id: p.id, title: p.code, subtitle: `${p.material.replace('_', ' ')} DN${p.diameterMm}` })),
      ...take(scoped(db.assets, q), (a) => [a.code, a.name]).map((a) => ({ type: 'asset' as const, id: a.id, title: a.code, subtitle: a.location.address })),
      ...take(db.users, (u) => [u.name, u.email]).map((u) => ({ type: 'user' as const, id: u.id, title: u.name, subtitle: u.email })),
    ]
    return ok({ items: items.slice(0, 14) })
  })),

  // ---- Inbox of the signed-in user (rules, channels and templates: handlers/notifications.ts)
  http.get(path('/notifications'), authed(({ request }) => {
    const q = query(request)
    let items: Notification[] = db.notifications
    const read = bool(q, 'read')
    if (read !== undefined) items = items.filter((n) => n.read === read)
    items = filterIn(items, multi(q, 'severity'), (n) => n.severity)
    items = filterIn(items, multi(q, 'eventType'), (n) => n.eventType)
    items = between(items, q, (n) => n.createdAt)
    items = search(items, q.get('q'), (n) => [n.title, n.message, n.device?.name])
    return ok<NotificationPage>(page(items, q))
  })),
  http.get(path('/notifications/stats'), authed(({ request }) => {
    const items = between(db.notifications, query(request), (n) => n.createdAt)
    return ok({
      total: items.length,
      unread: items.filter((n) => !n.read).length,
      critical: items.filter((n) => n.severity === 'critical').length,
      warning: items.filter((n) => n.severity === 'warning').length,
      info: items.filter((n) => n.severity === 'info').length,
    })
  })),
  http.post(path('/notifications/read-all'), authed(() => {
    const unread = db.notifications.filter((n) => !n.read)
    unread.forEach((n) => (n.read = true))
    return ok({ updated: unread.length })
  })),
  http.post(path('/notifications/:notificationId/read'), authed(({ params }) => {
    const n = db.notifications.find((x) => x.id === params.notificationId)
    if (!n) return notFound('Notification')
    n.read = true
    return ok(n)
  })),

  // ---- Demo audio for recordings. A real backend serves these from object storage.
  http.get(path('/mock-audio/:file'), ({ params }) => {
    const id = String(params.file).replace(/\.wav$/, '')
    const m = id.match(/^rec_(.+)_(\d+)$/)
    const device = m ? db.devices.find((d) => d.id === m[1]) : undefined
    const leaky = !!device && (device.leakScore ?? 0) > 60 && Number(m![2]) < 6
    return new HttpResponse(wavFor(id, leaky), { headers: { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' } })
  }),
]
