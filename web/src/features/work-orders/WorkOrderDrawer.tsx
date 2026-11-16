import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import dayjs, { type Dayjs } from 'dayjs'
import { App, Button, DatePicker, Drawer, Dropdown, Form, Input, Select } from 'antd'
import { Ban, MoreHorizontal, Pencil, Trash2, Undo2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { WorkOrder, WorkOrderPriority } from '@/api/types'
import { linkTo } from '@/app/nav'
import { useConfirmDelete } from '@/components/DataTable'
import { DescList, UserAvatar } from '@/components/Layout'
import { MapView } from '@/components/MapView'
import { Async } from '@/components/States'
import { ENUM_VALUES, EnumTag, StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { ActivityTimeline } from './ActivityTimeline'
import { NEXT, useAssignees, useCanAdvance, useWorkOrderActions } from './shared'
import { DueText } from './Board'

const CLOSED = ['verified', 'cancelled']

interface EditValues {
  title: string
  description?: string
  priority: WorkOrderPriority
  assigneeId?: string
  dueAt?: Dayjs | null
}

function EditForm({ wo, onDone }: { wo: WorkOrder; onDone: () => void }) {
  const { t } = useTranslation('workOrders')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const { options: userOptions } = useAssignees()
  const save = useMutation({
    mutationFn: (v: EditValues) => unwrap(api.PATCH('/work-orders/{workOrderId}', { params: { path: { workOrderId: wo.id } }, body: { title: v.title.trim(), description: v.description?.trim() || null, priority: v.priority, assigneeId: v.assigneeId ?? null, dueAt: v.dueAt ? v.dueAt.endOf('day').toISOString() : null } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['work-orders'] })
      void message.success(t('messages.saved'))
      onDone()
    },
    onError: (e) => void message.error(e instanceof Error && e.message ? e.message : t('messages.actionFailed')),
  })
  return (
    <Form<EditValues> layout="vertical" initialValues={{ title: wo.title, description: wo.description ?? '', priority: wo.priority, assigneeId: wo.assignee?.id, dueAt: wo.dueAt ? dayjs(wo.dueAt) : null }} onFinish={(v) => save.mutate(v)}>
      <Form.Item name="title" label={t('fields.title')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
        <Input maxLength={120} />
      </Form.Item>
      <Form.Item name="description" label={t('fields.description')}>
        <Input.TextArea rows={3} maxLength={1000} />
      </Form.Item>
      <div className="wo-form-grid">
        <Form.Item name="priority" label={t('fields.priority')}>
          <Select options={options('workOrderPriority', ENUM_VALUES.workOrderPriority)} />
        </Form.Item>
        <Form.Item name="assigneeId" label={t('fields.assignee')}>
          <Select allowClear showSearch optionFilterProp="label" placeholder={t('labels.unassigned')} options={userOptions} />
        </Form.Item>
        <Form.Item name="dueAt" label={t('fields.dueAt')}>
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button onClick={onDone}>{t('actions.cancel')}</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>{t('actions.saveChanges')}</Button>
      </div>
    </Form>
  )
}

function LocationMap({ wo }: { wo: WorkOrder }) {
  const { t } = useTranslation('workOrders')
  const loc = wo.location
  const leak = useQuery({ queryKey: ['leak-points', wo.leakPointId], queryFn: () => unwrap(api.GET('/leak-points/{leakPointId}', { params: { path: { leakPointId: wo.leakPointId! } } })), enabled: !!wo.leakPointId })
  const device = useQuery({ queryKey: ['devices', wo.device?.id], queryFn: () => unwrap(api.GET('/devices/{deviceId}', { params: { path: { deviceId: wo.device!.id } } })), enabled: !!wo.device && !wo.leakPointId })
  if (!loc) return null
  const d = device.data
  return (
    <div className="wo-map" aria-label={t('map')}>
      <MapView
        leaks={leak.data ? [{ id: leak.data.id, code: leak.data.code, status: leak.data.status, location: leak.data.location }] : undefined}
        devices={d ? [{ id: d.id, name: d.name, serialNumber: d.serialNumber, type: d.type, status: d.status, lat: d.location.lat, lng: d.location.lng, batteryPct: d.batteryPct, signalDbm: d.network.signalDbm, leakScore: d.leakScore, groupId: d.groupId ?? null, zoneId: d.zoneId ?? null }] : undefined}
        legend={wo.leakPointId ? ['leaks'] : ['devices']}
        fitKey={wo.id}
        focus={{ lat: loc.lat, lng: loc.lng, zoom: 16 }}
        initialView={{ center: { lat: loc.lat, lng: loc.lng }, zoom: 15 }}
        showBasemapSwitch={false}
        cluster={false}
      />
    </div>
  )
}

function Body({ wo }: { wo: WorkOrder }) {
  const { t } = useTranslation('workOrders')
  const f = useFormat()
  const canWrite = useCan('work_orders.write')
  const [editing, setEditing] = useState(false)
  const editable = canWrite && !CLOSED.includes(wo.status)
  return (
    <div className="stack" style={{ gap: 20 }}>
      <section>
        <div className="row row--between" style={{ marginBottom: 8 }}>
          <h3 className="wo-h">{t('sections.details')}</h3>
          {editable && !editing && <Button size="small" icon={<Pencil size={13} />} onClick={() => setEditing(true)}>{t('actions.edit')}</Button>}
        </div>
        {editing ? (
          <EditForm wo={wo} onDone={() => setEditing(false)} />
        ) : (
          <DescList
            columns={2}
            items={[
              { label: t('fields.title'), value: wo.title },
              { label: t('fields.type'), value: <EnumTag group="workOrderType" value={wo.type} /> },
              { label: t('fields.description'), value: wo.description },
              { label: t('fields.priority'), value: <StatusBadge group="workOrderPriority" value={wo.priority} variant="plain" /> },
              { label: t('fields.assignee'), value: wo.assignee ? <UserAvatar name={wo.assignee.name} /> : <span className="faint">{t('labels.unassigned')}</span> },
              { label: t('fields.createdBy'), value: <UserAvatar name={wo.createdBy.name} /> },
              { label: t('fields.createdAt'), value: f.dateTime(wo.createdAt) },
              { label: t('fields.dueAt'), value: wo.dueAt ? <span className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{f.date(wo.dueAt)}<DueText wo={wo} /></span> : null },
              { label: t('fields.startedAt'), value: wo.startedAt ? f.dateTime(wo.startedAt) : null },
              { label: t('fields.completedAt'), value: wo.completedAt ? f.dateTime(wo.completedAt) : null },
              { label: t('fields.verifiedAt'), value: wo.verifiedAt ? f.dateTime(wo.verifiedAt) : null },
              { label: t('fields.leakPoint'), value: wo.leakPointId ? <Link to={linkTo.leakPoint(wo.leakPointId)}>{wo.leakPointCode ?? wo.leakPointId}</Link> : null },
              { label: t('fields.device'), value: wo.device ? <Link to={linkTo.device(wo.device.id)}>{wo.device.name}</Link> : null },
              { label: t('fields.address'), value: wo.location?.address },
            ]}
          />
        )}
      </section>
      {wo.location && <LocationMap wo={wo} />}
      <section>
        <h3 className="wo-h" style={{ marginBottom: 12 }}>{t('sections.activity')}</h3>
        <ActivityTimeline wo={wo} />
      </section>
    </div>
  )
}

/** Detail drawer for one work order. Opens when `id` is set. */
export function WorkOrderDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation('workOrders')
  const { message, modal } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('work_orders.write')
  const canAdvance = useCanAdvance()
  const confirmDelete = useConfirmDelete()
  const { advance, transition, assignModal, pendingId } = useWorkOrderActions()
  const q = useQuery({ queryKey: ['work-orders', id], queryFn: () => unwrap(api.GET('/work-orders/{workOrderId}', { params: { path: { workOrderId: id! } } })), enabled: !!id })
  const wo = q.data

  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/work-orders/{workOrderId}', { params: { path: { workOrderId: id! } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['work-orders'] })
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      void message.success(t('done.deleted'))
      onClose()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  /** Ask for a required reason, then run the transition. The dialog stays open while the reason is empty. */
  const withReason = (to: 'cancelled' | 'in_progress', key: 'cancel' | 'sendBack') => {
    let reason = ''
    modal.confirm({
      title: t(`${key}.title`, { code: wo?.code }),
      content: (
        <div className="stack" style={{ gap: 8 }}>
          <span className="muted">{t(`${key}.body`)}</span>
          <Input.TextArea rows={3} autoFocus aria-label={t('reason')} placeholder={t('reason')} onChange={(e) => { reason = e.target.value }} />
        </div>
      ),
      okText: t(`${key}.confirm`),
      okButtonProps: { danger: to === 'cancelled' },
      cancelText: t('actions.cancel'),
      onOk: async () => {
        if (!reason.trim()) {
          void message.warning(t('reasonRequired'))
          return Promise.reject(new Error('reason required'))
        }
        await transition.mutateAsync({ id: id!, to, note: reason.trim() })
      },
    })
  }

  const next = wo ? NEXT[wo.status] : undefined
  const menu = wo
    ? [
        ...(canWrite && wo.status === 'completed' ? [{ key: 'back', icon: <Undo2 size={14} />, label: t('sendBack.action') }] : []),
        ...(canWrite && ['open', 'assigned', 'in_progress'].includes(wo.status) ? [{ key: 'cancel', icon: <Ban size={14} />, label: t('cancel.action'), danger: true }] : []),
        ...(canWrite ? [{ key: 'delete', icon: <Trash2 size={14} />, label: t('delete'), danger: true }] : []),
      ]
    : []

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      size={720}
      mask={false}
      destroyOnHidden
      title={
        wo ? (
          <span className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <span className="num">{wo.code}</span>
            <StatusBadge group="workOrderStatus" value={wo.status} />
            {wo.overdue && (
              <span className="wo-due wo-due--overdue row" style={{ gap: 4 }}>
                <TriangleAlert size={14} />
                {t('overdue')}
              </span>
            )}
          </span>
        ) : ' '
      }
      extra={
        wo && (
          <span className="row">
            {next && canAdvance(wo) && (
              <Button type="primary" loading={pendingId === wo.id} onClick={() => advance(wo)}>
                {t(`next.${wo.status}`)}
              </Button>
            )}
            {menu.length > 0 && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: menu,
                  onClick: ({ key }) => {
                    if (key === 'back') withReason('in_progress', 'sendBack')
                    else if (key === 'cancel') withReason('cancelled', 'cancel')
                    else confirmDelete(wo.code, () => remove.mutateAsync())
                  },
                }}
              >
                <Button icon={<MoreHorizontal size={16} />} aria-label={t('actions.more')} />
              </Dropdown>
            )}
          </span>
        )
      }
    >
      {id && (
        <Async query={q} rows={10}>
          {(w) => <Body key={w.id} wo={w} />}
        </Async>
      )}
      {assignModal}
    </Drawer>
  )
}
