// One-off helper: downloads real street centre-lines from OpenStreetMap (Overpass API)
// and writes src/mocks/seed/streets.json. The mock data lays its demo pipe network along
// these streets so pipes, sensors and leak points sit where they plausibly would.
//
// The output file is committed; you only need to re-run this to change the demo areas.
//   node scripts/build-seed-network.mjs
// Street data © OpenStreetMap contributors, ODbL.
import { writeFileSync } from 'node:fs'

const AREAS = [
  { key: 'rotterdam', bbox: [51.9285, 4.4635, 51.9425, 4.4885], maxWays: 230 },
  { key: 'delft', bbox: [52.0065, 4.3495, 52.0165, 4.3655], maxWays: 120 },
  { key: 'singapore', bbox: [1.2795, 103.8225, 1.2905, 103.8375], maxWays: 110 },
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

const round = (n) => Math.round(n * 1e6) / 1e6
const out = {}

for (const area of AREAS) {
  const [s, w, n, e] = area.bbox
  const q = `[out:json][timeout:40];way["highway"~"^(residential|tertiary|secondary|unclassified|living_street)$"](${s},${w},${n},${e});out geom;`
  const json = await overpass(q)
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
        name: el.tags?.name ?? null,
        highway: el.tags.highway,
        nodes: el.nodes.slice(a, b + 1),
        coords: el.geometry.slice(a, b + 1).map((p) => [round(p.lon), round(p.lat)]),
      }
    })
    .filter(Boolean)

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

  // Cap the count, dropping the shortest dead-end stubs first.
  if (ways.length > area.maxWays) {
    ways.sort((a, b) => b.coords.length - a.coords.length)
    ways = ways.slice(0, area.maxWays)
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
