import { useQuery } from '@tanstack/react-query'
import { Button, Tooltip } from 'antd'
import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { api, unwrap } from '@/api/client'
import { linkTo } from '@/app/nav'
import { axis, chartBase, EChart } from '@/components/EChart'
import { PageHeader, Panel, Stat, StatRow, TimeAgo } from '@/components/Layout'
import { MapView, type MapSelection } from '@/components/MapView'
import { DevicePopup, LeakPopup } from '@/components/MapView/popups'
import { PipeBar } from '@/components/PipeBar'
import { Async, EmptyState } from '@/components/States'
import { Glyph } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useSession } from '@/stores/session'
import { STATUS_META } from '@/theme/status'
import type { GeoPoint } from '@/api/types'
import './dashboard.css'

export default function Dashboard() {
  const { t } = useTranslation('dashboard')
  const f = useFormat()
  const navigate = useNavigate()
  const projectId = useSession((s) => s.projectId)
  const [selected, setSelected] = useState<{ sel: MapSelection; at: GeoPoint } | null>(null)

  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => unwrap(api.GET('/dashboard/summary')), staleTime: 15_000 })
  const devices = useQuery({ queryKey: ['devices', 'map'], queryFn: () => unwrap(api.GET('/devices/map')) })
  const leaks = useQuery({ queryKey: ['leak-points', 'map'], queryFn: () => unwrap(api.GET('/leak-points', { params: { query: { status: ['suspected', 'confirmed', 'repaired'], pageSize: 500 } } })) })
  const alarms = useQuery({ queryKey: ['alarms', 'attention'], queryFn: () => unwrap(api.GET('/alarms', { params: { query: { status: ['open'], pageSize: 7, sort: '-occurredAt' } } })) })

  return (
    <div className="page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <>
            {summary.data && <span className="faint" style={{ fontSize: 13 }}>{t('updated', { time: f.time(summary.data.updatedAt) })}</span>}
            <Tooltip title={t('actions.refresh')}>
              <Button aria-label={t('actions.refresh')} icon={<RefreshCw size={15} />} loading={summary.isFetching} onClick={() => void Promise.all([summary.refetch(), devices.refetch(), leaks.refetch(), alarms.refetch()])} />
            </Tooltip>
          </>
        }
      />

      <Async query={summary} rows={6}>
        {(s) => {
          const online = s.devices.total ? ((s.devices.total - s.devices.byStatus.offline) / s.devices.total) * 100 : null
          return (
            <>
              <div className="dash__top">
                <Panel title={t('sensors.title')} extra={<span className="dash__total"><b className="num">{f.number(s.devices.total)}</b> {t('sensors.total')}</span>}>
                  <PipeBar
                    ariaLabel={t('sensors.aria')}
                    onSelect={(status) => void navigate(`/sensors?status=${status}`)}
                    segments={(['normal', 'sleep', 'offline', 'alarm'] as const).map((k) => ({ key: k, label: t(`enums:deviceStatus.${k}`), value: s.devices.byStatus[k], ...STATUS_META.deviceStatus[k] }))}
                  />
                </Panel>
                <Panel title={t('leaks.title')} extra={<span className="dash__total"><b className="num">{f.number(s.leaks.total)}</b> {t('leaks.total')}</span>}>
                  <PipeBar
                    ariaLabel={t('leaks.aria')}
                    onSelect={(status) => void navigate(`/leak-points?status=${status}`)}
                    segments={(['suspected', 'confirmed', 'repaired', 'dismissed'] as const).map((k) => ({ key: k, label: t(`enums:leakStatus.${k}`), value: s.leaks[k], ...STATUS_META.leakStatus[k] }))}
                  />
                </Panel>
              </div>

              <StatRow>
                <Stat label={t('stats.openAlarms')} value={f.number(s.alarms.open)} hint={t('stats.critical', { count: s.alarms.critical })} tone={s.alarms.critical ? 'alarm' : undefined} onClick={() => void navigate('/alarms?status=open')} />
                <Stat label={t('stats.workInProgress')} value={f.number(s.workOrders.inProgress)} hint={t('stats.waiting', { count: s.workOrders.open + s.workOrders.assigned })} onClick={() => void navigate('/work-orders')} />
                <Stat label={t('stats.overdue')} value={f.number(s.workOrders.overdue)} tone={s.workOrders.overdue ? 'alarm' : undefined} onClick={() => void navigate('/work-orders?overdue=true')} />
                <Stat label={t('stats.lowBattery')} value={f.number(s.devices.lowBattery)} tone={s.devices.lowBattery ? 'sleep' : undefined} />
                <Stat label={t('stats.weakSignal')} value={f.number(s.devices.weakSignal)} />
                <Stat label={t('stats.reporting')} value={f.percent(online, 1)} hint={t('stats.reportingHint')} />
              </StatRow>
            </>
          )
        }}
      </Async>

      <div className="dash__main">
        <Panel title={t('map.title')} flush extra={<Link to="/sensors">{t('map.openSensors')}</Link>} bodyStyle={{ height: 480 }}>
          <MapView
            devices={devices.data?.items}
            leaks={leaks.data?.items}
            legend={['devices', 'leaks']}
            fitKey={projectId ?? 'all'}
            selected={selected?.sel}
            onSelect={(sel, at) => setSelected(sel && (sel.type === 'device' || sel.type === 'leak') ? { sel, at } : null)}
            popup={
              selected
                ? {
                    at: selected.at,
                    content: selected.sel.type === 'device' ? <DevicePopup deviceId={selected.sel.id} onClose={() => setSelected(null)} /> : <LeakPopup leakPointId={selected.sel.id} onClose={() => setSelected(null)} />,
                  }
                : null
            }
            onPopupClose={() => setSelected(null)}
          />
        </Panel>

        <Panel title={t('attention.title')} flush extra={<Link to="/alarms?status=open">{t('attention.viewAll')}</Link>}>
          <Async query={alarms} rows={6}>
            {(page) =>
              page.items.length === 0 ? (
                <EmptyState title={t('attention.empty')} hint={t('attention.emptyHint')} />
              ) : (
                <ul className="dash__alarms">
                  {page.items.map((a) => {
                    const meta = STATUS_META.alarmSeverity[a.severity]
                    return (
                      <li key={a.id}>
                        <Link to={linkTo.alarm(a.id)} className="dash__alarm">
                          <Glyph shape={meta.glyph} tone={meta.tone} size={16} />
                          <span className="grow">
                            <span className="dash__alarm-title">{t(`enums:alarmType.${a.type}`)}</span>
                            <span className="dash__alarm-meta truncate">{[a.device?.name, a.location?.address].filter(Boolean).join(', ')}</span>
                          </span>
                          <span className="dash__alarm-time"><TimeAgo iso={a.occurredAt} /></span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )
            }
          </Async>
        </Panel>
      </div>

      <div className="dash__charts">
        <Panel title={t('trend.title')}>
          <Async query={summary} rows={5}>
            {(s) =>
              s.leakTrend.every((d) => d.suspected + d.confirmed + d.repaired === 0) ? (
                <EmptyState compact title={t('trend.empty')} />
              ) : (
                <EChart
                  height={230}
                  ariaLabel={t('trend.title')}
                  deps={[s.leakTrend, t]}
                  option={(p, font) => ({
                    ...chartBase(p, font),
                    xAxis: axis(p, { type: 'category', data: s.leakTrend.map((d) => f.dayMonth(d.date)), axisLabel: { color: p.textTertiary, fontSize: 11, interval: 4 } }),
                    yAxis: axis(p, { type: 'value', minInterval: 1 }),
                    series: [
                      { name: t('trend.detected'), type: 'bar', stack: 'a', barMaxWidth: 14, itemStyle: { color: p.sleep }, data: s.leakTrend.map((d) => d.suspected) },
                      { name: t('trend.confirmed'), type: 'bar', stack: 'a', barMaxWidth: 14, itemStyle: { color: p.alarm }, data: s.leakTrend.map((d) => d.confirmed) },
                      { name: t('trend.repaired'), type: 'bar', stack: 'a', barMaxWidth: 14, itemStyle: { color: p.ok, borderRadius: [2, 2, 0, 0] }, data: s.leakTrend.map((d) => d.repaired) },
                    ],
                  })}
                />
              )
            }
          </Async>
        </Panel>
        <Panel title={t('availability.title')}>
          <Async query={summary} rows={5}>
            {(s) => (
              <EChart
                height={230}
                ariaLabel={t('availability.title')}
                deps={[s.availabilityTrend, t]}
                option={(p, font) => ({
                  ...chartBase(p, font),
                  legend: { show: false },
                  grid: { left: 8, right: 12, top: 12, bottom: 4, containLabel: true },
                  xAxis: axis(p, { type: 'category', boundaryGap: false, data: s.availabilityTrend.map((d) => f.dayMonth(d.date)), axisLabel: { color: p.textTertiary, fontSize: 11, interval: 4 } }),
                  yAxis: axis(p, { type: 'value', min: (v: { min: number }) => Math.floor(Math.min(90, v.min - 2)), max: 100, axisLabel: { color: p.textTertiary, fontSize: 11, formatter: '{value}%' } }),
                  series: [{ name: t('availability.series'), type: 'line', smooth: 0.2, symbol: 'none', lineStyle: { width: 2, color: p.ink }, areaStyle: { color: p.ink, opacity: 0.06 }, data: s.availabilityTrend.map((d) => d.onlinePct) }],
                })}
              />
            )}
          </Async>
        </Panel>
      </div>
    </div>
  )
}
