import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Modal, Select } from 'antd'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { WorkOrder, WorkOrderStatus } from '@/api/types'
import { useCan } from '@/stores/session'

/** The one step that moves a work order forward from each status. */
export const NEXT: Partial<Record<WorkOrderStatus, WorkOrderStatus>> = {
  open: 'assigned',
  assigned: 'in_progress',
  in_progress: 'completed',
  completed: 'verified',
}

export const BOARD_STATUSES = ['open', 'assigned', 'in_progress', 'completed', 'verified'] as const

const DAY = 86_400_000

/** Whole days a work order is past due (at least 1 when overdue). */
export function overdueDays(wo: Pick<WorkOrder, 'dueAt'>): number {
  return wo.dueAt ? Math.max(1, Math.ceil((Date.now() - new Date(wo.dueAt).getTime()) / DAY)) : 0
}

/** Active users for assignee pickers. A failed request just leaves the list empty. */
export function useAssignees() {
  const q = useQuery({
    queryKey: ['users', 'assignees'],
    queryFn: () => unwrap(api.GET('/users', { params: { query: { status: ['active'], pageSize: 200 } } })),
    staleTime: 300_000,
    retry: false,
  })
  const users = q.data?.items ?? []
  return { users, options: users.map((u) => ({ value: u.id, label: u.name })) }
}

/** Can the signed-in user push this work order to its next status? */
export function useCanAdvance() {
  const write = useCan('work_orders.write')
  const execute = useCan('work_orders.execute')
  return (wo: Pick<WorkOrder, 'status'>) => {
    const next = NEXT[wo.status]
    if (!next) return false
    return write || (execute && (next === 'in_progress' || next === 'completed'))
  }
}

/**
 * Status changes shared by the board, the drawer and the list.
 * `advance` runs the next step (asking for an assignee first when an open order has none);
 * render `assignModal` once somewhere in the page.
 */
export function useWorkOrderActions() {
  const { t } = useTranslation('workOrders')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const [assigning, setAssigning] = useState<WorkOrder | null>(null)
  const [assigneeId, setAssigneeId] = useState<string>()
  const { options } = useAssignees()
  const refresh = () => void qc.invalidateQueries({ queryKey: ['work-orders'] })
  const failed = (e: unknown) => void message.error(e instanceof Error && e.message ? e.message : t('messages.actionFailed'))

  const transition = useMutation({
    mutationFn: (v: { id: string; to: WorkOrderStatus; note?: string }) => unwrap(api.POST('/work-orders/{workOrderId}/transition', { params: { path: { workOrderId: v.id } }, body: { to: v.to, note: v.note } })),
    onSuccess: (_wo, v) => {
      refresh()
      void message.success(t(`done.${v.to}`))
    },
    onError: failed,
  })
  const assign = useMutation({
    mutationFn: (v: { id: string; assigneeId: string }) => unwrap(api.PATCH('/work-orders/{workOrderId}', { params: { path: { workOrderId: v.id } }, body: { assigneeId: v.assigneeId } })),
    onSuccess: () => {
      refresh()
      setAssigning(null)
      void message.success(t('done.assigned'))
    },
    onError: failed,
  })

  const advance = (wo: WorkOrder) => {
    const to = NEXT[wo.status]
    if (!to) return
    if (wo.status === 'open' && !wo.assignee) {
      setAssigneeId(undefined)
      setAssigning(wo)
      return
    }
    transition.mutate({ id: wo.id, to })
  }

  const assignModal: ReactNode = (
    <Modal
      open={!!assigning}
      title={t('assign.title', { code: assigning?.code ?? '' })}
      okText={t('next.open')}
      cancelText={t('actions.cancel')}
      okButtonProps={{ disabled: !assigneeId, loading: assign.isPending }}
      onOk={() => assigning && assigneeId && assign.mutate({ id: assigning.id, assigneeId })}
      onCancel={() => setAssigning(null)}
      destroyOnHidden
    >
      <p className="muted" style={{ marginBottom: 12 }}>{t('assign.hint')}</p>
      <Select showSearch optionFilterProp="label" style={{ width: '100%' }} placeholder={t('assign.placeholder')} aria-label={t('fields.assignee')} value={assigneeId} onChange={setAssigneeId} options={options} notFoundContent={t('assign.noUsers')} />
    </Modal>
  )

  const pendingId = transition.isPending ? transition.variables?.id : assign.isPending ? assign.variables?.id : undefined
  return { advance, transition, assignModal, pendingId, refresh }
}
