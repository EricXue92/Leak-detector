/** Users, roles, permissions, sign-in history and the password policy. */
import { http } from 'msw'
import type { LoginLog, LoginLogPage, PasswordPolicy, Role, RoleCreate, RoleUpdate, User, UserCreate, UserPage, UserStats, UserUpdate } from '@/api/types'
import { audit, db, nextId, nowIso, refreshCounts, userRef } from '../db'
import { authed, between, bool, conflict, created, filterIn, forbidden, hasPermission, invalid, multi, noContent, notFound, ok, page, path, query, search, sorted } from '../http'
import { DAY, HOUR, MIN } from '../seed/people'
import { createRng } from '../seed/rng'

// ------------------------------------------------------------------ seed: sign-in history
const BROWSERS = [
  ['Chrome', 'Mozilla/5.0 (%OS%) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'],
  ['Edge', 'Mozilla/5.0 (%OS%) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0'],
  ['Safari', 'Mozilla/5.0 (%OS%) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'],
  ['Firefox', 'Mozilla/5.0 (%OS%; rv:127.0) Gecko/20100101 Firefox/127.0'],
] as const
const SYSTEMS: Record<string, string> = {
  Windows: 'Windows NT 10.0; Win64; x64',
  macOS: 'Macintosh; Intel Mac OS X 10_15_7',
  Android: 'Linux; Android 14; Pixel 8',
  iOS: 'iPhone; CPU iPhone OS 17_5 like Mac OS X',
}
const CITIES: Record<string, { city: string; ip: string }[]> = {
  NL: [
    { city: 'Rotterdam, NL', ip: '84.26.' },
    { city: 'Delft, NL', ip: '84.30.' },
    { city: 'Amsterdam, NL', ip: '145.90.' },
    { city: 'The Hague, NL', ip: '94.211.' },
  ],
  SG: [
    { city: 'Singapore, SG', ip: '203.116.' },
    { city: 'Singapore, SG', ip: '116.12.' },
  ],
  ALL: [
    { city: 'Amsterdam, NL', ip: '145.90.' },
    { city: 'London, GB', ip: '81.2.' },
  ],
}
const FAILURES = ['Wrong password', 'Wrong password', 'Wrong password', 'Account disabled', 'Account locked after too many attempts']

function seedLoginLogs(): LoginLog[] {
  const rng = createRng(77310421)
  const now = db.now
  const logs: LoginLog[] = []
  const make = (user: User | null, email: string, at: number, success: boolean, reason: string | null, country: string): LoginLog => {
    const [browser, uaTpl] = rng.pick(BROWSERS)
    const mobile = rng.chance(0.18)
    const os = mobile ? rng.pick(['Android', 'iOS']) : browser === 'Safari' ? 'macOS' : rng.pick(['Windows', 'macOS', 'Windows'])
    const place = rng.pick(CITIES[country] ?? CITIES.ALL)
    return {
      id: nextId('log'),
      user: user ? userRef(user) : null,
      email,
      occurredAt: new Date(at).toISOString(),
      success,
      failureReason: reason,
      ipAddress: `${place.ip}${rng.int(1, 250)}.${rng.int(1, 250)}`,
      userAgent: uaTpl.replace('%OS%', SYSTEMS[os]),
      browser,
      os,
      location: place.city,
    }
  }
  const countryOf = (u: User) => db.organizations.find((o) => o.id === u.organizationId)?.country ?? 'ALL'
  const loginUsers = db.users.filter((u) => u.status !== 'invited')
  for (let i = 0; i < 88; i++) {
    const u = rng.pick(loginUsers)
    const at = now - rng.int(10, 30 * 24 * 60) * MIN
    const fail = u.status === 'disabled' ? rng.chance(0.6) : rng.chance(0.07)
    const reason = !fail ? null : u.status === 'disabled' ? 'Account disabled' : rng.pick(FAILURES.filter((r) => r !== 'Account disabled'))
    logs.push(make(u, u.email, at, !fail, reason, countryOf(u)))
  }
  logs.push(make(null, 'admin@leakdoc.co', now - 3 * DAY - 2 * HOUR, false, 'Unknown account', 'ALL'))
  logs.push(make(null, 'j.bakker@aquanet.example', now - 11 * DAY - 5 * HOUR, false, 'Unknown account', 'NL'))
  return logs.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}
const loginLogs = seedLoginLogs()

let policy: PasswordPolicy = {
  minLength: 12,
  requireUppercase: true,
  requireNumber: true,
  requireSymbol: false,
  expireDays: 90,
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  mfaRequired: false,
  sessionTimeoutMin: 60,
}

// ------------------------------------------------------------------ helpers
const orgName = (id: string | null | undefined) => (id ? (db.organizations.find((o) => o.id === id)?.name ?? null) : null)
const roleName = (key: string) => db.roles.find((r) => r.key === key)?.name ?? key
const activeSuperAdmins = () => db.users.filter((u) => u.role === 'super_admin' && u.status === 'active')
const isLastSuperAdmin = (u: User) => u.role === 'super_admin' && u.status === 'active' && activeSuperAdmins().length <= 1
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

const LAST_ADMIN = 'This is the last active platform administrator. Make someone else a platform administrator first.'

export default [
  http.get(path('/users'), authed(({ request }) => {
    const q = query(request)
    let items = db.users
    items = filterIn(items, multi(q, 'role'), (u) => u.role)
    items = filterIn(items, multi(q, 'status'), (u) => u.status)
    if (q.get('organizationId')) items = items.filter((u) => u.organizationId === q.get('organizationId'))
    if (q.get('projectId')) items = items.filter((u) => u.projectIds.includes(q.get('projectId')!))
    items = search(items, q.get('q'), (u) => [u.name, u.email])
    return ok<UserPage>(page(sorted(items, q.get('sort') ?? 'name'), q))
  })),

  // Must come before /users/:userId.
  http.get(path('/users/stats'), authed(() => {
    return ok<UserStats>({
      total: db.users.length,
      active: db.users.filter((u) => u.status === 'active').length,
      disabled: db.users.filter((u) => u.status === 'disabled').length,
      invited: db.users.filter((u) => u.status === 'invited').length,
      admins: db.users.filter((u) => u.role === 'super_admin' || u.role === 'org_admin').length,
    })
  })),

  http.post(path('/users'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const body = (await request.json()) as UserCreate
    const email = body.email?.trim()
    if (!email || !body.name?.trim() || !body.role) return invalid('Email, name and role are required')
    if (!/^\S+@\S+\.\S+$/.test(email)) return invalid('Enter a valid email address')
    if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) return conflict(`A user with the email ${email} already exists`)
    if (!db.roles.some((r) => r.key === body.role)) return invalid('Unknown role')
    const org = db.organizations.find((o) => o.id === body.organizationId)
    const u: User = {
      id: nextId('usr'),
      email,
      name: body.name.trim(),
      phone: body.phone || null,
      avatarUrl: null,
      role: body.role,
      roleName: roleName(body.role),
      status: 'invited',
      organizationId: org?.id ?? null,
      organizationName: org?.name ?? null,
      projectIds: body.projectIds ?? [],
      locale: body.locale ?? 'en',
      timezone: body.timezone ?? org?.timezone ?? 'UTC',
      lastLoginAt: null,
      mfaEnabled: false,
      createdAt: nowIso(),
    }
    db.users.push(u)
    refreshCounts()
    audit(user, 'create', 'user', { id: u.id, label: u.name }, `Added user ${u.name}${body.sendInvite ? ' and sent an invitation' : ''}`)
    return created<User>(u)
  })),

  http.get(path('/users/:userId'), authed(({ params }) => {
    const u = db.users.find((x) => x.id === params.userId)
    return u ? ok<User>(u) : notFound('User')
  })),

  http.patch(path('/users/:userId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const u = db.users.find((x) => x.id === params.userId)
    if (!u) return notFound('User')
    const body = (await request.json()) as UserUpdate
    if (body.status && body.status !== 'active' && u.id === user.id) return conflict('You cannot disable your own account')
    if (body.role !== undefined && !db.roles.some((r) => r.key === body.role)) return invalid('Unknown role')
    const losesAdmin = (body.status !== undefined && body.status !== 'active') || (body.role !== undefined && body.role !== 'super_admin')
    if (losesAdmin && isLastSuperAdmin(u)) return conflict(LAST_ADMIN)
    if (body.name !== undefined) u.name = body.name
    if (body.phone !== undefined) u.phone = body.phone
    if (body.role !== undefined) {
      u.role = body.role
      u.roleName = roleName(body.role)
    }
    if (body.status !== undefined) u.status = body.status
    if (body.organizationId !== undefined) {
      u.organizationId = body.organizationId
      u.organizationName = orgName(body.organizationId)
    }
    if (body.projectIds !== undefined) u.projectIds = body.projectIds
    if (body.locale !== undefined) u.locale = body.locale
    if (body.timezone !== undefined) u.timezone = body.timezone
    refreshCounts()
    audit(user, 'update', 'user', { id: u.id, label: u.name }, `Updated user ${u.name}`)
    return ok<User>(u)
  })),

  http.delete(path('/users/:userId'), authed(({ params, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const i = db.users.findIndex((x) => x.id === params.userId)
    if (i < 0) return notFound('User')
    const u = db.users[i]
    if (u.id === user.id) return conflict('You cannot delete your own account')
    if (isLastSuperAdmin(u)) return conflict(LAST_ADMIN)
    db.users.splice(i, 1)
    refreshCounts()
    audit(user, 'delete', 'user', { id: u.id, label: u.name }, `Deleted user ${u.name}`)
    return noContent()
  })),

  http.post(path('/users/:userId/reset-password'), authed(({ params, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const u = db.users.find((x) => x.id === params.userId)
    if (!u) return notFound('User')
    audit(user, 'update', 'user', { id: u.id, label: u.name }, `Sent a password reset to ${u.email}`)
    return noContent()
  })),

  http.get(path('/permissions'), authed(() => ok<{ items: typeof db.permissions }>({ items: db.permissions }))),

  http.get(path('/roles'), authed(() => ok<{ items: Role[] }>({ items: db.roles }))),

  http.post(path('/roles'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const body = (await request.json()) as RoleCreate
    const name = body.name?.trim()
    if (!name) return invalid('A role name is required')
    let key = slug(name) || 'role'
    while (db.roles.some((r) => r.key === key)) key += '_2'
    const r: Role = { id: nextId('role'), key, name, description: body.description?.trim() || null, builtIn: false, permissions: body.permissions ?? [], userCount: 0 }
    db.roles.push(r)
    audit(user, 'create', 'role', { id: r.id, label: r.name }, `Created role ${r.name}`)
    return created<Role>(r)
  })),

  http.patch(path('/roles/:roleId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const r = db.roles.find((x) => x.id === params.roleId)
    if (!r) return notFound('Role')
    if (r.builtIn) return conflict('Built-in roles cannot be changed. Duplicate it as a custom role instead.')
    const body = (await request.json()) as RoleUpdate
    if (body.name !== undefined) {
      if (!body.name.trim()) return invalid('A role name is required')
      r.name = body.name.trim()
      for (const u of db.users) if (u.role === r.key) u.roleName = r.name
    }
    if (body.description !== undefined) r.description = body.description.trim() || null
    if (body.permissions !== undefined) r.permissions = body.permissions
    audit(user, 'update', 'role', { id: r.id, label: r.name }, `Updated role ${r.name}`)
    return ok<Role>(r)
  })),

  http.delete(path('/roles/:roleId'), authed(({ params, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const i = db.roles.findIndex((x) => x.id === params.roleId)
    if (i < 0) return notFound('Role')
    const r = db.roles[i]
    if (r.builtIn) return conflict('Built-in roles cannot be deleted.')
    const n = db.users.filter((u) => u.role === r.key).length
    if (n > 0) return conflict(`${n} ${n === 1 ? 'user still has' : 'users still have'} the role ${r.name}. Move them to another role first.`)
    db.roles.splice(i, 1)
    audit(user, 'delete', 'role', { id: r.id, label: r.name }, `Deleted role ${r.name}`)
    return noContent()
  })),

  http.get(path('/login-logs'), authed(({ request }) => {
    const q = query(request)
    let items = loginLogs
    if (q.get('userId')) items = items.filter((l) => l.user?.id === q.get('userId'))
    const success = bool(q, 'success')
    if (success !== undefined) items = items.filter((l) => l.success === success)
    items = between(items, q, (l) => l.occurredAt)
    items = search(items, q.get('q'), (l) => [l.email, l.user?.name, l.ipAddress, l.location, l.browser, l.os])
    return ok<LoginLogPage>(page(sorted(items, q.get('sort') ?? '-occurredAt'), q))
  })),

  http.get(path('/security/password-policy'), authed(() => ok<PasswordPolicy>(policy))),

  http.put(path('/security/password-policy'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'users.write')) return forbidden()
    const body = (await request.json()) as PasswordPolicy
    if (!(body.minLength >= 6 && body.minLength <= 64)) return invalid('Minimum length must be between 6 and 64')
    if (!(body.maxFailedAttempts >= 1)) return invalid('Allow at least one failed attempt')
    if (!(body.lockoutMinutes >= 1)) return invalid('Lock accounts for at least one minute')
    if (!(body.sessionTimeoutMin >= 5)) return invalid('Session timeout must be at least 5 minutes')
    policy = { ...body }
    audit(user, 'update', 'password_policy', { id: 'password-policy', label: 'Password policy' }, 'Updated the password policy')
    return ok<PasswordPolicy>(policy)
  })),
]
