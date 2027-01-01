import { dayWords, rangeWords } from '../allocationDates'
import { shiftDay } from '../capForecast'
import { clock } from '../clock'
import { weekday } from '../commitments'
import { monthLong, weekdayName } from '../monthModel'
import type { Cell, Field, Kind } from './page'

// How the values of a table are written, and what follows what. Days are YYYY-MM-DD, and the caller says which one is today.

export const UNKNOWN = '—'
const AMOUNTS: Kind[] = ['hours', 'percent', 'count', 'number'], TIMES: Kind[] = ['day', 'week', 'month', 'weekday', 'hour', 'time']
/** It has a length that can be drawn. */
export const isAmount = (field?: Field) => !!field && AMOUNTS.includes(field.kind)
/** Its values follow each other, whatever the table is sorted by. */
export const isTime = (field?: Field) => !!field && TIMES.includes(field.kind)
export const isDate = (field?: Field) => !!field && (field.kind === 'day' || field.kind === 'week' || field.kind === 'month')

export const amountOf = (cell: Cell | undefined) => (typeof cell === 'number' && Number.isFinite(cell) ? cell : null)
/** A month can come as YYYY-MM. */
export const dateOf = (cell: Cell | undefined) => { const text = String(cell ?? '').slice(0, 10), date = text.length === 7 ? `${text}-01` : text; return Number.isNaN(weekday(date)) ? '' : date }
/** A text for comparing: capitals, spaces and the kind of a dash or a quote say nothing. */
export const loose = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212-]+/g, '-').replace(/[\s\u200e\u200f\u2066-\u2069"'`׳״‘’“”]+/g, '')

const two = (value: number) => String(value).padStart(2, '0')
/** 540 is 09:00. What goes on after midnight begins again at 00:00, and a day ends at 24:00. */
export const timeText = (minutes: number) => { const all = Math.round(minutes), at = all > 0 && all % 1440 === 0 ? 1440 : ((all % 1440) + 1440) % 1440; return `${two(Math.floor(at / 60))}:${two(at % 60)}` }
const exact = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }), whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }), short = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, notation: 'compact' })
const withUnit = (text: string, unit = '') => (!unit ? text : /^[%°]/.test(unit) ? text + unit : `${text}\u00a0${unit}`)
/** An amount without its minus. */
function lengthText({ kind, unit }: Field, amount: number) {
  if (kind === 'hours') return clock(amount)
  if (kind === 'percent') return amount > 0 && amount < 0.5 ? '<1%' : `${whole.format(amount)}%`
  return withUnit((amount < 100 && kind === 'number' ? exact : whole).format(amount), unit)
}
/** A value as people read it: 37:30, 43%, 1,240 ₪, 09:00, Wed 23 Dec. signed: more and less than before, "+2:30". */
export function valueText(field: Field, cell: Cell | undefined, today: string, signed = false): string {
  if (cell === null || cell === undefined || cell === '') return UNKNOWN
  if (isAmount(field)) {
    const amount = amountOf(cell)
    if (amount === null) return typeof cell === 'string' ? cell : UNKNOWN
    const text = lengthText(field, Math.abs(amount))
    // What rounds to nothing is neither more nor less.
    return /[1-9]/.test(text) ? `${amount < 0 ? '−' : signed ? '+' : ''}${text}` : text
  }
  if (typeof cell === 'number') return field.kind === 'time' ? timeText(cell) : field.kind === 'hour' ? `${two(cell)}:00–${two(cell + 1)}:00` : field.kind === 'weekday' ? weekdayName(cell) || UNKNOWN : String(cell)
  const date = isDate(field) ? dateOf(cell) : ''
  if (!date) return cell
  if (field.kind === 'day') return dayWords(date, today)
  if (field.kind === 'week') return rangeWords(date, shiftDay(date, 6), today)
  return `${monthLong(date)}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`
}
/** The same for a line behind a chart, where only clean values stand: 40:00, 12K ₪. */
export function lineText(field: Field, amount: number, most: number): string {
  if (field.kind === 'time') return timeText(amount)
  const text = (field.kind === 'count' || field.kind === 'number') && most >= 10_000 ? withUnit(short.format(Math.abs(amount)), field.unit) : lengthText(field, Math.abs(amount))
  return amount < 0 ? `−${text}` : text
}
/** All the ways in which a table can write a value, for comparing: "Tue 15 Dec", with its year, and as it is kept. */
export function namesOf(field: Field, cell: Cell, today: string): string[] {
  const text = valueText(field, cell, today), short = field.kind === 'month' || field.kind === 'weekday' ? [text.slice(0, 3)] : field.kind === 'hour' ? [timeText(Number(cell) * 60)] : []
  return [String(cell), text, valueText(field, cell, ''), ...short].map(loose)
}
/** A value as somebody writes it: 9:00, 40, 25%, 1,200 ₪. For lengths of time 40 are hours. null: it is no amount of this kind. */
export function amountFrom({ kind, unit = '' }: Field, text: string): number | null {
  const plain = loose(text).replace(/,/g, ''), minutes = kind === 'hours' || kind === 'time', sign = plain.startsWith('-') ? -1 : 1
  const [, hours, rest] = /^[+-]?(\d+):(\d\d)$/.exec(plain) ?? []
  if (hours) return minutes ? sign * (Number(hours) * 60 + Number(rest)) : null
  const [, before = '', number, behind = ''] = /^([^\d\p{L}+-]{0,2})([+-]?\d+(?:\.\d+)?)(.*)$/u.exec(plain) ?? [], sort = before + behind
  if (!number || (sort && !(minutes ? /^(?:h|hrs?|hours?|שעות)$/ : kind === 'percent' ? /^%$/ : /^[^\d\p{L}%]{1,2}$/u).test(sort) && sort !== loose(unit))) return null
  return Number(number) * (minutes ? 60 : 1)
}
/** Which of two values comes first. */
export function byOrder(field: Field, a: Cell, b: Cell) {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return isDate(field) ? (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0) : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}
