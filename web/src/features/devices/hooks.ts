import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '@/api/client'

/** One-line preview of a payload for table cells. */
export function payloadPreview(value: unknown): string {
  const s = JSON.stringify(value)
  return s.length > 70 ? `${s.slice(0, 67)}...` : s
}

/** Zones and groups of a project, for the device forms. */
export function useDeviceRefs(projectId: string | undefined) {
  const zones = useQuery({ queryKey: ['zones', 'options', projectId], queryFn: () => unwrap(api.GET('/zones', { params: { query: { pageSize: 200, projectId } } })), enabled: !!projectId, staleTime: 300_000 })
  const groups = useQuery({ queryKey: ['device-groups', projectId], queryFn: () => unwrap(api.GET('/device-groups', { params: { query: { projectId } } })), enabled: !!projectId, staleTime: 300_000 })
  return {
    zones: (zones.data?.items ?? []).map((z) => ({ value: z.id, label: z.name })),
    groups: (groups.data?.items ?? []).map((g) => ({ value: g.id, label: g.name })),
  }
}

export function useFirmwareList() {
  return useQuery({ queryKey: ['firmware'], queryFn: () => unwrap(api.GET('/firmware')) })
}
