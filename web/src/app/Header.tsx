import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AutoComplete, Badge, Button, Dropdown, Input, Popover, Select, Tooltip } from 'antd'
import { Bell, Check, ChevronDown, Languages, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, UserRound } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { api, unwrap } from '@/api/client'
import type { Notification, SearchResult as SearchResponse } from '@/api/types'
import { TimeAgo, UserAvatar } from '@/components/Layout'
import { EmptyState } from '@/components/States'
import { Glyph } from '@/components/StatusBadge'
import { config, LOCALE_LABELS, LOCALES } from '@/config'
import { useSession } from '@/stores/session'
import { useUi } from '@/stores/ui'
import { STATUS_META } from '@/theme/status'
import { linkTo } from './nav'

type SearchResult = SearchResponse['items'][number]

const ALL = '__all__'

/** Organization / project scope for the whole interface. */
function ProjectSwitcher() {
  const { t } = useTranslation()
  const user = useSession((s) => s.user)
  const projectId = useSession((s) => s.projectId)
  const setScope = useSession((s) => s.setScope)
  const options = useMemo(() => {
    if (!user) return []
    return [
      { value: ALL, label: t('labels.allProjects') },
      ...user.organizations.map((o) => ({
        label: o.name,
        options: user.projects.filter((p) => p.organizationId === o.id).map((p) => ({ value: p.id, label: p.name })),
      })),
    ]
  }, [user, t])
  return (
    <Select
      aria-label={t('nav:header.switchProject')}
      variant="filled"
      style={{ minWidth: 190 }}
      popupMatchSelectWidth={260}
      value={projectId ?? ALL}
      options={options}
      onChange={(v) => {
        const project = user?.projects.find((p) => p.id === v)
        setScope(project?.organizationId ?? null, project?.id ?? null)
      }}
    />
  )
}

const SEARCH_LINK: Record<SearchResult['type'], (id: string) => string> = {
  device: linkTo.device,
  leak_point: linkTo.leakPoint,
  work_order: linkTo.workOrder,
  alarm: linkTo.alarm,
  user: linkTo.user,
  pipe: linkTo.pipe,
  zone: linkTo.zone,
  asset: linkTo.asset,
}
const SEARCH_GROUP: Record<SearchResult['type'], string> = {
  device: 'nav:sensors',
  leak_point: 'nav:leakPoints',
  work_order: 'nav:workOrders',
  alarm: 'nav:alarms',
  user: 'nav:users',
  pipe: 'nav:network',
  zone: 'nav:network',
  asset: 'nav:network',
}

function GlobalSearch() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [term, setTerm] = useState('')
  const q = useQuery({
    queryKey: ['search', term],
    queryFn: () => unwrap(api.GET('/search', { params: { query: { q: term } } })),
    enabled: term.trim().length >= 2,
    staleTime: 30_000,
  })
  const options = useMemo(() => {
    const groups = new Map<string, SearchResult[]>()
    for (const r of q.data?.items ?? []) groups.set(SEARCH_GROUP[r.type], [...(groups.get(SEARCH_GROUP[r.type]) ?? []), r])
    return [...groups].map(([group, items]) => ({
      label: t(group),
      options: items.map((r) => ({
        value: `${r.type}:${r.id}`,
        label: (
          <div className="row row--between" style={{ gap: 12 }}>
            <span className="truncate">{r.title}</span>
            <span className="faint truncate" style={{ fontSize: 12, maxWidth: '55%' }}>{r.subtitle}</span>
          </div>
        ),
      })),
    }))
  }, [q.data, t])
  return (
    <AutoComplete
      className="hdr__search hdr__hide-sm"
      value={term}
      options={options}
      onSearch={setTerm}
      onSelect={(value: string) => {
        const [type, id] = value.split(':') as [SearchResult['type'], string]
        setTerm('')
        void navigate(SEARCH_LINK[type](id))
      }}
      notFoundContent={term.trim().length >= 2 && !q.isFetching ? t('nav:header.searchEmpty') : null}
      popupMatchSelectWidth={420}
    >
      <Input variant="filled" allowClear prefix={<Search size={15} color="var(--c-text-tertiary)" />} placeholder={t('nav:header.searchPlaceholder')} aria-label={t('actions.search')} />
    </AutoComplete>
  )
}

function notificationLink(n: Notification): string {
  if (n.workOrderId) return linkTo.workOrder(n.workOrderId)
  if (n.leakPointId) return linkTo.leakPoint(n.leakPointId)
  if (n.alarmId) return linkTo.alarm(n.alarmId)
  if (n.device) return linkTo.device(n.device.id)
  return '/notifications'
}

function NotificationBell() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const unread = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => unwrap(api.GET('/notifications', { params: { query: { read: false, pageSize: 8 } } })),
    refetchInterval: 60_000,
  })
  const refresh = () => void qc.invalidateQueries({ queryKey: ['notifications'] })
  const readOne = useMutation({ mutationFn: (id: string) => unwrap(api.POST('/notifications/{notificationId}/read', { params: { path: { notificationId: id } } })), onSuccess: refresh })
  const readAll = useMutation({ mutationFn: () => unwrap(api.POST('/notifications/read-all')), onSuccess: refresh })
  const items = unread.data?.items ?? []
  const count = unread.data?.total ?? 0

  const content = (
    <div className="bell">
      <div className="bell__head">
        <span>{t('nav:header.notifications')}</span>
        {count > 0 && (
          <Button type="link" size="small" icon={<Check size={14} />} onClick={() => readAll.mutate()} loading={readAll.isPending}>
            {t('nav:header.markAllRead')}
          </Button>
        )}
      </div>
      {items.length === 0 ? (
        <EmptyState compact title={t('nav:header.noNotifications')} />
      ) : (
        <ul className="bell__list">
          {items.map((n) => {
            const meta = STATUS_META.alarmSeverity[n.severity]
            return (
              <li key={n.id}>
                <button
                  type="button"
                  className="bell__item"
                  onClick={() => {
                    readOne.mutate(n.id)
                    setOpen(false)
                    void navigate(notificationLink(n))
                  }}
                >
                  <span style={{ paddingTop: 2 }}>
                    <Glyph shape={meta.glyph} tone={meta.tone} size={14} />
                  </span>
                  <span>
                    <div className="bell__title">{n.title}</div>
                    <div className="bell__meta">
                      <TimeAgo iso={n.createdAt} />
                    </div>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="bell__foot">
        <Link to="/notifications" onClick={() => setOpen(false)}>
          {t('nav:header.viewAllNotifications')}
        </Link>
      </div>
    </div>
  )

  return (
    <Popover content={content} trigger="click" placement="bottomRight" open={open} onOpenChange={setOpen} arrow={false}>
      <Button className="hdr__icon" type="text" aria-label={`${t('nav:header.notifications')} (${count})`} icon={<Badge count={count} size="small" offset={[4, 2]} color="var(--c-alarm)"><Bell size={18} /></Badge>} />
    </Popover>
  )
}

export function Header() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const ui = useUi()
  const user = useSession((s) => s.user)
  const signOut = useSession((s) => s.signOut)

  const logout = () => {
    void api.POST('/auth/logout')
    signOut()
    qc.clear()
    void navigate('/login')
  }

  return (
    <header className="hdr">
      <Tooltip title={ui.siderCollapsed ? t('nav:header.expand') : t('nav:header.collapse')}>
        <Button className="hdr__icon" type="text" aria-label={ui.siderCollapsed ? t('nav:header.expand') : t('nav:header.collapse')} icon={ui.siderCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />} onClick={() => ui.setSiderCollapsed(!ui.siderCollapsed)} />
      </Tooltip>
      <ProjectSwitcher />
      <GlobalSearch />
      <span className="hdr__spacer" />
      {config.apiMock && (
        <Tooltip title={t('nav:header.mockHint')}>
          <span className="hdr__demo hdr__hide-sm">{t('nav:header.mockBadge')}</span>
        </Tooltip>
      )}
      <div className="hdr__tools">
        <Dropdown
          trigger={['click']}
          menu={{
            selectedKeys: [ui.locale],
            items: LOCALES.map((l) => ({ key: l, label: LOCALE_LABELS[l] })),
            onClick: ({ key }) => ui.setLocale(key as (typeof LOCALES)[number]),
          }}
        >
          <Button className="hdr__icon" type="text" aria-label={t('nav:header.language')} icon={<Languages size={18} />}>
            <span className="hdr__hide-sm">{LOCALE_LABELS[ui.locale]}</span>
          </Button>
        </Dropdown>
        <Tooltip title={ui.theme === 'light' ? t('nav:header.themeDark') : t('nav:header.themeLight')}>
          <Button className="hdr__icon" type="text" aria-label={ui.theme === 'light' ? t('nav:header.themeDark') : t('nav:header.themeLight')} icon={ui.theme === 'light' ? <Moon size={18} /> : <Sun size={18} />} onClick={ui.toggleTheme} />
        </Tooltip>
        <NotificationBell />
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          menu={{
            items: [
              { key: 'who', disabled: true, label: <div style={{ lineHeight: 1.35 }}><div style={{ color: 'var(--c-text)', fontWeight: 600 }}>{user?.name}</div><div style={{ fontSize: 12 }}>{user?.email}</div></div> },
              { type: 'divider' },
              { key: 'profile', icon: <UserRound size={15} />, label: t('nav:header.profile'), onClick: () => void navigate('/profile') },
              { key: 'out', icon: <LogOut size={15} />, label: t('nav:header.signOut'), onClick: logout },
            ],
          }}
        >
          <button type="button" className="hdr__user" aria-label={user?.name}>
            <UserAvatar name={user?.name} size={26} showName={false} />
            <span className="hdr__hide-sm truncate" style={{ maxWidth: 140 }}>{user?.name}</span>
            <ChevronDown size={14} color="var(--c-text-tertiary)" />
          </button>
        </Dropdown>
      </div>
    </header>
  )
}
