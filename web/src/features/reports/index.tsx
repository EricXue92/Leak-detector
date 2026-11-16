import { Button, Tabs } from 'antd'
import dayjs from 'dayjs'
import { FileDown } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/Layout'
import { useCan } from '@/stores/session'
import { ExportModal } from './ExportModal'
import { ExportsTab } from './ExportsTab'
import { OverviewTab } from './OverviewTab'
import { SchedulesTab } from './SchedulesTab'
import type { ReportFilters } from './filters'
import './reports.css'

const TABS = ['overview', 'exports', 'schedules'] as const
type TabKey = (typeof TABS)[number]

/** Reports: analytics overview, export jobs and scheduled reports. URL parameter `tab` picks the tab. */
export default function Reports() {
  const { t } = useTranslation('reports')
  const canExport = useCan('reports.export')
  const [params, setParams] = useSearchParams()
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as TabKey) : 'overview'
  const setTab = (k: string) => {
    const p = new URLSearchParams(params)
    if (k === 'overview') p.delete('tab')
    else p.set('tab', k)
    setParams(p, { replace: true })
  }

  const [filters, setFilters] = useState<ReportFilters>(() => ({ range: [dayjs().subtract(89, 'day'), dayjs()], interval: 'week', zoneId: undefined }))
  const [exporting, setExporting] = useState(false)

  return (
    <div className="page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          canExport && (
            <Button type="primary" icon={<FileDown size={15} />} onClick={() => setExporting(true)}>
              {t('actions.export')}
            </Button>
          )
        }
      />
      <Tabs
        className="rep__tabs"
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: t('tabs.overview'), children: <OverviewTab filters={filters} onChange={(next) => setFilters((f) => ({ ...f, ...next }))} /> },
          { key: 'exports', label: t('tabs.exports'), children: <ExportsTab /> },
          { key: 'schedules', label: t('tabs.schedules'), children: <SchedulesTab /> },
        ]}
      />
      <ExportModal open={exporting} range={filters.range} onClose={() => setExporting(false)} onRequested={() => setTab('exports')} />
    </div>
  )
}
