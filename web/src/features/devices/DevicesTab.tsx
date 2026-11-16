import { useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download, Plus, Rocket, Search, Send, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Device, DeviceLifecycle, DeviceStatus, DeviceType, NetworkType } from '@/api/types'
import { DataTable, useConfirmDelete, useTableState } from '@/components/DataTable'
import { Stat, StatRow, TimeAgo } from '@/components/Layout'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useCan, useSession } from '@/stores/session'
import { AddDeviceModal } from './AddDeviceModal'
import { RolloutModal } from './FirmwareModals'
import { ImportModal } from './ImportModal'
import { useDeviceRefs } from './hooks'
import { CommandModal, ConfigSync } from './shared'

export function DevicesTab({ openId, onOpen }: { openId: string | null; onOpen: (id: string) => void }) {
  const { t } = useTranslation('devices')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const qc = useQueryClient()
  const canWrite = useCan('devices.write')
  const canCommand = useCan('devices.command')
  const canFirmware = useCan('devices.firmware')
  const confirmDelete = useConfirmDelete()
  const projectId = useSession((s) => s.projectId)
  const table = useTableState({ pageSize: 20, sort: 'name' })

  const [lifecycles, setLifecycles] = useState<DeviceLifecycle[]>([])
  const [types, setTypes] = useState<DeviceType[]>([])
  const [statuses, setStatuses] = useState<DeviceStatus[]>([])
  const [networkType, setNetworkType] = useState<NetworkType>()
  const [zoneId, setZoneId] = useState<string>()
  const [term, setTerm] = useState('')
  const [selected, setSelected] = useState<Device[]>([])
  const [addOpen, setAddOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [firmwareOpen, setFirmwareOpen] = useState(false)

  const filters = { lifecycle: lifecycles, type: types, status: statuses, networkType, zoneId, q: term || undefined }
  const filtered = lifecycles.length > 0 || types.length > 0 || statuses.length > 0 || !!networkType || !!zoneId || !!term
  const { zones } = useDeviceRefs(projectId ?? undefined)

  const stats = useQuery({ queryKey: ['devices', 'stats'], queryFn: () => unwrap(api.GET('/devices/stats', { params: { query: {} } })) })
  const list = useQuery({
    queryKey: ['devices', 'admin-list', filters, table.params],
    queryFn: () => unwrap(api.GET('/devices', { params: { query: { ...filters, ...table.params } } })),
    placeholderData: (prev) => prev,
  })
  const s = stats.data
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    table.resetPage()
    set(v)
  }

  const exportSelected = () =>
    downloadCsv(`${t('exportFile')}.csv`, selected, [
      { header: t('labels.name'), value: (d) => d.name },
      { header: t('labels.serialNumber'), value: (d) => d.serialNumber },
      { header: t('labels.type'), value: (d) => label('deviceType', d.type) },
      { header: t('columns.lifecycle'), value: (d) => label('deviceLifecycle', d.lifecycle) },
      { header: t('columns.status'), value: (d) => label('deviceStatus', d.status) },
      { header: t('labels.project'), value: (d) => d.projectName },
      { header: t('labels.zone'), value: (d) => d.zoneName },
      { header: t('columns.firmware'), value: (d) => d.firmwareVersion },
      { header: t('columns.network'), value: (d) => label('networkType', d.network.type) },
      { header: t('form.imei'), value: (d) => d.network.imei },
      { header: t('form.iccid'), value: (d) => d.network.iccid },
      { header: t('columns.lastSeen'), value: (d) => d.lastSeenAt },
    ])

  const removeSelected = () =>
    confirmDelete(t('bulk.removeName', { count: selected.length }), async () => {
      const results = await Promise.allSettled(selected.map((d) => unwrap(api.DELETE('/devices/{deviceId}', { params: { path: { deviceId: d.id } } }))))
      const failed = results.filter((r) => r.status === 'rejected').length
      void qc.invalidateQueries({ queryKey: ['devices'] })
      setSelected([])
      if (failed) void message.warning(t('bulk.removedPartial', { done: results.length - failed, failed }))
      else void message.success(t('bulk.removed', { count: results.length }))
    })

  const columns: ColumnsType<Device> = [
    { title: t('labels.name'), dataIndex: 'name', sorter: true, defaultSortOrder: 'ascend', render: (v: string) => <span className="dev-cell-name">{v}</span> },
    { title: t('labels.serialNumber'), dataIndex: 'serialNumber', sorter: true },
    { title: t('labels.type'), dataIndex: 'type', render: (v: string) => label('deviceType', v) },
    { title: t('columns.lifecycle'), dataIndex: 'lifecycle', sorter: true, render: (v: string) => <StatusBadge group="deviceLifecycle" value={v} /> },
    { title: t('columns.status'), dataIndex: 'status', sorter: true, render: (v: string) => <StatusBadge group="deviceStatus" value={v} variant="plain" /> },
    { title: t('labels.project'), dataIndex: 'projectName' },
    { title: t('labels.zone'), dataIndex: 'zoneName', render: (v: string | null) => v ?? '—' },
    { title: t('columns.firmware'), dataIndex: 'firmwareVersion', sorter: true },
    { title: t('columns.network'), dataIndex: ['network', 'type'], render: (v: string) => label('networkType', v) },
    { title: t('columns.lastSeen'), dataIndex: 'lastSeenAt', sorter: true, render: (v: string | null) => <TimeAgo iso={v} /> },
    { title: t('columns.config'), dataIndex: 'configInSync', render: (v: boolean) => <ConfigSync inSync={v} /> },
  ]

  return (
    <div className="stack">
      <StatRow>
        <Stat label={t('stats.total')} value={f.number(s?.total)} />
        <Stat label={t('stats.active')} value={f.number(s?.byLifecycle.active)} />
        <Stat label={t('stats.maintenance')} value={f.number(s?.byLifecycle.maintenance)} tone="sleep" />
        <Stat label={t('stats.inStock')} value={f.number(s?.byLifecycle.in_stock)} />
        <Stat label={t('stats.lowBattery')} value={f.number(s?.lowBattery)} tone="alarm" />
      </StatRow>

      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 200 }} placeholder={t('filters.lifecycle')} aria-label={t('filters.lifecycle')} value={lifecycles} options={options('deviceLifecycle', ENUM_VALUES.deviceLifecycle)} onChange={change(setLifecycles)} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 200 }} placeholder={t('filters.type')} aria-label={t('filters.type')} value={types} options={options('deviceType', ENUM_VALUES.deviceType)} onChange={change(setTypes)} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 170 }} placeholder={t('filters.status')} aria-label={t('filters.status')} value={statuses} options={options('deviceStatus', ENUM_VALUES.deviceStatus)} onChange={change(setStatuses)} />
        <Select allowClear style={{ width: 160 }} placeholder={t('filters.network')} aria-label={t('filters.network')} value={networkType} options={options('networkType', ENUM_VALUES.networkType)} onChange={change(setNetworkType)} />
        <Select allowClear showSearch optionFilterProp="label" style={{ width: 170 }} placeholder={t('filters.zone')} aria-label={t('filters.zone')} value={zoneId} options={zones} onChange={change(setZoneId)} />
        <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => change(setTerm)(e.target.value)} />
        <span className="grow" />
        {canWrite && <Button icon={<Upload size={15} />} onClick={() => setImportOpen(true)}>{t('import.action')}</Button>}
        {canWrite && <Button type="primary" icon={<Plus size={15} />} onClick={() => setAddOpen(true)}>{t('add.action')}</Button>}
      </div>

      {selected.length > 0 && (
        <div className="dev-bulk" role="region" aria-label={t('bulk.region')}>
          <strong>{t('messages.selectedCount', { count: selected.length })}</strong>
          {canCommand && <Button icon={<Send size={15} />} onClick={() => setCommandOpen(true)}>{t('bulk.sendCommand')}</Button>}
          {canFirmware && <Button icon={<Rocket size={15} />} onClick={() => setFirmwareOpen(true)}>{t('bulk.updateFirmware')}</Button>}
          <Button icon={<Download size={15} />} onClick={exportSelected}>{t('bulk.exportSelected')}</Button>
          {canWrite && <Button danger icon={<Trash2 size={15} />} onClick={removeSelected}>{t('bulk.remove')}</Button>}
          <span className="grow" />
          <Button type="link" onClick={() => setSelected([])}>{t('bulk.clear')}</Button>
        </div>
      )}

      <div className="panel">
        <DataTable<Device>
          rowKey="id"
          columns={columns}
          query={list}
          table={table}
          filtered={filtered}
          emptyTitle={t('empty')}
          emptyHint={t('emptyHint')}
          onRowClick={(d) => onOpen(d.id)}
          rowClassName={(d) => (d.id === openId ? 'ant-table-row-selected' : '')}
          rowSelection={{ selectedRowKeys: selected.map((d) => d.id), preserveSelectedRowKeys: true, onChange: (_, rows) => setSelected(rows) }}
        />
      </div>

      <AddDeviceModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={onOpen} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
      <CommandModal deviceIds={selected.map((d) => d.id)} open={commandOpen} onClose={() => setCommandOpen(false)} />
      <RolloutModal open={firmwareOpen} onClose={() => setFirmwareOpen(false)} presetDevices={selected} />
    </div>
  )
}
