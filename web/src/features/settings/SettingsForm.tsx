import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Button, Form, type FormInstance } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { SystemSettings, SystemSettingsUpdate } from '@/api/types'
import { Panel } from '@/components/Layout'

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

interface Props<V extends object> {
  title: string
  /** Form values taken from the saved settings. */
  initial: V
  toUpdate: (values: V) => SystemSettingsUpdate
  readOnly: boolean
  children: (form: FormInstance<V>) => ReactNode
}

/** One settings tab: a form in a panel, with a save button that is enabled only after a change. */
export function SettingsForm<V extends object>({ title, initial, toUpdate, readOnly, children }: Props<V>) {
  const { t } = useTranslation('settings')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<V>()
  const [dirty, setDirty] = useState(false)

  const save = useMutation({
    mutationFn: (values: V) => unwrap(api.PUT('/settings', { body: toUpdate(values) })),
    onSuccess: (next: SystemSettings) => {
      qc.setQueryData(['settings'], next)
      void qc.invalidateQueries({ queryKey: ['settings'] })
      void message.success(t('saved'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Panel title={title}>
      <Form<V>
        form={form}
        layout="vertical"
        className="settings__form"
        initialValues={initial as never}
        disabled={readOnly || save.isPending}
        onValuesChange={() => setDirty(!same(form.getFieldsValue(true), initial))}
        onFinish={(values) => save.mutate({ ...initial, ...values })}
      >
        {children(form)}
        {!readOnly && (
          <div className="settings__footer">
            <Button type="primary" htmlType="submit" disabled={!dirty} loading={save.isPending}>
              {t('actions.saveChanges')}
            </Button>
          </div>
        )}
      </Form>
    </Panel>
  )
}
