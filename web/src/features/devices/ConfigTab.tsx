import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Select, Switch } from 'antd'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { DeviceConfigValues } from '@/api/types'
import { Async } from '@/components/States'
import { Glyph } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'

const SAMPLE_RATES = [4000, 8000, 16000, 32000]

function timeZones(current: string): string[] {
  const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
  const all = fn ? fn('timeZone') : ['UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'Asia/Shanghai', 'Asia/Taipei', 'Australia/Sydney']
  return all.includes(current) ? all : [current, ...all]
}

const FIELDS: { key: keyof DeviceConfigValues; unit?: string }[] = [
  { key: 'recordingStartTime' },
  { key: 'recordingDurationSec', unit: 'sec' },
  { key: 'recordingsPerNight' },
  { key: 'uploadIntervalMin', unit: 'min' },
  { key: 'noiseThresholdDb', unit: 'db' },
  { key: 'sampleRateHz', unit: 'hz' },
  { key: 'sleepEnabled' },
  { key: 'timezone' },
]

export function ConfigTab({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation('devices')
  const f = useFormat()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('devices.write')
  const [form] = Form.useForm<DeviceConfigValues>()
  const q = useQuery({ queryKey: ['devices', deviceId, 'config'], queryFn: () => unwrap(api.GET('/devices/{deviceId}/config', { params: { path: { deviceId } } })) })
  const cfg = q.data
  const current = Form.useWatch([], form) as DeviceConfigValues | undefined

  useEffect(() => {
    if (cfg) form.setFieldsValue(cfg.desired)
  }, [cfg, form])

  const save = useMutation({
    mutationFn: (v: DeviceConfigValues) => unwrap(api.PUT('/devices/{deviceId}/config', { params: { path: { deviceId } }, body: v })),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void qc.invalidateQueries({ queryKey: ['commands'] })
      void message.success(c.inSync ? t('config.savedInSync') : t('config.savedQueued'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const show = (key: keyof DeviceConfigValues, v: DeviceConfigValues[keyof DeviceConfigValues] | undefined) => {
    if (v == null) return '—'
    if (key === 'sleepEnabled') return v ? t('labels.yes') : t('labels.no')
    const unit = FIELDS.find((x) => x.key === key)?.unit
    return unit ? `${v} ${t(`units.${unit}`)}` : String(v)
  }

  const control = (key: keyof DeviceConfigValues) => {
    switch (key) {
      case 'recordingStartTime':
        return <Input type="time" disabled={!canWrite} />
      case 'recordingDurationSec':
        return <InputNumber min={1} max={120} precision={0} disabled={!canWrite} />
      case 'recordingsPerNight':
        return <InputNumber min={1} max={12} precision={0} disabled={!canWrite} />
      case 'uploadIntervalMin':
        return <InputNumber min={15} max={10080} precision={0} disabled={!canWrite} />
      case 'noiseThresholdDb':
        return <InputNumber min={0} max={120} step={0.5} disabled={!canWrite} />
      case 'sampleRateHz':
        return <Select disabled={!canWrite} options={SAMPLE_RATES.map((r) => ({ value: r, label: `${r} Hz` }))} />
      case 'sleepEnabled':
        return <Switch disabled={!canWrite} />
      default:
        return <Select showSearch disabled={!canWrite} options={timeZones(cfg?.desired.timezone ?? 'UTC').map((z) => ({ value: z, label: z }))} />
    }
  }

  return (
    <Async query={q} rows={8}>
      {(c) => (
        <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)} className="stack">
          <Alert
            type={c.inSync ? 'success' : 'warning'}
            showIcon
            title={c.inSync ? t('config.syncedTitle') : t('config.waitingTitle')}
            description={
              <>
                {c.inSync ? t('config.syncedBody') : t('config.waitingBody')}{' '}
                {t('config.times', { desired: f.dateTime(c.desiredUpdatedAt), reported: c.reportedAt ? f.dateTime(c.reportedAt) : t('labels.never') })}
              </>
            }
          />
          <div className="dev-config" role="table" aria-label={t('config.title')}>
            <span className="dev-config__head">{t('config.setting')}</span>
            <span className="dev-config__head">{t('config.desired')}</span>
            <span className="dev-config__head">{t('config.reported')}</span>
            <span className="dev-config__head" />
            {FIELDS.map(({ key }) => {
              const differs = current != null && current[key] !== undefined && current[key] !== c.reported[key]
              return (
                <ConfigRow key={key} name={key} label={t(`config.fields.${key}`)} differs={differs} reported={show(key, c.reported[key])} differsText={t('config.differs')}>
                  {control(key)}
                </ConfigRow>
              )
            })}
          </div>
          {canWrite && (
            <div className="row">
              <Button type="primary" htmlType="submit" loading={save.isPending}>{t('config.save')}</Button>
              <Button onClick={() => form.setFieldsValue(c.desired)}>{t('actions.reset')}</Button>
            </div>
          )}
        </Form>
      )}
    </Async>
  )
}

function ConfigRow({ name, label, differs, reported, differsText, children }: { name: string; label: string; differs: boolean; reported: string; differsText: string; children: React.ReactNode }) {
  const isSwitch = name === 'sleepEnabled'
  return (
    <>
      <span className={differs ? 'dev-config__row-diff' : undefined}>{label}</span>
      <Form.Item name={name} valuePropName={isSwitch ? 'checked' : 'value'} rules={[{ required: !isSwitch }]} aria-label={label}>
        {children}
      </Form.Item>
      <span className={differs ? 'dev-config__row-diff' : 'muted'}>{reported}</span>
      <span>
        {differs && (
          <span className="row" style={{ gap: 6, whiteSpace: 'nowrap', color: 'var(--c-sleep-text)' }}>
            <Glyph shape="diamond" tone="sleep" />
            {differsText}
          </span>
        )}
      </span>
    </>
  )
}
