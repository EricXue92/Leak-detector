import type { Dayjs } from 'dayjs'

export type Interval = 'day' | 'week' | 'month'

export interface ReportFilters {
  range: [Dayjs, Dayjs]
  interval: Interval
  zoneId: string | undefined
}
