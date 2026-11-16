import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Input, Segmented, Select } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { Locale, NotificationChannelType, NotificationEventType, NotificationTemplate } from '@/api/types'
import { Panel } from '@/components/Layout'
import { Async, EmptyState } from '@/components/States'
import { useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan } from '@/stores/session'

const VARIABLES = ['device', 'location', 'severity', 'time', 'link'] as const
const EVENTS: NotificationEventType[] = ['leak', 'alarm', 'device_status', 'work_order']
const CHANNELS: NotificationChannelType[] = ['email', 'sms']
const LOCALES: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
]

function Editor({ tpl }: { tpl: NotificationTemplate }) {
  const { t } = useTranslation('notifications')
  const f = useFormat()
  const { message } = App.useApp()
  const qc = useQueryClient()
  const canWrite = useCan('notifications.write')
  const [subject, setSubject] = useState(tpl.subject ?? '')
  const [body, setBody] = useState(tpl.body)
  const bodyRef = useRef<TextAreaRef>(null)
  const subjectRef = useRef<{ input: HTMLInputElement | null } | null>(null)
  const focused = useRef<'subject' | 'body'>('body')
  const isSms = tpl.channel === 'sms'
  const dirty = body !== tpl.body || (!isSms && subject !== (tpl.subject ?? ''))

  const save = useMutation({
    mutationFn: () => unwrap(api.PUT('/notification-templates/{templateId}', { params: { path: { templateId: tpl.id } }, body: isSms ? { body } : { subject, body } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notification-templates'] })
      void message.success(t('templates.saved'))
    },
    onError: () => void message.error(t('messages.actionFailed')),
  })

  /** Insert a variable at the caret of the field that was last focused, or at the end. */
  const insert = (name: string) => {
    const token = `{{${name}}}`
    const useSubject = !isSms && focused.current === 'subject'
    const el = useSubject ? subjectRef.current?.input : bodyRef.current?.resizableTextArea?.textArea
    const value = useSubject ? subject : body
    const set = useSubject ? setSubject : setBody
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    set(value.slice(0, start) + token + value.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (VARIABLES.includes(k as (typeof VARIABLES)[number]) ? t(`templates.sample.${k}`) : m))

  return (
    <div className="stack">
      <Panel title={t('tabs.templates')} extra={<span className="faint">{t('templates.updated', { time: f.dateTime(tpl.updatedAt) })}</span>}>
        <div className="ntf-editor">
          <div className="stack" style={{ gap: 12 }}>
            {isSms ? (
              <span className="muted">{t('templates.noSubject')}</span>
            ) : (
              <label className="stack" style={{ gap: 4 }}>
                <span>{t('templates.subject')}</span>
                <Input ref={subjectRef as never} value={subject} disabled={!canWrite} onFocus={() => (focused.current = 'subject')} onChange={(e) => setSubject(e.target.value)} />
              </label>
            )}
            <label className="stack" style={{ gap: 4 }}>
              <span>{t('templates.body')}</span>
              <Input.TextArea ref={bodyRef} rows={9} value={body} disabled={!canWrite} onFocus={() => (focused.current = 'body')} onChange={(e) => setBody(e.target.value)} />
            </label>
            {isSms && <span className="faint">{t('templates.smsLength', { count: body.length })}</span>}
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <strong>{t('templates.variables')}</strong>
            <span className="faint">{t('templates.variablesHint')}</span>
            {VARIABLES.map((v) => (
              <button key={v} type="button" className="ntf-var" disabled={!canWrite} onClick={() => insert(v)}>
                <code>{`{{${v}}}`}</code>
                <span className="muted">{t(`templates.var.${v}`)}</span>
              </button>
            ))}
          </div>
        </div>
        {canWrite && (
          <div className="row" style={{ marginTop: 16 }}>
            <Button type="primary" loading={save.isPending} disabled={!dirty || !body.trim()} onClick={() => save.mutate()}>
              {t('actions.save')}
            </Button>
            <Button disabled={!dirty} onClick={() => { setSubject(tpl.subject ?? ''); setBody(tpl.body) }}>
              {t('templates.reset')}
            </Button>
          </div>
        )}
      </Panel>
      <Panel title={t('templates.preview')} extra={<span className="faint">{t('templates.previewHint')}</span>}>
        <div className="ntf-preview">
          {!isSms && subject && <div className="ntf-preview__subject">{fill(subject)}</div>}
          {fill(body)}
        </div>
      </Panel>
    </div>
  )
}

export function TemplatesTab() {
  const { t } = useTranslation('notifications')
  const { options } = useEnum()
  const [event, setEvent] = useState<NotificationEventType>('leak')
  const [channel, setChannel] = useState<NotificationChannelType>('email')
  const [locale, setLocale] = useState<Locale>('en')
  const q = useQuery({ queryKey: ['notification-templates'], queryFn: () => unwrap(api.GET('/notification-templates')) })

  return (
    <div className="ntf-templates">
      <Panel>
        <div className="stack">
          <label className="stack" style={{ gap: 4 }}>
            <span>{t('templates.event')}</span>
            <Select value={event} onChange={setEvent} options={options('notificationEventType', EVENTS)} />
          </label>
          <div className="stack" style={{ gap: 4 }}>
            <span>{t('templates.channel')}</span>
            <Segmented block value={channel} onChange={(v) => setChannel(v as NotificationChannelType)} options={options('notificationChannelType', CHANNELS)} />
          </div>
          <div className="stack" style={{ gap: 4 }}>
            <span>{t('templates.language')}</span>
            <Segmented block orientation="vertical" value={locale} onChange={(v) => setLocale(v as Locale)} options={LOCALES} />
          </div>
        </div>
      </Panel>
      <Async query={q} rows={8}>
        {(d) => {
          const tpl = d.items.find((x) => x.eventType === event && x.channel === channel && x.locale === locale)
          return tpl ? <Editor key={tpl.id} tpl={tpl} /> : <Panel><EmptyState compact title={t('templates.empty')} hint={t('templates.emptyHint')} /></Panel>
        }}
      </Async>
    </div>
  )
}
