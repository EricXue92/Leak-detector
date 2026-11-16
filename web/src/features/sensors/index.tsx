import { useQuery } from '@tanstack/react-query'
import { App, Button, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Device, DeviceStatus, DeviceType, GeoPoint } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { PageHeader, Panel, TimeAgo } from '@/components/Layout'
import { MapView } from '@/components/MapView'
import { DevicePopup } from '@/components/MapView/popups'
import { Battery, LeakScore, Signal } from '@/components/Meters'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useSession } from '@/stores/session'
import { SensorDrawer } from './SensorDrawer'
import './sensors.css'

/**
 * Sensors: map and list of the same filtered set, side by side.
 * URL parameters: `status` (pre-filter, repeatable) and `id` (open the detail drawer).
 */
export default function Sensors() {
  const { t } = useTranslation('sensors')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const projectId = useSession((s) => s.projectId)
  const [params, setParams] = useSearchParams()
  const table = useTableState({ pageSize: 20, sort: 'name' })

  const [types, setTypes] = useState<DeviceType[]>([])
  const [zoneId, setZoneId] = useState<string>()
  const [term, setTerm] = useState('')
  const statuses = params.getAll('status') as DeviceStatus[]
  const openId = params.get('id')
  const [popup, setPopup] = useState<{ id: string; at: GeoPoint } | null>(null)
  const [focus, setFocus] = useState<GeoPoint | null>(null)

  const setParam = (next: Record<string, string | string[] | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      p.delete(k)
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x))
      else if (v) p.set(k, v)
    }
    setParams(p, { replace: true })
  }

  const filters = { status: statuses, type: types, zoneId, q: term || undefined }
  const filtered = statuses.length > 0 || types.length > 0 || !!zoneId || !!term

  // The table pages through the result; the map shows every sensor matching the filters.
  const list = useQuery({ queryKey: ['devices', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/devices', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })
  const map = useQuery({ queryKey: ['devices', 'map', filters], queryFn: () => unwrap(api.GET('/devices/map', { params: { query: { status: statuses, type: types, zoneId } } })) })
  const zones = useQuery({ queryKey: ['zones', 'options'], queryFn: () => unwrap(api.GET('/zones', { params: { query: { pageSize: 200 } } })), staleTime: 300_000 })

  // The map endpoint has no text search, so narrow its points to the searched names here.
  const mapItems = useMemo(() => {
    const items = map.data?.items ?? []
    const q = term.trim().toLowerCase()
    return q ? items.filter((d) => d.name.toLowerCase().includes(q) || d.serialNumber.toLowerCase().includes(q)) : items
  }, [map.data, term])

  const open = (d: Pick<Device, 'id'> & { location: GeoPoint }) => {
    setFocus({ lat: d.location.lat, lng: d.location.lng })
    setPopup(null)
    setParam({ id: d.id })
  }

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/devices', { params: { query: { ...filters, pageSize: 1000, sort: 'name' } } }))
      downloadCsv(`${t('exportFile')}.csv`, all.items, [
        { header: t('labels.name'), value: (d) => d.name },
        { header: t('labels.serialNumber'), value: (d) => d.serialNumber },
        { header: t('labels.type'), value: (d) => label('deviceType', d.type) },
        { header: t('labels.status'), value: (d) => label('deviceStatus', d.status) },
        { header: t('labels.zone'), value: (d) => d.zoneName },
        { header: t('labels.address'), value: (d) => d.location.address },
        { header: t('labels.latitude'), value: (d) => d.location.lat },
        { header: t('labels.longitude'), value: (d) => d.location.lng },
        { header: t('columns.leakScore'), value: (d) => d.leakScore },
        { header: `${t('labels.signal')} (dBm)`, value: (d) => d.network.signalDbm },
        { header: `${t('labels.battery')} (%)`, value: (d) => d.batteryPct },
        { header: t('labels.lastUpload'), value: (d) => d.lastUploadAt },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<Device> = [
    {
      title: t('columns.sensor'),
      dataIndex: 'name',
      sorter: true,
      defaultSortOrder: 'ascend',
      render: (_, d) => (
        <div className="sensor-cell">
          <div className="grow">
            <div className="sensor-cell__name">{d.name}</div>
            <div className="sensor-cell__sub truncate">{label('deviceType', d.type)}</div>
          </div>
        </div>
      ),
    },
    { title: t('labels.status'), dataIndex: 'status', sorter: true, render: (_, d) => <StatusBadge group="deviceStatus" value={d.status} /> },
    { title: t('columns.leakScore'), dataIndex: 'leakScore', sorter: true, render: (v: number | null) => <LeakScore value={v} /> },
    { title: t('labels.signal'), dataIndex: ['network', 'signalDbm'], sorter: true, render: (v: number | null) => <Signal dbm={v} /> },
    { title: t('labels.battery'), dataIndex: 'batteryPct', sorter: true, render: (v: number | null) => <Battery pct={v} /> },
    { title: t('columns.lastUpload'), dataIndex: 'lastUploadAt', sorter: true, render: (v: string | null) => <TimeAgo iso={v} /> },
  ]

  return (
    <div className="page page--fill">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>
            {t('actions.export')}
          </Button>
        }
      />

      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 200 }} placeholder={t('filters.status')} aria-label={t('filters.status')} value={statuses} options={options('deviceStatus', ENUM_VALUES.deviceStatus)} onChange={(v) => { table.resetPage(); setParam({ status: v }) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 210 }} placeholder={t('filters.type')} aria-label={t('filters.type')} value={types} options={options('deviceType', ENUM_VALUES.deviceType)} onChange={(v) => { table.resetPage(); setTypes(v) }} />
        <Select allowClear style={{ width: 190 }} placeholder={t('filters.zone')} aria-label={t('filters.zone')} value={zoneId} options={(zones.data?.items ?? []).map((z) => ({ value: z.id, label: z.name }))} onChange={(v) => { table.resetPage(); setZoneId(v) }} />
        <Input allowClear style={{ width: 300 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('count', { count: list.data?.total ?? 0, formatted: f.number(list.data?.total ?? 0) })}</span>
      </div>

      <div className="sensors__body">
        <Panel flush className="sensors__map">
          <MapView
            devices={mapItems}
            fitKey={`${projectId}|${zoneId ?? ''}`}
            focus={focus}
            selected={openId ? { type: 'device', id: openId } : popup ? { type: 'device', id: popup.id } : null}
            onSelect={(sel, at) => setPopup(sel?.type === 'device' ? { id: sel.id, at } : null)}
            popup={popup ? { at: popup.at, content: <DevicePopup deviceId={popup.id} onClose={() => setPopup(null)} onOpen={(id) => open({ id, location: popup.at })} /> } : null}
            onPopupClose={() => setPopup(null)}
          />
        </Panel>
        <Panel flush className="sensors__list">
          <DataTable<Device>
            rowKey="id"
            columns={columns}
            query={list}
            table={table}
            filtered={filtered}
            emptyTitle={t('empty')}
            emptyHint={t('emptyHint')}
            onRowClick={open}
            rowClassName={(d) => (d.id === openId ? 'ant-table-row-selected' : '')}
            sticky
          />
        </Panel>
      </div>

      <SensorDrawer deviceId={openId} onClose={() => setParam({ id: null })} />
    </div>
  )
}
