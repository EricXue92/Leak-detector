import { useQuery } from '@tanstack/react-query'
import { Button, Drawer } from 'antd'
import { useTranslation } from 'react-i18next'
import { api, unwrap } from '@/api/client'
import type { User } from '@/api/types'
import { DescList, TimeAgo, UserAvatar } from '@/components/Layout'
import { Async } from '@/components/States'
import { EnumTag, StatusBadge } from '@/components/StatusBadge'
import { useFormat } from '@/lib/format'
import { useCan, useSession } from '@/stores/session'
import { roleLabel } from './shared'
import { SignInResult } from './SignInTab'
import { useUserActions } from './UserActions'

function RecentSignIns({ userId }: { userId: string }) {
  const { t } = useTranslation('users')
  const f = useFormat()
  const q = useQuery({ queryKey: ['login-logs', 'user', userId], queryFn: () => unwrap(api.GET('/login-logs', { params: { query: { userId, pageSize: 8, sort: '-occurredAt' } } })) })
  return (
    <Async query={q} rows={3} compact>
      {(page) =>
        page.items.length === 0 ? (
          <span className="muted">{t('drawer.recentEmpty')}</span>
        ) : (
          <ul className="users-drawer__list">
            {page.items.map((l) => (
              <li key={l.id}>
                <SignInResult success={l.success} />
                <span className="grow muted truncate">{[l.failureReason, l.location, l.browser].filter(Boolean).join(' · ')}</span>
                <span className="faint num">{f.dateTime(l.occurredAt)}</span>
              </li>
            ))}
          </ul>
        )
      }
    </Async>
  )
}

/** Detail drawer for one user, opened by the `id` URL parameter. */
export function UserDrawer({ userId, onClose, onEdit }: { userId: string | null; onClose: () => void; onEdit: (u: User) => void }) {
  const { t } = useTranslation('users')
  const f = useFormat()
  const canWrite = useCan('users.write')
  const me = useSession((s) => s.user)
  const actions = useUserActions(onClose)
  const q = useQuery({ queryKey: ['users', userId], queryFn: () => unwrap(api.GET('/users/{userId}', { params: { path: { userId: userId! } } })), enabled: !!userId })
  const u = q.data
  const self = !!u && u.id === me?.id
  const projects = (me?.projects ?? []).filter((p) => u?.projectIds.includes(p.id))

  return (
    <Drawer
      open={!!userId}
      onClose={onClose}
      size={560}
      mask={false}
      destroyOnHidden
      title={u ? <span className="row" style={{ gap: 10 }}><UserAvatar name={u.name} size={28} />{self && <span className="enum-tag">{t('users.you')}</span>}<StatusBadge group="userStatus" value={u.status} /></span> : ' '}
    >
      {userId && (
        <Async query={q} rows={8}>
          {(user) => (
            <div className="stack" style={{ gap: 20 }}>
              {canWrite && (
                <div className="row row--wrap">
                  <Button onClick={() => onEdit(user)}>{t('actions.edit')}</Button>
                  <Button disabled={self} onClick={() => actions.toggle(user)}>{user.status === 'disabled' ? t('actions.enable') : t('actions.disable')}</Button>
                  <Button onClick={() => actions.reset(user)}>{t('users.resetPassword')}</Button>
                  <Button danger disabled={self} onClick={() => actions.remove(user)}>{t('actions.delete')}</Button>
                </div>
              )}
              <section className="stack">
                <h3 className="users-drawer__heading">{t('drawer.info')}</h3>
                <DescList
                  columns={2}
                  items={[
                    { label: t('labels.email'), value: user.email },
                    { label: t('labels.phone'), value: user.phone },
                    { label: t('labels.role'), value: roleLabel(user) ? <span className="enum-tag">{user.roleName}</span> : <EnumTag group="roleKey" value={user.role} /> },
                    { label: t('labels.organization'), value: user.organizationName },
                    { label: t('users.columns.mfa'), value: user.mfaEnabled ? t('users.mfaOn') : t('users.mfaOff') },
                    { label: t('users.columns.lastLogin'), value: <TimeAgo iso={user.lastLoginAt} /> },
                    { label: t('drawer.language'), value: t(`languages.${user.locale}`) },
                    { label: t('drawer.timezone'), value: user.timezone },
                    { label: t('drawer.created'), value: f.date(user.createdAt) },
                  ]}
                />
              </section>
              <section className="stack">
                <h3 className="users-drawer__heading">{t('drawer.projects')}</h3>
                {user.role === 'super_admin' ? (
                  <span className="muted">{t('drawer.allProjectsNote')}</span>
                ) : projects.length === 0 ? (
                  <span className="muted">{t('drawer.projectsEmpty')}</span>
                ) : (
                  <ul className="users-drawer__list">
                    {projects.map((p) => (
                      <li key={p.id}>{p.name}</li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="stack">
                <h3 className="users-drawer__heading">{t('drawer.recent')}</h3>
                <RecentSignIns userId={user.id} />
              </section>
            </div>
          )}
        </Async>
      )}
    </Drawer>
  )
}
