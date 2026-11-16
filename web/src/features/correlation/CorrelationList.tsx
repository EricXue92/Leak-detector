import { useQuery } from '@tanstack/react-query'
import { Button, DatePicker, Input, Select } from 'antd'
import type { Dayjs } from 'dayjs'
import { Link2, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Correlation } from '@/api/types'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'

interface Props {
  selectedId: string | null
  onSelect: (id: string) => void
  onNew?: () => void
}

/** Confidence tone: strong results read as alarm, middling ones as sleep. */
const tone = (pct: number | null) => (pct === null ? undefined : pct >= 80 ? 'var(--c-alarm-text)' : pct >= 50 ? 'var(--c-sleep-text)' : undefined)

export function CorrelationList({ selectedId, onSelect, onNew }: Props) {
  const { t } = useTranslation('correlation')
  const f = useFormat()
  const [minConfidence, setMin] = useState(0)
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [term, setTerm] = useState('')

  const filters = {
    minConfidence: minConfidence || undefined,
    from: range?.[0]?.startOf('day').toISOString(),
    to: range?.[1]?.endOf('day').toISOString(),
    q: term.trim() || undefined,
  }
  const filtered = !!(filters.minConfidence || filters.from || filters.to || filters.q)
  const q = useQuery({
    queryKey: ['correlations', 'list', filters],
    queryFn: () => unwrap(api.GET('/correlations', { params: { query: { ...filters, pageSize: 200, sort: '-createdAt' } } })),
    placeholderData: (prev) => prev,
  })

  const reset = () => {
    setMin(0)
    setRange(null)
    setTerm('')
  }

  return (
    <div className="corr-list">
      <div className="corr-list__head">
        {onNew && (
          <Button type="primary" icon={<Plus size={15} />} block onClick={onNew}>
            {t('actions.new')}
          </Button>
        )}
        <Input allowClear prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('filters.search')} aria-label={t('filters.search')} value={term} onChange={(e) => setTerm(e.target.value)} />
        <div className="corr-list__filters">
          <Select
            value={minConfidence}
            aria-label={t('filters.minConfidence')}
            onChange={setMin}
            options={[0, 30, 60, 80].map((v) => ({ value: v, label: v === 0 ? t('filters.anyConfidence') : t('filters.atLeast', { pct: v }) }))}
          />
          <DatePicker.RangePicker allowEmpty={[true, true]} value={range} onChange={(v) => setRange(v)} aria-label={t('filters.dateRange')} style={{ minWidth: 0 }} />
        </div>
      </div>
      <div className="corr-list__body">
        {q.isPending ? (
          <LoadingBlock rows={6} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} compact />
        ) : q.data.items.length === 0 ? (
          filtered ? (
            <EmptyState compact title={t('list.noResults')} hint={t('list.noResultsHint')} action={<Button onClick={reset}>{t('actions.clearFilters')}</Button>} />
          ) : (
            <EmptyState compact title={t('list.empty')} hint={t('list.emptyHint')} />
          )
        ) : (
          <ul className="corr-list__items">
            {q.data.items.map((c: Correlation) => (
              <li key={c.id}>
                <button type="button" className="corr-item" data-active={c.id === selectedId ? '' : undefined} onClick={() => onSelect(c.id)}>
                  <span className="corr-item__top">
                    <span className="corr-item__pair truncate">
                      {c.deviceA.name} – {c.deviceB.name}
                    </span>
                    <span className="corr-item__conf num" style={{ color: tone(c.confidencePct) }}>
                      {c.confidencePct === null ? '—' : f.percent(c.confidencePct, 0)}
                    </span>
                  </span>
                  <span className="corr-item__bottom">
                    <span className="muted num">{f.dateTime(c.recordedAt)}</span>
                    <span className="row" style={{ gap: 8 }}>
                      {c.leakPointId && (
                        <span className="corr-item__leak" title={t('list.hasLeak')}>
                          <Link2 size={13} aria-hidden />
                          <span className="sr-only">{t('list.hasLeak')}</span>
                        </span>
                      )}
                      <StatusBadge group="correlationStatus" value={c.status} />
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
