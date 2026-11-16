import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'
import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { useUi } from '@/stores/ui'
import { fontFamily, fontFamilyTC, type Palette } from '@/theme/tokens'
import { usePalette } from '@/theme/usePalette'

echarts.use([LineChart, BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent, DataZoomComponent, CanvasRenderer])

export type { EChartsOption }

/**
 * Shared look for every chart: quiet axes, no chart-junk, tooltip matching the panels.
 * Build options as `{ ...chartBase(p), xAxis: axis(p, {...}), yAxis: axis(p, {...}), series }`.
 */
export function chartBase(p: Palette, font: string = fontFamily): EChartsOption {
  return {
    color: p.series,
    textStyle: { fontFamily: font, color: p.textSecondary },
    grid: { left: 8, right: 12, top: 28, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: p.surface,
      borderColor: p.border,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: p.text, fontSize: 12, fontFamily: font },
      axisPointer: { type: 'line', lineStyle: { color: p.borderStrong } },
      extraCssText: 'box-shadow: 0 6px 24px rgba(13,28,43,.14); border-radius: 8px;',
    },
    legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 16, textStyle: { color: p.textSecondary, fontSize: 12 } },
    animationDuration: 300,
  }
}

/** Axis with the shared styling. Pass the ECharts axis option to override or extend. */
export function axis(p: Palette, o: Record<string, unknown> = {}): Record<string, unknown> {
  const value = o.type === 'value' || o.type === 'log'
  return {
    axisLine: { show: !value, lineStyle: { color: p.borderStrong } },
    axisTick: { show: false },
    axisLabel: { color: p.textTertiary, fontSize: 11 },
    splitLine: { show: value, lineStyle: { color: p.border } },
    nameTextStyle: { color: p.textTertiary, fontSize: 11 },
    ...o,
  }
}

interface EChartProps {
  /** Receives the current palette so colours follow the theme. */
  option: (p: Palette, font: string) => EChartsOption
  /** Re-create the option when any of these change (like a hook dependency list). */
  deps?: unknown[]
  height?: number | string
  style?: CSSProperties
  onClick?: (params: { name: string; seriesName?: string; dataIndex: number; value: unknown }) => void
  ariaLabel?: string
}

/** ECharts wrapper: follows theme and language, resizes with its container. */
export function EChart({ option, deps = [], height = 240, style, onClick, ariaLabel }: EChartProps) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const p = usePalette()
  const locale = useUi((s) => s.locale)
  const font = locale === 'zh-TW' ? fontFamilyTC : fontFamily
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const opt = useMemo(() => option(p, font), [p, font, ...deps])

  useEffect(() => {
    if (!el.current) return
    const c = echarts.init(el.current)
    chart.current = c
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      c.dispose()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    chart.current?.setOption(opt, true)
  }, [opt])

  useEffect(() => {
    const c = chart.current
    if (!c || !onClick) return
    const handler = (e: unknown) => onClick(e as Parameters<NonNullable<EChartProps['onClick']>>[0])
    c.on('click', handler)
    return () => {
      c.off('click', handler)
    }
  }, [onClick])

  return <div ref={el} role="img" aria-label={ariaLabel} style={{ width: '100%', height, ...style }} />
}
