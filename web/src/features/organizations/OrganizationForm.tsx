import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Form, Input, Modal, Select } from 'antd'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { api, ApiError, unwrap } from '@/api/client'
import type { Organization } from '@/api/types'
import { timezoneOptions, useCountryOptions } from './options'

interface Values {
  name: string
  code: string
  country: string
  timezone: string
  contactName?: string
  contactEmail?: string
}

/** Create (no `organization`) or edit an organization. */
export function OrganizationForm({ open, organization, onClose, onSaved }: { open: boolean; organization?: Organization | null; onClose: () => void; onSaved?: (o: Organization) => void }) {
  const { t } = useTranslation('organizations')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<Values>()
  const countries = useCountryOptions(organization?.country)
  const zones = useMemo(() => timezoneOptions(organization?.timezone), [organization?.timezone])

  const save = useMutation({
    mutationFn: (v: Values) => {
      const body = { ...v, contactName: v.contactName?.trim() || null, contactEmail: v.contactEmail?.trim() || null }
      return organization
        ? unwrap(api.PATCH('/organizations/{organizationId}', { params: { path: { organizationId: organization.id } }, body }))
        : unwrap(api.POST('/organizations', { body }))
    },
    onSuccess: (o) => {
      void qc.invalidateQueries({ queryKey: ['organizations'] })
      void qc.invalidateQueries({ queryKey: ['projects'] })
      void qc.invalidateQueries({ queryKey: ['me'] })
      void message.success(t(organization ? 'organization.updated' : 'organization.created'))
      onSaved?.(o)
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) form.setFields([{ name: 'code', errors: [t('organization.codeTaken')] }])
      else void message.error(e instanceof ApiError && e.status === 422 ? e.message : t('messages.actionFailed'))
    },
  })

  return (
    <Modal
      open={open}
      title={t(organization ? 'organization.editTitle' : 'organization.createTitle')}
      okText={t(organization ? 'actions.saveChanges' : 'actions.create')}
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
        preserve={false}
        initialValues={organization ? { name: organization.name, code: organization.code, country: organization.country, timezone: organization.timezone, contactName: organization.contactName ?? '', contactEmail: organization.contactEmail ?? '' } : { timezone: 'Europe/Amsterdam' }}
        onFinish={(v) => save.mutate(v)}
      >
        <Form.Item name="name" label={t('labels.name')} rules={[{ required: true, whitespace: true, message: t('validation.name') }]}>
          <Input autoFocus />
        </Form.Item>
        <Form.Item name="code" label={t('labels.code')} rules={[{ required: true, whitespace: true, message: t('validation.code') }]}>
          <Input />
        </Form.Item>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 'var(--s-4)' }}>
          <Form.Item name="country" label={t('fields.country')} rules={[{ required: true, message: t('validation.country') }]}>
            <Select showSearch optionFilterProp="label" options={countries} />
          </Form.Item>
          <Form.Item name="timezone" label={t('fields.timezone')} rules={[{ required: true, message: t('validation.timezone') }]}>
            <Select showSearch optionFilterProp="label" options={zones} />
          </Form.Item>
        </div>
        <Form.Item name="contactName" label={t('fields.contactName')}>
          <Input />
        </Form.Item>
        <Form.Item name="contactEmail" label={t('fields.contactEmail')} rules={[{ type: 'email', message: t('messages.invalidEmail') }]}>
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  )
}
