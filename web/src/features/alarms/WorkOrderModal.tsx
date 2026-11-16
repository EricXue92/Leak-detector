import { useMutation } from '@tanstack/react-query'
import { App, DatePicker, Form, Input, Modal, Select } from 'antd'
import type { Dayjs } from 'dayjs'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Alarm, AlarmSeverity, WorkOrderPriority, WorkOrderType } from '@/api/types'
import { linkTo } from '@/app/nav'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'

const PRIORITY: Record<AlarmSeverity, WorkOrderPriority> = { critical: 'urgent', warning: 'high', info: 'low' }

interface Values {
  title: string
  type: WorkOrderType
  priority: WorkOrderPriority
  dueAt?: Dayjs
  description?: string
}

/** Create a work order from an alarm, pre-filled from the alarm. */
export function WorkOrderModal({ alarm, open, onClose }: { alarm: Alarm; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('alarms')
  const { options, label } = useEnum()
  const { message } = App.useApp()
  const [form] = Form.useForm<Values>()

  useEffect(() => {
    if (!open) return
    const type = label('alarmType', alarm.type)
    form.setFieldsValue({
      title: alarm.device ? t('workOrder.titleDefault', { device: alarm.device.name, type }) : t('workOrder.titleDefaultNoDevice', { type }),
      type: 'inspection',
      priority: PRIORITY[alarm.severity],
      dueAt: undefined,
      description: alarm.message,
    })
  }, [open, alarm, form, label, t])

  const create = useMutation({
    mutationFn: (v: Values) =>
      unwrap(
        api.POST('/work-orders', {
          body: {
            title: v.title.trim(),
            type: v.type,
            priority: v.priority,
            projectId: alarm.projectId,
            description: v.description?.trim() || null,
            deviceId: alarm.device?.id ?? null,
            leakPointId: alarm.leakPointId,
            dueAt: v.dueAt ? v.dueAt.toISOString() : null,
            location: alarm.location ?? undefined,
          },
        }),
      ),
    onSuccess: (wo) => {
      void message.success({
        content: (
          <span>
            {t('workOrder.done')} <Link to={linkTo.workOrder(wo.id)}>{t('workOrder.link')}</Link>
          </span>
        ),
        duration: 6,
      })
      onClose()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Modal open={open} title={t('workOrder.title')} onCancel={onClose} okText={t('actions.createWorkOrder')} cancelText={t('actions.cancel')} confirmLoading={create.isPending} onOk={() => form.submit()} destroyOnHidden forceRender>
      <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
        <Form.Item name="title" label={t('workOrder.titleField')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
          <Input />
        </Form.Item>
        <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
          <Form.Item name="type" label={t('workOrder.type')} className="grow">
            <Select options={options('workOrderType', ENUM_VALUES.workOrderType)} />
          </Form.Item>
          <Form.Item name="priority" label={t('workOrder.priority')} className="grow">
            <Select options={options('workOrderPriority', ENUM_VALUES.workOrderPriority)} />
          </Form.Item>
        </div>
        <Form.Item name="dueAt" label={t('workOrder.dueAt')}>
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="description" label={t('workOrder.description')}>
          <Input.TextArea rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
