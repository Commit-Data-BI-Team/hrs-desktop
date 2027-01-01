import type { Table } from '../ai/contract'
import { dayWords, rangeWords } from '../allocationDates'
import { shiftDay } from '../capForecast'
import { clock } from '../clock'
import { monthTitle, weekdayName } from '../monthModel'
import type { Cell, Data, Dimension, Field, Kind } from './page'

// What a table holds, for whoever has to decide how it is shown or what can be said about it: its values, what its rows are, and the amount
// that counts. A table that came only with its words is read out of them.

export const isAmount = ({ kind }: Pick<Field, 'kind'>) => kind === 'hours' || kind === 'percent' || kind === 'count' || kind === 'number'
export const isTime = ({ kind }: Pick<Field, 'kind'>) => kind === 'day' || kind === 'week' || kind === 'month' || kind === 'weekday' || kind === 'hour'

/** The columns of the app whose words do not say what they are. */
const KINDS: Record<string, Kind> = { Day: 'day', Week: 'week', Month: 'month', Weekday: 'weekday', Comment: 'text', Meeting: 'text', Dates: 'text', Time: 'text', Hour: 'hour' }
const NAMES: Record<string, Dimension> = { '': 'kind', Customer: 'customer', Project: 'project', Task: 'task', Person: 'person', Kind: 'kind' }
const LENGTH = /^([+-]?)(\d+):(\d\d)( over)?$/, PERCENT = /^<?[+-]?\d+%$/, NUMBER = /^[+-]?\d+$/, UNKNOWN = /^(?:—|new)?$/
function kindOf(cells: string[]): Kind {
  const known = cells.filter(cell => !UNKNOWN.test(cell)), all = (form: RegExp) => known.length > 0 && known.every(cell => form.test(cell))
  return all(LENGTH) ? 'hours' : all(PERCENT) ? 'percent' : all(NUMBER) ? 'count' : 'name'
}
function worth(field: Field, text: string): Cell {
  if (!isAmount(field)) return text || null
  const [, sign, hours, minutes, over] = LENGTH.exec(text) ?? []
  if (hours) return (Number(hours) * 60 + Number(minutes)) * (sign === '-' || over ? -1 : 1)
  // Less than half a percent is still something.
  const value = Number(text.replace(field.unit ?? '', '').replace(/[%,]/g, '').replace('<1', '0.4'))
  return UNKNOWN.test(text) || Number.isNaN(value) ? null : value
}
/** The fields and all rows of a table. */
export function valuesOf({ data, head, rows }: Table): Data {
  if (data?.fields.length) return data
  // The numbers of the rows are there for whoever names them.
  const at = head.flatMap((name, i) => (name === 'No.' ? [] : [i])), fields = at.map((i): Field => ({ name: head[i], kind: KINDS[head[i]] ?? kindOf(rows.map(row => row[i] ?? '')), ...(head[i] in NAMES ? { of: NAMES[head[i]] } : {}) }))
  return { fields, rows: rows.map(row => fields.map((field, k) => worth(field, row[at[k]] ?? ''))) }
}

/** A value in the words of the app: 37:30, 43%, Wed 23 Dec 2026, 13–19 Dec 2026, November 2026. */
export function wordsOf({ kind, unit = '' }: Field, value: Cell): string {
  if (value === null) return ''
  if (typeof value === 'number') {
    if (kind === 'weekday') return weekdayName(value)
    if (kind === 'hour') return `${String(value).padStart(2, '0')}:00`
    return kind === 'hours' ? clock(value) : kind === 'percent' ? `${Math.round(value)}%` : `${Math.round(value * 100) / 100}${unit && ` ${unit}`}`
  }
  // What came as words is in words already.
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return value
  return kind === 'day' ? dayWords(value, '') : kind === 'week' ? rangeWords(value, shiftDay(value, 6), '') : kind === 'month' ? monthTitle(value) : value
}

export type Shape = Omit<Data, 'total'> & {
  table: Table
  /** What the rows are, and what they are divided by in a table by two dimensions. */
  first: Field
  second: Field | null
  /** The amount that counts: what was computed for this question, the hours, or else the first one. */
  main: Field | null
  has: (name: string) => boolean
  /** A column that a reader sees. Others are only there for drawing. */
  isRead: (name: string) => boolean
  cell: (row: Cell[], name: string) => Cell
  amount: (row: Cell[], name: string) => number
  /** What all rows have together, as the table says it. null: it does not say so. */
  total: (name: string) => number | null
  /** The first cell of a row as the table writes it. */
  title: (row: Cell[]) => string
}
/** The words leave out the oldest rows of a long time, and the last ones of everything else. So many stand before the first one that they have. */
const skipOf = ({ notes, rows }: Table, all: number) => (notes.some(note => /^and \d+ more, earlier/.test(note)) ? all - rows.length : 0)
/** null: there is nothing in it. */
export function shapeOf(table: Table): Shape | null {
  const { total: sums, ...data } = valuesOf(table), { fields, rows } = data, [first, second] = fields
  if (!first || !rows.length) return null
  const places = new Map(fields.map(({ name }, i) => [name, i])), cell = (row: Cell[], name: string) => row[places.get(name) ?? -1] ?? null, isRead = (name: string) => table.head.includes(name)
  // By two dimensions the second one is a column for each of its values when it is read, and a field when it is drawn.
  const isPair = second && !isAmount(second) && !isRead(second.name) && (isRead('Total') || new Set(rows.map(([name]) => name)).size < rows.length)
  const amounts = fields.filter(isAmount), amount = (row: Cell[], name: string) => Number(cell(row, name) ?? 0) || 0, skip = skipOf(table, rows.length)
  return {
    ...data, table, first, second: isPair ? second : null, main: amounts.find(({ unit }) => unit) ?? amounts.find(({ name }) => name === 'Total') ?? amounts.find(({ kind }) => kind === 'hours') ?? amounts[0] ?? null,
    has: name => places.has(name), isRead, cell, amount,
    total: name => {
      const place = places.get(name) ?? -1, field = fields[place], sum = sums?.[place], at = table.head.indexOf(isPair && !isRead(name) ? 'Total' : name), told = table.total[at]
      return !field || !isAmount(field) ? null : typeof sum === 'number' ? sum : at > 0 && told ? (worth(field, told) as number | null) : rows.length === 1 ? (cell(rows[0], name) as number | null) : null
    },
    title: row => (isPair ? undefined : table.rows[rows.indexOf(row) - skip]?.[table.head.indexOf(first.name)]) ?? wordsOf(first, row[0])
  }
}

/**
 * The same table with only these rows, in this order. What stands beside a row goes with it, and what was said about one that is gone, or about
 * all of them together, does not hold any more. Not for a table by two dimensions, whose rows of words are made of several ones.
 */
export function picked({ table, fields, rows, title }: Shape, chosen: Cell[][]): Table {
  const { data, head } = table, at = chosen.map(row => rows.indexOf(row)), skip = skipOf(table, rows.length), isAll = chosen.length === rows.length, own = new Set(chosen.map(title)), gone = rows.map(title).filter(name => !own.has(name))
  const of = <T>(all: T[]) => at.map(i => all[i]), words = at.map(i => table.rows[i - skip] ?? head.map(name => { const place = fields.findIndex(field => field.name === name); return place < 0 ? '' : wordsOf(fields[place], rows[i][place]) }))
  const notes = table.notes.filter(note => !/^and \d+ more\b/.test(note) && !gone.some(name => note.startsWith(`${name}: `))), kept = { ...table, rows: words, notes, total: isAll ? table.total : [] }
  if (!data) return kept
  const { total, keys, hints, behind, apart, threads, mail, asks } = data
  return {
    ...kept, data: {
      fields, rows: chosen, ...(isAll && total && { total }), ...(keys && { keys: keys.map(key => ({ ...key, all: of(key.all) })) }), ...(hints && { hints: hints.filter(note => notes.includes(note)) }), ...(behind && { behind: of(behind) }), ...(apart && { apart: apart.map(field => field && { of: row => (at[row] === undefined ? [] : field.of(at[row])), ...(isAll && field.more && { more: field.more }) }) }),
      ...(threads && { threads: { ...threads, ids: of(threads.ids), ...(threads.lines && { lines: of(threads.lines) }) } }), ...(mail && { mail: of(mail) }), ...(asks && { asks: of(asks) })
    }
  }
}
