import { useMutation, useQuery } from '@tanstack/react-query'
import { App, Button, Drawer } from 'antd'
import { Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { GeoPoint, NetworkAsset, NetworkAssetUpdate, Pipe, PipeUpdate, Zone, ZoneUpdate } from '@/api/types'
import { linkTo } from '@/app/nav'
import { useConfirmDelete } from '@/components/DataTable'
import { DescList, TimeAgo } from '@/components/Layout'
import { Async } from '@/components/States'
import { EnumTag, StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { centroid } from './geo'
import { AssetForm, PipeForm, ZoneForm } from './Forms'
import { THIS_YEAR, useRefreshNetwork } from './hooks'

interface DrawerProps {
  id: string | null
  onClose: () => void
  /** Called with the record's position when it loads, so the map can fly there. */
  onLocate: (p: GeoPoint) => void
}

/** Shell shared by the three drawers: title, edit and delete actions, and an edit mode. */
function Shell<T extends { id: string }>({ id, onClose, title, query, canWrite, onDelete, deleting, editing, setEditing, view, edit }: {
  id: string | null
  onClose: () => void
  title: (v: T) => ReactNode
  query: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }
  canWrite: boolean
  onDelete: (v: T) => void
  deleting: boolean
  editing: boolean
  setEditing: (v: boolean) => void
  view: (v: T) => ReactNode
  edit: (v: T) => ReactNode
}) {
  const { t } = useTranslation('network')
  const v = query.data
  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      size={520}
      mask={false}
      destroyOnHidden
      title={v ? title(v) : ' '}
      extra={
        v &&
        canWrite &&
        !editing && (
          <span className="row">
            <Button icon={<Pencil size={15} />} onClick={() => setEditing(true)}>{t('actions.edit')}</Button>
            <Button danger icon={<Trash2 size={15} />} loading={deleting} onClick={() => onDelete(v)}>{t('actions.delete')}</Button>
          </span>
        )
      }
    >
      {id && <Async query={query} rows={8}>{(x) => (editing ? edit(x) : view(x))}</Async>}
    </Drawer>
  )
}

const dash = <span className="faint">—</span>

// ----------------------------------------------------------------------- zone
export function ZoneDrawer({ id, onClose, onLocate }: DrawerProps) {
  const { t } = useTranslation('network')
  const { message } = App.useApp()
  const f = useFormat()
  const canWrite = useCan('network.write')
  const confirmDelete = useConfirmDelete()
  const refresh = useRefreshNetwork()
  const [editing, setEditing] = useState(false)
  useEffect(() => setEditing(false), [id])

  const q = useQuery({ queryKey: ['zones', id], queryFn: () => unwrap(api.GET('/zones/{zoneId}', { params: { path: { zoneId: id! } } })), enabled: !!id })
  const stats = useQuery({ queryKey: ['network', 'stats', 'zone', id], queryFn: () => unwrap(api.GET('/network/stats', { params: { query: { zoneId: id! } } })), enabled: !!id })
  const zone = q.data
  useEffect(() => {
    if (zone && id) onLocate(centroid(zone.boundary))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone?.id, id])

  const save = useMutation({
    mutationFn: (body: ZoneUpdate) => unwrap(api.PATCH('/zones/{zoneId}', { params: { path: { zoneId: id! } }, body })),
    onSuccess: () => {
      refresh()
      setEditing(false)
      void message.success(t('messages.saved'))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })
  const del = useMutation({
    mutationFn: () => unwrap(api.DELETE('/zones/{zoneId}', { params: { path: { zoneId: id! } } })),
    onSuccess: () => {
      refresh()
      onClose()
      void message.success(t('messages.deleted'))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })

  return (
    <Shell<Zone>
      id={id}
      onClose={onClose}
      query={q}
      title={(z) => <span className="row" style={{ gap: 10 }}>{z.name}<EnumTag group="zoneType" value={z.type} /></span>}
      canWrite={canWrite}
      deleting={del.isPending}
      onDelete={(z) => confirmDelete(z.name, () => del.mutateAsync())}
      editing={editing}
      setEditing={setEditing}
      edit={(z) => <ZoneForm zone={z} submitting={save.isPending} submitLabel={t('actions.saveChanges')} onCancel={() => setEditing(false)} onSubmit={(v) => save.mutate(v)} />}
      view={(z) => (
        <div className="stack" style={{ gap: 20 }}>
          <DescList
            columns={2}
            items={[
              { label: t('fields.code'), value: z.code },
              { label: t('fields.type'), value: <EnumTag group="zoneType" value={z.type} /> },
              { label: t('fields.area'), value: `${f.number(z.areaKm2, 2)} km²` },
              { label: t('fields.pipeLength'), value: `${f.number(z.pipeLengthKm, 2)} km` },
              { label: t('fields.connections'), value: f.number(z.connectionCount) },
              { label: t('fields.sensors'), value: <span className="row">{f.number(z.deviceCount)}{z.deviceCount > 0 && <Link to="/sensors">{t('drawer.viewSensors')}</Link>}</span> },
              { label: t('fields.openLeaks'), value: f.number(z.openLeakCount) },
              { label: t('fields.openAlarms'), value: f.number(z.openAlarmCount) },
              { label: t('fields.boundaryPoints'), value: f.number(z.boundary.length) },
              { label: t('fields.created'), value: f.date(z.createdAt) },
              { label: t('fields.notes'), value: z.notes },
            ]}
          />
          <section className="stack" style={{ gap: 8 }}>
            <h3 className="network__h">{t('drawer.pipesInZone')}</h3>
            <Async query={stats} rows={3} compact>
              {(s) =>
                s.pipeCount === 0 ? (
                  <span className="muted">{t('drawer.noPipesInZone')}</span>
                ) : (
                  <DescList
                    items={[
                      { label: t('drawer.pipeCount'), value: f.number(s.pipeCount) },
                      ...s.byMaterial.map((m) => ({ label: <EnumTag group="pipeMaterial" value={m.material} />, value: t('drawer.materialLine', { km: f.number(m.lengthKm, 2), count: m.pipeCount }) })),
                      { label: t('drawer.assetCount'), value: f.number(s.assetCount) },
                      { label: t('drawer.coverage'), value: f.percent(s.sensorCoveragePct, 1) },
                    ]}
                  />
                )
              }
            </Async>
          </section>
        </div>
      )}
    />
  )
}

// ----------------------------------------------------------------------- pipe
export function PipeDrawer({ id, onClose, onLocate }: DrawerProps) {
  const { t } = useTranslation('network')
  const { message } = App.useApp()
  const f = useFormat()
  const canWrite = useCan('network.write')
  const confirmDelete = useConfirmDelete()
  const refresh = useRefreshNetwork()
  const [editing, setEditing] = useState(false)
  useEffect(() => setEditing(false), [id])

  const q = useQuery({ queryKey: ['pipes', id], queryFn: () => unwrap(api.GET('/pipes/{pipeId}', { params: { path: { pipeId: id! } } })), enabled: !!id })
  const pipe = q.data
  useEffect(() => {
    if (pipe && id) onLocate(pipe.path[Math.floor(pipe.path.length / 2)] ?? pipe.path[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipe?.id, id])

  const save = useMutation({
    mutationFn: (body: PipeUpdate) => unwrap(api.PATCH('/pipes/{pipeId}', { params: { path: { pipeId: id! } }, body })),
    onSuccess: () => {
      refresh()
      setEditing(false)
      void message.success(t('messages.saved'))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })
  const del = useMutation({
    mutationFn: () => unwrap(api.DELETE('/pipes/{pipeId}', { params: { path: { pipeId: id! } } })),
    onSuccess: () => {
      refresh()
      onClose()
      void message.success(t('messages.deleted'))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })

  return (
    <Shell<Pipe>
      id={id}
      onClose={onClose}
      query={q}
      title={(p) => <span className="row" style={{ gap: 10 }}>{p.code}<StatusBadge group="pipeStatus" value={p.status} /></span>}
      canWrite={canWrite}
      deleting={del.isPending}
      onDelete={(p) => confirmDelete(p.code, () => del.mutateAsync())}
      editing={editing}
      setEditing={setEditing}
      edit={(p) => <PipeForm pipe={p} submitting={save.isPending} onCancel={() => setEditing(false)} onSubmit={(v) => save.mutate(v)} />}
      view={(p) => (
        <DescList
          columns={2}
          items={[
            { label: t('fields.material'), value: <EnumTag group="pipeMaterial" value={p.material} /> },
            { label: t('fields.diameter'), value: `${p.diameterMm} mm` },
            { label: t('fields.length'), value: `${f.number(p.lengthM, 1)} m` },
            { label: t('fields.velocity'), value: `${f.number(p.velocityMps)} m/s` },
            { label: t('fields.installedYear'), value: p.installedYear == null ? dash : t('drawer.yearAge', { year: p.installedYear, age: THIS_YEAR - p.installedYear }) },
            { label: t('fields.zone'), value: p.zoneId ? <Link to={linkTo.zone(p.zoneId)}>{p.zoneName}</Link> : dash },
            { label: t('fields.status'), value: <StatusBadge group="pipeStatus" value={p.status} variant="plain" /> },
            { label: t('fields.leakCount'), value: f.number(p.leakCount) },
            { label: t('fields.lastLeak'), value: p.lastLeakAt ? <TimeAgo iso={p.lastLeakAt} /> : dash },
            { label: t('fields.pathPoints'), value: f.number(p.path.length) },
            { label: t('fields.created'), value: f.date(p.createdAt) },
            { label: t('fields.notes'), value: p.notes },
          ]}
        />
      )}
    />
  )
}

// ---------------------------------------------------------------------- asset
export function AssetDrawer({ id, onClose, onLocate }: DrawerProps) {
  const { t } = useTranslation('network')
  const { message } = App.useApp()
  const f = useFormat()
  const canWrite = useCan('network.write')
  const confirmDelete = useConfirmDelete()
  const refresh = useRefreshNetwork()
  const [editing, setEditing] = useState(false)
  useEffect(() => setEditing(false), [id])

  const q = useQuery({ queryKey: ['assets', id], queryFn: () => unwrap(api.GET('/assets/{assetId}', { params: { path: { assetId: id! } } })), enabled: !!id })
  const asset = q.data
  useEffect(() => {
    if (asset && id) onLocate({ lat: asset.location.lat, lng: asset.location.lng })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset?.id, id])

  const save = useMutation({
    mutationFn: (body: NetworkAssetUpdate) => unwrap(api.PATCH('/assets/{assetId}', { params: { path: { assetId: id! } }, body })),
    onSuccess: () => {
      refresh()
      setEditing(false)
      void message.success(t('messages.saved'))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })
  const del = useMutation({
    mutationFn: () => unwrap(api.DELETE('/assets/{assetId}', { params: { path: { assetId: id! } } })),
    onSuccess: () => {
      refresh()
      onClose()
      void message.success(t('messages.deleted'))
    },
    onError: (e) => void message.error(e instanceof Error ? e.message : t('messages.failed')),
  })

  return (
    <Shell<NetworkAsset>
      id={id}
      onClose={onClose}
      query={q}
      title={(a) => <span className="row" style={{ gap: 10 }}>{a.code}<StatusBadge group="assetStatus" value={a.status} /></span>}
      canWrite={canWrite}
      deleting={del.isPending}
      onDelete={(a) => confirmDelete(a.code, () => del.mutateAsync())}
      editing={editing}
      setEditing={setEditing}
      edit={(a) => <AssetForm asset={a} submitting={save.isPending} submitLabel={t('actions.saveChanges')} onCancel={() => setEditing(false)} onSubmit={(v) => save.mutate(v)} />}
      view={(a) => (
        <DescList
          columns={2}
          items={[
            { label: t('fields.type'), value: <EnumTag group="assetType" value={a.type} /> },
            { label: t('fields.name'), value: a.name },
            { label: t('fields.address'), value: a.location.address },
            { label: t('fields.coordinates'), value: f.coords(a.location.lat, a.location.lng) },
            { label: t('fields.zone'), value: a.zoneId ? <Link to={linkTo.zone(a.zoneId)}>{a.zoneName}</Link> : dash },
            { label: t('fields.pipe'), value: a.pipeId ? <Link to={linkTo.pipe(a.pipeId)}>{t('drawer.openPipe')}</Link> : dash },
            { label: t('fields.status'), value: <StatusBadge group="assetStatus" value={a.status} variant="plain" /> },
            { label: t('fields.installedYear'), value: a.installedYear },
            { label: t('fields.mountedSensor'), value: a.device ? <Link to={linkTo.device(a.device.id)}>{a.device.name}</Link> : t('drawer.noSensor') },
            { label: t('fields.serialNumber'), value: a.device?.serialNumber },
            { label: t('fields.created'), value: f.date(a.createdAt) },
            { label: t('fields.notes'), value: a.notes },
          ]}
        />
      )}
    />
  )
}
