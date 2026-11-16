import { useMutation, useQuery } from '@tanstack/react-query'
import { App, Checkbox, Form, Input, Modal, Select } from 'antd'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Locale, RoleKey, User } from '@/api/types'
import { useSession } from '@/stores/session'
import { errorText } from './shared'
import { useUserActions } from './UserActions'

interface Values {
  email: string
  name: string
  phone?: string
  role?: string
  organizationId?: string
  projectIds: string[]
  locale: Locale
  timezone: string
  sendInvite: boolean
}

const TIMEZONES = ['UTC', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Taipei', 'Asia/Singapore', 'Europe/Amsterdam', 'Europe/London', 'America/New_York']
const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW']

/** Add or edit a user. `user` set = edit. */
export function UserForm({ open, user, onClose, onSaved }: { open: boolean; user?: User | null; onClose: () => void; onSaved?: (u: User) => void }) {
  const { t } = useTranslation('users')
  const { message } = App.useApp()
  const [form] = Form.useForm<Values>()
  const { refresh } = useUserActions()
  const session = useSession((s) => s.user)
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/roles')), enabled: open })
  const editing = !!user
  const role = Form.useWatch('role', form)
  const orgId = Form.useWatch('organizationId', form)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue(
      user
        ? { email: user.email, name: user.name, phone: user.phone ?? '', role: user.role, organizationId: user.organizationId ?? undefined, projectIds: user.projectIds, locale: user.locale, timezone: user.timezone, sendInvite: false }
        : { projectIds: [], locale: 'en', timezone: 'Asia/Hong_Kong', sendInvite: true },
    )
  }, [open, user, form])

  const orgs = session?.organizations ?? []
  const projects = (session?.projects ?? []).filter((p) => !orgId || p.organizationId === orgId)
  const tzOptions = [...new Set([...(user ? [user.timezone] : []), ...TIMEZONES])].map((z) => ({ value: z, label: z }))

  const save = useMutation({
    mutationFn: (v: Values) => {
      const common = { name: v.name.trim(), role: v.role as RoleKey, projectIds: v.projectIds, locale: v.locale, timezone: v.timezone }
      return editing
        ? unwrap(api.PATCH('/users/{userId}', { params: { path: { userId: user!.id } }, body: { ...common, phone: v.phone?.trim() || null, organizationId: v.organizationId ?? null } }))
        : unwrap(api.POST('/users', { body: { ...common, email: v.email.trim(), phone: v.phone?.trim() || undefined, organizationId: v.organizationId, sendInvite: v.sendInvite } }))
    },
    onSuccess: (saved, v) => {
      refresh()
      void message.success(editing ? t('users.updated') : v.sendInvite ? t('users.createdInvite', { email: saved.email }) : t('users.created'))
      onSaved?.(saved)
      onClose()
    },
    onError: (e) => void message.error(errorText(e, t)),
  })

  return (
    <Modal
      open={open}
      title={editing ? t('form.editTitle') : t('form.addTitle')}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={editing ? t('form.submitEdit') : t('form.submitAdd')}
      cancelText={t('actions.cancel')}
      confirmLoading={save.isPending}
      destroyOnHidden
      width={560}
    >
      <Form<Values> form={form} layout="vertical" requiredMark="optional" onFinish={(v) => save.mutate(v)} style={{ marginTop: 16 }}>
        <Form.Item name="email" label={t('form.email')} rules={[{ required: true, message: t('messages.required') }, { type: 'email', message: t('messages.invalidEmail') }]}>
          <Input disabled={editing} autoComplete="off" />
        </Form.Item>
        <div className="users-form__pair">
          <Form.Item name="name" label={t('form.name')} rules={[{ required: true, whitespace: true, message: t('form.nameRequired') }]}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="phone" label={t('form.phone')}>
            <Input autoComplete="off" />
          </Form.Item>
        </div>
        <Form.Item name="role" label={t('form.role')} rules={[{ required: true, message: t('form.roleRequired') }]}>
          <Select loading={roles.isPending} options={(roles.data?.items ?? []).map((r) => ({ value: r.key, label: r.name }))} />
        </Form.Item>
        <Form.Item
          name="organizationId"
          label={t('form.organization')}
          extra={role === 'super_admin' ? t('form.organizationHint') : undefined}
          rules={[{ required: !!role && role !== 'super_admin', message: t('form.organizationRequired') }]}
        >
          <Select
            allowClear
            options={orgs.map((o) => ({ value: o.id, label: o.name }))}
            onChange={() => form.setFieldValue('projectIds', [])}
          />
        </Form.Item>
        <Form.Item name="projectIds" label={t('form.projects')} extra={t('form.projectsHint')}>
          <Select mode="multiple" allowClear maxTagCount="responsive" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        </Form.Item>
        <div className="users-form__pair">
          <Form.Item name="locale" label={t('form.locale')}>
            <Select options={LOCALES.map((l) => ({ value: l, label: t(`languages.${l}`) }))} />
          </Form.Item>
          <Form.Item name="timezone" label={t('form.timezone')}>
            <Select showSearch options={tzOptions} />
          </Form.Item>
        </div>
        {!editing && (
          <Form.Item name="sendInvite" valuePropName="checked" extra={t('form.sendInviteHint')}>
            <Checkbox>{t('form.sendInvite')}</Checkbox>
          </Form.Item>
        )}
      </Form>
    </Modal>
  )
}
