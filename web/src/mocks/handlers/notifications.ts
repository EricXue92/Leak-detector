/**
 * Notification rules, channels, templates and the delivery log.
 * The signed-in user's inbox (GET /notifications and friends) lives in handlers/core.ts.
 */
import { delay, http } from 'msw'
import type {
  Locale,
  NotificationChannel,
  NotificationChannelTestResult,
  NotificationChannelType,
  NotificationDelivery,
  NotificationDeliveryPage,
  NotificationEventType,
  NotificationRule,
  NotificationRuleCreate,
  NotificationRuleUpdate,
  NotificationTemplate,
  NotificationTemplateUpdate,
  RoleKey,
} from '@/api/types'
import { audit, db, iso, nextId, nowIso } from '../db'
import { authed, between, created, forbidden, hasPermission, invalid, noContent, notFound, ok, page, path, query, search, sorted } from '../http'
import { createRng } from '../seed/rng'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const MASK = '••••••••'
const LOCALES: Locale[] = ['en', 'zh-CN', 'zh-TW']

// ------------------------------------------------------------------ rules
const usersOf = (...roles: RoleKey[]) => db.users.filter((u) => u.status === 'active' && roles.includes(u.role as RoleKey)).slice(0, 2).map((u) => u.id)
const emptyConditions = { minSeverity: null, alarmTypes: [], offlineMinutes: null, batteryBelowPct: null } as NotificationRule['conditions']
const projectId = db.projects[0]?.id ?? null

function rule(i: number, r: Omit<NotificationRule, 'id' | 'createdAt' | 'updatedAt' | 'projectId' | 'throttleMinutes'> & Partial<Pick<NotificationRule, 'projectId' | 'throttleMinutes'>>): NotificationRule {
  return { id: `rule_${i}`, projectId: null, throttleMinutes: 30, createdAt: iso(db.now - (90 - i * 7) * DAY), updatedAt: iso(db.now - (20 - i * 2) * DAY), ...r }
}

const rules: NotificationRule[] = [
  rule(1, { name: 'Suspected leak to operators', eventType: 'leak', enabled: true, conditions: { ...emptyConditions, alarmTypes: ['leak_suspected'] }, channels: ['email', 'sms'], recipients: { userIds: usersOf('operator'), roleKeys: ['operator'], emails: [], webhookUrl: null }, quietHours: null, throttleMinutes: 15 }),
  rule(2, { name: 'Critical alarms to the control room', eventType: 'alarm', enabled: true, conditions: { ...emptyConditions, minSeverity: 'critical' }, channels: ['email', 'webhook'], recipients: { userIds: usersOf('org_admin'), roleKeys: ['org_admin', 'operator'], emails: ['control-room@example.com'], webhookUrl: 'https://hooks.example.com/leakdoc/critical' }, quietHours: null, throttleMinutes: 10 }),
  rule(3, { name: 'Device offline for more than 24 hours', eventType: 'device_status', enabled: false, conditions: { ...emptyConditions, offlineMinutes: 1440 }, channels: ['email'], recipients: { userIds: usersOf('operator', 'technician'), roleKeys: [], emails: [], webhookUrl: null }, quietHours: null, throttleMinutes: 720, projectId }),
  rule(4, { name: 'Battery below 20% to technicians', eventType: 'battery', enabled: true, conditions: { ...emptyConditions, batteryBelowPct: 20 }, channels: ['email'], recipients: { userIds: usersOf('technician'), roleKeys: ['technician'], emails: [], webhookUrl: null }, quietHours: { start: '22:00', end: '07:00' }, throttleMinutes: 1440, projectId }),
  rule(5, { name: 'Work order overdue', eventType: 'work_order', enabled: true, conditions: emptyConditions, channels: ['email', 'push'], recipients: { userIds: usersOf('technician', 'operator'), roleKeys: ['org_admin'], emails: [], webhookUrl: null }, quietHours: null, throttleMinutes: 240 }),
  rule(6, { name: 'Weekly report digest', eventType: 'report', enabled: true, conditions: emptyConditions, channels: ['email'], recipients: { userIds: usersOf('org_admin'), roleKeys: ['viewer'], emails: ['management@example.com'], webhookUrl: null }, quietHours: null, throttleMinutes: 10080 }),
]

// --------------------------------------------------------------- channels
const channels: NotificationChannel[] = [
  { type: 'email', enabled: true, config: { host: 'smtp.leakdoc.io', port: 587, username: 'alerts@leakdoc.io', password: MASK, sender: 'LeakDoc alerts <alerts@leakdoc.io>', useTls: true }, lastTestedAt: iso(db.now - 3 * DAY), lastTestOk: true },
  { type: 'sms', enabled: true, config: { provider: 'Twilio', accountSid: 'AC4f1c••••••••', authToken: MASK, senderNumber: '+15550100', signature: '[LeakDoc]' }, lastTestedAt: iso(db.now - 9 * DAY), lastTestOk: true },
  { type: 'webhook', enabled: true, config: { url: 'https://hooks.example.com/leakdoc', secret: MASK, timeoutSec: 10 }, lastTestedAt: iso(db.now - 6 * DAY), lastTestOk: false },
  { type: 'push', enabled: false, config: { appId: 'io.leakdoc.mobile', serverKey: MASK }, lastTestedAt: null, lastTestOk: null },
]

// -------------------------------------------------------------- templates
const COPY: Record<NotificationEventType, Record<Locale, { subject: string; body: string; sms: string }>> = {
  leak: {
    en: { subject: '[{{severity}}] Suspected leak near {{device}}', body: 'A suspected leak was detected near {{device}} at {{location}} on {{time}}.\nSeverity: {{severity}}.\nReview it here: {{link}}', sms: 'LeakDoc: suspected leak near {{device}} ({{location}}), {{time}}. {{link}}' },
    'zh-CN': { subject: '[{{severity}}] {{device}} 附近疑似漏点', body: '{{time}}，在 {{location}} 的 {{device}} 附近检测到疑似漏点。\n级别：{{severity}}。\n查看详情：{{link}}', sms: '【LeakDoc】{{device}}（{{location}}）附近疑似漏点，{{time}}。{{link}}' },
    'zh-TW': { subject: '[{{severity}}] {{device}} 附近疑似漏點', body: '{{time}}，在 {{location}} 的 {{device}} 附近偵測到疑似漏點。\n等級：{{severity}}。\n查看詳情：{{link}}', sms: '【LeakDoc】{{device}}（{{location}}）附近疑似漏點，{{time}}。{{link}}' },
  },
  alarm: {
    en: { subject: '[{{severity}}] Alarm on {{device}}', body: '{{device}} raised a {{severity}} alarm at {{location}} on {{time}}.\nOpen the alarm: {{link}}', sms: 'LeakDoc {{severity}} alarm: {{device}}, {{location}}, {{time}}. {{link}}' },
    'zh-CN': { subject: '[{{severity}}] {{device}} 报警', body: '{{time}}，{{location}} 的 {{device}} 触发了{{severity}}报警。\n查看报警：{{link}}', sms: '【LeakDoc】{{severity}}报警：{{device}}，{{location}}，{{time}}。{{link}}' },
    'zh-TW': { subject: '[{{severity}}] {{device}} 警報', body: '{{time}}，{{location}} 的 {{device}} 觸發了{{severity}}警報。\n查看警報：{{link}}', sms: '【LeakDoc】{{severity}}警報：{{device}}，{{location}}，{{time}}。{{link}}' },
  },
  device_status: {
    en: { subject: '{{device}} status changed', body: '{{device}} at {{location}} changed status on {{time}}.\nSeverity: {{severity}}.\nDevice details: {{link}}', sms: 'LeakDoc: {{device}} changed status at {{time}}. {{link}}' },
    'zh-CN': { subject: '{{device}} 状态变化', body: '{{time}}，{{location}} 的 {{device}} 状态发生变化。\n级别：{{severity}}。\n设备详情：{{link}}', sms: '【LeakDoc】{{device}} 于 {{time}} 状态变化。{{link}}' },
    'zh-TW': { subject: '{{device}} 狀態變更', body: '{{time}}，{{location}} 的 {{device}} 狀態發生變更。\n等級：{{severity}}。\n裝置詳情：{{link}}', sms: '【LeakDoc】{{device}} 於 {{time}} 狀態變更。{{link}}' },
  },
  work_order: {
    en: { subject: 'Work order update for {{device}}', body: 'A work order for {{device}} at {{location}} needs attention as of {{time}}.\nPriority: {{severity}}.\nOpen the work order: {{link}}', sms: 'LeakDoc: work order for {{device}} needs attention. {{link}}' },
    'zh-CN': { subject: '{{device}} 的工单有更新', body: '截至 {{time}}，{{location}} 的 {{device}} 工单需要处理。\n优先级：{{severity}}。\n查看工单：{{link}}', sms: '【LeakDoc】{{device}} 的工单需要处理。{{link}}' },
    'zh-TW': { subject: '{{device}} 的工單有更新', body: '截至 {{time}}，{{location}} 的 {{device}} 工單需要處理。\n優先順序：{{severity}}。\n查看工單：{{link}}', sms: '【LeakDoc】{{device}} 的工單需要處理。{{link}}' },
  },
  battery: { en: { subject: 'Low battery on {{device}}', body: '{{device}} at {{location}} reported a low battery on {{time}}.\nDevice details: {{link}}', sms: 'LeakDoc: low battery on {{device}}. {{link}}' }, 'zh-CN': { subject: '{{device}} 电量低', body: '{{time}}，{{location}} 的 {{device}} 上报电量低。\n设备详情：{{link}}', sms: '【LeakDoc】{{device}} 电量低。{{link}}' }, 'zh-TW': { subject: '{{device}} 電量低', body: '{{time}}，{{location}} 的 {{device}} 回報電量過低。\n裝置詳情：{{link}}', sms: '【LeakDoc】{{device}} 電量過低。{{link}}' } },
  report: { en: { subject: 'Your report is ready', body: 'The scheduled report was generated on {{time}}.\nDownload it: {{link}}', sms: 'LeakDoc: your report is ready. {{link}}' }, 'zh-CN': { subject: '报表已生成', body: '定时报表已于 {{time}} 生成。\n下载：{{link}}', sms: '【LeakDoc】报表已生成。{{link}}' }, 'zh-TW': { subject: '報表已產生', body: '排程報表已於 {{time}} 產生。\n下載：{{link}}', sms: '【LeakDoc】報表已產生。{{link}}' } },
  system: { en: { subject: 'System notice', body: 'System notice from {{time}}: see {{link}}', sms: 'LeakDoc system notice. {{link}}' }, 'zh-CN': { subject: '系统通知', body: '{{time}} 的系统通知：{{link}}', sms: '【LeakDoc】系统通知。{{link}}' }, 'zh-TW': { subject: '系統通知', body: '{{time}} 的系統通知：{{link}}', sms: '【LeakDoc】系統通知。{{link}}' } },
}
const templates: NotificationTemplate[] = []
for (const ev of ['leak', 'alarm', 'device_status', 'work_order'] as const) {
  for (const channel of ['email', 'sms'] as const) {
    for (const locale of LOCALES) {
      const c = COPY[ev][locale]
      templates.push({ id: `tpl_${ev}_${channel}_${locale}`, eventType: ev, channel, locale, subject: channel === 'email' ? c.subject : null, body: channel === 'email' ? c.body : c.sms, updatedAt: iso(db.now - 30 * DAY) })
    }
  }
}

// ------------------------------------------------------------- deliveries
const deliveries: NotificationDelivery[] = (() => {
  const rng = createRng(77031)
  const out: NotificationDelivery[] = []
  const active = db.users.filter((u) => u.status === 'active')
  const errors: Record<NotificationChannelType, string[]> = {
    email: ['SMTP 550 mailbox unavailable', 'SMTP 421 service not available'],
    sms: ['Carrier rejected the number', 'Invalid destination number'],
    webhook: ['Webhook timeout after 10 s', 'Webhook returned HTTP 502'],
    push: ['Device token expired'],
  }
  const subjects: Record<string, string[]> = {
    rule_1: ['[Critical] Suspected leak near Main St valve', 'Suspected leak near Harbour Rd hydrant'],
    rule_2: ['[Critical] Alarm on Elm St logger', '[Critical] Alarm on Pump station 2'],
    rule_3: ['Offline for more than 24 hours: Ridge Ave logger'],
    rule_4: ['Low battery on Park Ln logger', 'Low battery on Mill St hydrophone'],
    rule_5: ['Work order WO-2026-0012 is overdue', 'Work order WO-2026-0031 is overdue'],
    rule_6: ['Weekly leak summary is ready'],
  }
  for (let i = 0; i < 80; i++) {
    const r = rng.pick(rules)
    const channel = rng.pick(r.channels)
    const user = rng.pick(active)
    const recipient = channel === 'email' ? (rng.chance(0.2) && r.recipients.emails.length ? r.recipients.emails[0] : user.email) : channel === 'sms' ? (user.phone ?? '+15550134') : channel === 'webhook' ? (r.recipients.webhookUrl ?? 'https://hooks.example.com/leakdoc') : `app:${user.name}`
    const failed = rng.chance(0.1)
    const pending = !failed && i < 2
    out.push({ id: `dlv_${String(i + 1).padStart(4, '0')}`, ruleId: r.id, ruleName: r.name, channel, recipient, subject: rng.pick(subjects[r.id]), status: failed ? 'failed' : pending ? 'pending' : 'sent', error: failed ? rng.pick(errors[channel]) : null, sentAt: iso(db.now - rng.int(5, 14 * 24 * 60) * 60_000) })
  }
  return out.sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1))
})()

const CHANNEL_NAME: Record<NotificationChannelType, string> = { email: 'Email', sms: 'SMS', webhook: 'Webhook', push: 'App push' }

export default [
  // ---- rules
  http.get(path('/notification-rules'), authed(() => ok({ items: rules }))),
  http.post(path('/notification-rules'), authed(async ({ request, user }) => {
    if (!hasPermission(user, 'notifications.write')) return forbidden()
    const body = (await request.json()) as NotificationRuleCreate
    if (!body.name?.trim()) return invalid('Name is required')
    const r: NotificationRule = { id: nextId('rule'), name: body.name.trim(), eventType: body.eventType, enabled: body.enabled ?? true, projectId: body.projectId ?? null, conditions: body.conditions, channels: body.channels, recipients: body.recipients, quietHours: body.quietHours ?? null, throttleMinutes: body.throttleMinutes ?? 30, createdAt: nowIso(), updatedAt: nowIso() }
    rules.unshift(r)
    audit(user, 'create', 'notification_rule', { id: r.id, label: r.name, projectId: r.projectId }, `Created notification rule "${r.name}"`)
    return created<NotificationRule>(r)
  })),
  http.patch(path('/notification-rules/:ruleId'), authed(async ({ request, user, params }) => {
    if (!hasPermission(user, 'notifications.write')) return forbidden()
    const r = rules.find((x) => x.id === params.ruleId)
    if (!r) return notFound('Notification rule')
    const body = (await request.json()) as NotificationRuleUpdate
    const changes: { field: string; before: unknown; after: unknown }[] = []
    for (const k of ['name', 'eventType', 'enabled', 'projectId', 'conditions', 'channels', 'recipients', 'quietHours', 'throttleMinutes'] as const) {
      if (body[k] !== undefined && JSON.stringify(body[k]) !== JSON.stringify(r[k])) {
        changes.push({ field: k, before: r[k], after: body[k] })
        ;(r as Record<string, unknown>)[k] = body[k]
      }
    }
    r.updatedAt = nowIso()
    const onlyToggle = changes.length === 1 && changes[0].field === 'enabled'
    audit(user, 'update', 'notification_rule', { id: r.id, label: r.name, projectId: r.projectId }, onlyToggle ? `${r.enabled ? 'Enabled' : 'Disabled'} notification rule "${r.name}"` : `Updated notification rule "${r.name}"`, changes as never)
    return ok<NotificationRule>(r)
  })),
  http.delete(path('/notification-rules/:ruleId'), authed(({ user, params }) => {
    if (!hasPermission(user, 'notifications.write')) return forbidden()
    const i = rules.findIndex((x) => x.id === params.ruleId)
    if (i < 0) return notFound('Notification rule')
    const [r] = rules.splice(i, 1)
    audit(user, 'delete', 'notification_rule', { id: r.id, label: r.name, projectId: r.projectId }, `Deleted notification rule "${r.name}"`)
    return noContent()
  })),

  // ---- channels
  http.get(path('/notification-channels'), authed(() => ok({ items: channels }))),
  http.put(path('/notification-channels/:type'), authed(async ({ request, user, params }) => {
    if (!hasPermission(user, 'notifications.write')) return forbidden()
    const c = channels.find((x) => x.type === params.type)
    if (!c) return notFound('Channel')
    const body = (await request.json()) as { enabled: boolean; config: Record<string, unknown> }
    c.enabled = body.enabled
    c.config = body.config
    audit(user, 'update', 'notification_channel', { id: c.type, label: CHANNEL_NAME[c.type] }, `Updated the ${CHANNEL_NAME[c.type]} channel`)
    return ok<NotificationChannel>(c)
  })),
  http.post(path('/notification-channels/:type/test'), authed(async ({ request, user, params }) => {
    if (!hasPermission(user, 'notifications.write')) return forbidden()
    const c = channels.find((x) => x.type === params.type)
    if (!c) return notFound('Channel')
    const body = (await request.json().catch(() => ({}))) as { target?: string }
    await delay(900)
    const target = body.target?.trim() || (c.type === 'email' ? user.email : c.type === 'sms' ? (user.phone ?? '+15550100') : c.type === 'webhook' ? String(c.config.url ?? '') : 'this device')
    const result: NotificationChannelTestResult = c.enabled ? { ok: true, message: `Test message sent to ${target}` } : { ok: false, message: `The ${CHANNEL_NAME[c.type]} channel is disabled. Enable it and try again.` }
    c.lastTestedAt = nowIso()
    c.lastTestOk = result.ok
    if (c.enabled) deliveries.unshift({ id: nextId('dlv'), ruleId: null, ruleName: null, channel: c.type, recipient: target, subject: 'Test message from LeakDoc', status: 'sent', error: null, sentAt: nowIso() })
    audit(user, 'command', 'notification_channel', { id: c.type, label: CHANNEL_NAME[c.type] }, `Sent a test message through the ${CHANNEL_NAME[c.type]} channel`)
    return ok<NotificationChannelTestResult>(result)
  })),

  // ---- templates
  http.get(path('/notification-templates'), authed(() => ok({ items: templates }))),
  http.put(path('/notification-templates/:templateId'), authed(async ({ request, user, params }) => {
    if (!hasPermission(user, 'notifications.write')) return forbidden()
    const tpl = templates.find((x) => x.id === params.templateId)
    if (!tpl) return notFound('Template')
    const body = (await request.json()) as NotificationTemplateUpdate
    if (!body.body?.trim()) return invalid('Body is required')
    if (body.subject !== undefined) tpl.subject = tpl.channel === 'email' ? body.subject : null
    tpl.body = body.body
    tpl.updatedAt = nowIso()
    audit(user, 'update', 'notification_template', { id: tpl.id, label: `${tpl.eventType} / ${tpl.channel} / ${tpl.locale}` }, `Updated the ${tpl.eventType} ${tpl.channel} template (${tpl.locale})`)
    return ok<NotificationTemplate>(tpl)
  })),

  // ---- delivery log
  http.get(path('/notification-deliveries'), authed(({ request }) => {
    const q = query(request)
    let items = deliveries
    const channel = q.get('channel')
    const status = q.get('status')
    if (channel) items = items.filter((d) => d.channel === channel)
    if (status) items = items.filter((d) => d.status === status)
    items = between(items, q, (d) => d.sentAt)
    items = search(items, q.get('q'), (d) => [d.recipient, d.subject, d.ruleName, d.error])
    return ok<NotificationDeliveryPage>(page(sorted(items, q.get('sort') ?? '-sentAt'), q))
  })),
]
