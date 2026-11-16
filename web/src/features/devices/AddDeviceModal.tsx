import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Form, Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, ApiError, unwrap } from '@/api/client'
import { useSession } from '@/stores/session'
import { toCreate, type DeviceFormValues } from './deviceForm'
import { DeviceFields } from './DeviceFields'

export function AddDeviceModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: (id: string) => void }) {
  const { t } = useTranslation('devices')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<DeviceFormValues>()
  const projectId = useSession((s) => s.projectId)
  const firstProject = useSession((s) => s.user?.projects[0]?.id)
  const create = useMutation({
    mutationFn: (v: DeviceFormValues) => unwrap(api.POST('/devices', { body: toCreate(v) })),
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void message.success(t('add.done', { name: d.name }))
      onClose()
      onCreated?.(d.id)
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        form.setFields([{ name: 'serialNumber', errors: [t('add.duplicate')] }])
      } else void message.error(t('messages.actionFailed'))
    },
  })
  return (
    <Modal
      open={open}
      title={t('add.title')}
      okText={t('add.submit')}
      cancelText={t('actions.cancel')}
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={create.isPending}
      width={720}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={{ type: 'noise_logger', lifecycle: 'in_stock', installationPoint: 'valve', networkType: 'nb_iot', projectId: projectId ?? firstProject }}
        onFinish={(v) => create.mutate(v)}
      >
        <DeviceFields form={form} />
      </Form>
    </Modal>
  )
}
