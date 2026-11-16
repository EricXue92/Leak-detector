import type { Device, DeviceStats } from '@/api/types'

export const LOW_BATTERY_PCT = 20
export const WEAK_SIGNAL_DBM = -105

export function deviceStats(devices: Device[]): DeviceStats {
  const count = <K extends string>(keys: readonly K[], get: (d: Device) => string) =>
    Object.fromEntries(keys.map((k) => [k, devices.filter((d) => get(d) === k).length])) as Record<K, number>
  return {
    total: devices.length,
    byStatus: count(['normal', 'sleep', 'offline', 'alarm'] as const, (d) => d.status),
    byLifecycle: count(['in_stock', 'active', 'maintenance', 'retired'] as const, (d) => d.lifecycle),
    byType: count(['noise_logger', 'correlating_logger', 'hydrophone', 'pressure_logger'] as const, (d) => d.type),
    lowBattery: devices.filter((d) => d.batteryPct != null && d.batteryPct < LOW_BATTERY_PCT).length,
    weakSignal: devices.filter((d) => d.network.signalDbm != null && d.network.signalDbm < WEAK_SIGNAL_DBM).length,
  }
}
