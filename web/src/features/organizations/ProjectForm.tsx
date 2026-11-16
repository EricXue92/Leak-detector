import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Form, Input, InputNumber, Modal, Select } from 'antd'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { api, ApiError, unwrap } from '@/api/client'
import type { Organization, Project } from '@/api/types'
import { timezoneOptions } from './options'

interface Values {
  name: string
  code: string
  description?: string
  timezone: string
  lat: number
  lng: number
  zoom: number
}

/** Create a project in `organization`. */
export function ProjectForm({ open, organization, onClose, onCreated }: { open: boolean; organization: Organization | null; onClose: () => void; onCreated?: (p: Project) => void }) {
  const { t } = useTranslation('organizations')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<Values>()
  const zones = useMemo(() => timezoneOptions(organization?.timezone), [organization?.timezone])

  const save = useMutation({
    mutationFn: (v: Values) =>
      unwrap(api.POST('/projects', { body: { organizationId: organization!.id, name: v.name, code: v.code, description: v.description?.trim() || null, timezone: v.timezone, zoom: v.zoom, center: { lat: v.lat, lng: v.lng } } })),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['projects'] })
      void qc.invalidateQueries({ queryKey: ['organizations'] })
      void qc.invalidateQueries({ queryKey: ['me'] })
      void message.success(t('projects.created'))
      onCreated?.(p)
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) form.setFields([{ name: 'code', errors: [t('projects.codeTaken')] }])
      else void message.error(e instanceof ApiError && e.status === 422 ? e.message : t('messages.actionFailed'))
    },
  })

  return (
    <Modal
      open={open && !!organization}
      title={t('projects.createTitle')}
      okText={t('actions.create')}
      cancelText={t('actions.cancel')}
      confirmLoading={save.isPending}
      onOk={() => form.submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form<Values>
        form={form}
        layout="vertical"
        requiredMark="optional"
        initialValues={{ timezone: organization?.timezone ?? 'UTC', zoom: 14, lat: undefined, lng: undefined }}
        onFinish={(v) => save.mutate(v)}
      >
        <Form.Item name="name" label={t('labels.name')} rules={[{ required: true, whitespace: true, message: t('validation.name') }]}>
          <Input autoFocus />
        </Form.Item>
        <Form.Item name="code" label={t('labels.code')} rules={[{ required: true, whitespace: true, message: t('validation.code') }]}>
          <Input />
        </Form.Item>
        <Form.Item name="description" label={t('labels.description')}>
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item name="timezone" label={t('fields.timezone')} rules={[{ required: true, message: t('validation.timezone') }]}>
          <Select showSearch optionFilterProp="label" options={zones} />
        </Form.Item>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 110px', gap: 'var(--s-4)' }}>
          <Form.Item name="lat" label={t('projects.centerLat')} rules={[{ required: true, type: 'number', min: -90, max: 90, message: t('validation.lat') }]}>
            <InputNumber style={{ width: '100%' }} step={0.001} />
          </Form.Item>
          <Form.Item name="lng" label={t('projects.centerLng')} rules={[{ required: true, type: 'number', min: -180, max: 180, message: t('validation.lng') }]}>
            <InputNumber style={{ width: '100%' }} step={0.001} />
          </Form.Item>
          <Form.Item name="zoom" label={t('fields.zoom')} rules={[{ required: true, type: 'number', min: 1, max: 20, message: t('validation.zoom') }]}>
            <InputNumber style={{ width: '100%' }} min={1} max={20} step={0.5} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  )
}
