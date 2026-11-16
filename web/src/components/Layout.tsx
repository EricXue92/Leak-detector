import { Avatar, Tooltip } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { useFormat } from '@/lib/format'
import './Layout.css'

/** Page title row. Every page starts with one. `actions` sit on the right. */
export function PageHeader({ title, description, actions, children }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
      {children}
    </header>
  )
}

interface PanelProps {
  title?: ReactNode
  /** Controls on the right of the title bar. */
  extra?: ReactNode
  /** Remove body padding (tables, maps). */
  flush?: boolean
  children?: ReactNode
  className?: string
  style?: CSSProperties
  bodyStyle?: CSSProperties
}

/** Bordered surface with an optional title bar. The building block of every page. */
export function Panel({ title, extra, flush, children, className, style, bodyStyle }: PanelProps) {
  return (
    <section className={`panel ${className ?? ''}`} style={style}>
      {(title || extra) && (
        <div className="panel__head">
          <h2 className="panel__title">{title}</h2>
          {extra && <div className="row">{extra}</div>}
        </div>
      )}
      <div className={`panel__body ${flush ? 'panel__body--flush' : ''}`} style={bodyStyle}>
        {children}
      </div>
    </section>
  )
}

/** A headline number with its label, e.g. on the dashboard or above a table. */
export function Stat({ label, value, hint, tone, onClick }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: 'alarm' | 'sleep' | 'ok' | 'normal'; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className="stat" onClick={onClick} type={onClick ? 'button' : undefined}>
      <span className="stat__label">{label}</span>
      <span className="stat__value num" style={tone ? { color: `var(--c-${tone}-text)` } : undefined}>
        {value}
      </span>
      {hint && <span className="stat__hint">{hint}</span>}
    </Tag>
  )
}

/** A row of `Stat`s separated by hairlines, inside one panel. */
export function StatRow({ children }: { children: ReactNode }) {
  return <div className="stat-row panel">{children}</div>
}

/** Label/value list for detail drawers. */
export function DescList({ items, columns = 1 }: { items: { label: ReactNode; value: ReactNode }[]; columns?: 1 | 2 }) {
  return (
    <dl className="desc" data-columns={columns}>
      {items.map((it, i) => (
        <div key={i} className="desc__row">
          <dt>{it.label}</dt>
          <dd>{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

const AVATAR_TONES = ['#16324F', '#2B7DE9', '#1B9A66', '#8B5CC7', '#3AA7B8', '#D9597A', '#B7791F']

/** Initials avatar, optionally followed by the name. */
export function UserAvatar({ name, size = 24, showName = true }: { name: string | null | undefined; size?: number; showName?: boolean }) {
  if (!name) return <span className="faint">—</span>
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  const tone = AVATAR_TONES[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_TONES.length]
  return (
    <span className="row" style={{ gap: 8, minWidth: 0 }}>
      <Avatar size={size} style={{ background: tone, color: '#fff', fontSize: size * 0.42, flex: 'none' }}>
        {initials}
      </Avatar>
      {showName && <span className="truncate">{name}</span>}
    </span>
  )
}

/** Relative time ("3 minutes ago") with the exact time on hover. */
export function TimeAgo({ iso }: { iso: string | null | undefined }) {
  const f = useFormat()
  if (!iso) return <span className="faint">—</span>
  return (
    <Tooltip title={f.dateTime(iso)}>
      <time dateTime={iso} style={{ whiteSpace: 'nowrap' }}>
        {f.relative(iso)}
      </time>
    </Tooltip>
  )
}
