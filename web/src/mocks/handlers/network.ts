/** Network assets: zones (DMAs), pipes, point assets, statistics, import and route tracing. */
import { http } from 'msw'
import type {
  AssetStatus,
  AssetType,
  GeoPoint,
  ImportResult,
  NetworkAsset,
  NetworkAssetCreate,
  NetworkAssetPage,
  NetworkAssetUpdate,
  NetworkRoute,
  NetworkStats,
  Pipe,
  PipeCreate,
  PipeMapItem,
  PipeMaterial,
  PipePage,
  PipeUpdate,
  User,
  Zone,
  ZoneCreate,
  ZonePage,
  ZoneUpdate,
} from '@/api/types'
import { audit, db, nextId, nowIso, refreshCounts } from '../db'
import { authed, bool, created, filterIn, forbidden, hasPermission, invalid, multi, noContent, notFound, num, ok, page, path, query, scoped, search, sorted, conflict } from '../http'
import { fromGeo, inPolygon, pathLength, polygonAreaKm2, round6 } from '../seed/geo'
import { routeBetween, VELOCITY } from '../seed/network'
import { round } from '../seed/rng'

const label = (s: string) => s.replace(/_/g, ' ')
const validPoint = (p: GeoPoint | undefined) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180

/** Zone lengths are derived from pipes; keep them in step after any pipe change. */
function refreshZoneLengths() {
  for (const z of db.zones) {
    const metres = db.pipes.filter((p) => p.zoneId === z.id).reduce((s, p) => s + p.lengthM, 0)
    z.pipeLengthKm = round(metres / 1000, 2)
  }
}

function zoneAt(projectId: string, point: GeoPoint): Zone | undefined {
  return db.zones.find((z) => z.projectId === projectId && inPolygon(fromGeo(point), z.boundary.map(fromGeo)))
}

function zoneName(id: string | null | undefined): string | null {
  return id ? (db.zones.find((z) => z.id === id)?.name ?? null) : null
}

function ageBand(year: number): string {
  const age = new Date().getFullYear() - year
  return age < 20 ? '< 20 yr' : age < 40 ? '20–40 yr' : age < 60 ? '40–60 yr' : '> 60 yr'
}
const BANDS = ['< 20 yr', '20–40 yr', '40–60 yr', '> 60 yr']

function networkStats(q: URLSearchParams): NetworkStats {
  const zones = scoped(db.zones, projectOnly(q))
  const pipes = scoped(db.pipes, q)
  const assets = scoped(db.assets, q)
  const zoneId = q.get('zoneId')
  const materials = new Map<PipeMaterial, { m: number; n: number }>()
  const bands = new Map<string, number>(BANDS.map((b) => [b, 0]))
  for (const p of pipes) {
    const cur = materials.get(p.material) ?? { m: 0, n: 0 }
    cur.m += p.lengthM
    cur.n += 1
    materials.set(p.material, cur)
    if (p.installedYear != null) bands.set(ageBand(p.installedYear), (bands.get(ageBand(p.installedYear)) ?? 0) + p.lengthM)
  }
  const types = new Map<AssetType, number>()
  for (const a of assets) types.set(a.type, (types.get(a.type) ?? 0) + 1)
  const equipped = assets.filter((a) => a.type === 'valve' || a.type === 'hydrant')
  return {
    zoneCount: zoneId ? 1 : zones.length,
    pipeCount: pipes.length,
    pipeLengthKm: round(pipes.reduce((s, p) => s + p.lengthM, 0) / 1000, 2),
    assetCount: assets.length,
    byMaterial: [...materials].map(([material, v]) => ({ material, lengthKm: round(v.m / 1000, 2), pipeCount: v.n })).sort((a, b) => b.lengthKm - a.lengthKm),
    byAgeBand: [...bands].map(([band, m]) => ({ band, lengthKm: round(m / 1000, 2) })),
    byAssetType: [...types].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    sensorCoveragePct: equipped.length ? round((equipped.filter((a) => a.device).length / equipped.length) * 100, 1) : 0,
  }
}

/** Attach (or detach) a sensor on an asset. Returns an error message for an unknown sensor. */
function mountDevice(asset: NetworkAsset, deviceId: string | null | undefined): string | null {
  if (deviceId === undefined) return null
  if (deviceId === null || deviceId === '') {
    asset.device = null
    return null
  }
  const d = db.devices.find((x) => x.id === deviceId)
  if (!d) return 'Unknown sensor'
  asset.device = { id: d.id, name: d.name, serialNumber: d.serialNumber }
  return null
}

const projectOnly = (q: URLSearchParams) => {
  const out = new URLSearchParams()
  const id = q.get('projectId')
  if (id) out.set('projectId', id)
  return out
}

const denyWrite = (user: User) => !hasPermission(user, 'network.write')

export default [
  // ------------------------------------------------------------------ zones
  http.get(path('/zones'), authed(({ request }) => {
    const q = query(request)
    let items = scoped(db.zones, projectOnly(q))
    items = filterIn(items, multi(q, 'type'), (z) => z.type)
    items = search(items, q.get('q'), (z) => [z.name, z.code])
    return ok<ZonePage>(page(sorted(items, q.get('sort') ?? 'name'), q))
  })),

  http.post(path('/zones'), authed(async ({ request, user }) => {
    if (denyWrite(user)) return forbidden()
    const body = (await request.json()) as ZoneCreate
    if (!body.name?.trim() || !body.code?.trim()) return invalid('Name and code are required')
    if (!db.projects.some((p) => p.id === body.projectId)) return invalid('Unknown project')
    if (!Array.isArray(body.boundary) || body.boundary.length < 3 || !body.boundary.every(validPoint)) return invalid('A boundary needs at least three valid points')
    if (db.zones.some((z) => z.projectId === body.projectId && z.code === body.code.trim())) return conflict(`A zone with code ${body.code.trim()} already exists`)
    const zone: Zone = {
      id: nextId('zone'),
      projectId: body.projectId,
      name: body.name.trim(),
      code: body.code.trim(),
      type: body.type,
      boundary: body.boundary.map((p) => ({ lat: round6(p.lat), lng: round6(p.lng) })),
      areaKm2: round(polygonAreaKm2(body.boundary.map(fromGeo)), 2),
      pipeLengthKm: 0,
      connectionCount: body.connectionCount ?? null,
      deviceCount: 0,
      openLeakCount: 0,
      openAlarmCount: 0,
      notes: body.notes ?? null,
      createdAt: nowIso(),
    }
    db.zones.push(zone)
    refreshCounts()
    audit(user, 'create', 'zone', { id: zone.id, label: zone.name, projectId: zone.projectId }, `Created zone ${zone.name}`)
    return created<Zone>(zone)
  })),

  http.get(path('/zones/:zoneId'), authed(({ params }) => {
    const zone = db.zones.find((z) => z.id === params.zoneId)
    return zone ? ok<Zone>(zone) : notFound('Zone')
  })),

  http.patch(path('/zones/:zoneId'), authed(async ({ params, request, user }) => {
    if (denyWrite(user)) return forbidden()
    const zone = db.zones.find((z) => z.id === params.zoneId)
    if (!zone) return notFound('Zone')
    const body = (await request.json()) as ZoneUpdate
    if (body.name !== undefined && !body.name.trim()) return invalid('Name cannot be empty')
    if (body.boundary && (body.boundary.length < 3 || !body.boundary.every(validPoint))) return invalid('A boundary needs at least three valid points')
    if (body.code !== undefined && db.zones.some((z) => z.id !== zone.id && z.projectId === zone.projectId && z.code === body.code)) return conflict(`A zone with code ${body.code} already exists`)
    const before = zone.name
    if (body.name !== undefined) zone.name = body.name.trim()
    if (body.code !== undefined) zone.code = body.code.trim()
    if (body.type !== undefined) zone.type = body.type
    if (body.connectionCount !== undefined) zone.connectionCount = body.connectionCount
    if (body.notes !== undefined) zone.notes = body.notes
    if (body.boundary) {
      zone.boundary = body.boundary
      zone.areaKm2 = round(polygonAreaKm2(body.boundary.map(fromGeo)), 2)
    }
    if (zone.name !== before) {
      for (const x of [...db.pipes, ...db.assets, ...db.devices]) if (x.zoneId === zone.id) x.zoneName = zone.name
    }
    audit(user, 'update', 'zone', { id: zone.id, label: zone.name, projectId: zone.projectId }, `Updated zone ${zone.name}`)
    return ok<Zone>(zone)
  })),

  http.delete(path('/zones/:zoneId'), authed(({ params, user }) => {
    if (denyWrite(user)) return forbidden()
    const i = db.zones.findIndex((z) => z.id === params.zoneId)
    if (i < 0) return notFound('Zone')
    const [zone] = db.zones.splice(i, 1)
    // Members stay in the network, they just no longer belong to a zone.
    for (const x of [...db.pipes, ...db.assets, ...db.devices]) {
      if (x.zoneId === zone.id) {
        x.zoneId = null
        x.zoneName = null
      }
    }
    refreshCounts()
    audit(user, 'delete', 'zone', { id: zone.id, label: zone.name, projectId: zone.projectId }, `Deleted zone ${zone.name}`)
    return noContent()
  })),

  // ------------------------------------------------------------------ pipes
  http.get(path('/pipes'), authed(({ request }) => {
    const q = query(request)
    let items = scoped(db.pipes, q)
    items = filterIn(items, multi(q, 'material'), (p) => p.material)
    items = filterIn(items, multi(q, 'status'), (p) => p.status)
    const min = num(q, 'minDiameterMm')
    const max = num(q, 'maxDiameterMm')
    const before = num(q, 'installedBefore')
    if (min != null) items = items.filter((p) => p.diameterMm >= min)
    if (max != null) items = items.filter((p) => p.diameterMm <= max)
    if (before != null) items = items.filter((p) => p.installedYear != null && p.installedYear < before)
    items = search(items, q.get('q'), (p) => [p.code, p.zoneName, p.material, label(p.material)])
    return ok<PipePage>(page(sorted(items, q.get('sort') ?? 'code'), q))
  })),

  // Registered before /pipes/:pipeId so "map" is not read as an id.
  http.get(path('/pipes/map'), authed(({ request }) => {
    const items = scoped(db.pipes, query(request)).map<PipeMapItem>((p) => ({ id: p.id, code: p.code, material: p.material, diameterMm: p.diameterMm, zoneId: p.zoneId, status: p.status, leakCount: p.leakCount, path: p.path }))
    return ok({ items })
  })),

  http.post(path('/pipes'), authed(async ({ request, user }) => {
    if (denyWrite(user)) return forbidden()
    const body = (await request.json()) as PipeCreate
    if (!body.code?.trim()) return invalid('Code is required')
    if (!db.projects.some((p) => p.id === body.projectId)) return invalid('Unknown project')
    if (!Array.isArray(body.path) || body.path.length < 2 || !body.path.every(validPoint)) return invalid('A pipe needs at least two valid points')
    if (!(body.diameterMm > 0)) return invalid('Diameter must be greater than zero')
    const mid = body.path[Math.floor(body.path.length / 2)]
    const zone = body.zoneId ? db.zones.find((z) => z.id === body.zoneId) : zoneAt(body.projectId, mid)
    const pipe: Pipe = {
      id: nextId('pipe'),
      projectId: body.projectId,
      zoneId: zone?.id ?? null,
      zoneName: zone?.name ?? null,
      code: body.code.trim(),
      material: body.material,
      diameterMm: body.diameterMm,
      lengthM: body.lengthM ?? round(pathLength(body.path.map(fromGeo)), 1),
      velocityMps: body.velocityMps ?? VELOCITY[body.material],
      installedYear: body.installedYear ?? null,
      status: body.status ?? 'in_service',
      path: body.path,
      leakCount: 0,
      lastLeakAt: null,
      notes: body.notes ?? null,
      createdAt: nowIso(),
    }
    db.pipes.push(pipe)
    refreshZoneLengths()
    refreshCounts()
    audit(user, 'create', 'pipe', { id: pipe.id, label: pipe.code, projectId: pipe.projectId }, `Created pipe ${pipe.code}`)
    return created<Pipe>(pipe)
  })),

  http.get(path('/pipes/:pipeId'), authed(({ params }) => {
    const pipe = db.pipes.find((p) => p.id === params.pipeId)
    return pipe ? ok<Pipe>(pipe) : notFound('Pipe')
  })),

  http.patch(path('/pipes/:pipeId'), authed(async ({ params, request, user }) => {
    if (denyWrite(user)) return forbidden()
    const pipe = db.pipes.find((p) => p.id === params.pipeId)
    if (!pipe) return notFound('Pipe')
    const body = (await request.json()) as PipeUpdate
    if (body.code !== undefined && !body.code.trim()) return invalid('Code cannot be empty')
    if (body.diameterMm !== undefined && !(body.diameterMm > 0)) return invalid('Diameter must be greater than zero')
    if (body.path && (body.path.length < 2 || !body.path.every(validPoint))) return invalid('A pipe needs at least two valid points')
    if (body.code !== undefined) pipe.code = body.code.trim()
    if (body.material !== undefined) pipe.material = body.material
    if (body.diameterMm !== undefined) pipe.diameterMm = body.diameterMm
    if (body.lengthM !== undefined) pipe.lengthM = body.lengthM
    if (body.velocityMps !== undefined) pipe.velocityMps = body.velocityMps
    if (body.installedYear !== undefined) pipe.installedYear = body.installedYear
    if (body.status !== undefined) pipe.status = body.status
    if (body.notes !== undefined) pipe.notes = body.notes
    if (body.path) {
      pipe.path = body.path
      if (body.lengthM === undefined) pipe.lengthM = round(pathLength(body.path.map(fromGeo)), 1)
    }
    if (body.zoneId !== undefined) {
      pipe.zoneId = body.zoneId
      pipe.zoneName = zoneName(body.zoneId)
    }
    refreshZoneLengths()
    audit(user, 'update', 'pipe', { id: pipe.id, label: pipe.code, projectId: pipe.projectId }, `Updated pipe ${pipe.code}`)
    return ok<Pipe>(pipe)
  })),

  http.delete(path('/pipes/:pipeId'), authed(({ params, user }) => {
    if (denyWrite(user)) return forbidden()
    const i = db.pipes.findIndex((p) => p.id === params.pipeId)
    if (i < 0) return notFound('Pipe')
    const [pipe] = db.pipes.splice(i, 1)
    for (const a of db.assets) if (a.pipeId === pipe.id) a.pipeId = null
    for (const l of db.leakPoints) if (l.pipeId === pipe.id) l.pipeId = null
    refreshZoneLengths()
    refreshCounts()
    audit(user, 'delete', 'pipe', { id: pipe.id, label: pipe.code, projectId: pipe.projectId }, `Deleted pipe ${pipe.code}`)
    return noContent()
  })),

  // ----------------------------------------------------------------- assets
  http.get(path('/assets'), authed(({ request }) => {
    const q = query(request)
    let items = scoped(db.assets, q)
    items = filterIn(items, multi(q, 'type'), (a) => a.type)
    items = filterIn(items, multi(q, 'status'), (a) => a.status)
    const hasDevice = bool(q, 'hasDevice')
    if (hasDevice !== undefined) items = items.filter((a) => !!a.device === hasDevice)
    items = search(items, q.get('q'), (a) => [a.code, a.name, a.location.address, a.zoneName, a.device?.name])
    return ok<NetworkAssetPage>(page(sorted(items, q.get('sort') ?? 'code'), q))
  })),

  http.post(path('/assets'), authed(async ({ request, user }) => {
    if (denyWrite(user)) return forbidden()
    const body = (await request.json()) as NetworkAssetCreate
    if (!body.code?.trim()) return invalid('Code is required')
    if (!db.projects.some((p) => p.id === body.projectId)) return invalid('Unknown project')
    if (!validPoint(body.location)) return invalid('Location needs a valid latitude and longitude')
    const pipe = body.pipeId ? db.pipes.find((p) => p.id === body.pipeId) : undefined
    if (body.pipeId && !pipe) return invalid('Unknown pipe')
    const zone = body.zoneId ? db.zones.find((z) => z.id === body.zoneId) : pipe?.zoneId ? db.zones.find((z) => z.id === pipe.zoneId) : zoneAt(body.projectId, body.location)
    const asset: NetworkAsset = {
      id: nextId('asset'),
      projectId: body.projectId,
      zoneId: zone?.id ?? null,
      zoneName: zone?.name ?? null,
      type: body.type,
      code: body.code.trim(),
      name: body.name ?? null,
      location: { lat: round6(body.location.lat), lng: round6(body.location.lng), address: body.location.address ?? null },
      pipeId: pipe?.id ?? null,
      status: body.status ?? 'in_service',
      installedYear: body.installedYear ?? null,
      device: null,
      notes: body.notes ?? null,
      createdAt: nowIso(),
    }
    const err = mountDevice(asset, body.deviceId)
    if (err) return invalid(err)
    db.assets.push(asset)
    refreshCounts()
    audit(user, 'create', 'asset', { id: asset.id, label: asset.code, projectId: asset.projectId }, `Created asset ${asset.code}`)
    return created<NetworkAsset>(asset)
  })),

  http.get(path('/assets/:assetId'), authed(({ params }) => {
    const asset = db.assets.find((a) => a.id === params.assetId)
    return asset ? ok<NetworkAsset>(asset) : notFound('Asset')
  })),

  http.patch(path('/assets/:assetId'), authed(async ({ params, request, user }) => {
    if (denyWrite(user)) return forbidden()
    const asset = db.assets.find((a) => a.id === params.assetId)
    if (!asset) return notFound('Asset')
    const body = (await request.json()) as NetworkAssetUpdate
    if (body.code !== undefined && !body.code.trim()) return invalid('Code cannot be empty')
    if (body.location && !validPoint(body.location)) return invalid('Location needs a valid latitude and longitude')
    const err = mountDevice(asset, body.deviceId)
    if (err) return invalid(err)
    if (body.code !== undefined) asset.code = body.code.trim()
    if (body.type !== undefined) asset.type = body.type as AssetType
    if (body.name !== undefined) asset.name = body.name
    if (body.status !== undefined) asset.status = body.status as AssetStatus
    if (body.installedYear !== undefined) asset.installedYear = body.installedYear
    if (body.notes !== undefined) asset.notes = body.notes
    if (body.location) asset.location = { lat: body.location.lat, lng: body.location.lng, address: body.location.address }
    if (body.pipeId !== undefined) asset.pipeId = body.pipeId
    if (body.zoneId !== undefined) {
      asset.zoneId = body.zoneId
      asset.zoneName = zoneName(body.zoneId)
    }
    audit(user, 'update', 'asset', { id: asset.id, label: asset.code, projectId: asset.projectId }, `Updated asset ${asset.code}`)
    return ok<NetworkAsset>(asset)
  })),

  http.delete(path('/assets/:assetId'), authed(({ params, user }) => {
    if (denyWrite(user)) return forbidden()
    const i = db.assets.findIndex((a) => a.id === params.assetId)
    if (i < 0) return notFound('Asset')
    const [asset] = db.assets.splice(i, 1)
    refreshCounts()
    audit(user, 'delete', 'asset', { id: asset.id, label: asset.code, projectId: asset.projectId }, `Deleted asset ${asset.code}`)
    return noContent()
  })),

  // ------------------------------------------------- stats, import and route
  http.get(path('/network/stats'), authed(({ request }) => ok<NetworkStats>(networkStats(query(request))))),

  http.post(path('/network/import'), authed(async ({ request, user }) => {
    if (denyWrite(user)) return forbidden()
    const form = await request.formData()
    const file = form.get('file')
    const layer = String(form.get('layer') ?? '')
    const projectId = String(form.get('projectId') ?? '')
    if (!(file instanceof File)) return invalid('Choose a file to import')
    if (!['pipes', 'zones', 'assets'].includes(layer)) return invalid('Choose a layer to import')
    if (!db.projects.some((p) => p.id === projectId)) return invalid('Unknown project')
    if (!/\.(geojson|json|zip)$/i.test(file.name)) return invalid('Use a GeoJSON file or a zipped Shapefile')
    // The demo does not read the file: the outcome is derived from its size so it is repeatable.
    const features = Math.max(3, Math.min(240, Math.round(file.size / 160) || 3))
    const skipped = features % 7 === 0 ? 2 : features % 5 === 0 ? 1 : 0
    const errors = Array.from({ length: skipped }, (_, k) => ({ row: (features % 11) + 3 + k * 4, message: k === 0 ? 'Geometry is missing or not a valid line' : 'Duplicate code, row skipped' }))
    audit(user, 'create', 'network_import', { id: null, label: layer, projectId }, `Imported ${features - skipped} ${layer} from ${file.name}`)
    return ok<ImportResult>({ created: features - skipped, skipped, errors })
  })),

  http.get(path('/network/route'), authed(({ request }) => {
    const q = query(request)
    const from = db.deviceNode.get(q.get('fromDeviceId') ?? '')
    const to = db.deviceNode.get(q.get('toDeviceId') ?? '')
    const none: NetworkRoute = { found: false, lengthM: 0, path: [], pipeSegments: [] }
    if (from === undefined || to === undefined) return ok<NetworkRoute>(none)
    const route = routeBetween(db.net, from, to)
    if (!route) return ok<NetworkRoute>(none)
    return ok<NetworkRoute>({
      found: true,
      lengthM: route.lengthM,
      path: route.path.map(([lng, lat]) => ({ lat, lng })),
      pipeSegments: route.segments,
    })
  })),
]
