import { useQuery } from '@tanstack/react-query'
import { Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { AssetStatus, AssetType, NetworkAsset, Pipe, PipeMaterial, PipeStatus, Zone, ZoneType } from '@/api/types'
import { linkTo } from '@/app/nav'
import { DataTable, useTableState } from '@/components/DataTable'
import { EnumTag, ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useZoneOptions } from './hooks'

export type ExportFn = () => Promise<void>

interface TabProps {
  onOpen: (id: string) => void
  selectedId: string | null
  registerExport: (fn: ExportFn) => void
}

const alarmText = (n: number) => <span className="num" style={{ color: n > 0 ? 'var(--c-alarm-text)' : undefined }}>{n}</span>

export function ZonesTab({ onOpen, selectedId, registerExport }: TabProps) {
  const { t } = useTranslation('network')
  const { label, options } = useEnum()
  const f = useFormat()
  const table = useTableState({ pageSize: 20, sort: 'name' })
  const [types, setTypes] = useState<ZoneType[]>([])
  const [term, setTerm] = useState('')
  const filters = { type: types, q: term || undefined }
  const q = useQuery({ queryKey: ['zones', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/zones', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })

  useEffect(() => {
    registerExport(async () => {
      const all = await unwrap(api.GET('/zones', { params: { query: { ...filters, pageSize: 1000, sort: 'name' } } }))
      downloadCsv(`${t('exportFile.zones')}.csv`, all.items, [
        { header: t('columns.name'), value: (z) => z.name },
        { header: t('columns.code'), value: (z) => z.code },
        { header: t('columns.type'), value: (z) => label('zoneType', z.type) },
        { header: t('columns.area'), value: (z) => z.areaKm2 },
        { header: t('columns.pipeLength'), value: (z) => z.pipeLengthKm },
        { header: t('columns.connections'), value: (z) => z.connectionCount },
        { header: t('columns.sensors'), value: (z) => z.deviceCount },
        { header: t('columns.openLeaks'), value: (z) => z.openLeakCount },
        { header: t('columns.openAlarms'), value: (z) => z.openAlarmCount },
      ])
    })
  })

  const columns: ColumnsType<Zone> = [
    { title: t('columns.name'), dataIndex: 'name', sorter: true, defaultSortOrder: 'ascend', render: (v: string) => <span style={{ fontWeight: 500 }}>{v}</span> },
    { title: t('columns.code'), dataIndex: 'code', sorter: true },
    { title: t('columns.type'), dataIndex: 'type', sorter: true, render: (v: string) => <EnumTag group="zoneType" value={v} /> },
    { title: t('columns.area'), dataIndex: 'areaKm2', sorter: true, align: 'right', render: (v: number) => <span className="num">{f.number(v, 2)}</span> },
    { title: t('columns.pipeLength'), dataIndex: 'pipeLengthKm', sorter: true, align: 'right', render: (v: number) => <span className="num">{f.number(v, 2)}</span> },
    { title: t('columns.connections'), dataIndex: 'connectionCount', sorter: true, align: 'right', render: (v: number | null) => <span className="num">{f.number(v)}</span> },
    { title: t('columns.sensors'), dataIndex: 'deviceCount', sorter: true, align: 'right', render: (v: number) => <span className="num">{v}</span> },
    { title: t('columns.openLeaks'), dataIndex: 'openLeakCount', sorter: true, align: 'right', render: alarmText },
    { title: t('columns.openAlarms'), dataIndex: 'openAlarmCount', sorter: true, align: 'right', render: alarmText },
  ]

  return (
    <>
      <div className="toolbar network__filters">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 190 }} placeholder={t('filters.type')} aria-label={t('filters.type')} value={types} options={options('zoneType', ENUM_VALUES.zoneType)} onChange={(v) => { table.resetPage(); setTypes(v) }} />
        <Input allowClear style={{ width: 240 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.searchZones')} aria-label={t('filters.searchZones')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('count.zones', { count: q.data?.total ?? 0 })}</span>
      </div>
      <DataTable<Zone> rowKey="id" size="small" columns={columns} query={q} table={table} filtered={types.length > 0 || !!term} emptyTitle={t('empty.zones')} emptyHint={t('empty.zonesHint')} onRowClick={(z) => onOpen(z.id)} rowClassName={(z) => (z.id === selectedId ? 'ant-table-row-selected' : '')} sticky />
    </>
  )
}

export function PipesTab({ onOpen, selectedId, registerExport }: TabProps) {
  const { t } = useTranslation('network')
  const { label, options } = useEnum()
  const f = useFormat()
  const zoneOptions = useZoneOptions()
  const table = useTableState({ pageSize: 20, sort: 'code' })
  const [materials, setMaterials] = useState<PipeMaterial[]>([])
  const [statuses, setStatuses] = useState<PipeStatus[]>([])
  const [zoneId, setZoneId] = useState<string>()
  const [term, setTerm] = useState('')
  const filters = { material: materials, status: statuses, zoneId, q: term || undefined }
  const q = useQuery({ queryKey: ['pipes', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/pipes', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })

  useEffect(() => {
    registerExport(async () => {
      const all = await unwrap(api.GET('/pipes', { params: { query: { ...filters, pageSize: 1000, sort: 'code' } } }))
      downloadCsv(`${t('exportFile.pipes')}.csv`, all.items, [
        { header: t('columns.code'), value: (p) => p.code },
        { header: t('columns.material'), value: (p) => label('pipeMaterial', p.material) },
        { header: `${t('columns.diameter')} (mm)`, value: (p) => p.diameterMm },
        { header: `${t('columns.length')} (m)`, value: (p) => p.lengthM },
        { header: t('columns.installedYear'), value: (p) => p.installedYear },
        { header: t('columns.zone'), value: (p) => p.zoneName },
        { header: t('columns.status'), value: (p) => label('pipeStatus', p.status) },
        { header: t('columns.leakCount'), value: (p) => p.leakCount },
        { header: `${t('fields.velocity')} (m/s)`, value: (p) => p.velocityMps },
      ])
    })
  })

  const columns: ColumnsType<Pipe> = [
    { title: t('columns.code'), dataIndex: 'code', sorter: true, defaultSortOrder: 'ascend', render: (v: string) => <span style={{ fontWeight: 500 }}>{v}</span> },
    { title: t('columns.material'), dataIndex: 'material', sorter: true, render: (v: string) => <EnumTag group="pipeMaterial" value={v} /> },
    { title: `${t('columns.diameter')} (mm)`, dataIndex: 'diameterMm', sorter: true, align: 'right', render: (v: number) => <span className="num">{v}</span> },
    { title: `${t('columns.length')} (m)`, dataIndex: 'lengthM', sorter: true, align: 'right', render: (v: number) => <span className="num">{f.number(v, 1)}</span> },
    { title: t('columns.installedYear'), dataIndex: 'installedYear', sorter: true, align: 'right', render: (v: number | null) => <span className="num">{v ?? '—'}</span> },
    { title: t('columns.zone'), dataIndex: 'zoneName', sorter: true, render: (v: string | null) => v ?? <span className="faint">—</span> },
    { title: t('columns.status'), dataIndex: 'status', sorter: true, render: (v: string) => <StatusBadge group="pipeStatus" value={v} variant="plain" /> },
    { title: t('columns.leakCount'), dataIndex: 'leakCount', sorter: true, align: 'right', render: (v: number) => <span className="num">{v}</span> },
  ]

  return (
    <>
      <div className="toolbar network__filters">
        <Select allowClear showSearch optionFilterProp="label" style={{ width: 170 }} placeholder={t('filters.zone')} aria-label={t('filters.zone')} value={zoneId} options={zoneOptions} onChange={(v) => { table.resetPage(); setZoneId(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 180 }} placeholder={t('filters.material')} aria-label={t('filters.material')} value={materials} options={options('pipeMaterial', ENUM_VALUES.pipeMaterial)} onChange={(v) => { table.resetPage(); setMaterials(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 160 }} placeholder={t('filters.status')} aria-label={t('filters.status')} value={statuses} options={options('pipeStatus', ENUM_VALUES.pipeStatus)} onChange={(v) => { table.resetPage(); setStatuses(v) }} />
        <Input allowClear style={{ width: 200 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.searchPipes')} aria-label={t('filters.searchPipes')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('count.pipes', { count: q.data?.total ?? 0 })}</span>
      </div>
      <DataTable<Pipe> rowKey="id" size="small" columns={columns} query={q} table={table} filtered={materials.length > 0 || statuses.length > 0 || !!zoneId || !!term} emptyTitle={t('empty.pipes')} emptyHint={t('empty.pipesHint')} onRowClick={(p) => onOpen(p.id)} rowClassName={(p) => (p.id === selectedId ? 'ant-table-row-selected' : '')} sticky />
    </>
  )
}

export function AssetsTab({ onOpen, selectedId, registerExport }: TabProps) {
  const { t } = useTranslation('network')
  const { label, options } = useEnum()
  const zoneOptions = useZoneOptions()
  const table = useTableState({ pageSize: 20, sort: 'code' })
  const [types, setTypes] = useState<AssetType[]>([])
  const [statuses, setStatuses] = useState<AssetStatus[]>([])
  const [zoneId, setZoneId] = useState<string>()
  const [term, setTerm] = useState('')
  const filters = { type: types, status: statuses, zoneId, q: term || undefined }
  const q = useQuery({ queryKey: ['assets', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/assets', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })

  useEffect(() => {
    registerExport(async () => {
      const all = await unwrap(api.GET('/assets', { params: { query: { ...filters, pageSize: 1000, sort: 'code' } } }))
      downloadCsv(`${t('exportFile.assets')}.csv`, all.items, [
        { header: t('columns.code'), value: (a) => a.code },
        { header: t('columns.type'), value: (a) => label('assetType', a.type) },
        { header: t('columns.address'), value: (a) => a.location.address },
        { header: t('columns.zone'), value: (a) => a.zoneName },
        { header: t('columns.status'), value: (a) => label('assetStatus', a.status) },
        { header: t('columns.sensor'), value: (a) => a.device?.name },
        { header: t('fields.latitude'), value: (a) => a.location.lat },
        { header: t('fields.longitude'), value: (a) => a.location.lng },
      ])
    })
  })

  const columns: ColumnsType<NetworkAsset> = [
    { title: t('columns.code'), dataIndex: 'code', sorter: true, defaultSortOrder: 'ascend', render: (v: string) => <span style={{ fontWeight: 500 }}>{v}</span> },
    { title: t('columns.type'), dataIndex: 'type', sorter: true, render: (v: string) => <EnumTag group="assetType" value={v} /> },
    { title: t('columns.address'), dataIndex: ['location', 'address'], render: (v: string | null) => v ?? <span className="faint">—</span> },
    { title: t('columns.zone'), dataIndex: 'zoneName', sorter: true, render: (v: string | null) => v ?? <span className="faint">—</span> },
    { title: t('columns.status'), dataIndex: 'status', sorter: true, render: (v: string) => <StatusBadge group="assetStatus" value={v} variant="plain" /> },
    { title: t('columns.sensor'), dataIndex: ['device', 'name'], render: (_, a) => (a.device ? <Link to={linkTo.device(a.device.id)} onClick={(e) => e.stopPropagation()}>{a.device.name}</Link> : <span className="faint">—</span>) },
  ]

  return (
    <>
      <div className="toolbar network__filters">
        <Select allowClear showSearch optionFilterProp="label" style={{ width: 170 }} placeholder={t('filters.zone')} aria-label={t('filters.zone')} value={zoneId} options={zoneOptions} onChange={(v) => { table.resetPage(); setZoneId(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 170 }} placeholder={t('filters.assetType')} aria-label={t('filters.assetType')} value={types} options={options('assetType', ENUM_VALUES.assetType)} onChange={(v) => { table.resetPage(); setTypes(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 160 }} placeholder={t('filters.status')} aria-label={t('filters.status')} value={statuses} options={options('assetStatus', ENUM_VALUES.assetStatus)} onChange={(v) => { table.resetPage(); setStatuses(v) }} />
        <Input allowClear style={{ width: 200 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.searchAssets')} aria-label={t('filters.searchAssets')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('count.assets', { count: q.data?.total ?? 0 })}</span>
      </div>
      <DataTable<NetworkAsset> rowKey="id" size="small" columns={columns} query={q} table={table} filtered={types.length > 0 || statuses.length > 0 || !!zoneId || !!term} emptyTitle={t('empty.assets')} emptyHint={t('empty.assetsHint')} onRowClick={(a) => onOpen(a.id)} rowClassName={(a) => (a.id === selectedId ? 'ant-table-row-selected' : '')} sticky />
    </>
  )
}
