import { useQuery } from '@tanstack/react-query'
import { Button, Dropdown, Input, Select } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { MoreHorizontal, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { RoleKey, User, UserStatus } from '@/api/types'
import { DataTable, useTableState } from '@/components/DataTable'
import { Panel, Stat, StatRow, TimeAgo, UserAvatar } from '@/components/Layout'
import { ENUM_VALUES, EnumTag, StatusBadge, useEnum } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan, useSession } from '@/stores/session'
import { roleLabel, useUrlParams } from './shared'
import { useUserActions } from './UserActions'
import { UserDrawer } from './UserDrawer'
import { UserForm } from './UserForm'

export function UsersTab() {
  const { t } = useTranslation('users')
  const { options } = useEnum()
  const f = useFormat()
  const canWrite = useCan('users.write')
  const me = useSession((s) => s.user)
  const { params, setParam } = useUrlParams()
  const table = useTableState({ pageSize: 20, sort: 'name' })
  const actions = useUserActions()

  const [roles, setRoles] = useState<RoleKey[]>([])
  const [statuses, setStatuses] = useState<UserStatus[]>([])
  const [organizationId, setOrganizationId] = useState<string>()
  const [term, setTerm] = useState('')
  const [form, setForm] = useState<{ user: User | null } | null>(null)
  const openId = params.get('id')

  const filters = { role: roles, status: statuses, organizationId, q: term || undefined }
  const filtered = roles.length > 0 || statuses.length > 0 || !!organizationId || !!term

  const stats = useQuery({ queryKey: ['users', 'stats'], queryFn: () => unwrap(api.GET('/users/stats')) })
  const roleList = useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/roles')) })
  const list = useQuery({
    queryKey: ['users', 'list', filters, table.params],
    queryFn: () => unwrap(api.GET('/users', { params: { query: { ...filters, ...table.params } } })),
    placeholderData: (prev) => prev,
  })

  const s = stats.data
  const num = (n: number | undefined) => (n == null ? '—' : f.number(n))

  const columns: ColumnsType<User> = [
    {
      title: t('users.columns.user'),
      dataIndex: 'name',
      sorter: true,
      defaultSortOrder: 'ascend',
      render: (_, u) => (
        <div className="users-cell">
          <UserAvatar name={u.name} size={28} />
          {u.id === me?.id && <span className="enum-tag">{t('users.you')}</span>}
          <div className="users-cell__sub truncate">{u.email}</div>
        </div>
      ),
    },
    { title: t('users.columns.role'), dataIndex: 'role', sorter: true, render: (_, u) => (roleLabel(u) ? <span className="enum-tag">{u.roleName}</span> : <EnumTag group="roleKey" value={u.role} />) },
    { title: t('users.columns.organization'), dataIndex: 'organizationName', sorter: true, render: (v: string | null) => v ?? <span className="faint">—</span> },
    { title: t('users.columns.projects'), key: 'projects', align: 'right', render: (_, u) => (u.role === 'super_admin' ? <span className="muted">{t('users.allProjects')}</span> : <span className="num">{u.projectIds.length}</span>) },
    { title: t('users.columns.status'), dataIndex: 'status', sorter: true, render: (_, u) => <StatusBadge group="userStatus" value={u.status} /> },
    { title: t('users.columns.mfa'), dataIndex: 'mfaEnabled', render: (v: boolean) => (v ? t('users.mfaOn') : <span className="muted">{t('users.mfaOff')}</span>) },
    { title: t('users.columns.lastLogin'), dataIndex: 'lastLoginAt', sorter: true, render: (v: string | null) => <TimeAgo iso={v} /> },
  ]
  if (canWrite) {
    columns.push({
      title: '',
      key: 'menu',
      width: 56,
      render: (_, u) => {
        const self = u.id === me?.id
        return (
          <span onClick={(e) => e.stopPropagation()}>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'edit', label: t('actions.edit') },
                  { key: 'toggle', label: u.status === 'disabled' ? t('actions.enable') : t('actions.disable'), disabled: self },
                  { key: 'reset', label: t('users.resetPassword') },
                  { type: 'divider' },
                  { key: 'delete', label: t('actions.delete'), danger: true, disabled: self },
                ],
                onClick: ({ key }) => {
                  if (key === 'edit') setForm({ user: u })
                  else if (key === 'toggle') actions.toggle(u)
                  else if (key === 'reset') actions.reset(u)
                  else if (key === 'delete') actions.remove(u)
                },
              }}
            >
              <Button type="text" size="small" aria-label={t('labels.actions')} icon={<MoreHorizontal size={16} />} />
            </Dropdown>
          </span>
        )
      },
    })
  }

  return (
    <div className="stack">
      <StatRow>
        <Stat label={t('users.stats.total')} value={num(s?.total)} />
        <Stat label={t('users.stats.active')} value={num(s?.active)} />
        <Stat label={t('users.stats.disabled')} value={num(s?.disabled)} />
        <Stat label={t('users.stats.invited')} value={num(s?.invited)} />
        <Stat label={t('users.stats.admins')} value={num(s?.admins)} />
      </StatRow>

      <div className="toolbar">
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 220 }} placeholder={t('users.filters.role')} aria-label={t('users.filters.role')} value={roles} loading={roleList.isPending} options={(roleList.data?.items ?? []).map((r) => ({ value: r.key, label: r.name }))} onChange={(v) => { table.resetPage(); setRoles(v) }} />
        <Select mode="multiple" allowClear maxTagCount="responsive" style={{ width: 190 }} placeholder={t('users.filters.status')} aria-label={t('users.filters.status')} value={statuses} options={options('userStatus', ENUM_VALUES.userStatus)} onChange={(v) => { table.resetPage(); setStatuses(v) }} />
        <Select allowClear style={{ width: 200 }} placeholder={t('users.filters.organization')} aria-label={t('users.filters.organization')} value={organizationId} options={(me?.organizations ?? []).map((o) => ({ value: o.id, label: o.name }))} onChange={(v) => { table.resetPage(); setOrganizationId(v) }} />
        <Input allowClear style={{ width: 260 }} prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('users.filters.search')} aria-label={t('users.filters.search')} value={term} onChange={(e) => { table.resetPage(); setTerm(e.target.value) }} />
        <span className="grow" />
        <span className="muted num">{t('users.count', { count: list.data?.total ?? 0, formatted: f.number(list.data?.total ?? 0) })}</span>
        {canWrite && (
          <Button type="primary" icon={<Plus size={15} />} onClick={() => setForm({ user: null })}>
            {t('users.add')}
          </Button>
        )}
      </div>

      <Panel flush>
        <DataTable<User>
          rowKey="id"
          columns={columns}
          query={list}
          table={table}
          filtered={filtered}
          emptyTitle={t('users.empty')}
          emptyHint={t('users.emptyHint')}
          onRowClick={(u) => setParam({ id: u.id })}
          rowClassName={(u) => (u.id === openId ? 'ant-table-row-selected' : '')}
        />
      </Panel>

      <UserDrawer userId={openId} onClose={() => setParam({ id: null })} onEdit={(u) => setForm({ user: u })} />
      {form && <UserForm open user={form.user} onClose={() => setForm(null)} />}
    </div>
  )
}
