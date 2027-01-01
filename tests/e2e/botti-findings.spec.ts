import { expect, test } from '@playwright/test'
import { plainQuestion } from '../../src/ai/plain'
import { clock } from '../../src/clock'
import { findings, type Found } from '../../src/botti/findings'
import { see, type Known } from '../../src/botti/seen'
import { shiftDay } from '../../src/capForecast'
import type { InsightMonth, InsightRow } from '../../src/personalInsights'
import type { Route } from '../../src/smartLog'
import { CLIENTS, datesOf, dice, earlier, monthsFrom, two, weekday, WHO, world, type World } from './botti-chance'
import { entriesOf, TODAY } from './botti-data'

// Each thing that can stand out has a month in which it must be said with exactly this number, and one just below the size that makes it
// worth a word. The months are even: 9:00 on every workday, for four customers in turn. A case names only the days that are different.

type Report = [who: string, hours: number, more?: Partial<InsightRow>]
/** The reports of the days that are not even. An empty list is a day without a report. */
type Days = Record<string, Report[]>
type Extra = Omit<Partial<Known>, 'entries'> & { /** The first month that is known. */ from?: string; patch?: (data: InsightMonth) => Partial<InsightMonth> }

const workdays = (month: string) => datesOf(month).filter(date => weekday(date) < 5)
const turn = (date: string) => 'ABCD'[workdays(date.slice(0, 7)).indexOf(date) % 4]
function monthOf(month: string, days: Days, today: string): InsightMonth {
  const rows = datesOf(month).flatMap(date => (days[date] ?? (date <= today && weekday(date) < 5 ? [[turn(date), 9] as Report] : [])).map(([who, hours, more], i): InsightRow => ({
    date, ...WHO[who], minutes: Math.round(hours * 60), meeting: false, comment: `Part ${date.slice(5)}${i ? ` ${i}` : ''}`, ...more
  })))
  return { month, holidays: [], holidaysKnown: true, calendar: true, rows, reported: [...new Set(rows.map(({ date }) => date))], days: datesOf(month).map(date => ({ date, minWorkLog: weekday(date) < 5 ? 9 : 0 })) }
}
function known(days: Days, { from = '2026-11', patch = () => ({}), ...extra }: Extra = {}): Known {
  const today = extra.today ?? TODAY, month = extra.month ?? '2026-12'
  return { month, today, ...extra, entries: Object.fromEntries(monthsFrom(from, month > today.slice(0, 7) ? month : today.slice(0, 7)).map(name => { const data = monthOf(name, days, today); return [name, { state: 'ready' as const, data: { ...data, ...patch(data) } }] })) }
}
/** Every workday from one day to another, with so many hours for whoever has it anyway. */
const every = (from: string, to: string, hours: number, take = (_date: string) => true): Days =>
  Object.fromEntries(monthsFrom(from.slice(0, 7), to.slice(0, 7)).flatMap(workdays).filter(date => date >= from && date <= to && take(date)).map(date => [date, [[turn(date), hours] as Report]]))
const all = (dates: string[], report: Report[]): Days => Object.fromEntries(dates.map(date => [date, report]))
const dec = (...days: number[]) => days.map(day => `2026-12-${String(day).padStart(2, '0')}`)
/** Beside its own nine hours. */
const shared = (dates: string[], who: string, hours: number, more?: Partial<InsightRow>): Days => Object.fromEntries(dates.map(date => [date, [[who, hours, more], [turn(date), 9 - hours]]]))
/** Nothing before December. */
const NEW = all(datesOf('2026-11'), [])
/** HRS did not name the closed tasks of this month. */
const NAMELESS = (month: string): Extra => ({ patch: data => (data.month === month ? { namesKnown: false } : {}) })
const LAST = ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-29', '2026-11-30']
const NOV = { month: '2026-11' }, CHECKOUT = { task: 'Checkout' }, FIXED = { comment: 'Fixed the import' }, SYNC = { comment: 'Team sync' }
/** The workdays of December that are there, those that are somebody's in a month, and Acme with these days of their month and no others. */
const DAYS = workdays('2026-12').filter(date => date <= TODAY), turns = (month: string, who: string) => workdays(month).filter(date => turn(date) === who), isThursday = (date: string) => weekday(date) === 4
const ACME = (dates: string[]): Days => ({ ...all(turns(dates[0].slice(0, 7), 'A'), [['E', 9]]), ...all(dates, [['A', 9]]) })
const plain = (text: string) => text.replace(/[\u2068\u2069]/g, '')
const find = (list: Found[], what: string) => list.find(({ id }) => plain(id).replace(/\u0000/g, '/') === what || id.startsWith(`${what} `) || id === what)

/** What it is about: its kind, and the name when several can be there. The sentence, or null when nothing is said about it. */
const CASES: Record<string, [what: string, text: string | null, days: Days, extra?: Extra][]> = {
  'a workday without a report': [
    ['missing', 'Wed 9 Dec has no report', all(dec(9), [])], ['missing', '1, 8 and 9 Dec have no report', all(dec(1, 8, 9), [])],
    ['missing', '4 workdays of December have no report', all(dec(1, 3, 8, 14), [])], ['missing', '8, 9 and 10 Dec have no report', all(dec(8, 9, 10), [])], ['missing', '5 workdays of December have no report, 3 of them Tuesdays', all(dec(1, 3, 8, 10, 15), [])],
    ['missing', '6 workdays of December have no report', all(dec(1, 3, 8, 10, 14, 15), [])],
    ['missing', '4 workdays in a row have no report, 6–9 Dec', all(dec(6, 7, 8, 9), [])], ['missing', 'Nothing is reported since Wed 9 Dec, 5 workdays', all(dec(10, 13, 14, 15, 16, 17), [])],
    // In a month that is over that would be a word about today.
    ['missing', '5 workdays in a row have no report, 24–30 Nov', all(LAST, []), NOV], ['missing', '5 workdays in a row have no report, 24–30 Nov', all(LAST, []), { today: '2026-12-03' }], ['missing', '5 workdays in a row have no report, 24–30 Nov', all([...LAST, ...dec(1, 2, 3)], []), { today: '2026-12-03' }],
    ['missing', 'Nothing is reported since Mon 23 Nov, 5 workdays', all([...LAST, ...dec(1)], []), { today: '2026-12-01' }],
    ['missing', 'Nothing is reported in December yet, 12 workdays', all(datesOf('2026-12'), [])], ['missing', 'Wed 18 Nov has no report', all(['2026-11-18'], [])],
    ['missing', 'Nothing is reported in November, 22 workdays', all(datesOf('2026-11'), []), NOV],
    // The month before, when there are reports before it. Somebody who was not there yet misses nothing.
    ['missing', 'Nothing is reported in November, 22 workdays', all(datesOf('2026-11'), []), { from: '2026-10' }], ['missing', null, all(datesOf('2026-11'), [])], ['missing', null, all(datesOf('2026-11').filter(date => date < '2026-11-10'), [])],
    // Whoever began in the month itself misses nothing before that either, but only where the month before is known to be empty.
    ['missing', 'Wed 9 Dec has no report', { ...NEW, ...all(dec(1, 2, 3, 6, 7, 9), []) }], ['missing', '4 workdays of December have no report', all(dec(1, 2, 3, 9), []), { from: '2026-12' }], ['missing', '9, 10 and 14 Dec have no report', { ...NEW, ...all(dec(1, 2, 3, 9, 10, 14), []) }],
    ['missing', 'Nothing is reported in December yet, 12 workdays', { ...NEW, ...all(datesOf('2026-12'), []) }], ['missing', 'Wed 25 Nov has no report', all(datesOf('2026-11').filter(date => date < '2026-11-16' || date === '2026-11-25'), []), { ...NOV, from: '2026-10', patch: ({ month }) => (month === '2026-10' ? { rows: [], reported: [] } : {}) }],
    // Today, a holiday, a report without a length, holidays that did not load, and a month that is long over.
    ['missing', null, all(dec(17), [])], ['missing', null, all(dec(9), []), { patch: () => ({ holidays: dec(9) }) }], ['missing', null, all(dec(9), []), { patch: ({ month, reported = [] }) => ({ reported: month === '2026-12' ? [...reported, ...dec(9)] : reported }) }],
    ['missing', null, all(dec(9), []), { patch: () => ({ holidaysKnown: false }) }], ['missing', null, all(['2026-10-14'], []), { from: '2026-10' }]
  ],
  'fewer hours than the workdays ask for': [
    // Days before the first report are not below any target.
    ['short', 'December is 2:00 below the target so far, because of 8 and 9 Dec', { ...NEW, ...all(dec(1, 2, 3), []), ...every(dec(8)[0], dec(9)[0], 8) }], ['short', null, { ...NEW, ...all(dec(1, 2, 3), []) }],
    // What is missing is more than what the month is behind, as soon as another day makes up for some of it.
    ['short', '8 and 9 Dec miss 4:00, other days make up 1:00 of it', { ...every(dec(8)[0], dec(9)[0], 7), ...every(dec(10)[0], dec(10)[0], 10) }], ['short', '5 days of December miss 12:30, other days make up 2:00 of it', { ...every(dec(1)[0], dec(15)[0], 6.5, date => dec(1, 3, 8, 10, 15).includes(date)), ...every(dec(9)[0], dec(9)[0], 11) }],
    ['short', '4 days of December, mostly Tuesdays, miss 8:00, other days make up 1:00 of it', { ...every(dec(1)[0], dec(15)[0], 7, date => dec(1, 3, 8, 15).includes(date)), ...all(dec(11), [['A', 1]]) }], ['short', 'Besides the missing day, 8 and 10 Dec miss 4:00, other days make up 1:00 of it', { ...all(dec(9), []), ...every(dec(8)[0], dec(8)[0], 7), ...every(dec(10)[0], dec(10)[0], 7), ...every(dec(14)[0], dec(14)[0], 10) }],
    ['short', 'December is 2:00 below the target so far, because of 8 and 9 Dec', { ...all(dec(8), [['B', 8]]), ...all(dec(9), [['C', 8]]) }], ['short', null, { ...all(dec(8), [['B', 8]]), ...all(dec(9), [['C', 8.25]]) }],
    ['short', 'Wed 9 Dec has only 3:00, 6:00 below the target', all(dec(9), [['C', 3]])], ['short', 'December is 11:00 below the target so far, most of it on 8 and 9 Dec', { ...every(dec(2)[0], dec(7)[0], 8, date => !date.endsWith('06')), ...every(dec(8)[0], dec(9)[0], 5) }],
    ['short', 'December is 8:00 below the target so far, mostly on Tuesdays', every(dec(1)[0], dec(15)[0], 7, date => dec(1, 3, 8, 15).includes(date))],
    ['short', 'December is 10:00 below the target so far, spread over 5 days', every(dec(1)[0], dec(15)[0], 7, date => dec(1, 3, 8, 10, 15).includes(date))], ['short', 'December is 6:00 below the target so far, spread over 6 days', every(dec(2)[0], dec(14)[0], 8, date => dec(2, 3, 7, 8, 9, 14).includes(date))],
    ['short', 'Besides the missing day, December is 2:00 below the target so far, because of 8 and 10 Dec', { ...all(dec(9), []), ...every(dec(8)[0], dec(8)[0], 8), ...every(dec(10)[0], dec(10)[0], 8) }],
    ['short', 'November is 3:00 below the target, because of 2 and 3 Nov', every('2026-11-02', '2026-11-03', 7.5), NOV],
    // Made up for on another day, and a day that is not over.
    ['short', null, { ...every(dec(7)[0], dec(9)[0], 8), ...every(dec(10)[0], dec(10)[0], 12) }], ['short', null, all(dec(17), [['A', 1]])]
  ],
  'more hours than the workdays ask for': [
    // Five hundredths of 108:00 are 5:24.
    ['over', 'December is 5:30 above the target so far', every(dec(8)[0], dec(8)[0], 14.5)], ['over', null, every(dec(8)[0], dec(8)[0], 14.25)], ['over', 'December is 6:00 above the target so far, because of 6:00 on days off', all(dec(11), [['A', 6]])],
    ['over', 'December is 6:00 above the target so far, 4:00 of it on days off', { ...all(dec(11), [['A', 4]]), ...every(dec(9)[0], dec(9)[0], 11) }], ['over', null, { ...all(dec(2), []), ...every(dec(8)[0], dec(8)[0], 14.5) }],
    // Early in a month it takes four hours.
    ['over', 'December is 4:00 above the target so far', every(dec(7)[0], dec(7)[0], 13), { today: '2026-12-09' }], ['over', null, every(dec(7)[0], dec(7)[0], 12.75), { today: '2026-12-09' }],
    ['over', 'November is 11:00 above the target', every('2026-11-01', '2026-11-30', 9.5), NOV]
  ],
  'a month that is complete': [
    ['complete', 'All 22 workdays of November have a report', {}, NOV], ['complete', null, all(['2026-11-18'], []), NOV], ['complete', null, every('2026-11-02', '2026-11-03', 7.5), NOV], ['complete', null, {}],
    ['complete', 'All 11 workdays since Mon 16 Nov have a report', all(datesOf('2026-11').filter(date => date < '2026-11-16'), []), { ...NOV, from: '2026-10', patch: ({ month }) => (month === '2026-10' ? { rows: [], reported: [] } : {}) }]
  ],
  'more or less than the month before': [
    ['total', '117:00 in December so far, 13:00 less than in 1–17 Nov', every('2026-11-01', '2026-11-17', 10)], ['total', null, every('2026-11-01', '2026-11-15', 10)],
    // Only today makes the difference.
    ['total', null, { ...all(dec(17), []), ...every('2026-11-01', '2026-11-04', 10) }],
    ['total', '198:00 in November, 22:30 less than in October', every('2026-10-01', '2026-10-31', 10.5), { ...NOV, from: '2026-10' }], ['total', null, every('2026-10-01', '2026-10-31', 10.4), { ...NOV, from: '2026-10' }],
    // Two workdays more, and as much on each of them.
    ['total', null, all(['2026-10-04', '2026-10-27'], []), { ...NOV, from: '2026-10', patch: ({ month }) => (month === '2026-10' ? { holidays: ['2026-10-04', '2026-10-27'] } : {}) }]
  ],
  'the part of the biggest customer': [
    // 47:00 and 46:00 of 117:00. Nobody else is far behind, so only the forty percent count.
    ['share acme', 'Acme took 40% of December so far, 38% of 1–17 Nov', { ...all(['2026-11-02', ...dec(14)], [['A', 9, CHECKOUT]]), ...all(dec(10), [['C', 9]]), ...all(dec(15), [['A', 2, CHECKOUT], ['C', 7]]) }],
    ['share acme', null, { ...all(['2026-11-02', ...dec(14)], [['A', 9, CHECKOUT]]), ...all(dec(10), [['C', 9]]), ...all(dec(15), [['A', 1, CHECKOUT], ['C', 8]]) }],
    // Fewer, and far more than the next one.
    ['share acme', 'Acme took 38% of December so far, 31% of 1–17 Nov', all(dec(14), [['A', 9, CHECKOUT]])], ['share acme', null, { ...all(dec(14), [['A', 9, CHECKOUT]]), ...all(dec(10), [['C', 9]]) }],
    // As many hours as before are more of a month with fewer.
    ['share acme', 'Acme took 44% of December so far, 31% of 1–17 Nov', all(dec(8, 9, 10, 14), [])], ['share acme', 'Acme took 46% of December so far, as in 1–17 Nov', all(['2026-11-02', '2026-11-03', ...dec(14, 15)], [['A', 9, CHECKOUT]])],
    ['share acme', 'Acme took 31% of December so far, as in 1–17 Nov', { ...all(dec(1), [['A', 9, CHECKOUT]]), ...all(dec(14), [['B', 6], ['E', 3]]), ...all(dec(15), [['C', 6], ['E', 3]]), ...all(dec(16), [['D', 6], ['E', 3]]) }],
    ['share acme', null, { ...all(dec(14), [['B', 4.5], ['E', 4.5]]), ...all(dec(15), [['C', 4.5], ['E', 4.5]]), ...all(dec(16), [['D', 4.5], ['E', 4.5]]), ...all(dec(17), [['A', 7], ['E', 2]]) }],
    ['share acme', 'Acme took 33% of December so far, 23% of 1–17 Nov', { ...all(['2026-11-17', ...dec(17)], [['B', 9]]), ...all(dec(8, 9, 10, 14), []), ...all(dec(16), [['C', 9]]) }],
    ['share acme', null, { ...all(['2026-11-17', ...dec(17)], [['B', 9]]), ...all(dec(9, 10, 14), []), ...all(dec(8), [['D', 4]]), ...all(dec(16), [['C', 9]]) }],
    // The only customer beside the work for the own company.
    ['share acme', 'Acme took 31% of December so far', all(DAYS.filter(date => turn(date) !== 'A'), [['I', 9]]), { from: '2026-12' }],
    ['share acme', 'Acme took 38% of December so far', all(dec(14), [['A', 9, CHECKOUT]]), { from: '2026-12' }], ['share', null, all(DAYS, [['A', 9]])],
    ['share גלים', 'גלים took 64% of November, nothing in October', all(workdays('2026-11').slice(0, 14), [['G', 9]]), { ...NOV, from: '2026-10' }]
  ],
  'a customer with more or less than before': [
    ['change globex', 'Globex went from 27:00 in 1–17 Nov to 36:00 in December so far', all(dec(10), [['C', 9]])], ['change globex', null, all(dec(10), [['C', 7.75], ['D', 1.25]])],
    ['change globex', 'Nothing for Globex in November, 45:00 in October', all(turns('2026-11', 'C'), [['E', 9]]), { ...NOV, from: '2026-10' }],
    ['change orchid', 'Orchid took 18:00 in December so far, nothing in 1–17 Nov', all(dec(8, 9), [['O', 9]])],
    ['change acme', 'Acme grew from 27:00 in September to 54:00 in October and 81:00 in November', { ...all(['2026-09-01', '2026-09-07', '2026-09-13'], [['E', 9]]), ...all(['2026-11-03', '2026-11-09', '2026-11-15'], [['A', 9]]) }, { ...NOV, from: '2026-09' }],
    ['change acme', 'Acme grew from 27:00 in September to 31:30 in October and 45:00 in November', { ...ACME(['2026-09-01', '2026-09-07', '2026-09-13']), ...ACME(turns('2026-10', 'A').slice(0, 3)), '2026-10-19': [['A', 4.5], ['E', 4.5]], ...ACME(turns('2026-11', 'A').slice(0, 5)) }, { ...NOV, from: '2026-09' }],
    ['change acme', 'Acme went from 30:45 in October to 45:00 in November', { ...ACME(['2026-09-01', '2026-09-07', '2026-09-13']), ...ACME(turns('2026-10', 'A').slice(0, 3)), '2026-10-19': [['A', 3.75], ['E', 5.25]], ...ACME(turns('2026-11', 'A').slice(0, 5)) }, { ...NOV, from: '2026-09' }],
    ['change acme', 'Acme fell from 81:00 in September to 54:00 in October and 27:00 in November', { ...all(['2026-09-02', '2026-09-08', '2026-09-14'], [['A', 9]]), ...ACME(turns('2026-11', 'A').slice(0, 3)) }, { ...NOV, from: '2026-09' }],
    ['change acme', 'Acme went from 54:00 in October to 81:00 in November', all(['2026-11-03', '2026-11-09', '2026-11-15'], [['A', 9]]), { ...NOV, from: '2026-09' }],
    // Half of the month was a vacation, so nobody has less than usual.
    ['change', null, all(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-08', '2026-11-09', '2026-11-10'], [['L', 9]]), { ...NOV, from: '2026-10' }]
  ],
  'customers whose names did not load': [
    ['share acme', 'Acme took 38% of December so far', all(dec(14), [['A', 9, CHECKOUT]]), NAMELESS('2026-11')], ['share', null, all(dec(14), [['A', 9, CHECKOUT]]), NAMELESS('2026-12')], ['change', null, all(dec(8, 9), [['O', 9]]), NAMELESS('2026-11')],
    // Only the months count that a sentence uses.
    ['change orchid', 'Orchid took 18:00 in December so far, nothing in 1–17 Nov', all(dec(8, 9), [['O', 9]]), { from: '2026-10', ...NAMELESS('2026-10') }], ['new', null, shared(dec(8), 'O', 4), { from: '2026-09', ...NAMELESS('2026-10') }],
    ['new orchid', 'Orchid took 4:00 in December so far, nothing from September to November', shared(dec(8), 'O', 4), { from: '2026-08', ...NAMELESS('2026-08') }],
    ['quiet', null, all(dec(3, 9, 15), [['A', 9]]), { from: '2026-10', ...NAMELESS('2026-12') }], ['total', '117:00 in December so far, 13:00 less than in 1–17 Nov', every('2026-11-01', '2026-11-17', 10), NAMELESS('2026-11')],
    ['goals', null, {}, { goals: [goal('A', 50)], ...NAMELESS('2026-12') }], ['goals sum', 'The goals of December add up to 110% of the hours', {}, { goals: [goal('A', 60), goal('B', 50)], ...NAMELESS('2026-12') }], ['goals behind', 'Acme / Web shop is 22:30 behind its goal', {}, { goals: [goal('A', 50)], ...NAMELESS('2026-11') }],
    // The own hours of the last 20 workdays are not all known by name.
    ['cap', null, {}, { caps: [{ ...cap(400, 370, 0), recent: undefined }], ...NAMELESS('2026-11') }], ['cap', 'Acme / Web shop is 4:30 over its cap of 400:00', {}, { caps: [cap(400, 404.5, 75)], ...NAMELESS('2026-11') }]
  ],
  'somebody new': [
    ['new orchid', 'Orchid took 4:00 in December so far, nothing from September to November', shared(dec(8), 'O', 4), { from: '2026-09' }], ['new orchid', null, shared(dec(8), 'O', 3.75), { from: '2026-09' }], ['new orchid', null, shared(dec(8), 'O', 4), { from: '2026-10' }],
    ['new orchid', null, { ...shared(['2026-09-08'], 'O', 1), ...shared(dec(8), 'O', 4) }, { from: '2026-09' }], ['new orchid', 'Orchid took 9:00 in November, nothing from August to October', all(['2026-11-10'], [['O', 9]]), { ...NOV, from: '2026-08' }]
  ],
  'somebody who comes back': [
    ['back orchid', 'Orchid came back on Sun 13 Dec after 7 weeks, 6:00 so far', { ...shared(['2026-10-21'], 'O', 8), ...shared(dec(13), 'O', 6) }, { from: '2026-10' }], ['back orchid', null, { ...shared(['2026-11-16'], 'O', 8), ...shared(dec(13), 'O', 6) }, { from: '2026-10' }],
    ['back orchid', 'Orchid came back on Sun 13 Dec after 4 weeks, 2:00 so far', { ...shared(['2026-11-15'], 'O', 4), ...shared(dec(13), 'O', 2) }, { from: '2026-10' }],
    ['back orchid', null, { ...shared(['2026-11-15'], 'O', 3.75), ...shared(dec(13), 'O', 2) }, { from: '2026-10' }], ['back orchid', null, { ...shared(['2026-11-15'], 'O', 4), ...shared(dec(13), 'O', 1.75) }, { from: '2026-10' }],
    // Fifteen days between two reports are usual here, so it takes thirty.
    ['back orchid', 'Orchid came back on Wed 2 Dec after 4 weeks, 4:00 so far', shared(['2026-10-18', '2026-11-02', '2026-12-02'], 'O', 4), { from: '2026-10' }], ['back orchid', null, shared(['2026-10-18', '2026-11-02', '2026-12-01'], 'O', 4), { from: '2026-10' }],
    // Once in five weeks is how it always was.
    ['back orchid', null, shared(['2026-08-04', '2026-09-08', '2026-10-13', '2026-11-04', '2026-12-08'], 'O', 4), { from: '2026-08' }]
  ],
  'somebody who has gone quiet': [
    ['quiet globex', 'Nothing for Globex since Wed 25 Nov, 90:00 in the eight weeks before', all(dec(3, 9, 15), [['A', 9]]), { from: '2026-10' }],
    // Nine workdays of others are not enough, and after eight days without anything two weeks are not long either.
    ['quiet globex', null, { ...all(dec(6), [['C', 9]]), ...all(dec(3, 9, 15), [['A', 9]]) }, { from: '2026-10' }], ['quiet globex', null, all(dec(9, 15), [['A', 9]]), { from: '2026-10' }],
    // Five weeks and twelve hours, or it was never regular.
    ['quiet orchid', 'Nothing for Orchid since Wed 25 Nov, 12:00 in the eight weeks before', shared(['2026-10-28', '2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'], 'O', 2.4), { from: '2026-10' }],
    ['quiet orchid', null, shared(['2026-10-28', '2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'], 'O', 2.35), { from: '2026-10' }], ['quiet orchid', null, shared(['2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'], 'O', 4), { from: '2026-10' }],
    // After six weeks everybody knows it.
    ['quiet globex', 'Nothing for Globex since Mon 2 Nov, 90:00 in the eight weeks before', { ...all([...turns('2026-11', 'C'), ...dec(3, 9, 15)], [['A', 9]]), ...all(['2026-11-02'], [['C', 9]]) }, { from: '2026-09' }],
    ['quiet globex', null, { ...all([...turns('2026-11', 'C'), ...dec(3, 9, 15)], [['A', 9]]), ...all(['2026-11-01'], [['C', 9]]) }, { from: '2026-09' }],
    // Too little is known of the time before, and an earlier month says nothing about today.
    ['quiet globex', null, all(dec(3, 9, 15), [['A', 9]])], ['quiet globex', null, all(dec(3, 9, 15), [['A', 9]]), { ...NOV, from: '2026-09' }],
    // Nobody works during a vacation.
    ['quiet globex', null, { ...all(dec(1, 2, 3, 6, 7, 8, 9, 10, 13, 14, 15), [['L', 9]]) }, { from: '2026-10' }]
  ],
  'work for the own company': [
    ['internal', 'Internal work took 23% of December so far, nothing in 1–17 Nov', all(dec(7, 8, 9), [['I', 9]])], ['internal', null, all(dec(7), [['I', 9]])],
    ['internal', 'No internal work in December so far, 23% of 1–17 Nov', all(['2026-11-02', '2026-11-03', '2026-11-04'], [['I', 9]])],
    ['internal', 'Internal work took 20% of December so far', { ...all(dec(7, 8), [['I', 9]]), ...shared(dec(9), 'I', 5.25) }, { from: '2026-12' }], ['internal', null, { ...all(dec(7, 8), [['I', 9]]), ...shared(dec(9), 'I', 4.75) }, { from: '2026-12' }],
    ['internal', 'Internal work took 10% of December so far, nothing in 1–17 Nov', { ...all(dec(7), [['I', 9]]), ...shared(dec(8), 'I', 2.25) }], ['internal', null, { ...all(dec(7), [['I', 9]]), ...shared(dec(8), 'I', 1.75) }], ['internal', null, all(dec(7, 8, 9), [['L', 9]])]
  ],
  'hours of no customer': [['nobody', '6:00 of December so far belong to no customer', shared(dec(9), 'U', 6)], ['nobody', null, shared(dec(9), 'U', 5)],
    ['nobody', '2:00 of December so far belong to no customer', shared(dec(2), 'U', 2), { from: '2026-12', today: '2026-12-03' }], ['nobody', null, shared(dec(2), 'U', 1.75), { from: '2026-12', today: '2026-12-03' }]
  ],
  'the biggest task': [
    ['matter', 'Acme · Search is the biggest task of December so far, 45:00 on 5 days', all(dec(15), [['A', 9]])], ['matter', null, {}], ['matter', 'Acme · Search took 54% of December so far, 63:00', { ...all(dec(3, 9, 15), [['A', 9]]), ...all(dec(10, 16), [['A', 9, CHECKOUT]]) }],
    // Another project has a task of the same name.
    ['matter', 'Acme / Web shop · Search is the biggest task of December so far, 45:00 on 5 days', { ...all(dec(15), [['A', 9]]), ...all(dec(16), [['A', 9, { project: 'App' }]]) }],
    ['matter', 'Acme · Search was the biggest task of November, 81:00 on 9 days', all(['2026-11-03', '2026-11-09', '2026-11-15'], [['A', 9]]), NOV], ['matter', null, all(dec(15), [['A', 9, { meeting: true }]])]
  ],
  'work that moved from one task to another': [
    ['shift', 'Acme · Checkout went from 9:00 in 1–17 Nov to 27:00 in December so far', all(['2026-11-05', ...dec(1, 7, 13)], [['A', 9, CHECKOUT]])], ['shift', null, { ...all(['2026-11-05', ...dec(1)], [['A', 9, CHECKOUT]]), ...all(dec(7), [['A', 7.75, CHECKOUT], ['A', 1.25]]) }],
    ['shift', 'Nothing on Acme · Checkout in December so far, 18:00 in 1–17 Nov', { ...all(['2026-11-05', '2026-11-11'], [['A', 9, CHECKOUT]]), ...all(dec(1), [['A', 9, { task: 'Basket' }]]) }]
  ],
  'a new task': [
    ['fresh', 'Acme · Checkout took 8:00 in December so far, nothing from September to November', shared(dec(8), 'A', 8, CHECKOUT), { from: '2026-09' }], ['fresh', null, shared(dec(8), 'A', 7.75, CHECKOUT), { from: '2026-09' }],
    ['fresh', null, shared(['2026-10-08', '2026-12-08'], 'A', 8, CHECKOUT), { from: '2026-09' }], ['fresh', null, shared(dec(8), 'A', 8, CHECKOUT), { from: '2026-10' }]
  ],
  'a task that stopped': [
    ['idle', 'Nothing on Acme · Search since Mon 23 Nov, 108:00 in the eight weeks before', all(['2026-11-29', ...dec(1, 7, 13, 17)], [['A', 9, CHECKOUT]]), { from: '2026-09' }],
    ['idle', null, { ...all(dec(6), [['A', 9]]), ...all(dec(7, 13, 17), [['A', 9, CHECKOUT]]) }, { from: '2026-09' }],
    // Nothing at all is reported in December, so it is not this task that stopped.
    ['idle', null, { ...all(turns('2026-11', 'A').filter(date => date > '2026-11-12'), [['A', 9, CHECKOUT]]), ...all(datesOf('2026-12'), []) }, { from: '2026-09' }]
  ],
  'a task that stopped with its customer': [
    // Acme went from 36:00 to 9:00 because of it, and that is said once.
    ['idle', null, { ...all(dec(13), [['A', 9, CHECKOUT]]), ...all(['2026-11-29', ...dec(1, 7, 17)], [['E', 9]]) }, { from: '2026-09' }],
    ['change acme', 'Acme went from 36:00 in 1–17 Nov to 9:00 in December so far', { ...all(dec(13), [['A', 9, CHECKOUT]]), ...all(['2026-11-29', ...dec(1, 7, 17)], [['E', 9]]) }, { from: '2026-09' }]
  ],
  'days in a row on one task': [
    ['block', '5 workdays in a row went mostly to Acme · Search, 1–7 Dec', all(dec(2, 3, 6), [['A', 9]])], ['block', null, all(dec(3, 6), [['A', 9]])], ['block', null, { ...all(dec(2, 6, 8), [['A', 9]]), ...all(dec(3), []) }],
    ['block', '5 workdays in a row went mostly to Acme · Search, 1–7 Dec', { ...all(dec(2, 6), [['A', 9]]), ...all(dec(3), [['A', 4.5], ['B', 4.5]]) }], ['block', null, { ...all(dec(2, 6), [['A', 9]]), ...all(dec(3), [['A', 4.25], ['B', 4.75]]) }],
    ['block', null, { ...all(dec(2, 6), [['A', 9]]), ...all(dec(3), [['A', 4], ['B', 3], ['C', 2]]) }]
  ],
  'a hundred hours of a project that began here': [
    ['passed', 'Fabrikam / Audit passed 100:00 on Wed 9 Dec, counted since September', all([...turns('2026-10', 'C'), ...turns('2026-11', 'C'), ...dec(3, 9)], [['E', 9]]), { from: '2026-09' }], ['passed', null, all([...turns('2026-10', 'C'), ...turns('2026-11', 'C'), ...dec(3)], [['E', 9]]), { from: '2026-09' }],
    // It can be older than what is known.
    ['passed', null, all([...turns('2026-10', 'C'), ...turns('2026-11', 'C'), ...dec(3, 9)], [['E', 9]]), { from: '2026-10' }]
  ],
  'a report that is there twice': [
    ['twice', 'The same report is there twice on Wed 9 Dec: Globex · Migration, 3:00', all(dec(9), [['C', 3, FIXED], ['C', 3, FIXED], ['C', 3]])], ['twice', null, all(dec(9), [['C', 3, FIXED], ['C', 3.25, FIXED], ['C', 2.75]])], ['twice', null, all(dec(9), [['C', 0.75, FIXED], ['C', 0.75, FIXED], ['C', 7.5]])],
    ['twice', '2 reports in December are there twice, 6:00 in all', all(dec(8, 9), [['C', 3, FIXED], ['C', 3, FIXED], ['C', 3]])], ['twice', null, all(dec(9), [['C', 3, { comment: 'שוטף' }], ['C', 3, { comment: 'שוטף' }], ['C', 3]])],
    ['twice', null, all(dec(9), [['C', 3, { ...FIXED, from: '09:00', to: '12:00' }], ['C', 3, { ...FIXED, from: '13:00', to: '16:00' }], ['C', 3]])]
  ],
  'the same words again and again': [
    ['same', '“Tests” stands on 5 reports in December, 10:00 in all', shared(dec(2, 3, 6, 8, 9), 'A', 2, { comment: 'Tests' })], ['same', null, shared(dec(2, 3, 6, 8), 'A', 2.5, { comment: 'Tests' })], ['same', null, shared(dec(2, 3, 6, 8, 9), 'A', 1.5, { comment: 'Tests' })],
    ['same', null, shared(dec(2, 3, 6, 8, 9), 'A', 2, { comment: 'Weekly sync' })], ['same', null, shared(dec(2, 3, 6, 8, 9), 'A', 2, { comment: 'Tests', meeting: true })]
  ],
  'what a weekly meeting takes': [
    ['ritual', '“Team sync” has taken 18:00 since October, on 12 days', shared(monthsFrom('2026-10', '2026-12').flatMap(workdays).filter(date => weekday(date) === 4 && date <= TODAY), 'I', 1.5, SYNC), { from: '2026-10' }],
    ['ritual', '“Team sync” has taken 12:00 since October, on 8 days', shared(['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-11-05', '2026-11-12', '2026-11-19', '2026-12-03'], 'I', 1.5, SYNC), { from: '2026-10' }],
    ['ritual', null, shared(['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-11-05', '2026-11-12', '2026-12-03'], 'I', 2, SYNC), { from: '2026-10' }],
    // It has not been there in this month.
    ['ritual', null, shared(['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26'], 'I', 2, SYNC), { from: '2026-10' }],
    ['ritual', null, shared(monthsFrom('2026-10', '2026-12').flatMap(workdays).filter(date => weekday(date) === 4 && date <= TODAY), 'I', 0.75, SYNC), { from: '2026-10' }]
  ],
  'reports that do not say what was done': [
    ['blank', '4 of 13 reports in December have no comment', { ...all(dec(2, 8), [['B', 9, { comment: '' }]]), ...all(dec(3), [['C', 9, { comment: ' \u200f' }]]), ...all(dec(6), [['D', 9, { comment: '' }]]) }], ['blank', null, all(dec(2, 3, 6), [['B', 9, { comment: '' }]])],
    // One in ten.
    ['blank', '4 of 40 reports in December have no comment', { ...all(DAYS, [['A', 3], ['B', 3], ['C', 3]]), ...all(dec(1, 2), [['A', 3, { comment: '' }], ['B', 3, { comment: '' }], ['C', 3]]), ...all(dec(11), [['A', 1]]) }],
    ['blank', null, { ...all(DAYS, [['A', 3], ['B', 3], ['C', 3]]), ...all(dec(1, 2), [['A', 3, { comment: '' }], ['B', 3, { comment: '' }], ['C', 3]]), ...all(dec(11), [['A', 1], ['B', 1]]) }],
    ['blank', null, all(dec(2, 3, 6, 8), [['B', 9, { comment: undefined }]])], ['blank', '4 of 13 reports in December say only “שוטף”', all(dec(2, 3, 6, 8), [['B', 9, { comment: 'שוטף' }]])],
    ['blank', '4 of 13 reports in December say only “שוטף” or “ongoing”', { ...all(dec(2, 3, 6), [['B', 9, { comment: 'שוטף' }]]), ...all(dec(8), [['B', 9, { comment: 'ongoing' }]]) }],
    ['blank', '5 of 13 reports in December do not say what was done', { ...all(dec(2, 3, 6), [['B', 9, { comment: 'שוטף' }]]), ...all(dec(8, 9), [['B', 9, { comment: '' }]]) }], ['blank', null, all(dec(2, 3, 6, 8), [['B', 9, { comment: 'שוטף, export to Excel' }]])]
  ],
  'a weekday that is always shorter or longer': [
    ['weekday', 'Thursdays have 7:30 on average since October, the other days 9:00', every('2026-10-01', TODAY, 7.5, isThursday), { from: '2026-10' }], ['weekday', 'Thursdays have 8:00 on average since October, the other days 9:00', every('2026-10-01', TODAY, 8, isThursday), { from: '2026-10' }],
    ['weekday', null, every('2026-10-01', TODAY, 8.05, isThursday), { from: '2026-10' }],
    // Eight of them, and most of them alike.
    ['weekday', 'Thursdays have 7:30 on average since October, the other days 9:00', { ...every('2026-10-01', TODAY, 7.5, isThursday), ...all(['2026-10-01', '2026-10-08', '2026-10-15'], []) }, { from: '2026-10' }],
    ['weekday', null, { ...every('2026-10-01', TODAY, 7.5, isThursday), ...all(['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22'], []) }, { from: '2026-10' }],
    ['weekday', 'Thursdays have 7:46 on average since October, the other days 9:00', { ...every('2026-10-01', TODAY, 7.5, isThursday), ...all(['2026-10-01', '2026-10-08'], [['A', 9]]) }, { from: '2026-10' }],
    ['weekday', null, { ...every('2026-10-01', TODAY, 6, isThursday), ...all(['2026-10-01', '2026-10-08', '2026-10-15'], [['A', 9]]) }, { from: '2026-10' }],
    ['weekday', 'Mondays have 10:15 on average since October, the other days 9:00', every('2026-10-01', TODAY, 10.25, date => weekday(date) === 1), { from: '2026-10' }],
    // Two very short ones are no habit, and a shorter target is no short day.
    ['weekday', null, every('2026-10-01', TODAY, 1, date => ['2026-10-08', '2026-11-12'].includes(date)), { from: '2026-10' }],
    ['weekday', null, every('2026-10-01', TODAY, 7.5, isThursday), { from: '2026-10', patch: ({ days }) => ({ days: days.map(day => (weekday(day.date) === 4 ? { ...day, minWorkLog: 7.5 } : day)) }) }]
  ],
  'days far longer than usual': [
    ['long', '3 days in a row had 11:00 or more, 7–9 Dec', every(dec(7)[0], dec(9)[0], 11)], ['long', '3 days in a row had 10:30 or more, 10–14 Dec', { ...every(dec(10)[0], dec(13)[0], 12), ...every(dec(14)[0], dec(14)[0], 10.5) }],
    // A workday without a report ends the row, a weekend does not.
    ['long', '4 days of December had 11:00 or more, 9:00 is usual', { ...every(dec(6)[0], dec(10)[0], 11), ...all(dec(8), []) }], ['long', null, { ...every(dec(7)[0], dec(10)[0], 11), ...all(dec(8), []) }], ['long', '3 days in a row had 11:00 or more, 9–13 Dec', { ...every(dec(7)[0], dec(13)[0], 11), ...all(dec(8), []) }],
    ['long', null, every(dec(7)[0], dec(9)[0], 10.25)], ['long', null, every(dec(8)[0], dec(9)[0], 11)], ['long', '4 days of December had 11:00 or more, 9:00 is usual', every(dec(1)[0], dec(16)[0], 11, date => dec(2, 7, 9, 14).includes(date))],
    ['long', null, every(dec(1)[0], dec(16)[0], 11, date => dec(2, 7, 9).includes(date))],
    // Four in twenty-two are not many, and where days are short it still takes ten hours.
    ['long', null, every('2026-11-01', '2026-11-25', 11, date => ['2026-11-02', '2026-11-05', '2026-11-11', '2026-11-17'].includes(date)), NOV],
    ['long', '3 days in a row had 10:00 or more, 7–9 Dec', { ...every('2026-11-01', TODAY, 7.5), ...every(dec(7)[0], dec(9)[0], 10) }], ['long', null, { ...every('2026-11-01', TODAY, 7.5), ...every(dec(7)[0], dec(9)[0], 9.75) }]
  ],
  'a record': [
    ['record', 'Wed 9 Dec was the longest day since September, 12:00', every(dec(9)[0], dec(9)[0], 12), { from: '2026-09' }], ['record', null, every(dec(9)[0], dec(9)[0], 10.75), { from: '2026-09' }], ['record', null, every(dec(9)[0], dec(9)[0], 12), { from: '2026-10' }],
    ['record', null, { ...every(dec(9)[0], dec(9)[0], 12), ...every('2026-10-14', '2026-10-14', 11.5) }, { from: '2026-09' }], ['record', '6–12 Dec was the longest week since September, 50:00', every(dec(6)[0], dec(10)[0], 10), { from: '2026-09' }],
    ['record', null, every(dec(6)[0], dec(10)[0], 9.8), { from: '2026-09' }], ['record', 'November is the longest month since August, 209:00', every('2026-11-01', '2026-11-30', 9.5), { ...NOV, from: '2026-08' }], ['record', null, every('2026-11-01', '2026-11-30', 9.25), { ...NOV, from: '2026-08' }]
  ],
  'work on a day off': [
    ['off', 'Fri 11 Dec was a day off and has 4:00', all(dec(11), [['A', 4]])], ['off', null, all(dec(11), [['A', 3.75]])], ['off', '2 days off in December have reports, 5:00 in all', all(dec(11, 12), [['A', 2.5]])]
  ],
  'many customers on one day': [
    ['switching', '3 customers a day in December so far, 1 in 1–17 Nov', all(DAYS, [['A', 3], ['B', 3], ['C', 3]])], ['switching', null, all(DAYS, [['A', 5], ['B', 4]])],
    ['switching', '2.5 customers a day in December so far, 1 in 1–17 Nov', { ...all(DAYS, [['A', 5], ['B', 4]]), ...all(dec(1, 2, 3, 6, 7, 8, 9), [['A', 3], ['B', 3], ['C', 3]]) }],
    ['switching', null, { ...all(DAYS, [['A', 5], ['B', 4]]), ...all(dec(1, 2, 3, 6, 7), [['A', 3], ['B', 3], ['C', 3]]) }],
    ['switching', 'Wed 9 Dec had 5 customers', all(dec(9), [['A', 2], ['B', 2], ['C', 2], ['D', 2], ['E', 1]])], ['switching', null, all(dec(9), [['A', 2], ['B', 2], ['C', 2], ['D', 2], ['I', 1]])]
  ],
  'the part of the meetings': [
    ['meetings', 'Meetings took 25% of December so far, nothing in 1–17 Nov', shared(DAYS, 'A', 2.25, { meeting: true })],
    ['meetings', 'Meetings took 8% of December so far, nothing in 1–17 Nov', all(dec(7), [['A', 9, { meeting: true }]])], ['meetings', null, all(dec(7), [['A', 8.75, { meeting: true }], ['B', 0.25]])],
    ['meetings', null, shared([...workdays('2026-11'), ...workdays('2026-12')].filter(date => date <= TODAY), 'A', 13 / 6, { meeting: true })],
    ['meetings', null, shared(DAYS, 'A', 2.25, { meeting: true }), { patch: () => ({ calendar: false }) }],
    ['meetings', 'Meetings took 25% of December so far', shared(DAYS, 'A', 2.25, { meeting: true }), { patch: ({ month }) => ({ calendar: month === '2026-12' }) }],
    ['meetings', 'No meetings in December so far, 25% of 1–17 Nov', shared(workdays('2026-11').slice(0, 13), 'A', 2.25, { meeting: true })],
    ['meetings', 'Meetings grew from 10% in October to 15% in November and 20% in December so far', {
      ...shared(workdays('2026-10'), 'A', 0.9, { meeting: true }), ...shared(workdays('2026-11'), 'A', 1.35, { meeting: true }), ...shared(DAYS, 'A', 1.8, { meeting: true })
    }, { from: '2026-10' }]
  ],
  'meetings that are not reported': [
    ['open', '“Budget review” on Wed 16 Dec is not reported, 1:00', {}, { open: [{ date: '2026-12-16', minutes: 60, subject: 'Budget review' }] }], ['open', null, {}, { open: [{ date: '2026-12-16', minutes: 45, subject: 'Budget review' }] }],
    ['open', '3 meetings are not reported, 2:30 in all', {}, { open: [['2026-12-02', 60], ['2026-12-09', 60], ['2026-12-16', 30], ['2026-12-22', 60]].map(([date, minutes]) => ({ date: String(date), minutes: Number(minutes), subject: 'Review' })) }],
    ['open', null, {}, { open: null }]
  ],
  'goals': [
    ['goals behind', 'Acme / Web shop is 22:30 behind its goal', {}, { goals: [goal('A', 50)] }], ['goals behind', null, {}, { goals: [goal('A', 35)] }], ['goals behind', 'Nothing for Orchid yet, 23:24 of its goal are due', {}, { goals: [goal('O', 20)] }],
    ['goals behind', 'Acme / Web shop is 25:12 below its goal of November', {}, { ...NOV, goals: [goal('A', 40)] }], ['goals over', 'Acme / Web shop is 15:18 over its goal of 20:42', {}, { goals: [goal('A', 10)] }], ['goals over', null, {}, { goals: [goal('A', 20)] }],
    // A month that is over has no pace any more: 57:25 and 55:26 were the goal, and 54:00 are there.
    ['goals behind', 'Acme / Web shop is 3:25 below its goal of November', {}, { ...NOV, goals: [goal('A', 29)] }], ['goals behind', null, {}, { ...NOV, goals: [goal('A', 28)] }],
    ['goals over', 'Acme / Web shop is 6:29 over its goal of 47:31', {}, { ...NOV, goals: [goal('A', 24)] }], ['goals over', null, {}, { ...NOV, goals: [goal('A', 25)] }],
    ['goals over', 'Acme / Web shop is 4:57 over its goal of 31:03', {}, { goals: [goal('A', 15)] }], ['goals over', null, {}, { goals: [goal('A', 16)] }],
    ['goals sum', 'The goals of December add up to 110% of the hours', {}, { goals: [goal('A', 60), goal('B', 50)] }], ['goals sum', null, {}, { goals: [goal('A', 60), goal('B', 40)] }],
    ['goals behind', 'Acme / Web shop is 22:30 behind its goal, Contoso / Reports 19:48', {}, { goals: [goal('A', 50), goal('B', 40)] }], ['goals behind', '3 goals are behind, Acme / Web shop the most with 22:30', {}, { goals: [goal('A', 50), goal('B', 40), goal('C', 40)] }],
    ['goals behind', null, {}, { goals: null }], ['goals behind', null, {}, { goals: [goal('A', 50)], patch: ({ days }) => ({ days: days.slice(0, 20) }) }]
  ],
  'a cap that runs out': [
    ['cap', 'Acme / Web shop reaches its cap of 400:00 around 29 Dec at this pace, 30:00 are left', {}, { caps: [cap(400, 370, 75)] }], ['cap', null, {}, { caps: [cap(400, 280, 75)] }], ['cap', 'Acme / Web shop is 4:30 over its cap of 400:00', {}, { caps: [cap(400, 404.5, 75)] }],
    ['cap', 'Acme / Web shop has used up its cap of 400:00', {}, { caps: [cap(400, 400, 75)] }], ['cap', null, {}, { caps: [cap(400, 404.5, 0)] }], ['cap', null, {}, { caps: [cap(400, null, 75)] }], ['cap', null, {}, { caps: null }], ['cap', null, {}, { ...NOV, caps: [cap(400, 370, 75)] }],
    // The own hours of the last 20 workdays: 45:00.
    ['cap', 'Acme / Web shop reaches its cap of 400:00 around 6 Jan 2027 at your pace, 30:00 are left', {}, { caps: [{ ...cap(400, 370, 0), recent: undefined }] }],
    ['cap', 'Acme · Search is 4:30 over its cap of 400:00', {}, { caps: [{ ...cap(400, 404.5, 75), task: 'Search' }] }]
  ],
  'hours for days to come': [
    ['ahead', '9:00 are already reported for Sun 20 Dec', all(dec(20), [['A', 9]])], ['ahead', '2:00 are already reported for Sun 20 Dec', all(dec(20), [['A', 2]])], ['ahead', null, all(dec(20), [['A', 1.75]])], ['ahead', '18:00 are already reported for later days, the first is Sun 20 Dec', all(dec(20, 22), [['A', 9]])], ['ahead', null, all(dec(20), [['L', 9]])]
  ]
}
function goal(who: string, percent: number) {
  const { customer, project } = WHO[who]
  return { id: who, profileId: 'me', customer, project, percent, start: '2026-01-01', end: null }
}
function cap(hours: number, used: number | null, recent: number) {
  const { customer, project } = WHO.A
  return { customer, project, minutes: hours * 60, used: used === null ? null : used * 60, recent: { minutes: recent * 60, from: '2026-11-19', to: '2026-12-16' }, created: '2026-01-01' }
}
for (const [name, cases] of Object.entries(CASES)) test(name, () => {
  for (const [what, text, days, extra] of cases) {
    const found = find(findings(known(days, extra)), what)
    expect(found ? plain(found.text) : null, `${what} ${JSON.stringify(extra ?? '')} ${Object.keys(days).slice(0, 6)}`).toBe(text)
  }
})

// ---------- months by chance ----------
// Every sentence is taken apart again, and each of its numbers is added up a second time from the reports, by the words that stand there.

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], WEEK = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays']
/** The first and the last day of "December so far", "November 2025", "1–17 Nov", "29 Nov – 5 Dec", "Wed 9 Dec". */
function when(words: string, today: string): [from: string, to: string] {
  const month = /^([A-Z][a-z]+)(?: (\d{4}))?( so far)?$/.exec(words), at = month ? LONG.indexOf(month[1]) : -1
  if (month && at >= 0) { const dates = datesOf(`${month[2] ?? today.slice(0, 4)}-${two(at + 1)}`); return [dates[0], dates.at(-1)! < today ? dates.at(-1)! : today] }
  const day = (words: string, year: string) => { const [, date, name, own] = /(\d+) ([A-Z][a-z]{2})(?: (\d{4}))?$/.exec(words)!; return `${own ?? year}-${two(LONG.findIndex(long => long.startsWith(name)) + 1)}-${two(Number(date))}` }
  const [start, end = start] = words.split(/\s?–\s?/), last = day(end, today.slice(0, 4)), first = start === end ? last : /[A-Z]/.test(start) ? day(start, last.slice(0, 4)) : `${last.slice(0, 8)}${two(Number(start))}`
  // Without a year it is the last one there was: in January "1–17 Dec" is over.
  const back = (date: string) => (/\d{4}$/.test(words) || last <= today ? date : `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`)
  return [back(first), back(last)]
}
const T = String.raw`(\d+:\d\d)`, P = String.raw`(\d+)%`
/** What a sentence says beside what the reports say: pairs that have to be equal. */
function twoWays(found: Found, { rows: every, today, first, targetOf, known: { month, entries } }: World): [said: unknown, real: unknown][] {
  const text = plain(found.text), past = every.filter(({ date }) => date <= today && date >= first), own = past.filter(({ task }) => task !== 'חופשה'), outside = own.filter(({ category }) => category === 'client'), tasks = own.filter(({ task, meeting }) => task && !meeting), work = tasks.filter(({ category }) => category === 'client')
  const read = (pattern: string) => { const got = new RegExp(`^${pattern}$`).exec(text); return got ? got.slice(1) : null }, sum = (rows: InsightRow[]) => rows.reduce((all, { minutes }) => all + minutes, 0)
  const over = (words: string, rows = past) => { const [from, to] = when(words, today); return rows.filter(({ date }) => date >= from && date <= to) }, part = (some: InsightRow[], all: InsightRow[]) => String(Math.round((sum(some) * 100) / sum(all)))
  const placed = (name: string, rows: InsightRow[]) => rows.filter(({ customer, project, task }) => (name.includes(' · ') ? `${customer}${name.includes(' / ') ? ` / ${project}` : ''} · ${task}` : name.includes(' / ') ? `${customer} / ${project}` : found.who?.project ? project : customer) === name), days = (rows: InsightRow[]) => [...new Set(rows.map(({ date }) => date))].sort()
  const hours = (rows: InsightRow[]) => clock(sum(rows)), byDay = (date: string) => sum(past.filter(row => row.date === date)), dates = monthsFrom(first.slice(0, 7), month < today.slice(0, 7) ? month : today.slice(0, 7)).flatMap(datesOf).filter(date => date <= today)
  const inside = (list: string[], name: string) => list.filter(date => date.startsWith(name)), told = (found.days[0] ?? '').slice(0, 7), mean = (list: number[]) => list.reduce((all, value) => all + value, 0) / list.length
  const wrote = (words: string) => ({ comment = '' }: InsightRow) => (words.endsWith('…') ? comment.startsWith(words.slice(0, -1)) : comment === words)
  /** Whoever has begun with nothing in the months before was not there yet. */
  const began = first.slice(0, 7) < month ? past[0]?.date ?? '' : ''
  const all = (...pairs: [unknown, unknown][]) => pairs, no = (): never => { throw new Error(`Nobody can check: ${text}`) }
  let m: string[] | null
  switch (found.what) {
    case 'missing': {
      const name = found.id.slice(-7), gaps = datesOf(name).filter(date => date < today && date >= began && targetOf(date) > 0 && !every.some(row => row.date === date))
      if (/ since | in a row /.test(text)) { const [, since, from, to] = /since (.+),|report, (.+?) ?– ?(.+)$/.exec(text)!, end = since ? today : gaps.at(-1)!; expect(since ? when(since, today)[0] : from && to ? when(`${from}–${to}`, today).join() : '', text).toBe(since ? past.at(-1)!.date : `${gaps[0]},${gaps.at(-1)}`); expect(dates.filter(date => date >= gaps[0] && date < (since ? end : `${end}~`) && targetOf(date) > 0), text).toEqual(gaps) }
      return all([found.days, gaps], [found.value, gaps.length], [new RegExp(gaps.length === 1 ? 'has no report$' : gaps.length < 4 ? ' and .* have no report$' : `(^|, )${gaps.length} workdays`).test(text), true])
    }
    case 'short': {
      const name = found.id.slice(-7), done = inside(dates, name).filter(date => date < today), short = done.filter(date => targetOf(date) > 0 && byDay(date) > 0 && byDay(date) < targetOf(date)), target = done.filter(date => byDay(date) > 0).reduce((all, date) => all + targetOf(date), 0)
      if ((m = read(`.+ has only ${T}, ${T} below the target`))) return all([found.days, short], [m, [clock(byDay(short[0])), clock(targetOf(short[0]) - byDay(short[0]))]])
      const behind = target - done.reduce((all, date) => all + byDay(date), 0), lost = short.reduce((all, date) => all + targetOf(date) - byDay(date), 0)
      if ((m = read(`.+ miss ${T}, other days make up ${T} of it`))) return all([found.days, short], [m, [clock(lost), clock(lost - behind)]], [lost > behind, true])
      return (m = read(`.+ is ${T} below the target.*`)) ? all([found.days, short], [[m[0], m[0]], [clock(behind), clock(lost)]]) : no()
    }
    case 'over': {
      const done = inside(dates, found.id.slice(-7)).filter(date => date < today && date >= began), off = done.filter(date => !targetOf(date)).reduce((all, date) => all + byDay(date), 0)
      m = read(`.+ is ${T} above the target(?: so far)?(?:, (?:because of )?${T}(?: of it)? on days off)?`)
      return m ? all([m[0], clock(done.reduce((all, date) => all + byDay(date) - targetOf(date), 0))], [m[1] ?? clock(off), clock(off)]) : no()
    }
    case 'complete': { const due = datesOf(found.id.slice(-7)).filter(date => targetOf(date) > 0 && date >= began); return all([text.split(' ')[1], String(due.length)], [due.every(date => byDay(date) > 0), true]) }
    case 'total': return (m = read(`${T} in (.+), ${T} (less|more) than in (.+)`)) ? all([m[0], hours(over(m[1]))], [m[2], clock(Math.abs(sum(over(m[1])) - sum(over(m[4]))))], [m[3], sum(over(m[1])) < sum(over(m[4])) ? 'less' : 'more']) : no()
    case 'share': {
      if ((m = read(`(.+) took ${P} of (.+), as in (.+)`))) return all([m[1], part(placed(m[0], over(m[2])), over(m[2]))], [m[1], part(placed(m[0], over(m[3])), over(m[3]))])
      if ((m = read(`(.+) took ${P} of (.+), nothing in (.+)`))) return all([m[1], part(placed(m[0], over(m[2])), over(m[2]))], [0, placed(m[0], over(m[3])).length])
      if ((m = read(`(.+) took ${P} of (.+), ${P} of (.+)`))) return all([m[1], part(placed(m[0], over(m[2])), over(m[2]))], [m[3], part(placed(m[0], over(m[4])), over(m[4]))])
      return (m = read(`(.+) took ${P} of (.+)`)) ? all([m[1], part(placed(m[0], over(m[2])), over(m[2]))]) : no()
    }
    case 'change': case 'shift': {
      const from = found.what === 'shift' ? work : outside
      if ((m = read(`(.+) went from ${T} in (.+) to ${T} in (.+)`))) return all([m[1], hours(placed(m[0], over(m[2], from)))], [m[3], hours(placed(m[0], over(m[4], from)))])
      if ((m = read(`Nothing (?:for|on) (.+) in (.+), ${T} in (.+)`))) return all([0, placed(m[0], over(m[1], from)).length], [m[2], hours(placed(m[0], over(m[3], from)))])
      if ((m = read(`(.+) took ${T} in (.+), nothing in (.+)`))) return all([m[1], hours(placed(m[0], over(m[2], from)))], [0, placed(m[0], over(m[3], from)).length])
      return (m = read(`(.+) (?:grew|fell) from ${T} in (.+) to ${T} in (.+) and ${T} in (.+)`)) ? all([m[1], hours(placed(m[0], over(m[2], from)))], [m[3], hours(placed(m[0], over(m[4], from)))], [m[5], hours(placed(m[0], over(m[6], from)))]) : no()
    }
    // Nobody knows what was before the first month that is there, so that month is named.
    case 'new': case 'fresh': {
      const from = found.what === 'new' ? outside : work
      if (!(m = read(`(.+) took ${T} in (.+), nothing from (.+) to (.+)`))) return no()
      return all([m[1], hours(placed(m[0], over(m[2], from)))], [0, placed(m[0], from).filter(({ date }) => date < when(m![2], today)[0]).length], [when(m[3], today)[0], first], [when(m[4], today)[1], shiftDay(when(m[2], today)[0], -1)])
    }
    case 'back': {
      if (!(m = read(`(.+) came back on (.+) after (\\d+) weeks, ${T}(?: so far)?`))) return no()
      const mine = placed(m[0], outside), [at] = when(m[1], today), before = days(mine).filter(date => date < at).at(-1)!
      return all([mine.some(({ date }) => date === at), true], [m[2], String(Math.floor((Date.parse(at) - Date.parse(before)) / 604_800_000))], [m[3], hours(mine.filter(({ date }) => date >= at && date.startsWith(at.slice(0, 7))))])
    }
    case 'quiet': case 'idle': {
      if (!(m = read(`Nothing (?:for|on) (.+) since (.+), ${T} in the eight weeks before`))) return no()
      const mine = placed(m[0], found.what === 'idle' ? work : outside), [last] = when(m[1], today), from = new Date(Date.parse(last) - 55 * 86_400_000).toISOString().slice(0, 10)
      return all([days(mine).at(-1), last], [m[2], hours(mine.filter(({ date }) => date >= from))], [days(own.filter(({ date }) => date > last)).length >= 10, true])
    }
    case 'internal': case 'meetings': {
      const some = (words: string) => part(over(words, own).filter(row => (found.what === 'meetings' ? row.meeting : row.category === 'internal')), over(words))
      if ((m = read(`No (?:meetings|internal work) in (.+), ${P} of (.+)`))) return all([0, sum(over(m[0], own).filter(row => (found.what === 'meetings' ? row.meeting : row.category === 'internal')))], [m[1], some(m[2])])
      if ((m = read(`Meetings grew from ${P} in (.+) to ${P} in (.+) and ${P} in (.+)`))) return all([m[0], some(m[1])], [m[2], some(m[3])], [m[4], some(m[5])])
      if ((m = read(`.+ took ${P} of (.+), as in (.+)`))) return all([m[0], some(m[1])], [m[0], some(m[2])])
      if ((m = read(`.+ took ${P} of (.+), (?:${P} of|nothing in) (.+)`))) return all([m[0], some(m[1])], [m[2] ?? '0', some(m[3])])
      return (m = read(`.+ took ${P} of (.+)`)) ? all([m[0], some(m[1])]) : no()
    }
    case 'nobody': return (m = read(`${T} of (.+) belong to no customer`)) ? all([m[0], hours(over(m[1]).filter(({ category }) => category === 'unknown'))]) : no()
    case 'matter': {
      if ((m = read(`(.+) took ${P} of (.+), ${T}`))) return all([m[1], part(placed(m[0], over(m[2], work)), over(m[2]))], [m[3], hours(placed(m[0], over(m[2], work)))])
      if (!(m = read(`(.+) (?:is|was) the biggest task of (.+), ${T} on (\\d+) days?`))) return no()
      const mine = placed(m[0], over(m[1], work))
      return all([m[2], hours(mine)], [m[3], String(days(mine).length)])
    }
    case 'block': {
      if (!(m = read(`(\\d+) workdays in a row went mostly to (.+), (.+)`))) return no()
      const [from, to] = when(m[2], today), due = dates.filter(date => date >= from && date <= to && targetOf(date) > 0)
      return all([m[0], String(due.length)], [due.every(date => sum(placed(m![1], tasks.filter(row => row.date === date))) * 2 >= byDay(date)), true])
    }
    case 'passed': {
      if (!(m = read(`(.+) passed ${T} on (.+), counted since (.+)`))) return no()
      const mine = placed(m[0], outside).filter(({ project }) => project === found.who!.project), [at] = when(m[2], today), upTo = (date: string) => sum(mine.filter(row => row.date <= date)), mark = Number(m[1].split(':')[0]) * 60
      return all([when(m[3], today)[0], first], [upTo(at) >= mark, true], [upTo(at) - sum(mine.filter(({ date }) => date === at)) < mark, true], [mark % 6000, 0])
    }
    case 'same': case 'ritual': {
      m = read(`“(.+)” stands on (\\d+) reports in (.+), ${T} in all`)
      if (m) { const mine = over(m[2], own).filter(wrote(m[0])); return all([m[1], String(mine.length)], [m[3], hours(mine)]) }
      if (!(m = read(`“(.+)” has taken ${T} since (.+), on (\\d+) days`))) return no()
      const mine = own.filter(wrote(m[0])).filter(({ date }) => date.slice(0, 7) <= found.days.at(-1)!.slice(0, 7))
      return all([m[1], hours(mine)], [m[3], String(days(mine).length)], [when(m[2], today)[0], first])
    }
    case 'blank': {
      if (!(m = read(`(\\d+) of (\\d+) reports in (.+?) (have no comment|do not say what was done|say only .+)`))) return no()
      const mine = over(m[2], own), empty = mine.filter(({ comment }) => !comment).length, hollow = mine.filter(({ comment }) => comment === 'שוטף').length
      return all([m[1], String(mine.length)], [m[0], String(m[3].startsWith('have') ? empty : m[3].startsWith('say') ? hollow : empty + hollow)], [m[3].startsWith('say') ? empty : 0, 0])
    }
    case 'twice': return all([found.days.every(date => { const list = own.filter(row => row.date === date && row.comment).map(({ customer, project, task, minutes, comment }) => [customer, project, task, minutes, comment].join()); return new Set(list).size < list.length }), true])
    case 'weekday': {
      if (!(m = read(`(.+) have ${T} on average since (.+), the other days ${T}`))) return no()
      const sure = dates.filter(date => { const entry = entries[date.slice(0, 7)]; return date < today && targetOf(date) > 0 && byDay(date) > 0 && entry?.state === 'ready' && entry.data.holidaysKnown }), at = WEEK.indexOf(m[0])
      return all([m[1], clock(mean(sure.filter(date => weekday(date) === at).map(byDay)))], [m[3], clock(mean(sure.filter(date => weekday(date) !== at).map(byDay)))], [when(m[2], today)[0], first])
    }
    case 'long': {
      m = read(`(\\d+) days (?:in a row|of .+) had ${T} or more, (.+)`)
      return m ? all([m[0], String(found.days.length)], [m[1], clock(Math.min(...found.days.map(byDay)))], [found.days.every(date => targetOf(date) > 0 && date.startsWith(told)), true], [/ in a row /.test(text) ? dates.filter(date => date >= found.days[0] && date <= found.days.at(-1)! && targetOf(date) > 0) : found.days, found.days]) : no()
    }
    case 'record': {
      if (!(m = read(`(.+) (?:is|was) the longest (?:month|week|day) since (.+), ${T}`))) return no()
      const start = found.days[0]?.slice(0, 7) ?? found.id.slice(-7)
      return all([m[2], hours(over(m[0]))], [when(m[1], today)[0], first], [found.before !== null && found.before < found.value!, true], [start >= first.slice(0, 7), true])
    }
    case 'off': return (m = read(`(?:(\\d+) days off in .+ have reports, ${T} in all|.+ was a day off and has ${T})`)) ? all([m[1] ?? m[2], clock(found.days.reduce((all, date) => all + byDay(date), 0))], [m[0] ?? '1', String(found.days.length)], [found.days.some(date => targetOf(date) > 0), false]) : no()
    case 'switching': {
      const perDay = (words: string) => { const mine = over(words, outside); return String(Math.round(mean(days(mine).map(date => new Set(mine.filter(row => row.date === date).map(({ customer }) => customer)).size)) * 10) / 10) }
      if ((m = read('([\\d.]+) customers a day in (.+), ([\\d.]+) in (.+)'))) return all([m[0], perDay(m[1])], [m[2], perDay(m[3])])
      if ((m = read('([\\d.]+) customers a day in (.+)'))) return all([m[0], perDay(m[1])])
      return (m = read('(.+) had (\\d+) customers')) ? all([m[1], perDay(m[0])]) : no()
    }
    case 'ahead': return (m = read(`${T} are already reported for .+`)) ? all([m[0], hours(every.filter(({ date, task }) => date > today && task !== 'חופשה'))]) : no()
    // What comes from elsewhere has its own cases above, and its sums are tested where they are made.
    case 'open': case 'goals': case 'cap': return all([/\d/.test(text), true])
  }
}
/** Two of one group about the same name would say the same thing. */
const GROUPS = [['share', 'change', 'new', 'back', 'quiet'], ['matter', 'shift', 'fresh', 'idle', 'block'], ['short', 'over', 'total', 'record'], ['missing', 'complete'], ['same', 'ritual']]
const firstKnown = ({ entries, month, today }: Known) => { let at = month < today.slice(0, 7) ? month : today.slice(0, 7), n = 0; for (; n < 6 && entries[at]?.state === 'ready'; n++) at = earlier(at, 1); return `${earlier(at, -1)}-01` }

/** The same person, who began in the middle of the shown month or of the one before it. */
function begun(made: World, seed: number): World {
  const from = `${earlier(made.known.month, seed % 2)}-${two(8 + (seed % 12))}`, later = <T extends { date: string }>(rows: T[]) => rows.filter(({ date }) => date >= from)
  const entries = Object.fromEntries(Object.entries(made.known.entries).map(([month, entry]) => [month, entry.state === 'ready' ? { ...entry, data: { ...entry.data, rows: later(entry.data.rows), ...(entry.data.reported ? { reported: entry.data.reported.filter(date => date >= from) } : {}) } } : entry]))
  return { ...made, rows: later(made.rows), known: { ...made.known, entries } }
}
test('in months by chance every number of every sentence is in the reports, and nothing is said twice', () => {
  const seen = new Map<string, number>()
  for (let seed = 1; seed <= 180; seed++) {
    const made = seed > 150 ? begun(world(seed), seed) : world(seed), { known, today } = made, list = findings(known)
    made.first = firstKnown(known)
    for (const found of list) {
      const about = `seed ${seed}, ${today}: ${plain(found.text)}`
      seen.set(found.what, (seen.get(found.what) ?? 0) + 1)
      expect(found.text, about).not.toMatch(/NaN|undefined|null|Infinity|-\d|!|\s\s|\bconsider\b|(?<!\d)0:00/)
      expect(plain(found.text).length, about).toBeLessThanOrEqual(120)
      expect(found.text, about).toMatch(/\d|has no report/)
      expect([found.value, found.before].every(value => value === null || Number.isFinite(value)), about).toBe(true)
      expect(!!found.question !== !!found.day || found.what === 'long', about).toBe(true)
      expect(Number.isInteger(found.weight) && found.weight >= 0 && found.weight <= 100, about).toBe(true)
      expect(found.days, about).toEqual([...new Set(found.days)].sort())
      for (const [said, real] of twoWays(found, made)) expect(said, about).toEqual(real)
    }
    expect(list.map(({ weight }) => weight), `seed ${seed}`).toEqual(list.map(({ weight }) => weight).sort((a, b) => b - a))
    expect(new Set(list.map(({ id }) => id)).size, `seed ${seed}`).toBe(list.length)
    for (const group of GROUPS) {
      const names = list.filter(({ what }) => group.includes(what)).map(({ what, who, id }) => (who ? [who.customer, who.project, who.task].join('/') : what === 'missing' || what === 'complete' ? id.slice(-7) : what === 'record' && !/record \d{4}-\d\d$/.test(id) ? id : group[0] === 'same' ? id.slice(id.indexOf(' ')) : ''))
      expect(new Set(names).size, `seed ${seed}: ${list.map(({ text }) => plain(text)).join(' | ')}`).toBe(names.length)
    }
    for (const what of new Set(list.map(({ what }) => what))) expect(list.filter(found => found.what === what).length, `seed ${seed} ${what}`).toBeLessThanOrEqual(2)
  }
  // The months by chance are only worth something when most of it happens in them.
  expect([...seen.keys()].sort()).toEqual(['ahead', 'back', 'blank', 'block', 'cap', 'change', 'complete', 'fresh', 'goals', 'idle', 'internal', 'long', 'matter', 'meetings', 'missing', 'new', 'nobody', 'off', 'open', 'over', 'passed', 'quiet', 'record', 'ritual', 'same', 'share', 'shift', 'short', 'switching', 'total', 'twice', 'weekday'])
})

/** A month without data, in every way there is. */
const AWAY = [(entries: Known['entries'], month: string) => ({ ...entries, [month]: { state: 'error' as const } }), (entries: Known['entries'], month: string) => Object.fromEntries(Object.entries(entries).filter(([name]) => name !== month))]
test('a month that did not load is no month without hours', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { known } = world(seed), months = Object.keys(known.entries).filter(month => month <= known.month)
    for (const [i, month] of months.entries()) {
      const later = { ...known, entries: Object.fromEntries(Object.entries(known.entries).filter(([name]) => name > month)) }, list = findings({ ...known, entries: AWAY[(seed + i) % 2](known.entries, month) })
      // Whatever lies behind it cannot be compared with, so the months begin after it.
      expect(list, `seed ${seed} without ${month}`).toEqual(findings(later))
      if (month === known.month) expect(list, `seed ${seed} without ${month}`).toEqual([])
      const name = LONG[Number(month.slice(5)) - 1]
      expect(list.map(({ text, question }) => `${plain(text)} ${question}`).join('\n'), `seed ${seed} without ${month}`).not.toMatch(new RegExp(`\\b(?:${name}|\\d ${name.slice(0, 3)})\\b(?! 20)`))
    }
  }
})
/** What is only true when it is known who each customer is. */
const NAMED = ['share', 'change', 'new', 'back', 'quiet', 'internal', 'nobody', 'shift', 'fresh', 'idle', 'passed', 'switching']
test('where the customers of a month did not load nobody is new, gone, more or less, and everything else is said', () => {
  let count = 0
  for (let seed = 1; seed <= 40; seed++) {
    const { known } = world(seed), names = (list: Found[]) => list.filter(({ what, id }) => NAMED.includes(what) || id === 'goals behind' || id === 'goals over'), about = (list: Found[]) => list.map(({ text }) => text)
    const plainly = findings(known), told = see(known)!.month
    for (const [month, entry] of Object.entries(known.entries)) {
      if (entry.state !== 'ready') continue
      const list = findings({ ...known, entries: { ...known.entries, [month]: { ...entry, data: { ...entry.data, namesKnown: false } } } }), where = `seed ${seed}, no names in ${month}`
      count += names(plainly).length - names(list).length
      if (month === told) expect(names(list), where).toEqual([])
      // As if the months began after it. What is no longer compared can leave room for a share of the same customer.
      if (month < told) for (const text of about(names(list).filter(({ what }) => what !== 'goals'))) expect(about(findings({ ...known, entries: Object.fromEntries(Object.entries(known.entries).filter(([name]) => name > month)) })), where).toContain(text)
      if (month > told) expect(names(list).filter(({ what }) => what === 'quiet' || what === 'idle'), where).toEqual([])
      // Of one task one thing is said, and without its customer's share that can be another one.
      for (const { what, who, text } of plainly.filter(found => !names([found]).length && found.what !== 'cap')) if (what !== 'block' || !list.some(found => found.what === 'matter' && found.who?.task === who?.task)) expect(about(list), where).toContain(text)
    }
  }
  expect(count).toBeGreaterThan(100)
})
test('it does not matter in which order the reports come', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { known } = world(seed), random = dice(seed), mixed = Object.fromEntries(Object.entries(known.entries).map(([month, entry]) => [month, entry.state === 'ready' ? { ...entry, data: { ...entry.data, rows: entry.data.rows.map(row => ({ row, at: random() })).sort((a, b) => a.at - b.at).map(({ row }) => row) } } : entry]))
    expect(findings({ ...known, entries: mixed }), `seed ${seed}`).toEqual(findings(known))
  }
})
test('the app itself understands every question', () => {
  const ask = (list: Found[], places: Pick<InsightRow, 'customer' | 'project' | 'task'>[], today: string, about: string) => {
    const routes = [...new Map(places.map(place => [[place.customer, place.project, place.task].join(), place])).values()].filter(({ customer }) => customer).map(({ customer, project, task = customer }, i): Route => ({ id: String(i), taskId: i + 1, taskValue: '', name: task, projectName: project, customerName: customer, alias: '', issue: '', label: '' }))
    for (const { question, who } of list.filter(({ question }) => question)) {
      const read = plainQuestion(question, today, routes)
      expect(read && 'look' in read ? '' : question, about).toBe('')
      if (!read || !('look' in read) || !who || /^(?:Hours by|How are)/.test(question)) continue
      const { customers, projects, tasks } = read.look
      expect(customers, `${about}: ${question}`).toEqual([who.customer])
      // A project that is called "Reports" is a word of the question, so all of its customer is shown.
      if (who.task || (who.project && who.project !== who.customer && who.project !== 'Reports')) expect(tasks.length + projects.length, `${about}: ${question}`).toBeGreaterThan(0)
    }
  }
  for (let seed = 1; seed <= 150; seed++) { const { known, rows, today } = world(seed); ask(findings(known), [...rows, ...(known.caps ?? [])], today, `seed ${seed}`) }
  for (const today of ['2026-12-03', TODAY, '2026-12-31']) {
    const entries = entriesOf(today), list = findings({ entries, today, month: '2026-12' })
    expect(list.length, today).toBeGreaterThanOrEqual(4)
    ask(list, Object.values(entries).flatMap(entry => (entry.state === 'ready' ? entry.data.rows : [])), today, today)
  }
})
test('of many caps the two most urgent ones are said', () => {
  const caps = [['Search', 370], ['Export', 404], ['Import', 401], ['Login', 100], ['Reports', 380]].map(([project, used]) => ({ ...cap(400, Number(used), 75), project: String(project) })), all = known({}, { caps })
  expect(findings(all).filter(({ what }) => what === 'cap').map(({ who }) => who!.project)).toEqual(['Export', 'Import'])
})

test('nothing is known without the months, and nothing is said about an empty one', () => {
  expect(findings({ entries: {}, month: '2026-12', today: TODAY })).toEqual([])
  expect(findings({ entries: { '2026-12': { state: 'error' } }, month: '2026-12', today: TODAY })).toEqual([])
  // The first workday of somebody new.
  const first = monthOf('2026-12', { '2026-12-01': [] }, '2026-12-01')
  expect(findings({ entries: { '2026-12': { state: 'ready', data: first } }, month: '2026-12', today: '2026-12-01' })).toEqual([])
  // A month to come is no month without reports, and the present one is told in its place.
  const { entries } = known({ '2026-12-09': [] }), later = { ...entries, '2027-01': { state: 'ready' as const, data: monthOf('2027-01', {}, TODAY) } }
  expect(findings({ entries: later, month: '2027-01', today: TODAY }).map(({ text }) => plain(text))).toEqual(findings({ entries, month: '2026-12', today: TODAY }).map(({ text }) => plain(text)))
})

test('whatever is missing in the data, no sentence is broken', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const { known } = world(seed), random = dice(seed), chance = (part: number) => random() < part, only = chance(0.3) ? CLIENTS[seed % CLIENTS.length] : '', bare = chance(0.3)
    const entries = Object.fromEntries(Object.entries(known.entries).map(([month, entry]) => {
      if (entry.state !== 'ready') return [month, entry]
      const { data } = entry, rows = data.rows.filter(() => !only || chance(0.4)).map((row): InsightRow => ({
        ...row, ...(only ? { customer: only, project: chance(0.5) ? only : '', category: 'client' } : {}), ...(bare ? { task: undefined, comment: undefined } : {}),
        ...(chance(0.05) ? { minutes: [0, Number.NaN, -30, 1, 26 * 60][Math.floor(random() * 5)] } : {}), ...(chance(0.03) ? { customer: '  ', project: '' } : {}), ...(chance(0.03) ? { comment: '"Quoted" “words” \u200f and a very long sentence without any end at all' } : {})
      }))
      return [month, { ...entry, data: { ...data, rows, days: chance(0.2) ? data.days.slice(0, 9) : chance(0.1) ? [] : data.days, holidaysKnown: chance(0.3) ? undefined : data.holidaysKnown, ...(chance(0.3) ? { reported: undefined } : {}) } }]
    })), list = findings({ ...known, entries: entries as Known['entries'] })
    for (const { text, question, value, before } of list) {
      expect(`${text} ${question}`, `seed ${seed}`).not.toMatch(/NaN|undefined|null|Infinity|(?<=\s)-\d|\s\s/)
      expect([value, before].every(one => one === null || Number.isFinite(one)), `seed ${seed}: ${text}`).toBe(true)
    }
  }
})
