import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, DatePicker, Drawer, Input, Segmented, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { CheckCheck, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { AlarmSeverity, Notification, NotificationEventType } from '@/api/types'
import { linkTo } from '@/app/nav'
import { DataTable, useTableState } from '@/components/DataTable'
import { DescList, Panel, Stat, StatRow, TimeAgo } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { ENUM_VALUES, EnumTag, StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { rangeParams, type RangeValue } from './range'

type ReadFilter = 'all' | 'unread' | 'read'

/** Marks a notification read and refreshes everything that shows notification counts (inbox, stats, header bell). */
function useMarkRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/notifications/{notificationId}/read', { params: { path: { notificationId: id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}

function NotificationDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation('notifications')
  const f = useFormat()
  const markRead = useMarkRead()
  const marked = useRef(new Set<string>())
  // The notification may not be on the current page, so look it up in the unfiltered list.
  const q = useQuery({ queryKey: ['notifications', 'lookup'], queryFn: () => unwrap(api.GET('/notifications', { params: { query: { pageSize: 1000 } } })), enabled: !!id })
  const n = id ? q.data?.items.find((x) => x.id === id) : undefined

  const { mutate } = markRead
  useEffect(() => {
    if (n && !n.read && !marked.current.has(n.id)) {
      marked.current.add(n.id)
      mutate(n.id)
    }
  }, [n, mutate])

  const related = n
    ? [
        n.device && { key: 'device', to: linkTo.device(n.device.id), label: t('inbox.drawer.viewDevice') },
        n.alarmId && { key: 'alarm', to: linkTo.alarm(n.alarmId), label: t('inbox.drawer.viewAlarm') },
        n.leakPointId && { key: 'leak', to: linkTo.leakPoint(n.leakPointId), label: t('inbox.drawer.viewLeak') },
        n.workOrderId && { key: 'wo', to: linkTo.workOrder(n.workOrderId), label: t('inbox.drawer.viewWorkOrder') },
      ].filter((x) => !!x)
    : []

  return (
    <Drawer open={!!id} onClose={onClose} size={520} destroyOnHidden title={n?.title ?? ' '}>
      {id && (
        <Async query={q} rows={6}>
          {() =>
            n ? (
              <div className="stack">
                <DescList
                  items={[
                    { label: t('inbox.drawer.message'), value: n.message || '—' },
                    { label: t('labels.time'), value: f.dateTime(n.createdAt) },
                    { label: t('labels.severity'), value: <StatusBadge group="alarmSeverity" value={n.severity} variant="plain" /> },
                    { label: t('inbox.eventType'), value: <EnumTag group="notificationEventType" value={n.eventType} /> },
                    { label: t('labels.device'), value: n.device ? <Link to={linkTo.device(n.device.id)}>{n.device.name}</Link> : null },
                    { label: t('inbox.drawer.rule'), value: n.ruleName },
                  ]}
                />
                <div className="stack" style={{ gap: 8 }}>
                  <strong>{t('inbox.drawer.related')}</strong>
                  {related.length ? (
                    <div className="row row--wrap">
                      {related.map((r) => (
                        <Link key={r.key} to={r.to}>
                          <Button>{r.label}</Button>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <span className="muted">{t('inbox.drawer.noRelated')}</span>
                  )}
                </div>
              </div>
            ) : (
              <EmptyState compact title={t('inbox.drawer.notFound')} hint={t('inbox.drawer.notFoundHint')} />
            )
          }
        </Async>
      )}
    </Drawer>
  )
}

export function InboxTab({ days }: { days: 7 | 30 }) {
  const { t } = useTranslation('notifications')
  const { options } = useEnum()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const table = useTableState({ pageSize: 20 })
  const [read, setRead] = useState<ReadFilter>('all')
  const [severity, setSeverity] = useState<AlarmSeverity[]>([])
  const [eventType, setEventType] = useState<NotificationEventType[]>([])
  const [range, setRange] = useState<RangeValue>(null)
  const [term, setTerm] = useState('')
  const openId = params.get('id')

  const setId = (id: string | null) => {
    const p = new URLSearchParams(params)
    if (id) p.set('id', id)
    else p.delete('id')
    setParams(p, { replace: true })
  }

  const stats = useQuery({ queryKey: ['notifications', 'stats', days], queryFn: () => unwrap(api.GET('/notifications/stats', { params: { query: { from: new Date(Date.now() - days * 86_400_000).toISOString() } } })) })

  const filters = { read: read === 'all' ? undefined : read === 'read', severity, eventType, q: term || undefined, ...rangeParams(range) }
  const filtered = read !== 'all' || severity.length > 0 || eventType.length > 0 || !!range || !!term
  const list = useQuery({ queryKey: ['notifications', 'list', filters, table.params], queryFn: () => unwrap(api.GET('/notifications', { params: { query: { ...filters, ...table.params } } })), placeholderData: (prev) => prev })

  const markAll = useMutation({
    mutationFn: () => unwrap(api.POST('/notifications/read-all')),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] })
      void message.success(t('inbox.allMarked'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    table.resetPage()
    set(v)
  }

  const columns: ColumnsType<Notification> = [
    { title: t('labels.time'), dataIndex: 'createdAt', width: 150, render: (v: string) => <TimeAgo iso={v} /> },
    { title: t('labels.severity'), dataIndex: 'severity', width: 120, render: (v: string) => <StatusBadge group="alarmSeverity" value={v} variant="plain" /> },
    { title: t('inbox.eventType'), dataIndex: 'eventType', width: 140, render: (v: string) => <EnumTag group="notificationEventType" value={v} /> },
    {
      title: t('inbox.columns.title'),
      dataIndex: 'title',
      render: (v: string, n) => (
        <span className="ntf-title">
          {!n.read && <span className="ntf-dot" role="img" aria-label={t('inbox.unreadDot')} />}
          <span className={n.read ? 'truncate' : 'truncate ntf-unread'}>{v}</span>
        </span>
      ),
    },
    { title: t('inbox.columns.device'), dataIndex: ['device', 'name'], render: (v: string | undefined) => v ?? <span className="faint">—</span> },
    { title: t('labels.status'), dataIndex: 'read', width: 100, render: (v: boolean) => <span className={v ? 'faint' : 'ntf-unread'}>{v ? t('inbox.read.read') : t('inbox.read.unread')}</span> },
  ]

  const s = stats.data
  return (
    <div className="stack">
      <StatRow>
        <Stat label={t('inbox.stats.total')} value={s?.total ?? '—'} />
        <Stat label={t('inbox.stats.unread')} value={s?.unread ?? '—'} />
        <Stat label={t('inbox.stats.critical')} value={s?.critical ?? '—'} tone="alarm" />
        <Stat label={t('inbox.stats.warning')} value={s?.warning ?? '—'} />
        <Stat label={t('inbox.stats.info')} value={s?.info ?? '—'} />
      </StatRow>

      <div className="toolbar">
        <Segmented value={read} onChange={reset(setRead)} options={(['all', 'unread', 'read'] as const).map((v) => ({ value: v, label: t(`inbox.read.${v}`) }))} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 170 }} placeholder={t('inbox.severity')} aria-label={t('inbox.severity')} value={severity} options={options('alarmSeverity', ENUM_VALUES.alarmSeverity)} onChange={reset(setSeverity)} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 200 }} placeholder={t('inbox.eventType')} aria-label={t('inbox.eventType')} value={eventType} options={options('notificationEventType', ENUM_VALUES.notificationEventType)} onChange={reset(setEventType)} />
        <DatePicker.RangePicker value={range} onChange={reset(setRange)} allowClear aria-label={t('labels.dateRange')} />
        <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('inbox.search')} aria-label={t('inbox.search')} value={term} onChange={(e) => reset(setTerm)(e.target.value)} />
        <span className="grow" />
        <Button icon={<CheckCheck size={15} />} loading={markAll.isPending} disabled={(s?.unread ?? 1) === 0} onClick={() => markAll.mutate()}>
          {t('inbox.markAll')}
        </Button>
      </div>

      <Panel flush>
        <DataTable<Notification>
          rowKey="id"
          columns={columns}
          query={list}
          table={table}
          filtered={filtered}
          emptyTitle={t('inbox.empty')}
          emptyHint={t('inbox.emptyHint')}
          onRowClick={(n) => setId(n.id)}
          rowClassName={(n) => (n.id === openId ? 'ant-table-row-selected' : '')}
        />
      </Panel>

      <NotificationDrawer id={openId} onClose={() => setId(null)} />
    </div>
  )
}
