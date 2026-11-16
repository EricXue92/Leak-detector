import { useQuery } from '@tanstack/react-query'
import { App, Button, DatePicker, Input, Select, Table } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { Dayjs } from 'dayjs'
import { Download, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { AuditAction, AuditLog } from '@/api/types'
import { linkTo } from '@/app/nav'
import { DataTable, useTableState } from '@/components/DataTable'
import { PageHeader, Panel, UserAvatar } from '@/components/Layout'
import { ENUM_VALUES, EnumTag, useEnum } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useSession } from '@/stores/session'

const RESOURCE_TYPES = ['device', 'user', 'leak_point', 'work_order', 'alarm', 'notification_rule', 'project', 'organization', 'settings', 'command', 'report', 'session', 'pipe', 'zone', 'asset', 'role', 'firmware']

const LINKS: Record<string, (id: string) => string> = {
  device: linkTo.device,
  leak_point: linkTo.leakPoint,
  work_order: linkTo.workOrder,
  alarm: linkTo.alarm,
  user: linkTo.user,
}

const show = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v))

/** Audit log: read-only list of every change, with before/after values on expandable rows. */
export default function Audit() {
  const { t } = useTranslation('audit')
  const { message } = App.useApp()
  const f = useFormat()
  const { label } = useEnum()
  const projectId = useSession((s) => s.projectId)
  const table = useTableState({ pageSize: 20, sort: '-occurredAt' })

  const [actions, setActions] = useState<AuditAction[]>([])
  const [resourceType, setResourceType] = useState<string>()
  const [actorId, setActorId] = useState<string>()
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null)
  const [term, setTerm] = useState('')

  const filters = {
    action: actions,
    resourceType,
    actorId,
    from: range?.[0].startOf('day').toISOString(),
    to: range?.[1].endOf('day').toISOString(),
    q: term || undefined,
  }
  const filtered = actions.length > 0 || !!resourceType || !!actorId || !!range || !!term

  const list = useQuery({
    queryKey: ['audit-logs', projectId, filters, table.params],
    queryFn: () => unwrap(api.GET('/audit-logs', { params: { query: { ...filters, ...table.params } } })),
    placeholderData: (prev) => prev,
  })
  const users = useQuery({
    queryKey: ['users', 'options'],
    queryFn: () => unwrap(api.GET('/users', { params: { query: { pageSize: 200 } } })),
    staleTime: 300_000,
    retry: false,
  })

  const typeLabel = (v: string) => t(`resourceTypes.${v}`, { defaultValue: v })

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/audit-logs', { params: { query: { ...filters, pageSize: 1000, sort: '-occurredAt' } } }))
      downloadCsv(`${t('exportFile')}.csv`, all.items, [
        { header: t('columns.time'), value: (l) => l.occurredAt },
        { header: t('columns.actor'), value: (l) => l.actor?.name ?? t('system') },
        { header: t('columns.action'), value: (l) => label('auditAction', l.action) },
        { header: t('filters.resourceType'), value: (l) => typeLabel(l.resourceType) },
        { header: t('columns.object'), value: (l) => l.resourceLabel },
        { header: t('columns.summary'), value: (l) => l.summary },
        { header: t('columns.ip'), value: (l) => l.ipAddress },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<AuditLog> = [
    { title: t('columns.time'), dataIndex: 'occurredAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => <span className="num">{f.dateTime(v)}</span> },
    { title: t('columns.actor'), dataIndex: 'actor', render: (_, l) => (l.actor ? <UserAvatar name={l.actor.name} /> : <span className="muted">{t('system')}</span>) },
    { title: t('columns.action'), dataIndex: 'action', render: (_, l) => <EnumTag group="auditAction" value={l.action} /> },
    {
      title: t('columns.object'),
      render: (_, l) => {
        const to = l.resourceId ? LINKS[l.resourceType]?.(l.resourceId) : undefined
        return (
          <div>
            <div className="muted">{typeLabel(l.resourceType)}</div>
            {l.resourceLabel && (to ? <Link to={to}>{l.resourceLabel}</Link> : <span>{l.resourceLabel}</span>)}
          </div>
        )
      },
    },
    { title: t('columns.summary'), dataIndex: 'summary', render: (v: string) => <span style={{ minWidth: 220, display: 'inline-block' }}>{v}</span> },
    { title: t('columns.ip'), dataIndex: 'ipAddress', render: (v: string | null) => <span className="num muted">{v ?? '—'}</span> },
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

      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 220 }} placeholder={t('filters.action')} aria-label={t('filters.action')} value={actions} options={ENUM_VALUES.auditAction.map((v) => ({ value: v, label: label('auditAction', v) }))} onChange={(v) => { table.resetPage(); setActions(v) }} />
        <Select allowClear showSearch optionFilterProp="label" style={{ width: 180 }} placeholder={t('filters.resourceType')} aria-label={t('filters.resourceType')} value={resourceType} options={RESOURCE_TYPES.map((v) => ({ value: v, label: typeLabel(v) }))} onChange={(v) => { table.resetPage(); setResourceType(v) }} />
        <Select allowClear showSearch optionFilterProp="label" style={{ width: 190 }} placeholder={t('filters.actor')} aria-label={t('filters.actor')} value={actorId} options={(users.data?.items ?? []).map((u) => ({ value: u.id, label: u.name }))} onChange={(v) => { table.resetPage(); setActorId(v) }} />
        <DatePicker.RangePicker aria-label={t('labels.dateRange')} value={range} onChange={(v) => { table.resetPage(); setRange(v && v[0] && v[1] ? [v[0], v[1]] : null) }} />
        <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('count', { count: list.data?.total ?? 0, formatted: f.number(list.data?.total ?? 0) })}</span>
      </div>

      <Panel flush>
        <DataTable<AuditLog>
          rowKey="id"
          columns={columns}
          query={list}
          table={table}
          filtered={filtered}
          emptyTitle={t('empty')}
          emptyHint={t('emptyHint')}
          expandable={{
            rowExpandable: (l) => l.changes.length > 0,
            expandedRowRender: (l) => (
              <Table
                size="small"
                pagination={false}
                rowKey="field"
                dataSource={l.changes}
                columns={[
                  { title: t('changes.field'), dataIndex: 'field', width: 220, render: (v: string) => <code>{v}</code> },
                  { title: t('changes.before'), dataIndex: 'before', render: (v: unknown) => <span className="muted">{show(v)}</span> },
                  { title: t('changes.after'), dataIndex: 'after', render: (v: unknown) => show(v) },
                ]}
              />
            ),
          }}
        />
      </Panel>
    </div>
  )
}
