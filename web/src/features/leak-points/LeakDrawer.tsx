import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Drawer, Form, Input, InputNumber, Modal, Select, Steps } from 'antd'
import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, ApiError, unwrap } from '@/api/client'
import type { LeakPoint, LeakStatus, PipeMaterial } from '@/api/types'
import { linkTo } from '@/app/nav'
import { useConfirmDelete } from '@/components/DataTable'
import { DescList, TimeAgo, UserAvatar } from '@/components/Layout'
import { Async } from '@/components/States'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { LeakTimeline } from './LeakTimeline'
import { LeakWorkOrders } from './LeakWorkOrders'

export type UserOption = { value: string; label: string }

type Action = 'confirm' | 'dismissFalse' | 'repair' | 'dismiss' | 'reopen' | 'restore'
const ACTIONS: Record<LeakStatus, { key: Action; to: LeakStatus }[]> = {
  suspected: [
    { key: 'confirm', to: 'confirmed' },
    { key: 'dismissFalse', to: 'dismissed' },
  ],
  confirmed: [
    { key: 'repair', to: 'repaired' },
    { key: 'dismiss', to: 'dismissed' },
  ],
  repaired: [{ key: 'reopen', to: 'confirmed' }],
  dismissed: [{ key: 'restore', to: 'suspected' }],
}
/** Reasons that others will want to read later, so a note is mandatory. */
const NOTE_REQUIRED: Action[] = ['dismissFalse', 'dismiss', 'reopen']

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="leak-section">
      <h3 className="leak-section__title">{title}</h3>
      {children}
    </section>
  )
}

function Progress({ leak }: { leak: LeakPoint }) {
  const { t } = useTranslation('leakPoints')
  const f = useFormat()
  if (leak.status === 'dismissed') return <Alert type="info" showIcon title={t('progress.dismissed')} />
  const current = { suspected: 0, confirmed: 1, repaired: 3, dismissed: 0 }[leak.status]
  const at = (iso: string | null) => (iso ? f.dateTime(iso) : t('progress.pending'))
  return (
    <Steps
      size="small"
      current={current}
      items={[
        { title: t('enums:leakStatus.suspected'), content: at(leak.detectedAt) },
        { title: t('enums:leakStatus.confirmed'), content: at(leak.confirmedAt) },
        { title: t('enums:leakStatus.repaired'), content: at(leak.repairedAt) },
      ]}
    />
  )
}

function TransitionModal({ leak, action, onClose }: { leak: LeakPoint; action: { key: Action; to: LeakStatus } | null; onClose: () => void }) {
  const { t } = useTranslation('leakPoints')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<{ note?: string }>()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['leak-points'] })
    void qc.invalidateQueries({ queryKey: ['devices'] })
    void qc.invalidateQueries({ queryKey: ['alarms'] })
  }
  const run = useMutation({
    mutationFn: (v: { to: LeakStatus; note?: string }) => unwrap(api.POST('/leak-points/{leakPointId}/transition', { params: { path: { leakPointId: leak.id } }, body: { to: v.to, note: v.note?.trim() || undefined } })),
    onSuccess: () => {
      void message.success(t(`transition.done.${action?.key ?? 'confirm'}`))
      form.resetFields()
      refresh()
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        void message.error(t('transition.conflict'))
        refresh()
        onClose()
      } else void message.error(t('messages.actionFailed'))
    },
  })
  const required = !!action && NOTE_REQUIRED.includes(action.key)
  return (
    <Modal
      open={!!action}
      title={action ? t(`transition.${action.key}`) : ''}
      okText={action ? t(`transition.${action.key}`) : ''}
      cancelText={t('actions.cancel')}
      confirmLoading={run.isPending}
      onCancel={() => { form.resetFields(); onClose() }}
      onOk={() => form.submit()}
      destroyOnHidden
      forceRender
    >
      <Form form={form} layout="vertical" onFinish={(v) => action && run.mutate({ to: action.to, note: v.note })}>
        <Form.Item name="note" label={required ? t('transition.note') : t('transition.noteOptional')} rules={required ? [{ required: true, whitespace: true, message: t('transition.noteRequired') }] : []}>
          <Input.TextArea rows={3} maxLength={500} placeholder={t('transition.notePlaceholder')} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

interface EditValues {
  estimatedLossLpm: number | null
  pipeMaterial: PipeMaterial | null
  pipeDiameterMm: number | null
  assigneeId: string | null
  notes: string | null
}

function Details({ leak, users }: { leak: LeakPoint; users: UserOption[] }) {
  const { t } = useTranslation('leakPoints')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const f = useFormat()
  const canWrite = useCan('leak_points.write')
  const [editing, setEditing] = useState(false)
  const [form] = Form.useForm<EditValues>()
  const save = useMutation({
    mutationFn: (v: EditValues) =>
      unwrap(api.PATCH('/leak-points/{leakPointId}', { params: { path: { leakPointId: leak.id } }, body: { estimatedLossLpm: v.estimatedLossLpm ?? null, pipeMaterial: v.pipeMaterial ?? null, pipeDiameterMm: v.pipeDiameterMm ?? null, assigneeId: v.assigneeId ?? null, notes: v.notes?.trim() || null } })),
    onSuccess: () => {
      void message.success(t('edit.saved'))
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      setEditing(false)
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  // Keep the current assignee selectable even when the user list is empty or still loading.
  const assigneeOptions = leak.assignee && !users.some((u) => u.value === leak.assignee!.id) ? [{ value: leak.assignee.id, label: leak.assignee.name }, ...users] : users

  const startEdit = () => {
    form.setFieldsValue({ estimatedLossLpm: leak.estimatedLossLpm, pipeMaterial: leak.pipeMaterial, pipeDiameterMm: leak.pipeDiameterMm, assigneeId: leak.assignee?.id ?? null, notes: leak.notes })
    setEditing(true)
  }

  const head = (
    <div className="leak-section__head">
      <h3 className="leak-section__title">{t('sections.details')}</h3>
      {canWrite && !editing && (
        <Button size="small" icon={<Pencil size={14} />} onClick={startEdit}>
          {t('actions.edit')}
        </Button>
      )}
    </div>
  )

  if (editing) {
    return (
      <div>
        {head}
        <Form<EditValues> form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
          <Form.Item name="estimatedLossLpm" label={`${t('fields.estimatedLoss')} (L/min)`}>
            <InputNumber style={{ width: '100%' }} min={0} />
          </Form.Item>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Form.Item className="grow" name="pipeMaterial" label={t('fields.pipeMaterial')}>
              <Select allowClear options={options('pipeMaterial', ENUM_VALUES.pipeMaterial)} />
            </Form.Item>
            <Form.Item className="grow" name="pipeDiameterMm" label={t('fields.pipeDiameter')}>
              <InputNumber style={{ width: '100%' }} min={0} />
            </Form.Item>
          </div>
          <Form.Item name="assigneeId" label={t('columns.assignee')}>
            <Select allowClear showSearch optionFilterProp="label" placeholder={t('edit.assigneePlaceholder')} options={assigneeOptions} />
          </Form.Item>
          <Form.Item name="notes" label={t('labels.notes')}>
            <Input.TextArea rows={3} maxLength={500} />
          </Form.Item>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => setEditing(false)}>{t('actions.cancel')}</Button>
            <Button type="primary" htmlType="submit" loading={save.isPending}>
              {t('actions.saveChanges')}
            </Button>
          </div>
        </Form>
      </div>
    )
  }

  return (
    <div>
      {head}
      <DescList
        columns={2}
        items={[
          { label: t('labels.address'), value: leak.location.address },
          { label: t('labels.coordinates'), value: f.coords(leak.location.lat, leak.location.lng) },
          { label: t('labels.zone'), value: leak.zoneName },
          { label: t('fields.pipeLink'), value: leak.pipeId ? <Link to={linkTo.pipe(leak.pipeId)}>{t('fields.viewPipe')}</Link> : null },
          { label: t('columns.pipe'), value: leak.pipeMaterial ? `${label('pipeMaterial', leak.pipeMaterial)} DN${leak.pipeDiameterMm ?? '—'}` : null },
          { label: t('fields.source'), value: label('leakSource', leak.source) },
          { label: t('fields.confidence'), value: f.percent(leak.confidencePct) },
          { label: t('fields.estimatedLoss'), value: leak.estimatedLossLpm == null ? null : `${f.number(leak.estimatedLossLpm, 1)} L/min` },
          { label: t('fields.detectedAt'), value: <TimeAgo iso={leak.detectedAt} /> },
          { label: t('fields.confirmedAt'), value: <TimeAgo iso={leak.confirmedAt} /> },
          { label: t('fields.repairedAt'), value: <TimeAgo iso={leak.repairedAt} /> },
          { label: t('columns.assignee'), value: leak.assignee ? <UserAvatar name={leak.assignee.name} size={22} /> : null },
          { label: t('labels.notes'), value: leak.notes },
        ]}
      />
    </div>
  )
}

function Evidence({ leak }: { leak: LeakPoint }) {
  const { t } = useTranslation('leakPoints')
  if (!leak.correlationId && leak.devices.length === 0) return <p className="muted">{t('evidence.none')}</p>
  return (
    <div className="leak-links">
      {leak.correlationId && (
        <div>
          <span className="muted">{t('evidence.correlation')}: </span>
          <Link to={linkTo.correlation(leak.correlationId)}>{t('evidence.openCorrelation')}</Link>
        </div>
      )}
      {leak.devices.length > 0 && (
        <div>
          <span className="muted">{t('evidence.sensors')}: </span>
          {leak.devices.map((d, i) => (
            <span key={d.id}>
              {i > 0 && ', '}
              <Link to={linkTo.device(d.id)}>{d.name}</Link>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Detail drawer for one leak point. Opens when `leakId` is set. */
export function LeakDrawer({ leakId, onClose }: { leakId: string | null; onClose: () => void }) {
  const { t } = useTranslation('leakPoints')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('leak_points.write')
  const confirmDelete = useConfirmDelete()
  const [action, setAction] = useState<{ key: Action; to: LeakStatus } | null>(null)
  const [creating, setCreating] = useState(false)

  const q = useQuery({ queryKey: ['leak-points', leakId], queryFn: () => unwrap(api.GET('/leak-points/{leakPointId}', { params: { path: { leakPointId: leakId! } } })), enabled: !!leakId })
  const usersQ = useQuery({ queryKey: ['users', 'options', 'active'], queryFn: () => unwrap(api.GET('/users', { params: { query: { status: ['active'], pageSize: 200 } } })), enabled: !!leakId, staleTime: 300_000, retry: false })
  const users: UserOption[] = (usersQ.data?.items ?? []).map((u) => ({ value: u.id, label: u.name }))

  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/leak-points/{leakPointId}', { params: { path: { leakPointId: id } } })),
    onSuccess: () => {
      void message.success(t('delete.done'))
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      onClose()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const leak = q.data

  return (
    <Drawer
      open={!!leakId}
      onClose={onClose}
      size={640}
      mask={false}
      destroyOnHidden
      title={leak ? <span className="row" style={{ gap: 10 }}>{leak.code}<StatusBadge group="leakStatus" value={leak.status} /></span> : ' '}
      extra={
        leak &&
        canWrite && (
          <Button danger icon={<Trash2 size={15} />} loading={remove.isPending} onClick={() => confirmDelete(leak.code, () => remove.mutateAsync(leak.id))}>
            {t('actions.delete')}
          </Button>
        )
      }
    >
      {leakId && (
        <Async query={q} rows={10}>
          {(l) => (
            <div>
              <Section title={t('sections.progress')}>
                <Progress leak={l} />
                {canWrite && (
                  <div className="leak-actions">
                    {ACTIONS[l.status].map((a, i) => (
                      <Button key={a.key} type={i === 0 && a.key !== 'dismissFalse' ? 'primary' : 'default'} onClick={() => setAction(a)}>
                        {t(`transition.${a.key}`)}
                      </Button>
                    ))}
                  </div>
                )}
              </Section>
              <div className="leak-section">
                <Details leak={l} users={users} />
              </div>
              <Section title={t('sections.evidence')}>
                <Evidence leak={l} />
              </Section>
              <div className="leak-section">
                <LeakWorkOrders leak={l} users={users} creating={creating} setCreating={setCreating} />
              </div>
              <Section title={t('sections.timeline')}>
                <LeakTimeline leakId={l.id} />
              </Section>
              <TransitionModal leak={l} action={action} onClose={() => setAction(null)} />
            </div>
          )}
        </Async>
      )}
    </Drawer>
  )
}
