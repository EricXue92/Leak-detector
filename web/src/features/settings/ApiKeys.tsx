import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, DatePicker, Form, Input, Modal, Select, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs, { type Dayjs } from 'dayjs'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ApiKey, ApiKeyCreated } from '@/api/types'
import { DataTable } from '@/components/DataTable'
import { Panel, UserAvatar } from '@/components/Layout'
import { useFormat } from '@/lib/format'

/** Used when GET /permissions is not available. */
const FALLBACK_SCOPES = ['devices.read', 'alarms.read', 'leak_points.read', 'reports.read']

interface CreateValues {
  name: string
  scopes: string[]
  expiresAt?: Dayjs | null
}

function CreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('settings')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<CreateValues>()
  const [created, setCreated] = useState<ApiKeyCreated | null>(null)

  const perms = useQuery({ queryKey: ['permissions'], queryFn: () => unwrap(api.GET('/permissions')), staleTime: 300_000, retry: false })
  const scopeOptions = perms.data?.items?.length
    ? perms.data.items.map((p) => ({ value: p.key, label: p.key, title: p.description }))
    : FALLBACK_SCOPES.map((s) => ({ value: s, label: s, title: s }))

  const create = useMutation({
    mutationFn: (v: CreateValues) => unwrap(api.POST('/api-keys', { body: { name: v.name.trim(), scopes: v.scopes, expiresAt: v.expiresAt ? v.expiresAt.endOf('day').toISOString() : null } })),
    onSuccess: (key) => {
      setCreated(key)
      void qc.invalidateQueries({ queryKey: ['api-keys'] })
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const close = () => {
    setCreated(null)
    form.resetFields()
    onClose()
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created?.secret ?? '')
      void message.success(t('messages.copied'))
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  return (
    <Modal
      open={open}
      title={created ? t('apiKeys.dialog.doneTitle') : t('apiKeys.dialog.title')}
      onCancel={close}
      mask={{ closable: false }}
      keyboard={!created}
      closable={!created}
      destroyOnHidden
      footer={
        created ? (
          <Button type="primary" onClick={close}>{t('apiKeys.dialog.done')}</Button>
        ) : (
          <>
            <Button onClick={close}>{t('actions.cancel')}</Button>
            <Button type="primary" loading={create.isPending} onClick={() => form.submit()}>{t('apiKeys.dialog.submit')}</Button>
          </>
        )
      }
    >
      {created ? (
        <div className="stack">
          <div>{created.name}</div>
          <code className="settings__secret num">{created.secret}</code>
          <div className="muted">{t('apiKeys.dialog.secretWarning')}</div>
          <div>
            <Button icon={<Copy size={15} />} onClick={() => void copy()}>{t('apiKeys.dialog.copy')}</Button>
          </div>
        </div>
      ) : (
        <Form<CreateValues> form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
          <Form.Item name="name" label={t('apiKeys.dialog.name')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
            <Input placeholder={t('apiKeys.dialog.namePlaceholder')} maxLength={80} />
          </Form.Item>
          <Form.Item name="scopes" label={t('apiKeys.dialog.scopes')} extra={t('apiKeys.dialog.scopesHelp')} rules={[{ required: true, type: 'array', min: 1, message: t('messages.required') }]}>
            <Select mode="multiple" options={scopeOptions} loading={perms.isPending} optionFilterProp="label" />
          </Form.Item>
          <Form.Item name="expiresAt" label={`${t('apiKeys.dialog.expiresAt')} (${t('labels.optional')})`} extra={t('apiKeys.dialog.expiresHelp')}>
            <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
          </Form.Item>
        </Form>
      )}
    </Modal>
  )
}

export function ApiKeys({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation('settings')
  const { message, modal } = App.useApp()
  const f = useFormat()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)

  const keys = useQuery({ queryKey: ['api-keys'], queryFn: () => unwrap(api.GET('/api-keys')) })

  const revoke = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/api-keys/{apiKeyId}', { params: { path: { apiKeyId: id } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['api-keys'] })
      void message.success(t('apiKeys.revoked'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const columns: ColumnsType<ApiKey> = [
    { title: t('labels.name'), dataIndex: 'name' },
    { title: t('apiKeys.prefix'), dataIndex: 'prefix', render: (v: string) => <code>{v}…</code> },
    { title: t('apiKeys.scopes'), dataIndex: 'scopes', render: (v: string[]) => <span>{v.map((s) => <Tag key={s}>{s}</Tag>)}</span> },
    { title: t('labels.createdBy'), dataIndex: 'createdBy', render: (_, k) => <UserAvatar name={k.createdBy.name} /> },
    { title: t('labels.createdAt'), dataIndex: 'createdAt', render: (v: string) => f.date(v) },
    { title: t('apiKeys.lastUsed'), dataIndex: 'lastUsedAt', render: (v: string | null) => (v ? f.dateTime(v) : t('labels.never')) },
    {
      title: t('apiKeys.expires'),
      dataIndex: 'expiresAt',
      render: (v: string | null) => {
        if (!v) return <span className="muted">{t('apiKeys.noExpiry')}</span>
        const expired = new Date(v).getTime() < Date.now()
        return expired ? <span style={{ color: 'var(--c-alarm-text)' }}>{t('apiKeys.expired')} {f.date(v)}</span> : f.date(v)
      },
    },
    ...(canWrite
      ? [{
          title: '',
          key: 'actions',
          render: (_: unknown, k: ApiKey) => (
            <Button size="small" danger icon={<Trash2 size={14} />} onClick={() => modalRevoke(k)}>{t('apiKeys.revoke')}</Button>
          ),
        }]
      : []),
  ]

  const modalRevoke = (k: ApiKey) => {
    modal.confirm({
      title: t('apiKeys.revokeTitle', { name: k.name }),
      content: t('apiKeys.revokeBody'),
      okText: t('apiKeys.revoke'),
      okButtonProps: { danger: true },
      cancelText: t('actions.cancel'),
      onOk: () => revoke.mutateAsync(k.id),
    })
  }

  return (
    <Panel
      title={t('tabs.apiKeys')}
      extra={canWrite ? <Button type="primary" icon={<Plus size={15} />} onClick={() => setCreating(true)}>{t('apiKeys.create')}</Button> : undefined}
      bodyStyle={{ padding: 0 }}
    >
      <p className="settings__intro" style={{ margin: 16 }}>{t('apiKeys.intro')}</p>
      <DataTable<ApiKey> rowKey="id" columns={columns} query={keys} emptyTitle={t('apiKeys.empty')} emptyHint={t('apiKeys.emptyHint')} />
      <CreateDialog open={creating} onClose={() => setCreating(false)} />
    </Panel>
  )
}
