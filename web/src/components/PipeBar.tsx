import type { ReactNode } from 'react'
import { Glyph } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import type { GlyphShape, Tone } from '@/theme/status'
import './PipeBar.css'

export interface PipeBarSegment {
  key: string
  label: ReactNode
  value: number
  tone: Tone
  glyph?: GlyphShape
}

interface PipeBarProps {
  segments: PipeBarSegment[]
  /** Show the legend with counts and shares under the bar. */
  legend?: boolean
  /** Called when a legend entry or bar segment is clicked. */
  onSelect?: (key: string) => void
  height?: number
  ariaLabel?: string
}

/**
 * A run of pipe cut into proportional lengths — the platform's way of showing "how a total
 * splits into statuses" (sensors by status, leaks by stage, orders by state).
 */
export function PipeBar({ segments, legend = true, onSelect, height = 14, ariaLabel }: PipeBarProps) {
  const f = useFormat()
  const total = segments.reduce((s, x) => s + x.value, 0)
  const shown = segments.filter((s) => s.value > 0)
  return (
    <div className="pipebar">
      <div className="pipebar__track" style={{ height }} role="img" aria-label={ariaLabel}>
        {total === 0 && <span className="pipebar__seg pipebar__seg--empty" style={{ flexGrow: 1 }} />}
        {shown.map((s) => (
          <span
            key={s.key}
            className={`pipebar__seg pipebar__seg--${s.tone}`}
            style={{ flexGrow: s.value, flexBasis: 0, minWidth: 6 }}
            onClick={onSelect ? () => onSelect(s.key) : undefined}
            data-clickable={onSelect ? '' : undefined}
          />
        ))}
      </div>
      {legend && (
        <ul className="pipebar__legend">
          {segments.map((s) => (
            <li key={s.key}>
              <button type="button" className="pipebar__item" onClick={onSelect ? () => onSelect(s.key) : undefined} disabled={!onSelect}>
                <span className="pipebar__label">
                  <Glyph shape={s.glyph ?? 'dot'} tone={s.tone} size={14} />
                  {s.label}
                </span>
                <span className="pipebar__value num">{f.number(s.value)}</span>
                <span className="pipebar__share num">{total ? f.percent((s.value / total) * 100, 1) : '—'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
