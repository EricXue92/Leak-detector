import type { Device, DeviceGroup, DeviceType, NetworkType, Project } from '@/api/types'
import { haversine, type LngLat } from './geo'
import type { Network } from './network'
import { DAY, HOUR, MIN, iso } from './people'
import { clamp, pad, round, type Rng } from './rng'

const TARGET: Record<string, number> = { prj_mkk: 160, prj_wch: 50, prj_twn: 40 }
const OPERATORS: Record<string, string[]> = { prj_mkk: ['CSL', 'SmarTone', '3 Hong Kong'], prj_wch: ['CSL', 'SmarTone'], prj_twn: ['CSL', 'China Mobile HK', '3 Hong Kong'] }

export function seedDevices(rng: Rng, projects: Project[], net: Network, now: number) {
  const devices: Device[] = []
  const groups: DeviceGroup[] = []
  /** device id -> graph node it is mounted on */
  const deviceNode = new Map<string, number>()
  let n = 0

  for (const project of projects) {
    const root: DeviceGroup = { id: `grp_${project.code.toLowerCase()}`, projectId: project.id, name: `${project.name} loggers`, parentId: null, deviceCount: 0 }
    groups.push(root)
    const zoneGroups = new Map<string, DeviceGroup>()
    for (const z of net.zones.filter((zz) => zz.projectId === project.id)) {
      const g: DeviceGroup = { id: `grp_${z.id.slice(5)}`, projectId: project.id, name: z.name, parentId: root.id, deviceCount: 0 }
      zoneGroups.set(z.id, g)
      groups.push(g)
    }

    // Spread loggers over valves and hydrants, keeping a minimum spacing.
    const candidates = rng.shuffle(net.assets.filter((a) => a.projectId === project.id && (a.type === 'valve' || a.type === 'hydrant') && a.status === 'in_service'))
    const chosen: typeof candidates = []
    for (let spacing = 95; spacing >= 20 && chosen.length < TARGET[project.id]; spacing -= 15) {
      for (const a of candidates) {
        if (chosen.length >= TARGET[project.id]) break
        if (chosen.includes(a)) continue
        const p: LngLat = [a.location.lng, a.location.lat]
        if (chosen.every((c) => haversine(p, [c.location.lng, c.location.lat]) >= spacing)) chosen.push(a)
      }
    }

    chosen.forEach((asset, i) => {
      n += 1
      const type = rng.weighted<DeviceType>([['noise_logger', 62], ['correlating_logger', 25], ['hydrophone', 6], ['pressure_logger', 7]])
      const netType = rng.weighted<NetworkType>([['nb_iot', 60], ['lte_m', 20], ['lte_4g', 15], ['lorawan', 5]])
      const inStock = project.id === 'prj_mkk' && i >= chosen.length - 4
      const roll = rng.next()
      const status: Device['status'] = inStock ? 'offline' : roll < 0.045 ? 'offline' : roll < 0.215 ? 'sleep' : 'normal'
      const batteryPct = status === 'offline' && rng.chance(0.4) ? rng.int(0, 7) : Math.round(clamp(rng.gauss(72, 17), 9, 100))
      const lastSeen = inStock ? null : status === 'normal' ? now - rng.int(2, 55) * MIN : status === 'sleep' ? now - rng.int(2, 20) * HOUR : now - rng.int(2, 20) * DAY
      const installed = inStock ? null : now - rng.int(30, 480) * DAY
      const group = zoneGroups.get(asset.zoneId ?? '')
      const device: Device = {
        id: `dev_${pad(n, 4)}`,
        serialNumber: `LD${rng.pick(['23', '24', '25'])}-${rng.hex(6)}`,
        name: `${project.code}-${pad(i + 1, 3)}`,
        type,
        status,
        lifecycle: inStock ? 'in_stock' : status === 'offline' && rng.chance(0.45) ? 'maintenance' : 'active',
        projectId: project.id,
        projectName: project.name,
        groupId: group?.id ?? null,
        groupName: group?.name ?? null,
        zoneId: asset.zoneId,
        zoneName: asset.zoneName,
        assetId: asset.id,
        location: { ...asset.location },
        installationPoint: asset.type === 'hydrant' ? 'hydrant' : 'valve',
        network: {
          type: netType,
          imei: `86${rng.int(1000000, 9999999)}${rng.int(100000, 999999)}`,
          iccid: `8985${rng.int(10000000, 99999999)}${rng.int(1000000, 9999999)}`,
          operator: netType === 'lorawan' ? null : rng.pick(OPERATORS[project.id]),
          signalDbm: status === 'offline' ? null : Math.round(clamp(rng.gauss(-88, 10), -118, -62)),
          snrDb: status === 'offline' ? null : round(clamp(rng.gauss(9, 5), -6, 22), 1),
        },
        batteryPct,
        batteryVoltage: round(3.0 + (batteryPct / 100) * 0.65, 2),
        firmwareVersion: rng.weighted([['2.4.0', 55], ['2.3.1', 30], ['2.2.4', 15]]),
        hardwareVersion: rng.weighted([['B2', 6], ['B1', 3], ['C1', 1]]),
        noiseLevelDb: inStock ? null : round(clamp(rng.gauss(17, 5), 5, 32), 1),
        leakScore: inStock ? null : rng.int(1, 24),
        lastSeenAt: lastSeen ? iso(lastSeen) : null,
        lastUploadAt: lastSeen ? iso(status === 'offline' ? lastSeen : now - rng.int(3, 20) * HOUR) : null,
        installedAt: installed ? iso(installed) : null,
        configInSync: rng.chance(0.94),
        openAlarmCount: 0,
        notes: null,
        createdAt: iso((installed ?? now - 20 * DAY) - rng.int(2, 30) * DAY),
      }
      devices.push(device)
      deviceNode.set(device.id, net.assetNode.get(asset.id)!)
      asset.device = { id: device.id, name: device.name, serialNumber: device.serialNumber }
      if (group) group.deviceCount += 1
      root.deviceCount += 1
    })
  }
  return { devices, groups, deviceNode }
}
