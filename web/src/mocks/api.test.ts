// @vitest-environment node
import { setupServer } from 'msw/node'
import type { AuthSession, Command, DevicePage, LeakPoint, LeakPointPage } from '@/api/types'
import { handlers } from './handlers'

/** Behaviour of the mock API that the pages (and, later, the backend) rely on. */
const server = setupServer(...handlers)
const BASE = 'http://localhost/api/v1'
let token = ''

async function call<T>(method: string, path: string, body?: unknown, auth = true): Promise<{ status: number; data: T }> {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: (text ? JSON.parse(text) : null) as T }
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' })
  const res = await call<AuthSession>('POST', '/auth/login', { email: 'admin@leakdoc.io', password: 'demo1234' }, false)
  token = res.data.accessToken
})
afterAll(() => server.close())

describe('authentication', () => {
  it('rejects requests without a token', async () => {
    expect((await call('GET', '/devices', undefined, false)).status).toBe(401)
  })
  it('rejects a wrong password', async () => {
    const res = await call<{ code: string }>('POST', '/auth/login', { email: 'admin@leakdoc.io', password: 'nope' }, false)
    expect(res.status).toBe(401)
    expect(res.data.code).toBe('invalid_credentials')
  })
  it('returns the user with permissions and projects', async () => {
    const res = await call<AuthSession>('POST', '/auth/login', { email: 'admin@leakdoc.io', password: 'demo1234' }, false)
    expect(res.data.user.permissions).toContain('*')
    expect(res.data.user.projects.length).toBe(3)
  })
})

describe('devices', () => {
  it('pages and reports the total', async () => {
    const res = await call<DevicePage>('GET', '/devices?page=2&pageSize=10')
    expect(res.data.items).toHaveLength(10)
    expect(res.data.page).toBe(2)
    expect(res.data.total).toBeGreaterThan(200)
  })
  it('filters by project and by several statuses', async () => {
    const res = await call<DevicePage>('GET', '/devices?projectId=prj_wch&status=alarm&status=offline&pageSize=100')
    expect(res.data.items.length).toBeGreaterThan(0)
    for (const d of res.data.items) {
      expect(d.projectId).toBe('prj_wch')
      expect(['alarm', 'offline']).toContain(d.status)
    }
  })
  it('sorts descending with a leading minus', async () => {
    const res = await call<DevicePage>('GET', '/devices?sort=-batteryPct&pageSize=5')
    const values = res.data.items.map((d) => d.batteryPct ?? 0)
    expect(values).toEqual([...values].sort((a, b) => b - a))
  })
  it('refuses a duplicate serial number', async () => {
    const first = (await call<DevicePage>('GET', '/devices?pageSize=1')).data.items[0]
    const res = await call('POST', '/devices', { serialNumber: first.serialNumber, name: 'Copy', type: 'noise_logger', projectId: first.projectId })
    expect(res.status).toBe(409)
  })
})

describe('leak point lifecycle', () => {
  it('only allows the documented transitions', async () => {
    const list = await call<LeakPointPage>('GET', '/leak-points?status=suspected&pageSize=1')
    const leak = list.data.items[0]
    expect((await call('POST', `/leak-points/${leak.id}/transition`, { to: 'repaired' })).status).toBe(409)

    const confirmed = await call<LeakPoint>('POST', `/leak-points/${leak.id}/transition`, { to: 'confirmed', note: 'Confirmed on site' })
    expect(confirmed.status).toBe(200)
    expect(confirmed.data.status).toBe('confirmed')
    expect(confirmed.data.confirmedAt).not.toBeNull()

    const events = await call<{ items: { type: string; toStatus: string | null; note: string | null }[] }>('GET', `/leak-points/${leak.id}/events`)
    expect(events.data.items.at(-1)).toMatchObject({ type: 'status_changed', toStatus: 'confirmed', note: 'Confirmed on site' })
  })

  it('returns the loggers to normal when the leak is repaired', async () => {
    const list = await call<LeakPointPage>('GET', '/leak-points?status=confirmed&pageSize=1')
    const leak = list.data.items[0]
    await call('POST', `/leak-points/${leak.id}/transition`, { to: 'repaired' })
    for (const ref of leak.devices) {
      const d = await call<{ status: string }>('GET', `/devices/${ref.id}`)
      expect(d.data.status).not.toBe('alarm')
    }
  })
})

describe('commands', () => {
  it('queues a command for each selected device', async () => {
    const devices = (await call<DevicePage>('GET', '/devices?status=sleep&pageSize=2')).data.items
    const res = await call<{ batchId: string; items: Command[] }>('POST', '/commands', { deviceIds: devices.map((d) => d.id), type: 'request_upload' })
    expect(res.status).toBe(201)
    expect(res.data.items).toHaveLength(2)
    for (const c of res.data.items) expect(c.status).toBe('queued')
  })
  it('only cancels queued commands', async () => {
    const executed = (await call<{ items: Command[] }>('GET', '/commands?status=executed&pageSize=1')).data.items[0]
    expect((await call('POST', `/commands/${executed.id}/cancel`)).status).toBe(409)
  })
})
