import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, InputNumber } from 'antd'
import { ExternalLink, MapPinned, Route, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { CorrelationDetail, CorrelationUpdate } from '@/api/types'
import { linkTo } from '@/app/nav'
import { AudioPlayer } from '@/components/AudioPlayer'
import { useConfirmDelete } from '@/components/DataTable'
import { axis, chartBase, EChart } from '@/components/EChart'
import { Panel } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { fetchRoute, rowsValid, toInput, toRows, type SegRow } from './data'
import { PipeDiagram } from './PipeDiagram'
import { SegmentEditor } from './SegmentEditor'

function Recording({ id, label }: { id: string | null; label: string }) {
  const { t } = useTranslation('correlation')
  const f = useFormat()
  const q = useQuery({ queryKey: ['recordings', id], queryFn: () => unwrap(api.GET('/recordings/{recordingId}', { params: { path: { recordingId: id! } } })), enabled: !!id, staleTime: 300_000 })
  return (
    <div className="corr-rec">
      <div className="row row--between">
        <strong>{label}</strong>
        {q.data && <span className="muted num">{f.dateTime(q.data.recordedAt)}</span>}
      </div>
      {!id ? (
        <div className="muted">{t('recordings.none')}</div>
      ) : (
        <Async query={q} rows={1} compact>
          {(r) => <AudioPlayer url={r.url} fileName={`${r.deviceName}.${r.format}`} height={40} />}
        </Async>
      )}
    </div>
  )
}

/** Everything about one correlation: curve, pipe, recordings, spectrum, inputs and actions. */
export function ResultPanel({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const q = useQuery({ queryKey: ['correlations', 'detail', id], queryFn: () => unwrap(api.GET('/correlations/{correlationId}', { params: { path: { correlationId: id } } })) })
  return (
    <Async query={q}>
      {(c) => <Result c={c} onDeleted={onDeleted} />}
    </Async>
  )
}

function Result({ c, onDeleted }: { c: CorrelationDetail; onDeleted: () => void }) {
  const { t } = useTranslation('correlation')
  const f = useFormat()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const confirmDelete = useConfirmDelete()
  const canWrite = useCan('correlations.write')
  const canLeak = useCan('leak_points.write')
  const [rows, setRows] = useState<SegRow[]>(() => toRows(c.pipeSegments))
  const [band, setBand] = useState({ lowHz: c.filter.lowHz, highHz: c.filter.highHz })

  // Reset the editable inputs whenever the server sends new ones (after a recalculation).
  const [seen, setSeen] = useState(c)
  if (seen.pipeSegments !== c.pipeSegments || seen.filter !== c.filter) {
    setSeen(c)
    setRows(toRows(c.pipeSegments))
    setBand({ lowHz: c.filter.lowHz, highHz: c.filter.highHz })
  }

  const done = c.status === 'completed'
  const pair = `${c.deviceA.name} – ${c.deviceB.name}`

  const update = useMutation({
    mutationFn: (body: CorrelationUpdate) => unwrap(api.PATCH('/correlations/{correlationId}', { params: { path: { correlationId: c.id } }, body })),
    onSuccess: (next) => {
      qc.setQueryData(['correlations', 'detail', c.id], next)
      void qc.invalidateQueries({ queryKey: ['correlations', 'list'] })
      void message.success(t('messages.updated'))
    },
    onError: () => void message.error(t('messages.updateFailed')),
  })

  const fill = useMutation({
    mutationFn: () => fetchRoute(c.deviceA.id, c.deviceB.id),
    onSuccess: (r) => {
      setRows(toRows(r.pipeSegments))
      void message.success(t('messages.filled'))
    },
    onError: () => void message.warning(t('messages.noRoute')),
  })

  const makeLeak = useMutation({
    mutationFn: () => unwrap(api.POST('/correlations/{correlationId}/leak-point', { params: { path: { correlationId: c.id } }, body: {} })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['correlations'] })
      void qc.invalidateQueries({ queryKey: ['leak-points'] })
      void message.success(t('messages.leakCreated'))
    },
    onError: () => void message.error(t('messages.leakFailed')),
  })

  const remove = useMutation({
    mutationFn: () => unwrap(api.DELETE('/correlations/{correlationId}', { params: { path: { correlationId: c.id } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['correlations'] })
      void message.success(t('messages.deleted'))
      onDeleted()
    },
    onError: () => void message.error(t('messages.deleteFailed')),
  })

  const bandOk = band.lowHz > 0 && band.highHz > band.lowHz

  return (
    <div className="corr-result">
      <div className="corr-result__title">
        <div className="grow">
          <h2>{t('result.title')}</h2>
          <div className="muted truncate">{t('result.sub', { pair, time: f.dateTime(c.recordedAt) })}</div>
        </div>
        {done && c.confidencePct !== null ? (
          <div className="corr-result__conf">
            <span className="num">{f.percent(c.confidencePct, 0)}</span>
            <span className="muted">{t('result.confidence')}</span>
          </div>
        ) : (
          <StatusBadge group="correlationStatus" value={c.status} />
        )}
      </div>

      {!done ? (
        <Alert type={c.status === 'failed' ? 'error' : 'info'} showIcon title={t(`result.${c.status}`)} description={t(`result.${c.status}Hint`)} />
      ) : (
        <>
          <Panel title={t('curve.title')}>
            <EChart
              height={220}
              ariaLabel={t('curve.title')}
              deps={[c.curve, c.timeLagMs, t]}
              option={(p, font) => ({
                ...chartBase(p, font),
                legend: { show: false },
                grid: { left: 8, right: 16, top: 24, bottom: 4, containLabel: true },
                xAxis: axis(p, { type: 'value', name: t('curve.x'), nameLocation: 'middle', nameGap: 26, min: 'dataMin', max: 'dataMax', splitLine: { show: false } }),
                yAxis: axis(p, { type: 'value', name: t('curve.y'), min: 0 }),
                series: [
                  {
                    name: t('curve.y'),
                    type: 'line',
                    showSymbol: false,
                    sampling: 'lttb',
                    lineStyle: { width: 1.5 },
                    data: c.curve.lagMs.map((x, i) => [x, c.curve.amplitude[i]]),
                    markLine: {
                      symbol: 'none',
                      animation: false,
                      data: [
                        { xAxis: 0, lineStyle: { color: p.border, width: 1, type: 'solid' }, label: { show: false } },
                        ...(c.timeLagMs === null ? [] : [{ xAxis: c.timeLagMs, lineStyle: { color: p.text, width: 1.5, type: 'dashed' as const }, label: { show: true, position: 'end' as const, formatter: t('curve.lag', { lag: f.number(c.timeLagMs, 2) }), color: p.text, fontSize: 12 } }]),
                      ],
                    },
                  },
                ],
              })}
            />
          </Panel>

          <Panel title={t('diagram.title')}>
            <PipeDiagram c={c} />
          </Panel>

          <Panel title={t('recordings.title')}>
            <div className="stack">
              <Recording id={c.recordingAId} label={`${t('diagram.sensorA')}  ${c.deviceA.name}`} />
              <Recording id={c.recordingBId} label={`${t('diagram.sensorB')}  ${c.deviceB.name}`} />
            </div>
          </Panel>

          <Panel title={t('spectrum.title')}>
            <EChart
              height={230}
              ariaLabel={t('spectrum.title')}
              deps={[c.spectrum, c.filter, t]}
              option={(p, font) => {
                const line = (name: string, ys: number[], extra: object = {}) => ({ name, type: 'line' as const, showSymbol: false, lineStyle: { width: 1.5 }, data: c.spectrum.frequencyHz.map((x, i) => [x, ys[i]]), ...extra })
                return {
                  ...chartBase(p, font),
                  xAxis: axis(p, { type: 'log', min: 30, max: 3000, logBase: 10, name: t('spectrum.x'), nameLocation: 'middle', nameGap: 26, splitLine: { show: false } }),
                  yAxis: axis(p, { type: 'value', min: 0, max: 1 }),
                  series: [
                    line(t('spectrum.a'), c.spectrum.a, {
                      markArea: { silent: true, itemStyle: { color: p.surfaceHover, opacity: 0.8 }, label: { show: true, position: 'insideTop', color: p.textTertiary, fontSize: 11, formatter: t('spectrum.band') }, data: [[{ xAxis: c.filter.lowHz }, { xAxis: c.filter.highHz }]] },
                    }),
                    line(t('spectrum.b'), c.spectrum.b),
                    line(t('spectrum.coherence'), c.spectrum.coherence, { lineStyle: { width: 1.5, type: 'dashed' } }),
                  ],
                }
              }}
            />
            {canWrite && (
              <div className="corr-band">
                <InputNumber min={10} max={5000} value={band.lowHz} suffix="Hz" prefix={t('filter.low')} aria-label={t('filter.low')} onChange={(v) => setBand((b) => ({ ...b, lowHz: v ?? 0 }))} />
                <InputNumber min={10} max={5000} value={band.highHz} suffix="Hz" prefix={t('filter.high')} aria-label={t('filter.high')} onChange={(v) => setBand((b) => ({ ...b, highHz: v ?? 0 }))} />
                <Button disabled={!bandOk} loading={update.isPending && update.variables?.filter !== undefined} onClick={() => update.mutate({ filter: band })}>
                  {t('actions.applyFilter')}
                </Button>
              </div>
            )}
          </Panel>
        </>
      )}

      <Panel
        title={t('segments.title')}
        extra={
          canWrite && (
            <Button size="small" icon={<Route size={14} />} loading={fill.isPending} onClick={() => fill.mutate()}>
              {t('actions.fillFromNetwork')}
            </Button>
          )
        }
      >
        <SegmentEditor rows={rows} onChange={setRows} disabled={!canWrite} />
        {canWrite && (
          <Button style={{ marginTop: 'var(--s-3)' }} disabled={!rowsValid(rows)} loading={update.isPending && update.variables?.pipeSegments !== undefined} onClick={() => update.mutate({ pipeSegments: toInput(rows) })}>
            {t('actions.recalculate')}
          </Button>
        )}
      </Panel>

      <div className="corr-actions">
        {c.leakPointId ? (
          <Link className="corr-link" to={linkTo.leakPoint(c.leakPointId)}>
            <ExternalLink size={15} aria-hidden />
            {t('actions.openLeak')}
          </Link>
        ) : (
          canLeak && (
            <Button type="primary" icon={<MapPinned size={15} />} disabled={!done || !c.location} loading={makeLeak.isPending} onClick={() => makeLeak.mutate()}>
              {t('actions.createLeak')}
            </Button>
          )
        )}
        <span className="grow" />
        {canWrite && (
          <Button danger icon={<Trash2 size={15} />} onClick={() => confirmDelete(pair, () => remove.mutateAsync())}>
            {t('actions.delete')}
          </Button>
        )}
      </div>
    </div>
  )
}

export function NoSelection({ action }: { action?: React.ReactNode }) {
  const { t } = useTranslation('correlation')
  return <EmptyState title={t('result.noneTitle')} hint={t('result.noneHint')} action={action} />
}
