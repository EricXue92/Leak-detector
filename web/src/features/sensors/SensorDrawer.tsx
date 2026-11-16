import { useMutation, useQuery } from '@tanstack/react-query'
import { App, Button, Drawer, Dropdown, Segmented, Tabs } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ChevronDown, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Alarm, CommandType, Device, Recording, TelemetryMetric } from '@/api/types'
import { linkTo } from '@/app/nav'
import { AudioPlayer } from '@/components/AudioPlayer'
import { DataTable, useTableState } from '@/components/DataTable'
import { axis, chartBase, EChart } from '@/components/EChart'
import { DescList, TimeAgo } from '@/components/Layout'
import { Battery, LeakScore, Signal } from '@/components/Meters'
import { Async, EmptyState } from '@/components/States'
import { StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'

const QUICK_COMMANDS: CommandType[] = ['request_upload', 'start_recording', 'sync_time', 'ping', 'reboot']
const METRICS: TelemetryMetric[] = ['noise_level_db', 'leak_score', 'battery_pct', 'signal_dbm']

function Overview({ d }: { d: Device }) {
  const { t } = useTranslation('sensors')
  const { label } = useEnum()
  const f = useFormat()
  return (
    <DescList
      columns={2}
      items={[
        { label: t('labels.serialNumber'), value: d.serialNumber },
        { label: t('labels.type'), value: label('deviceType', d.type) },
        { label: t('fields.lifecycle'), value: <StatusBadge group="deviceLifecycle" value={d.lifecycle} variant="plain" /> },
        { label: t('fields.openAlarms'), value: f.number(d.openAlarmCount) },
        { label: t('enums:telemetryMetric.leak_score'), value: <LeakScore value={d.leakScore} /> },
        { label: t('fields.noise'), value: d.noiseLevelDb == null ? '—' : `${f.number(d.noiseLevelDb, 1)} dB` },
        { label: t('labels.address'), value: d.location.address },
        { label: t('labels.coordinates'), value: f.coords(d.location.lat, d.location.lng) },
        { label: t('labels.zone'), value: d.zoneName },
        { label: t('fields.mountedOn'), value: label('installationPoint', d.installationPoint) },
        { label: t('labels.network'), value: label('networkType', d.network.type) },
        { label: t('fields.operator'), value: d.network.operator },
        { label: t('labels.signal'), value: <Signal dbm={d.network.signalDbm} /> },
        { label: t('fields.snr'), value: d.network.snrDb == null ? '—' : `${f.number(d.network.snrDb, 1)} dB` },
        { label: t('fields.imei'), value: d.network.imei },
        { label: t('fields.iccid'), value: d.network.iccid },
        { label: t('labels.battery'), value: <span className="row"><Battery pct={d.batteryPct} />{d.batteryVoltage != null && <span className="faint">{t('fields.voltage', { v: f.number(d.batteryVoltage, 2) })}</span>}</span> },
        { label: t('labels.firmware'), value: d.firmwareVersion },
        { label: t('fields.hardware'), value: d.hardwareVersion },
        { label: t('fields.config'), value: d.configInSync ? t('fields.configInSync') : t('fields.configPending') },
        { label: t('fields.installed'), value: f.date(d.installedAt) },
        { label: t('labels.lastSeen'), value: <TimeAgo iso={d.lastSeenAt} /> },
        { label: t('labels.lastUpload'), value: <TimeAgo iso={d.lastUploadAt} /> },
        { label: t('labels.notes'), value: d.notes },
      ]}
    />
  )
}

function Trends({ d }: { d: Device }) {
  const { t } = useTranslation('sensors')
  const f = useFormat()
  const [metric, setMetric] = useState<TelemetryMetric>('noise_level_db')
  const [days, setDays] = useState(30)
  const q = useQuery({
    queryKey: ['devices', d.id, 'telemetry', metric, days],
    queryFn: () => {
      const to = new Date()
      const from = new Date(to.getTime() - days * 86_400_000)
      return unwrap(api.GET('/devices/{deviceId}/telemetry', { params: { path: { deviceId: d.id }, query: { metric, from: from.toISOString(), to: to.toISOString(), interval: 'day' } } }))
    },
  })
  return (
    <div className="stack">
      <div className="row row--between row--wrap">
        <Segmented value={metric} onChange={(v) => setMetric(v as TelemetryMetric)} options={METRICS.map((m) => ({ value: m, label: t(`enums:telemetryMetric.${m}`) }))} />
        <Segmented value={days} onChange={(v) => setDays(v as number)} options={[7, 30, 90].map((n) => ({ value: n, label: t('trends.last', { count: n }) }))} />
      </div>
      <Async query={q} rows={6}>
        {(s) =>
          s.points.every((p) => p.v == null) ? (
            <EmptyState compact title={t('trends.empty')} />
          ) : (
            <EChart
              height={280}
              ariaLabel={t(`enums:telemetryMetric.${metric}`)}
              deps={[s, t]}
              option={(p, font) => ({
                ...chartBase(p, font),
                legend: { show: false },
                grid: { left: 8, right: 16, top: 16, bottom: 4, containLabel: true },
                xAxis: axis(p, { type: 'category', boundaryGap: false, data: s.points.map((x) => f.dayMonth(x.t)) }),
                yAxis: axis(p, { type: 'value', scale: metric === 'signal_dbm', name: s.unit, max: metric === 'leak_score' || metric === 'battery_pct' ? 100 : undefined }),
                series: [
                  {
                    name: t(`enums:telemetryMetric.${metric}`),
                    type: 'line',
                    symbol: 'circle',
                    symbolSize: 4,
                    showSymbol: s.points.length <= 31,
                    connectNulls: false,
                    lineStyle: { width: 2, color: p.ink },
                    itemStyle: { color: p.ink },
                    data: s.points.map((x) => x.v),
                    // The night-noise alarm threshold, for context.
                    markLine: metric === 'noise_level_db' ? { silent: true, symbol: 'none', lineStyle: { color: p.alarm, type: 'dashed' }, label: { formatter: t('trends.threshold'), color: p.alarmText, position: 'insideEndTop' }, data: [{ yAxis: 35 }] } : undefined,
                  },
                ],
              })}
            />
          )
        }
      </Async>
    </div>
  )
}

function Recordings({ d }: { d: Device }) {
  const { t } = useTranslation('sensors')
  const f = useFormat()
  const table = useTableState({ pageSize: 7 })
  const [current, setCurrent] = useState<Recording | null>(null)
  const q = useQuery({ queryKey: ['devices', d.id, 'recordings', table.params], queryFn: () => unwrap(api.GET('/devices/{deviceId}/recordings', { params: { path: { deviceId: d.id }, query: table.params } })) })
  const columns: ColumnsType<Recording> = [
    { title: t('recordings.recorded'), dataIndex: 'recordedAt', render: (v: string) => f.dateTime(v) },
    { title: t('recordings.noise'), dataIndex: 'noiseLevelDb', render: (v: number | null) => (v == null ? '—' : <span style={{ color: v >= 35 ? 'var(--c-alarm-text)' : undefined }}>{f.number(v, 1)} dB</span>) },
    { title: t('recordings.peak'), dataIndex: 'peakFrequencyHz', render: (v: number | null) => (v == null ? '—' : `${f.number(v)} Hz`) },
    { title: t('recordings.duration'), dataIndex: 'durationSec', render: (v: number) => f.duration(v) },
  ]
  return (
    <div className="stack">
      <div className="panel" style={{ padding: 12, background: 'var(--c-surface-subtle)' }}>
        {current ? (
          <div className="stack" style={{ gap: 8 }}>
            <span className="muted" style={{ fontSize: 13 }}>{t('recordings.playing', { time: f.dateTime(current.recordedAt) })}</span>
            <AudioPlayer key={current.id} url={current.url} fileName={`${d.name}_${current.recordedAt.slice(0, 10)}.wav`} tone={(current.noiseLevelDb ?? 0) >= 35 ? 'alarm' : 'normal'} />
          </div>
        ) : (
          <span className="muted">{t('recordings.pick')}</span>
        )}
      </div>
      <DataTable<Recording> rowKey="id" size="small" columns={columns} query={q} table={table} onRowClick={setCurrent} emptyTitle={t('recordings.empty')} rowClassName={(r) => (r.id === current?.id ? 'ant-table-row-selected' : '')} />
    </div>
  )
}

function DeviceAlarms({ d }: { d: Device }) {
  const { t } = useTranslation('sensors')
  const table = useTableState({ pageSize: 8 })
  const q = useQuery({ queryKey: ['alarms', 'device', d.id, table.params], queryFn: () => unwrap(api.GET('/alarms', { params: { query: { deviceId: d.id, ...table.params } } })) })
  const columns: ColumnsType<Alarm> = [
    { title: t('labels.severity'), dataIndex: 'severity', render: (v: string) => <StatusBadge group="alarmSeverity" value={v} variant="plain" /> },
    { title: t('labels.type'), dataIndex: 'type', render: (v: string, a) => <Link to={linkTo.alarm(a.id)}>{t(`enums:alarmType.${v}`)}</Link> },
    { title: t('labels.status'), dataIndex: 'status', render: (v: string) => <StatusBadge group="alarmStatus" value={v} /> },
    { title: t('labels.time'), dataIndex: 'occurredAt', render: (v: string) => <TimeAgo iso={v} /> },
  ]
  return <DataTable<Alarm> rowKey="id" size="small" columns={columns} query={q} table={table} emptyTitle={t('alarmsEmpty')} />
}

/** Detail drawer for one sensor. Opens when `deviceId` is set. */
export function SensorDrawer({ deviceId, onClose }: { deviceId: string | null; onClose: () => void }) {
  const { t } = useTranslation('sensors')
  const { message } = App.useApp()
  const canCommand = useCan('devices.command')
  const canManage = useCan('devices.write')
  const q = useQuery({ queryKey: ['devices', deviceId], queryFn: () => unwrap(api.GET('/devices/{deviceId}', { params: { path: { deviceId: deviceId! } } })), enabled: !!deviceId })
  const send = useMutation({
    mutationFn: (type: CommandType) => unwrap(api.POST('/commands', { body: { deviceIds: [deviceId!], type } })),
    onSuccess: () => void message.success(t('drawer.commandQueued')),
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const d = q.data

  return (
    <Drawer
      open={!!deviceId}
      onClose={onClose}
      size={760}
      mask={false}
      destroyOnHidden
      title={d ? <span className="row" style={{ gap: 10 }}>{d.name}<StatusBadge group="deviceStatus" value={d.status} /></span> : ' '}
      extra={
        d && (
          <span className="row">
            {canCommand && (
              <Dropdown trigger={['click']} menu={{ items: QUICK_COMMANDS.map((c) => ({ key: c, label: t(`enums:commandType.${c}`) })), onClick: ({ key }) => send.mutate(key as CommandType) }}>
                <Button loading={send.isPending}>
                  {t('drawer.commands')} <ChevronDown size={14} />
                </Button>
              </Dropdown>
            )}
            {canManage && (
              <Link to={linkTo.deviceAdmin(d.id)}>
                <Button icon={<Settings2 size={15} />}>{t('drawer.manage')}</Button>
              </Link>
            )}
          </span>
        )
      }
    >
      {deviceId && (
        <Async query={q} rows={10}>
          {(device) => (
            <Tabs
              destroyOnHidden
              items={[
                { key: 'overview', label: t('drawer.overview'), children: <Overview d={device} /> },
                { key: 'trends', label: t('drawer.trends'), children: <Trends d={device} /> },
                { key: 'recordings', label: t('drawer.recordings'), children: <Recordings key={device.id} d={device} /> },
                { key: 'alarms', label: `${t('drawer.alarms')}${device.openAlarmCount ? ` (${device.openAlarmCount})` : ''}`, children: <DeviceAlarms d={device} /> },
              ]}
            />
          )}
        </Async>
      )}
    </Drawer>
  )
}
