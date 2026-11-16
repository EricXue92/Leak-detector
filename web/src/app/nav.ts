import { Activity, Bell, BellRing, Building2, ChartColumn, ClipboardList, Cpu, Droplets, LayoutDashboard, Radio, ScrollText, Settings, Users, Waypoints, type LucideIcon } from 'lucide-react'

export interface NavItem {
  /** Route path and menu key. */
  path: string
  /** Key in the `nav` translations. */
  label: string
  icon: LucideIcon
  /** Permission needed to see the item and open the route. */
  permission: string
  /** Feature directory under src/features that default-exports the page. */
  feature: string
}
export interface NavGroup {
  /** Key in `nav.groups`; omitted for the ungrouped first item. */
  label?: string
  items: NavItem[]
}

/** The navigation tree. Routes are generated from it (see router.tsx). */
export const NAV: NavGroup[] = [
  { items: [{ path: '/', label: 'dashboard', icon: LayoutDashboard, permission: 'dashboard.read', feature: 'dashboard' }] },
  {
    label: 'monitor',
    items: [
      { path: '/sensors', label: 'sensors', icon: Radio, permission: 'devices.read', feature: 'sensors' },
      { path: '/correlation', label: 'correlation', icon: Activity, permission: 'correlations.read', feature: 'correlation' },
      { path: '/network', label: 'network', icon: Waypoints, permission: 'network.read', feature: 'network' },
    ],
  },
  {
    label: 'operations',
    items: [
      { path: '/alarms', label: 'alarms', icon: BellRing, permission: 'alarms.read', feature: 'alarms' },
      { path: '/leak-points', label: 'leakPoints', icon: Droplets, permission: 'leak_points.read', feature: 'leak-points' },
      { path: '/work-orders', label: 'workOrders', icon: ClipboardList, permission: 'work_orders.read', feature: 'work-orders' },
    ],
  },
  { label: 'analysis', items: [{ path: '/reports', label: 'reports', icon: ChartColumn, permission: 'reports.read', feature: 'reports' }] },
  {
    label: 'manage',
    items: [
      { path: '/devices', label: 'devices', icon: Cpu, permission: 'devices.write', feature: 'devices' },
      { path: '/users', label: 'users', icon: Users, permission: 'users.read', feature: 'users' },
      { path: '/notifications', label: 'notifications', icon: Bell, permission: 'notifications.read', feature: 'notifications' },
      { path: '/organizations', label: 'organizations', icon: Building2, permission: 'organizations.read', feature: 'organizations' },
      { path: '/audit', label: 'audit', icon: ScrollText, permission: 'audit.read', feature: 'audit' },
      { path: '/settings', label: 'settings', icon: Settings, permission: 'settings.read', feature: 'settings' },
    ],
  },
]

export const NAV_ITEMS = NAV.flatMap((g) => g.items)

/**
 * Deep links to a record. Detail views open from the `id` search parameter, so global
 * search, notifications and cross-references can link straight to a drawer.
 */
export const linkTo = {
  device: (id: string) => `/sensors?id=${id}`,
  deviceAdmin: (id: string) => `/devices?id=${id}`,
  leakPoint: (id: string) => `/leak-points?id=${id}`,
  workOrder: (id: string) => `/work-orders?id=${id}`,
  alarm: (id: string) => `/alarms?id=${id}`,
  correlation: (id: string) => `/correlation?id=${id}`,
  user: (id: string) => `/users?id=${id}`,
  pipe: (id: string) => `/network?pipe=${id}`,
  zone: (id: string) => `/network?zone=${id}`,
  asset: (id: string) => `/network?asset=${id}`,
}
