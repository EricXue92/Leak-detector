import { useFormat } from '@/lib/format'

/** Battery level: icon fill + percentage. Turns red below 20%, amber below 40%. */
export function Battery({ pct }: { pct: number | null | undefined }) {
  const f = useFormat()
  if (pct == null) return <span className="faint">—</span>
  const color = pct < 20 ? 'var(--c-alarm)' : pct < 40 ? 'var(--c-sleep)' : 'var(--c-text-secondary)'
  return (
    <span className="row num" style={{ gap: 6, whiteSpace: 'nowrap' }}>
      <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
        <rect x=".75" y=".75" width="18.5" height="10.5" rx="2.5" fill="none" stroke="var(--c-border-strong)" strokeWidth="1.5" />
        <rect x="20" y="3.5" width="2" height="5" rx="1" fill="var(--c-border-strong)" />
        <rect x="2.5" y="2.5" width={Math.max(1.5, (15 * pct) / 100)} height="7" rx="1.2" fill={color} />
      </svg>
      <span style={{ color: pct < 20 ? 'var(--c-alarm-text)' : undefined }}>{f.percent(pct)}</span>
    </span>
  )
}

/** Signal strength: four bars + dBm value. */
export function Signal({ dbm }: { dbm: number | null | undefined }) {
  if (dbm == null) return <span className="faint">—</span>
  const bars = dbm >= -80 ? 4 : dbm >= -92 ? 3 : dbm >= -105 ? 2 : 1
  const color = bars === 1 ? 'var(--c-alarm)' : bars === 2 ? 'var(--c-sleep)' : 'var(--c-text-secondary)'
  return (
    <span className="row num" style={{ gap: 6, whiteSpace: 'nowrap' }}>
      <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={i * 4.2} y={9 - i * 3} width="3" height={3 + i * 3} rx=".8" fill={i < bars ? color : 'var(--c-border-strong)'} />
        ))}
      </svg>
      {dbm} dBm
    </span>
  )
}

/** 0–100 leak score as a small bar with the value. */
export function LeakScore({ value }: { value: number | null | undefined }) {
  if (value == null) return <span className="faint">—</span>
  const color = value >= 70 ? 'var(--c-alarm)' : value >= 40 ? 'var(--c-sleep)' : 'var(--c-offline)'
  return (
    <span className="row num" style={{ gap: 8, whiteSpace: 'nowrap' }}>
      <span style={{ width: 36, height: 6, borderRadius: 3, background: 'var(--c-surface-hover)', overflow: 'hidden', display: 'inline-block' }}>
        <span style={{ display: 'block', width: `${value}%`, height: '100%', background: color }} />
      </span>
      {Math.round(value)}
    </span>
  )
}
