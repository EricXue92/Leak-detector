import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Progress } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { Rocket, Upload as UploadIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Firmware, FirmwareRollout } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { Panel, TimeAgo, UserAvatar } from '@/components/Layout'
import { EnumTag, StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'
import { RolloutModal, UploadFirmwareModal } from './FirmwareModals'
import { useFirmwareList } from './hooks'

export function FirmwareTab() {
  const { t } = useTranslation('devices')
  const f = useFormat()
  const qc = useQueryClient()
  const canFirmware = useCan('devices.firmware')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [rolloutOpen, setRolloutOpen] = useState(false)
  const table = useTableState({ pageSize: 10, sort: '-createdAt' })

  const images = useFirmwareList()
  const rollouts = useQuery({
    queryKey: ['firmware-rollouts', table.params],
    queryFn: () => unwrap(api.GET('/firmware-rollouts', { params: { query: table.params } })),
    placeholderData: (prev) => prev,
    // Follow running rollouts: every command moves on its own schedule.
    refetchInterval: (q) => (q.state.data?.items.some((r) => r.status === 'in_progress') ? 3000 : false),
  })
  const running = rollouts.data?.items.some((r) => r.status === 'in_progress') ?? false
  const wasRunning = useRef(false)
  useEffect(() => {
    // Device counts per version and the device list change while a rollout runs.
    if (running || wasRunning.current) {
      void qc.invalidateQueries({ queryKey: ['firmware'] })
      void qc.invalidateQueries({ queryKey: ['devices'] })
      void qc.invalidateQueries({ queryKey: ['commands'] })
    }
    wasRunning.current = running
  }, [rollouts.data, running, qc])

  const imageColumns: ColumnsType<Firmware> = [
    { title: t('firmware.version'), dataIndex: 'version', render: (v: string) => <span className="dev-cell-name">{v}</span> },
    { title: t('firmware.deviceType'), dataIndex: 'deviceType', render: (v: string) => <EnumTag group="deviceType" value={v} /> },
    { title: t('firmware.size'), dataIndex: 'sizeBytes', render: (v: number) => f.bytes(v) },
    { title: t('firmware.uploadedBy'), dataIndex: ['uploadedBy', 'name'], render: (_, r) => <UserAvatar name={r.uploadedBy.name} /> },
    { title: t('firmware.uploadedAt'), dataIndex: 'uploadedAt', render: (v: string) => <TimeAgo iso={v} /> },
    { title: t('firmware.deviceCount'), dataIndex: 'deviceCount', align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('firmware.releaseNotes'), dataIndex: 'releaseNotes', render: (v: string | null) => <span className="muted">{v ?? '—'}</span> },
  ]
  const rolloutColumns: ColumnsType<FirmwareRollout> = [
    { title: t('firmware.version'), dataIndex: 'version', render: (v: string) => <span className="dev-cell-name">{v}</span> },
    { title: t('columns.status'), dataIndex: 'status', render: (v: string) => <StatusBadge group="rolloutStatus" value={v} /> },
    {
      title: t('rollout.progress'),
      render: (_, r) => (
        <Progress
          style={{ minWidth: 150 }}
          size="small"
          percent={r.total ? Math.round(((r.succeeded + r.failed) / r.total) * 100) : 0}
          success={{ percent: r.total ? Math.round((r.succeeded / r.total) * 100) : 0, strokeColor: 'var(--c-ok)' }}
          status={r.status === 'in_progress' ? 'active' : undefined}
          strokeColor="var(--c-alarm)"
        />
      ),
    },
    { title: t('rollout.succeeded'), dataIndex: 'succeeded', align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('rollout.failed'), dataIndex: 'failed', align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('rollout.pending'), dataIndex: 'pending', align: 'right', render: (v: number) => <span className="num">{f.number(v)}</span> },
    { title: t('columns.createdBy'), render: (_, r) => <UserAvatar name={r.createdBy.name} /> },
    { title: t('columns.created'), dataIndex: 'createdAt', sorter: true, render: (v: string) => <TimeAgo iso={v} /> },
  ]

  return (
    <div className="dev-firmware">
      <Panel
        flush
        title={t('firmware.versions')}
        extra={canFirmware && <Button icon={<UploadIcon size={15} />} onClick={() => setUploadOpen(true)}>{t('firmware.upload')}</Button>}
      >
        <DataTable<Firmware> rowKey="id" columns={imageColumns} query={images} emptyTitle={t('firmware.empty')} emptyHint={t('firmware.emptyHint')} />
      </Panel>
      <Panel
        flush
        title={t('rollout.heading')}
        extra={canFirmware && <Button type="primary" icon={<Rocket size={15} />} onClick={() => setRolloutOpen(true)}>{t('rollout.open')}</Button>}
      >
        <DataTable<FirmwareRollout> rowKey="id" columns={rolloutColumns} query={rollouts} table={table} emptyTitle={t('rollout.empty')} emptyHint={t('rollout.emptyHint')} />
      </Panel>
      <UploadFirmwareModal open={uploadOpen} onClose={() => setUploadOpen(false)} />
      <RolloutModal open={rolloutOpen} onClose={() => setRolloutOpen(false)} />
    </div>
  )
}
