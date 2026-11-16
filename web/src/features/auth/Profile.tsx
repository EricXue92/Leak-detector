import { useMutation } from '@tanstack/react-query'
import { App, Button, Form, Input, Segmented, Select } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, ApiError, unwrap } from '@/api/client'
import type { CurrentUser } from '@/api/types'
import { DescList, PageHeader, Panel } from '@/components/Layout'
import { useEnum } from '@/components/StatusBadge'
import { LOCALE_LABELS, LOCALES } from '@/config'
import { useSession } from '@/stores/session'
import { useUi } from '@/stores/ui'

const TIMEZONES = ['UTC', 'Europe/Amsterdam', 'Europe/London', 'Europe/Berlin', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Taipei', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Australia/Sydney', 'America/New_York', 'America/Los_Angeles']

export default function Profile() {
  const { t } = useTranslation('auth')
  const { message } = App.useApp()
  const { label } = useEnum()
  const ui = useUi()
  const user = useSession((s) => s.user)
  const setUser = useSession((s) => s.setUser)
  const [pwForm] = Form.useForm<{ currentPassword: string; newPassword: string; confirm: string }>()

  const save = useMutation({
    mutationFn: (body: Partial<Pick<CurrentUser, 'name' | 'phone' | 'timezone' | 'locale'>>) => unwrap(api.PATCH('/me', { body })),
    onSuccess: (u) => {
      setUser(u)
      void message.success(t('common:messages.saved'))
    },
    onError: () => void message.error(t('common:messages.actionFailed')),
  })
  const changePassword = useMutation({
    mutationFn: (v: { currentPassword: string; newPassword: string }) => unwrap(api.POST('/me/password', { body: v })),
    onSuccess: () => {
      pwForm.resetFields()
      void message.success(t('profile.passwordChanged'))
    },
    onError: (e) => void message.error(e instanceof ApiError && e.status === 422 ? t('profile.passwordWrong') : t('common:messages.actionFailed')),
  })

  if (!user) return null
  return (
    <div className="page" style={{ maxWidth: 1080 }}>
      <PageHeader title={t('profile.title')} description={t('profile.description')} />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
        <Panel title={t('profile.account')}>
          <Form layout="vertical" requiredMark={false} initialValues={{ name: user.name, phone: user.phone ?? '', timezone: user.timezone }} onFinish={(v: { name: string; phone: string; timezone: string }) => save.mutate({ ...v, phone: v.phone || null })}>
            <Form.Item name="name" label={t('profile.name')} rules={[{ required: true, message: t('common:messages.required') }]}>
              <Input />
            </Form.Item>
            <Form.Item name="phone" label={t('common:labels.phone')}>
              <Input />
            </Form.Item>
            <Form.Item name="timezone" label={t('profile.timezone')}>
              <Select showSearch options={TIMEZONES.map((z) => ({ value: z, label: z }))} />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={save.isPending}>
              {t('common:actions.saveChanges')}
            </Button>
          </Form>
          <div style={{ marginTop: 20 }}>
            <DescList
              items={[
                { label: t('common:labels.email'), value: user.email },
                { label: t('common:labels.role'), value: label('roleKey', user.role) },
                { label: t('profile.organization'), value: user.organizationName ?? t('common:labels.all') },
                { label: t('profile.projects'), value: user.projects.map((p) => p.name).join(', ') },
                { label: t('profile.mfa'), value: user.mfaEnabled ? t('common:labels.enabled') : t('common:labels.disabled') },
              ]}
            />
          </div>
        </Panel>

        <div className="stack" style={{ gap: 16 }}>
          <Panel title={t('profile.preferences')}>
            <Form layout="vertical">
              <Form.Item label={t('profile.language')}>
                <Select
                  value={ui.locale}
                  options={LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l] }))}
                  onChange={(l) => {
                    ui.setLocale(l)
                    save.mutate({ locale: l })
                  }}
                />
              </Form.Item>
              <Form.Item label={t('profile.theme')} style={{ marginBottom: 0 }}>
                <Segmented value={ui.theme} onChange={(v) => ui.setTheme(v as 'light' | 'dark')} options={[{ value: 'light', label: t('profile.themeLight') }, { value: 'dark', label: t('profile.themeDark') }]} />
              </Form.Item>
            </Form>
          </Panel>

          <Panel title={t('profile.security')}>
            <Form form={pwForm} layout="vertical" requiredMark={false} onFinish={(v) => changePassword.mutate({ currentPassword: v.currentPassword, newPassword: v.newPassword })}>
              <Form.Item name="currentPassword" label={t('profile.currentPassword')} rules={[{ required: true, message: t('common:messages.required') }]}>
                <Input.Password autoComplete="current-password" />
              </Form.Item>
              <Form.Item name="newPassword" label={t('profile.newPassword')} extra={t('profile.passwordHint')} rules={[{ required: true, min: 8, message: t('profile.passwordHint') }]}>
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Form.Item
                name="confirm"
                label={t('profile.confirmPassword')}
                dependencies={['newPassword']}
                rules={[{ required: true, message: t('common:messages.required') }, ({ getFieldValue }) => ({ validator: (_r, v) => (!v || v === getFieldValue('newPassword') ? Promise.resolve() : Promise.reject(new Error(t('profile.passwordMismatch')))) })]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Button htmlType="submit" loading={changePassword.isPending}>
                {t('profile.changePassword')}
              </Button>
            </Form>
          </Panel>
        </div>
      </div>
    </div>
  )
}
