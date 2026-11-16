import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Form, InputNumber, Modal, Select } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { CommandType } from '@/api/types'
import { Glyph, useEnum, ENUM_VALUES } from '@/components/StatusBadge'

/** Commands that can be sent from the generic dialog. Configuration and firmware have their own flows. */
const SENDABLE = ENUM_VALUES.commandType.filter((c) => c !== 'set_config' && c !== 'firmware_update')

/** Whether the device configuration matches what the device reported. */
export function ConfigSync({ inSync }: { inSync: boolean }) {
  const { t } = useTranslation('devices')
  return (
    <span className="row" style={{ gap: 6, whiteSpace: 'nowrap' }}>
      <Glyph shape={inSync ? 'check' : 'moon'} tone={inSync ? 'ok' : 'sleep'} />
      {inSync ? t('config.inSync') : t('config.pending')}
    </span>
  )
}

/** Payload of an uplink message or command, formatted. */
export function PayloadView({ value }: { value: unknown }) {
  return <pre className="dev-payload">{JSON.stringify(value, null, 2)}</pre>
}

/** Dialog that queues a command for one or more devices. */
export function CommandModal({ deviceIds, open, onClose, onDone }: { deviceIds: string[]; open: boolean; onClose: () => void; onDone?: () => void }) {
  const { t } = useTranslation('devices')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<{ type: CommandType; durationSec: number; expiresInMin: number }>()
  const type = Form.useWatch('type', form)
  const send = useMutation({
    mutationFn: (v: { type: CommandType; durationSec: number; expiresInMin: number }) =>
      unwrap(api.POST('/commands', { body: { deviceIds, type: v.type, params: v.type === 'start_recording' ? { durationSec: v.durationSec } : {}, expiresInMin: v.expiresInMin } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['commands'] })
      void message.success(t('command.queued', { count: deviceIds.length }))
      onClose()
      onDone?.()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  return (
    <Modal
      open={open}
      title={t('command.title', { count: deviceIds.length })}
      okText={t('command.send')}
      cancelText={t('actions.cancel')}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={send.isPending}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" preserve={false} initialValues={{ type: 'request_upload', durationSec: 8, expiresInMin: 1440 }} onFinish={(v) => send.mutate(v)}>
        <Alert type="info" showIcon title={t('command.sleepNote')} style={{ marginBottom: 16 }} />
        <Form.Item name="type" label={t('command.type')} rules={[{ required: true }]}>
          <Select options={options('commandType', SENDABLE)} />
        </Form.Item>
        {type === 'start_recording' && (
          <Form.Item name="durationSec" label={t('command.durationSec')} rules={[{ required: true }]}>
            <InputNumber min={1} max={120} style={{ width: '100%' }} suffix={t('units.sec')} />
          </Form.Item>
        )}
        <Form.Item name="expiresInMin" label={t('command.expiresInMin')} extra={t('command.expiresHint')} rules={[{ required: true }]}>
          <InputNumber min={5} max={10080} style={{ width: '100%' }} suffix={t('units.min')} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

