const en = {
  title: 'Dashboard',
  description: 'Current state of sensors, leaks and field work.',
  updated: 'Updated {{time}}',
  sensors: {
    title: 'Sensors',
    total: 'sensors installed',
    aria: 'Sensors by status',
  },
  leaks: {
    title: 'Leak points',
    total: 'leak points on record',
    aria: 'Leak points by stage',
  },
  stats: {
    openAlarms: 'Open alarms',
    critical: '{{count}} critical',
    workInProgress: 'Work orders in progress',
    waiting: '{{count}} waiting to start',
    overdue: 'Overdue work orders',
    lowBattery: 'Sensors with low battery',
    weakSignal: 'Sensors with weak signal',
    reporting: 'Sensors reporting',
    reportingHint: 'not offline',
  },
  map: { title: 'Network map', openSensors: 'Open sensors' },
  attention: {
    title: 'Needs attention',
    empty: 'No open alarms',
    emptyHint: 'New alarms appear here as soon as they are raised.',
    viewAll: 'All alarms',
  },
  trend: {
    title: 'Leak activity, last 30 days',
    detected: 'Detected',
    confirmed: 'Confirmed',
    repaired: 'Repaired',
    empty: 'No leak activity in the last 30 days',
  },
  availability: { title: 'Sensors reporting, last 30 days', series: 'Reporting' },
}
export default en
export type DashboardStrings = typeof en
