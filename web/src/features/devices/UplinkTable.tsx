import { useQuery } from '@tanstack/react-query'
import { App, Button, DatePicker, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { UplinkKind, UplinkMessage } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { Signal } from '@/components/Meters'
import { Panel } from '@/components/Layout'
import { ENUM_VALUES, EnumTag, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { payloadPreview } from './hooks'
import { PayloadView } from './shared'

/** Messages received from devices. Global (filters, device column, export) or the log of one device. */
export function UplinkTable({ deviceId, onOpenDevice }: { deviceId?: string; onOpenDevice?: (id: string) => void }) {
  const { t } = useTranslation('devices')
  const { options, label } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const table = useTableState({ pageSize: deviceId ? 8 : 20, sort: '-receivedAt' })
  const [kinds, setKinds] = useState<UplinkKind[]>([])
  const [term, setTerm] = useState('')
  const [range, setRange] = useState<[string, string] | null>(null)
  const filters = { deviceId, kind: kinds, q: term || undefined, from: range?.[0], to: range?.[1] }
  const filtered = kinds.length > 0 || !!term || !!range

  const list = useQuery({
    queryKey: ['uplink-messages', filters, table.params],
    queryFn: () => unwrap(api.GET('/uplink-messages', { params: { query: { ...filters, ...table.params } } })),
    placeholderData: (prev) => prev,
  })

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/uplink-messages', { params: { query: { ...filters, pageSize: 1000, sort: '-receivedAt' } } }))
      downloadCsv(`${t('received.exportFile')}.csv`, all.items, [
        { header: t('received.receivedAt'), value: (m) => m.receivedAt },
        { header: t('columns.device'), value: (m) => m.deviceName },
        { header: t('received.kind'), value: (m) => label('uplinkKind', m.kind) },
        { header: `${t('received.size')} (B)`, value: (m) => m.sizeBytes },
        { header: `${t('columns.signal')} (dBm)`, value: (m) => m.signalDbm },
        { header: t('received.payload'), value: (m) => JSON.stringify(m.payload) },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<UplinkMessage> = [
    { title: t('received.receivedAt'), dataIndex: 'receivedAt', sorter: true, render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{f.dateTime(v)}</span> },
    ...(deviceId ? [] : [{ title: t('columns.device'), dataIndex: 'deviceName', render: (v: string, m: UplinkMessage) => (onOpenDevice ? <a onClick={(e) => { e.stopPropagation(); onOpenDevice(m.deviceId) }}>{v}</a> : v) }]),
    { title: t('received.kind'), dataIndex: 'kind', render: (v: string) => <EnumTag group="uplinkKind" value={v} /> },
    { title: t('received.size'), dataIndex: 'sizeBytes', sorter: true, align: 'right', render: (v: number) => <span className="num">{f.bytes(v)}</span> },
    { title: t('columns.signal'), dataIndex: 'signalDbm', render: (v: number | null) => <Signal dbm={v} /> },
    { title: t('received.payload'), dataIndex: 'payload', render: (v: unknown) => <span className="dev-payload-preview truncate">{payloadPreview(v)}</span> },
  ]

  const table_ = (
    <DataTable<UplinkMessage>
      rowKey="id"
      size={deviceId ? 'small' : 'middle'}
      columns={columns}
      query={list}
      table={table}
      filtered={filtered}
      emptyTitle={t('received.empty')}
      emptyHint={t('received.emptyHint')}
      expandable={{ expandedRowRender: (m) => <PayloadView value={m.payload} />, rowExpandable: () => true }}
    />
  )

  return (
    <div className="stack">
      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 220 }} placeholder={t('filters.kind')} aria-label={t('filters.kind')} value={kinds} options={options('uplinkKind', ENUM_VALUES.uplinkKind)} onChange={(v) => { table.resetPage(); setKinds(v) }} />
        {!deviceId && <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.deviceSearch')} aria-label={t('filters.deviceSearch')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />}
        <DatePicker.RangePicker
          showTime
          allowClear
          aria-label={t('filters.dateRange')}
          onChange={(v) => { table.resetPage(); setRange(v?.[0] && v[1] ? [v[0].toISOString(), v[1].toISOString()] : null) }}
        />
        <span className="grow" />
        {!deviceId && <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>{t('received.export')}</Button>}
      </div>
      {deviceId ? <div className="panel">{table_}</div> : <Panel flush>{table_}</Panel>}
    </div>
  )
}
