import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Input, Timeline } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { LeakPointEvent } from '@/api/types'
import { Async, EmptyState } from '@/components/States'
import { StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'

function EventBody({ e }: { e: LeakPointEvent }) {
  const { t } = useTranslation('leakPoints')
  const f = useFormat()
  return (
    <div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 500 }}>{t(`events.${e.type}`)}</span>
        {e.type === 'status_changed' && e.fromStatus && e.toStatus && (
          <span className="row" style={{ gap: 6 }}>
            <StatusBadge group="leakStatus" value={e.fromStatus} variant="plain" />
            <span aria-hidden="true">→</span>
            <StatusBadge group="leakStatus" value={e.toStatus} />
          </span>
        )}
      </div>
      {e.note && <div className="leak-event__note">{e.note}</div>}
      <div className="leak-event__meta">
        {e.actor?.name ?? t('events.system')}
        {' – '}
        {f.dateTime(e.occurredAt)}
      </div>
    </div>
  )
}

/** Activity history of one leak point, with a box to add a comment. */
export function LeakTimeline({ leakId }: { leakId: string }) {
  const { t } = useTranslation('leakPoints')
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('leak_points.write')
  const [text, setText] = useState('')
  const q = useQuery({ queryKey: ['leak-points', leakId, 'events'], queryFn: () => unwrap(api.GET('/leak-points/{leakPointId}/events', { params: { path: { leakPointId: leakId } } })) })
  const add = useMutation({
    mutationFn: (note: string) => unwrap(api.POST('/leak-points/{leakPointId}/events', { params: { path: { leakPointId: leakId } }, body: { note } })),
    onSuccess: () => {
      setText('')
      void qc.invalidateQueries({ queryKey: ['leak-points', leakId, 'events'] })
      void message.success(t('events.commentAdded'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })
  return (
    <div>
      <Async query={q} rows={4} compact>
        {(d) =>
          d.items.length === 0 ? (
            <EmptyState compact title={t('events.empty')} />
          ) : (
            <Timeline items={[...d.items].reverse().map((e) => ({ key: e.id, color: 'gray', content: <EventBody e={e} /> }))} />
          )
        }
      </Async>
      {canWrite && (
        <div className="leak-comment">
          <Input.TextArea rows={2} value={text} maxLength={500} placeholder={t('events.commentPlaceholder')} aria-label={t('events.commentPlaceholder')} onChange={(e) => setText(e.target.value)} />
          <Button type="primary" loading={add.isPending} disabled={!text.trim()} onClick={() => add.mutate(text.trim())}>
            {t('actions.addComment')}
          </Button>
        </div>
      )}
    </div>
  )
}
