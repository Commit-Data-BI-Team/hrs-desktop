import { either } from '../../ai/names'
import { shiftDay } from '../../capForecast'
import { weekday } from '../../commitments'
import { weekdayName } from '../../monthModel'
import type { Calc, Cell, Field, Where } from '../page'
import { fieldAt, fieldsText, plainName } from './own'
import { isAmount, readable, say, written, type Row, type Sheet } from './sheet'
import { isRanked, keptWords, mostWords, type Ranked } from './whereWords'

// Only the rows of a table for which something holds. An engine writes a value as it read it, "10:00", "80%", "Tue 15 Dec", or as a day of
// the calendar. What reads the same is the same.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** 2026-12-15, 2026-12, "Tue 15 Dec", "December 2026". Of "13–19 Dec" and "27 Sep – 3 Oct" the first day. '' when it is none. */
function dayIn(text: string, today: string) {
  const [, whole, day = '01'] = /(\d{4}-\d\d)(?:-(\d\d))?/.exec(text) ?? [], months = [...text.toLowerCase().matchAll(/[a-z]{3,}/g)].map(([word]) => MONTHS.indexOf(word.slice(0, 3))).filter(month => month >= 0)
  const year = /\b\d{4}\b/.exec(text)?.[0] ?? today.slice(0, 4), number = /(?<!\d)\d{1,2}(?!\d)/.exec(text)?.[0] ?? '1', date = whole ? `${whole}-${day}` : months.length ? `${year}-${String(months[0] + 1).padStart(2, '0')}-${number.padStart(2, '0')}` : ''
  return Number.isNaN(weekday(date)) ? '' : date
}
/** The value that a text means in this column, or null when it means none. */
function valueIn({ kind }: Field, text: string, today: string): Cell {
  if (kind === 'day' || kind === 'week' || kind === 'month') { const day = dayIn(text, today); return !day ? null : kind === 'day' ? day : kind === 'month' ? `${day.slice(0, 7)}-01` : shiftDay(day, -weekday(day)) }
  const [, sign, first, minutes, rest = ''] = /^\s*([-−–+]?)[^\d\p{L}]{0,2}(\d[\d,]*)(?::([0-5]\d)|(\.\d+))?/u.exec(text) ?? [], number = first ? Number(first.replace(/,/g, '') + rest) + Number(minutes ?? 0) / 60 : null, value = number !== null && /[-−–]/.test(sign) ? -number : number
  if (kind === 'weekday') { const day = [0, 1, 2, 3, 4, 5, 6].find(day => text.trim().length > 2 && weekdayName(day).toLowerCase().startsWith(text.trim().toLowerCase().slice(0, 3))); return day ?? value }
  if (kind === 'name' || kind === 'text') return null
  return value === null ? null : kind === 'hours' || kind === 'time' ? Math.round(value * 60) : kind === 'hour' ? Math.floor(value) : value
}
/** An amount as exactly as it is written, so that a row that reads 80% has 80%. */
const asRead = ({ kind }: Field, value: Cell) => (typeof value === 'number' && isAmount({ kind }) ? Number(value.toFixed(kind === 'number' ? 2 : 0)) : value)
const NOTHING = ['', '-', 'none', 'null', 'empty']

type Test<T> = { fits: (row: Row<T>) => boolean; words: string }
const unknown = (field: string, cols: Field[]) => `There is no field "${field}", so nothing was left out for it. ${fieldsText(cols)}`, unordered = (name: string) => `${name} has no more and less, so nothing was left out for it.`
/** What a condition keeps, with its words, or what is wrong with it. */
function testOf<T>({ field, is, value }: Where & { is: Exclude<Where['is'], Ranked> }, { cols, rows }: Pick<Sheet<T>, 'cols' | 'rows'>, today: string): Test<T> | string {
  const at = fieldAt(cols, field), col = cols[at]
  if (!col) return unknown(field, cols)
  // It is only there to be read.
  if (is === 'has' && !value.trim()) return { fits: () => true, words: '' }
  const { name, own: isOwn } = col, isText = col.kind === 'name' || col.kind === 'text', want = valueIn(col, value, today), read = ({ cells }: Row<T>) => (isText ? String(cells[at] ?? '') : say(col, cells[at], cells, today))
  const wordsOf = (row: Row<T>) => plainName(read(row))
  /** A matter can be of two customers, and then it is of each of them. */
  const isOne = (row: Row<T>, plain: string) => (isText && col.value ? `,${wordsOf(row)},`.includes(`,${plain},`) : wordsOf(row) === plain)
  const fits = is === 'has'
    ? (text: string) => { const plain = plainName(text); return (row: Row<T>) => Boolean(plain) && wordsOf(row).includes(plain) }
    : (text: string) => {
      const plain = plainName(text), want = valueIn(col, text, today)
      return (row: Row<T>) => { const cell = row.cells[at]; return isOne(row, plain) || (cell === null || cell === '' ? NOTHING.includes(plain) : want !== null && asRead(col, cell) === asRead(col, want)) }
    }
  if (is === 'is' || is === 'not' || is === 'has') {
    // One of several is enough. A name can have a "|" of its own.
    const all = either(value), whole = plainName(value), isName = rows.some(row => (is === 'has' ? wordsOf(row).includes(whole) : wordsOf(row) === whole)), texts = all.length < 2 || isName ? [value] : all, tests = texts.map(fits), some = (row: Row<T>) => tests.some(test => test(row))
    // A name is said as the table writes it.
    const said = (text: string) => { const plain = plainName(text), want = valueIn(col, text, today), named = rows.find(row => wordsOf(row) === plain); return is === 'has' ? `"${text.trim()}"` : NOTHING.includes(plain) ? '' : want !== null ? written(col, want, today) : named ? read(named) : text.trim() }
    return { fits: is === 'not' ? row => !some(row) : some, words: keptWords(col, is, texts.map(said), { isOwn, isSeen: !col.quiet && tests.every(test => rows.some(test)) }) }
  }
  if (isText) return unordered(name)
  if (want === null) return `"${value.trim()}" is no value of ${name}, so nothing was left out for it.`
  const limit = asRead(col, want)!
  return { words: keptWords(col, is, [written(col, want, today)], { isOwn }), fits: ({ cells }) => { const cell = asRead(col, cells[at]); return cell !== null && (is === 'min' ? cell >= limit : cell <= limit) } }
}
/** The rows with the largest values, or the smallest ones, in the order of the table. What reads the same counts as the same. */
function ranked<T>({ field, is, value }: Where & { is: Ranked }, { cols, newest }: Sheet<T>, rows: Row<T>[], today: string): { rows: Row<T>[]; words: string } | string {
  const at = fieldAt(cols, field), col = cols[at], count = Number(/\d+/.exec(value)?.[0] ?? 0)
  if (!col) return unknown(field, cols)
  if (col.kind === 'name' || col.kind === 'text') return unordered(col.name)
  if (!count) return `"${value.trim()}" is no number of rows, so nothing was left out for ${col.name}.`
  // Of days that are equally long the last ones are nearer.
  const known = rows.flatMap((row, i) => { const cell = row.cells[at]; return cell === null || cell === '' ? [] : [{ row, cell, place: newest ? -i : i }] })
  const kept = known.sort((a, b) => (a.cell === b.cell ? a.place - b.place : a.cell > b.cell === (is === 'most') ? -1 : 1)).splice(0, count), last = kept.at(-1), left = new Set(kept.map(({ row }) => row))
  if (left.size === rows.length || !last) return { rows, words: '' }
  const same = known.filter(({ cell }) => asRead(col, cell) === asRead(col, last.cell)).length
  return { rows: rows.filter(row => left.has(row)), words: mostWords(col, is, kept.length, same, say(col, last.cell, last.row.cells, today), col.own) }
}
/** What is asked of the rows as they are comes before the columns of one's own, so that a total in them is of the rows that are left. */
export function inTurn(where: Where[], cols: Field[], calc: Calc[]): [Where[], Where[]] {
  const isLate = ({ field }: Where) => fieldAt(cols, field) < 0 && calc.some(({ name }) => plainName(name) === plainName(field)), tests = where.filter(({ is }) => !isRanked(is))
  const all = [...tests.filter(one => !isLate(one)), ...tests.filter(isLate), ...where.filter(({ is }) => isRanked(is))], at = all.findIndex(isLate)
  return at < 0 ? [all, []] : [all.slice(0, at), all.slice(at)]
}
export function only<T>(sheet: Sheet<T>, where: Where[], today: string): Sheet<T> {
  const hints: string[] = [], words: string[] = [], tests: Test<T>[] = []
  for (const { is, ...one } of where) if (!isRanked(is)) { const test = testOf({ ...one, is }, sheet, today); if (typeof test === 'string') hints.push(test); else { tests.push(test); words.push(test.words) } }
  // A column over two tables knows its rows, so where nothing is left out they stay the same ones.
  let rows = tests.length ? sheet.rows.filter(row => tests.every(({ fits }) => fits(row))) : sheet.rows
  // The largest are those of what is left.
  for (const { is, ...one } of where) if (isRanked(is)) { const found = ranked({ ...one, is }, sheet, rows, today); if (typeof found === 'string') hints.push(found); else { rows = found.rows; words.push(found.words) } }
  const more = rows.length < sheet.rows.length ? sheet.cols.flatMap(({ name, overs }) => (overs ? [name] : [])) : []
  if (more.length) hints.push(`${more.join(' and ')} also ${more.length > 1 ? 'count' : 'counts'} the rows that were left out after it.`)
  return { ...sheet, cols: readable(sheet.cols, new Set(where.map(({ field }) => fieldAt(sheet.cols, field)))), hints: [...(sheet.hints ?? []), ...hints], filtered: sheet.filtered || words.some(Boolean) || rows.length < sheet.rows.length, kept: [...(sheet.kept ?? []), ...words.filter(Boolean)], rows }
}
