import { useQuery } from '@tanstack/react-query'
import { DatePicker, Segmented, Select } from 'antd'
import dayjs from 'dayjs'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { ReportOverview, Zone } from '@/api/types'
import { DataTable } from '@/components/DataTable'
import { axis, chartBase, EChart } from '@/components/EChart'
import { Panel, Stat, StatRow } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { useFormat } from '@/lib/format'
import { useSession } from '@/stores/session'
import { useUi } from '@/stores/ui'
import type { Palette } from '@/theme/tokens'
import type { Interval, ReportFilters } from './filters'

const { RangePicker } = DatePicker

/** Overview tab: filters, KPIs, charts and the two comparison tables. */
export function OverviewTab({ filters, onChange }: { filters: ReportFilters; onChange: (next: Partial<ReportFilters>) => void }) {
  const { t } = useTranslation('reports')
  const f = useFormat()
  const locale = useUi((s) => s.locale)
  const projectId = useSession((s) => s.projectId)
  const { range, interval, zoneId } = filters
  const from = range[0].startOf('day').toISOString()
  const to = range[1].endOf('day').toISOString()

  const overview = useQuery({
    queryKey: ['reports', 'overview', projectId, zoneId, from, to, interval],
    queryFn: () => unwrap(api.GET('/reports/overview', { params: { query: { projectId: projectId ?? undefined, zoneId, from, to, interval } } })),
    placeholderData: (prev) => prev,
  })
  // Zones come from another page's endpoint: when it fails the zone filter is simply empty.
  const zones = useQuery({
    queryKey: ['zones', 'options', projectId],
    queryFn: () => unwrap(api.GET('/zones', { params: { query: { pageSize: 200 } } })),
    staleTime: 300_000,
    retry: false,
  })
  const zoneOptions = (zones.data?.items ?? [] satisfies Zone[]).map((z) => ({ value: z.id, label: z.name }))

  const periodLabel = useMemo(() => {
    const month = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', timeZone: 'UTC' })
    return (iso: string) => (interval === 'month' ? month.format(new Date(iso)) : f.dayMonth(iso))
  }, [interval, locale, f])

  const presets = [
    { label: t('filters.last30'), value: [dayjs().subtract(29, 'day'), dayjs()] as [dayjs.Dayjs, dayjs.Dayjs] },
    { label: t('filters.last90'), value: [dayjs().subtract(89, 'day'), dayjs()] as [dayjs.Dayjs, dayjs.Dayjs] },
    { label: t('filters.last12m'), value: [dayjs().subtract(12, 'month').add(1, 'day'), dayjs()] as [dayjs.Dayjs, dayjs.Dayjs] },
  ]

  return (
    <div className="stack" style={{ gap: 'var(--s-4)' }}>
      <div className="rep__toolbar">
        <RangePicker
          allowClear={false}
          presets={presets}
          value={range}
          aria-label={t('filters.range')}
          disabledDate={(d) => d.isAfter(dayjs(), 'day')}
          onChange={(v) => v?.[0] && v[1] && onChange({ range: [v[0], v[1]] })}
        />
        <Segmented<Interval>
          aria-label={t('filters.interval')}
          value={interval}
          options={(['day', 'week', 'month'] as const).map((k) => ({ value: k, label: t(`intervals.${k}`) }))}
          onChange={(v) => onChange({ interval: v })}
        />
        <Select allowClear style={{ width: 200 }} placeholder={t('filters.zone')} aria-label={t('filters.zone')} value={zoneId} options={zoneOptions} onChange={(v) => onChange({ zoneId: v })} />
      </div>

      <Async query={overview} rows={4}>
        {(o) => (
          <>
            <Kpis o={o} />
            <Charts o={o} periodLabel={periodLabel} />
          </>
        )}
      </Async>

      <Panel title={t('tables.zones')} flush>
        <DataTable<ReportOverview['zoneComparison'][number]>
          rowKey="zoneId"
          query={{ ...overview, data: overview.data && { items: overview.data.zoneComparison } }}
          emptyTitle={t('tables.emptyZones')}
          emptyHint={t('tables.emptyZonesHint')}
          columns={[
            { title: t('tables.zone'), dataIndex: 'zoneName', sorter: (a, b) => a.zoneName.localeCompare(b.zoneName) },
            { title: t('tables.sensors'), dataIndex: 'devices', align: 'right', sorter: (a, b) => a.devices - b.devices, render: (v: number) => <span className="num">{f.number(v)}</span> },
            { title: t('tables.pipeLength'), dataIndex: 'pipeLengthKm', align: 'right', sorter: (a, b) => a.pipeLengthKm - b.pipeLengthKm, render: (v: number) => <span className="num">{f.number(v, 1)}</span> },
            { title: t('tables.openLeaks'), dataIndex: 'openLeaks', align: 'right', sorter: (a, b) => a.openLeaks - b.openLeaks, render: (v: number) => <span className="num">{f.number(v)}</span> },
            { title: t('tables.repairedLeaks'), dataIndex: 'repairedLeaks', align: 'right', sorter: (a, b) => a.repairedLeaks - b.repairedLeaks, render: (v: number) => <span className="num">{f.number(v)}</span> },
            { title: t('tables.leaksPerKm'), dataIndex: 'leaksPerKm', align: 'right', defaultSortOrder: 'descend', sorter: (a, b) => a.leaksPerKm - b.leaksPerKm, render: (v: number) => <span className="num">{f.number(v, 2)}</span> },
          ]}
        />
      </Panel>

      <Panel title={t('tables.projects')} flush>
        <DataTable<ReportOverview['projectComparison'][number]>
          rowKey="projectId"
          query={{ ...overview, data: overview.data && { items: overview.data.projectComparison } }}
          emptyTitle={t('tables.emptyProjects')}
          columns={[
            { title: t('tables.project'), dataIndex: 'projectName', sorter: (a, b) => a.projectName.localeCompare(b.projectName) },
            { title: t('tables.sensors'), dataIndex: 'devices', align: 'right', sorter: (a, b) => a.devices - b.devices, render: (v: number) => <span className="num">{f.number(v)}</span> },
            { title: t('tables.availability'), dataIndex: 'availabilityPct', align: 'right', sorter: (a, b) => a.availabilityPct - b.availabilityPct, render: (v: number) => <span className="num">{f.percent(v, 1)}</span> },
            { title: t('tables.openLeaks'), dataIndex: 'openLeaks', align: 'right', sorter: (a, b) => a.openLeaks - b.openLeaks, render: (v: number) => <span className="num">{f.number(v)}</span> },
            { title: t('tables.repairedLeaks'), dataIndex: 'repairedLeaks', align: 'right', sorter: (a, b) => a.repairedLeaks - b.repairedLeaks, render: (v: number) => <span className="num">{f.number(v)}</span> },
            {
              title: t('tables.mttr'),
              dataIndex: 'meanTimeToRepairHours',
              align: 'right',
              sorter: (a, b) => (a.meanTimeToRepairHours ?? Infinity) - (b.meanTimeToRepairHours ?? Infinity),
              render: (v: number | null) => <span className="num">{v == null ? '—' : `${f.number(v, 1)} ${t('units.hours')}`}</span>,
            },
          ]}
        />
      </Panel>
    </div>
  )
}

function Kpis({ o }: { o: ReportOverview }) {
  const { t } = useTranslation('reports')
  const f = useFormat()
  const k = o.kpis
  const hours = (v: number | null) => (v == null ? '—' : `${f.number(v, 1)} ${t('units.hours')}`)
  return (
    <div className="stack" style={{ gap: 'var(--s-3)' }}>
      <StatRow>
        <Stat label={t('kpi.detected')} value={f.number(k.leaksDetected)} hint={t('kpi.inRange')} />
        <Stat label={t('kpi.repaired')} value={f.number(k.leaksRepaired)} hint={t('kpi.inRange')} />
        <Stat label={t('kpi.mttr')} value={hours(k.meanTimeToRepairHours)} hint={t('kpi.mttrHint')} />
        <Stat label={t('kpi.mttc')} value={hours(k.meanTimeToConfirmHours)} hint={t('kpi.mttcHint')} />
      </StatRow>
      <StatRow>
        <Stat label={t('kpi.water')} value={`${f.number(k.estimatedWaterSavedM3)} m³`} hint={t('kpi.waterHint')} />
        <Stat label={t('kpi.availability')} value={f.percent(k.deviceAvailabilityPct, 1)} hint={t('kpi.availabilityHint')} />
        <Stat label={t('kpi.alarms')} value={f.number(k.alarmsRaised)} hint={t('kpi.inRange')} />
        <Stat label={t('kpi.workOrders')} value={f.number(k.workOrdersCompleted)} hint={t('kpi.inRange')} />
      </StatRow>
    </div>
  )
}

const BAR_TOP = [2, 2, 0, 0]
const BAR_END = [0, 2, 2, 0]

function Charts({ o, periodLabel }: { o: ReportOverview; periodLabel: (iso: string) => string }) {
  const { t } = useTranslation('reports')
  const empty = <EmptyState compact title={t('charts.empty')} hint={t('charts.emptyHint')} />
  const noLeakData = o.leakTrend.every((d) => d.suspected + d.confirmed + d.repaired + d.dismissed === 0)
  const noRepairData = o.repairTimeTrend.every((d) => d.meanHours == null)
  const periods = (rows: { period: string }[]) => rows.map((r) => periodLabel(r.period))

  // The neutral colour for plain distributions is the first series colour; only the worst bucket takes a status colour.
  const distribution = (rows: { bucket: string; count: number }[], worst: number, name: string) => (p: Palette, font: string) => ({
    ...chartBase(p, font),
    legend: { show: false },
    xAxis: axis(p, { type: 'category', data: rows.map((r) => r.bucket) }),
    yAxis: axis(p, { type: 'value', minInterval: 1 }),
    series: [
      {
        name,
        type: 'bar' as const,
        barMaxWidth: 36,
        data: rows.map((r, i) => ({ value: r.count, itemStyle: { color: i === worst ? p.alarm : p.series[0], borderRadius: BAR_TOP } })),
      },
    ],
  })

  const horizontal = (rows: { label: string; count: number }[], name: string) => (p: Palette, font: string) => ({
    ...chartBase(p, font),
    legend: { show: false },
    grid: { left: 8, right: 36, top: 8, bottom: 4, containLabel: true },
    tooltip: { ...(chartBase(p, font).tooltip as object), trigger: 'axis' as const, axisPointer: { type: 'shadow' as const } },
    xAxis: axis(p, { type: 'value', minInterval: 1 }),
    yAxis: axis(p, { type: 'category', inverse: true, data: rows.map((r) => r.label), axisLabel: { color: p.textSecondary, fontSize: 12 } }),
    series: [{ name, type: 'bar' as const, barMaxWidth: 18, itemStyle: { color: p.series[0], borderRadius: BAR_END }, label: { show: true, position: 'right' as const, color: p.textSecondary, fontSize: 11 }, data: rows.map((r) => r.count) }],
  })

  const alarmRows = o.alarmsByType.map((a) => ({ label: t(`enums:alarmType.${a.type}`), count: a.count }))
  const materialRows = o.leaksByMaterial.map((m) => ({ label: t(`enums:pipeMaterial.${m.material}`), count: m.count }))
  const batteryEmpty = o.batteryDistribution.every((b) => b.count === 0)
  const signalEmpty = o.signalDistribution.every((b) => b.count === 0)
  const hourSuffix = t('units.hours')
  const availMin = (() => {
    const min = Math.min(...o.availabilityTrend.map((d) => d.onlinePct))
    return Number.isFinite(min) ? Math.max(0, Math.floor((min - 2) / 5) * 5) : 0
  })()

  return (
    <div className="rep__charts">
      <Panel title={t('charts.leakTrend')} className="rep__wide">
        {noLeakData ? (
          empty
        ) : (
          <EChart
            height={260}
            ariaLabel={t('charts.leakTrend')}
            deps={[o.leakTrend, t, periodLabel]}
            option={(p, font) => {
              const bar = (key: 'suspected' | 'confirmed' | 'repaired' | 'dismissed', name: string, color: string) => ({
                name,
                type: 'bar' as const,
                stack: 'leaks',
                barMaxWidth: 22,
                itemStyle: { color, borderColor: p.surface, borderWidth: 1 },
                data: o.leakTrend.map((d) => d[key]),
              })
              return {
                ...chartBase(p, font),
                xAxis: axis(p, { type: 'category', data: periods(o.leakTrend), axisLabel: { color: p.textTertiary, fontSize: 11, hideOverlap: true } }),
                yAxis: axis(p, { type: 'value', minInterval: 1 }),
                series: [bar('suspected', t('charts.detected'), p.sleep), bar('confirmed', t('charts.confirmed'), p.alarm), bar('repaired', t('charts.repaired'), p.ok), bar('dismissed', t('charts.dismissed'), p.offline)],
              }
            }}
          />
        )}
      </Panel>

      <Panel title={t('charts.repairTime')}>
        {noRepairData ? (
          empty
        ) : (
          <EChart
            height={230}
            ariaLabel={t('charts.repairTime')}
            deps={[o.repairTimeTrend, t, periodLabel]}
            option={(p, font) => ({
              ...chartBase(p, font),
              legend: { show: false },
              grid: { left: 8, right: 12, top: 16, bottom: 4, containLabel: true },
              xAxis: axis(p, { type: 'category', boundaryGap: false, data: periods(o.repairTimeTrend), axisLabel: { color: p.textTertiary, fontSize: 11, hideOverlap: true } }),
              yAxis: axis(p, { type: 'value', min: 0, axisLabel: { color: p.textTertiary, fontSize: 11, formatter: `{value} ${hourSuffix}` } }),
              series: [
                {
                  name: t('charts.repairTimeSeries'),
                  type: 'line',
                  connectNulls: false,
                  symbol: 'circle',
                  symbolSize: 8,
                  showSymbol: o.repairTimeTrend.length <= 40,
                  lineStyle: { width: 2, color: p.series[0] },
                  itemStyle: { color: p.series[0], borderColor: p.surface, borderWidth: 2 },
                  data: o.repairTimeTrend.map((d) => d.meanHours),
                },
              ],
            })}
          />
        )}
      </Panel>

      <Panel title={t('charts.availability')}>
        {o.availabilityTrend.length === 0 ? (
          empty
        ) : (
          <EChart
            height={230}
            ariaLabel={t('charts.availability')}
            deps={[o.availabilityTrend, t, periodLabel]}
            option={(p, font) => ({
              ...chartBase(p, font),
              legend: { show: false },
              grid: { left: 8, right: 12, top: 16, bottom: 4, containLabel: true },
              xAxis: axis(p, { type: 'category', boundaryGap: false, data: periods(o.availabilityTrend), axisLabel: { color: p.textTertiary, fontSize: 11, hideOverlap: true } }),
              yAxis: axis(p, { type: 'value', min: availMin, max: 100, interval: (100 - availMin) / 4, axisLabel: { color: p.textTertiary, fontSize: 11, formatter: '{value}%' } }),
              series: [
                {
                  name: t('charts.availabilitySeries'),
                  type: 'line',
                  smooth: 0.2,
                  symbol: 'none',
                  lineStyle: { width: 2, color: p.series[0] },
                  data: o.availabilityTrend.map((d) => d.onlinePct),
                },
              ],
            })}
          />
        )}
      </Panel>

      <Panel title={t('charts.alarmTypes')}>
        {alarmRows.length === 0 ? empty : <EChart height={Math.max(200, alarmRows.length * 34 + 24)} ariaLabel={t('charts.alarmTypes')} deps={[alarmRows, t]} option={horizontal(alarmRows, t('charts.alarmCount'))} />}
      </Panel>

      <Panel title={t('charts.material')}>
        {materialRows.length === 0 ? empty : <EChart height={Math.max(200, materialRows.length * 34 + 24)} ariaLabel={t('charts.material')} deps={[materialRows, t]} option={horizontal(materialRows, t('charts.leaks'))} />}
      </Panel>

      <Panel title={t('charts.battery')}>
        {batteryEmpty ? empty : <EChart height={230} ariaLabel={t('charts.battery')} deps={[o.batteryDistribution, t]} option={distribution(o.batteryDistribution, 0, t('charts.sensors'))} />}
      </Panel>

      <Panel title={t('charts.signal')}>
        {signalEmpty ? empty : <EChart height={230} ariaLabel={t('charts.signal')} deps={[o.signalDistribution, t]} option={distribution(o.signalDistribution, o.signalDistribution.length - 1, t('charts.sensors'))} />}
      </Panel>
    </div>
  )
}
