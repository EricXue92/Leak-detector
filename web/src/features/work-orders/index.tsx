import { useQuery } from '@tanstack/react-query'
import { App, Button, Input, Segmented, Select, Switch } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { WorkOrder, WorkOrderPriority, WorkOrderStatus, WorkOrderType } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { PageHeader, Panel, Stat, StatRow, UserAvatar } from '@/components/Layout'
import { ENUM_VALUES, EnumTag, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { Board, DueText } from './Board'
import { CreateModal } from './CreateModal'
import { BOARD_STATUSES, useAssignees, useWorkOrderActions } from './shared'
import { WorkOrderDrawer } from './WorkOrderDrawer'
import './work-orders.css'

/**
 * Work orders: a board by status or a table of the same filtered set.
 * URL parameters: `view` (board | list), `status` (repeatable), `overdue=true` and `id` (open the drawer).
 */
export default function WorkOrders() {
  const { t } = useTranslation('workOrders')
  const { label, options } = useEnum()
  const { message } = App.useApp()
  const f = useFormat()
  const canWrite = useCan('work_orders.write')
  const [params, setParams] = useSearchParams()
  const table = useTableState({ pageSize: 20, sort: '-createdAt' })
  const { advance, assignModal, pendingId } = useWorkOrderActions()
  const { options: userOptions } = useAssignees()

  const [types, setTypes] = useState<WorkOrderType[]>([])
  const [priorities, setPriorities] = useState<WorkOrderPriority[]>([])
  const [assigneeId, setAssigneeId] = useState<string>()
  const [term, setTerm] = useState('')
  const [creating, setCreating] = useState(false)
  const [monthStart] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime())

  const view = params.get('view') === 'list' ? 'list' : 'board'
  const overdue = params.get('overdue') === 'true'
  const statuses = params.getAll('status') as WorkOrderStatus[]
  const openId = params.get('id')

  const setParam = (next: Record<string, string | string[] | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      p.delete(k)
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x))
      else if (v) p.set(k, v)
    }
    setParams(p, { replace: true })
  }

  const filters = { type: types, priority: priorities, assigneeId, q: term || undefined, ...(overdue ? { overdue: true } : {}) }
  const filtered = types.length > 0 || priorities.length > 0 || !!assigneeId || !!term || overdue || statuses.length > 0

  const board = useQuery({
    queryKey: ['work-orders', 'board', filters, statuses],
    queryFn: () => unwrap(api.GET('/work-orders', { params: { query: { ...filters, status: statuses.length ? statuses : [...BOARD_STATUSES], pageSize: 200, sort: '-createdAt' } } })),
    enabled: view === 'board',
    placeholderData: (prev) => prev,
  })
  const list = useQuery({
    queryKey: ['work-orders', 'list', filters, statuses, table.params],
    queryFn: () => unwrap(api.GET('/work-orders', { params: { query: { ...filters, status: statuses, ...table.params } } })),
    enabled: view === 'list',
    placeholderData: (prev) => prev,
  })
  const stats = useQuery({ queryKey: ['work-orders', 'stats'], queryFn: () => unwrap(api.GET('/work-orders', { params: { query: { pageSize: 1000 } } })) })

  const counts = useMemo(() => {
    const items = stats.data?.items ?? []
    const n = (s: WorkOrderStatus) => items.filter((w) => w.status === s).length
    return {
      open: n('open'),
      assigned: n('assigned'),
      inProgress: n('in_progress'),
      overdue: items.filter((w) => w.overdue).length,
      doneThisMonth: items.filter((w) => (w.status === 'completed' || w.status === 'verified') && w.completedAt && new Date(w.completedAt).getTime() >= monthStart).length,
    }
  }, [stats.data, monthStart])

  const only = (s: WorkOrderStatus[]) => {
    table.resetPage()
    const same = s.length === statuses.length && s.every((x) => statuses.includes(x))
    setParam({ status: same ? null : s, overdue: null })
  }
  const toggleOverdue = (on: boolean) => {
    table.resetPage()
    setParam({ overdue: on ? 'true' : null, status: null })
  }

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/work-orders', { params: { query: { ...filters, status: statuses, pageSize: 1000, sort: '-createdAt' } } }))
      downloadCsv(`${t('exportFile')}.csv`, all.items, [
        { header: t('fields.code'), value: (w) => w.code },
        { header: t('fields.title'), value: (w) => w.title },
        { header: t('fields.type'), value: (w) => label('workOrderType', w.type) },
        { header: t('fields.priority'), value: (w) => label('workOrderPriority', w.priority) },
        { header: t('fields.status'), value: (w) => label('workOrderStatus', w.status) },
        { header: t('fields.assignee'), value: (w) => w.assignee?.name },
        { header: t('fields.leakPoint'), value: (w) => w.leakPointCode },
        { header: t('fields.device'), value: (w) => w.device?.name },
        { header: t('fields.address'), value: (w) => w.location?.address },
        { header: t('fields.overdue'), value: (w) => (w.overdue ? t('yes') : t('no')) },
        { header: t('fields.createdAt'), value: (w) => w.createdAt },
        { header: t('fields.dueAt'), value: (w) => w.dueAt },
        { header: t('fields.completedAt'), value: (w) => w.completedAt },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<WorkOrder> = [
    { title: t('fields.code'), dataIndex: 'code', sorter: true, render: (v: string) => <span className="num">{v}</span> },
    { title: t('fields.title'), dataIndex: 'title', sorter: true, render: (v: string) => <span className="wo-cell-title">{v}</span> },
    { title: t('fields.type'), dataIndex: 'type', render: (v: string) => <EnumTag group="workOrderType" value={v} /> },
    { title: t('fields.priority'), dataIndex: 'priority', render: (v: string) => <StatusBadge group="workOrderPriority" value={v} variant="plain" /> },
    { title: t('fields.status'), dataIndex: 'status', sorter: true, render: (v: string) => <StatusBadge group="workOrderStatus" value={v} /> },
    { title: t('fields.assignee'), dataIndex: ['assignee', 'name'], render: (_, w) => <UserAvatar name={w.assignee?.name} /> },
    { title: t('fields.dueAt'), dataIndex: 'dueAt', sorter: true, render: (_, w) => (w.dueAt ? <span className="stack" style={{ gap: 0 }}>{f.date(w.dueAt)}<DueText wo={w} /></span> : <span className="faint">—</span>) },
    { title: t('fields.createdAt'), dataIndex: 'createdAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => f.dateTime(v) },
  ]

  const boardStatuses = statuses.length ? statuses : BOARD_STATUSES
  const boardItems = board.data?.items ?? []

  return (
    <div className="page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <>
            <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>{t('actions.export')}</Button>
            {canWrite && <Button type="primary" icon={<Plus size={15} />} onClick={() => setCreating(true)}>{t('create.open')}</Button>}
          </>
        }
      />

      <StatRow>
        <Stat label={t('stats.open')} value={f.number(counts.open)} hint={t('stats.openHint')} onClick={() => only(['open'])} />
        <Stat label={t('stats.assigned')} value={f.number(counts.assigned)} onClick={() => only(['assigned'])} />
        <Stat label={t('stats.inProgress')} value={f.number(counts.inProgress)} onClick={() => only(['in_progress'])} />
        <Stat label={t('stats.overdue')} value={f.number(counts.overdue)} tone="alarm" onClick={() => toggleOverdue(!overdue)} />
        <Stat label={t('stats.doneThisMonth')} value={f.number(counts.doneThisMonth)} hint={t('stats.doneHint')} onClick={() => only(['completed', 'verified'])} />
      </StatRow>

      <div className="toolbar">
        <Segmented value={view} onChange={(v) => setParam({ view: v === 'list' ? 'list' : null })} options={[{ value: 'board', label: t('view.board') }, { value: 'list', label: t('view.list') }]} aria-label={t('view.label')} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 190 }} placeholder={t('filters.type')} aria-label={t('filters.type')} value={types} options={options('workOrderType', ENUM_VALUES.workOrderType)} onChange={(v) => { table.resetPage(); setTypes(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 170 }} placeholder={t('filters.priority')} aria-label={t('filters.priority')} value={priorities} options={options('workOrderPriority', ENUM_VALUES.workOrderPriority)} onChange={(v) => { table.resetPage(); setPriorities(v) }} />
        <Select allowClear showSearch optionFilterProp="label" style={{ width: 180 }} placeholder={t('filters.assignee')} aria-label={t('filters.assignee')} value={assigneeId} options={userOptions} onChange={(v) => { table.resetPage(); setAssigneeId(v) }} />
        <label className="row wo-switch">
          <Switch checked={overdue} onChange={toggleOverdue} />
          <span>{t('filters.overdueOnly')}</span>
        </label>
        <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        {statuses.length > 0 && (
          <Button type="link" onClick={() => setParam({ status: null })}>{t('filters.clearStatus', { status: statuses.map((s) => label('workOrderStatus', s)).join(', ') })}</Button>
        )}
        <span className="grow" />
        <span className="muted num">{t('count', { count: view === 'board' ? boardItems.length : (list.data?.total ?? 0) })}</span>
      </div>

      {view === 'board' ? (
        board.isError ? (
          <Panel><DataTable<WorkOrder> rowKey="id" columns={[]} query={board} /></Panel>
        ) : (
          <>
            {!board.isPending && boardItems.length === 0 && (
              <Panel>
                <DataTable<WorkOrder> rowKey="id" columns={[]} query={board} filtered={filtered} emptyTitle={t('empty')} emptyHint={t('emptyHint')} />
              </Panel>
            )}
            {(board.isPending || boardItems.length > 0) && <Board items={boardItems} loading={board.isPending} statuses={boardStatuses} onOpen={(w) => setParam({ id: w.id })} onAdvance={advance} pendingId={pendingId} />}
          </>
        )
      ) : (
        <Panel flush>
          <DataTable<WorkOrder> rowKey="id" columns={columns} query={list} table={table} filtered={filtered} emptyTitle={t('empty')} emptyHint={t('emptyHint')} onRowClick={(w) => setParam({ id: w.id })} rowClassName={(w) => (w.id === openId ? 'ant-table-row-selected' : '')} />
        </Panel>
      )}

      <WorkOrderDrawer id={openId} onClose={() => setParam({ id: null })} />
      <CreateModal open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setParam({ id }) }} />
      {assignModal}
    </div>
  )
}

