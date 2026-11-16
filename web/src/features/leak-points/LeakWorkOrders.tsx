import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, DatePicker, Form, Input, Modal, Select } from 'antd'
import { Plus } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { LeakPoint, WorkOrderPriority, WorkOrderType } from '@/api/types'
import { linkTo } from '@/app/nav'
import { UserAvatar } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { useCan } from '@/stores/session'
import type { UserOption } from './LeakDrawer'

interface FormValues {
  title: string
  type: WorkOrderType
  priority: WorkOrderPriority
  assigneeId?: string
  dueAt?: { toISOString: () => string } | null
  description?: string
}

const defaults = (l: LeakPoint): { key: 'titleInspect' | 'titleRepair' | 'titleVerify'; type: WorkOrderType } => {
  if (l.status === 'confirmed') return { key: 'titleRepair', type: 'repair' }
  if (l.status === 'repaired') return { key: 'titleVerify', type: 'verification' }
  return { key: 'titleInspect', type: 'inspection' }
}

function CreateModal({ leak, users, open, onClose }: { leak: LeakPoint; users: UserOption[]; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('leakPoints')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<FormValues>()

  useEffect(() => {
    if (!open) return
    const d = defaults(leak)
    form.setFieldsValue({ title: t(`workOrders.${d.key}`, { code: leak.code }), type: d.type, priority: leak.status === 'confirmed' ? 'high' : 'medium', assigneeId: leak.assignee?.id })
  }, [open, leak, form, t])

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      unwrap(
        api.POST('/work-orders', {
          body: {
            title: v.title.trim(),
            type: v.type,
            priority: v.priority,
            projectId: leak.projectId,
            leakPointId: leak.id,
            assigneeId: v.assigneeId ?? null,
            dueAt: v.dueAt ? v.dueAt.toISOString() : null,
            description: v.description?.trim() || null,
            location: leak.location,
          },
        }),
      ),
    onSuccess: () => {
      void message.success(t('workOrders.created'))
      void qc.invalidateQueries({ queryKey: ['work-orders'] })
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      form.resetFields()
      onClose()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Modal open={open} onCancel={onClose} title={t('workOrders.modalTitle', { code: leak.code })} okText={t('actions.createWorkOrder')} cancelText={t('actions.cancel')} confirmLoading={create.isPending} onOk={() => form.submit()} destroyOnHidden={false} forceRender>
      <Form<FormValues> form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
        <Form.Item name="title" label={t('workOrders.title')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
          <Input maxLength={120} />
        </Form.Item>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Form.Item className="grow" name="type" label={t('workOrders.type')} rules={[{ required: true }]}>
            <Select options={options('workOrderType', ENUM_VALUES.workOrderType)} />
          </Form.Item>
          <Form.Item className="grow" name="priority" label={t('workOrders.priority')} rules={[{ required: true }]}>
            <Select options={options('workOrderPriority', ENUM_VALUES.workOrderPriority)} />
          </Form.Item>
        </div>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Form.Item className="grow" name="assigneeId" label={t('workOrders.assignee')}>
            <Select allowClear showSearch optionFilterProp="label" placeholder={t('edit.assigneePlaceholder')} options={users} />
          </Form.Item>
          <Form.Item className="grow" name="dueAt" label={t('workOrders.dueAt')}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="description" label={t('workOrders.description')}>
          <Input.TextArea rows={3} maxLength={500} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

/** Work orders raised for one leak point, and the form to raise another. */
export function LeakWorkOrders({ leak, users, creating, setCreating }: { leak: LeakPoint; users: UserOption[]; creating: boolean; setCreating: (v: boolean) => void }) {
  const { t } = useTranslation('leakPoints')
  const canCreate = useCan('work_orders.write')
  const q = useQuery({ queryKey: ['work-orders', 'leak', leak.id], queryFn: () => unwrap(api.GET('/work-orders', { params: { query: { leakPointId: leak.id, pageSize: 50 } } })), retry: false })
  return (
    <div>
      <div className="leak-section__head">
        <h3 className="leak-section__title">{t('sections.workOrders')}</h3>
        {canCreate && (
          <Button size="small" icon={<Plus size={14} />} onClick={() => setCreating(true)}>
            {t('actions.createWorkOrder')}
          </Button>
        )}
      </div>
      {q.isError || (q.data && q.data.items.length === 0) ? (
        <EmptyState compact title={t('workOrders.empty')} />
      ) : (
        <Async query={q} rows={2} compact>
          {(d) =>
            d.items.map((w) => (
              <div key={w.id} className="leak-wo">
                <Link to={linkTo.workOrder(w.id)} style={{ fontWeight: 500 }}>{w.code}</Link>
                <span className="grow truncate">{w.title}</span>
                <StatusBadge group="workOrderStatus" value={w.status} />
                <UserAvatar name={w.assignee?.name} size={20} />
              </div>
            ))
          }
        </Async>
      )}
      <CreateModal leak={leak} users={users} open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
