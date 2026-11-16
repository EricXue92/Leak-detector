import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Form, Input, Modal, Select, Table, Upload } from 'antd'
import type { UploadFile } from 'antd'
import { Inbox } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, ApiError, unwrap } from '@/api/client'
import type { Device, DeviceType, Firmware } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useFirmwareList } from './hooks'

export function UploadFirmwareModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('devices')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<{ version: string; deviceType: DeviceType; releaseNotes?: string }>()
  const [files, setFiles] = useState<UploadFile[]>([])
  const upload = useMutation({
    mutationFn: (v: { version: string; deviceType: DeviceType; releaseNotes?: string }) => {
      const fd = new FormData()
      fd.append('file', files[0].originFileObj as Blob)
      fd.append('version', v.version.trim())
      fd.append('deviceType', v.deviceType)
      if (v.releaseNotes?.trim()) fd.append('releaseNotes', v.releaseNotes.trim())
      return unwrap(api.POST('/firmware', { body: { file: '', version: v.version, deviceType: v.deviceType }, bodySerializer: () => fd }))
    },
    onSuccess: (fw) => {
      void qc.invalidateQueries({ queryKey: ['firmware'] })
      void message.success(t('firmware.uploaded', { version: fw.version }))
      onClose()
    },
    onError: (e) => void message.error(e instanceof ApiError && e.status === 422 ? e.message : t('messages.actionFailed')),
  })
  return (
    <Modal
      open={open}
      title={t('firmware.uploadTitle')}
      okText={t('firmware.upload')}
      cancelText={t('actions.cancel')}
      onCancel={onClose}
      onOk={() => (files.length ? form.submit() : void message.warning(t('firmware.pickFile')))}
      confirmLoading={upload.isPending}
      destroyOnHidden
      afterClose={() => setFiles([])}
    >
      <Form form={form} layout="vertical" preserve={false} initialValues={{ deviceType: 'noise_logger' }} onFinish={(v) => upload.mutate(v)}>
        <Form.Item label={t('firmware.file')} required>
          <Upload.Dragger maxCount={1} fileList={files} beforeUpload={() => false} onChange={(e) => setFiles(e.fileList.slice(-1))}>
            <p style={{ margin: 0 }}><Inbox size={24} color="var(--c-text-tertiary)" /></p>
            <p style={{ margin: '8px 0 0' }}>{t('firmware.drop')}</p>
          </Upload.Dragger>
        </Form.Item>
        <Form.Item name="version" label={t('firmware.version')} rules={[{ required: true, message: t('messages.required') }, { pattern: /^\d+\.\d+\.\d+$/, message: t('firmware.versionFormat') }]}>
          <Input placeholder="2.5.0" />
        </Form.Item>
        <Form.Item name="deviceType" label={t('firmware.deviceType')} rules={[{ required: true }]}>
          <Select options={options('deviceType', ENUM_VALUES.deviceType)} />
        </Form.Item>
        <Form.Item name="releaseNotes" label={t('firmware.releaseNotes')}>
          <Input.TextArea rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

/**
 * Start a rollout. With `presetDevices` (from the device list) only the version is chosen;
 * without, the devices are picked from a list filtered by type and current version.
 */
export function RolloutModal({ open, onClose, presetDevices, onDone }: { open: boolean; onClose: () => void; presetDevices?: Device[]; onDone?: () => void }) {
  const { t } = useTranslation('devices')
  const { label } = useEnum()
  const f = useFormat()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const fw = useFirmwareList()
  const [firmwareId, setFirmwareId] = useState<string>()
  const [fromVersions, setFromVersions] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])

  const selected: Firmware | undefined = fw.data?.items.find((x) => x.id === firmwareId)
  const candidates = useQuery({
    queryKey: ['devices', 'rollout-candidates', selected?.deviceType],
    queryFn: () => unwrap(api.GET('/devices', { params: { query: { type: [selected!.deviceType], lifecycle: ['active', 'maintenance'], pageSize: 1000, sort: 'name' } } })),
    enabled: open && !!selected && !presetDevices,
  })
  const pool = useMemo(() => presetDevices ?? candidates.data?.items ?? [], [presetDevices, candidates.data])
  const eligible = useMemo(
    () => pool.filter((d) => !!selected && d.type === selected.deviceType && d.firmwareVersion !== selected.version && (presetDevices || !fromVersions.length || fromVersions.includes(d.firmwareVersion))),
    [pool, selected, fromVersions, presetDevices],
  )
  const targets = presetDevices ? eligible : eligible.filter((d) => picked.includes(d.id))
  const versionsPresent = [...new Set((candidates.data?.items ?? []).map((d) => d.firmwareVersion))].sort()

  const start = useMutation({
    mutationFn: () => unwrap(api.POST('/firmware-rollouts', { body: { firmwareId: firmwareId!, deviceIds: targets.map((d) => d.id) } })),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['firmware-rollouts'] })
      void qc.invalidateQueries({ queryKey: ['commands'] })
      void message.success(t('rollout.started', { version: r.version, count: r.total }))
      onClose()
      onDone?.()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const reset = () => {
    setFirmwareId(undefined)
    setFromVersions([])
    setPicked([])
  }
  const skipped = presetDevices ? presetDevices.length - eligible.length : 0

  return (
    <Modal
      open={open}
      title={t('rollout.title')}
      okText={t('rollout.start', { count: targets.length })}
      cancelText={t('actions.cancel')}
      onCancel={onClose}
      onOk={() => start.mutate()}
      okButtonProps={{ disabled: !targets.length }}
      confirmLoading={start.isPending}
      width={640}
      destroyOnHidden
      afterClose={reset}
    >
      <div className="stack">
        <Alert type="info" showIcon title={t('rollout.note')} />
        <div className="stack" style={{ gap: 4 }}>
          <label htmlFor="rollout-version">{t('rollout.version')}</label>
          <Select
            id="rollout-version"
            placeholder={t('rollout.pickVersion')}
            loading={fw.isPending}
            value={firmwareId}
            onChange={(v) => { setFirmwareId(v); setPicked([]); setFromVersions([]) }}
            options={(fw.data?.items ?? []).map((x) => ({ value: x.id, label: `${x.version} (${label('deviceType', x.deviceType)})` }))}
          />
        </div>
        {presetDevices ? (
          selected && (
            <>
              <div>{t('rollout.willUpdate', { count: eligible.length })}</div>
              {skipped > 0 && <div className="muted">{t('rollout.skipped', { count: skipped })}</div>}
            </>
          )
        ) : (
          selected && (
            <>
              <div className="stack" style={{ gap: 4 }}>
                <label htmlFor="rollout-from">{t('rollout.fromVersion')}</label>
                <Select id="rollout-from" mode="multiple" allowClear placeholder={t('rollout.anyVersion')} value={fromVersions} onChange={setFromVersions} options={versionsPresent.filter((v) => v !== selected.version).map((v) => ({ value: v, label: v }))} />
              </div>
              <Table<Device>
                size="small"
                rowKey="id"
                loading={candidates.isPending}
                dataSource={eligible}
                pagination={false}
                scroll={{ y: 260 }}
                rowSelection={{ selectedRowKeys: picked, onChange: (keys) => setPicked(keys as string[]), preserveSelectedRowKeys: true }}
                locale={{ emptyText: t('rollout.noDevices') }}
                columns={[
                  { title: t('columns.name'), dataIndex: 'name' },
                  { title: t('columns.firmware'), dataIndex: 'firmwareVersion', width: 110 },
                  { title: t('columns.lastSeen'), dataIndex: 'lastSeenAt', width: 150, render: (v: string | null) => f.dateTime(v) },
                ]}
              />
              <div>{t('rollout.willUpdate', { count: targets.length })}</div>
            </>
          )
        )}
      </div>
    </Modal>
  )
}
