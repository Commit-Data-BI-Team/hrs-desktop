import type { Table } from '../../ai/contract'
import { NONE, ROWS, several } from '../../ai/tables'
import { dayWords, rangeWords } from '../../allocationDates'
import { shiftDay } from '../../capForecast'
import { clock } from '../../clock'
import { monthTitle, weekdayName } from '../../monthModel'
import { pieceOf } from '../behind'
import type { Behind, Cell, Data, Dimension, Field } from '../page'

// A table while it is made: values, and the items that each of them comes from. Its words are written last, out of the values, so what an
// engine reads and what a chart draws can never differ.

export type Col<T> = Field & {
  /** Of a list: what an item has in it. */
  cell?: (item: T) => Cell
  /** What some items are together. within: everything that has the same first value, in a table by two dimensions. */
  value?: (items: T[], within?: T[]) => Cell
  /** The same for a column that is made out of the others. */
  total?: (rows: Row<T>[]) => Cell
  /** Only for drawing: an engine reads it in another column, or when its question uses it. */
  quiet?: boolean
  /** When the words say more than the value: "3:00 over". */
  words?: (value: Cell, row: Cell[]) => string
  /** The engine asked for this column itself. */
  own?: boolean
  /** It is one number of all rows, which stands in each of them. overs: other rows are in it, as in a mean or in a running sum. */
  ofAll?: boolean
  overs?: boolean
  /** The items of a row that it is made of, when that is not all of them, or not only these. */
  from?: (row: Row<T>) => T[]
  /** The same for a column that also takes values out of other rows or tables. more: what only its sum has. */
  apart?: { of: (row: Row<T>) => Behind[]; more: Behind[] }
  /** What a reader has to know about its sum. */
  says?: (rows: Row<T>[]) => string[]
}
/** keys: what it is about, for each dimension. '' is what belongs nowhere. */
export type Row<T> = { cells: Cell[]; items: T[]; keys: string[] }
/** What a row is about, in one or in two dimensions. */
export type Place = { of: Dimension | 'mail'; key: string }
/** How far a table reaches. knows: it would have a row for this, if there were anything of it. gone: what did not load, in words, so nobody knows what is missing. */
export type Reach = { knows: (places: Place[]) => boolean; gone: string[] }
export type Sheet<T> = {
  title: string
  cols: Col<T>[]
  rows: Row<T>[]
  notes: string[]
  /** What only the engine needs to know. */
  hints?: string[]
  by: (Dimension | 'mail')[]
  /** By two dimensions: the columns of the names of the first one, those of the second one, and the amount that is divided. */
  split?: { a: number[]; b: number[]; main: number }
  /** What stands in front of the sums. Without it there are none. */
  first?: (rows: Row<T>[]) => string
  /** The rows follow the time, so the words leave out the oldest. */
  newest?: boolean
  /** So many rows are in the words, and each one begins with its number. */
  numbered?: number
  /** Rows were left out, so what is not there is not nothing. kept: which ones stayed, in words. left: how many, for an engine that does not count. */
  filtered?: boolean
  kept?: string[]
  left?: (count: number) => string
  /** Without it nobody knows whether what is not there is nothing. */
  reach?: Reach
  /** The reports of an item, the same ones whenever it is asked. */
  behind?: (item: T) => Behind[]
  extra?: (rows: Row<T>[]) => Pick<Data, 'threads' | 'mail' | 'asks'>
}

/** The columns with these among those that an engine reads. */
export const readable = <T>(cols: Col<T>[], used: Set<number>) => cols.map((col, at) => (col.quiet && used.has(at) ? { ...col, quiet: false } : col))

// ---------- parts ----------
type Piece = Pick<Behind, 'from' | 'to' | 'minutes'>
/** A report of three hours is in three of them, and still one report. piece: what of it is there. */
const parts = new WeakMap<object, { whole: object; piece: Piece }>()
export function partOf<T extends object>(whole: T, part: T, piece: Piece | undefined): T { if (piece) parts.set(part, { whole: parts.get(whole)?.whole ?? whole, piece }); return part }
export const pieceIn = (part: object) => parts.get(part)?.piece
export const wholes = <T>(items: T[]) => [...new Set(items.map(item => (parts.get(item as object)?.whole ?? item) as T))]
/** The reports of each item, always the same ones. Of a part it is only what is in it. */
export function reportsOnce<T>(behind: (item: T) => Behind[]) {
  const known = new Map<T, Behind[]>()
  return (item: T): Behind[] => {
    const part = parts.get(item as object), whole = (part?.whole ?? item) as T, own = known.get(whole) ?? behind(whole)
    known.set(whole, own)
    return part ? own.map(report => pieceOf(report, part.piece)) : own
  }
}
/** The reports of a row, or of what one of its columns is made of. */
export function reportsIn<T>({ behind }: Pick<Sheet<T>, 'behind'>, row: Row<T>, col?: Col<T>): Behind[] {
  return col?.apart ? col.apart.of(row) : !behind ? [] : [...new Set((col?.from ? col.from(row) : row.items).flatMap(behind))]
}

// ---------- words ----------
const two = (value: number) => String(value).padStart(2, '0')
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }), exact = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
export const isAmount = ({ kind }: Pick<Field, 'kind'>) => kind === 'hours' || kind === 'percent' || kind === 'count' || kind === 'number'
export const isTime = ({ kind }: Pick<Field, 'kind'>) => !isAmount({ kind }) && kind !== 'name' && kind !== 'text'
/** An amount without its sign. */
function lengthOf({ kind, unit = '' }: Field, value: number) {
  if (kind === 'hours') return clock(value)
  if (kind === 'percent') return value > 0 && value < .5 ? '<1%' : `${Math.round(value)}%`
  const text = (kind === 'count' ? whole : exact).format(value)
  return !unit ? text : /^[%°]/.test(unit) ? text + unit : `${text} ${unit}`
}
/** What rounds to nothing is neither more nor less. */
const withSign = (field: Field, value: number, plus: string) => { const text = lengthOf(field, Math.abs(value)); return /[1-9]/.test(text) ? (value < 0 ? '-' : plus) + text : text }
/** A value as the app says it: 37:30, 43%, Wed 23 Dec, 13–19 Dec, 09:00–10:00. */
export function written(field: Field, value: Cell, today: string): string {
  if (value === null) return isAmount(field) ? NONE : ''
  if (typeof value === 'string') {
    if (field.kind === 'day') return dayWords(value, today)
    if (field.kind === 'week') return rangeWords(value, shiftDay(value, 6), today)
    return field.kind === 'month' ? monthTitle(value) : value
  }
  if (field.kind === 'weekday') return weekdayName(value)
  if (field.kind === 'hour') return `${two(value)}:00–${two(value + 1)}:00`
  return field.kind === 'time' ? `${two(Math.floor(value / 60))}:${two(value % 60)}` : withSign(field, value, '')
}
/** More or less than before: "+2:30". */
export const signed = (field: Field) => (value: Cell) => (typeof value === 'number' ? withSign(field, value, '+') : NONE)
export const brief = (text: Cell, most: number) => (typeof text === 'string' && text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : String(text ?? ''))
export const say = <T>(col: Col<T>, value: Cell, row: Cell[], today: string) => (col.words ? col.words(value, row) : written(col, value, today))

// ---------- sums ----------
/** A meeting of three people is in three rows, and still one meeting. */
const itemsOf = <T>(rows: Row<T>[]) => [...new Set(rows.flatMap(({ items }) => items))]
/** What some rows are together, for each of these columns. */
export function together<T>(cols: Col<T>[], rows: Row<T>[]): Cell[] {
  const items = itemsOf(rows)
  return cols.map(({ total, value }) => (total ? total(rows) : value ? value(items) : null))
}
/** Whether the values of a column make its total: days that two customers share do not. */
export function addsUp<T>({ adds, own, total }: Col<T>, at: number, rows: Row<T>[], whole: Cell) {
  if (adds === false || (own && !total)) return false
  if (typeof whole !== 'number') return !own
  return Math.abs(rows.reduce((all, { cells }) => all + (typeof cells[at] === 'number' ? cells[at] : 0), 0) - whole) < .01
}

// ---------- what is not there ----------
/** How far the rows of a table reach, for a column over two tables. nothing: what each field has for whatever has nothing. */
const reaches = new WeakMap<Cell[][], Reach & { nothing: Cell[] }>()
export const reachOf = ({ rows }: Data) => reaches.get(rows)

// ---------- the table as it is read ----------
export const TOTAL = 'Total'
type Words = { head: string[]; lines: string[][]; total: string[]; notes: string[]; hints: string[] }
/** One line for each row. */
function plain<T>({ cols, rows, first, numbered, filtered, left }: Sheet<T>, sums: Cell[], today: string): Words {
  const shown = cols.flatMap((col, at) => (col.quiet ? [] : [at])), numbers = (text: string) => (numbered ? [text] : []), name = first?.(rows) ?? '', isSum = name === TOTAL || !name, label = filtered && isSum ? left?.(rows.length) ?? name : name
  const sum = (at: number) => (isAmount(cols[at]) && (sums[at] !== null || cols[at].value) ? say(cols[at], sums[at], sums, today) : '')
  // One row is its own sum, unless another table has more of it.
  const isOwnSum = rows.length === 1 && cols.every(({ own }, at) => !own || sums[at] === null || sums[at] === rows[0].cells[at])
  return {
    head: [...numbers('No.'), ...shown.map(at => cols[at].name)], notes: [], hints: [],
    lines: rows.map(({ cells }, i) => [...numbers(String(i + 1)), ...shown.map(at => say(cols[at], cells[at], cells, today))]),
    total: rows.length > (isSum && isOwnSum ? 1 : 0) && label ? [label, ...(numbered ? shown : shown.slice(1)).map(at => (name ? sum(at) : ''))] : []
  }
}
/** Nobody reads more columns than these: the names with the fewest hours are one, and so are the times before the last ones. */
const NAMES = 7, TIMES = 12
function grouped<T>(rows: Row<T>[], at: number) {
  const groups = new Map<string, Row<T>[]>()
  for (const row of rows) { const own = groups.get(row.keys[at]); if (own) own.push(row); else groups.set(row.keys[at], [row]) }
  return groups
}
/** By two dimensions: a line for each first value, a column for each second one. */
function wide<T>({ title, cols, rows, split, filtered, left }: Sheet<T>, today: string): Words {
  const { a, b, main } = split!, amount = cols[main], named = a.filter(at => !cols[at].quiet), own = cols.filter(col => col.own)
  const seconds = [...grouped(rows, 1)].map(([key, some]) => ({ key, some, at: some[0].cells[b[0]], text: say(cols[b[0]], some[0].cells[b[0]], some[0].cells, today), size: Number(together([amount], some)[0] ?? 0) }))
  type Second = (typeof seconds)[number]
  // Two tasks can have one name.
  const once = new Set<string>(), twice = new Set(seconds.filter(({ text }) => once.size === once.add(text).size).map(({ text }) => text)), label = ({ text, some: [{ cells }] }: Second) => (b.length > 1 && twice.has(text) ? `${text} (${say(cols[b[1]], cells[b[1]], cells, today)})` : text)
  const column = (name: string, some: Second[]) => ({ name, keys: new Set(some.map(({ key }) => key)), all: some.flatMap(second => second.some) }), one = (second: Second) => column(label(second), [second])
  let columns: ReturnType<typeof column>[], notes: string[] = []
  if (isTime(cols[b[0]])) {
    const inOrder = [...seconds].sort((x, y) => (x.at! < y.at! ? -1 : 1)), early = inOrder.splice(0, Math.max(0, inOrder.length - TIMES))
    columns = [...(early.length ? [column('Earlier', early)] : []), ...inOrder.map(one)]
  } else {
    const most = [...seconds].filter(({ key }) => key).sort((x, y) => y.size - x.size || x.text.localeCompare(y.text)), nowhere = seconds.filter(({ key }) => !key), left = NAMES - nowhere.length
    // One more name says more than an "Other" that holds a single one.
    const rest = most.length > left + 1 ? most.splice(left) : []
    columns = [...[...most, ...nowhere].map(one), ...(rest.length ? [column('Other', rest)] : [])]
    if (rest.length) notes = [`Other is ${several(rest.map(label), 5)}.`]
  }
  const sum = (some: Row<T>[]) => (!some.length ? (filtered ? '' : say(amount, 0, [], today)) : say(amount, some.every(({ cells }) => cells[main] === null) ? null : together([amount], some)[0], [], today))
  const line = (names: string[], some: Row<T>[]) => [...names, ...columns.map(({ keys, all }) => sum(some === rows ? all : some.filter(row => keys.has(row.keys[1])))), sum(some), ...own.map(col => (col.total ? say(col, col.total(some), [], today) : ''))]
  const lines = [...grouped(rows, 0).values()].map(some => line(named.map(at => say(cols[at], some[0].cells[at], some[0].cells, today)), some))
  // The columns have the names of customers or weeks, so only the title could say what is counted.
  const isSaid = title.startsWith(amount.name) || title.toLowerCase().includes(` ${amount.name.toLowerCase()} by `)
  return { notes, hints: isSaid ? [] : [`The numbers are ${amount.name}.`], head: [...named.map(at => cols[at].name), ...columns.map(({ name }) => name), TOTAL, ...own.map(({ name }) => name)], lines, total: lines.length > 1 ? line([(filtered && left?.(lines.length)) || TOTAL, ...named.slice(1).map(() => '')], rows) : [] }
}

const isApart = <T>({ from, apart }: Col<T>) => Boolean(from ?? apart)
/** The words for an engine and the values for drawing. Of a long table an engine reads a part, and is told so. */
export function tableOf<T>(sheet: Sheet<T>, today: string): Table {
  const { title, cols, rows, by, split, newest, numbered, behind, extra, reach, filtered, kept = [] } = sheet, sums = together(cols, rows), { head, lines, total, ...said } = split ? wide(sheet, today) : plain(sheet, sums, today)
  const most = numbered ?? ROWS, more = lines.length - most
  const hints = [...(more > 0 ? [`and ${more} more${newest ? ', earlier' : ''}: you read the ${newest ? 'last' : 'first'} ${most} of ${lines.length} rows, a view shows all of them.`] : []), ...(sheet.hints ?? []), ...said.hints]
  const values = rows.map(({ cells }) => cells), adds = cols.map((col, at) => !isAmount(col) || addsUp(col, at, rows, sums[at]))
  if (reach && !filtered) reaches.set(values, { ...reach, nothing: cols.map((col, at) => (!isAmount(col) ? null : col.value ? col.value([]) : adds[at] ? 0 : null)) })
  return {
    title, head, total, rows: more <= 0 ? lines : newest ? lines.slice(more) : lines.slice(0, most),
    notes: [...new Set([...hints, ...(lines.length ? [] : ['None.']), ...(kept.length ? [kept.join(' ')] : []), ...sheet.notes, ...(lines.length ? cols.flatMap(({ says }) => says?.(rows) ?? []) : []), ...said.notes])],
    data: {
      fields: cols.map((col, at): Field => ({ name: col.name, kind: col.kind, ...(col.of ? { of: col.of } : {}), ...(col.unit ? { unit: col.unit } : {}), ...(adds[at] ? {} : { adds: false }) })),
      rows: values, total: cols.map((col, at) => (isAmount(col) ? sums[at] : null)), ...(by.length ? { keys: by.map((of, at) => ({ of, all: rows.map(({ keys }) => keys[at]) })) } : {}),
      ...(newest && more > 0 ? { skipped: more } : {}), ...(hints.length ? { hints: [...new Set(hints)] } : {}), ...(behind ? { behind: rows.map(row => reportsIn(sheet, row)), ...(cols.some(isApart) ? { apart: cols.map(col => (isApart(col) ? { of: row => (rows[row] ? reportsIn(sheet, rows[row], col) : []), ...(col.apart?.more.length && !filtered ? { more: col.apart.more } : {}) } : null)) } : {}) } : {}), ...extra?.(rows)
    }
  }
}
/** A row for each item. */
export const listed = <T>(items: T[], cols: Col<T>[]): Pick<Sheet<T>, 'by' | 'cols' | 'rows'> => ({ by: [], cols, rows: items.map(item => ({ items: [item], keys: [], cells: cols.map(({ cell, value }) => (cell ? cell(item) : value!([item]))) })) })
/** Nothing to show, and why. */
export const nothing = (title: string, notes: string[]): Table => ({ title, head: [], rows: [], total: [], notes: [...new Set(notes)], data: { fields: [], rows: [] } })
