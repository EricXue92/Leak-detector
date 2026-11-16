import { Segmented, Tabs } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/Layout'
import { ChannelsTab } from './ChannelsTab'
import { DeliveryTab } from './DeliveryTab'
import { InboxTab } from './InboxTab'
import { RulesTab } from './RulesTab'
import { TemplatesTab } from './TemplatesTab'
import './notifications.css'

const TABS = ['inbox', 'rules', 'channels', 'templates', 'deliveries'] as const
type TabKey = (typeof TABS)[number]

/**
 * Notifications: the inbox plus the configuration behind it.
 * URL parameters: `tab` (which tab) and `id` (open a notification in the inbox drawer).
 */
export default function Notifications() {
  const { t } = useTranslation('notifications')
  const [params, setParams] = useSearchParams()
  const [days, setDays] = useState<7 | 30>(7)
  const raw = params.get('tab')
  const tab: TabKey = TABS.includes(raw as TabKey) ? (raw as TabKey) : 'inbox'

  const setTab = (key: string) => {
    const p = new URLSearchParams()
    if (key !== 'inbox') p.set('tab', key)
    setParams(p, { replace: true })
  }

  return (
    <div className="page">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={tab === 'inbox' && <Segmented value={days} onChange={(v) => setDays(v as 7 | 30)} options={[{ value: 7, label: t('inbox.range7') }, { value: 30, label: t('inbox.range30') }]} />}
      />
      <Tabs
        activeKey={tab}
        onChange={setTab}
        destroyOnHidden
        items={[
          { key: 'inbox', label: t('tabs.inbox'), children: <InboxTab days={days} /> },
          { key: 'rules', label: t('tabs.rules'), children: <RulesTab /> },
          { key: 'channels', label: t('tabs.channels'), children: <ChannelsTab /> },
          { key: 'templates', label: t('tabs.templates'), children: <TemplatesTab /> },
          { key: 'deliveries', label: t('tabs.deliveries'), children: <DeliveryTab /> },
        ]}
      />
    </div>
  )
}
