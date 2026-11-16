import { Form, Input, InputNumber, Select } from 'antd'
import type { FormInstance } from 'antd'
import { useTranslation } from 'react-i18next'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'
import type { DeviceFormValues } from './deviceForm'
import { useDeviceRefs } from './hooks'

/** Form items shared by "Add device" and the Details tab. */
export function DeviceFields({ form }: { form: FormInstance<DeviceFormValues> }) {
  const { t } = useTranslation('devices')
  const { options } = useEnum()
  const projects = useSession((s) => s.user?.projects ?? [])
  const projectId = Form.useWatch('projectId', form)
  const refs = useDeviceRefs(projectId)
  const req = [{ required: true, message: t('messages.required') }]
  return (
    <div className="dev-form-grid">
      <Form.Item name="serialNumber" label={t('labels.serialNumber')} rules={req}>
        <Input />
      </Form.Item>
      <Form.Item name="name" label={t('labels.name')} rules={req}>
        <Input />
      </Form.Item>
      <Form.Item name="type" label={t('labels.type')} rules={req}>
        <Select options={options('deviceType', ENUM_VALUES.deviceType)} />
      </Form.Item>
      <Form.Item name="lifecycle" label={t('columns.lifecycle')} rules={req}>
        <Select options={options('deviceLifecycle', ENUM_VALUES.deviceLifecycle)} />
      </Form.Item>
      <Form.Item name="projectId" label={t('labels.project')} rules={req}>
        <Select options={projects.map((p) => ({ value: p.id, label: p.name }))} onChange={() => form.setFieldsValue({ zoneId: null, groupId: null })} />
      </Form.Item>
      <Form.Item name="zoneId" label={t('labels.zone')}>
        <Select allowClear options={refs.zones} />
      </Form.Item>
      <Form.Item name="groupId" label={t('labels.group')}>
        <Select allowClear options={refs.groups} />
      </Form.Item>
      <Form.Item name="installationPoint" label={t('form.installationPoint')} rules={req}>
        <Select options={options('installationPoint', ENUM_VALUES.installationPoint)} />
      </Form.Item>
      <Form.Item name="lat" label={t('labels.latitude')} rules={[{ type: 'number', min: -90, max: 90, message: t('form.latRange') }]}>
        <InputNumber style={{ width: '100%' }} step={0.0001} />
      </Form.Item>
      <Form.Item name="lng" label={t('labels.longitude')} rules={[{ type: 'number', min: -180, max: 180, message: t('form.lngRange') }]}>
        <InputNumber style={{ width: '100%' }} step={0.0001} />
      </Form.Item>
      <Form.Item name="address" label={t('labels.address')} className="dev-form-grid--full">
        <Input />
      </Form.Item>
      <Form.Item name="networkType" label={t('columns.network')} rules={req}>
        <Select options={options('networkType', ENUM_VALUES.networkType)} />
      </Form.Item>
      <Form.Item name="imei" label={t('form.imei')}>
        <Input />
      </Form.Item>
      <Form.Item name="iccid" label={t('form.iccid')}>
        <Input />
      </Form.Item>
      <Form.Item name="notes" label={t('labels.notes')} className="dev-form-grid--full">
        <Input.TextArea rows={2} />
      </Form.Item>
    </div>
  )
}
