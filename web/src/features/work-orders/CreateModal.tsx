import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, DatePicker, Form, Input, Modal, Select } from 'antd'
import type { Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { WorkOrderPriority, WorkOrderType } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'
import { useAssignees } from './shared'

interface FormValues {
  title: string
  type: WorkOrderType
  priority: WorkOrderPriority
  projectId: string
  assigneeId?: string
  dueAt?: Dayjs
  description?: string
  leakPointId?: string
  deviceId?: string
}

export function CreateModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation('workOrders')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<FormValues>()
  const projectId = useSession((s) => s.projectId)
  const projects = useSession((s) => s.user?.projects ?? [])
  const { options: userOptions } = useAssignees()
  const [deviceTerm, setDeviceTerm] = useState('')

  useEffect(() => {
    if (open) form.setFieldsValue({ type: 'inspection', priority: 'medium', projectId: projectId ?? (projects.length === 1 ? projects[0].id : undefined) })
  }, [open, form, projectId, projects])

  const watchedProject = Form.useWatch('projectId', form)
  const scope = projectId ?? watchedProject
  const leaks = useQuery({ queryKey: ['leak-points', 'options', scope], queryFn: () => unwrap(api.GET('/leak-points', { params: { query: { status: ['suspected', 'confirmed'], pageSize: 200, ...(scope ? { projectId: scope } : {}) } } })), enabled: open })
  const devices = useQuery({ queryKey: ['devices', 'options', scope, deviceTerm], queryFn: () => unwrap(api.GET('/devices', { params: { query: { q: deviceTerm || undefined, pageSize: 30, ...(scope ? { projectId: scope } : {}) } } })), enabled: open, placeholderData: (p) => p })

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      unwrap(api.POST('/work-orders', { body: { title: v.title.trim(), type: v.type, priority: v.priority, projectId: v.projectId ?? projectId!, assigneeId: v.assigneeId ?? null, dueAt: v.dueAt ? v.dueAt.endOf('day').toISOString() : null, description: v.description?.trim() || null, leakPointId: v.leakPointId ?? null, deviceId: v.deviceId ?? null } })),
    onSuccess: (wo) => {
      void qc.invalidateQueries({ queryKey: ['work-orders'] })
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      void message.success(t('messages.created', { code: wo.code }))
      form.resetFields()
      onCreated(wo.id)
    },
    onError: (e) => void message.error(e instanceof Error && e.message ? e.message : t('messages.actionFailed')),
  })

  return (
    <Modal open={open} title={t('create.title')} okText={t('create.submit')} cancelText={t('actions.cancel')} onCancel={onClose} onOk={() => form.submit()} okButtonProps={{ loading: create.isPending }} width={640} destroyOnHidden forceRender>
      <Form<FormValues> form={form} layout="vertical" requiredMark="optional" onFinish={(v) => create.mutate(v)} style={{ marginTop: 16 }}>
        {!projectId && (
          <Form.Item name="projectId" label={t('fields.project')} rules={[{ required: true, message: t('messages.required') }]}>
            <Select placeholder={t('create.projectPlaceholder')} options={projects.map((p) => ({ value: p.id, label: p.name }))} />
          </Form.Item>
        )}
        <Form.Item name="title" label={t('fields.title')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
          <Input maxLength={120} />
        </Form.Item>
        <div className="wo-form-grid">
          <Form.Item name="type" label={t('fields.type')} rules={[{ required: true }]}>
            <Select options={options('workOrderType', ENUM_VALUES.workOrderType)} />
          </Form.Item>
          <Form.Item name="priority" label={t('fields.priority')} rules={[{ required: true }]}>
            <Select options={options('workOrderPriority', ENUM_VALUES.workOrderPriority)} />
          </Form.Item>
          <Form.Item name="assigneeId" label={t('fields.assigneeOptional')} extra={t('create.assigneeHint')}>
            <Select allowClear showSearch optionFilterProp="label" placeholder={t('create.assigneePlaceholder')} options={userOptions} />
          </Form.Item>
          <Form.Item name="dueAt" label={t('fields.dueAt')}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="description" label={t('fields.description')}>
          <Input.TextArea rows={3} maxLength={1000} />
        </Form.Item>
        <div className="wo-form-grid">
          <Form.Item name="leakPointId" label={t('fields.leakPoint')}>
            <Select allowClear showSearch optionFilterProp="label" placeholder={t('create.leakPlaceholder')} loading={leaks.isPending} options={(leaks.data?.items ?? []).map((l) => ({ value: l.id, label: `${l.code}${l.location.address ? ` - ${l.location.address}` : ''}` }))} />
          </Form.Item>
          <Form.Item name="deviceId" label={t('fields.device')}>
            <Select allowClear showSearch filterOption={false} onSearch={setDeviceTerm} placeholder={t('create.devicePlaceholder')} loading={devices.isFetching} options={(devices.data?.items ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  )
}
