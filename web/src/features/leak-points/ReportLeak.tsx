import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Button, Drawer, Form, Input, InputNumber, Select } from 'antd'
import { MapPin } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { GeoPoint, LeakPoint, PipeMaterial } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'

interface FormValues {
  lat: number | null
  lng: number | null
  address?: string
  estimatedLossLpm?: number | null
  pipeMaterial?: PipeMaterial
  pipeDiameterMm?: number | null
  notes?: string
}

interface Props {
  open: boolean
  picked: (GeoPoint & { n: number }) | null
  onPick: () => void
  onClose: () => void
  onCreated: (leak: LeakPoint) => void
}

/** Manual registration of a leak point. The drawer hides while the user picks a point on the map. */
export function ReportLeak({ open, picked, onPick, onClose, onCreated }: Props) {
  const { t } = useTranslation('leakPoints')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [form] = Form.useForm<FormValues>()
  const sessionProject = useSession((s) => s.projectId)
  const projects = useSession((s) => s.user?.projects ?? [])
  const [chosenProject, setChosenProject] = useState<string>()
  const projectId = sessionProject ?? chosenProject

  useEffect(() => {
    if (picked) form.setFieldsValue({ lat: Number(picked.lat.toFixed(6)), lng: Number(picked.lng.toFixed(6)) })
  }, [picked, form])

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      unwrap(
        api.POST('/leak-points', {
          body: {
            projectId: projectId!,
            source: 'manual',
            location: { lat: v.lat!, lng: v.lng!, address: v.address?.trim() || null },
            estimatedLossLpm: v.estimatedLossLpm ?? null,
            pipeMaterial: v.pipeMaterial ?? null,
            pipeDiameterMm: v.pipeDiameterMm ?? null,
            notes: v.notes?.trim() || null,
          },
        }),
      ),
    onSuccess: (leak) => {
      void message.success(t('report.done'))
      form.resetFields()
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      onCreated(leak)
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size={460}
      title={t('report.title')}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>{t('actions.cancel')}</Button>
          <Button type="primary" loading={create.isPending} disabled={!projectId} onClick={() => form.submit()}>
            {t('report.submit')}
          </Button>
        </div>
      }
    >
      <Form<FormValues> form={form} layout="vertical" requiredMark="optional" onFinish={(v) => create.mutate(v)}>
        {!sessionProject && (
          <Form.Item label={t('report.project')} required extra={projectId ? undefined : t('report.projectRequired')}>
            <Select value={chosenProject} placeholder={t('report.projectPlaceholder')} options={projects.map((p) => ({ value: p.id, label: p.name }))} onChange={setChosenProject} />
          </Form.Item>
        )}
        <div className="row row--between" style={{ marginBottom: 8 }}>
          <span style={{ fontWeight: 500 }}>{t('report.location')}</span>
          <Button icon={<MapPin size={15} />} onClick={onPick}>
            {t('report.pickOnMap')}
          </Button>
        </div>
        <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>{t('report.pickedHint')}</p>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Form.Item className="grow" name="lat" label={t('report.latitude')} rules={[{ required: true, message: t('report.locationRequired') }, { type: 'number', min: -90, max: 90, message: t('report.latRange') }]}>
            <InputNumber style={{ width: '100%' }} step={0.0001} />
          </Form.Item>
          <Form.Item className="grow" name="lng" label={t('report.longitude')} rules={[{ required: true, message: t('report.locationRequired') }, { type: 'number', min: -180, max: 180, message: t('report.lngRange') }]}>
            <InputNumber style={{ width: '100%' }} step={0.0001} />
          </Form.Item>
        </div>
        <Form.Item name="address" label={t('report.address')}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="estimatedLossLpm" label={`${t('fields.estimatedLoss')} (L/min)`}>
          <InputNumber style={{ width: '100%' }} min={0} />
        </Form.Item>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Form.Item className="grow" name="pipeMaterial" label={t('fields.pipeMaterial')}>
            <Select allowClear options={options('pipeMaterial', ENUM_VALUES.pipeMaterial)} />
          </Form.Item>
          <Form.Item className="grow" name="pipeDiameterMm" label={t('fields.pipeDiameter')}>
            <InputNumber style={{ width: '100%' }} min={0} />
          </Form.Item>
        </div>
        <Form.Item name="notes" label={t('report.notes')}>
          <Input.TextArea rows={3} maxLength={500} />
        </Form.Item>
      </Form>
    </Drawer>
  )
}
