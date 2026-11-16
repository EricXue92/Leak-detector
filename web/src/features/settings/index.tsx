import { useQuery } from '@tanstack/react-query'
import { Alert, Form, Input, InputNumber, Select, Switch, Tabs, type FormInstance } from 'antd'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Basemap, Locale, SystemSettings, UnitSystem } from '@/api/types'
import { Async } from '@/components/States'
import { PageHeader } from '@/components/Layout'
import { MapView } from '@/components/MapView'
import { useEnum } from '@/components/StatusBadge'
import { LOCALE_LABELS, LOCALES } from '@/config'
import { useCan } from '@/stores/session'
import { ApiKeys } from './ApiKeys'
import { SettingsForm } from './SettingsForm'
import './settings.css'

const DATE_FORMATS = ['DD MMM YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY']

function timeZones(current: string): string[] {
  let zones: string[] = []
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
  } catch {
    zones = []
  }
  return zones.includes(current) ? zones : [current, ...zones]
}

interface Props {
  s: SystemSettings
  readOnly: boolean
}

interface GeneralValues {
  platformName: string
  defaultLocale: Locale
  defaultTimezone: string
  unitSystem: UnitSystem
  dateFormat: string
}

function General({ s, readOnly }: Props) {
  const { t } = useTranslation('settings')
  const { options } = useEnum()
  return (
    <SettingsForm<GeneralValues>
      title={t('tabs.general')}
      readOnly={readOnly}
      initial={{ platformName: s.platformName, defaultLocale: s.defaultLocale, defaultTimezone: s.defaultTimezone, unitSystem: s.unitSystem, dateFormat: s.dateFormat }}
      toUpdate={(v) => v}
    >
      {(form) => (
        <>
          <p className="settings__intro">{t('general.intro')}</p>
          <Form.Item name="platformName" label={t('general.platformName')} extra={t('general.platformNameHelp')} rules={[{ required: true, whitespace: true, message: t('messages.required') }]}>
            <Input maxLength={60} />
          </Form.Item>
          <Form.Item name="defaultLocale" label={t('general.defaultLocale')} extra={t('general.defaultLocaleHelp')}>
            <Select options={LOCALES.map((l) => ({ value: l satisfies Locale, label: LOCALE_LABELS[l] }))} />
          </Form.Item>
          <Form.Item name="defaultTimezone" label={t('general.defaultTimezone')} extra={t('general.defaultTimezoneHelp')}>
            <Select showSearch options={timeZones(s.defaultTimezone).map((z) => ({ value: z, label: z }))} />
          </Form.Item>
          <Form.Item name="unitSystem" label={t('general.unitSystem')} extra={t('general.unitSystemHelp')}>
            <Select options={options('unitSystem', ['metric', 'imperial'] as UnitSystem[])} />
          </Form.Item>
          <Form.Item label={t('general.dateFormat')} extra={<DateExample form={form} />}>
            <Form.Item name="dateFormat" noStyle>
              <Select options={DATE_FORMATS.map((d) => ({ value: d, label: `${d}  (${dayjs().format(d)})` }))} />
            </Form.Item>
          </Form.Item>
        </>
      )}
    </SettingsForm>
  )
}

function DateExample({ form }: { form: FormInstance<GeneralValues> }) {
  const { t } = useTranslation('settings')
  const fmt = Form.useWatch('dateFormat', form) as string | undefined
  return (
    <>
      {t('general.dateFormatHelp')} {t('general.dateExample', { example: dayjs().format(fmt ?? DATE_FORMATS[0]) })}
    </>
  )
}

interface MapValues {
  defaultBasemap: Basemap
  lat: number
  lng: number
  defaultZoom: number
  clusterMarkers: boolean
}

function MapPreview({ form }: { form: FormInstance<MapValues> }) {
  const { t } = useTranslation('settings')
  const lat = Form.useWatch('lat', form) as number | null | undefined
  const lng = Form.useWatch('lng', form) as number | null | undefined
  const zoom = Form.useWatch('defaultZoom', form) as number | null | undefined
  const cluster = Form.useWatch('clusterMarkers', form) as boolean | undefined
  const valid = typeof lat === 'number' && typeof lng === 'number'
  const z = typeof zoom === 'number' ? zoom : 12
  return (
    <div>
      <div className="muted" style={{ marginTop: 16 }}>{t('map.preview')}</div>
      <div className="settings__map">
        <MapView
          initialView={valid ? { center: { lat, lng }, zoom: z } : undefined}
          focus={valid ? { lat, lng, zoom: z } : null}
          cluster={cluster}
          showBasemapSwitch={false}
          legend={[]}
        />
      </div>
    </div>
  )
}

function MapSettings({ s, readOnly }: Props) {
  const { t } = useTranslation('settings')
  const { t: tc } = useTranslation()
  return (
    <SettingsForm<MapValues>
      title={t('tabs.map')}
      readOnly={readOnly}
      initial={{ defaultBasemap: s.map.defaultBasemap, lat: s.map.defaultCenter.lat, lng: s.map.defaultCenter.lng, defaultZoom: s.map.defaultZoom, clusterMarkers: s.map.clusterMarkers }}
      toUpdate={(v) => ({ map: { defaultBasemap: v.defaultBasemap, defaultCenter: { lat: v.lat, lng: v.lng }, defaultZoom: v.defaultZoom, clusterMarkers: v.clusterMarkers } })}
    >
      {(form) => (
        <>
          <Form.Item name="defaultBasemap" label={t('map.defaultBasemap')} extra={t('map.defaultBasemapHelp')}>
            <Select options={[{ value: 'streets', label: tc('labels.streets') }, { value: 'satellite', label: tc('labels.satellite') }]} />
          </Form.Item>
          <Form.Item label={t('map.latitude')} extra={t('map.centerHelp')} style={{ marginBottom: 0 }}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Form.Item name="lat" label={tc('labels.latitude')} rules={[{ required: true, type: 'number', min: -90, max: 90, message: tc('messages.required') }]} className="grow">
                <InputNumber style={{ width: '100%' }} step={0.01} />
              </Form.Item>
              <Form.Item name="lng" label={tc('labels.longitude')} rules={[{ required: true, type: 'number', min: -180, max: 180, message: tc('messages.required') }]} className="grow">
                <InputNumber style={{ width: '100%' }} step={0.01} />
              </Form.Item>
            </div>
          </Form.Item>
          <Form.Item name="defaultZoom" label={t('map.defaultZoom')} extra={t('map.defaultZoomHelp')} rules={[{ required: true, type: 'number', min: 1, max: 20, message: tc('messages.required') }]}>
            <InputNumber min={1} max={20} />
          </Form.Item>
          <Form.Item name="clusterMarkers" label={t('map.clusterMarkers')} extra={t('map.clusterMarkersHelp')} valuePropName="checked">
            <Switch />
          </Form.Item>
          <MapPreview form={form} />
        </>
      )}
    </SettingsForm>
  )
}

interface AlarmValues {
  noiseThresholdDb: number
  offlineAfterMinutes: number
  lowBatteryPct: number
  weakSignalDbm: number
}

function AlarmDefaults({ s, readOnly }: Props) {
  const { t } = useTranslation('settings')
  const req = [{ required: true, type: 'number' as const, message: t('messages.required') }]
  return (
    <SettingsForm<AlarmValues> title={t('tabs.alarmDefaults')} readOnly={readOnly} initial={{ ...s.alarmDefaults }} toUpdate={(v) => ({ alarmDefaults: v })}>
      {() => (
        <>
          <p className="settings__intro">{t('alarmDefaults.intro')}</p>
          <Form.Item name="noiseThresholdDb" label={t('alarmDefaults.noiseThresholdDb')} extra={t('alarmDefaults.noiseThresholdDbHelp')} rules={req}>
            <InputNumber min={0} max={120} suffix="dB" />
          </Form.Item>
          <Form.Item name="offlineAfterMinutes" label={t('alarmDefaults.offlineAfterMinutes')} extra={t('alarmDefaults.offlineAfterMinutesHelp')} rules={req}>
            <InputNumber min={1} max={100000} suffix={t('alarmDefaults.minutes')} />
          </Form.Item>
          <Form.Item name="lowBatteryPct" label={t('alarmDefaults.lowBatteryPct')} extra={t('alarmDefaults.lowBatteryPctHelp')} rules={req}>
            <InputNumber min={1} max={100} suffix="%" />
          </Form.Item>
          <Form.Item name="weakSignalDbm" label={t('alarmDefaults.weakSignalDbm')} extra={t('alarmDefaults.weakSignalDbmHelp')} rules={req}>
            <InputNumber min={-140} max={-40} suffix="dBm" />
          </Form.Item>
        </>
      )}
    </SettingsForm>
  )
}

interface RetentionValues {
  telemetryDays: number
  recordingDays: number
  auditLogDays: number
  uplinkMessageDays: number
}

function Retention({ s, readOnly }: Props) {
  const { t } = useTranslation('settings')
  const req = [{ required: true, type: 'number' as const, message: t('messages.required') }]
  const keys = ['telemetryDays', 'recordingDays', 'auditLogDays', 'uplinkMessageDays'] as const
  return (
    <SettingsForm<RetentionValues> title={t('tabs.retention')} readOnly={readOnly} initial={{ ...s.retention }} toUpdate={(v) => ({ retention: v })}>
      {() => (
        <>
          <Alert type="warning" showIcon title={t('retention.warning')} style={{ marginBottom: 16 }} />
          {keys.map((k) => (
            <Form.Item key={k} name={k} label={t(`retention.${k}`)} extra={t(`retention.${k}Help`)} rules={req}>
              <InputNumber min={1} max={3650} suffix={t('retention.days')} />
            </Form.Item>
          ))}
        </>
      )}
    </SettingsForm>
  )
}

const TABS = ['general', 'map', 'alarmDefaults', 'retention', 'apiKeys'] as const
type Tab = (typeof TABS)[number]

/** System settings. URL parameter: `tab`. */
export default function Settings() {
  const { t } = useTranslation('settings')
  const canWrite = useCan('settings.write')
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: Tab = TABS.includes(raw as Tab) ? (raw as Tab) : 'general'
  const q = useQuery({ queryKey: ['settings'], queryFn: () => unwrap(api.GET('/settings')) })

  return (
    <div className="page">
      <PageHeader title={t('title')} description={t('description')} />
      {!canWrite && <Alert type="info" showIcon title={t('readOnly')} />}
      <Tabs
        activeKey={tab}
        onChange={(k) => {
          const p = new URLSearchParams(params)
          p.set('tab', k)
          setParams(p, { replace: true })
        }}
        items={TABS.map((k) => ({ key: k, label: t(`tabs.${k}`) }))}
      />
      <Async query={q}>
        {(s) => {
          const props = { s, readOnly: !canWrite }
          const key = s.updatedAt
          return (
            <>
              {tab === 'general' && <General key={key} {...props} />}
              {tab === 'map' && <MapSettings key={key} {...props} />}
              {tab === 'alarmDefaults' && <AlarmDefaults key={key} {...props} />}
              {tab === 'retention' && <Retention key={key} {...props} />}
              {tab === 'apiKeys' && <ApiKeys canWrite={canWrite} />}
            </>
          )
        }}
      </Async>
    </div>
  )
}
