import type { Organization, Permission, Project, Role, RoleKey, User } from '@/api/types'
import type { Rng } from './rng'

export const DAY = 86_400_000
export const HOUR = 3_600_000
export const MIN = 60_000
export const iso = (ms: number) => new Date(ms).toISOString()

export const PERMISSIONS: Permission[] = [
  ['dashboard.read', 'dashboard', 'View the dashboard'],
  ['devices.read', 'devices', 'View sensors and their data'],
  ['devices.write', 'devices', 'Add, edit and remove devices'],
  ['devices.command', 'devices', 'Send commands and configuration to devices'],
  ['devices.firmware', 'devices', 'Upload firmware and start rollouts'],
  ['correlations.read', 'correlations', 'View correlation results'],
  ['correlations.write', 'correlations', 'Run and edit correlations'],
  ['network.read', 'network', 'View pipes, zones and assets'],
  ['network.write', 'network', 'Edit pipes, zones and assets'],
  ['alarms.read', 'alarms', 'View alarms'],
  ['alarms.write', 'alarms', 'Acknowledge, assign and resolve alarms'],
  ['leak_points.read', 'leak_points', 'View leak points'],
  ['leak_points.write', 'leak_points', 'Create leak points and change their status'],
  ['work_orders.read', 'work_orders', 'View work orders'],
  ['work_orders.write', 'work_orders', 'Create and assign work orders'],
  ['work_orders.execute', 'work_orders', 'Report field work on assigned work orders'],
  ['reports.read', 'reports', 'View reports'],
  ['reports.export', 'reports', 'Export and schedule reports'],
  ['users.read', 'users', 'View users and roles'],
  ['users.write', 'users', 'Manage users, roles and password policy'],
  ['notifications.read', 'notifications', 'View notifications'],
  ['notifications.write', 'notifications', 'Manage notification rules and channels'],
  ['organizations.read', 'organizations', 'View organizations and projects'],
  ['organizations.write', 'organizations', 'Manage organizations and projects'],
  ['audit.read', 'audit', 'View the audit log'],
  ['settings.read', 'settings', 'View system settings'],
  ['settings.write', 'settings', 'Change system settings and API keys'],
].map(([key, group, description]) => ({ key, group, description }))

const ALL = PERMISSIONS.map((p) => p.key)
const READ = ALL.filter((k) => k.endsWith('.read'))

const ROLE_DEFS: { key: RoleKey; name: string; description: string; permissions: string[] }[] = [
  { key: 'super_admin', name: 'Platform administrator', description: 'Full access to every organization.', permissions: ['*'] },
  {
    key: 'org_admin',
    name: 'Organization administrator',
    description: 'Full access within one organization.',
    permissions: ALL.filter((k) => k !== 'organizations.write' && k !== 'settings.write'),
  },
  {
    key: 'operator',
    name: 'Operator',
    description: 'Monitors sensors, analyses leaks and dispatches work.',
    permissions: [
      ...READ.filter((k) => !['users.read', 'audit.read', 'settings.read'].includes(k)),
      'devices.command',
      'correlations.write',
      'alarms.write',
      'leak_points.write',
      'work_orders.write',
      'reports.export',
    ],
  },
  {
    key: 'technician',
    name: 'Field technician',
    description: 'Carries out assigned work orders on site.',
    permissions: ['dashboard.read', 'devices.read', 'network.read', 'alarms.read', 'leak_points.read', 'work_orders.read', 'work_orders.execute', 'notifications.read'],
  },
  {
    key: 'viewer',
    name: 'Viewer',
    description: 'Read-only access.',
    permissions: READ.filter((k) => !['users.read', 'audit.read', 'settings.read'].includes(k)),
  },
]

export function seedPeople(rng: Rng, now: number) {
  const organizations: Organization[] = [
    { id: 'org_1', name: 'Aquanet Utilities', code: 'AQN', country: 'NL', timezone: 'Europe/Amsterdam', contactName: 'Sanne de Vries', contactEmail: 'operations@aquanet.example', projectCount: 2, userCount: 0, deviceCount: 0, createdAt: iso(now - 540 * DAY) },
    { id: 'org_2', name: 'Harbourline Water', code: 'HLW', country: 'SG', timezone: 'Asia/Singapore', contactName: 'Tan Wei Ling', contactEmail: 'network@harbourline.example', projectCount: 1, userCount: 0, deviceCount: 0, createdAt: iso(now - 260 * DAY) },
  ]

  const proj = (id: string, organizationId: string, name: string, code: string, description: string, lat: number, lng: number, zoom: number, timezone: string, ageDays: number): Project => ({
    id,
    organizationId,
    organizationName: organizations.find((o) => o.id === organizationId)!.name,
    name,
    code,
    description,
    center: { lat, lng },
    zoom,
    timezone,
    deviceCount: 0,
    openLeakCount: 0,
    memberCount: 0,
    createdAt: iso(now - ageDays * DAY),
    archived: false,
  })
  const projects: Project[] = [
    proj('prj_rtm', 'org_1', 'Rotterdam North', 'RTN', 'Permanent acoustic monitoring of the northern distribution network.', 51.9355, 4.476, 14.2, 'Europe/Amsterdam', 520),
    proj('prj_dlf', 'org_1', 'Delft Centre', 'DLC', 'Historic centre: cast-iron mains under canal streets.', 52.0115, 4.3575, 14.6, 'Europe/Amsterdam', 310),
    proj('prj_sgp', 'org_2', 'Tiong Bahru', 'TBR', 'Pilot deployment on the Tiong Bahru estate.', 1.285, 103.83, 14.8, 'Asia/Singapore', 240),
  ]

  const roles: Role[] = ROLE_DEFS.map((r, i) => ({ id: `role_${i + 1}`, key: r.key, name: r.name, description: r.description, builtIn: true, permissions: r.permissions, userCount: 0 }))
  roles.push({
    id: 'role_6',
    key: 'leak_analyst',
    name: 'Leak analyst',
    description: 'Custom role: analysis and reporting without dispatch rights.',
    builtIn: false,
    permissions: [...READ.filter((k) => !['users.read', 'audit.read', 'settings.read'].includes(k)), 'correlations.write', 'leak_points.write', 'reports.export'],
    userCount: 0,
  })

  // name, role, org (null = platform staff), projects, locale, status
  const people: [string, RoleKey, string | null, string[], User['locale'], User['status']][] = [
    ['Alex Morgan', 'super_admin', null, [], 'en', 'active'],
    ['Sanne de Vries', 'org_admin', 'org_1', ['prj_rtm', 'prj_dlf'], 'en', 'active'],
    ['Jeroen Bakker', 'operator', 'org_1', ['prj_rtm', 'prj_dlf'], 'en', 'active'],
    ['Fatima El Amrani', 'operator', 'org_1', ['prj_rtm'], 'en', 'active'],
    ['Lars Hendriks', 'technician', 'org_1', ['prj_rtm'], 'en', 'active'],
    ['Mila Jansen', 'technician', 'org_1', ['prj_rtm', 'prj_dlf'], 'en', 'active'],
    ['Daan Visser', 'technician', 'org_1', ['prj_dlf'], 'en', 'active'],
    ['Noor Smit', 'viewer', 'org_1', ['prj_rtm'], 'en', 'active'],
    ['Pieter van Dijk', 'operator', 'org_1', ['prj_dlf'], 'en', 'disabled'],
    ['Emma Mulder', 'viewer', 'org_1', ['prj_rtm', 'prj_dlf'], 'en', 'invited'],
    ['Tan Wei Ling', 'org_admin', 'org_2', ['prj_sgp'], 'en', 'active'],
    ['Lim Jia Hui', 'operator', 'org_2', ['prj_sgp'], 'zh-CN', 'active'],
    ['Chen Yu-Ting', 'operator', 'org_2', ['prj_sgp'], 'zh-TW', 'active'],
    ['Rahul Menon', 'technician', 'org_2', ['prj_sgp'], 'en', 'active'],
    ['Siti Rahman', 'technician', 'org_2', ['prj_sgp'], 'en', 'active'],
    ['Wang Lei', 'viewer', 'org_2', ['prj_sgp'], 'zh-CN', 'active'],
    ['Priya Nair', 'operator', 'org_2', ['prj_sgp'], 'en', 'invited'],
    ['Marc Dubois', 'super_admin', null, [], 'en', 'active'],
    ['Hannah Schmidt', 'viewer', 'org_1', ['prj_rtm'], 'en', 'active'],
    ['Tom Willems', 'technician', 'org_1', ['prj_rtm'], 'en', 'disabled'],
    ['Li Na', 'operator', 'org_1', ['prj_rtm', 'prj_dlf'], 'zh-CN', 'active'],
    ['Olivia Brown', 'viewer', 'org_2', ['prj_sgp'], 'en', 'active'],
    ['Koen Peters', 'technician', 'org_1', ['prj_dlf'], 'en', 'active'],
    ['Aisha Khan', 'org_admin', 'org_2', ['prj_sgp'], 'en', 'active'],
  ]

  const users: User[] = people.map(([name, role, organizationId, projectIds, locale, status], i) => {
    const org = organizations.find((o) => o.id === organizationId) ?? null
    const slug = name.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.')
    const active = status === 'active'
    return {
      id: `usr_${i + 1}`,
      email: i === 0 ? 'admin@leakdoc.io' : `${slug}@${org ? org.name.split(' ')[0].toLowerCase() : 'leakdoc'}.example`,
      name,
      phone: rng.chance(0.7) ? `+${org?.country === 'SG' ? '65 9' : '31 6 '}${rng.int(1000000, 9999999)}` : null,
      avatarUrl: null,
      role,
      roleName: ROLE_DEFS.find((r) => r.key === role)!.name,
      status,
      organizationId,
      organizationName: org?.name ?? null,
      projectIds: projectIds.length ? projectIds : projects.map((p) => p.id),
      locale,
      timezone: org?.timezone ?? 'Europe/Amsterdam',
      lastLoginAt: status === 'invited' ? null : iso(now - (active ? rng.int(5, 60 * 30) * MIN : rng.int(20, 90) * DAY)),
      mfaEnabled: role === 'super_admin' || role === 'org_admin' || rng.chance(0.3),
      createdAt: iso(now - rng.int(20, 500) * DAY),
    }
  })

  for (const o of organizations) o.userCount = users.filter((u) => u.organizationId === o.id).length
  for (const p of projects) p.memberCount = users.filter((u) => u.organizationId && u.projectIds.includes(p.id)).length
  for (const r of roles) r.userCount = users.filter((u) => u.role === r.key).length

  return { organizations, projects, roles, users, permissions: PERMISSIONS }
}

export function permissionsFor(roles: Role[], role: string): string[] {
  return roles.find((r) => r.key === role)?.permissions ?? []
}
