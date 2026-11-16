import { useTranslation } from 'react-i18next'
import type { NetworkStats } from '@/api/types'
import { axis, chartBase, EChart } from '@/components/EChart'
import { Panel } from '@/components/Layout'
import { EmptyState } from '@/components/States'
import { useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { AGE_BANDS } from './colors'

/** Charts of the current network: length by material and by age. */
export function Overview({ stats }: { stats: NetworkStats }) {
  const { t } = useTranslation('network')
  const { label } = useEnum()
  const f = useFormat()
  const materials = [...stats.byMaterial].sort((a, b) => a.lengthKm - b.lengthKm)
  const bandLabel = (band: string) => {
    const i = (AGE_BANDS as readonly string[]).indexOf(band)
    return i < 0 ? band : t(`ageBands.${i}`)
  }
  if (stats.pipeCount === 0) return <EmptyState compact title={t('empty.pipes')} hint={t('empty.pipesHint')} />
  return (
    <div className="stack network__overview">
      <Panel title={t('charts.byMaterial')}>
        <EChart
          height={Math.max(180, materials.length * 34 + 40)}
          ariaLabel={t('charts.byMaterial')}
          deps={[stats, t, label]}
          option={(p, font) => ({
            ...chartBase(p, font),
            legend: { show: false },
            tooltip: { ...chartBase(p, font).tooltip, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: unknown) => `${f.number(Number(v), 2)} km` },
            grid: { left: 8, right: 24, top: 8, bottom: 4, containLabel: true },
            xAxis: axis(p, { type: 'value', name: 'km' }),
            yAxis: axis(p, { type: 'category', data: materials.map((m) => label('pipeMaterial', m.material)) }),
            series: [{ name: t('charts.length'), type: 'bar', barMaxWidth: 20, itemStyle: { color: p.ink, borderRadius: [0, 3, 3, 0] }, label: { show: true, position: 'right', color: p.textSecondary, fontSize: 11, formatter: (x: { value: unknown }) => f.number(Number(x.value), 1) }, data: materials.map((m) => m.lengthKm) }],
          })}
        />
      </Panel>
      <Panel title={t('charts.byAge')}>
        <EChart
          height={240}
          ariaLabel={t('charts.byAge')}
          deps={[stats, t]}
          option={(p, font) => ({
            ...chartBase(p, font),
            legend: { show: false },
            tooltip: { ...chartBase(p, font).tooltip, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: unknown) => `${f.number(Number(v), 2)} km` },
            grid: { left: 8, right: 16, top: 24, bottom: 4, containLabel: true },
            xAxis: axis(p, { type: 'category', data: stats.byAgeBand.map((b) => bandLabel(b.band)) }),
            yAxis: axis(p, { type: 'value', name: 'km' }),
            series: [{ name: t('charts.length'), type: 'bar', barMaxWidth: 44, itemStyle: { color: p.ink, borderRadius: [3, 3, 0, 0] }, label: { show: true, position: 'top', color: p.textSecondary, fontSize: 11, formatter: (x: { value: unknown }) => f.number(Number(x.value), 1) }, data: stats.byAgeBand.map((b) => b.lengthKm) }],
          })}
        />
      </Panel>
    </div>
  )
}
