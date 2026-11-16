import { createFormatters } from './format'

describe('createFormatters', () => {
  const f = createFormatters('en')

  it('renders a dash for missing values', () => {
    expect(f.dateTime(null)).toBe('—')
    expect(f.number(undefined)).toBe('—')
    expect(f.percent(null)).toBe('—')
    expect(f.distance(null)).toBe('—')
    expect(f.dateTime('not a date')).toBe('—')
  })

  it('formats distances in metres below 1 km and kilometres above', () => {
    expect(f.distance(66.07)).toBe('66.1 m')
    expect(f.distance(1367.6)).toBe('1.37 km')
  })

  it('formats byte sizes', () => {
    expect(f.bytes(512)).toBe('512 B')
    expect(f.bytes(12.5 * 1024 * 1024)).toBe('12.5 MB')
  })

  it('formats durations', () => {
    expect(f.duration(45)).toBe('45 s')
    expect(f.duration(4800)).toBe('1 h 20 min')
  })

  it('uses the locale for digit grouping', () => {
    expect(createFormatters('en').number(8420)).toBe('8,420')
    expect(createFormatters('de').number(8420)).toBe('8.420')
  })
})
