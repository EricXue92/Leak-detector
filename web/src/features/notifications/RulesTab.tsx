import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Switch } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { NotificationRule } from '@/api/types'
import { DataTable, useConfirmDelete } from '@/components/DataTable'
import { Panel } from '@/components/Layout'
import { EnumTag, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { RuleDrawer } from './RuleDrawer'
import { conditionSummary } from './rule-utils'

export function RulesTab() {
  const { t } = useTranslation('notifications')
  const { label } = useEnum()
  const f = useFormat()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const confirmDelete = useConfirmDelete()
  const canWrite = useCan('notifications.write')
  const [editing, setEditing] = useState<NotificationRule | 'new' | null>(null)

  const q = useQuery({ queryKey: ['notification-rules'], queryFn: () => unwrap(api.GET('/notification-rules')) })
  const refresh = () => void qc.invalidateQueries({ queryKey: ['notification-rules'] })

  const toggle = useMutation({
    mutationFn: (v: { id: string; enabled: boolean }) => unwrap(api.PATCH('/notification-rules/{ruleId}', { params: { path: { ruleId: v.id } }, body: { enabled: v.enabled } })),
    onSuccess: (r) => {
      refresh()
      void message.success(r.enabled ? t('rules.toggled_on') : t('rules.toggled_off'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/notification-rules/{ruleId}', { params: { path: { ruleId: id } } })),
    onSuccess: () => {
      refresh()
      void message.success(t('rules.deleted'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const recipientSummary = (r: NotificationRule) => {
    const x = r.recipients
    const parts = [
      x.userIds.length && t('rules.recipients.users', { count: x.userIds.length }),
      x.roleKeys.length && t('rules.recipients.roles', { count: x.roleKeys.length }),
      x.emails.length && t('rules.recipients.emails', { count: x.emails.length }),
      x.webhookUrl && t('rules.recipients.webhook'),
    ].filter(Boolean)
    return parts.length ? parts.join(', ') : t('rules.recipients.none')
  }

  const columns: ColumnsType<NotificationRule> = [
    {
      title: t('rules.columns.name'),
      dataIndex: 'name',
      render: (v: string, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{v}</div>
          <div className="row" style={{ gap: 8 }}>
            <EnumTag group="notificationEventType" value={r.eventType} />
            {r.quietHours && <span className="faint">{t('rules.quiet', { start: r.quietHours.start, end: r.quietHours.end })}</span>}
          </div>
        </div>
      ),
    },
    { title: t('rules.columns.condition'), render: (_, r) => conditionSummary(r, t, label, (n) => f.number(n)) },
    { title: t('rules.columns.channels'), dataIndex: 'channels', render: (v: string[]) => <span className="ntf-channel-icons">{v.map((c) => <span key={c}>{label('notificationChannelType', c)}</span>)}</span> },
    { title: t('rules.columns.recipients'), render: (_, r) => recipientSummary(r) },
    { title: t('rules.columns.enabled'), dataIndex: 'enabled', width: 90, render: (v: boolean, r) => <Switch checked={v} disabled={!canWrite} loading={toggle.isPending && toggle.variables?.id === r.id} aria-label={`${t('rules.columns.enabled')}: ${r.name}`} onChange={(enabled) => toggle.mutate({ id: r.id, enabled })} /> },
    ...(canWrite
      ? [
          {
            title: t('labels.actions'),
            width: 120,
            render: (_: unknown, r: NotificationRule) => (
              <span className="row" style={{ gap: 4 }}>
                <Button type="text" icon={<Pencil size={15} />} aria-label={`${t('actions.edit')}: ${r.name}`} onClick={() => setEditing(r)} />
                <Button type="text" danger icon={<Trash2 size={15} />} aria-label={`${t('actions.delete')}: ${r.name}`} onClick={() => confirmDelete(r.name, () => remove.mutateAsync(r.id))} />
              </span>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="stack">
      {canWrite && (
        <div className="toolbar">
          <span className="grow" />
          <Button type="primary" icon={<Plus size={15} />} onClick={() => setEditing('new')}>
            {t('rules.new')}
          </Button>
        </div>
      )}
      <Panel flush>
        <DataTable<NotificationRule>
          rowKey="id"
          columns={columns}
          query={q}
          emptyTitle={t('rules.empty')}
          emptyHint={t('rules.emptyHint')}
        />
      </Panel>
      <RuleDrawer rule={editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </div>
  )
}
