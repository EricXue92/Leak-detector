import { useQuery } from '@tanstack/react-query'
import { App, Button, Segmented, Switch, Tabs } from 'antd'
import { Download, MapPinPlus, Shapes, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { GeoPoint } from '@/api/types'
import { linkTo } from '@/app/nav'
import { Async } from '@/components/States'
import { PageHeader, Panel, Stat, StatRow } from '@/components/Layout'
import { MapView, type MapPipe, type MapSelection } from '@/components/MapView'
import { useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useCan, useSession } from '@/stores/session'
import { useUi } from '@/stores/ui'
import { usePalette } from '@/theme/usePalette'
import { AGE_BANDS, ageStep, LEAK_BANDS, leakStep, MATERIAL_ORDER, materialColors, rampFor, type PipeColorMode } from './colors'
import { AssetDrawer, PipeDrawer, ZoneDrawer } from './Drawers'
import { AssetCreateModal, ImportModal, ZoneCreateModal } from './Forms'
import { Overview } from './Overview'
import { AssetsTab, PipesTab, ZonesTab, type ExportFn } from './Tables'
import './network.css'

type TabKey = 'zones' | 'pipes' | 'assets' | 'overview'
type Kind = 'zone' | 'pipe' | 'asset'
const KINDS: Kind[] = ['zone', 'pipe', 'asset']
const TAB_OF: Record<Kind, TabKey> = { zone: 'zones', pipe: 'pipes', asset: 'assets' }

/**
 * Pipe network: zones (DMAs), pipes and assets on a map, with lists and charts beside it.
 * URL parameters: `zone`, `pipe` or `asset` open the matching detail drawer.
 */
export default function Network() {
  const { t } = useTranslation('network')
  const { label } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const navigate = useNavigate()
  const p = usePalette()
  const mode = useUi((s) => s.theme)
  const projectId = useSession((s) => s.projectId)
  const canWrite = useCan('network.write')
  const [params, setParams] = useSearchParams()

  const [tab, setTab] = useState<TabKey>('zones')
  const [colorMode, setColorMode] = useState<PipeColorMode>('default')
  const [showSensors, setShowSensors] = useState(false)
  const [focus, setFocus] = useState<GeoPoint | null>(null)
  const [dialog, setDialog] = useState<'import' | 'zone' | 'asset' | null>(null)
  const fromMap = useRef(false)
  const exportFns = useRef<Partial<Record<'zones' | 'pipes' | 'assets', ExportFn>>>({})

  const open = (Object.fromEntries(KINDS.map((k) => [k, params.get(k)])) as Record<Kind, string | null>)
  const selected: MapSelection | null = KINDS.map((k) => (open[k] ? ({ type: k, id: open[k] } as MapSelection) : null)).find(Boolean) ?? null

  const openRecord = (kind: Kind, id: string | null) => {
    const next = new URLSearchParams(params)
    for (const k of KINDS) next.delete(k)
    if (id) {
      next.set(kind, id)
      setTab(TAB_OF[kind])
    }
    setParams(next, { replace: true })
  }
  const closeAll = () => {
    const next = new URLSearchParams(params)
    for (const k of KINDS) next.delete(k)
    setParams(next, { replace: true })
  }
  const locate = (at: GeoPoint) => {
    if (fromMap.current) {
      fromMap.current = false
      return
    }
    setFocus({ ...at })
  }

  // ---- data ------------------------------------------------------------
  const stats = useQuery({ queryKey: ['network', 'stats'], queryFn: () => unwrap(api.GET('/network/stats', { params: { query: {} } })) })
  const zones = useQuery({ queryKey: ['zones', 'map'], queryFn: () => unwrap(api.GET('/zones', { params: { query: { pageSize: 200 } } })) })
  const assets = useQuery({ queryKey: ['assets', 'map'], queryFn: () => unwrap(api.GET('/assets', { params: { query: { pageSize: 1000 } } })) })
  const pipes = useQuery({ queryKey: ['pipes', 'map'], queryFn: () => unwrap(api.GET('/pipes/map', { params: { query: {} } })) })
  const years = useQuery({ queryKey: ['pipes', 'years'], queryFn: () => unwrap(api.GET('/pipes', { params: { query: { pageSize: 1000 } } })), enabled: colorMode === 'age' })
  const devices = useQuery({ queryKey: ['devices', 'map', 'network'], queryFn: () => unwrap(api.GET('/devices/map', { params: { query: {} } })), enabled: showSensors })

  // ---- pipe colours ----------------------------------------------------
  const ramp = rampFor(mode)
  const materials = useMemo(() => materialColors(p), [p])
  const yearOf = useMemo(() => new Map((years.data?.items ?? []).map((x) => [x.id, x.installedYear])), [years.data])
  const mapPipes = useMemo<MapPipe[]>(() => {
    const items = pipes.data?.items ?? []
    if (colorMode === 'default') return items
    return items.map((x) => ({
      ...x,
      color: colorMode === 'material' ? materials[x.material] : colorMode === 'age' ? ramp[ageStep(yearOf.get(x.id))] : ramp[leakStep(x.leakCount)],
    }))
  }, [pipes.data, colorMode, materials, ramp, yearOf])

  const legend: { color: string; label: string }[] = useMemo(() => {
    if (colorMode === 'material') {
      const present = new Set((pipes.data?.items ?? []).map((x) => x.material))
      return MATERIAL_ORDER.filter((m) => present.has(m)).map((m) => ({ color: materials[m], label: label('pipeMaterial', m) }))
    }
    if (colorMode === 'age') return AGE_BANDS.map((_, i) => ({ color: ramp[i], label: t(`ageBands.${i}`) }))
    if (colorMode === 'leaks') return LEAK_BANDS.map((b, i) => ({ color: ramp[i], label: t('leakBands', { band: b }) }))
    return []
  }, [colorMode, pipes.data, materials, ramp, label, t])

  const onSelect = (sel: MapSelection | null) => {
    if (!sel) return
    if (sel.type === 'device') return void navigate(linkTo.device(sel.id))
    if (sel.type === 'zone' || sel.type === 'pipe' || sel.type === 'asset') {
      fromMap.current = true
      openRecord(sel.type, sel.id)
    }
  }

  // ---- export of the current tab ----------------------------------------
  const exportCurrent = async () => {
    try {
      if (tab === 'overview') {
        const s = stats.data
        if (!s) return
        downloadCsv(`${t('exportFile.overview')}.csv`, s.byMaterial, [
          { header: t('columns.material'), value: (m) => label('pipeMaterial', m.material) },
          { header: t('charts.lengthKm'), value: (m) => m.lengthKm },
          { header: t('count.pipesHeader'), value: (m) => m.pipeCount },
        ])
        return
      }
      await exportFns.current[tab]?.()
    } catch {
      void message.error(t('messages.failed'))
    }
  }

  const s = stats.data
  return (
    <div className="page page--fill">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <span className="row row--wrap">
            {canWrite && (
              <>
                <Button icon={<Upload size={15} />} onClick={() => setDialog('import')}>{t('actions.import')}</Button>
                <Button icon={<Shapes size={15} />} onClick={() => setDialog('zone')}>{t('actions.newZone')}</Button>
                <Button icon={<MapPinPlus size={15} />} onClick={() => setDialog('asset')}>{t('actions.newAsset')}</Button>
              </>
            )}
            <Button icon={<Download size={15} />} onClick={() => void exportCurrent()}>{t('actions.exportTab')}</Button>
          </span>
        }
      />

      <StatRow>
        <Stat label={t('stats.zones')} value={f.number(s?.zoneCount)} />
        <Stat label={t('stats.pipeLength')} value={f.number(s?.pipeLengthKm, 1)} hint="km" />
        <Stat label={t('stats.pipes')} value={f.number(s?.pipeCount)} />
        <Stat label={t('stats.assets')} value={f.number(s?.assetCount)} />
        <Stat label={t('stats.coverage')} value={f.percent(s?.sensorCoveragePct, 0)} hint={t('stats.coverageHint')} />
      </StatRow>

      <div className="network__body">
        <Panel flush className="network__map">
          <div className="network__mapcol">
            <div className="network__maptools">
              <Segmented
                size="small"
                aria-label={t('color.label')}
                value={colorMode}
                onChange={(v) => setColorMode(v as PipeColorMode)}
                options={[
                  { value: 'default', label: t('color.default') },
                  { value: 'material', label: t('color.material') },
                  { value: 'age', label: t('color.age') },
                  { value: 'leaks', label: t('color.leaks') },
                ]}
              />
              <span className="grow" />
              <label className="row" style={{ gap: 8 }}>
                <Switch size="small" checked={showSensors} onChange={setShowSensors} />
                <span className="muted">{t('color.sensors')}</span>
              </label>
            </div>
            {legend.length > 0 && (
              <div className="network__legend" aria-label={t('color.legend')}>
                {legend.map((l) => (
                  <span key={l.label} className="network__legend-item">
                    <span className="network__swatch" style={{ background: l.color }} />
                    {l.label}
                  </span>
                ))}
                {colorMode === 'age' && years.isPending && <span className="faint">{t('color.loading')}</span>}
              </div>
            )}
            <div className="network__mapbox">
              <MapView
                zones={zones.data?.items}
                pipes={mapPipes}
                assets={assets.data?.items}
                devices={showSensors ? devices.data?.items : undefined}
                legend={showSensors ? ['devices'] : []}
                fitKey={projectId ?? 'all'}
                focus={focus}
                selected={selected}
                onSelect={onSelect}
              />
            </div>
          </div>
        </Panel>

        <Panel flush className="network__side">
          <Tabs
            className="network__tabs"
            activeKey={tab}
            onChange={(k) => setTab(k as TabKey)}
            items={[
              { key: 'zones', label: t('tabs.zones'), children: <ZonesTab onOpen={(id) => openRecord('zone', id)} selectedId={open.zone} registerExport={(fn) => { exportFns.current.zones = fn }} /> },
              { key: 'pipes', label: t('tabs.pipes'), children: <PipesTab onOpen={(id) => openRecord('pipe', id)} selectedId={open.pipe} registerExport={(fn) => { exportFns.current.pipes = fn }} /> },
              { key: 'assets', label: t('tabs.assets'), children: <AssetsTab onOpen={(id) => openRecord('asset', id)} selectedId={open.asset} registerExport={(fn) => { exportFns.current.assets = fn }} /> },
              { key: 'overview', label: t('tabs.overview'), children: <div className="network__pad"><Async query={stats} rows={8}>{(x) => <Overview stats={x} />}</Async></div> },
            ]}
          />
        </Panel>
      </div>

      <ZoneDrawer id={open.zone} onClose={closeAll} onLocate={locate} />
      <PipeDrawer id={open.pipe} onClose={closeAll} onLocate={locate} />
      <AssetDrawer id={open.asset} onClose={closeAll} onLocate={locate} />

      <ImportModal open={dialog === 'import'} onClose={() => setDialog(null)} />
      <ZoneCreateModal open={dialog === 'zone'} onClose={() => setDialog(null)} onCreated={(z) => { setDialog(null); openRecord('zone', z.id) }} />
      <AssetCreateModal open={dialog === 'asset'} onClose={() => setDialog(null)} onCreated={(a) => { setDialog(null); openRecord('asset', a.id) }} />
    </div>
  )
}
