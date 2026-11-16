import type { DashboardStrings } from './en'

const zhTW: DashboardStrings = {
  title: '總覽',
  description: '感測器、漏點與現場工作的目前狀態。',
  updated: '更新於 {{time}}',
  sensors: {
    title: '感測器',
    total: '台已安裝',
    aria: '感測器狀態分布',
  },
  leaks: {
    title: '漏點',
    total: '個漏點紀錄',
    aria: '漏點階段分布',
  },
  stats: {
    openAlarms: '未處理警報',
    critical: '其中嚴重 {{count}} 則',
    workInProgress: '處理中的工單',
    waiting: '另有 {{count}} 張待開始',
    overdue: '逾期工單',
    lowBattery: '電量不足的感測器',
    weakSignal: '訊號微弱的感測器',
    reporting: '感測器上線率',
    reportingHint: '未離線的比例',
  },
  map: { title: '管網地圖', openSensors: '開啟感測器頁' },
  attention: {
    title: '需要處理',
    empty: '沒有未處理的警報',
    emptyHint: '新的警報產生後會立即顯示在這裡。',
    viewAll: '全部警報',
  },
  trend: {
    title: '近 30 天漏點動態',
    detected: '發現',
    confirmed: '確認',
    repaired: '修復',
    empty: '近 30 天沒有漏點動態',
  },
  availability: { title: '近 30 天感測器上線率', series: '上線率' },
}
export default zhTW
