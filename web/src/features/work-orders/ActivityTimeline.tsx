import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Input, Segmented, Timeline, Upload, type UploadFile } from 'antd'
import { Paperclip } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Attachment, WorkOrder, WorkOrderActivity } from '@/api/types'
import { TimeAgo } from '@/components/Layout'
import { Async } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { useCan, useSession } from '@/stores/session'

function Files({ items }: { items: Attachment[] }) {
  if (!items.length) return null
  return (
    <div className="wo-files">
      {items.map((a) =>
        a.contentType.startsWith('image/') ? (
          <a key={a.id} href={a.url} target="_blank" rel="noreferrer" title={a.name}>
            <img className="wo-thumb" src={a.url} alt={a.name} />
          </a>
        ) : (
          <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="wo-file">
            <Paperclip size={13} />
            <span className="truncate">{a.name}</span>
          </a>
        ),
      )}
    </div>
  )
}

function Entry({ a }: { a: WorkOrderActivity }) {
  const { t } = useTranslation('workOrders')
  const name = a.actor?.name ?? t('activity.system')
  const head = (text: string) => (
    <div className="row" style={{ flexWrap: 'wrap', gap: '2px 8px' }}>
      <span className="wo-act__text">{text}</span>
      <span className="faint wo-act__time"><TimeAgo iso={a.occurredAt} /></span>
    </div>
  )
  switch (a.type) {
    case 'created':
      return head(t('activity.created', { name }))
    case 'assigned':
      return (
        <>
          {head(t('activity.assigned', { name }))}
          {a.note && <div className="muted">{t('activity.assignedTo', { assignee: a.note.replace(/^Assigned to /, '').replace(/\.$/, '') })}</div>}
        </>
      )
    case 'status_changed':
      return (
        <>
          {head(t('activity.statusChanged', { name }))}
          <div className="row" style={{ marginTop: 4 }}>
            {a.fromStatus && <StatusBadge group="workOrderStatus" value={a.fromStatus} variant="plain" />}
            <span className="faint">{t('activity.arrow')}</span>
            {a.toStatus && <StatusBadge group="workOrderStatus" value={a.toStatus} variant="plain" />}
          </div>
          {a.note && <div className="wo-act__note">{a.note}</div>}
        </>
      )
    case 'field_report':
      return (
        <div className="wo-report">
          {head(t('activity.fieldReport', { name }))}
          <div className="wo-act__note">{a.note}</div>
          <Files items={a.attachments} />
        </div>
      )
    case 'attachment_added':
      return (
        <>
          {head(t('activity.attachmentAdded', { name }))}
          <Files items={a.attachments} />
        </>
      )
    default:
      return (
        <>
          {head(t('activity.commented', { name }))}
          <div className="wo-act__note">{a.note}</div>
          <Files items={a.attachments} />
        </>
      )
  }
}

async function upload(file: File): Promise<Attachment> {
  const fd = new FormData()
  fd.append('file', file)
  return unwrap(api.POST('/attachments', { body: { file: '' }, bodySerializer: () => fd }))
}

function Composer({ wo }: { wo: WorkOrder }) {
  const { t } = useTranslation('workOrders')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const userId = useSession((s) => s.user?.id)
  const canExecute = useCan('work_orders.execute')
  const canReport = canExecute || wo.assignee?.id === userId
  const [kind, setKind] = useState<'comment' | 'field_report'>('comment')
  const [note, setNote] = useState('')
  const [files, setFiles] = useState<UploadFile<Attachment>[]>([])

  const send = useMutation({
    mutationFn: () => unwrap(api.POST('/work-orders/{workOrderId}/activities', { params: { path: { workOrderId: wo.id } }, body: { type: kind, note: note.trim(), attachmentIds: kind === 'field_report' ? files.flatMap((f) => (f.response ? [f.response.id] : [])) : [] } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['work-orders'] })
      void message.success(t(kind === 'comment' ? 'activity.commentAdded' : 'activity.reportAdded'))
      setNote('')
      setFiles([])
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  const uploading = files.some((f) => f.status === 'uploading')

  return (
    <div className="wo-composer">
      {canReport && <Segmented block value={kind} onChange={(v) => setKind(v as typeof kind)} options={[{ value: 'comment', label: t('activity.comment') }, { value: 'field_report', label: t('activity.fieldReportTab') }]} />}
      <Input.TextArea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(kind === 'comment' ? 'activity.commentPlaceholder' : 'activity.reportPlaceholder')} aria-label={t(kind === 'comment' ? 'activity.comment' : 'activity.fieldReportTab')} />
      {kind === 'field_report' && (
        <Upload<Attachment>
          listType="picture"
          multiple
          fileList={files}
          onChange={({ fileList }) => setFiles(fileList)}
          customRequest={({ file, onSuccess, onError }) => {
            upload(file as File).then((a) => onSuccess?.(a), (e: unknown) => { onError?.(e as Error); void message.error(t('activity.uploadFailed')) })
          }}
        >
          <Button icon={<Paperclip size={14} />}>{t('activity.addPhotos')}</Button>
        </Upload>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button type="primary" disabled={!note.trim() || uploading} loading={send.isPending} onClick={() => send.mutate()}>
          {t(kind === 'comment' ? 'activity.addComment' : 'activity.submitReport')}
        </Button>
      </div>
    </div>
  )
}

export function ActivityTimeline({ wo }: { wo: WorkOrder }) {
  const q = useQuery({ queryKey: ['work-orders', wo.id, 'activities'], queryFn: () => unwrap(api.GET('/work-orders/{workOrderId}/activities', { params: { path: { workOrderId: wo.id } } })) })
  return (
    <div>
      <Async query={q} rows={4} compact>
        {(d) => <Timeline className="wo-timeline" items={d.items.map((a) => ({ key: a.id, content: <Entry a={a} /> }))} />}
      </Async>
      <Composer wo={wo} />
    </div>
  )
}
