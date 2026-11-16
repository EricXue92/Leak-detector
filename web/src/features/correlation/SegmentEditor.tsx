import { Button, InputNumber, Select } from 'antd'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ENUM_VALUES, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { emptyRow, newKey, useMaterials, type SegRow } from './data'

interface Props {
  rows: SegRow[]
  onChange: (rows: SegRow[]) => void
  disabled?: boolean
}

/** Editable list of pipe segments between the two sensors, with a running total. */
export function SegmentEditor({ rows, onChange, disabled }: Props) {
  const { t } = useTranslation('correlation')
  const { options } = useEnum()
  const f = useFormat()
  const { velocity } = useMaterials()
  const total = rows.reduce((s, r) => s + (r.lengthM || 0), 0)

  const set = (key: string, patch: Partial<SegRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const add = () => onChange([...rows, { ...emptyRow(velocity('ductile_iron')), key: newKey() }])

  return (
    <div className="seg-editor">
      <div className="seg-editor__head" aria-hidden>
        <span>{t('segments.material')}</span>
        <span>{t('segments.diameter')}</span>
        <span>{t('segments.length')}</span>
        <span>{t('segments.velocity')}</span>
        <span />
      </div>
      {rows.map((r, i) => (
        <div className="seg-editor__row" key={r.key}>
          <Select
            size="small"
            disabled={disabled}
            value={r.material}
            options={options('pipeMaterial', ENUM_VALUES.pipeMaterial)}
            aria-label={`${t('segments.material')} ${i + 1}`}
            onChange={(material) => set(r.key, { material, velocityMps: velocity(material) ?? r.velocityMps })}
          />
          <InputNumber size="small" disabled={disabled} min={1} max={2000} value={r.diameterMm} suffix="mm" aria-label={`${t('segments.diameter')} ${i + 1}`} onChange={(v) => set(r.key, { diameterMm: v ?? 0 })} />
          <InputNumber size="small" disabled={disabled} min={0.1} max={5000} step={1} value={r.lengthM} suffix="m" aria-label={`${t('segments.length')} ${i + 1}`} onChange={(v) => set(r.key, { lengthM: v ?? 0 })} />
          <InputNumber size="small" disabled={disabled} min={100} max={2000} step={10} value={r.velocityMps} suffix="m/s" aria-label={`${t('segments.velocity')} ${i + 1}`} onChange={(v) => set(r.key, { velocityMps: v ?? 0 })} />
          <Button size="small" type="text" danger disabled={disabled || rows.length <= 1} aria-label={t('segments.remove')} icon={<Trash2 size={14} />} onClick={() => onChange(rows.filter((x) => x.key !== r.key))} />
        </div>
      ))}
      <div className="row row--between" style={{ marginTop: 'var(--s-2)' }}>
        <Button size="small" icon={<Plus size={14} />} disabled={disabled} onClick={add}>
          {t('segments.add')}
        </Button>
        <span className="muted num">{t('segments.total', { length: f.number(total, 1) })}</span>
      </div>
    </div>
  )
}
