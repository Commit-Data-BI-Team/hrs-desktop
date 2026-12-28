import { expect, test } from '@playwright/test'
import {
  capForecast,
  countWorkdays,
  monthsBetween,
  paceNeeded,
  paceOf,
  paceWindow,
  parseHours,
  parseShare,
  whatIf
} from '../../src/capForecast'

const none: ReadonlySet<string> = new Set()
const hours = (value: number) => value * 60
// Wed 23 Dec 2026, the day of the approved drawing.
const wednesday = '2026-12-23'
const cap = { cap: hours(160), used: hours(154), today: wednesday, closed: none }

test('the drawing: 6:00 left at 3:00 a day is reached on the second workday, today included', () => {
  expect(capForecast({ ...cap, pace: hours(3) })).toEqual({ kind: 'until', left: hours(6), date: '2026-12-24' })
})

test('a cap that ends today says today, and never a day in the past', () => {
  expect(capForecast({ ...cap, pace: hours(6) })).toEqual({ kind: 'until', left: hours(6), date: wednesday })
  expect(capForecast({ ...cap, pace: hours(40) })).toMatchObject({ kind: 'until', date: wednesday })
  // Friday is not a workday: the next one is Sunday.
  expect(capForecast({ ...cap, today: '2026-12-25', pace: hours(6) })).toMatchObject({ date: '2026-12-27' })
})

test('no pace gives no date, and a used cap says by how much it is over', () => {
  for (const pace of [0, -5, NaN, Infinity * 0]) {
    expect(capForecast({ ...cap, pace })).toEqual({ kind: 'idle', left: hours(6) })
  }
  expect(capForecast({ ...cap, used: hours(160), pace: hours(3) })).toEqual({ kind: 'used', over: 0 })
  expect(capForecast({ ...cap, used: hours(164), pace: 0 })).toEqual({ kind: 'used', over: hours(4) })
})

test('a very slow pace is not within 12 months instead of a date far away', () => {
  const start = { ...cap, used: 0, cap: hours(160) }
  // 8:00 a week of 5 workdays is 96 minutes a day: 100 workdays.
  expect(capForecast({ ...start, pace: 96 })).toMatchObject({ kind: 'until' })
  expect(capForecast({ ...start, pace: 5 })).toEqual({ kind: 'far', left: hours(160) })
  // The horizon itself: Thu 23 Dec 2027 is the last day that still gets a date.
  const inYear = countWorkdays(wednesday, wednesday.replace('2026', '2027'), none)
  expect(capForecast({ ...start, cap: inYear, pace: 1 })).toEqual({ kind: 'until', left: inYear, date: '2027-12-23' })
  expect(capForecast({ ...start, cap: inYear + 1, pace: 1 })).toMatchObject({ kind: 'far' })
})

test('weekends and holidays between today and the end move the date', () => {
  // 15:00 left at 3:00 a day: Wed, Thu, Sun, Mon, Tue.
  const left = { ...cap, used: hours(145), pace: hours(3) }
  expect(capForecast(left)).toMatchObject({ date: '2026-12-29' })
  expect(capForecast({ ...left, closed: new Set(['2026-12-27', '2026-12-28']) })).toMatchObject({ date: '2026-12-31' })
  // Rosh Hashana 2027 is on Saturday and Sunday: only the Sunday costs a day.
  const autumn = { cap: hours(9), used: 0, today: '2027-09-30', pace: hours(3), closed: new Set(['2027-10-02', '2027-10-03']) }
  expect(capForecast(autumn)).toMatchObject({ date: '2027-10-05' })
})

test('hours already reported today are not counted a second time', () => {
  // In the evening the 3:00 of today are part of the used hours: the last 3:00 are for tomorrow.
  const evening = { ...cap, used: hours(157), pace: hours(3) }
  expect(capForecast(evening)).toMatchObject({ date: wednesday })
  expect(capForecast({ ...evening, doneToday: hours(3) })).toMatchObject({ date: '2026-12-24' })
  expect(capForecast({ ...evening, doneToday: hours(1) })).toMatchObject({ date: '2026-12-24' })
  expect(capForecast({ ...evening, used: hours(159), doneToday: hours(1) })).toMatchObject({ date: wednesday })
  // More than the pace today never turns into negative hours.
  expect(capForecast({ ...evening, doneToday: hours(9) })).toMatchObject({ date: '2026-12-24' })
})

test('the pace looks at the last 20 finished workdays and skips weekends and holidays', () => {
  // Wed 25 Nov to Tue 22 Dec are exactly 20 workdays.
  expect(paceWindow(wednesday, none)).toEqual({ from: '2026-11-25', to: '2026-12-22' })
  expect(countWorkdays('2026-11-25', '2026-12-22', none)).toBe(20)
  const closed = new Set(['2026-12-10', '2026-12-14', '2026-12-12'])
  const window = paceWindow(wednesday, closed)
  expect(window).toEqual({ from: '2026-11-23', to: '2026-12-22' })
  expect(paceOf(hours(60), window, closed)).toEqual({ minutes: hours(3), workdays: 20 })
  expect(paceOf(0, window, closed)).toBeNull()
})

test('a project or cap younger than 20 workdays is divided by its own workdays', () => {
  const window = paceWindow(wednesday, none)
  // Counting started on Wed 16 Dec: 16, 17, 20, 21 and 22 are 5 workdays.
  expect(paceOf(hours(30), window, none, '2026-12-16')).toEqual({ minutes: hours(6), workdays: 5 })
  // Created on Friday: the first workday is Sunday.
  expect(paceOf(hours(30), window, none, '2026-12-18')).toEqual({ minutes: hours(10), workdays: 3 })
  // Created long ago, or on the first day of the window: all 20.
  expect(paceOf(hours(60), window, none, '2025-01-01')).toMatchObject({ workdays: 20 })
  // Created today: no finished workday yet, so there is no pace.
  expect(paceOf(hours(8), window, none, wednesday)).toBeNull()
})

test('the hours a day needed to finish by a date use exactly the rest of the cap', () => {
  // 6:00 left, and 23, 24, 27, 28, 29, 30 and 31 Dec are 7 workdays.
  const needed = paceNeeded({ ...cap, by: '2026-12-31' })
  expect(needed).toMatchObject({ kind: 'pace', workdays: 7 })
  if (needed.kind !== 'pace') throw Error('no pace')
  expect(needed.minutes).toBeCloseTo(360 / 7)
  expect(capForecast({ ...cap, pace: needed.minutes })).toMatchObject({ date: '2026-12-31' })
  // With part of today reported the answer still ends on the asked day.
  for (const done of [30, 60, 180]) {
    const rest = paceNeeded({ ...cap, doneToday: done, by: '2026-12-31' })
    if (rest.kind !== 'pace') throw Error('no pace')
    expect(capForecast({ ...cap, doneToday: done, pace: rest.minutes })).toMatchObject({ date: '2026-12-31' })
  }
  expect(paceNeeded({ ...cap, by: '2026-12-22' })).toEqual({ kind: 'past' })
  expect(paceNeeded({ ...cap, by: 'soon' })).toEqual({ kind: 'past' })
  expect(paceNeeded({ ...cap, by: '2099-01-01' })).toEqual({ kind: 'far' })
  expect(paceNeeded({ ...cap, used: hours(161), by: '2026-12-31' })).toEqual({ kind: 'used' })
  expect(paceNeeded({ ...cap, today: '2026-12-25', by: '2026-12-26' })).toEqual({ kind: 'no-workdays' })
  expect(paceNeeded({ ...cap, today: '2026-12-25', by: '2026-12-27' })).toEqual({ kind: 'pace', minutes: hours(6), workdays: 1 })
})

test('typed hours and percentages are read leniently and never become NaN', () => {
  const read: [string, number | null | undefined][] = [
    ['3', 180], ['3:30', 210], ['03:05', 185], ['3.5', 210], ['3,5', 210], ['0.25', 15], [':30', 30], ['.5', 30],
    ['3:', 180], ['3:3', 183], [' 12 ', 720], ['0', 0], ['0:00', 0],
    ['', undefined], ['   ', undefined],
    ['abc', null], ['-3', null], ['3:75', null], ['1e3', null], ['3 h', null], [':', null], ['.', null], ['NaN', null], ['99999', null]
  ]
  for (const [text, minutes] of read) expect([text, parseHours(text)]).toEqual([text, minutes])
  expect(parseHours('25', 24)).toBeNull()
  const shares: [string, number | null | undefined][] = [
    ['30', 30], ['30%', 30], ['12.5', 12.5], ['12,5', 12.5], ['100', 100], ['', undefined],
    ['0', null], ['101', null], ['-5', null], ['x', null]
  ]
  for (const [text, percent] of shares) expect([text, parseShare(text)]).toEqual([text, percent])
})

test('the months of a range cross a year', () => {
  expect(monthsBetween('2026-11-25', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  expect(monthsBetween('2026-12-23', '2026-12-24')).toEqual(['2026-12'])
  expect(monthsBetween('2026-12-23', '2026-11-24')).toEqual([])
  expect(monthsBetween('9999-11-01', '9999-12-31')).toEqual(['9999-11', '9999-12'])
})

test('What if: another person, another pace and more hours change the answer, and silly input never becomes a number', () => {
  const state = { ...cap, pace: hours(3) }
  const input = { share: '', hours: null, more: '', by: '' }
  expect(whatIf(state, input)).toMatchObject({ pace: 180, left: 360, forecast: { kind: 'until', date: '2026-12-24' }, needed: null })
  // 30% of a person is 2:42 a day. 26:00 at 5:42 a day are five workdays: Wed, Thu, Sun, Mon, Tue.
  expect(whatIf(state, { ...input, share: '30', more: '20' })).toMatchObject({ pace: 342, left: 1560, forecast: { kind: 'until', date: '2026-12-29' } })
  // 6:00 at 1:00 a day: 23, 24, 27, 28, 29 and 30 December.
  expect(whatIf(state, { ...input, hours: '1' })).toMatchObject({ forecast: { date: '2026-12-30' } })
  expect(whatIf(state, { ...input, hours: '' })).toMatchObject({ pace: 0, forecast: { kind: 'idle' } })
  expect(whatIf(state, { ...input, by: '2026-12-29', more: '4' }).needed).toEqual({ kind: 'pace', minutes: hours(2), workdays: 5 })
  expect(whatIf({ ...state, used: hours(170) }, { ...input, more: '4' })).toMatchObject({ left: -360, forecast: { kind: 'used', over: 360 } })
  for (const silly of ['abc', '-1', '1e9', '٣', ':', '3:99', '%', '30%%x', 'NaN', 'Infinity']) {
    const answer = whatIf(state, { share: silly, hours: silly, more: silly, by: silly })
    expect([silly, answer.forecast]).toEqual([silly, null])
    expect(Number.isFinite(answer.pace) && Number.isFinite(answer.left)).toBe(true)
  }
  // A usage that is not known yet, or nonsense from the server, gives no date but no NaN either.
  expect(whatIf({ ...state, used: NaN, pace: NaN }, input)).toMatchObject({ pace: 0, left: hours(160), forecast: { kind: 'idle' } })
})
