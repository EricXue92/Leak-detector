/**
 * Helpers shared by every mock handler. Conventions (mirroring docs/api/openapi.yaml):
 *
 *   http.get(path('/devices'), authed(({ request, user }) => {
 *     const q = query(request)
 *     let items = scoped(db.devices, q)
 *     items = filterIn(items, multi(q, 'status'), (d) => d.status)
 *     items = search(items, q.get('q'), (d) => [d.name, d.serialNumber])
 *     return ok<DevicePage>(page(sorted(items, q.get('sort') ?? '-lastSeenAt'), q))
 *   }))
 *
 * Always type the body (`ok<DevicePage>(…)`) so a contract change breaks the build.
 */
import { delay, HttpResponse, type DefaultBodyType, type HttpResponseResolver, type PathParams } from 'msw'
import { config } from '@/config'
import type { User } from '@/api/types'
import { db } from './db'

/** MSW path pattern for an API path: path('/devices/:deviceId'). */
export const path = (p: string) => `*${config.apiBaseUrl}${p}`

const LATENCY: [number, number] = import.meta.env?.MODE === 'test' ? [0, 0] : [90, 260]

export async function ok<T>(body: T, status = 200) {
  await delay(LATENCY[0] + Math.random() * (LATENCY[1] - LATENCY[0]))
  return HttpResponse.json(body as DefaultBodyType, { status })
}
export async function created<T>(body: T) {
  return ok(body, 201)
}
export async function noContent() {
  await delay(LATENCY[0])
  return new HttpResponse(null, { status: 204 })
}
export function fail(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ code, message, ...(details ? { details } : {}) }, { status })
}
export const notFound = (what = 'Resource') => fail(404, 'not_found', `${what} not found`)
export const conflict = (message: string) => fail(409, 'conflict', message)
export const invalid = (message: string, details?: Record<string, unknown>) => fail(422, 'validation_error', message, details)

// ------------------------------------------------------------------ auth
export const tokenFor = (u: User) => `mock.${u.id}.${Math.random().toString(36).slice(2, 10)}`

export function userFromRequest(request: Request): User | null {
  const m = request.headers.get('Authorization')?.match(/^Bearer mock\.([^.]+)\./)
  const user = m ? db.users.find((u) => u.id === m[1]) : undefined
  return user && user.status !== 'disabled' ? user : null
}

type Resolver = HttpResponseResolver<PathParams, DefaultBodyType, DefaultBodyType>
type AuthedArgs = Parameters<Resolver>[0] & { user: User; params: Record<string, string> }

/** Wrap a resolver: answers 401 without a valid token, otherwise passes the signed-in `user`. */
export function authed(resolver: (args: AuthedArgs) => ReturnType<Resolver>): Resolver {
  return (args) => {
    const user = userFromRequest(args.request)
    if (!user) return fail(401, 'unauthorized', 'Sign in to continue')
    return resolver({ ...args, user, params: args.params as Record<string, string> })
  }
}

export function hasPermission(user: User, permission: string): boolean {
  const perms = db.roles.find((r) => r.key === user.role)?.permissions ?? []
  return perms.includes('*') || perms.includes(permission)
}
export const forbidden = () => fail(403, 'forbidden', 'You do not have permission to do this')

// ------------------------------------------------------------- query utils
export const query = (request: Request) => new URL(request.url).searchParams

/** Repeated (`status=a&status=b`) or comma-separated (`status=a,b`) values. */
export function multi(q: URLSearchParams, key: string): string[] {
  return q.getAll(key).flatMap((v) => v.split(',')).filter(Boolean)
}
export function bool(q: URLSearchParams, key: string): boolean | undefined {
  const v = q.get(key)
  return v == null ? undefined : v === 'true'
}
export function num(q: URLSearchParams, key: string): number | undefined {
  const v = q.get(key)
  return v == null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v)
}

/** Keep items of the requested project (and zone, when the item has one). */
export function scoped<T extends { projectId?: string | null; zoneId?: string | null }>(items: T[], q: URLSearchParams): T[] {
  const projectId = q.get('projectId')
  const zoneId = q.get('zoneId')
  let out = items
  if (projectId) out = out.filter((i) => i.projectId === projectId)
  if (zoneId) out = out.filter((i) => i.zoneId === zoneId)
  return out
}

export function filterIn<T>(items: T[], values: string[], get: (item: T) => string | null | undefined): T[] {
  return values.length ? items.filter((i) => values.includes(get(i) ?? '')) : items
}

export function search<T>(items: T[], term: string | null, fields: (item: T) => (string | null | undefined)[]): T[] {
  const t = term?.trim().toLowerCase()
  if (!t) return items
  return items.filter((i) => fields(i).some((f) => f?.toLowerCase().includes(t)))
}

export function between<T>(items: T[], q: URLSearchParams, get: (item: T) => string | null | undefined): T[] {
  const from = q.get('from')
  const to = q.get('to')
  if (!from && !to) return items
  return items.filter((i) => {
    const v = get(i)
    return v != null && (!from || v >= from) && (!to || v <= to)
  })
}

const dig = (obj: unknown, key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o == null ? o : (o as Record<string, unknown>)[k]), obj)

/** Sort by a field name; `-field` sorts descending. Dotted paths reach nested fields. */
export function sorted<T>(items: T[], sort: string | null | undefined): T[] {
  if (!sort) return items
  const desc = sort.startsWith('-')
  const key = desc ? sort.slice(1) : sort
  return [...items].sort((a, b) => {
    const x = dig(a, key)
    const y = dig(b, key)
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
    return desc ? -c : c
  })
}

export function page<T>(items: T[], q: URLSearchParams): { items: T[]; total: number; page: number; pageSize: number } {
  const p = Math.max(1, num(q, 'page') ?? 1)
  const size = Math.min(1000, Math.max(1, num(q, 'pageSize') ?? 20))
  return { items: items.slice((p - 1) * size, p * size), total: items.length, page: p, pageSize: size }
}

/** Copy only the keys that are present in `patch` (PATCH semantics). */
export function patch<T extends object>(target: T, body: Partial<T>, keys: (keyof T)[]) {
  for (const k of keys) if (body[k] !== undefined) target[k] = body[k] as T[keyof T]
  return target
}
