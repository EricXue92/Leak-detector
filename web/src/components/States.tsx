import { Button, Skeleton } from 'antd'
import { CircleAlert, Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '@/api/client'

const box = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '40px 24px', textAlign: 'center' } as const

/** Shown when a request fails. Says what happened and offers a retry. */
export function ErrorState({ error, onRetry, compact }: { error?: unknown; onRetry?: () => void; compact?: boolean }) {
  const { t } = useTranslation()
  const detail = error instanceof ApiError && error.status !== 0 ? `${error.status} ${error.message}` : null
  return (
    <div style={{ ...box, padding: compact ? '20px 16px' : box.padding }} role="alert">
      <CircleAlert size={compact ? 20 : 28} color="var(--c-alarm)" />
      <div style={{ fontWeight: 600 }}>{t('messages.loadFailed')}</div>
      <div className="muted" style={{ fontSize: 13 }}>{detail ?? t('messages.loadFailedHint')}</div>
      {onRetry && (
        <Button onClick={onRetry} style={{ marginTop: 8 }}>
          {t('actions.retry')}
        </Button>
      )}
    </div>
  )
}

/** Shown when a list or panel has nothing to display. Pass an `action` to invite the next step. */
export function EmptyState({ title, hint, action, compact }: { title?: ReactNode; hint?: ReactNode; action?: ReactNode; compact?: boolean }) {
  const { t } = useTranslation()
  return (
    <div style={{ ...box, padding: compact ? '20px 16px' : box.padding }}>
      <Inbox size={compact ? 20 : 28} color="var(--c-text-tertiary)" />
      <div style={{ fontWeight: 600 }}>{title ?? t('messages.noData')}</div>
      {hint && <div className="muted" style={{ fontSize: 13, maxWidth: 360 }}>{hint}</div>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  )
}

export function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return (
    <div style={{ padding: 16 }}>
      <Skeleton active paragraph={{ rows }} title={false} />
    </div>
  )
}

interface AsyncProps<T> {
  query: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }
  children: (data: T) => ReactNode
  rows?: number
  compact?: boolean
}

/** Renders loading / error / content for a TanStack query: <Async query={q}>{(data) => …}</Async> */
export function Async<T>({ query, children, rows, compact }: AsyncProps<T>) {
  if (query.isPending) return <LoadingBlock rows={rows} />
  if (query.isError || query.data === undefined) return <ErrorState error={query.error} onRetry={() => void query.refetch()} compact={compact} />
  return <>{children(query.data)}</>
}
