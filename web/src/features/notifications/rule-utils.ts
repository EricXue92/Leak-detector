import type { TFunction } from 'i18next'
import type { NotificationChannelType, NotificationEventType, NotificationRule, NotificationRuleConditions } from '@/api/types'

export const CHANNEL_TYPES: NotificationChannelType[] = ['email', 'sms', 'webhook', 'push']

/** Conditions that apply to each event type. */
export const CONDITION_FIELDS: Record<NotificationEventType, (keyof NotificationRuleConditions)[]> = {
  leak: ['minSeverity', 'alarmTypes'],
  alarm: ['minSeverity', 'alarmTypes'],
  device_status: ['offlineMinutes'],
  battery: ['batteryBelowPct'],
  work_order: [],
  report: [],
  system: [],
}

/** One readable sentence for the rule's conditions: "Severity at least Warning and Offline for more than 1,440 min". */
export function conditionSummary(rule: NotificationRule, t: TFunction, label: (group: string, value: string) => string, number: (n: number) => string): string {
  const c = rule.conditions
  const parts: string[] = []
  if (c.minSeverity) parts.push(t('rules.cond.minSeverity', { severity: label('alarmSeverity', c.minSeverity).toLowerCase() }))
  if (c.alarmTypes.length) parts.push(t('rules.cond.alarmTypes', { types: c.alarmTypes.map((x) => label('alarmType', x)).join(', ') }))
  if (c.offlineMinutes != null) parts.push(t('rules.cond.offline', { minutes: number(c.offlineMinutes) }))
  if (c.batteryBelowPct != null) parts.push(t('rules.cond.battery', { pct: number(c.batteryBelowPct) }))
  return parts.length ? parts.join(t('rules.cond.join')) : t('rules.anyEvent', { event: label('notificationEventType', rule.eventType).toLowerCase() })
}
