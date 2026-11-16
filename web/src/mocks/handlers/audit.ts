/** Audit log: read-only. Other handlers append entries through `audit(...)`. */
import { http } from 'msw'
import type { AuditLogPage } from '@/api/types'
import { db } from '../db'
import { authed, between, filterIn, multi, ok, page, path, query, search, sorted } from '../http'

export default [
  http.get(path('/audit-logs'), authed(({ request }) => {
    const q = query(request)
    const projectId = q.get('projectId')
    let items = projectId ? db.auditLogs.filter((l) => l.projectId === projectId || l.projectId === null) : db.auditLogs
    if (q.get('actorId')) items = items.filter((l) => l.actor?.id === q.get('actorId'))
    items = filterIn(items, multi(q, 'action'), (l) => l.action)
    if (q.get('resourceType')) items = items.filter((l) => l.resourceType === q.get('resourceType'))
    items = between(items, q, (l) => l.occurredAt)
    items = search(items, q.get('q'), (l) => [l.summary, l.resourceLabel, l.actor?.name])
    return ok<AuditLogPage>(page(sorted(items, q.get('sort') ?? '-occurredAt'), q))
  })),
]
