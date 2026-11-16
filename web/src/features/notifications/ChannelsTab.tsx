import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Switch } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { NotificationChannel, NotificationChannelTestResult, NotificationChannelType } from '@/api/types'
import { Panel } from '@/components/Layout'
import { Async } from '@/components/States'
import { useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'

type Kind = 'text' | 'number' | 'secret' | 'bool'
const FIELDS: Record<NotificationChannelType, [key: string, kind: Kind][]> = {
  email: [['host', 'text'], ['port', 'number'], ['username', 'text'], ['password', 'secret'], ['sender', 'text'], ['useTls', 'bool']],
  sms: [['provider', 'text'], ['accountSid', 'text'], ['authToken', 'secret'], ['senderNumber', 'text'], ['signature', 'text']],
  webhook: [['url', 'text'], ['secret', 'secret'], ['timeoutSec', 'number']],
  push: [['appId', 'text'], ['serverKey', 'secret']],
}

function ChannelPanel({ channel }: { channel: NotificationChannel }) {
  const { t } = useTranslation('notifications')
  const { label } = useEnum()
  const f = useFormat()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('notifications.write')
  const [form] = Form.useForm<Record<string, unknown>>()
  const [target, setTarget] = useState('')
  const [result, setResult] = useState<NotificationChannelTestResult | null>(null)
  const type = channel.type
  const refresh = () => void qc.invalidateQueries({ queryKey: ['notification-channels'] })

  const save = useMutation({
    mutationFn: (body: { enabled: boolean; config: Record<string, unknown> }) => unwrap(api.PUT('/notification-channels/{type}', { params: { path: { type } }, body })),
    onSuccess: () => {
      refresh()
      void message.success(t('channels.saved'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const test = useMutation({
    mutationFn: () => unwrap(api.POST('/notification-channels/{type}/test', { params: { path: { type } }, body: target.trim() ? { target: target.trim() } : {} })),
    onSuccess: (r) => {
      setResult(r)
      refresh()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Panel
      title={label('notificationChannelType', type)}
      extra={<Switch checked={channel.enabled} disabled={!canWrite} loading={save.isPending && save.variables?.enabled !== channel.enabled} checkedChildren={t('labels.enabled')} unCheckedChildren={t('labels.disabled')} aria-label={`${t('channels.enabled')}: ${label('notificationChannelType', type)}`} onChange={(enabled) => save.mutate({ enabled, config: channel.config })} />}
    >
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>{t(`channels.description.${type}`)}</p>
        <Form form={form} layout="vertical" disabled={!canWrite} initialValues={channel.config} onFinish={(config) => save.mutate({ enabled: channel.enabled, config: { ...channel.config, ...config } })}>
          {FIELDS[type].map(([key, kind]) => (
            <Form.Item key={key} name={key} label={t(`channels.fields.${key}`)} valuePropName={kind === 'bool' ? 'checked' : 'value'} extra={kind === 'secret' ? t('channels.secretHint') : undefined}>
              {kind === 'bool' ? <Switch /> : kind === 'number' ? <InputNumber min={1} style={{ width: 160 }} /> : kind === 'secret' ? <Input.Password autoComplete="new-password" /> : <Input />}
            </Form.Item>
          ))}
          {canWrite && (
            <Button type="primary" htmlType="submit" loading={save.isPending && save.variables?.enabled === channel.enabled}>
              {t('actions.save')}
            </Button>
          )}
        </Form>

        <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--c-border)', paddingTop: 16 }}>
          <div className="row">
            <Input className="grow" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={t(`channels.testPlaceholder.${type}`)} aria-label={t('channels.testTarget')} disabled={!canWrite} onPressEnter={() => test.mutate()} />
            <Button loading={test.isPending} disabled={!canWrite} onClick={() => test.mutate()}>
              {t('channels.sendTest')}
            </Button>
          </div>
          {result && <Alert showIcon type={result.ok ? 'success' : 'error'} title={result.ok ? t('channels.testOk') : t('channels.testFailed')} description={result.message} />}
          <span className="faint">{channel.lastTestedAt ? t('channels.lastTested', { time: f.dateTime(channel.lastTestedAt) }) : t('channels.neverTested')}{channel.lastTestedAt && channel.lastTestOk != null ? ` (${channel.lastTestOk ? t('labels.success') : t('labels.failed')})` : ''}</span>
        </div>
      </div>
    </Panel>
  )
}

export function ChannelsTab() {
  const q = useQuery({ queryKey: ['notification-channels'], queryFn: () => unwrap(api.GET('/notification-channels')) })
  return (
    <Async query={q} rows={8}>
      {(d) => (
        <div className="ntf-channels-grid">
          {d.items.map((c) => (
            <ChannelPanel key={c.type} channel={c} />
          ))}
        </div>
      )}
    </Async>
  )
}
