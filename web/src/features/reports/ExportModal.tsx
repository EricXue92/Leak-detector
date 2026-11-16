import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, DatePicker, Form, Modal, Select } from 'antd'
import type { Dayjs } from 'dayjs'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ReportFormat, ReportType } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'

interface Values {
  type: ReportType
  format: ReportFormat
  range: [Dayjs, Dayjs]
}

/** Request an export. Defaults to the filters of the overview; the demo delivers CSV for every format. */
export function ExportModal({ open, range, onClose, onRequested }: { open: boolean; range: [Dayjs, Dayjs]; onClose: () => void; onRequested: () => void }) {
  const { t } = useTranslation('reports')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const projectId = useSession((s) => s.projectId)
  const [form] = Form.useForm<Values>()

  const create = useMutation({
    mutationFn: (v: Values) =>
      unwrap(
        api.POST('/report-exports', {
          body: { type: v.type, format: v.format, from: v.range[0].startOf('day').toISOString(), to: v.range[1].endOf('day').toISOString(), ...(projectId ? { projectId } : {}) },
        }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['report-exports'] })
      void message.success(t('export.requested'))
      onClose()
      onRequested()
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Modal
      open={open}
      title={t('export.title')}
      okText={t('actions.requestExport')}
      cancelText={t('actions.cancel', { ns: 'common' })}
      confirmLoading={create.isPending}
      onOk={() => void form.validateFields().then((v) => create.mutate(v))}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form<Values> form={form} layout="vertical" preserve={false} initialValues={{ type: 'leak_summary', format: 'pdf', range }} requiredMark={false}>
        <Form.Item name="type" label={t('export.type')} rules={[{ required: true }]}>
          <Select options={options('reportType', ENUM_VALUES.reportType)} />
        </Form.Item>
        <Form.Item name="format" label={t('export.format')} extra={t('export.formatNote')} rules={[{ required: true }]}>
          <Select options={options('reportFormat', ENUM_VALUES.reportFormat)} />
        </Form.Item>
        <Form.Item name="range" label={t('export.range')} rules={[{ required: true }]}>
          <DatePicker.RangePicker allowClear={false} style={{ width: '100%' }} disabledDate={(d) => d.isAfter(new Date(), 'day')} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
