import { toCsv } from './csv'

describe('toCsv', () => {
  it('writes a header row and one row per record', () => {
    const csv = toCsv([{ name: 'RTN-001', battery: 78 }], [{ header: 'Name', value: (r) => r.name }, { header: 'Battery', value: (r) => r.battery }])
    expect(csv).toBe('Name,Battery\r\nRTN-001,78')
  })

  it('quotes cells containing commas, quotes or line breaks', () => {
    const csv = toCsv([{ a: 'Bergweg 12, Rotterdam', b: 'say "hi"', c: null }], [{ header: 'A', value: (r) => r.a }, { header: 'B', value: (r) => r.b }, { header: 'C', value: (r) => r.c }])
    expect(csv.split('\r\n')[1]).toBe('"Bergweg 12, Rotterdam","say ""hi""",')
  })
})
