import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Form, Modal, Select, Switch, Input } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ReportFormat, ReportFrequency, ReportSchedule, ReportType } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'

interface Values {
  name: string
  type: ReportType
  format: ReportFormat
  frequency: ReportFrequency
  projectId: string | null
  recipients: string[]
  enabled: boolean
}

const ALL = '__all__' // Select options cannot have a null value; the form stores null for "all projects"
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Create (no `schedule`) or edit a report schedule. */
export function ScheduleModal({ open, schedule, onClose }: { open: boolean; schedule: ReportSchedule | null; onClose: () => void }) {
  const { t } = useTranslation('reports')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const projects = useSession((s) => s.user?.projects ?? [])
  const [form] = Form.useForm<Values>()

  const save = useMutation({
    mutationFn: (v: Values) =>
      schedule
        ? unwrap(api.PATCH('/report-schedules/{scheduleId}', { params: { path: { scheduleId: schedule.id } }, body: v }))
        : unwrap(api.POST('/report-schedules', { body: v })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['report-schedules'] })
      void message.success(schedule ? t('schedules.updated') : t('schedules.created'))
      onClose()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const initial: Values = schedule
    ? { name: schedule.name, type: schedule.type, format: schedule.format, frequency: schedule.frequency, projectId: schedule.projectId, recipients: schedule.recipients, enabled: schedule.enabled }
    : { name: '', type: 'leak_summary', format: 'pdf', frequency: 'weekly', projectId: null, recipients: [], enabled: true }

  return (
    <Modal
      open={open}
      title={schedule ? t('schedules.form.editTitle') : t('schedules.form.createTitle')}
      okText={schedule ? t('actions.saveChanges', { ns: 'common' }) : t('actions.createSchedule')}
      cancelText={t('actions.cancel', { ns: 'common' })}
      confirmLoading={save.isPending}
      onOk={() => void form.validateFields().then((v) => save.mutate(v))}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form<Values> form={form} layout="vertical" preserve={false} initialValues={initial} requiredMark={false}>
        <Form.Item name="name" label={t('schedules.form.name')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
          <Input placeholder={t('schedules.form.namePlaceholder')} maxLength={80} />
        </Form.Item>
        <Form.Item name="type" label={t('schedules.columns.type')} rules={[{ required: true }]}>
          <Select options={options('reportType', ENUM_VALUES.reportType)} />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item name="format" label={t('schedules.columns.format')} rules={[{ required: true }]}>
            <Select options={options('reportFormat', ENUM_VALUES.reportFormat)} />
          </Form.Item>
          <Form.Item name="frequency" label={t('schedules.columns.frequency')} rules={[{ required: true }]}>
            <Select options={options('reportFrequency', ENUM_VALUES.reportFrequency)} />
          </Form.Item>
        </div>
        <Form.Item name="projectId" label={t('schedules.form.project')} getValueProps={(v: string | null) => ({ value: v ?? ALL })} normalize={(v: string) => (v === ALL ? null : v)}>
          <Select options={[{ value: ALL, label: t('labels.allProjects') }, ...projects.map((p) => ({ value: p.id, label: p.name }))]} />
        </Form.Item>
        <Form.Item
          name="recipients"
          label={t('schedules.form.recipients')}
          rules={[
            { required: true, type: 'array', min: 1, message: t('schedules.form.recipientsRequired') },
            { validator: (_, v: string[] | undefined) => ((v ?? []).every((x) => EMAIL.test(x)) ? Promise.resolve() : Promise.reject(new Error(t('messages.invalidEmail')))) },
          ]}
        >
          <Select mode="tags" tokenSeparators={[',', ' ', ';']} open={false} suffix={null} placeholder={t('schedules.form.recipientsPlaceholder')} />
        </Form.Item>
        <Form.Item name="enabled" label={t('schedules.form.enabled')} valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  )
}
