import type { NetworkAsset, Pipe, PipeMaterial, PipeSegment, Project, Zone } from '@/api/types'
import streetsJson from './streets.json'
import { component, haversine, inPolygon, pathLength, polygonAreaKm2, round6, shortestPath, toGeo, type Graph, type LngLat } from './geo'
import { DAY, iso } from './people'
import { pad, round, type Rng } from './rng'

interface StreetWay {
  n: string | null
  h: string
  i: number[]
  c: LngLat[]
}
interface StreetArea {
  bbox: [number, number, number, number]
  ways: StreetWay[]
}
const streets = streetsJson as unknown as Record<string, StreetArea>

/** Typical sound velocity in water-filled pipes, m/s. Used to pre-fill correlations. */
export const VELOCITY: Record<PipeMaterial, number> = {
  pvc: 480,
  pe: 320,
  ductile_iron: 1200,
  cast_iron: 1250,
  steel: 1300,
  asbestos_cement: 1000,
  copper: 1300,
  concrete: 1050,
}

const AREA_OF: Record<string, { key: string; zones: [string, number, number][]; cols: number; rows: number; numberFirst: boolean }> = {
  prj_mkk: { key: 'mongkok', cols: 2, rows: 2, numberFirst: true, zones: [['Yau Ma Tei West', 0, 0], ['Yau Ma Tei East', 1, 0], ['Mong Kok West', 0, 1], ['Mong Kok East', 1, 1]] },
  prj_wch: { key: 'wanchai', cols: 2, rows: 1, numberFirst: true, zones: [['Wan Chai West', 0, 0], ['Wan Chai East', 1, 0]] },
  prj_twn: { key: 'tsuenwan', cols: 2, rows: 1, numberFirst: true, zones: [['Tsuen Wan West', 0, 0], ['Tsuen Wan East', 1, 0]] },
}

type MaterialChoice = readonly [readonly [PipeMaterial, number], number]
const MATERIALS: Record<string, MaterialChoice[]> = {
  secondary: [[['ductile_iron', 300], 4], [['ductile_iron', 400], 2], [['steel', 400], 2], [['cast_iron', 300], 2]],
  tertiary: [[['ductile_iron', 200], 4], [['cast_iron', 200], 2], [['cast_iron', 150], 2], [['asbestos_cement', 200], 2]],
  local: [[['pvc', 110], 7], [['pe', 110], 3], [['pe', 90], 2], [['cast_iron', 100], 5], [['asbestos_cement', 100], 2], [['ductile_iron', 150], 1]],
}
const YEARS: Record<PipeMaterial, [number, number]> = {
  cast_iron: [1935, 1968],
  asbestos_cement: [1955, 1978],
  steel: [1960, 1990],
  ductile_iron: [1975, 2010],
  pvc: [1978, 2015],
  pe: [1995, 2022],
  copper: [1960, 2000],
  concrete: [1950, 1985],
}

export interface Network {
  zones: Zone[]
  pipes: Pipe[]
  assets: NetworkAsset[]
  graph: Graph
  /** asset id -> graph node */
  assetNode: Map<string, number>
  /** graph node -> indexes of pipes passing through it */
  nodePipes: Map<number, number[]>
  /** nodes of each project's main connected component */
  mainNodes: Map<string, Set<number>>
  streetName: (pipeIndex: number) => string
  address: (projectId: string, pipeIndex: number, rng: Rng) => string
}

export function seedNetwork(rng: Rng, projects: Project[], now: number): Network {
  const zones: Zone[] = []
  const pipes: Pipe[] = []
  const assets: NetworkAsset[] = []
  const graph: Graph = { coord: new Map(), adj: new Map() }
  const assetNode = new Map<string, number>()
  const nodePipes = new Map<number, number[]>()
  const mainNodes = new Map<string, Set<number>>()
  const names: (string | null)[] = []

  projects.forEach((project, pi) => {
    const def = AREA_OF[project.id]
    const area = streets[def.key]
    const [w, s, e, n] = area.bbox
    const base = (pi + 1) * 1_000_000

    // ---- Zones: a simple grid of DMAs over the project area ----
    const projZones: { zone: Zone; ring: LngLat[] }[] = def.zones.map(([name, col, row], zi) => {
      const x0 = w + ((e - w) / def.cols) * col
      const x1 = w + ((e - w) / def.cols) * (col + 1)
      const y0 = s + ((n - s) / def.rows) * row
      const y1 = s + ((n - s) / def.rows) * (row + 1)
      const ring: LngLat[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
      const zone: Zone = {
        id: `zone_${project.code.toLowerCase()}_${zi + 1}`,
        projectId: project.id,
        name,
        code: `DMA-${project.code}-${pad(zi + 1, 2)}`,
        type: 'dma',
        boundary: ring.map(toGeo),
        areaKm2: round(polygonAreaKm2(ring), 2),
        pipeLengthKm: 0,
        connectionCount: rng.int(900, 4200),
        deviceCount: 0,
        openLeakCount: 0,
        openAlarmCount: 0,
        notes: null,
        createdAt: iso(now - rng.int(200, 500) * DAY),
      }
      return { zone, ring }
    })

    // ---- Pipes: one per street centre-line ----
    area.ways.forEach((way, wi) => {
      const cls = way.h === 'primary' || way.h === 'secondary' ? 'secondary' : way.h === 'tertiary' ? 'tertiary' : 'local'
      const [material, diameterMm] = rng.weighted(MATERIALS[cls])
      const [y0, y1] = YEARS[material]
      const mid = way.c[Math.floor(way.c.length / 2)]
      const z = projZones.find((pz) => inPolygon(mid, pz.ring)) ?? projZones[0]
      const lengthM = round(pathLength(way.c), 1)
      const index = pipes.length
      pipes.push({
        id: `pipe_${project.code.toLowerCase()}_${pad(wi + 1, 4)}`,
        projectId: project.id,
        zoneId: z.zone.id,
        zoneName: z.zone.name,
        code: `P-${project.code}-${pad(wi + 1, 4)}`,
        material,
        diameterMm,
        lengthM,
        velocityMps: Math.round(VELOCITY[material] * (1 - (diameterMm - 100) / 4000)),
        installedYear: rng.int(y0, y1),
        status: wi % 97 === 41 ? 'abandoned' : wi % 113 === 57 ? 'planned' : 'in_service',
        path: way.c.map(toGeo),
        leakCount: 0,
        lastLeakAt: null,
        notes: null,
        createdAt: iso(now - rng.int(200, 500) * DAY),
      })
      names.push(way.n)
      z.zone.pipeLengthKm += lengthM / 1000

      way.i.forEach((raw, k) => {
        const node = base + raw
        graph.coord.set(node, way.c[k])
        if (!graph.adj.has(node)) graph.adj.set(node, [])
        const np = nodePipes.get(node) ?? []
        if (!np.includes(index)) np.push(index)
        nodePipes.set(node, np)
        if (k > 0) {
          const prev = base + way.i[k - 1]
          const d = haversine(way.c[k - 1], way.c[k])
          graph.adj.get(prev)!.push({ to: node, d, pipe: index })
          graph.adj.get(node)!.push({ to: prev, d, pipe: index })
        }
      })
    })
    for (const pz of projZones) {
      pz.zone.pipeLengthKm = round(pz.zone.pipeLengthKm, 2)
      zones.push(pz.zone)
    }

    // ---- Main connected component ----
    const projNodes = [...graph.coord.keys()].filter((id) => id >= base && id < base + 1_000_000)
    let best = new Set<number>()
    const seen = new Set<number>()
    for (const id of projNodes) {
      if (seen.has(id)) continue
      const c = component(graph, id)
      c.forEach((x) => seen.add(x))
      if (c.size > best.size) best = c
    }
    mainNodes.set(project.id, best)

    // ---- Point assets: valves at junctions, hydrants along runs ----
    let seq = 0
    const addAsset = (type: NetworkAsset['type'], node: number, name: string | null = null) => {
      const pipeIdx = nodePipes.get(node)![0]
      const pipe = pipes[pipeIdx]
      seq += 1
      const asset: NetworkAsset = {
        id: `asset_${project.code.toLowerCase()}_${pad(seq, 4)}`,
        projectId: project.id,
        zoneId: pipe.zoneId,
        zoneName: pipe.zoneName,
        type,
        code: `${{ valve: 'V', hydrant: 'H', meter: 'M', pump_station: 'PS', reservoir: 'R', fitting: 'F' }[type]}-${project.code}-${pad(seq, 4)}`,
        name,
        location: { ...toGeo(graph.coord.get(node)!), address: address(project.id, pipeIdx, rng) },
        pipeId: pipe.id,
        status: rng.chance(0.03) ? 'out_of_service' : 'in_service',
        installedYear: Math.min(2024, (pipe.installedYear ?? 1990) + rng.int(0, 25)),
        device: null,
        notes: null,
        createdAt: pipe.createdAt,
      }
      assets.push(asset)
      assetNode.set(asset.id, node)
      return asset
    }
    const main = [...best]
    const junctions = main.filter((id) => (nodePipes.get(id)?.length ?? 0) >= 2)
    for (const node of junctions) addAsset(rng.chance(0.72) ? 'valve' : 'hydrant', node)
    // Hydrants roughly every 50 m along longer pipes.
    const used = new Set(junctions)
    for (const node of main) {
      if (used.has(node)) continue
      const near = [...used].some((u) => Math.abs(graph.coord.get(u)![1] - graph.coord.get(node)![1]) < 0.0007 && haversine(graph.coord.get(u)!, graph.coord.get(node)!) < 30)
      if (!near && rng.chance(0.9)) {
        addAsset(rng.chance(0.8) ? 'hydrant' : 'meter', node)
        used.add(node)
      }
    }
    addAsset('pump_station', junctions[Math.floor(junctions.length * 0.31)] ?? main[0], `${project.name} booster station`)
    addAsset('reservoir', junctions[Math.floor(junctions.length * 0.77)] ?? main[0], `${project.name} service reservoir`)
  })

  function streetName(pipeIndex: number) {
    return names[pipeIndex] ?? 'Service road'
  }
  function address(projectId: string, pipeIndex: number, r: Rng) {
    const num = r.int(1, 180)
    return AREA_OF[projectId].numberFirst ? `${num} ${streetName(pipeIndex)}` : `${streetName(pipeIndex)} ${num}`
  }

  return { zones, pipes, assets, graph, assetNode, nodePipes, mainNodes, streetName, address }
}

export interface Route {
  path: LngLat[]
  lengthM: number
  segments: PipeSegment[]
  /** pipe index per segment, parallel to `segments` */
  pipeIndexes: number[]
}

/** Route along the pipe graph between two nodes, grouped into runs of the same pipe. */
export function routeBetween(net: Network, from: number, to: number): Route | null {
  const r = shortestPath(net.graph, from, to)
  if (!r) return null
  const segments: PipeSegment[] = []
  const pipeIndexes: number[] = []
  for (const step of r.steps) {
    const pipe = net.pipes[step.pipe]
    const last = segments[segments.length - 1]
    if (last && pipeIndexes[pipeIndexes.length - 1] === step.pipe) last.lengthM += step.d
    else {
      segments.push({ pipeId: pipe.id, material: pipe.material, diameterMm: pipe.diameterMm, lengthM: step.d, velocityMps: pipe.velocityMps })
      pipeIndexes.push(step.pipe)
    }
  }
  for (const s of segments) s.lengthM = round(s.lengthM, 1)
  return {
    path: r.nodes.map((id) => net.graph.coord.get(id)!).map(([lng, lat]) => [round6(lng), round6(lat)] as LngLat),
    lengthM: round(r.length, 1),
    segments,
    pipeIndexes,
  }
}
