import type { DashboardStrings } from './en'

const zhCN: DashboardStrings = {
  title: '总览',
  description: '传感器、漏点和现场工作的当前状态。',
  updated: '更新于 {{time}}',
  sensors: {
    title: '传感器',
    total: '台已安装',
    aria: '传感器状态分布',
  },
  leaks: {
    title: '漏点',
    total: '个漏点记录',
    aria: '漏点阶段分布',
  },
  stats: {
    openAlarms: '未处理报警',
    critical: '其中严重 {{count}} 条',
    workInProgress: '处理中的工单',
    waiting: '另有 {{count}} 张待开始',
    overdue: '逾期工单',
    lowBattery: '电量低的传感器',
    weakSignal: '信号弱的传感器',
    reporting: '传感器在线率',
    reportingHint: '未离线的比例',
  },
  map: { title: '管网地图', openSensors: '打开传感器页' },
  attention: {
    title: '需要处理',
    empty: '没有未处理的报警',
    emptyHint: '新的报警产生后会立即显示在这里。',
    viewAll: '全部报警',
  },
  trend: {
    title: '近 30 天漏点动态',
    detected: '发现',
    confirmed: '确认',
    repaired: '修复',
    empty: '近 30 天没有漏点动态',
  },
  availability: { title: '近 30 天传感器在线率', series: '在线率' },
}
export default zhCN
