import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select, Table, Upload } from 'antd'
import { Upload as UploadIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { AssetStatus, AssetType, ImportResult, NetworkAsset, NetworkAssetCreate, Pipe, PipeMaterial, PipeStatus, PipeUpdate, Zone, ZoneCreate, ZoneType } from '@/api/types'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useSession } from '@/stores/session'
import { formatBoundary, parseBoundary } from './geo'
import { THIS_YEAR, useRefreshNetwork, useZoneOptions } from './hooks'

/** Project to create things in: the one chosen in the header, or the user's first project. */
function useProjectChoice() {
  const projectId = useSession((s) => s.projectId)
  const projects = useSession((s) => s.user?.projects ?? [])
  return { fixed: projectId, projects, initial: projectId ?? projects[0]?.id }
}

function FormActions({ onCancel, submitting, label }: { onCancel: () => void; submitting: boolean; label: string }) {
  const { t } = useTranslation()
  return (
    <div className="row" style={{ justifyContent: 'flex-end' }}>
      <Button onClick={onCancel}>{t('actions.cancel')}</Button>
      <Button type="primary" htmlType="submit" loading={submitting}>{label}</Button>
    </div>
  )
}

// ------------------------------------------------------------------ zone form
interface ZoneValues {
  name: string
  code: string
  type: ZoneType
  connectionCount: number | null
  boundaryText: string
  notes: string
}

export function ZoneForm({ zone, submitting, submitLabel, onSubmit, onCancel }: { zone?: Zone; submitting: boolean; submitLabel: string; onSubmit: (v: Pick<ZoneCreate, 'name' | 'code' | 'type' | 'connectionCount' | 'boundary' | 'notes'>) => void; onCancel: () => void }) {
  const { t } = useTranslation('network')
  const { options } = useEnum()
  const initial: Partial<ZoneValues> = zone
    ? { name: zone.name, code: zone.code, type: zone.type, connectionCount: zone.connectionCount, boundaryText: formatBoundary(zone.boundary), notes: zone.notes ?? '' }
    : { type: 'dma' }
  return (
    <Form<ZoneValues>
      layout="vertical"
      requiredMark="optional"
      initialValues={initial}
      onFinish={(v) => onSubmit({ name: v.name.trim(), code: v.code.trim(), type: v.type, connectionCount: v.connectionCount ?? null, boundary: parseBoundary(v.boundaryText) ?? [], notes: v.notes?.trim() || null })}
    >
      <Form.Item name="name" label={t('fields.name')} rules={[{ required: true, whitespace: true, message: t('validation.required') }]}>
        <Input />
      </Form.Item>
      <div className="network__formgrid">
        <Form.Item name="code" label={t('fields.code')} rules={[{ required: true, whitespace: true, message: t('validation.required') }]}>
          <Input />
        </Form.Item>
        <Form.Item name="type" label={t('fields.type')} rules={[{ required: true, message: t('validation.required') }]}>
          <Select options={options('zoneType', ENUM_VALUES.zoneType)} />
        </Form.Item>
      </div>
      <Form.Item name="connectionCount" label={t('fields.connections')}>
        <InputNumber min={0} precision={0} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item
        name="boundaryText"
        label={t('fields.boundary')}
        extra={t('fields.boundaryHint')}
        rules={[
          { required: true, message: t('validation.required') },
          { validator: (_, v: string | undefined) => (!v || parseBoundary(v) ? Promise.resolve() : Promise.reject(new Error(t('validation.boundary')))) },
        ]}
      >
        <Input.TextArea rows={6} placeholder={'22.3101, 114.1652\n22.3101, 114.1741\n22.3178, 114.1741'} spellCheck={false} style={{ fontFamily: 'var(--font-mono, monospace)' }} />
      </Form.Item>
      <Form.Item name="notes" label={t('fields.notes')}>
        <Input.TextArea rows={2} />
      </Form.Item>
      <FormActions onCancel={onCancel} submitting={submitting} label={submitLabel} />
    </Form>
  )
}

// ------------------------------------------------------------------ pipe form
interface PipeValues {
  code: string
  material: PipeMaterial
  diameterMm: number
  installedYear: number | null
  status: PipeStatus
  velocityMps: number
  zoneId: string | null
  notes: string
}

export function PipeForm({ pipe, submitting, onSubmit, onCancel }: { pipe: Pipe; submitting: boolean; onSubmit: (v: PipeUpdate) => void; onCancel: () => void }) {
  const { t } = useTranslation('network')
  const { options } = useEnum()
  const zones = useZoneOptions()
  return (
    <Form<PipeValues>
      layout="vertical"
      requiredMark="optional"
      initialValues={{ code: pipe.code, material: pipe.material, diameterMm: pipe.diameterMm, installedYear: pipe.installedYear, status: pipe.status, velocityMps: pipe.velocityMps, zoneId: pipe.zoneId, notes: pipe.notes ?? '' }}
      onFinish={(v) => onSubmit({ code: v.code.trim(), material: v.material, diameterMm: v.diameterMm, installedYear: v.installedYear ?? null, status: v.status, velocityMps: v.velocityMps, zoneId: v.zoneId ?? null, notes: v.notes?.trim() || null })}
    >
      <div className="network__formgrid">
        <Form.Item name="code" label={t('fields.code')} rules={[{ required: true, whitespace: true, message: t('validation.required') }]}>
          <Input />
        </Form.Item>
        <Form.Item name="status" label={t('fields.status')}>
          <Select options={options('pipeStatus', ENUM_VALUES.pipeStatus)} />
        </Form.Item>
        <Form.Item name="material" label={t('fields.material')} rules={[{ required: true, message: t('validation.required') }]}>
          <Select options={options('pipeMaterial', ENUM_VALUES.pipeMaterial)} />
        </Form.Item>
        <Form.Item name="diameterMm" label={`${t('fields.diameter')} (mm)`} rules={[{ required: true, message: t('validation.required') }]}>
          <InputNumber min={1} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="installedYear" label={t('fields.installedYear')}>
          <InputNumber min={1800} max={THIS_YEAR + 5} precision={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="velocityMps" label={`${t('fields.velocity')} (m/s)`} extra={t('fields.velocityHint')} rules={[{ required: true, message: t('validation.required') }]}>
          <InputNumber min={100} max={2000} style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <Form.Item name="zoneId" label={t('fields.zone')}>
        <Select allowClear showSearch optionFilterProp="label" options={zones} placeholder={t('fields.noZone')} />
      </Form.Item>
      <Form.Item name="notes" label={t('fields.notes')}>
        <Input.TextArea rows={2} />
      </Form.Item>
      <FormActions onCancel={onCancel} submitting={submitting} label={t('actions.saveChanges')} />
    </Form>
  )
}

// ----------------------------------------------------------------- asset form
function PipeSelect({ value, onChange, initial }: { value?: string | null; onChange?: (v: string | null) => void; initial?: { value: string; label: string } }) {
  const { t } = useTranslation('network')
  const [term, setTerm] = useState('')
  const q = useQuery({ queryKey: ['pipes', 'options', term], queryFn: () => unwrap(api.GET('/pipes', { params: { query: { q: term || undefined, pageSize: 20, sort: 'code' } } })), placeholderData: (prev) => prev })
  const options = (q.data?.items ?? []).map((p) => ({ value: p.id, label: p.code }))
  if (initial && !options.some((o) => o.value === initial.value)) options.unshift(initial)
  return <Select allowClear showSearch filterOption={false} value={value ?? undefined} onChange={(v) => onChange?.(v ?? null)} onSearch={setTerm} loading={q.isFetching} options={options} placeholder={t('fields.noPipe')} />
}

function DeviceSelect({ value, onChange, initial }: { value?: string | null; onChange?: (v: string | null) => void; initial?: { value: string; label: string } }) {
  const { t } = useTranslation('network')
  const [term, setTerm] = useState('')
  const q = useQuery({ queryKey: ['devices', 'options', term], queryFn: () => unwrap(api.GET('/devices', { params: { query: { q: term || undefined, pageSize: 20, sort: 'name' } } })), placeholderData: (prev) => prev })
  const options = (q.data?.items ?? []).map((d) => ({ value: d.id, label: d.name }))
  if (initial && !options.some((o) => o.value === initial.value)) options.unshift(initial)
  return <Select allowClear showSearch filterOption={false} value={value ?? undefined} onChange={(v) => onChange?.(v ?? null)} onSearch={setTerm} loading={q.isFetching} options={options} placeholder={t('fields.noSensor')} />
}

interface AssetValues {
  type: AssetType
  code: string
  name: string
  lat: number
  lng: number
  address: string
  pipeId: string | null
  deviceId: string | null
  status: AssetStatus
  installedYear: number | null
  notes: string
}

export function AssetForm({ asset, submitting, submitLabel, onSubmit, onCancel }: { asset?: NetworkAsset; submitting: boolean; submitLabel: string; onSubmit: (v: Omit<NetworkAssetCreate, 'projectId'>) => void; onCancel: () => void }) {
  const { t } = useTranslation('network')
  const { options } = useEnum()
  const pipeQ = useQuery({ queryKey: ['pipes', asset?.pipeId], queryFn: () => unwrap(api.GET('/pipes/{pipeId}', { params: { path: { pipeId: asset!.pipeId! } } })), enabled: !!asset?.pipeId })
  const initial: Partial<AssetValues> = asset
    ? { type: asset.type, code: asset.code, name: asset.name ?? '', lat: asset.location.lat, lng: asset.location.lng, address: asset.location.address ?? '', pipeId: asset.pipeId, deviceId: asset.device?.id ?? null, status: asset.status, installedYear: asset.installedYear, notes: asset.notes ?? '' }
    : { type: 'valve', status: 'in_service' }
  return (
    <Form<AssetValues>
      layout="vertical"
      requiredMark="optional"
      initialValues={initial}
      onFinish={(v) => onSubmit({ type: v.type, code: v.code.trim(), name: v.name?.trim() || null, location: { lat: v.lat, lng: v.lng, address: v.address?.trim() || null }, pipeId: v.pipeId ?? null, deviceId: v.deviceId ?? null, status: v.status, installedYear: v.installedYear ?? null, notes: v.notes?.trim() || null })}
    >
      <div className="network__formgrid">
        <Form.Item name="type" label={t('fields.type')} rules={[{ required: true, message: t('validation.required') }]}>
          <Select options={options('assetType', ENUM_VALUES.assetType)} />
        </Form.Item>
        <Form.Item name="code" label={t('fields.code')} rules={[{ required: true, whitespace: true, message: t('validation.required') }]}>
          <Input />
        </Form.Item>
        <Form.Item name="lat" label={t('fields.latitude')} rules={[{ required: true, message: t('validation.required') }, { type: 'number', min: -90, max: 90, message: t('validation.latitude') }]}>
          <InputNumber step={0.0001} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="lng" label={t('fields.longitude')} rules={[{ required: true, message: t('validation.required') }, { type: 'number', min: -180, max: 180, message: t('validation.longitude') }]}>
          <InputNumber step={0.0001} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="status" label={t('fields.status')}>
          <Select options={options('assetStatus', ENUM_VALUES.assetStatus)} />
        </Form.Item>
        <Form.Item name="installedYear" label={t('fields.installedYear')}>
          <InputNumber min={1800} max={THIS_YEAR + 5} precision={0} style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <Form.Item name="name" label={t('fields.name')}>
        <Input />
      </Form.Item>
      <Form.Item name="address" label={t('fields.address')}>
        <Input />
      </Form.Item>
      <Form.Item name="pipeId" label={t('fields.pipe')} extra={t('fields.pipeHint')}>
        <PipeSelect initial={asset?.pipeId ? { value: asset.pipeId, label: pipeQ.data?.code ?? asset.pipeId } : undefined} />
      </Form.Item>
      <Form.Item name="deviceId" label={t('fields.mountedSensor')}>
        <DeviceSelect initial={asset?.device ? { value: asset.device.id, label: asset.device.name } : undefined} />
      </Form.Item>
      <Form.Item name="notes" label={t('fields.notes')}>
        <Input.TextArea rows={2} />
      </Form.Item>
      <FormActions onCancel={onCancel} submitting={submitting} label={submitLabel} />
    </Form>
  )
}

// ------------------------------------------------------------- create dialogs
/** Project being worked in; asks when the header scope is "all projects". */
function useProjectPicker() {
  const { t } = useTranslation('network')
  const { fixed, projects, initial } = useProjectChoice()
  const [chosen, setChosen] = useState<string | undefined>()
  const projectId = fixed ?? chosen ?? initial
  const picker =
    !fixed && projects.length > 1 ? (
      <Form layout="vertical" style={{ marginBottom: 0 }}>
        <Form.Item label={t('fields.project')}>
          <Select value={projectId} onChange={setChosen} options={projects.map((p) => ({ value: p.id, label: p.name }))} />
        </Form.Item>
      </Form>
    ) : null
  return { projectId, picker }
}

export function ZoneCreateModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (z: Zone) => void }) {
  const { t } = useTranslation('network')
  const { message } = App.useApp()
  const refresh = useRefreshNetwork()
  const { projectId, picker } = useProjectPicker()
  const create = useMutation({
    mutationFn: (body: ZoneCreate) => unwrap(api.POST('/zones', { body })),
    onSuccess: (z) => {
      refresh()
      void message.success(t('messages.zoneCreated', { name: z.name }))
      onCreated(z)
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })
  return (
    <Modal open={open} onCancel={onClose} title={t('create.zoneTitle')} footer={null} destroyOnHidden width={560}>
      {picker}
      {projectId && <ZoneForm submitting={create.isPending} submitLabel={t('actions.createZone')} onCancel={onClose} onSubmit={(v) => create.mutate({ ...v, projectId })} />}
    </Modal>
  )
}

export function AssetCreateModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (a: NetworkAsset) => void }) {
  const { t } = useTranslation('network')
  const { message } = App.useApp()
  const refresh = useRefreshNetwork()
  const { projectId, picker } = useProjectPicker()
  const create = useMutation({
    mutationFn: (body: NetworkAssetCreate) => unwrap(api.POST('/assets', { body })),
    onSuccess: (a) => {
      refresh()
      void message.success(t('messages.assetCreated', { code: a.code }))
      onCreated(a)
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })
  return (
    <Modal open={open} onCancel={onClose} title={t('create.assetTitle')} footer={null} destroyOnHidden width={560}>
      {picker}
      {projectId && <AssetForm submitting={create.isPending} submitLabel={t('actions.createAsset')} onCancel={onClose} onSubmit={(v) => create.mutate({ ...v, projectId })} />}
    </Modal>
  )
}

// --------------------------------------------------------------------- import
const LAYERS = ['pipes', 'zones', 'assets'] as const
type Layer = (typeof LAYERS)[number]

export function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('network')
  const { message } = App.useApp()
  const refresh = useRefreshNetwork()
  const { projectId, picker } = useProjectPicker()
  const [layer, setLayer] = useState<Layer>('pipes')
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  const run = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      fd.append('file', file!)
      fd.append('projectId', projectId!)
      fd.append('layer', layer)
      return unwrap(api.POST('/network/import', { body: { file: '', projectId: projectId!, layer }, bodySerializer: () => fd }))
    },
    onSuccess: (r) => {
      setResult(r)
      refresh()
      void message.success(t('messages.imported', { count: r.created }))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })
  const close = () => {
    setFile(null)
    setResult(null)
    run.reset()
    onClose()
  }

  return (
    <Modal
      open={open}
      onCancel={close}
      title={t('import.title')}
      destroyOnHidden
      width={560}
      footer={
        result ? (
          <Button type="primary" onClick={close}>{t('actions.done')}</Button>
        ) : (
          <>
            <Button onClick={close}>{t('actions.cancel')}</Button>
            <Button type="primary" disabled={!file || !projectId} loading={run.isPending} onClick={() => run.mutate()}>{t('actions.importFile')}</Button>
          </>
        )
      }
    >
      {result ? (
        <div className="stack">
          <Alert type={result.errors.length ? 'warning' : 'success'} showIcon title={t('import.summary', { created: result.created, skipped: result.skipped })} />
          {result.errors.length > 0 && (
            <Table size="small" rowKey="row" pagination={false} dataSource={result.errors} columns={[{ title: t('import.row'), dataIndex: 'row', width: 80 }, { title: t('import.problem'), dataIndex: 'message' }]} />
          )}
        </div>
      ) : (
        <>
          {picker}
        <Form layout="vertical">
          <Form.Item label={t('import.layer')}>
            <Select value={layer} onChange={setLayer} options={LAYERS.map((l) => ({ value: l, label: t(`import.layers.${l}`) }))} />
          </Form.Item>
          <Form.Item label={t('import.file')} extra={t('import.fileHint')}>
            <Upload.Dragger accept=".geojson,.json,.zip" maxCount={1} beforeUpload={(f) => { setFile(f); return false }} onRemove={() => setFile(null)} fileList={file ? [{ uid: '1', name: file.name, status: 'done' }] : []}>
              <p style={{ margin: 0 }}><UploadIcon size={22} /></p>
              <p style={{ margin: '8px 0 0' }}>{t('import.drop')}</p>
            </Upload.Dragger>
          </Form.Item>
        </Form>
        </>
      )}
    </Modal>
  )
}

