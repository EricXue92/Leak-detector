import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '@/api/client'

/** Refresh every list, map layer and statistic that depends on the network. */
export function useRefreshNetwork() {
  const qc = useQueryClient()
  return () => {
    for (const key of ['zones', 'pipes', 'assets', 'network']) void qc.invalidateQueries({ queryKey: [key] })
  }
}

export function useZoneOptions() {
  const q = useQuery({ queryKey: ['zones', 'options'], queryFn: () => unwrap(api.GET('/zones', { params: { query: { pageSize: 200 } } })), staleTime: 60_000 })
  return (q.data?.items ?? []).map((z) => ({ value: z.id, label: z.name }))
}

export const THIS_YEAR = new Date().getFullYear()
