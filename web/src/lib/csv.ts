/** Client-side export helpers. A real backend can replace these with server-generated files. */

export interface CsvColumn<T> {
  header: string
  value: (row: T) => string | number | boolean | null | undefined
}

const cell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  return [columns.map((c) => cell(c.header)).join(','), ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(','))].join('\r\n')
}

export function downloadBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Download rows as a CSV file. The BOM makes Excel read UTF-8 (Chinese text) correctly. */
export function downloadCsv<T>(fileName: string, rows: T[], columns: CsvColumn<T>[]) {
  downloadBlob(fileName, new Blob(['﻿' + toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' }))
}
