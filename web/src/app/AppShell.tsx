import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge, Grid, Layout, Menu, type MenuProps } from 'antd'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet, useLocation } from 'react-router'
import { api, unwrap } from '@/api/client'
import { connectRealtime } from '@/api/realtime'
import { useSession } from '@/stores/session'
import { useUi } from '@/stores/ui'
import { Header } from './Header'
import { Logo } from './Logo'
import { NAV, NAV_ITEMS } from './nav'
import './AppShell.css'

/** Frame around every signed-in page: side navigation, top bar, content area. */
export function AppShell() {
  const { t } = useTranslation('nav')
  const location = useLocation()
  const queryClient = useQueryClient()
  const collapsed = useUi((s) => s.siderCollapsed)
  const setCollapsed = useUi((s) => s.setSiderCollapsed)
  const permissions = useSession((s) => s.user?.permissions ?? [])
  const projectId = useSession((s) => s.projectId)
  const setUser = useSession((s) => s.setUser)
  const screens = Grid.useBreakpoint()

  // Keep the stored user (permissions, projects) in sync with the server.
  const me = useQuery({ queryKey: ['me'], queryFn: () => unwrap(api.GET('/me')), staleTime: 60_000 })
  useEffect(() => {
    if (me.data) setUser(me.data)
  }, [me.data, setUser])

  useEffect(() => connectRealtime(queryClient), [queryClient])

  // Everything on screen is scoped to the chosen project: refetch when it changes.
  // Requests still in flight were sent for the previous project. Invalidating alone does not
  // restart a query that has no data yet, so its stale answer would stay on screen: cancel first.
  const scopedTo = useRef(projectId)
  useEffect(() => {
    if (scopedTo.current === projectId) return
    scopedTo.current = projectId
    void queryClient.cancelQueries().then(() => queryClient.invalidateQueries())
  }, [projectId, queryClient])

  // Narrow screens start with the menu collapsed.
  useEffect(() => {
    if (screens.lg === false) setCollapsed(true)
  }, [screens.lg, setCollapsed])

  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => unwrap(api.GET('/dashboard/summary')), staleTime: 15_000 })
  const openAlarms = summary.data?.alarms.open ?? 0

  const items = useMemo<MenuProps['items']>(() => {
    const allowed = (perm: string) => permissions.includes('*') || permissions.includes(perm)
    const out: NonNullable<MenuProps['items']> = []
    for (const group of NAV) {
      const children = group.items.filter((i) => allowed(i.permission)).map((i) => ({
        key: i.path,
        icon: <i.icon size={17} strokeWidth={1.8} />,
        label: (
          <Link to={i.path} className="shell__link">
            <span>{t(i.label)}</span>
            {i.path === '/alarms' && openAlarms > 0 && !collapsed && <Badge count={openAlarms} size="small" color="var(--c-alarm)" />}
          </Link>
        ),
        title: t(i.label),
      }))
      if (!children.length) continue
      if (group.label) out.push({ type: 'group', key: group.label, label: collapsed ? null : t(`groups.${group.label}`), children })
      else out.push(...children)
    }
    return out
  }, [permissions, t, openAlarms, collapsed])

  const selected = NAV_ITEMS.filter((i) => (i.path === '/' ? location.pathname === '/' : location.pathname.startsWith(i.path))).map((i) => i.path)

  return (
    <Layout className="shell" hasSider>
      <Layout.Sider className="shell__sider" width={228} collapsedWidth={60} collapsed={collapsed} theme="light" trigger={null}>
        <Link to="/" className="shell__brand" aria-label="LeakDoc">
          <Logo size={26} />
          {!collapsed && <span className="shell__brand-name">LeakDoc</span>}
        </Link>
        <nav className="shell__nav" aria-label="Main">
          <Menu mode="inline" inlineCollapsed={collapsed} selectedKeys={selected} items={items} />
        </nav>
      </Layout.Sider>
      <Layout className="shell__main">
        <Header />
        <Layout.Content className="shell__content">
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
