import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Drawer, Form, Input, Modal, Select } from 'antd'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Alarm, DeviceMapItem } from '@/api/types'
import { linkTo } from '@/app/nav'
import { DescList, TimeAgo, UserAvatar } from '@/components/Layout'
import { MapView } from '@/components/MapView'
import { Async } from '@/components/States'
import { StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { WorkOrderModal } from './WorkOrderModal'

/** Small form asking for an optional note, used to acknowledge and to resolve. */
function NoteModal({ open, title, placeholder, okText, loading, onCancel, onOk }: { open: boolean; title: string; placeholder: string; okText: string; loading: boolean; onCancel: () => void; onOk: (note?: string) => void }) {
  const { t } = useTranslation('alarms')
  const [form] = Form.useForm<{ note?: string }>()
  return (
    <Modal open={open} title={title} okText={okText} cancelText={t('actions.cancel')} confirmLoading={loading} onCancel={onCancel} onOk={() => form.submit()} destroyOnHidden forceRender afterClose={() => form.resetFields()}>
      <Form form={form} layout="vertical" onFinish={(v) => onOk(v.note?.trim() || undefined)}>
        <Form.Item name="note" label={t('drawer.note')}>
          <Input.TextArea rows={3} placeholder={placeholder} autoFocus />
        </Form.Item>
      </Form>
    </Modal>
  )
}

function AlarmBody({ alarm }: { alarm: Alarm }) {
  const { t } = useTranslation('alarms')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const f = useFormat()
  const canWrite = useCan('alarms.write')
  const [ackOpen, setAckOpen] = useState(false)
  const [resolveOpen, setResolveOpen] = useState(false)
  const [woOpen, setWoOpen] = useState(false)
  const deviceId = alarm.device?.id

  const device = useQuery({ queryKey: ['devices', deviceId], queryFn: () => unwrap(api.GET('/devices/{deviceId}', { params: { path: { deviceId: deviceId! } } })), enabled: !!deviceId })
  const users = useQuery({ queryKey: ['users', 'options', 'active'], queryFn: () => unwrap(api.GET('/users', { params: { query: { status: ['active'], pageSize: 200 } } })), staleTime: 300_000, enabled: canWrite, retry: false })

  const mapDevice = useMemo<DeviceMapItem[]>(() => {
    const d = device.data
    if (!d) return []
    return [{ id: d.id, name: d.name, serialNumber: d.serialNumber, type: d.type, status: d.status, lat: d.location.lat, lng: d.location.lng, batteryPct: d.batteryPct, signalDbm: d.network.signalDbm, leakScore: d.leakScore, groupId: d.groupId, zoneId: d.zoneId }]
  }, [device.data])

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['alarms'] })
    void qc.invalidateQueries({ queryKey: ['dashboard'] })
  }
  const fail = () => void message.error(t('messages.actionFailed'))

  const ack = useMutation({
    mutationFn: (note?: string) => unwrap(api.POST('/alarms/{alarmId}/acknowledge', { params: { path: { alarmId: alarm.id } }, body: note ? { note } : {} })),
    onSuccess: () => { setAckOpen(false); refresh(); void message.success(t('ack.done')) },
    onError: fail,
  })
  const resolve = useMutation({
    mutationFn: (note?: string) => unwrap(api.POST('/alarms/{alarmId}/resolve', { params: { path: { alarmId: alarm.id } }, body: note ? { note } : {} })),
    onSuccess: () => { setResolveOpen(false); refresh(); void qc.invalidateQueries({ queryKey: ['devices'] }); void message.success(t('resolve.done')) },
    onError: fail,
  })
  const assign = useMutation({
    mutationFn: (assigneeId: string | null) => unwrap(api.POST('/alarms/{alarmId}/assign', { params: { path: { alarmId: alarm.id } }, body: { assigneeId } })),
    onSuccess: (_, id) => { refresh(); void message.success(id ? t('assign.done') : t('assign.cleared')) },
    onError: fail,
  })

  const userOptions = (users.data?.items ?? []).map((u) => ({ value: u.id, label: u.name }))
  // Keep the current assignee visible even when the user list is missing or does not include them.
  if (alarm.assignee && !userOptions.some((o) => o.value === alarm.assignee!.id)) userOptions.unshift({ value: alarm.assignee.id, label: alarm.assignee.name })

  return (
    <div className="stack" style={{ gap: 16 }}>
      {canWrite && (
        <div className="row row--wrap" style={{ gap: 8 }}>
          {alarm.status === 'open' && <Button type="primary" onClick={() => setAckOpen(true)}>{t('actions.acknowledge')}</Button>}
          {alarm.status !== 'resolved' && <Button onClick={() => setResolveOpen(true)}>{t('actions.resolve')}</Button>}
          <Select
            allowClear
            showSearch={{ optionFilterProp: 'label' }}
            style={{ minWidth: 220 }}
            placeholder={t('drawer.assignPlaceholder')}
            aria-label={t('drawer.assignee')}
            value={alarm.assignee?.id}
            options={userOptions}
            loading={assign.isPending}
            disabled={assign.isPending}
            onChange={(v) => assign.mutate(v ?? null)}
          />
        </div>
      )}

      {mapDevice.length > 0 && (
        <div className="alarm-drawer__map">
          <MapView devices={mapDevice} fitKey={alarm.id} focus={{ lat: mapDevice[0].lat, lng: mapDevice[0].lng, zoom: 16 }} selected={{ type: 'device', id: mapDevice[0].id }} cluster={false} showBasemapSwitch={false} legend={[]} />
        </div>
      )}

      <DescList
        columns={2}
        items={[
          { label: t('drawer.message'), value: alarm.message },
          { label: t('drawer.device'), value: alarm.device ? <Link to={linkTo.device(alarm.device.id)}>{alarm.device.name}</Link> : null },
          { label: t('drawer.address'), value: alarm.location?.address },
          { label: t('drawer.occurredAt'), value: f.dateTime(alarm.occurredAt) },
          ...(alarm.value != null ? [{ label: t('drawer.reading'), value: `${f.number(alarm.value)}${alarm.threshold != null ? ` / ${f.number(alarm.threshold)}` : ''}` }] : []),
          { label: t('drawer.acknowledgedBy'), value: alarm.acknowledgedBy ? <span className="row" style={{ gap: 8 }}><UserAvatar name={alarm.acknowledgedBy.name} /><TimeAgo iso={alarm.acknowledgedAt} /></span> : null },
          { label: t('drawer.resolvedAt'), value: alarm.resolvedAt ? f.dateTime(alarm.resolvedAt) : null },
          { label: t('drawer.assignee'), value: <UserAvatar name={alarm.assignee?.name} /> },
          { label: t('drawer.note'), value: alarm.note },
        ]}
      />

      {(alarm.leakPointId || canWrite) && (
        <div className="row row--wrap" style={{ gap: 12 }}>
          {alarm.leakPointId && <Link to={linkTo.leakPoint(alarm.leakPointId)}>{t('actions.openLeakPoint')}</Link>}
          <span className="grow" />
          {canWrite && <Button onClick={() => setWoOpen(true)}>{t('actions.createWorkOrder')}</Button>}
        </div>
      )}

      <NoteModal open={ackOpen} title={t('ack.title')} placeholder={t('ack.notePlaceholder')} okText={t('actions.acknowledge')} loading={ack.isPending} onCancel={() => setAckOpen(false)} onOk={(n) => ack.mutate(n)} />
      <NoteModal open={resolveOpen} title={t('resolve.title')} placeholder={t('resolve.notePlaceholder')} okText={t('actions.resolve')} loading={resolve.isPending} onCancel={() => setResolveOpen(false)} onOk={(n) => resolve.mutate(n)} />
      <WorkOrderModal alarm={alarm} open={woOpen} onClose={() => setWoOpen(false)} />
    </div>
  )
}

/** Detail drawer for one alarm, fetched by id so it opens even when the alarm is not on the current page. */
export function AlarmDrawer({ alarmId, onClose }: { alarmId: string | null; onClose: () => void }) {
  const { t } = useTranslation('alarms')
  const { label } = useEnum()
  const q = useQuery({ queryKey: ['alarms', alarmId], queryFn: () => unwrap(api.GET('/alarms/{alarmId}', { params: { path: { alarmId: alarmId! } } })), enabled: !!alarmId })
  const a = q.data
  return (
    <Drawer
      open={!!alarmId}
      onClose={onClose}
      size={640}
      mask={false}
      destroyOnHidden
      title={
        a ? (
          <span className="row row--wrap" style={{ gap: 10 }}>
            {label('alarmType', a.type)}
            <StatusBadge group="alarmSeverity" value={a.severity} />
            <StatusBadge group="alarmStatus" value={a.status} />
          </span>
        ) : (
          t('drawer.fallbackTitle')
        )
      }
    >
      {alarmId && <Async query={q} rows={8}>{(alarm) => <AlarmBody alarm={alarm} />}</Async>}
    </Drawer>
  )
}
