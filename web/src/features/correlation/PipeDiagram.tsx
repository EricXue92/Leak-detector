import { useTranslation } from 'react-i18next'
import type { CorrelationDetail } from '@/api/types'
import { useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'

/**
 * The pipeline between the two sensors, cut into its segments in proportion to their length,
 * with the computed leak position marked on it.
 */
export function PipeDiagram({ c }: { c: CorrelationDetail }) {
  const { t } = useTranslation('correlation')
  const { label } = useEnum()
  const f = useFormat()
  const length = c.pipeSegments.reduce((s, x) => s + x.lengthM, 0)
  const pct = c.distanceFromAM !== null && length > 0 ? Math.min(100, Math.max(0, (c.distanceFromAM / length) * 100)) : null

  return (
    <div className="pipe-diagram">
      <div className="pipe-diagram__ends">
        <span className="pipe-diagram__end">
          <span className="pipe-diagram__node" />
          {t('diagram.sensorA')}
        </span>
        <span className="pipe-diagram__end">
          {t('diagram.sensorB')}
          <span className="pipe-diagram__node" />
        </span>
      </div>
      <div className="pipe-diagram__track" role="img" aria-label={t('diagram.aria', { a: c.deviceA.name, b: c.deviceB.name })}>
        {c.pipeSegments.map((s, i) => (
          <div key={i} className="pipe-diagram__seg" style={{ flexGrow: s.lengthM, flexBasis: 0 }} title={`${label('pipeMaterial', s.material)}, DN${s.diameterMm}, ${f.distance(s.lengthM)}`}>
            <span className="pipe-diagram__mat truncate">{label('pipeMaterial', s.material)}</span>
            <span className="pipe-diagram__dn">{t('diagram.dn', { mm: f.number(s.diameterMm, 0) })}</span>
          </div>
        ))}
        {pct !== null && (
          <span className="pipe-diagram__leak" style={{ left: `${pct}%` }} aria-label={t('diagram.leak')}>
            <span className="pipe-diagram__pin" />
          </span>
        )}
      </div>
      <div className="pipe-diagram__dims num">
        <span>{t('diagram.fromA', { distance: c.distanceFromAM === null ? '—' : f.distance(c.distanceFromAM) })}</span>
        <span>{t('diagram.length', { distance: f.distance(length) })}</span>
        <span>{t('diagram.fromB', { distance: c.distanceFromBM === null ? '—' : f.distance(c.distanceFromBM) })}</span>
      </div>
      <div className="muted num" style={{ fontSize: 12 }}>{t('diagram.velocity', { velocity: f.number(c.soundVelocityMps, 0) })}</div>
    </div>
  )
}
