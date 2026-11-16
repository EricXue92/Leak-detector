// One-off helper: downloads real street centre-lines from OpenStreetMap (Overpass API)
// and writes src/mocks/seed/streets.json. The mock data lays its demo pipe network along
// these streets so pipes, sensors and leak points sit where they plausibly would.
//
// The output file is committed; you only need to re-run this to change the demo areas.
//   node scripts/build-seed-network.mjs
// Street data © OpenStreetMap contributors, ODbL.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const AREAS = [
  // Kowloon: Yau Ma Tei (south half) and Mong Kok (north half), split west/east by Nathan Road
  { key: 'mongkok', bbox: [22.3085, 114.164, 22.3225, 114.1765], maxWays: 260 },
  // Hong Kong Island
  { key: 'wanchai', bbox: [22.275, 114.1685, 22.281, 114.18], maxWays: 140 },
  // New Territories
  { key: 'tsuenwan', bbox: [22.3685, 114.111, 22.3755, 114.123], maxWays: 130 },
]
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function overpass(query) {
  let lastError
  // Public Overpass servers are often busy: try each mirror, twice.
  for (const url of [...ENDPOINTS, ...ENDPOINTS]) {
    await sleep(1500)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'demo-seed-builder' },
        body: 'data=' + encodeURIComponent(query),
        // A busy mirror can hold the connection open for minutes; move on to the next one.
        signal: AbortSignal.timeout(90_000),
      })
      if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      lastError = e
      console.warn(String(e))
    }
  }
  throw lastError
}

// Public mirrors are slow. Set SEED_CACHE_DIR to keep the raw responses and re-run offline.
const CACHE = process.env.SEED_CACHE_DIR
async function fetchArea(key, query) {
  const file = CACHE && join(CACHE, `${key}.json`)
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const json = await overpass(query)
  if (file) {
    mkdirSync(CACHE, { recursive: true })
    writeFileSync(file, JSON.stringify(json))
  }
  return json
}

const rad = (d) => (d * Math.PI) / 180
const metres = (coords) => {
  let d = 0
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1]
    const [x1, y1] = coords[i]
    d += Math.hypot((x1 - x0) * Math.cos(rad(y0)), y1 - y0) * 111_320
  }
  return d
}

const round = (n) => Math.round(n * 1e6) / 1e6
const out = {}

for (const area of AREAS) {
  const [s, w, n, e] = area.bbox
  const q = `[out:json][timeout:40];way["highway"~"^(residential|tertiary|secondary|primary|unclassified|living_street)$"](${s},${w},${n},${e});out geom;`
  const json = await fetchArea(area.key, q)
  const inside = (p) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e
  let ways = json.elements
    .filter((el) => el.type === 'way' && el.geometry?.length >= 2)
    // keep the part of each way that lies inside the box
    .map((el) => {
      const idx = el.geometry.map((p, i) => (inside(p) ? i : -1)).filter((i) => i >= 0)
      if (idx.length < 2) return null
      const a = idx[0]
      const b = idx[idx.length - 1]
      return {
        // Hong Kong streets carry a bilingual `name`; the demo data is in English.
        name: el.tags?.['name:en'] ?? el.tags?.name ?? null,
        highway: el.tags.highway,
        nodes: el.nodes.slice(a, b + 1),
        coords: el.geometry.slice(a, b + 1).map((p) => [round(p.lon), round(p.lat)]),
      }
    })
    .filter(Boolean)

  // Dense cities map every block of a street as its own way. Join consecutive pieces of the
  // same street end to end (up to ~400 m) so that one pipe follows one run of street.
  ways.forEach((wy) => (wy.length = metres(wy.coords)))
  for (let merged = true; merged; ) {
    merged = false
    const byEnd = new Map()
    for (const wy of ways) for (const id of [wy.nodes[0], wy.nodes.at(-1)]) byEnd.set(id, [...(byEnd.get(id) ?? []), wy])
    const gone = new Set()
    for (const a of ways) {
      if (gone.has(a) || !a.name) continue
      for (const end of [a.nodes.at(-1), a.nodes[0]]) {
        // Join only when exactly one other piece of this street ends here (not at a fork).
        const same = byEnd.get(end).filter((x) => x !== a && !gone.has(x) && x.name === a.name && x.highway === a.highway)
        const b = same[0]
        if (same.length !== 1 || a.length + b.length > 400) continue
        const bOther = b.nodes[0] === end ? b.nodes.at(-1) : b.nodes[0]
        const aOther = a.nodes[0] === end ? a.nodes.at(-1) : a.nodes[0]
        if (bOther === aOther || bOther === end) continue // would close a loop
        if (a.nodes[0] === end) {
          a.nodes.reverse()
          a.coords.reverse()
        }
        if (b.nodes[0] !== end) {
          b.nodes.reverse()
          b.coords.reverse()
        }
        a.nodes.push(...b.nodes.slice(1))
        a.coords.push(...b.coords.slice(1))
        a.length += b.length
        gone.add(b)
        merged = true
        break
      }
    }
    ways = ways.filter((wy) => !gone.has(wy))
  }

  // Keep the largest connected component so every sensor pair has a route.
  const parent = new Map()
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)))
      x = parent.get(x)
    }
    return x
  }
  for (const wy of ways) for (const id of wy.nodes) if (!parent.has(id)) parent.set(id, id)
  for (const wy of ways) for (let i = 1; i < wy.nodes.length; i++) parent.set(find(wy.nodes[i]), find(wy.nodes[0]))
  const size = new Map()
  for (const wy of ways) size.set(find(wy.nodes[0]), (size.get(find(wy.nodes[0])) ?? 0) + 1)
  const biggest = [...size.entries()].sort((a, b) => b[1] - a[1])[0][0]
  ways = ways.filter((wy) => find(wy.nodes[0]) === biggest)

  // Cap the count without breaking the network apart: start from the longest street and keep
  // adding the longest street that touches what is already chosen. (Dense cities map each
  // block as its own short way, so simply dropping short ways leaves disconnected fragments.)
  if (ways.length > area.maxWays) {
    const waysAt = new Map()
    for (const wy of ways) for (const id of wy.nodes) waysAt.set(id, [...(waysAt.get(id) ?? []), wy])
    const chosen = new Set()
    const frontier = new Set([ways.reduce((a, b) => (b.length > a.length ? b : a))])
    while (chosen.size < area.maxWays && frontier.size) {
      const next = [...frontier].reduce((a, b) => (b.length > a.length ? b : a))
      frontier.delete(next)
      chosen.add(next)
      for (const id of next.nodes) for (const wy of waysAt.get(id)) if (!chosen.has(wy)) frontier.add(wy)
    }
    ways = ways.filter((wy) => chosen.has(wy))
  }

  // Re-number OSM node ids to small integers.
  const ids = new Map()
  const idOf = (x) => {
    if (!ids.has(x)) ids.set(x, ids.size)
    return ids.get(x)
  }
  out[area.key] = {
    bbox: [w, s, e, n],
    ways: ways.map((wy) => ({ n: wy.name, h: wy.highway, i: wy.nodes.map(idOf), c: wy.coords })),
  }
  console.log(area.key, 'ways:', ways.length, 'nodes:', ids.size)
}

const file = new URL('../src/mocks/seed/streets.json', import.meta.url)
writeFileSync(file, JSON.stringify(out))
console.log('wrote', file.pathname)
