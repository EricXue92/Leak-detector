import { Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/Layout'
import { PolicyTab } from './PolicyTab'
import { RolesTab } from './RolesTab'
import { SignInTab } from './SignInTab'
import { useUrlParams } from './shared'
import { UsersTab } from './UsersTab'
import './users.css'

const TABS = ['users', 'roles', 'signIn', 'policy'] as const
type TabKey = (typeof TABS)[number]

/** Users, roles, sign-in history and password policy. URL parameters: `tab`, and `id` (user drawer). */
export default function UsersPage() {
  const { t } = useTranslation('users')
  const { params, setParam } = useUrlParams()
  const raw = params.get('tab')
  const tab: TabKey = TABS.includes(raw as TabKey) ? (raw as TabKey) : 'users'

  return (
    <div className="page">
      <PageHeader title={t('title')} description={t('description')} />
      <Tabs
        activeKey={tab}
        onChange={(k) => setParam({ tab: k === 'users' ? null : k, id: null })}
        items={[
          { key: 'users', label: t('tabs.users'), children: <UsersTab /> },
          { key: 'roles', label: t('tabs.roles'), children: <RolesTab /> },
          { key: 'signIn', label: t('tabs.signIn'), children: <SignInTab /> },
          { key: 'policy', label: t('tabs.policy'), children: <PolicyTab /> },
        ]}
      />
    </div>
  )
}
