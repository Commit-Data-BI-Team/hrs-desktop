import * as XLSX from 'xlsx'

// The cells, the sheets and the file of every Excel export of the app.

/** null: an empty cell. */
export type SheetCell = string | number | null | { t: 'n'; v: number; z: string }
/** total: the last row, outside of the filter. [] when nothing adds up. notes: what a reader has to know about it, such as a month that is not in it. */
export type Sheet = { name: string; columns: { name: string; width: number }[]; rows: SheetCell[][]; total: SheetCell[]; notes?: string[] }

// Excel, Numbers and Sheets count in days from 30 December 1899. The numbers are made from the written date and time, never
// from a moment, so no time zone and no change of the clock can move them.
export const numberCell = (v: number, z: string): SheetCell => ({ t: 'n', v, z })
const dayNumber = (year: number, month: number, day: number) => (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000
/** One report. A total stays written out: the preview of a Mac shows the number of 60:15 hours as 12:15. */
export const duration = (minutes: number) => numberCell(Math.max(0, minutes) / 1440, '[h]:mm')
/** Not rounded, so that the rows add up to the total. */
export const decimalHours = (minutes: number) => numberCell(minutes / 60, '0.00')

export function dateCell(date: string, form = 'yyyy-mm-dd'): SheetCell {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  return parts ? numberCell(dayNumber(Number(parts[1]), Number(parts[2]), Number(parts[3])), form) : date
}
export function cleanTime(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return value.trim()
  return `${match[1].padStart(2, '0')}:${match[2]}`
}
export function timeCell(value: string): SheetCell {
  const time = cleanTime(value)
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return time
  return numberCell((Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) / 1440, 'hh:mm')
}
/** This moment on the clock of the person who exports. */
export const localTime = (at: Date) =>
  numberCell(dayNumber(at.getFullYear(), at.getMonth() + 1, at.getDate()) + (at.getHours() * 60 + at.getMinutes()) / 1440, 'yyyy-mm-dd hh:mm')
/** "Tuesday" */
export function weekdayOf(date: string) {
  const day = new Date(`${date}T12:00:00`)
  return Number.isNaN(day.valueOf()) ? '' : day.toLocaleDateString('en-US', { weekday: 'long' })
}

/** A part of the name of a file, as every system takes it. */
export const filePart = (value: string, gap: string, other: string) =>
  value
    .normalize('NFKC')
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, gap)
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 80)
    .trim() || other

/** Excel takes 31 characters, without []:*?/\ and without a ' at an end, each name once whatever its letters, and keeps "History" for itself. */
export function sheetNames(names: string[]): string[] {
  const used = new Set(['history'])
  return names.map((given, i) => {
    const name = given.replace(/[\u0000-\u001f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[[\]:*?/\\]+/g, ' ').replace(/\s+/g, ' ')
    const fit = (most: number) => [...name].reduce((all, letter) => (all.length + letter.length > most ? all : all + letter), '').replace(/^[\s']+|[\s']+$/g, '') || `Sheet ${i + 1}`
    let own = fit(31)
    for (let n = 2; used.has(own.toLowerCase()); n++) { const end = ` (${n})`; own = `${fit(31 - end.length)}${end}` }
    used.add(own.toLowerCase())
    return own
  })
}

/** What one cell can hold. */
const LONGEST = 32_767
export const rowsOf = (rows: SheetCell[][]) => XLSX.utils.aoa_to_sheet(rows.map(row => row.map(cell => (typeof cell === 'string' ? cell.slice(0, LONGEST) : cell))))
/** The names of the columns with a filter, the rows, what they are together, and the notes below an empty row. */
export function sheetOf({ columns, rows, total, notes = [] }: Omit<Sheet, 'name'>) {
  const sheet = rowsOf([columns.map(({ name }) => name), ...rows, ...(total.length ? [total] : []), ...(notes.length ? [[], ...notes.map(note => [note])] : [])])
  sheet['!cols'] = columns.map(({ width }) => ({ wch: width }))
  if (rows.length) sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: columns.length - 1 } }) }
  return sheet
}
/** The file. rightToLeft: column A stands at the right, on every sheet. */
export function workbookBase64(sheets: [name: string, sheet: XLSX.WorkSheet][], props: XLSX.Properties, rightToLeft = false): string {
  const workbook = XLSX.utils.book_new()
  workbook.Props = { Author: 'HRS Desktop', ...props }
  if (rightToLeft) workbook.Workbook = { Views: [{ RTL: true }] }
  for (const [name, sheet] of sheets) XLSX.utils.book_append_sheet(workbook, sheet, name)
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'base64', compression: true })
}
