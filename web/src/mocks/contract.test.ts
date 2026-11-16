// @vitest-environment node
import schema from '@/api/schema.d.ts?raw'
import { config } from '@/config'
import { handlers } from './handlers'

/**
 * The mock API must implement every operation of docs/api/openapi.yaml and nothing else.
 * This keeps the mock usable as the reference implementation for the backend.
 */
const METHODS = ['get', 'put', 'post', 'delete', 'patch'] as const
const norm = (p: string) => p.replace(/\{[^}]+\}|:[A-Za-z0-9_]+/g, ':p')

function contractOperations(): Set<string> {
  const ops = new Set<string>()
  const body = schema.slice(schema.indexOf('export interface paths'), schema.indexOf('export type webhooks'))
  let current: string | null = null
  for (const line of body.split('\n')) {
    const p = line.match(/^ {4}"(\/[^"]*)": \{/)
    if (p) current = p[1]
    const m = line.match(/^ {8}(get|put|post|delete|patch): operations\[/)
    if (m && current) ops.add(`${m[1].toUpperCase()} ${norm(current)}`)
  }
  return ops
}

function mockedOperations(): Set<string> {
  const ops = new Set<string>()
  for (const h of handlers) {
    const info = (h as unknown as { info: { method?: string | RegExp; path?: string | RegExp } }).info
    if (typeof info.method !== 'string' || typeof info.path !== 'string') continue
    const path = info.path.replace(`*${config.apiBaseUrl}`, '')
    ops.add(`${info.method.toUpperCase()} ${norm(path)}`)
  }
  return ops
}

// Demo-only endpoints that serve generated files; a real backend uses object storage.
const DEMO_ONLY = [/^GET \/mock-audio\//, /^GET \/mock-export\//]

describe('mock API covers the contract', () => {
  const contract = contractOperations()
  const mocked = mockedOperations()

  it('parses the contract', () => {
    expect(contract.size).toBeGreaterThan(100)
    expect(METHODS.length).toBe(5)
  })

  it('has a handler for every operation in openapi.yaml', () => {
    const missing = [...contract].filter((op) => !mocked.has(op)).sort()
    expect(missing).toEqual([])
  })

  it('has no handler for an endpoint outside the contract', () => {
    const extra = [...mocked].filter((op) => !contract.has(op) && !DEMO_ONLY.some((r) => r.test(op))).sort()
    expect(extra).toEqual([])
  })
})
