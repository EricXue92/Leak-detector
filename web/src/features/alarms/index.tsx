import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, DatePicker, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { Dayjs } from 'dayjs'
import { Download, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import { useRealtime } from '@/api/realtime'
import type { Alarm, AlarmSeverity, AlarmStatus, AlarmType } from '@/api/types'
import { linkTo } from '@/app/nav'
import { DataTable, useTableState } from '@/components/DataTable'
import { PageHeader, Panel, Stat, StatRow, TimeAgo, UserAvatar } from '@/components/Layout'
import { ENUM_VALUES, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { AlarmDrawer } from './AlarmDrawer'
import './alarms.css'

const UNRESOLVED: AlarmStatus[] = ['open', 'acknowledged']
const STATUS_VALUES = new Set<string>(ENUM_VALUES.alarmStatus)

/**
 * Alarm centre. URL parameters: `status` (pre-filter, repeatable) and `id` (open the detail drawer).
 */
export default function Alarms() {
  const { t } = useTranslation('alarms')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const f = useFormat()
  const canWrite = useCan('alarms.write')
  const [params, setParams] = useSearchParams()
  const table = useTableState({ pageSize: 20, sort: '-occurredAt' })

  const initial = params.getAll('status').filter((s) => STATUS_VALUES.has(s)) as AlarmStatus[]
  const [statuses, setStatuses] = useState<AlarmStatus[]>(initial.length ? initial : UNRESOLVED)
  const [severities, setSeverities] = useState<AlarmSeverity[]>([])
  const [types, setTypes] = useState<AlarmType[]>([])
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [term, setTerm] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const openId = params.get('id')

  const setId = (id: string | null) => {
    const p = new URLSearchParams(params)
    if (id) p.set('id', id)
    else p.delete('id')
    setParams(p, { replace: true })
  }

  const filters = {
    status: statuses,
    severity: severities,
    type: types,
    from: range?.[0] ? range[0].startOf('day').toISOString() : undefined,
    to: range?.[1] ? range[1].endOf('day').toISOString() : undefined,
    q: term || undefined,
  }
  const filtered = statuses.length > 0 || severities.length > 0 || types.length > 0 || !!range?.[0] || !!range?.[1] || !!term

  const list = useQuery({ queryKey: ['alarms', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/alarms', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })
  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => unwrap(api.GET('/dashboard/summary')), staleTime: 15_000 })
  const counts = summary.data?.alarms

  const apply = (next: { status?: AlarmStatus[]; severity?: AlarmSeverity[] }) => {
    table.resetPage()
    setStatuses(next.status ?? UNRESOLVED)
    setSeverities(next.severity ?? [])
    setTypes([])
    setRange(null)
    setTerm('')
  }
  const num = (n: number | undefined) => (n == null ? '—' : f.number(n))

  useRealtime(['alarm.created'], (e) => {
    const alarm = e.data.alarm as Partial<Alarm> | undefined
    if (alarm?.message) void message.info({ key: 'alarm-created', content: t('realtime', { message: alarm.message }), duration: 4 })
  })

  const bulk = useMutation({
    mutationFn: () => unwrap(api.POST('/alarms/bulk-acknowledge', { body: { ids: selected } })),
    onSuccess: (r) => {
      setSelected([])
      void qc.invalidateQueries({ queryKey: ['alarms'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
      if (r.updated > 0) void message.success(t('bulk.done', { count: r.updated }))
      else void message.info(t('bulk.none'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/alarms', { params: { query: { ...filters, pageSize: 1000, sort: table.sort ?? '-occurredAt' } } }))
      downloadCsv(`${t('exportFile')}.csv`, all.items, [
        { header: t('filters.severity'), value: (a) => label('alarmSeverity', a.severity) },
        { header: t('filters.type'), value: (a) => label('alarmType', a.type) },
        { header: t('columns.message'), value: (a) => a.message },
        { header: t('columns.device'), value: (a) => a.device?.name },
        { header: t('drawer.address'), value: (a) => a.location?.address },
        { header: t('columns.occurredAt'), value: (a) => a.occurredAt },
        { header: t('filters.status'), value: (a) => label('alarmStatus', a.status) },
        { header: t('columns.assignee'), value: (a) => a.assignee?.name },
        { header: t('drawer.acknowledgedBy'), value: (a) => a.acknowledgedBy?.name },
        { header: t('drawer.resolvedAt'), value: (a) => a.resolvedAt },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<Alarm> = [
    { title: t('filters.severity'), dataIndex: 'severity', sorter: true, render: (v: string) => <StatusBadge group="alarmSeverity" value={v} variant="plain" /> },
    { title: t('filters.type'), dataIndex: 'type', sorter: true, render: (v: string) => label('alarmType', v) },
    { title: t('columns.message'), dataIndex: 'message', render: (v: string) => <div className="alarm-msg truncate" title={v}>{v}</div> },
    { title: t('columns.device'), dataIndex: ['device', 'name'], render: (_, a) => (a.device ? <Link to={linkTo.device(a.device.id)} onClick={(e) => e.stopPropagation()}>{a.device.name}</Link> : <span className="faint">—</span>) },
    { title: t('columns.occurredAt'), dataIndex: 'occurredAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => <TimeAgo iso={v} /> },
    { title: t('filters.status'), dataIndex: 'status', sorter: true, render: (v: string) => <StatusBadge group="alarmStatus" value={v} /> },
    { title: t('columns.assignee'), dataIndex: ['assignee', 'name'], render: (_, a) => <UserAvatar name={a.assignee?.name} /> },
  ]

  return (
    <div className="page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>
            {t('actions.export')}
          </Button>
        }
      />

      <StatRow>
        <Stat label={t('stats.unresolved')} value={num(counts ? counts.open + counts.acknowledged : undefined)} onClick={() => apply({})} />
        <Stat label={t('stats.critical')} value={num(counts?.critical)} tone="alarm" onClick={() => apply({ severity: ['critical'] })} />
        <Stat label={t('stats.warning')} value={num(counts?.warning)} onClick={() => apply({ severity: ['warning'] })} />
        <Stat label={t('stats.info')} value={num(counts?.info)} onClick={() => apply({ severity: ['info'] })} />
        <Stat label={t('stats.acknowledged')} value={num(counts?.acknowledged)} onClick={() => apply({ status: ['acknowledged'] })} />
      </StatRow>

      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 210 }} placeholder={t('filters.status')} aria-label={t('filters.status')} value={statuses} options={options('alarmStatus', ENUM_VALUES.alarmStatus)} onChange={(v) => { table.resetPage(); setStatuses(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 190 }} placeholder={t('filters.severity')} aria-label={t('filters.severity')} value={severities} options={options('alarmSeverity', ENUM_VALUES.alarmSeverity)} onChange={(v) => { table.resetPage(); setSeverities(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 220 }} placeholder={t('filters.type')} aria-label={t('filters.type')} value={types} options={options('alarmType', ENUM_VALUES.alarmType)} onChange={(v) => { table.resetPage(); setTypes(v) }} />
        <DatePicker.RangePicker allowClear value={range} aria-label={t('filters.dateRange')} onChange={(v) => { table.resetPage(); setRange(v) }} />
        <Input allowClear style={{ width: 280 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        {canWrite && selected.length > 0 && (
          <>
            <span className="muted num">{t('bulk.selected', { count: selected.length })}</span>
            <Button loading={bulk.isPending} onClick={() => bulk.mutate()}>
              {t('actions.acknowledgeSelected')}
            </Button>
          </>
        )}
        <span className="muted num">{t('count', { count: list.data?.total ?? 0, formatted: f.number(list.data?.total ?? 0) })}</span>
      </div>

      <Panel flush>
        <DataTable<Alarm>
          rowKey="id"
          columns={columns}
          query={list}
          table={table}
          filtered={filtered}
          emptyTitle={t('empty')}
          emptyHint={t('emptyHint')}
          onRowClick={(a) => setId(a.id)}
          rowSelection={canWrite ? { selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]), columnWidth: 40, onCell: () => ({ onClick: (e) => e.stopPropagation() }) } : undefined}
          rowClassName={(a) => [a.id === openId ? 'ant-table-row-selected' : '', a.severity === 'critical' && a.status === 'open' ? 'alarm-row--accent' : ''].filter(Boolean).join(' ')}
        />
      </Panel>

      <AlarmDrawer alarmId={openId} onClose={() => setId(null)} />
    </div>
  )
}
