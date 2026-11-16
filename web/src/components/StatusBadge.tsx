import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { glyphPath, statusMeta, type GlyphShape, type StatusGroup, type Tone } from '@/theme/status'
import './StatusBadge.css'

/** Status shape drawn in the tone's colour. Uses CSS variables, so it follows the theme. */
export function Glyph({ shape, tone, size = 14 }: { shape: GlyphShape; tone: Tone; size?: number }) {
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      // Static markup from theme/status.ts: inputs are a shape name and CSS variables, never user data.
      dangerouslySetInnerHTML={{ __html: glyphPath(shape, `var(--c-${tone})`, 'var(--c-surface)') }}
    />
  )
}

interface StatusBadgeProps {
  /** Key of STATUS_META and of the `enums` translations, e.g. "deviceStatus". */
  group: StatusGroup
  value: string
  /** `pill`: tinted background (default). `plain`: glyph and text only, for dense tables. */
  variant?: 'pill' | 'plain'
}

/**
 * The one way to show a status anywhere in the app:
 *   <StatusBadge group="deviceStatus" value={device.status} />
 */
export function StatusBadge({ group, value, variant = 'pill' }: StatusBadgeProps) {
  const { t } = useTranslation()
  const meta = statusMeta(group, value)
  return (
    <span className={`status status--${variant} status--${meta.tone}`}>
      <Glyph shape={meta.glyph} tone={meta.tone} size={variant === 'pill' ? 12 : 14} />
      {t(`enums:${group}.${value}`, { defaultValue: value })}
    </span>
  )
}

/** Neutral tag for values that are categories, not statuses (device type, pipe material…). */
export function EnumTag({ group, value }: { group: string; value: string | null | undefined }) {
  const { t } = useTranslation()
  if (!value) return <span className="faint">—</span>
  return <span className="enum-tag">{t(`enums:${group}.${value}`, { defaultValue: value })}</span>
}

/**
 * Labels and select options for enums:
 *   const { label, options } = useEnum()
 *   label('deviceType', d.type)
 *   <Select options={options('deviceStatus', ['normal', 'sleep', 'offline', 'alarm'])} />
 */
export function useEnum() {
  const { t } = useTranslation()
  const label = useCallback((group: string, value: string | null | undefined) => (value ? t(`enums:${group}.${value}`, { defaultValue: value }) : '—'), [t])
  const options = useCallback(<V extends string>(group: string, values: readonly V[]) => values.map((value) => ({ value, label: label(group, value) })), [label])
  return { label, options }
}

/** Values of each enum, in display order, for filters and forms. */
export const ENUM_VALUES = {
  deviceStatus: ['normal', 'sleep', 'offline', 'alarm'],
  deviceType: ['noise_logger', 'correlating_logger', 'hydrophone', 'pressure_logger'],
  deviceLifecycle: ['in_stock', 'active', 'maintenance', 'retired'],
  networkType: ['nb_iot', 'lte_m', 'lte_4g', 'lorawan'],
  installationPoint: ['valve', 'hydrant', 'pipe', 'meter'],
  leakStatus: ['suspected', 'confirmed', 'repaired', 'dismissed'],
  leakSource: ['correlation', 'alarm', 'manual'],
  alarmSeverity: ['critical', 'warning', 'info'],
  alarmStatus: ['open', 'acknowledged', 'resolved'],
  alarmType: ['leak_suspected', 'noise_threshold', 'device_offline', 'battery_low', 'signal_weak', 'tamper', 'config_changed'],
  workOrderStatus: ['open', 'assigned', 'in_progress', 'completed', 'verified', 'cancelled'],
  workOrderType: ['inspection', 'repair', 'verification', 'device_maintenance'],
  workOrderPriority: ['low', 'medium', 'high', 'urgent'],
  commandType: ['reboot', 'sync_time', 'request_upload', 'start_recording', 'set_config', 'wake', 'sleep', 'firmware_update', 'ping'],
  commandStatus: ['queued', 'sent', 'delivered', 'executed', 'failed', 'timeout', 'cancelled'],
  uplinkKind: ['telemetry', 'heartbeat', 'alarm', 'recording', 'command_ack', 'config_report'],
  telemetryMetric: ['noise_level_db', 'leak_score', 'battery_pct', 'signal_dbm', 'temperature_c'],
  pipeMaterial: ['pvc', 'pe', 'ductile_iron', 'cast_iron', 'steel', 'asbestos_cement', 'copper', 'concrete'],
  zoneType: ['dma', 'pressure_zone', 'supply_zone'],
  pipeStatus: ['in_service', 'abandoned', 'planned'],
  assetType: ['valve', 'hydrant', 'meter', 'pump_station', 'reservoir', 'fitting'],
  assetStatus: ['in_service', 'out_of_service'],
  userStatus: ['active', 'disabled', 'invited'],
  roleKey: ['super_admin', 'org_admin', 'operator', 'technician', 'viewer'],
  notificationChannelType: ['email', 'sms', 'webhook', 'push'],
  notificationEventType: ['leak', 'alarm', 'device_status', 'battery', 'work_order', 'report', 'system'],
  reportType: ['leak_summary', 'device_health', 'work_order_summary', 'alarm_summary'],
  reportFormat: ['pdf', 'xlsx', 'csv'],
  reportFrequency: ['daily', 'weekly', 'monthly'],
  auditAction: ['create', 'update', 'delete', 'login', 'logout', 'command', 'export', 'transition', 'acknowledge'],
} as const
