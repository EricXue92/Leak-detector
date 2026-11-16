import { useMutation, useQuery } from '@tanstack/react-query'
import { App, Button, Checkbox, Drawer, Form, Input, InputNumber, Select, Switch, TimePicker } from 'antd'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { AlarmSeverity, AlarmType, NotificationChannelType, NotificationEventType, NotificationRule, NotificationRuleCreate, QuietHours, RoleKey } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'
import { CHANNEL_TYPES, CONDITION_FIELDS } from './rule-utils'

interface FormValues {
  name: string
  eventType: NotificationEventType
  projectId: string | null
  minSeverity: AlarmSeverity | null
  alarmTypes: AlarmType[]
  offlineMinutes: number | null
  batteryBelowPct: number | null
  channels: NotificationChannelType[]
  userIds: string[]
  roleKeys: RoleKey[]
  emails: string[]
  webhookUrl: string
  quietEnabled: boolean
  quiet: [dayjs.Dayjs, dayjs.Dayjs] | null
  throttleMinutes: number
  enabled: boolean
}

const HHMM = 'HH:mm'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const URL_RE = /^https?:\/\/[^\s/]+\.?[^\s]*$/i

function initial(rule: NotificationRule | null, projectId: string | null): FormValues {
  return {
    name: rule?.name ?? '',
    eventType: rule?.eventType ?? 'alarm',
    projectId: rule ? rule.projectId : projectId,
    minSeverity: rule?.conditions.minSeverity ?? null,
    alarmTypes: rule?.conditions.alarmTypes ?? [],
    offlineMinutes: rule?.conditions.offlineMinutes ?? null,
    batteryBelowPct: rule?.conditions.batteryBelowPct ?? null,
    channels: rule?.channels ?? ['email'],
    userIds: rule?.recipients.userIds ?? [],
    roleKeys: rule?.recipients.roleKeys ?? [],
    emails: rule?.recipients.emails ?? [],
    webhookUrl: rule?.recipients.webhookUrl ?? '',
    quietEnabled: !!rule?.quietHours,
    quiet: rule?.quietHours ? [dayjs(rule.quietHours.start, HHMM), dayjs(rule.quietHours.end, HHMM)] : [dayjs('22:00', HHMM), dayjs('07:00', HHMM)],
    throttleMinutes: rule?.throttleMinutes ?? 30,
    enabled: rule?.enabled ?? true,
  }
}

function RuleForm({ rule, onClose, onSaved }: { rule: NotificationRule | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation('notifications')
  const { options } = useEnum()
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const user = useSession((s) => s.user)
  const scopeProject = useSession((s) => s.projectId)
  const eventType = Form.useWatch('eventType', form) ?? rule?.eventType ?? 'alarm'
  const channels = Form.useWatch('channels', form) ?? rule?.channels ?? []
  const quietEnabled = Form.useWatch('quietEnabled', form) ?? !!rule?.quietHours
  const fields = CONDITION_FIELDS[eventType]

  // Provided by the users page's API; when it is unavailable the picker is simply empty.
  const users = useQuery({
    queryKey: ['users', 'recipient-options'],
    queryFn: async () => {
      try {
        return await unwrap(api.GET('/users', { params: { query: { status: ['active'], pageSize: 200 } } }))
      } catch {
        return { items: [] }
      }
    },
    staleTime: 300_000,
    retry: false,
  })

  const save = useMutation({
    mutationFn: (body: NotificationRuleCreate) =>
      rule
        ? unwrap(api.PATCH('/notification-rules/{ruleId}', { params: { path: { ruleId: rule.id } }, body }))
        : unwrap(api.POST('/notification-rules', { body })),
    onSuccess: () => {
      void message.success(rule ? t('rules.updated') : t('rules.created'))
      onSaved()
      onClose()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const submit = (v: FormValues) => {
    const webhookUrl = v.channels.includes('webhook') ? v.webhookUrl.trim() || null : null
    if (!v.userIds.length && !v.roleKeys.length && !v.emails.length && !webhookUrl) {
      void message.error(t('rules.form.recipientsRequired'))
      return
    }
    const has = (k: keyof NotificationRule['conditions']) => CONDITION_FIELDS[v.eventType].includes(k)
    const quietHours: QuietHours | null = v.quietEnabled && v.quiet ? { start: v.quiet[0].format(HHMM), end: v.quiet[1].format(HHMM) } : null
    save.mutate({
      name: v.name.trim(),
      eventType: v.eventType,
      enabled: v.enabled,
      projectId: v.projectId ?? null,
      conditions: {
        minSeverity: has('minSeverity') ? (v.minSeverity ?? null) : null,
        alarmTypes: has('alarmTypes') ? v.alarmTypes : [],
        offlineMinutes: has('offlineMinutes') ? (v.offlineMinutes ?? null) : null,
        batteryBelowPct: has('batteryBelowPct') ? (v.batteryBelowPct ?? null) : null,
      },
      channels: v.channels,
      recipients: { userIds: v.userIds, roleKeys: v.roleKeys, emails: v.emails, webhookUrl },
      quietHours,
      throttleMinutes: v.throttleMinutes ?? 0,
    })
  }

  return (
    <Form<FormValues> form={form} layout="vertical" requiredMark="optional" initialValues={initial(rule, scopeProject)} onFinish={submit}>
      <Form.Item name="name" label={t('rules.form.name')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
        <Input placeholder={t('rules.form.namePlaceholder')} maxLength={120} />
      </Form.Item>
      <Form.Item name="eventType" label={t('rules.form.eventType')} rules={[{ required: true }]}>
        <Select options={options('notificationEventType', ENUM_VALUES.notificationEventType)} />
      </Form.Item>
      <Form.Item name="projectId" label={t('rules.form.project')}>
        <Select allowClear placeholder={t('rules.form.allProjects')} options={(user?.projects ?? []).map((p) => ({ value: p.id, label: p.name }))} />
      </Form.Item>

      <h3 style={{ margin: '8px 0 12px' }}>{t('rules.form.conditions')}</h3>
      {fields.length === 0 && <p className="muted">{t('rules.form.noConditions')}</p>}
      {fields.includes('minSeverity') && (
        <Form.Item name="minSeverity" label={t('rules.form.minSeverity')}>
          <Select allowClear placeholder={t('rules.form.anySeverity')} options={options('alarmSeverity', ENUM_VALUES.alarmSeverity)} />
        </Form.Item>
      )}
      {fields.includes('alarmTypes') && (
        <Form.Item name="alarmTypes" label={t('rules.form.alarmTypes')} extra={t('rules.form.alarmTypesHint')}>
          <Select mode="multiple" allowClear options={options('alarmType', ENUM_VALUES.alarmType)} />
        </Form.Item>
      )}
      {fields.includes('offlineMinutes') && (
        <Form.Item name="offlineMinutes" label={t('rules.form.offlineMinutes')} rules={[{ required: true, type: 'number', message: t('messages.required') }]}>
          <InputNumber min={1} style={{ width: 200 }} />
        </Form.Item>
      )}
      {fields.includes('batteryBelowPct') && (
        <Form.Item name="batteryBelowPct" label={t('rules.form.batteryBelowPct')} rules={[{ required: true, type: 'number', message: t('messages.required') }]}>
          <InputNumber min={1} max={100} style={{ width: 200 }} />
        </Form.Item>
      )}

      <h3 style={{ margin: '8px 0 12px' }}>{t('rules.form.channels')}</h3>
      <Form.Item name="channels" rules={[{ required: true, type: 'array', min: 1, message: t('rules.form.channelsRequired') }]}>
        <Checkbox.Group className="ntf-chip-row" options={options('notificationChannelType', CHANNEL_TYPES)} />
      </Form.Item>

      <h3 style={{ margin: '8px 0 12px' }}>{t('rules.form.recipients')}</h3>
      <Form.Item name="userIds" label={t('rules.form.users')}>
        <Select mode="multiple" allowClear showSearch={{ optionFilterProp: 'label' }} loading={users.isPending} options={(users.data?.items ?? []).map((u) => ({ value: u.id, label: u.name }))} />
      </Form.Item>
      <Form.Item name="roleKeys" label={t('rules.form.roles')}>
        <Select mode="multiple" allowClear options={options('roleKey', ENUM_VALUES.roleKey)} />
      </Form.Item>
      <Form.Item
        name="emails"
        label={t('rules.form.emails')}
        rules={[{ validator: (_, v: string[] | undefined) => ((v ?? []).every((e) => EMAIL.test(e)) ? Promise.resolve() : Promise.reject(new Error(t('messages.invalidEmail')))) }]}
      >
        <Select mode="tags" tokenSeparators={[',', ' ', ';']} open={false} placeholder={t('rules.form.emailsPlaceholder')} />
      </Form.Item>
      {channels.includes('webhook') && (
        <Form.Item name="webhookUrl" label={t('rules.form.webhookUrl')} rules={[{ required: true, message: t('messages.required') }, { pattern: URL_RE, message: t('rules.form.webhookInvalid') }]}>
          <Input placeholder="https://" />
        </Form.Item>
      )}

      <h3 style={{ margin: '8px 0 12px' }}>{t('rules.form.quietHours')}</h3>
      <Form.Item name="quietEnabled" valuePropName="checked" extra={t('rules.form.quietHoursHint')}>
        <Switch aria-label={t('rules.form.quietHours')} />
      </Form.Item>
      {quietEnabled && (
        <Form.Item name="quiet" label={t('rules.form.quietRange')} rules={[{ required: true, message: t('messages.required') }]}>
          <TimePicker.RangePicker format={HHMM} minuteStep={5} allowClear={false} />
        </Form.Item>
      )}

      <Form.Item name="throttleMinutes" label={t('rules.form.throttle')} extra={t('rules.form.throttleHint')} rules={[{ required: true, type: 'number', message: t('messages.required') }]}>
        <InputNumber min={0} style={{ width: 200 }} />
      </Form.Item>
      <Form.Item name="enabled" label={t('rules.form.enabled')} valuePropName="checked">
        <Switch />
      </Form.Item>

      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        <Button onClick={onClose}>{t('actions.cancel')}</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {rule ? t('actions.saveChanges') : t('actions.create')}
        </Button>
      </div>
    </Form>
  )
}

/** Drawer form to create (`rule === 'new'`) or edit a notification rule. */
export function RuleDrawer({ rule, onClose, onSaved }: { rule: NotificationRule | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation('notifications')
  return (
    <Drawer open={rule !== null} onClose={onClose} size={560} destroyOnHidden title={rule === 'new' ? t('rules.new') : t('rules.edit')}>
      {rule !== null && <RuleForm rule={rule === 'new' ? null : rule} onClose={onClose} onSaved={onSaved} />}
    </Drawer>
  )
}
