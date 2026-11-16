import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import { PageHeader, Panel } from '@/components/Layout'
import { MapView } from '@/components/MapView'
import { useCan } from '@/stores/session'
import { CorrelationList } from './CorrelationList'
import { NewCorrelationModal } from './NewCorrelationModal'
import { NoSelection, ResultPanel } from './ResultPanel'
import './correlation.css'

/**
 * Correlation workspace: records on the left, the pipeline on the map, the result on the right.
 * URL parameter: `id` selects a correlation.
 */
export default function Correlation() {
  const { t } = useTranslation('correlation')
  const canWrite = useCan('correlations.write')
  const [params, setParams] = useSearchParams()
  const id = params.get('id')
  const [creating, setCreating] = useState(false)

  const select = (next: string | null) => {
    const p = new URLSearchParams(params)
    if (next) p.set('id', next)
    else p.delete('id')
    setParams(p, { replace: true })
  }

  const devices = useQuery({ queryKey: ['devices', 'map', 'all'], queryFn: () => unwrap(api.GET('/devices/map', { params: { query: {} } })) })
  const detail = useQuery({
    queryKey: ['correlations', 'detail', id],
    queryFn: () => unwrap(api.GET('/correlations/{correlationId}', { params: { path: { correlationId: id! } } })),
    enabled: !!id,
  })
  const c = id ? detail.data : undefined
  const leak = useQuery({
    queryKey: ['leak-points', 'detail', c?.leakPointId],
    queryFn: () => unwrap(api.GET('/leak-points/{leakPointId}', { params: { path: { leakPointId: c!.leakPointId! } } })),
    enabled: !!c?.leakPointId,
  })

  // With a record open the map shows the sensors around its pipeline, so the camera fits that stretch.
  const shown = useMemo(() => {
    const all = devices.data?.items ?? []
    if (!c || c.pathAToB.length < 2) return all
    const lats = c.pathAToB.map((p) => p.lat)
    const lngs = c.pathAToB.map((p) => p.lng)
    const padLat = Math.max(0.0008, (Math.max(...lats) - Math.min(...lats)) * 0.4)
    const padLng = Math.max(0.0008, (Math.max(...lngs) - Math.min(...lngs)) * 0.4)
    return all.filter((d) => d.id === c.deviceA.id || d.id === c.deviceB.id || (d.lat >= Math.min(...lats) - padLat && d.lat <= Math.max(...lats) + padLat && d.lng >= Math.min(...lngs) - padLng && d.lng <= Math.max(...lngs) + padLng))
  }, [devices.data, c])

  const leaks = c?.location ? [{ id: c.leakPointId ?? c.id, status: leak.data?.status ?? ('suspected' as const), location: c.location }] : []
  const newButton = canWrite ? (
    <Button type="primary" icon={<Plus size={15} />} onClick={() => setCreating(true)}>
      {t('actions.new')}
    </Button>
  ) : undefined

  return (
    <div className="page page--fill">
      <PageHeader title={t('title')} description={t('description')} />
      <div className="corr">
        <Panel flush className="corr__list">
          <CorrelationList selectedId={id} onSelect={select} onNew={canWrite ? () => setCreating(true) : undefined} />
        </Panel>
        <Panel flush className="corr__map">
          <MapView
            devices={shown}
            leaks={leaks}
            legend={['devices', 'leaks']}
            route={c?.pathAToB}
            fitKey={id ?? 'all'}
            selected={c ? { type: 'device', id: c.deviceA.id } : null}
          />
        </Panel>
        <div className="corr__result">
          {id ? <ResultPanel key={id} id={id} onDeleted={() => select(null)} /> : <NoSelection action={newButton} />}
        </div>
      </div>
      <NewCorrelationModal open={creating} onClose={() => setCreating(false)} onCreated={(created) => select(created.id)} />
    </div>
  )
}
