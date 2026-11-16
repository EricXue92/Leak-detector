import type { Device, DeviceCreate, DeviceLifecycle, DeviceType, DeviceUpdate, InstallationPoint, NetworkType } from '@/api/types'

export interface DeviceFormValues {
  serialNumber: string
  name: string
  type: DeviceType
  projectId: string
  zoneId?: string | null
  groupId?: string | null
  lifecycle: DeviceLifecycle
  installationPoint: InstallationPoint
  lat?: number | null
  lng?: number | null
  address?: string | null
  networkType: NetworkType
  imei?: string
  iccid?: string
  notes?: string | null
}

export const fromDevice = (d: Device): DeviceFormValues => ({
  serialNumber: d.serialNumber,
  name: d.name,
  type: d.type,
  projectId: d.projectId,
  zoneId: d.zoneId,
  groupId: d.groupId,
  lifecycle: d.lifecycle,
  installationPoint: d.installationPoint,
  lat: d.location.lat,
  lng: d.location.lng,
  address: d.location.address,
  networkType: d.network.type,
  imei: d.network.imei,
  iccid: d.network.iccid,
  notes: d.notes,
})

const location = (v: DeviceFormValues) => (v.lat != null && v.lng != null ? { lat: v.lat, lng: v.lng, address: v.address?.trim() || null } : undefined)

export const toCreate = (v: DeviceFormValues): DeviceCreate => ({
  serialNumber: v.serialNumber.trim(),
  name: v.name.trim(),
  type: v.type,
  projectId: v.projectId,
  zoneId: v.zoneId ?? null,
  groupId: v.groupId ?? null,
  lifecycle: v.lifecycle,
  installationPoint: v.installationPoint,
  location: location(v),
  network: { type: v.networkType, imei: v.imei?.trim() ?? '', iccid: v.iccid?.trim() ?? '' },
  notes: v.notes?.trim() || null,
})

export const toUpdate = (v: DeviceFormValues): DeviceUpdate => toCreate(v)

