import { Button } from 'antd'
import { Check, ClipboardCheck, Play, UserPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkOrder } from '@/api/types'
import { UserAvatar } from '@/components/Layout'
import { LoadingBlock } from '@/components/States'
import { EnumTag, StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { BOARD_STATUSES, NEXT, overdueDays, useCanAdvance } from './shared'

const NEXT_ICON: Record<string, ReactNode> = {
  open: <UserPlus size={14} />,
  assigned: <Play size={14} />,
  in_progress: <Check size={14} />,
  completed: <ClipboardCheck size={14} />,
}

/** Due date line: "Overdue by 3 days" in the alarm colour, otherwise the date. */
export function DueText({ wo }: { wo: Pick<WorkOrder, 'dueAt' | 'overdue'> }) {
  const { t } = useTranslation('workOrders')
  const f = useFormat()
  if (!wo.dueAt) return <span className="faint">{t('noDue')}</span>
  if (wo.overdue) return <span className="wo-due wo-due--overdue">{t('overdueBy', { count: overdueDays(wo) })}</span>
  return <span className="wo-due">{t('dueOn', { date: f.date(wo.dueAt) })}</span>
}

function Card({ wo, onOpen, onAdvance, busy }: { wo: WorkOrder; onOpen: () => void; onAdvance: () => void; busy: boolean }) {
  const { t } = useTranslation('workOrders')
  const canAdvance = useCanAdvance()
  const next = NEXT[wo.status]
  const ref = wo.leakPointCode ?? wo.device?.name
  return (
    <div className="wo-card" role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}>
      <div className="row row--between">
        <span className="num wo-card__code">{wo.code}</span>
        <StatusBadge group="workOrderPriority" value={wo.priority} variant="plain" />
      </div>
      <div className="wo-card__title">{wo.title}</div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <EnumTag group="workOrderType" value={wo.type} />
        {ref && <span className="muted truncate wo-card__ref">{ref}</span>}
      </div>
      <div className="row row--between">
        <UserAvatar name={wo.assignee?.name} size={22} showName={false} />
        <DueText wo={wo} />
      </div>
      {next && canAdvance(wo) && (
        <Button size="small" block icon={NEXT_ICON[wo.status]} loading={busy} onClick={(e) => { e.stopPropagation(); onAdvance() }}>
          {t(`next.${wo.status}`)}
        </Button>
      )}
    </div>
  )
}

/** Five columns by status; cards open the drawer and carry their own next-step button. */
export function Board({ items, loading, statuses, onOpen, onAdvance, pendingId }: { items: WorkOrder[]; loading: boolean; statuses: readonly string[]; onOpen: (wo: WorkOrder) => void; onAdvance: (wo: WorkOrder) => void; pendingId?: string }) {
  const { t } = useTranslation('workOrders')
  const cols = BOARD_STATUSES.filter((s) => statuses.includes(s))
  return (
    <div className="wo-board">
      {cols.map((status) => {
        const list = items.filter((w) => w.status === status)
        return (
          <section key={status} className="wo-col" aria-label={t(`enums:workOrderStatus.${status}`)}>
            <header className="wo-col__head">
              <StatusBadge group="workOrderStatus" value={status} variant="plain" />
              <span className="num muted">{list.length}</span>
            </header>
            <div className="wo-col__body">
              {loading ? <LoadingBlock rows={3} /> : list.length === 0 ? <div className="faint wo-col__empty">{t('board.empty')}</div> : list.map((wo) => <Card key={wo.id} wo={wo} busy={pendingId === wo.id} onOpen={() => onOpen(wo)} onAdvance={() => onAdvance(wo)} />)}
            </div>
          </section>
        )
      })}
    </div>
  )
}
