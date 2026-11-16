import { useQuery } from '@tanstack/react-query'
import { App, Button } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ReportExport } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { Panel, UserAvatar } from '@/components/Layout'
import { EnumTag, StatusBadge, useEnum } from '@/components/StatusBadge'
import { downloadBlob } from '@/lib/csv'
import { useFormat } from '@/lib/format'
import { useSession } from '@/stores/session'

/** Export jobs. While one is being prepared the list refreshes every 2 seconds. */
export function ExportsTab() {
  const { t } = useTranslation('reports')
  const { message } = App.useApp()
  const f = useFormat()
  const { label } = useEnum()
  const projectId = useSession((s) => s.projectId)
  const table = useTableState({ pageSize: 20, sort: '-requestedAt' })
  const [downloading, setDownloading] = useState<string | null>(null)

  const list = useQuery({
    queryKey: ['report-exports', projectId, table.params],
    queryFn: () => unwrap(api.GET('/report-exports', { params: { query: { projectId: projectId ?? undefined, ...table.params } } })),
    placeholderData: (prev) => prev,
    refetchInterval: (q) => (q.state.data?.items.some((e) => e.status === 'pending') ? 2000 : false),
  })

  // The demo server always answers with CSV, so the file is saved as .csv whatever the requested format.
  const download = async (e: ReportExport) => {
    if (!e.url) return
    setDownloading(e.id)
    try {
      const res = await fetch(e.url)
      if (!res.ok) throw new Error(String(res.status))
      const name = `leakdoc-${e.type}-${e.range.from.slice(0, 10)}_${e.range.to.slice(0, 10)}.csv`
      downloadBlob(name, await res.blob())
      void message.success(t('exports.downloaded'))
    } catch {
      void message.error(t('exports.downloadFailed'))
    } finally {
      setDownloading(null)
    }
  }

  const columns: ColumnsType<ReportExport> = [
    { title: t('exports.columns.type'), dataIndex: 'type', render: (v: string) => label('reportType', v) },
    { title: t('exports.columns.format'), dataIndex: 'format', render: (v: string) => <EnumTag group="reportFormat" value={v} /> },
    { title: t('exports.columns.range'), render: (_, e) => <span style={{ whiteSpace: 'nowrap' }}>{`${f.date(e.range.from)} – ${f.date(e.range.to)}`}</span> },
    { title: t('exports.columns.requestedBy'), render: (_, e) => <UserAvatar name={e.requestedBy.name} /> },
    { title: t('exports.columns.requestedAt'), dataIndex: 'requestedAt', sorter: true, defaultSortOrder: 'descend', render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{f.dateTime(v)}</span> },
    { title: t('labels.status'), dataIndex: 'status', render: (v: string) => <StatusBadge group="exportStatus" value={v} /> },
    { title: t('exports.columns.size'), dataIndex: 'sizeBytes', align: 'right', render: (v: number | null) => <span className="num">{f.bytes(v)}</span> },
    {
      title: t('exports.columns.download'),
      align: 'right',
      render: (_, e) =>
        e.status === 'ready' && e.url ? (
          <Button size="small" icon={<Download size={14} />} loading={downloading === e.id} onClick={() => void download(e)}>
            {t('actions.downloadFile')}
          </Button>
        ) : (
          <span className="faint">—</span>
        ),
    },
  ]

  return (
    <div className="stack" style={{ gap: 'var(--s-3)' }}>
      <p className="rep__note">{t('exports.note')}</p>
      <Panel flush>
        <DataTable<ReportExport> rowKey="id" columns={columns} query={list} table={table} emptyTitle={t('exports.empty')} emptyHint={t('exports.emptyHint')} />
      </Panel>
    </div>
  )
}
