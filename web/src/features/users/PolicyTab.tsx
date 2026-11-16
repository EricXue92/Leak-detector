import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, InputNumber, Switch } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { PasswordPolicy } from '@/api/types'
import { Panel } from '@/components/Layout'
import { Async } from '@/components/States'
import { useCan } from '@/stores/session'
import { errorText } from './shared'

type Values = Omit<PasswordPolicy, 'expireDays'> & { expireNever: boolean; expireDays: number }

function PolicyForm({ policy, canWrite }: { policy: PasswordPolicy; canWrite: boolean }) {
  const { t } = useTranslation('users')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<Values>()
  const never = Form.useWatch('expireNever', form)

  const save = useMutation({
    mutationFn: ({ expireNever, expireDays, ...rest }: Values) => unwrap(api.PUT('/security/password-policy', { body: { ...rest, expireDays: expireNever ? null : expireDays } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['security'] })
      void message.success(t('policy.saved'))
    },
    onError: (e) => void message.error(errorText(e, t)),
  })

  const required = [{ required: true, message: t('messages.required') }]
  return (
    <Form<Values>
      form={form}
      layout="vertical"
      disabled={!canWrite}
      initialValues={{ ...policy, expireNever: policy.expireDays == null, expireDays: policy.expireDays ?? 90 }}
      onFinish={(v) => save.mutate(v)}
      style={{ maxWidth: 560 }}
    >
      <h3 className="users-policy__heading">{t('policy.password')}</h3>
      <Form.Item name="minLength" label={t('policy.minLength')} rules={required}>
        <InputNumber min={6} max={64} style={{ width: 140 }} />
      </Form.Item>
      <Form.Item name="requireUppercase" label={t('policy.requireUppercase')} valuePropName="checked" layout="horizontal">
        <Switch />
      </Form.Item>
      <Form.Item name="requireNumber" label={t('policy.requireNumber')} valuePropName="checked" layout="horizontal">
        <Switch />
      </Form.Item>
      <Form.Item name="requireSymbol" label={t('policy.requireSymbol')} valuePropName="checked" layout="horizontal">
        <Switch />
      </Form.Item>
      <Form.Item label={t('policy.expireDays')} extra={t('policy.expireHint')}>
        <div className="row">
          <Form.Item name="expireDays" noStyle>
            <InputNumber min={1} max={730} style={{ width: 140 }} disabled={!canWrite || never} />
          </Form.Item>
          <Form.Item name="expireNever" noStyle valuePropName="checked">
            <Switch />
          </Form.Item>
          <span className="muted">{t('policy.neverExpire')}</span>
        </div>
      </Form.Item>
      <h3 className="users-policy__heading">{t('policy.access')}</h3>
      <div className="users-form__pair">
        <Form.Item name="maxFailedAttempts" label={t('policy.maxFailedAttempts')} rules={required}>
          <InputNumber min={1} max={20} style={{ width: 140 }} />
        </Form.Item>
        <Form.Item name="lockoutMinutes" label={t('policy.lockoutMinutes')} rules={required}>
          <InputNumber min={1} max={1440} style={{ width: 140 }} />
        </Form.Item>
      </div>
      <Form.Item name="sessionTimeoutMin" label={t('policy.sessionTimeoutMin')} extra={t('policy.sessionHint')} rules={required}>
        <InputNumber min={5} max={1440} style={{ width: 140 }} />
      </Form.Item>
      <Form.Item name="mfaRequired" label={t('policy.mfaRequired')} valuePropName="checked" layout="horizontal">
        <Switch />
      </Form.Item>
      {canWrite && (
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {t('policy.save')}
        </Button>
      )}
    </Form>
  )
}

export function PolicyTab() {
  const { t } = useTranslation('users')
  const canWrite = useCan('users.write')
  const q = useQuery({ queryKey: ['security', 'password-policy'], queryFn: () => unwrap(api.GET('/security/password-policy')) })
  return (
    <Panel>
      <div className="stack" style={{ gap: 16 }}>
        <span className="muted">{t('policy.intro')}</span>
        {!canWrite && <Alert type="info" showIcon title={t('policy.readOnly')} />}
        <Async query={q} rows={8}>
          {(policy) => <PolicyForm policy={policy} canWrite={canWrite} />}
        </Async>
      </div>
    </Panel>
  )
}
