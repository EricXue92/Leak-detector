import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Form, InputNumber, Modal, Select, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { CorrelationDetail } from '@/api/types'
import { useEnum } from '@/components/StatusBadge'
import { emptyRow, fetchRoute, rowsValid, toInput, toRows, useMaterials, type SegRow } from './data'
import { SegmentEditor } from './SegmentEditor'

interface Props {
  open: boolean
  onClose: () => void
  onCreated: (c: CorrelationDetail) => void
}

interface Values {
  deviceAId?: string
  deviceBId?: string
  lowHz: number
  highHz: number
}

type RouteState = 'idle' | 'loading' | 'ready' | 'manual'

/** Choose two sensors, review the pipe between them and run the correlation. */
export function NewCorrelationModal({ open, onClose, onCreated }: Props) {
  const { t } = useTranslation('correlation')
  const { message } = App.useApp()
  const { label } = useEnum()
  const qc = useQueryClient()
  const [form] = Form.useForm<Values>()
  const [rows, setRows] = useState<SegRow[]>([])
  const [route, setRoute] = useState<RouteState>('idle')
  const { velocity } = useMaterials()
  const a = Form.useWatch('deviceAId', form)
  const b = Form.useWatch('deviceBId', form)

  const devices = useQuery({
    queryKey: ['devices', 'acoustic'],
    queryFn: () => unwrap(api.GET('/devices', { params: { query: { type: ['noise_logger', 'correlating_logger', 'hydrophone'], pageSize: 1000, sort: 'name' } } })),
    enabled: open,
    staleTime: 60_000,
  })

  useEffect(() => {
    if (!open) return
    if (!a || !b || a === b) {
      setRoute('idle')
      return
    }
    let alive = true
    setRoute('loading')
    fetchRoute(a, b).then(
      (r) => {
        if (!alive) return
        setRows(toRows(r.pipeSegments))
        setRoute('ready')
      },
      () => {
        if (!alive) return
        setRows([emptyRow(velocity('ductile_iron'))])
        setRoute('manual')
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, b, open])

  const create = useMutation({
    mutationFn: (v: Values) => unwrap(api.POST('/correlations', { body: { deviceAId: v.deviceAId!, deviceBId: v.deviceBId!, pipeSegments: toInput(rows), filter: { lowHz: v.lowHz, highHz: v.highHz } } })),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['correlations'] })
      void message.success(t('messages.created'))
      onCreated(c)
      close()
    },
    onError: () => void message.error(t('messages.createFailed')),
  })

  const close = () => {
    form.resetFields()
    setRows([])
    setRoute('idle')
    onClose()
  }

  const options = (devices.data?.items ?? []).map((d) => ({ value: d.id, label: d.name, desc: `${d.serialNumber} ${label('deviceType', d.type)}` }))
  const filterOption = (input: string, o?: { label?: string; desc?: string }) => `${o?.label ?? ''} ${o?.desc ?? ''}`.toLowerCase().includes(input.toLowerCase())
  const sensorSelect = (name: 'deviceAId' | 'deviceBId', other?: string, text = '') => (
    <Form.Item name={name} label={text} rules={[{ required: true, message: t('messages.required') }]}>
      <Select showSearch loading={devices.isPending} placeholder={t('new.pickSensor')} options={options.filter((o) => o.value !== other)} filterOption={filterOption} notFoundContent={t('new.noSensors')} />
    </Form.Item>
  )

  return (
    <Modal
      open={open}
      title={t('new.title')}
      onCancel={close}
      onOk={() => form.submit()}
      okText={t('new.run')}
      cancelText={t('actions.cancel')}
      okButtonProps={{ loading: create.isPending, disabled: route === 'loading' || !rowsValid(rows) }}
      width={640}
      destroyOnHidden
      mask={{ closable: false }}
    >
      <Form<Values> form={form} layout="vertical" initialValues={{ lowHz: 100, highHz: 1200 }} onFinish={(v) => create.mutate(v)}>
        <div className="new-corr__pair">
          {sensorSelect('deviceAId', b, t('new.sensorA'))}
          {sensorSelect('deviceBId', a, t('new.sensorB'))}
        </div>
        <div className="new-corr__pair">
          <Form.Item name="lowHz" label={t('filter.low')} rules={[{ required: true, message: t('messages.required') }]}>
            <InputNumber min={10} max={5000} suffix="Hz" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="highHz"
            label={t('filter.high')}
            dependencies={['lowHz']}
            rules={[
              { required: true, message: t('messages.required') },
              ({ getFieldValue }) => ({ validator: (_, v: number) => (v > getFieldValue('lowHz') ? Promise.resolve() : Promise.reject(new Error(t('filter.order')))) }),
            ]}
          >
            <InputNumber min={10} max={5000} suffix="Hz" style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <div className="new-corr__segments">
          <div className="row row--between" style={{ marginBottom: 'var(--s-2)' }}>
            <strong>{t('segments.title')}</strong>
            {route === 'loading' && <Spin size="small" />}
          </div>
          {route === 'idle' && <div className="muted">{t('new.segmentsHint')}</div>}
          {route === 'ready' && <Alert type="info" showIcon title={t('new.routeFound')} style={{ marginBottom: 'var(--s-2)' }} />}
          {route === 'manual' && <Alert type="warning" showIcon title={t('new.routeMissing')} style={{ marginBottom: 'var(--s-2)' }} />}
          {(route === 'ready' || route === 'manual') && <SegmentEditor rows={rows} onChange={setRows} />}
        </div>
      </Form>
    </Modal>
  )
}
