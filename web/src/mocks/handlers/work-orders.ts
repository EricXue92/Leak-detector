/** Work orders: list, lifecycle, activity timeline and attachment upload. */
import { http } from 'msw'
import type { Attachment, WorkOrder, WorkOrderActivity, WorkOrderActivityCreate, WorkOrderCreate, WorkOrderPage, WorkOrderStatus, WorkOrderTransitionRequest, WorkOrderUpdate, User } from '@/api/types'
import { audit, db, deviceRef, emit, findDevice, findUser, nextCode, nextId, nowIso, refreshCounts, userRef } from '../db'
import { authed, between, bool, conflict, created, filterIn, forbidden, hasPermission, invalid, multi, noContent, notFound, ok, page, path, query, scoped, search, sorted } from '../http'
import { addLeakEvent } from './leak-points'

/** Allowed status changes. `completed -> in_progress` sends work back when verification fails. */
export const WORK_ORDER_TRANSITIONS: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  open: ['assigned', 'cancelled'],
  assigned: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: ['verified', 'in_progress'],
  verified: [],
  cancelled: [],
}

/** Files uploaded in this session, by id, so activities can reference them. */
const attachments = new Map<string, Attachment>()

const isOverdue = (wo: WorkOrder) => !['completed', 'verified', 'cancelled'].includes(wo.status) && !!wo.dueAt && new Date(wo.dueAt).getTime() < Date.now()
function fresh(wo: WorkOrder): WorkOrder {
  wo.overdue = isOverdue(wo)
  return wo
}

function addActivity(wo: WorkOrder, type: WorkOrderActivity['type'], actor: User | null, note: string | null, fromStatus: WorkOrderStatus | null = null, toStatus: WorkOrderStatus | null = null, files: Attachment[] = []): WorkOrderActivity {
  const a: WorkOrderActivity = { id: nextId('woa'), workOrderId: wo.id, type, fromStatus, toStatus, note, actor: actor ? userRef(actor) : null, occurredAt: nowIso(), attachments: files }
  db.workOrderActivities.push(a)
  return a
}

const changed = (wo: WorkOrder) => emit('work_order.updated', { workOrder: wo })

export default [
  http.get(path('/work-orders'), authed(({ request }) => {
    const q = query(request)
    let items = scoped(db.workOrders, q)
    items.forEach(fresh)
    items = filterIn(items, multi(q, 'status'), (w) => w.status)
    items = filterIn(items, multi(q, 'type'), (w) => w.type)
    items = filterIn(items, multi(q, 'priority'), (w) => w.priority)
    if (q.get('assigneeId')) items = items.filter((w) => w.assignee?.id === q.get('assigneeId'))
    if (q.get('leakPointId')) items = items.filter((w) => w.leakPointId === q.get('leakPointId'))
    const overdue = bool(q, 'overdue')
    if (overdue !== undefined) items = items.filter((w) => w.overdue === overdue)
    items = between(items, q, (w) => w.createdAt)
    items = search(items, q.get('q'), (w) => [w.code, w.title, w.device?.name])
    return ok<WorkOrderPage>(page(sorted(items, q.get('sort') ?? '-createdAt'), q))
  })),

  http.post(path('/work-orders'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'work_orders.write')) return forbidden()
    const body = (await request.json()) as WorkOrderCreate
    if (!body.title?.trim() || !body.type || !body.priority || !body.projectId) return invalid('Title, type, priority and project are required')
    const leak = body.leakPointId ? db.leakPoints.find((l) => l.id === body.leakPointId) : undefined
    if (body.leakPointId && !leak) return invalid('Leak point not found')
    const device = findDevice(body.deviceId)
    if (body.deviceId && !device) return invalid('Device not found')
    const assignee = findUser(body.assigneeId)
    if (body.assigneeId && !assignee) return invalid('Assignee not found')
    const wo: WorkOrder = {
      id: nextId('wo'),
      code: nextCode('WO', db.workOrders.length),
      projectId: body.projectId,
      title: body.title.trim(),
      description: body.description?.trim() || null,
      type: body.type,
      priority: body.priority,
      status: assignee ? 'assigned' : 'open',
      leakPointId: leak?.id ?? null,
      leakPointCode: leak?.code ?? null,
      device: device ? deviceRef(device) : null,
      location: body.location ?? leak?.location ?? device?.location ?? null,
      assignee: assignee ? userRef(assignee) : null,
      createdBy: userRef(user),
      createdAt: nowIso(),
      dueAt: body.dueAt ?? null,
      startedAt: null,
      completedAt: null,
      verifiedAt: null,
      overdue: false,
      attachments: [],
    }
    fresh(wo)
    db.workOrders.unshift(wo)
    if (leak) {
      leak.workOrderIds.push(wo.id)
      addLeakEvent(leak, 'work_order_created', user, `${wo.code}: ${wo.title}`)
    }
    addActivity(wo, 'created', user, null, null, 'open')
    if (assignee) addActivity(wo, 'assigned', user, assignee.name, 'open', 'assigned')
    refreshCounts()
    audit(user, 'create', 'work_order', { id: wo.id, label: wo.code, projectId: wo.projectId }, `Created work order ${wo.code}`)
    changed(wo)
    return created(wo)
  })),

  // Fixed paths before parameterised ones.
  http.post(path('/attachments'), authed(async ({ request }) => {
    const form = await request.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return invalid('A file is required')
    const a: Attachment = { id: nextId('att'), name: file.name, url: URL.createObjectURL(file), contentType: file.type || 'application/octet-stream', sizeBytes: file.size, uploadedAt: nowIso() }
    attachments.set(a.id, a)
    return created(a)
  })),

  http.get(path('/work-orders/:workOrderId'), authed(({ params }) => {
    const wo = db.workOrders.find((w) => w.id === params.workOrderId)
    return wo ? ok(fresh(wo)) : notFound('Work order')
  })),

  http.patch(path('/work-orders/:workOrderId'), authed(async ({ params, request, user }) => {
    if (!hasPermission(user, 'work_orders.write')) return forbidden()
    const wo = db.workOrders.find((w) => w.id === params.workOrderId)
    if (!wo) return notFound('Work order')
    const body = (await request.json()) as WorkOrderUpdate
    if (body.title !== undefined) {
      if (!body.title.trim()) return invalid('A title cannot be empty')
      wo.title = body.title.trim()
    }
    if (body.description !== undefined) wo.description = body.description?.trim() || null
    if (body.priority !== undefined) wo.priority = body.priority
    if (body.dueAt !== undefined) wo.dueAt = body.dueAt
    if (body.assigneeId !== undefined) {
      const assignee = findUser(body.assigneeId)
      if (body.assigneeId && !assignee) return invalid('Assignee not found')
      wo.assignee = assignee ? userRef(assignee) : null
      if (assignee && wo.status === 'open') {
        wo.status = 'assigned'
        addActivity(wo, 'assigned', user, assignee.name, 'open', 'assigned')
      } else if (assignee) {
        addActivity(wo, 'assigned', user, assignee.name)
      }
    }
    fresh(wo)
    audit(user, 'update', 'work_order', { id: wo.id, label: wo.code, projectId: wo.projectId }, `Updated work order ${wo.code}`)
    changed(wo)
    return ok(wo)
  })),

  http.delete(path('/work-orders/:workOrderId'), authed(({ params, user }) => {
    if (!hasPermission(user, 'work_orders.write')) return forbidden()
    const i = db.workOrders.findIndex((w) => w.id === params.workOrderId)
    if (i < 0) return notFound('Work order')
    const [wo] = db.workOrders.splice(i, 1)
    for (let k = db.workOrderActivities.length - 1; k >= 0; k--) if (db.workOrderActivities[k].workOrderId === wo.id) db.workOrderActivities.splice(k, 1)
    const leak = db.leakPoints.find((l) => l.id === wo.leakPointId)
    if (leak) leak.workOrderIds = leak.workOrderIds.filter((id) => id !== wo.id)
    audit(user, 'delete', 'work_order', { id: wo.id, label: wo.code, projectId: wo.projectId }, `Deleted work order ${wo.code}`)
    changed(wo)
    return noContent()
  })),

  http.post(path('/work-orders/:workOrderId/transition'), authed(async ({ params, request, user }) => {
    const wo = db.workOrders.find((w) => w.id === params.workOrderId)
    if (!wo) return notFound('Work order')
    const body = (await request.json()) as WorkOrderTransitionRequest
    if (!WORK_ORDER_TRANSITIONS[wo.status].includes(body.to)) return conflict(`A ${wo.status} work order cannot become ${body.to}`)
    if (body.to === 'assigned' && !wo.assignee) return invalid('Choose an assignee before assigning the work order')
    const from = wo.status
    wo.status = body.to
    const at = nowIso()
    if (body.to === 'in_progress') {
      wo.startedAt = wo.startedAt ?? at
      wo.completedAt = null
    }
    if (body.to === 'completed') wo.completedAt = at
    if (body.to === 'verified') wo.verifiedAt = at
    addActivity(wo, 'status_changed', user, body.note?.trim() || null, from, body.to)
    fresh(wo)
    audit(user, 'transition', 'work_order', { id: wo.id, label: wo.code, projectId: wo.projectId }, `Changed ${wo.code} from ${from} to ${body.to}`, [{ field: 'status', before: from, after: body.to }])
    changed(wo)
    return ok(wo)
  })),

  http.get(path('/work-orders/:workOrderId/activities'), authed(({ params }) => {
    if (!db.workOrders.some((w) => w.id === params.workOrderId)) return notFound('Work order')
    const items = db.workOrderActivities.filter((a) => a.workOrderId === params.workOrderId).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
    return ok<{ items: WorkOrderActivity[] }>({ items })
  })),

  http.post(path('/work-orders/:workOrderId/activities'), authed(async ({ params, request, user }) => {
    const wo = db.workOrders.find((w) => w.id === params.workOrderId)
    if (!wo) return notFound('Work order')
    const body = (await request.json()) as WorkOrderActivityCreate
    if (!body.note?.trim()) return invalid('A note cannot be empty')
    if (body.type !== 'comment' && body.type !== 'field_report') return invalid('Unknown activity type')
    const files = (body.attachmentIds ?? []).map((id) => attachments.get(id)).filter((a): a is Attachment => !!a)
    const activity = addActivity(wo, body.type, user, body.note.trim(), null, null, files)
    wo.attachments.push(...files)
    changed(wo)
    return created(activity)
  })),
]
