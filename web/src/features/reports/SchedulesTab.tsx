import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Switch, Tag, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ReportSchedule } from '@/api/types'
import { DataTable, useConfirmDelete } from '@/components/DataTable'
import { Panel } from '@/components/Layout'
import { EnumTag, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { ScheduleModal } from './ScheduleModal'

/** Scheduled reports. Write actions need `reports.export`. */
export function SchedulesTab() {
  const { t } = useTranslation('reports')
  const { message } = App.useApp()
  const f = useFormat()
  const { label } = useEnum()
  const qc = useQueryClient()
  const canWrite = useCan('reports.export')
  const confirmDelete = useConfirmDelete()
  const [editing, setEditing] = useState<ReportSchedule | 'new' | null>(null)

  const list = useQuery({ queryKey: ['report-schedules'], queryFn: () => unwrap(api.GET('/report-schedules')) })

  const toggle = useMutation({
    mutationFn: (v: { id: string; enabled: boolean }) => unwrap(api.PATCH('/report-schedules/{scheduleId}', { params: { path: { scheduleId: v.id } }, body: { enabled: v.enabled } })),
    onSuccess: (s) => {
      void qc.invalidateQueries({ queryKey: ['report-schedules'] })
      void message.success(s.enabled ? t('schedules.enabledOn') : t('schedules.enabledOff'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/report-schedules/{scheduleId}', { params: { path: { scheduleId: id } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['report-schedules'] })
      void message.success(t('schedules.deleted'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const columns: ColumnsType<ReportSchedule> = [
    { title: t('schedules.columns.name'), dataIndex: 'name', render: (v: string) => <span style={{ fontWeight: 500 }}>{v}</span> },
    { title: t('schedules.columns.type'), dataIndex: 'type', render: (v: string) => label('reportType', v) },
    { title: t('schedules.columns.format'), dataIndex: 'format', render: (v: string) => <EnumTag group="reportFormat" value={v} /> },
    { title: t('schedules.columns.frequency'), dataIndex: 'frequency', render: (v: string) => label('reportFrequency', v) },
    {
      title: t('schedules.columns.recipients'),
      dataIndex: 'recipients',
      render: (r: string[]) => (
        <div className="rep__recipients">
          <span>{r[0]}</span>
          {r.length > 1 && (
            <Tooltip title={r.slice(1).join(', ')}>
              <Tag style={{ marginInlineEnd: 0 }}>{t('schedules.more', { count: r.length - 1 })}</Tag>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      title: t('schedules.columns.enabled'),
      dataIndex: 'enabled',
      render: (v: boolean, s) => <Switch size="small" checked={v} disabled={!canWrite} aria-label={t('schedules.columns.enabled')} loading={toggle.isPending && toggle.variables?.id === s.id} onChange={(enabled) => toggle.mutate({ id: s.id, enabled })} />,
    },
    { title: t('schedules.columns.nextRun'), dataIndex: 'nextRunAt', render: (v: string | null) => <span style={{ whiteSpace: 'nowrap' }}>{v ? f.dateTime(v) : '—'}</span> },
    { title: t('schedules.columns.lastRun'), dataIndex: 'lastRunAt', render: (v: string | null) => <span style={{ whiteSpace: 'nowrap' }}>{v ? f.dateTime(v) : '—'}</span> },
    ...(canWrite
      ? [
          {
            title: '',
            align: 'right' as const,
            render: (_: unknown, s: ReportSchedule) => (
              <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                <Tooltip title={t('actions.editSchedule')}>
                  <Button type="text" size="small" aria-label={t('actions.editSchedule')} icon={<Pencil size={15} />} onClick={() => setEditing(s)} />
                </Tooltip>
                <Tooltip title={t('actions.deleteSchedule')}>
                  <Button type="text" size="small" danger aria-label={t('actions.deleteSchedule')} icon={<Trash2 size={15} />} onClick={() => confirmDelete(s.name, () => remove.mutateAsync(s.id))} />
                </Tooltip>
              </div>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="stack" style={{ gap: 'var(--s-3)' }}>
      <div className="row row--between">
        <p className="rep__note">{t('schedules.note')}</p>
        {canWrite && (
          <Button type="primary" icon={<Plus size={15} />} onClick={() => setEditing('new')}>
            {t('actions.newSchedule')}
          </Button>
        )}
      </div>
      <Panel flush>
        <DataTable<ReportSchedule> rowKey="id" columns={columns} query={list} emptyTitle={t('schedules.empty')} emptyHint={canWrite ? t('schedules.emptyHint') : undefined} />
      </Panel>
      <ScheduleModal open={editing !== null} schedule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
    </div>
  )
}
