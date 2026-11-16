import { useQuery } from '@tanstack/react-query'
import { App, Button, DatePicker, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { DeliveryStatus, NotificationChannelType, NotificationDelivery } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { Panel } from '@/components/Layout'
import { StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { rangeParams, type RangeValue } from './range'
import { CHANNEL_TYPES } from './rule-utils'

export function DeliveryTab() {
  const { t } = useTranslation('notifications')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const table = useTableState({ pageSize: 20, sort: '-sentAt' })
  const [channel, setChannel] = useState<NotificationChannelType>()
  const [status, setStatus] = useState<DeliveryStatus>()
  const [range, setRange] = useState<RangeValue>(null)
  const [term, setTerm] = useState('')

  const filters = { channel, status, q: term || undefined, ...rangeParams(range) }
  const filtered = !!channel || !!status || !!range || !!term
  const q = useQuery({ queryKey: ['notification-deliveries', filters, table.params], queryFn: () => unwrap(api.GET('/notification-deliveries', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })

  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    table.resetPage()
    set(v)
  }

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/notification-deliveries', { params: { query: { ...filters, pageSize: 1000, sort: '-sentAt' } } }))
      downloadCsv(`${t('deliveries.exportFile')}.csv`, all.items, [
        { header: t('labels.time'), value: (d) => d.sentAt },
        { header: t('deliveries.columns.rule'), value: (d) => d.ruleName ?? t('deliveries.noRule') },
        { header: t('deliveries.channel'), value: (d) => label('notificationChannelType', d.channel) },
        { header: t('deliveries.columns.recipient'), value: (d) => d.recipient },
        { header: t('deliveries.columns.subject'), value: (d) => d.subject },
        { header: t('labels.status'), value: (d) => label('deliveryStatus', d.status) },
        { header: t('deliveries.columns.error'), value: (d) => d.error },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<NotificationDelivery> = [
    { title: t('labels.time'), dataIndex: 'sentAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{f.dateTime(v)}</span> },
    { title: t('deliveries.columns.rule'), dataIndex: 'ruleName', render: (v: string | null) => v ?? <span className="faint">{t('deliveries.noRule')}</span> },
    { title: t('deliveries.channel'), dataIndex: 'channel', render: (v: string) => label('notificationChannelType', v) },
    { title: t('deliveries.columns.recipient'), dataIndex: 'recipient', render: (v: string) => <span className="truncate" style={{ display: 'inline-block', maxWidth: 240 }}>{v}</span> },
    { title: t('deliveries.columns.subject'), dataIndex: 'subject' },
    { title: t('labels.status'), dataIndex: 'status', render: (v: string) => <StatusBadge group="deliveryStatus" value={v} /> },
    { title: t('deliveries.columns.error'), dataIndex: 'error', render: (v: string | null) => v ?? <span className="faint">—</span> },
  ]

  return (
    <div className="stack">
      <div className="toolbar">
        <Select allowClear style={{ width: 160 }} placeholder={t('deliveries.channel')} aria-label={t('deliveries.channel')} value={channel} options={options('notificationChannelType', CHANNEL_TYPES)} onChange={reset(setChannel)} />
        <Select allowClear style={{ width: 150 }} placeholder={t('deliveries.status')} aria-label={t('deliveries.status')} value={status} options={options('deliveryStatus', ['pending', 'sent', 'failed'] as const)} onChange={reset(setStatus)} />
        <DatePicker.RangePicker value={range} onChange={reset(setRange)} allowClear aria-label={t('labels.dateRange')} />
        <Input allowClear style={{ width: 280 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('deliveries.search')} aria-label={t('deliveries.search')} value={term} onChange={(e) => reset(setTerm)(e.target.value)} />
        <span className="grow" />
        <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>
          {t('actions.export')}
        </Button>
      </div>
      <Panel flush>
        <DataTable<NotificationDelivery> rowKey="id" columns={columns} query={q} table={table} filtered={filtered} emptyTitle={t('deliveries.empty')} emptyHint={t('deliveries.emptyHint')} />
      </Panel>
    </div>
  )
}
