import { useQuery } from '@tanstack/react-query'
import { App, Button, DatePicker, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { Dayjs } from 'dayjs'
import { Download, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { LoginLog } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { Panel, UserAvatar } from '@/components/Layout'
import { Glyph } from '@/components/StatusBadge'
import { downloadCsv } from '@/lib/csv'
import { useFormat } from '@/lib/format'

/** Succeeded / failed: shape, colour and text. */
export function SignInResult({ success }: { success: boolean }) {
  const { t } = useTranslation('users')
  return (
    <span className="row" style={{ gap: 6, whiteSpace: 'nowrap' }}>
      <Glyph shape={success ? 'check' : 'cross'} tone={success ? 'ok' : 'alarm'} />
      {success ? t('signIn.success') : t('signIn.failure')}
    </span>
  )
}

type ResultFilter = 'all' | 'success' | 'failure'

export function SignInTab() {
  const { t } = useTranslation('users')
  const { message } = App.useApp()
  const f = useFormat()
  const table = useTableState({ pageSize: 20, sort: '-occurredAt' })
  const [result, setResult] = useState<ResultFilter>('all')
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [term, setTerm] = useState('')

  const filters = {
    success: result === 'all' ? undefined : result === 'success',
    from: range?.[0]?.startOf('day').toISOString(),
    to: range?.[1]?.endOf('day').toISOString(),
    q: term || undefined,
  }
  const filtered = result !== 'all' || !!range?.[0] || !!range?.[1] || !!term
  const q = useQuery({
    queryKey: ['login-logs', 'list', filters, table.params],
    queryFn: () => unwrap(api.GET('/login-logs', { params: { query: { ...filters, ...table.params } } })),
    placeholderData: (prev) => prev,
  })

  const exportCsv = async () => {
    try {
      const all = await unwrap(api.GET('/login-logs', { params: { query: { ...filters, pageSize: 1000, sort: '-occurredAt' } } }))
      downloadCsv(`${t('signIn.exportFile')}.csv`, all.items, [
        { header: t('signIn.columns.time'), value: (l) => l.occurredAt },
        { header: t('signIn.columns.user'), value: (l) => l.user?.name ?? '' },
        { header: t('labels.email'), value: (l) => l.email },
        { header: t('signIn.columns.result'), value: (l) => (l.success ? t('signIn.success') : t('signIn.failure')) },
        { header: t('signIn.columns.reason'), value: (l) => l.failureReason },
        { header: t('signIn.columns.ip'), value: (l) => l.ipAddress },
        { header: t('signIn.columns.device'), value: (l) => [l.browser, l.os].filter(Boolean).join(' / ') },
        { header: t('signIn.columns.location'), value: (l) => l.location },
      ])
    } catch {
      void message.error(t('messages.actionFailed'))
    }
  }

  const columns: ColumnsType<LoginLog> = [
    { title: t('signIn.columns.time'), dataIndex: 'occurredAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{f.dateTime(v)}</span> },
    {
      title: t('signIn.columns.user'),
      key: 'user',
      render: (_, l) =>
        l.user ? (
          <div>
            <UserAvatar name={l.user.name} />
            <div className="faint truncate" style={{ fontSize: 12 }}>{l.email}</div>
          </div>
        ) : (
          <div>
            <div>{l.email}</div>
            <div className="faint" style={{ fontSize: 12 }}>{t('signIn.unknownAccount')}</div>
          </div>
        ),
    },
    { title: t('signIn.columns.result'), dataIndex: 'success', render: (v: boolean) => <SignInResult success={v} /> },
    { title: t('signIn.columns.reason'), dataIndex: 'failureReason', render: (v: string | null) => v ?? <span className="faint">—</span> },
    { title: t('signIn.columns.ip'), dataIndex: 'ipAddress', render: (v: string) => <span className="num">{v}</span> },
    { title: t('signIn.columns.device'), key: 'device', render: (_, l) => [l.browser, l.os].filter(Boolean).join(' · ') || '—' },
    { title: t('signIn.columns.location'), dataIndex: 'location', render: (v: string | null) => v ?? <span className="faint">—</span> },
  ]

  return (
    <div className="stack">
      <div className="toolbar">
        <Select
          style={{ width: 160 }}
          aria-label={t('signIn.filters.result')}
          value={result}
          onChange={(v) => { table.resetPage(); setResult(v) }}
          options={[
            { value: 'all', label: t('signIn.all') },
            { value: 'success', label: t('signIn.success') },
            { value: 'failure', label: t('signIn.failure') },
          ]}
        />
        <DatePicker.RangePicker allowClear aria-label={t('signIn.filters.dateRange')} value={range} onChange={(v) => { table.resetPage(); setRange(v) }} />
        <Input allowClear style={{ width: 300 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('signIn.filters.search')} aria-label={t('signIn.filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('signIn.count', { count: q.data?.total ?? 0, formatted: f.number(q.data?.total ?? 0) })}</span>
        <Button icon={<Download size={15} />} onClick={() => void exportCsv()}>
          {t('actions.export')}
        </Button>
      </div>
      <Panel flush>
        <DataTable<LoginLog> rowKey="id" columns={columns} query={q} table={table} filtered={filtered} emptyTitle={t('signIn.empty')} emptyHint={t('signIn.emptyHint')} />
      </Panel>
    </div>
  )
}
