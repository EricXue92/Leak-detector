import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Drawer, Form, Tabs } from 'antd'
import { MapPin, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Device } from '@/api/types'
import { linkTo } from '@/app/nav'
import { useConfirmDelete } from '@/components/DataTable'
import { Async } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { useCan } from '@/stores/session'
import { CommandsTable } from './CommandsTable'
import { ConfigTab } from './ConfigTab'
import { fromDevice, toUpdate, type DeviceFormValues } from './deviceForm'
import { DeviceFields } from './DeviceFields'
import { UplinkTable } from './UplinkTable'

function DetailsTab({ d, onDeleted }: { d: Device; onDeleted: () => void }) {
  const { t } = useTranslation('devices')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('devices.write')
  const confirmDelete = useConfirmDelete()
  const [form] = Form.useForm<DeviceFormValues>()

  const save = useMutation({
    mutationFn: (v: DeviceFormValues) => unwrap(api.PATCH('/devices/{deviceId}', { params: { path: { deviceId: d.id } }, body: toUpdate(v) })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void message.success(t('details.saved'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/devices/{deviceId}', { params: { path: { deviceId: d.id } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void message.success(t('details.removed', { name: d.name }))
      onDeleted()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Form form={form} layout="vertical" disabled={!canWrite} initialValues={fromDevice(d)} onFinish={(v) => save.mutate(v)}>
      <DeviceFields form={form} />
      {canWrite && (
        <div className="row row--between">
          <Button type="primary" htmlType="submit" loading={save.isPending}>{t('details.save')}</Button>
          <Button danger icon={<Trash2 size={15} />} onClick={() => confirmDelete(d.name, () => remove.mutateAsync())}>{t('details.remove')}</Button>
        </div>
      )}
    </Form>
  )
}

function DeviceTabs({ d, onClose }: { d: Device; onClose: () => void }) {
  const { t } = useTranslation('devices')
  const [tab, setTab] = useState('details')
  return (
    <Tabs
      destroyOnHidden
      activeKey={tab}
      onChange={setTab}
      items={[
        { key: 'details', label: t('drawer.details'), children: <DetailsTab d={d} onDeleted={onClose} /> },
        { key: 'config', label: t('drawer.config'), children: <ConfigTab deviceId={d.id} /> },
        { key: 'commands', label: t('drawer.commands'), children: <CommandsTable deviceId={d.id} /> },
        { key: 'uplink', label: t('drawer.uplink'), children: <UplinkTable deviceId={d.id} /> },
      ]}
    />
  )
}

/** Admin drawer of one device: details, configuration, commands and received messages. Opens from `?id=`. */
export function DeviceDrawer({ deviceId, onClose }: { deviceId: string | null; onClose: () => void }) {
  const { t } = useTranslation('devices')
  const q = useQuery({ queryKey: ['devices', deviceId], queryFn: () => unwrap(api.GET('/devices/{deviceId}', { params: { path: { deviceId: deviceId! } } })), enabled: !!deviceId })
  const d = q.data

  return (
    <Drawer
      open={!!deviceId}
      onClose={onClose}
      size={860}
      destroyOnHidden
      title={d ? <span className="row" style={{ gap: 10 }}>{d.name}<StatusBadge group="deviceStatus" value={d.status} /></span> : ' '}
      extra={
        d && (
          <Link to={linkTo.device(d.id)}>
            <Button icon={<MapPin size={15} />}>{t('drawer.openInSensors')}</Button>
          </Link>
        )
      }
    >
      {deviceId && (
        <Async query={q} rows={10}>
          {(device) => (
            <DeviceTabs key={device.id} d={device} onClose={onClose} />
          )}
        </Async>
      )}
    </Drawer>
  )
}
