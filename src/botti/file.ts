import { reader, timedLines } from '../ai/look/read'
import type { LookSource } from '../ai/look'
import type { Table } from '../ai/contract'
import { several } from '../ai/tables'
import { dayWords } from '../allocationDates'
import { clock } from '../clock'
import { monthEnd, monthLong, monthShort, monthTitle, plural } from '../monthModel'
import { dateCell, decimalHours, duration, filePart, numberCell, sheetNames, sheetOf, timeCell, weekdayOf, workbookBase64, type Sheet, type SheetCell } from '../workbook'
import { reportsIn } from './behind'
import { notesOf } from './compose'
import type { Behind, Cell, ExcelFile, Field, FileAsk } from './page'
import { shapeOf, wordsOf, type Shape } from './shape'
import { timeText } from './values'

// The Excel file of an answer. Its rows are those of the tables of the app, all of them, so an engine that asks for a file never writes a number into it.

/** said: what it has, for the line on the screen. */
type Filled = Omit<Sheet, 'name' | 'notes'> & { count: number; said: string; rightToLeft: [hebrew: number, all: number] }
type Column<T> = { name: string; width?: number; cell: (item: T) => SheetCell; total?: SheetCell }

const HEBREW = /[א-ת]/, WIDEST = 55
/** Words decide how wide a column is and to which side the sheet is read. Everything else has one width. */
function filled<T>(columns: Column<T>[], items: T[], said: string): Filled {
  const rows = items.map(item => columns.map(({ cell }) => cell(item))), words = columns.flatMap(({ width }, at) => (width ? [] : rows.flatMap(row => (typeof row[at] === 'string' && row[at] ? [row[at] as string] : []))))
  const longest = (at: number) => rows.reduce((most, row) => Math.max(most, String(row[at] ?? '').length), 0)
  return {
    columns: columns.map(({ name, width }, at) => ({ name, width: width ? Math.max(width, name.length + 4) : Math.min(WIDEST, Math.max(name.length + 4, longest(at) + 2)) })), rows,
    total: columns.some(({ total }) => total != null) ? columns.map(({ total }, at) => (at ? total ?? null : 'TOTAL')) : [],
    count: items.length, said, rightToLeft: [words.filter(text => HEBREW.test(text)).length, words.length]
  }
}

// ---------- one row for each report ----------

/** A list of reports as it is. With a column of its own it has more to say than its reports. */
const LIST = ['Day', 'Time', 'Person', 'Project', 'Task', 'Comment', 'Hours', 'Customer', 'From', 'To']
const isList = ({ head, data }: Table) => head.includes('Comment') && head.includes('Day') && head.every(name => LIST.includes(name)) && Boolean(data?.behind?.every(reports => reports.length < 2))

const inTime = (a: Behind, b: Behind) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from)
function reportSheet(given: Behind[]): Filled {
  const reports = [...given].sort(inTime), all = reports.reduce((sum, { minutes }) => sum + minutes, 0)
  return filled<Behind>([
    { name: 'Date', width: 12, cell: ({ date }) => dateCell(date) }, { name: 'Day', width: 12, cell: ({ date }) => weekdayOf(date) },
    { name: 'From', width: 9, cell: ({ from }) => timeCell(from) }, { name: 'To', width: 9, cell: ({ to }) => timeCell(to) },
    { name: 'Hours', width: 11, cell: ({ minutes }) => duration(minutes), total: clock(all) }, { name: 'Decimal hours', width: 14, cell: ({ minutes }) => decimalHours(minutes), total: decimalHours(all) },
    ...(reports.some(({ person }) => person) ? [{ name: 'Person', cell: ({ person }: Behind) => person }] : []),
    { name: 'Customer', cell: ({ customer }) => customer }, { name: 'Project', cell: ({ project }) => project }, { name: 'Task', cell: ({ task }) => task }, { name: 'Comment', cell: ({ comment }) => comment }
  ], reports, `${plural(reports.length, 'report')}, ${clock(all)}`)
}
const LOST = 3
/** A month says nothing about the times of a day, so they are read now, each day once. After several days without an answer nobody asks for the rest. lost: the days that did not load. */
function timesOf(source: LookSource, current: () => boolean) {
  const lost = new Set<string>()
  let inRow = 0
  const day = async (date: string) => {
    try {
      if (inRow >= LOST || !current()) throw new Error('over')
      const got = await source.day(date)
      inRow = 0
      return got
    } catch (error) {
      inRow += 1
      lost.add(date)
      throw error
    }
  }
  const read = reader({ ...source, day })
  return async (reports: Behind[]): Promise<{ timed: Behind[]; lost: string[] }> => {
    const own = reports.filter(({ person }) => !person), timed = await timedLines(own, read, Infinity), found = new Map(own.map((report, at) => [report, timed[at]]))
    return { timed: reports.map(report => found.get(report) ?? report), lost: [...new Set(own.filter(({ from, date }) => !from && lost.has(date)).map(({ date }) => date))].sort() }
  }
}

// ---------- a table ----------

/** What the app reads in one column, or beside it, stands in columns of its own. */
const BESIDE: Record<string, string[]> = { Day: ['Day', 'Weekday'], Time: ['From', 'To'], Project: ['Project', 'Customer'] }
const asNumber = (value: number, unit = '') => numberCell(value, `${Number.isInteger(value) ? '#,##0' : '#,##0.00'}${/^[%°]/.test(unit) ? `"${unit}"` : ''}`)
/** Hours are decimals here: they can be more than a day or less than nothing, and that no reader writes as a length of time without mistakes. */
function cellOf({ kind, unit }: Field, value: Cell): SheetCell {
  if (value === null) return null
  if (typeof value === 'string') return kind === 'day' || kind === 'week' ? dateCell(value) : kind === 'month' ? dateCell(value, 'mmm yyyy') : value
  switch (kind) {
    case 'hours': return numberCell(value / 60, '#,##0.00" h"')
    case 'percent': return numberCell(value / 100, '0%')
    case 'weekday': return wordsOf({ name: '', kind }, value)
    case 'hour': return timeCell(timeText(value * 60))
    case 'time': return timeCell(timeText(value))
    default: return asNumber(value, unit)
  }
}
const widthOf = ({ kind }: Field) => (kind === 'name' || kind === 'text' ? undefined : 12)
/** A row for each row. What stands behind a number is said once, above its column. */
function rowSheet(shape: Shape): Filled {
  const { table, fields, rows } = shape, read = table.head.flatMap(name => (BESIDE[name] ?? [name]).filter(one => one === name ? !(name === 'Time' && shape.has('From')) : shape.has(one)))
  const columns = [...new Set(read)].flatMap((name): Column<Cell[]>[] => {
    const at = fields.findIndex(field => field.name === name), field = fields[at]
    if (!field) return []
    const unit = field.unit && !/^[%°]/.test(field.unit) ? ` (${field.unit})` : '', total = shape.total(name)
    return [{ name: field.kind === 'week' ? `${name} from` : name + unit, width: widthOf(field), cell: row => cellOf(field, row[at]), ...(total !== null && at > 0 && { total: cellOf(field, total) }) }]
  })
  const hours = shape.total('Hours')
  return filled(columns, rows, [plural(rows.length, 'row'), ...(hours === null ? [] : [clock(hours)])].join(', '))
}
/** By two dimensions: a row for each of the first one and a column for each of the second one, as it is read on the screen. */
function crossSheet(shape: Shape, second: Field, main: Field): Filled {
  const { rows, keys, first, cell, amount } = shape, keyIn = (of: 0 | 1, at: number) => keys?.[of]?.all[at] ?? String(rows[at][of])
  const lines = new Map<string, { name: Cell; all: Map<string, number> }>(), names = new Map<string, Cell>(), sums = new Map<string, number>(), adds = main.adds !== false && main.kind !== 'percent'
  rows.forEach((row, at) => {
    const [line, column] = [keyIn(0, at), keyIn(1, at)], own = lines.get(line) ?? { name: row[0], all: new Map() }
    lines.set(line, own)
    if (!names.has(column)) names.set(column, cell(row, second.name))
    if (cell(row, main.name) === null) return
    own.all.set(column, (own.all.get(column) ?? 0) + amount(row, main.name))
    sums.set(column, (sums.get(column) ?? 0) + amount(row, main.name))
  })
  const sum = (all: Map<string, number>) => [...all.values()].reduce((whole, one) => whole + one, 0), whole = shape.total(main.name) ?? sum(sums), value = (one: number | undefined) => cellOf(main, one ?? null)
  const order = second.kind === 'name' || second.kind === 'text' ? [...names] : [...names].sort(([, a], [, b]) => (typeof a === 'number' ? a - Number(b) : String(a).localeCompare(String(b))))
  return filled([
    { name: first.kind === 'week' ? `${first.name} from` : first.name, width: widthOf(first), cell: ({ name }) => cellOf(first, name) },
    ...order.map(([key, name]): Column<{ name: Cell; all: Map<string, number> }> => ({ name: wordsOf(second, name), width: 12, cell: ({ all }) => value(all.get(key)), ...(adds && { total: value(sums.get(key)) }) })),
    ...(adds ? [{ name: 'Total', width: 12, cell: ({ all }: { all: Map<string, number> }) => value(sum(all)), total: value(whole) }] : [])
  ], [...lines.values()], [plural(lines.size, 'row'), ...(main.kind === 'hours' && adds ? [clock(whole)] : [])].join(', '))
}
function tableSheet(table: Table): Filled | null {
  const shape = shapeOf(table)
  return shape && (shape.second && shape.main ? crossSheet(shape, shape.second, shape.main) : rowSheet(shape))
}

// ---------- the file ----------

/** What a table is about and its time, as its title says it: "Hours by customer for Acme", "1–17 Dec 2026". */
function partsOf({ title }: Table): [about: string, time: string] {
  const [, about = title, time = ''] = /^(.+), ([^,]*\d{4})$/.exec(title) ?? []
  return [about.trim(), time]
}
/** "1–17 Dec 2026" is "December 2026" while this is today or the end of the month. Every other time stays as it is. */
function timeName(time: string, today: string): string {
  return time.split(' and ').map(span => {
    const [, first, month, year, last = '', end = '', endYear = ''] = /^(\d+)(?: (\p{L}+))?(?: (\d{4}))? ?– ?(\d+) (\p{L}+) (\d{4})$/u.exec(span) ?? []
    const monthIn = (name: string, of: string) => { const at = Array.from({ length: 12 }, (_, i) => `${of}-${String(i + 1).padStart(2, '0')}`); return at.find(one => monthShort(one) === name) ?? '' }
    const from = monthIn(month ?? end, year ?? endYear), to = monthIn(end, endYear), date = `${to}-${last.padStart(2, '0')}`
    if (first !== '1' || !from || !to || (date !== today && date !== monthEnd(to))) return span
    return from === to ? monthTitle(to) : `${from.slice(0, 4) === to.slice(0, 4) ? monthLong(from) : monthTitle(from)} – ${monthTitle(to)}`
  }).join(' and ')
}
/** Whose reports they are. A whole month has only its name: "Reports for Acme" is "Acme", and "Team hours by person" is "Team". */
const whoseOf = (about: string) => (/ (?:for|with) (.+)$/.exec(about)?.[1] ?? (/^Team /.test(about) ? 'Team' : ''))

/** What the page would say below this table. A note about one of its columns says nothing about its reports. */
const notesFor = (table: Table, isReports: boolean) => {
  const [notes] = notesOf([{ as: 'table', table: 1, title: '', note: '', width: 'full', fields: [], sort: '', top: 0 }], [table])
  return isReports ? notes.filter(note => !table.head.some(head => head.trim() && note.toLowerCase().startsWith(`${head.trim().toLowerCase()} `))) : notes
}

/** A name from an engine, or '', is completed here. current: the person still waits for it. */
export async function excelOf({ name, sheets }: FileAsk, tables: Table[], source: LookSource, current: () => boolean = () => true): Promise<ExcelFile> {
  const withTimes = timesOf(source, current)
  const made = await Promise.all(sheets.map(async ({ name, table: number, as }) => {
    const table = tables[number - 1], isReports = as === 'reports' || isList(table), [about, time] = partsOf(table), notes = notesFor(table, isReports), own = { about, time, isReports, name: name || (isReports ? 'Reports' : about) }
    if (!isReports) return { ...own, notes, sheet: tableSheet(table) }
    const { timed, lost } = await withTimes(reportsIn(table))
    return { ...own, notes: [...notes, ...(lost.length ? [`The times of ${several(lost.map(date => dayWords(date, '')))} did not load.`] : [])], sheet: reportSheet(timed) }
  }))
  const full = made.flatMap(({ sheet, ...one }) => (sheet?.count ? [{ ...one, sheet }] : []))
  if (!full.length) throw new Error('There is nothing in this file.')
  const [first] = full, times = new Set(full.map(({ time }) => time)), [hebrew, all] = full.reduce(([a, b], { sheet: { rightToLeft: [c, d] } }) => [a + c, b + d], [0, 0])
  // Sheets of different times have no time together.
  const own = [first.isReports ? whoseOf(first.about) : first.name, times.size === 1 ? timeName(first.time, source.today) : ''].filter(Boolean).join(' ').replace(/"/g, '') || first.name
  const names = sheetNames(full.map(one => one.name)), title = filePart(name.replace(/\.xlsx$/i, ''), ' ', '') || filePart(own, ' ', 'Report')
  return {
    name: `${title}.xlsx`, said: full.length === 1 ? first.sheet.said : `${full.length} sheets, ${plural(full.reduce((sum, { sheet }) => sum + sheet.count, 0), 'row')}`, notes: [...new Set(full.flatMap(({ notes }) => notes))],
    content: workbookBase64(full.map(({ sheet, notes }, at) => [names[at], sheetOf({ ...sheet, notes })]), { Title: title }, hebrew * 2 > all)
  }
}
