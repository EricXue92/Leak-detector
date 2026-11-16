import type { Dayjs } from 'dayjs'

export type RangeValue = [Dayjs | null, Dayjs | null] | null

/** `from`/`to` query parameters for a date range picked by the user (whole days). */
export function rangeParams(value: RangeValue): { from?: string; to?: string } {
  return { from: value?.[0]?.startOf('day').toISOString(), to: value?.[1]?.endOf('day').toISOString() }
}
