import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Input, Popconfirm, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Search, Send } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Command, CommandStatus, CommandType } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { TimeAgo, UserAvatar } from '@/components/Layout'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { useCan } from '@/stores/session'
import { CommandModal } from './shared'

/**
 * Command queue. Global (with filters and a device column) or, with `deviceId`,
 * the history of one device with a "Send command" button.
 */
export function CommandsTable({ deviceId, onOpenDevice }: { deviceId?: string; onOpenDevice?: (id: string) => void }) {
  const { t } = useTranslation('devices')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canCommand = useCan('devices.command')
  const table = useTableState({ pageSize: deviceId ? 8 : 20, sort: '-createdAt' })
  const [statuses, setStatuses] = useState<CommandStatus[]>([])
  const [types, setTypes] = useState<CommandType[]>([])
  const [term, setTerm] = useState('')
  const [sendOpen, setSendOpen] = useState(false)
  const filters = { deviceId, status: statuses, type: types, q: term || undefined }
  const filtered = statuses.length > 0 || types.length > 0 || !!term

  const list = useQuery({
    queryKey: ['commands', filters, table.params],
    queryFn: () => unwrap(api.GET('/commands', { params: { query: { ...filters, ...table.params } } })),
    placeholderData: (prev) => prev,
  })
  const cancel = useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/commands/{commandId}/cancel', { params: { path: { commandId: id } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['commands'] })
      void message.success(t('command.cancelled'))
    },
    onError: () => void message.error(t('command.cancelFailed')),
  })

  const columns: ColumnsType<Command> = [
    ...(deviceId
      ? []
      : [
          {
            title: t('columns.device'),
            dataIndex: 'deviceName',
            render: (v: string, c: Command) => (onOpenDevice ? <a onClick={() => onOpenDevice(c.deviceId)}>{v}</a> : v),
          },
        ]),
    { title: t('command.type'), dataIndex: 'type', sorter: true, render: (v: string) => label('commandType', v) },
    { title: t('columns.status'), dataIndex: 'status', sorter: true, render: (v: string) => <StatusBadge group="commandStatus" value={v} /> },
    { title: t('columns.createdBy'), render: (_, c) => <UserAvatar name={c.createdBy.name} /> },
    { title: t('columns.created'), dataIndex: 'createdAt', sorter: true, render: (v: string) => <TimeAgo iso={v} /> },
    { title: t('command.sentAt'), dataIndex: 'sentAt', render: (v: string | null) => <TimeAgo iso={v} /> },
    { title: t('command.ackAt'), dataIndex: 'ackAt', render: (v: string | null) => <TimeAgo iso={v} /> },
    { title: t('columns.result'), dataIndex: 'resultMessage', render: (v: string | null) => <span className="muted">{v ?? '—'}</span> },
    ...(canCommand
      ? [
          {
            title: '',
            key: 'actions',
            width: 90,
            render: (_: unknown, c: Command) =>
              c.status === 'queued' ? (
                <Popconfirm title={t('command.cancelConfirm')} okText={t('command.cancel')} cancelText={t('actions.cancel')} onConfirm={() => cancel.mutate(c.id)}>
                  <Button size="small" onClick={(e) => e.stopPropagation()}>{t('command.cancel')}</Button>
                </Popconfirm>
              ) : null,
          },
        ]
      : []),
  ]

  return (
    <div className="stack">
      {!deviceId && <Alert type="info" showIcon title={t('commandsTab.note')} />}
      {deviceId ? (
        <div className="row row--between">
          <span className="dev-note">{t('commandsTab.deviceNote')}</span>
          {canCommand && <Button type="primary" icon={<Send size={15} />} onClick={() => setSendOpen(true)}>{t('command.sendAction')}</Button>}
        </div>
      ) : (
        <div className="toolbar">
          <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 210 }} placeholder={t('filters.commandStatus')} aria-label={t('filters.commandStatus')} value={statuses} options={options('commandStatus', ENUM_VALUES.commandStatus)} onChange={(v) => { table.resetPage(); setStatuses(v) }} />
          <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 220 }} placeholder={t('filters.commandType')} aria-label={t('filters.commandType')} value={types} options={options('commandType', ENUM_VALUES.commandType)} onChange={(v) => { table.resetPage(); setTypes(v) }} />
          <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.deviceSearch')} aria-label={t('filters.deviceSearch')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        </div>
      )}
      <div className="panel">
        <DataTable<Command> rowKey="id" size={deviceId ? 'small' : 'middle'} columns={columns} query={list} table={table} filtered={filtered} emptyTitle={t('commandsTab.empty')} emptyHint={t('commandsTab.emptyHint')} />
      </div>
      {deviceId && <CommandModal deviceIds={[deviceId]} open={sendOpen} onClose={() => setSendOpen(false)} />}
    </div>
  )
}
