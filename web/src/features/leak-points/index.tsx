import { useQuery } from '@tanstack/react-query'
import { App, Button, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download, MapPin, Plus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { GeoPoint, LeakPoint, LeakSource, LeakStatus } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { PageHeader, Panel, TimeAgo, UserAvatar } from '@/components/Layout'
import { MapView } from '@/components/MapView'
import { LeakPopup } from '@/components/MapView/popups'
import { PipeBar } from '@/components/PipeBar'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useCan, useSession } from '@/stores/session'
import { STATUS_META } from '@/theme/status'
import { LeakDrawer } from './LeakDrawer'
import { ReportLeak } from './ReportLeak'
import './leak-points.css'

/**
 * Leak points: map and list of the same filtered set, side by side.
 * URL parameters: `status` (pre-filter, repeatable) and `id` (open the detail drawer).
 */
export default function LeakPoints() {
  const { t } = useTranslation('leakPoints')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const projectId = useSession((s) => s.projectId)
  const canWrite = useCan('leak_points.write')
  const [params, setParams] = useSearchParams()
  const table = useTableState({ pageSize: 20, sort: '-detectedAt' })

  const [sources, setSources] = useState<LeakSource[]>([])
  const [zoneId, setZoneId] = useState<string>()
  const [term, setTerm] = useState('')
  const statuses = params.getAll('status') as LeakStatus[]
  const openId = params.get('id')
  const [popup, setPopup] = useState<{ id: string; at: GeoPoint } | null>(null)
  const [focus, setFocus] = useState<GeoPoint | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<(GeoPoint & { n: number }) | null>(null)

  const setParam = (next: Record<string, string | string[] | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      p.delete(k)
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x))
      else if (v) p.set(k, v)
    }
    setParams(p, { replace: true })
  }

  const base = { source: sources, zoneId, q: term || undefined }
  const filters = { ...base, status: statuses }
  const filtered = statuses.length > 0 || sources.length > 0 || !!zoneId || !!term

  const list = useQuery({ queryKey: ['leak-points', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/leak-points', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })
  // Everything except the status filter: feeds the stage bar, and the map after narrowing by status.
  const all = useQuery({ queryKey: ['leak-points', 'stages', base], queryFn: () => unwrap(api.GET('/leak-points', { params: { query: { ...base, pageSize: 500 } } })), placeholderData: (prev) => prev })
  const devices = useQuery({ queryKey: ['devices', 'map', 'background'], queryFn: () => unwrap(api.GET('/devices/map', { params: { query: {} } })) })
  const zones = useQuery({ queryKey: ['zones', 'options'], queryFn: () => unwrap(api.GET('/zones', { params: { query: { pageSize: 200 } } })), staleTime: 300_000, retry: false })

  const mapLeaks = useMemo(() => {
    const items = all.data?.items ?? []
    const shown = statuses.length ? items.filter((l) => statuses.includes(l.status)) : items
    return shown.map((l) => ({ id: l.id, code: l.code, status: l.status, location: l.location }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.data, statuses.join('|')])

  const counts = useMemo(() => {
    const c: Record<LeakStatus, number> = { suspected: 0, confirmed: 0, repaired: 0, dismissed: 0 }
    for (const l of all.data?.items ?? []) c[l.status] += 1
    return c
  }, [all.data])

  const segments = ENUM_VALUES.leakStatus.map((s) => ({ key: s, label: label('leakStatus', s), value: counts[s], tone: STATUS_META.leakStatus[s].tone, glyph: STATUS_META.leakStatus[s].glyph }))

  const selectStage = (key: string) => {
    table.resetPage()
    setParam({ status: statuses.length === 1 && statuses[0] === key ? null : [key] })
  }

  const open = (l: { id: string; location: GeoPoint }) => {
    setFocus({ lat: l.location.lat, lng: l.location.lng })
    setPopup(null)
    setParam({ id: l.id })
  }

  const startPick = () => {
    setPicking(true)
    setPopup(null)
    setParam({ id: null })
  }
  const stopPick = () => setPicking(false)

  const exportCsv = async () => {
    try {
      const rows = await unwrap(api.GET('/leak-points', { params: { query: { ...filters, pageSize: 1000, sort: '-detectedAt' } } }))
      downloadCsv(`${t('exportFile')}.csv`, rows.items, [
        { header: t('columns.code'), value: (l) => l.code },
        { header: t('filters.status'), value: (l) => label('leakStatus', l.status) },
        { header: t('filters.source'), value: (l) => label('leakSource', l.source) },
        { header: t('columns.address'), value: (l) => l.location.address },
        { header: t('filters.zone'), value: (l) => l.zoneName },
        { header: t('labels.latitude'), value: (l) => l.location.lat },
        { header: t('labels.longitude'), value: (l) => l.location.lng },
        { header: `${t('columns.confidence')} (%)`, value: (l) => l.confidencePct },
        { header: t('columns.loss'), value: (l) => l.estimatedLossLpm },
        { header: t('fields.pipeMaterial'), value: (l) => (l.pipeMaterial ? label('pipeMaterial', l.pipeMaterial) : '') },
        { header: t('fields.pipeDiameter'), value: (l) => l.pipeDiameterMm },
        { header: t('columns.detected'), value: (l) => l.detectedAt },
        { header: t('columns.assignee'), value: (l) => l.assignee?.name },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<LeakPoint> = [
    { title: t('columns.code'), dataIndex: 'code', sorter: true, render: (v: string) => <span style={{ fontWeight: 500 }}>{v}</span> },
    { title: t('filters.status'), dataIndex: 'status', sorter: true, render: (_, l) => <StatusBadge group="leakStatus" value={l.status} /> },
    { title: t('columns.address'), dataIndex: ['location', 'address'], render: (_, l) => <span className="truncate" style={{ display: 'inline-block', maxWidth: 220 }}>{l.location.address ?? f.coords(l.location.lat, l.location.lng)}</span> },
    { title: t('filters.zone'), dataIndex: 'zoneName', render: (v: string | null) => v ?? '—' },
    { title: t('columns.confidence'), dataIndex: 'confidencePct', sorter: true, align: 'right', render: (v: number | null) => <span className="num">{f.percent(v)}</span> },
    { title: t('columns.loss'), dataIndex: 'estimatedLossLpm', sorter: true, align: 'right', render: (v: number | null) => <span className="num">{f.number(v, 1)}</span> },
    { title: t('columns.pipe'), dataIndex: 'pipeMaterial', render: (_, l) => (l.pipeMaterial ? `${label('pipeMaterial', l.pipeMaterial)} DN${l.pipeDiameterMm ?? '—'}` : '—') },
    { title: t('columns.detected'), dataIndex: 'detectedAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => <TimeAgo iso={v} /> },
    { title: t('columns.assignee'), dataIndex: ['assignee', 'name'], render: (_, l) => <UserAvatar name={l.assignee?.name} size={22} /> },
  ]

  const leaksOnMap = picked && reportOpen ? [...mapLeaks, { id: '__new__', code: '', status: 'suspected' as LeakStatus, location: picked }] : mapLeaks

  return (
    <div className="page page--fill">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <>
            <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>
              {t('actions.export')}
            </Button>
            {canWrite && (
              <Button type="primary" icon={<Plus size={15} />} onClick={() => setReportOpen(true)}>
                {t('actions.report')}
              </Button>
            )}
          </>
        }
      />

      <Panel className="leaks__stages">
        <PipeBar segments={segments} onSelect={selectStage} ariaLabel={t('stages')} />
      </Panel>

      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 210 }} placeholder={t('filters.status')} aria-label={t('filters.status')} value={statuses} options={options('leakStatus', ENUM_VALUES.leakStatus)} onChange={(v) => { table.resetPage(); setParam({ status: v }) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 210 }} placeholder={t('filters.source')} aria-label={t('filters.source')} value={sources} options={options('leakSource', ENUM_VALUES.leakSource)} onChange={(v) => { table.resetPage(); setSources(v) }} />
        <Select allowClear style={{ width: 190 }} placeholder={t('filters.zone')} aria-label={t('filters.zone')} value={zoneId} options={(zones.data?.items ?? []).map((z) => ({ value: z.id, label: z.name }))} onChange={(v) => { table.resetPage(); setZoneId(v) }} />
        <Input allowClear style={{ width: 280 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('count', { count: list.data?.total ?? 0, formatted: f.number(list.data?.total ?? 0) })}</span>
      </div>

      <div className="leaks__body">
        <Panel flush className={`leaks__map ${picking ? 'leaks__map--picking' : ''}`}>
          {picking && (
            <div className="leaks__pick" role="status">
              <MapPin size={16} />
              <span className="grow">{t('pick.banner')}</span>
              <Button size="small" icon={<X size={14} />} onClick={stopPick}>
                {t('pick.cancel')}
              </Button>
            </div>
          )}
          <MapView
            devices={devices.data?.items}
            mutedDevices
            leaks={leaksOnMap}
            legend={['leaks']}
            fitKey={`${projectId}|${zoneId ?? ''}`}
            focus={focus}
            selected={openId ? { type: 'leak', id: openId } : popup ? { type: 'leak', id: popup.id } : null}
            onSelect={(sel, at) => {
              if (picking) {
                setPicked({ lat: at.lat, lng: at.lng, n: Date.now() })
                setPicking(false)
                void message.success(t('pick.placed'))
                return
              }
              setPopup(sel?.type === 'leak' && sel.id !== '__new__' ? { id: sel.id, at } : null)
            }}
            popup={popup && !picking ? { at: popup.at, content: <LeakPopup leakPointId={popup.id} onClose={() => setPopup(null)} onOpen={(id) => open({ id, location: popup.at })} /> } : null}
            onPopupClose={() => setPopup(null)}
          />
        </Panel>
        <Panel flush className="leaks__list">
          <DataTable<LeakPoint>
            rowKey="id"
            columns={columns}
            query={list}
            table={table}
            filtered={filtered}
            emptyTitle={t('empty')}
            emptyHint={t('emptyHint')}
            onRowClick={open}
            rowClassName={(l) => (l.id === openId ? 'ant-table-row-selected' : '')}
            sticky
          />
        </Panel>
      </div>

      <LeakDrawer leakId={openId} onClose={() => setParam({ id: null })} />
      <ReportLeak
        open={reportOpen && !picking}
        picked={picked}
        onPick={startPick}
        onClose={() => {
          setReportOpen(false)
          setPicked(null)
          setPicking(false)
        }}
        onCreated={(l) => {
          setReportOpen(false)
          setPicked(null)
          open(l)
        }}
      />
    </div>
  )
}
