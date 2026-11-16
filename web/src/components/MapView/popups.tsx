import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, unwrap } from '@/api/client'
import { linkTo } from '@/app/nav'
import { TimeAgo } from '@/components/Layout'
import { Battery, LeakScore, Signal } from '@/components/Meters'
import { Async } from '@/components/States'
import { StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import './popups.css'

/** Frame for map popups: title row with a close button, then label/value rows and actions. */
export function PopupCard({ title, subtitle, badge, onClose, rows, actions }: { title: ReactNode; subtitle?: ReactNode; badge?: ReactNode; onClose?: () => void; rows: { label: ReactNode; value: ReactNode }[]; actions?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="popcard">
      <div className="popcard__head">
        <div className="grow">
          <div className="popcard__title">
            <span className="truncate">{title}</span>
            {badge}
          </div>
          {subtitle && <div className="popcard__sub truncate">{subtitle}</div>}
        </div>
        {onClose && <Button type="text" size="small" aria-label={t('actions.close')} icon={<X size={15} />} onClick={onClose} />}
      </div>
      <dl className="popcard__rows">
        {rows.map((r, i) => (
          <div key={i}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {actions && <div className="popcard__actions">{actions}</div>}
    </div>
  )
}

/** Popup for a sensor. `onOpen` replaces the default "View details" link (e.g. to open a drawer in place). */
export function DevicePopup({ deviceId, onClose, onOpen }: { deviceId: string; onClose?: () => void; onOpen?: (id: string) => void }) {
  const { t } = useTranslation()
  const { label } = useEnum()
  const q = useQuery({ queryKey: ['devices', deviceId], queryFn: () => unwrap(api.GET('/devices/{deviceId}', { params: { path: { deviceId } } })) })
  return (
    <div style={{ minWidth: 280 }}>
      <Async query={q} rows={3} compact>
        {(d) => (
          <PopupCard
            title={d.name}
            subtitle={`${label('deviceType', d.type)}, ${d.serialNumber}`}
            badge={<StatusBadge group="deviceStatus" value={d.status} />}
            onClose={onClose}
            rows={[
              { label: t('labels.address'), value: d.location.address ?? '—' },
              { label: t('labels.zone'), value: d.zoneName ?? '—' },
              { label: t('enums:telemetryMetric.leak_score'), value: <LeakScore value={d.leakScore} /> },
              { label: t('labels.signal'), value: <Signal dbm={d.network.signalDbm} /> },
              { label: t('labels.battery'), value: <Battery pct={d.batteryPct} /> },
              { label: t('labels.lastUpload'), value: <TimeAgo iso={d.lastUploadAt} /> },
            ]}
            actions={
              onOpen ? (
                <Button type="primary" size="small" onClick={() => onOpen(d.id)}>
                  {t('actions.viewDetails')}
                </Button>
              ) : (
                <Link to={linkTo.device(d.id)}>
                  <Button type="primary" size="small">{t('actions.viewDetails')}</Button>
                </Link>
              )
            }
          />
        )}
      </Async>
    </div>
  )
}

/** Popup for a leak point. */
export function LeakPopup({ leakPointId, onClose, onOpen }: { leakPointId: string; onClose?: () => void; onOpen?: (id: string) => void }) {
  const { t } = useTranslation()
  const { label } = useEnum()
  const f = useFormat()
  const q = useQuery({ queryKey: ['leak-points', leakPointId], queryFn: () => unwrap(api.GET('/leak-points/{leakPointId}', { params: { path: { leakPointId } } })) })
  return (
    <div style={{ minWidth: 280 }}>
      <Async query={q} rows={3} compact>
        {(l) => (
          <PopupCard
            title={l.code}
            subtitle={l.location.address}
            badge={<StatusBadge group="leakStatus" value={l.status} />}
            onClose={onClose}
            rows={[
              { label: t('popup.confidence'), value: f.percent(l.confidencePct) },
              { label: t('popup.pipe'), value: l.pipeMaterial ? `${label('pipeMaterial', l.pipeMaterial)} DN${l.pipeDiameterMm ?? '—'}` : '—' },
              { label: t('popup.between'), value: l.devices.map((d) => d.name).join(' – ') || '—' },
              { label: t('popup.detected'), value: <TimeAgo iso={l.detectedAt} /> },
            ]}
            actions={
              onOpen ? (
                <Button type="primary" size="small" onClick={() => onOpen(l.id)}>
                  {t('actions.viewDetails')}
                </Button>
              ) : (
                <Link to={linkTo.leakPoint(l.id)}>
                  <Button type="primary" size="small">{t('actions.viewDetails')}</Button>
                </Link>
              )
            }
          />
        )}
      </Async>
    </div>
  )
}
