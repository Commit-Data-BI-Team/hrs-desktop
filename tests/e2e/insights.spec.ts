import { expect, test } from '@playwright/test'
import { clock } from '../../src/clock'
import { monthGoals, workDays, type Commitment, type Goal, type OwnTime } from '../../src/commitments'
import { createMonthLoader, type Lane, type MonthEntries } from '../../src/monthLoader'
import {
  FACT_RE,
  barTip,
  buildModel,
  buildTips,
  chartBasis,
  compare,
  compareHours,
  dayText,
  droppedProjects,
  goalsFor,
  hoursShort,
  missingReason,
  paceText,
  pickOrder,
  projectLines,
  projectNames,
  shareText,
  sharedWithMe,
  stretchName,
  type MonthState
} from '../../src/monthModel'
import {
  monthDays,
  recentMonths,
  summarize,
  type InsightMonth,
  type InsightRow
} from '../../src/personalInsights'
import { getSharedProjectKey, type SharedProjectSourceEntry } from '../../src/sharedProjects'

// February 2026 starts on a Sunday: 20 Sunday-Thursday days, 180 hours at 9h.
const month = '2026-02'
const d = (n: number) => `${month}-${String(n).padStart(2, '0')}`
const commit = (x: Partial<Commitment> = {}): Commitment => ({
  id: 'c1', profileId: 'p1', customer: 'Acme', project: 'Platform', percent: 40,
  start: '2026-01-01', end: null, ...x
})
const time = (n: number, minutes: number, customer = 'Acme', project = 'Platform'): OwnTime =>
  ({ date: d(n), customer, project, minutes })
const goals = (today: string, commitments: Commitment[], rows: OwnTime[] = []) =>
  monthGoals(month, today, commitments, [], [], rows)

test('working days are Sunday to Thursday, minus holidays, with HRS minimums over the 9h fallback', () => {
  const plain = workDays(month, [], [])
  expect(plain).toHaveLength(20)
  expect(plain.reduce((sum, x) => sum + x.minutes, 0)).toBe(180 * 60)

  const work = workDays(month, [
    { date: d(3), minWorkLog: 0 },
    { date: d(4), minWorkLog: 4.5 },
    { date: d(5), minWorkLog: 9, isHoliday: true },
    { date: d(6), minWorkLog: 9 },
    { date: d(8), minWorkLog: -1 },
    { date: d(9), minWorkLog: Number.NaN }
  ], [d(10)])
  const minutes = (n: number) => work.find(x => x.date === d(n))?.minutes
  expect(work).toHaveLength(17)
  expect([3, 5, 6, 10].map(minutes)).toEqual([undefined, undefined, undefined, undefined])
  expect([4, 8, 9, 11].map(minutes)).toEqual([270, 540, 540, 540])

  const leap = workDays('2028-02', [], [])
  expect(leap).toHaveLength(21)
  expect(leap[leap.length - 1].date).toBe('2028-02-29')
  expect(workDays('2026-13', [], [])).toEqual([])
})

test('40% of a 180-hour month is a 72-hour goal, and 45 logged hours leave three working days', () => {
  const rows = [1, 2, 3, 4, 5, 8, 9, 10, 11].map(n => time(n, 300))
  expect(goals(d(12), [commit()], rows)).toEqual([{
    key: getSharedProjectKey('Acme', 'Platform'), customer: 'Acme', project: 'Platform',
    percent: 40, target: 72 * 60, expected: 36 * 60, actual: 45 * 60, future: 0,
    daysLeft: 3, status: 'Ahead'
  }])
})

test('planned ahead is only time really reported after today, on covered dates of the month', () => {
  // No future reports means nothing planned ahead, whatever is left of the target.
  expect(goals(d(12), [commit()])[0]).toMatchObject({ target: 4320, expected: 2160, actual: 0, future: 0 })
  expect(monthGoals('2026-12', '2026-12-17', [commit()], [], [], [])[0]).toMatchObject({
    target: 4968, expected: 2808, actual: 0, future: 0
  })

  const rows = [
    time(12, 120), // today: logged
    time(13, 90), // a Friday after today, covered: planned ahead
    time(16, 240), // covered: planned ahead
    time(22, 300), // after the commitment ended: neither
    time(17, 200, 'Globex', 'Data'), // another project
    { ...time(1, 480), date: '2026-03-02' } // another month
  ]
  expect(goals(d(12), [commit({ end: d(19) })], rows)[0]).toMatchObject({
    target: 3240, expected: 2160, actual: 120, future: 330, status: 'Behind'
  })

  // Future reports never count as logged time, pace or completion.
  expect(goals(d(12), [commit()], [time(16, 4320)])[0]).toMatchObject({
    actual: 0, future: 4320, daysLeft: 8, status: 'Behind'
  })
})

test('pace has a real tolerance and the unfinished share of today is never behind', () => {
  const status = (today: string, minutes: number) =>
    goals(today, [commit()], minutes ? [time(1, minutes)] : [])[0].status
  expect(status(d(1), 0)).toBe('On track')
  expect(status(d(12), 2040)).toBe('On track')
  expect(status(d(12), 1700)).toBe('Behind')
  expect(status(d(12), 2400)).toBe('Ahead')
  expect(status(d(12), 4320)).toBe('Complete')
  // A finished month has no tolerance: 70h of a 72h goal is Behind, not Complete.
  expect(status('2026-03-01', 4320)).toBe('Complete')
  expect(status('2026-03-01', 4200)).toBe('Behind')
  expect(status('2026-03-01', 4000)).toBe('Behind')
})

test('the HRS calendar of the month sets the target and the size of a remaining day', () => {
  const days = [{ date: d(3), minWorkLog: 0 }, { date: d(4), minWorkLog: 4.5 }]
  expect(monthGoals(month, d(1), [commit()], days, [d(10)], [])[0]).toMatchObject({
    target: 3780, expected: 216, actual: 0, future: 0, daysLeft: 7.2, status: 'On track'
  })
})

test('a mid-month start is scheduled, then counts only covered dates, weekends included', () => {
  const later = commit({ start: d(15), percent: 50 })
  expect(goals(d(10), [later], [time(9, 120)])[0]).toMatchObject({
    percent: 50, target: 2700, expected: 0, actual: 0, future: 0, daysLeft: 5,
    status: 'Starts later'
  })
  const rows = [time(9, 120), time(15, 300), time(20, 60), time(23, 500)]
  expect(goals(d(22), [later], rows)[0]).toMatchObject({
    target: 2700, expected: 1620, actual: 360, future: 500, daysLeft: 4.3, status: 'Behind'
  })
})

test('a percentage change keeps one goal, prorated by date and rounded once', () => {
  const split = [commit({ id: 'a', end: d(14) }), commit({ id: 'b', percent: 60, start: d(15) })]
  expect(goals(d(10), split)).toHaveLength(1)
  expect(goals(d(10), split)[0]).toMatchObject({ percent: 40, target: 5400, expected: 1728, future: 0 })
  expect(goals(d(16), split)[0]).toMatchObject({ percent: 60, target: 5400, expected: 2808, future: 0 })
  expect(goals('2026-03-05', split)[0]).toMatchObject({ percent: 60, expected: 5400, future: 0 })

  const upcoming = [
    commit({ id: 'x', percent: 30, start: d(8), end: d(14) }),
    commit({ id: 'y', percent: 50, start: d(15) })
  ]
  expect(goals(d(2), upcoming)[0]).toMatchObject({ percent: 30, target: 3510, status: 'Starts later' })

  const odd = commit({ percent: 33, start: d(1), end: d(3) })
  expect(goals(d(2), [odd])[0]).toMatchObject({ target: 535, expected: 356, future: 0 })

  // Centi-percent rates add up exactly: 540 x (33.33% + 14.17%) is 256.5, rounded once to 257.
  const cents = [
    commit({ id: 'a', percent: 33.33, start: d(1), end: d(1) }),
    commit({ id: 'b', percent: 14.17, start: d(2), end: d(2) })
  ]
  expect(goals(d(2), cents)[0]).toMatchObject({ percent: 14.17, target: 257, expected: 257 })
})

test('overlapping rows for one project never count a day twice', () => {
  const same = [commit({ id: 'a' }), commit({ id: 'b', start: d(8) })]
  expect(goals(d(28), same).map(g => g.target)).toEqual([4320])

  const raised = [
    commit({ id: 'a' }),
    commit({ id: 'b', percent: 60, start: d(15), customer: ' ACME ', project: 'platform' })
  ]
  const result = goals(d(28), raised, [time(16, 100)])
  expect(result).toHaveLength(1)
  expect(result[0]).toMatchObject({ percent: 60, target: 5400, actual: 100 })
  expect(goals(d(10), raised, [time(16, 100)])[0]).toMatchObject({ actual: 0, future: 100 })
})

test('several clients may exceed 100% together, and every commitment in the month has a goal', () => {
  const result = goals(d(12), [
    commit({ id: 'a', percent: 70 }),
    commit({ id: 'b', customer: 'Globex', project: 'Data', percent: 60 }),
    commit({ id: 'c', customer: 'בנק הדגמה', project: '', percent: 0 })
  ])
  const byCustomer = new Map(result.map(g => [g.customer, g]))
  expect(result).toHaveLength(3)
  expect(byCustomer.get('Acme')).toMatchObject({ percent: 70, target: 7560 })
  expect(byCustomer.get('Globex')).toMatchObject({ percent: 60, target: 6480 })
  expect(byCustomer.get('בנק הדגמה')).toMatchObject({
    project: 'בנק הדגמה', target: 0, actual: 0, daysLeft: 0, status: 'On track'
  })
  expect(result.reduce((sum, g) => sum + g.target, 0)).toBeGreaterThan(180 * 60)

  expect(goals(d(12), [
    commit({ end: '2026-01-31' }),
    commit({ start: '2026-03-01' }),
    commit({ start: d(10), end: d(5) }),
    commit({ start: '2026-02-30' })
  ])).toEqual([])
})

const row = (n: number, minutes: number, x: Partial<InsightRow> = {}): InsightRow => ({
  date: d(n), customer: 'Acme', project: 'Platform', minutes, category: 'client', meeting: false, ...x
})
const at = (date: string, minutes: number, x: Partial<InsightRow> = {}): InsightRow =>
  ({ ...row(1, minutes, x), date })
const data = (rows: InsightRow[], x: Partial<InsightMonth> = {}): InsightMonth =>
  ({ month, days: [], holidays: [], rows, calendar: true, ...x })

test('a month summary covers everything logged through today, weekends included, nothing after', () => {
  const rows = [
    row(1, 240),
    row(1, 120, { customer: 'Globex', project: 'Data', meeting: true }),
    row(2, 300, { customer: 'Commit', project: 'Internal', category: 'internal' }),
    row(2, 60, { customer: ' acme', project: 'PLATFORM', meeting: true }),
    row(2, 90, { customer: '', project: '', category: 'unknown' }),
    row(6, 180, { customer: 'בנק הדגמה', project: 'מיגרציה', meeting: true }),
    row(9, 500),
    row(3, 0),
    row(3, -30),
    at('2026-01-31', 45)
  ]
  expect(summarize(data(rows), d(8))).toEqual({
    month, total: 990, client: 600, internal: 300, unknown: 90,
    meetings: 360, peakDay: 5, averageClients: 1.33, workdays: 6,
    projects: [
      { customer: 'Acme', project: 'Platform', minutes: 300 },
      { customer: 'Commit', project: 'Internal', minutes: 300 },
      { customer: 'בנק הדגמה', project: 'מיגרציה', minutes: 180 },
      { customer: 'Globex', project: 'Data', minutes: 120 },
      { customer: 'No customer', project: 'No customer', minutes: 90 }
    ]
  })
})

test('without a calendar, meeting time is unknown unless meetings were explicitly tagged', () => {
  const plain = [row(1, 240), row(2, 300)]
  expect(summarize(data(plain, { calendar: false }), d(8))).toMatchObject({ total: 540, meetings: null, peakDay: null })
  expect(summarize(data(plain), d(8))).toMatchObject({ total: 540, meetings: 0, peakDay: null })
  const tagged = [...plain, row(3, 60, { meeting: true })]
  expect(summarize(data(tagged, { calendar: false }), d(8))).toMatchObject({ total: 600, meetings: 60, peakDay: 2 })
})

test('an earlier month is cut at the same Nth working day, and never past today', () => {
  const rows = [at('2026-01-02', 60), at('2026-01-08', 100), at('2026-01-09', 50), at('2026-01-11', 200)]
  const january = data(rows, { month: '2026-01' })
  expect(summarize(january, d(8))).toMatchObject({ total: 410, workdays: 21 })
  expect(summarize(january, d(8), 6)).toMatchObject({ total: 160, workdays: 6 })
  expect(summarize({ ...january, holidays: ['2026-01-05'] }, d(8), 6)).toMatchObject({ total: 410, workdays: 6 })
  expect(summarize(january, d(8), 99)).toMatchObject({ total: 410, workdays: 21 })
  expect(summarize(january, d(8), 0)).toMatchObject({ total: 0, workdays: 0 })
  expect(summarize(january, '2026-01-06', 6)).toMatchObject({ total: 60, workdays: 4 })
})

test('six months compare over the same stretch across a year boundary', () => {
  const months = recentMonths(d(8))
  expect(months).toEqual(['2026-02', '2026-01', '2025-12', '2025-11', '2025-10', '2025-09'])
  const of = (m: string) => data([at(`${m}-01`, 60), at(`${m}-28`, 30)], { month: m })
  const current = summarize(of(month), d(8))
  expect(current).toMatchObject({ total: 60, workdays: 6 })
  expect(months.map(m => summarize(of(m), d(8), current.workdays).total)).toEqual([60, 60, 60, 60, 60, 60])
  expect(months.slice(1).map(m => summarize(of(m), d(8)).total)).toEqual([90, 90, 90, 90, 90])
})

// My month: what the screen says about six months. December 2026 starts on a Tuesday and November on a Sunday, so
// the first 17 workdays end on December 23 and on November 23.
const months = (selected: string) => recentMonths(selected).reverse()
const whole = (name: string, minutes: number, x: Partial<InsightMonth> = {}): InsightMonth =>
  data(workDays(name, [], []).map(day => at(day.date, minutes)), { month: name, ...x })
const loaded = (...list: InsightMonth[]): Record<string, MonthState> =>
  Object.fromEntries(list.map(item => [item.month, { state: 'ready' as const, data: item }]))
const december = data([at('2026-12-01', 5000), at('2026-12-22', 2020)], { month: '2026-12' })
const november = data([at('2026-11-02', 4280), at('2026-11-23', 4000), at('2026-11-24', 600)], { month: '2026-11' })

test('the open month is compared with the same first workdays of the month before, not with all of it', () => {
  const model = buildModel(months('2026-12'), loaded(december, november), '2026-12-23')
  const [before, now] = model.views.slice(-2)
  expect(model.views.map(view => view.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
  expect(model).toMatchObject({ when: 'open', elapsed: 17, matched: true })
  expect(before.like).toMatchObject({ through: '2026-11-23', workdays: 17, basis: 'matched', summary: { total: 138 * 60 } })
  expect(before.whole).toMatchObject({ basis: 'full', summary: { total: 148 * 60 } })
  expect(now.like).toMatchObject({ through: '2026-12-23', basis: 'to-date', summary: { total: 117 * 60 } })
  const where = stretchName(before.like!, before.month)
  expect(where).toBe('1–23 Nov')
  expect(compare(now.like!.summary.total, before.like!.summary.total, where)).toEqual({ tone: 'less', short: '15% less', text: '15% less than 1–23 Nov' })
  expect(chartBasis(model, '2026-12-23')).toBe('First 17 workdays of each month')
  expect(barTip(before)).toBe('1–23 Nov, 2026: 138:00 (17 workdays) · full month 148:00')
  expect(barTip(now)).toBe('1–23 Dec, 2026: 117:00 (17 of 23 workdays)')
  expect(barTip(model.views[0])).toBe('Jul 2026: loading')
})

test('a comparison is neutral when nothing changed or nothing is known, and never a percentage of nothing', () => {
  expect(compare(600, 600, '1–23 Nov')).toMatchObject({ tone: 'same', text: 'Same as 1–23 Nov' })
  expect(compare(10001, 10000, 'November')).toMatchObject({ tone: 'same', text: 'About the same as November' })
  expect(compare(720, 600, 'November')).toMatchObject({ tone: 'more', text: '20% more than November' })
  expect(compare(600, 0, 'November')).toEqual({ tone: 'new', short: 'new', text: 'Nothing reported in November' })
  expect(compareHours(300, 600, '1–23 Nov')).toBe('5:00 less than 1–23 Nov')
  expect(compareHours(600, 0, 'November')).toBe('Nothing in November')
  expect([shareText(1, 1000), shareText(0, 1000), shareText(0, 0), shareText(780, 1000)]).toEqual(['<1%', '0%', '—', '78%'])
  expect([hoursShort(90), hoursShort(599), hoursShort(600), hoursShort(8280), clock(8280), clock(570), clock(0)]).toEqual(['1:30', '9:59', '10', '138', '138:00', '9:30', '0:00'])
})

test('a weekend after the last workday belongs to the stretch, a shorter month is used in full and marked', () => {
  // Friday December 4: three workdays so far. September's third workday is a Thursday, so its Friday and Saturday count too.
  const weekend = buildModel(months('2026-12'), loaded(whole('2026-12', 60), whole('2026-09', 60)), '2026-12-04')
  expect(weekend.views[2].like).toMatchObject({ through: '2026-09-05', workdays: 3, summary: { total: 180 } })
  const sunday = buildModel(months('2026-12'), loaded(whole('2026-12', 60), whole('2026-09', 60)), '2026-12-03')
  expect(sunday.views[2].like).toMatchObject({ through: '2026-09-03', workdays: 3 })

  // All 23 workdays of March 2026 are over; February has only 20.
  const march = buildModel(months('2026-03'), loaded(whole('2026-03', 60), whole(month, 60)), '2026-03-31')
  const [february] = march.views.slice(-2)
  expect(february.like).toMatchObject({ basis: 'short', workdays: 20, summary: { total: 1200 } })
  expect(stretchName(february.like!, february.month)).toBe('all of Feb (20 workdays)')
  expect(barTip(february)).toBe('Feb 2026: 20:00 in the full month, only 20 workdays')
  expect(chartBasis(march, '2026-03-31')).toBe('First 23 workdays of each month · * shorter month, in full')
})

test('the first day of a month compares one workday, and a month that starts on a weekend compares nothing yet', () => {
  const first = buildModel(months('2026-12'), loaded(whole('2026-12', 60), whole('2026-11', 60)), '2026-12-01')
  expect(chartBasis(first, '2026-12-01')).toBe('First workday of each month')
  expect(stretchName(first.views[4].like!, '2026-11')).toBe('1 Nov')

  const friday = buildModel(months('2027-01'), loaded(whole('2027-01', 60), whole('2026-12', 60)), '2027-01-01')
  expect(friday).toMatchObject({ when: 'open', elapsed: 0, matched: false })
  expect(friday.views[4].like).toBeNull()
  expect(missingReason(friday.views[4], friday)).toBe('No comparison yet: no workdays so far')
  expect(chartBasis(friday, '2027-01-01')).toBe('Full months · Jan to date')
})

test('past months are compared in full, a future month shows what is reported ahead and is compared with nothing', () => {
  const past = buildModel(months('2026-11'), loaded(november, whole('2026-10', 480)), '2026-12-23')
  expect(past.when).toBe('past')
  expect(stretchName(past.views[4].like!, '2026-10')).toBe('October')
  expect(chartBasis(past, '2026-12-23')).toBe('Full months')
  expect(barTip(past.views[4])).toBe('Oct 2026: 168:00 in the full month (21 workdays)')

  const ahead = buildModel(months('2027-01'), loaded(data([at('2027-01-04', 540)], { month: '2027-01' }), december), '2026-12-23')
  expect(ahead.when).toBe('ahead')
  expect(ahead.views[5].like).toMatchObject({ basis: 'ahead', summary: { total: 540 } })
  expect(barTip(ahead.views[5])).toBe('Jan 2027: 9:00 reported ahead')
  expect(chartBasis(ahead, '2026-12-23')).toBe('Full months · Dec to date')
})

test('a month that failed says so and never looks like an empty one', () => {
  const model = buildModel(months('2026-12'), { ...loaded(december), '2026-11': { state: 'error' } }, '2026-12-23')
  expect(model.views[4]).toMatchObject({ status: 'error', like: null, whole: null })
  expect(barTip(model.views[4])).toBe('Nov 2026: did not load')
  expect(missingReason(model.views[4], model)).toBe('No comparison: November did not load')
  expect(missingReason(model.views[3], model)).toBe('Loading October…')
})

test('missing days are finished workdays without any report: never today, a holiday or a zero-minute day', () => {
  const rows = [at('2026-12-01', 540), at('2026-12-28', 540)]
  const info = data(rows, { month: '2026-12', holidays: ['2026-12-03'], reported: ['2026-12-01', '2026-12-06', '2026-12-28'] })
  const days = monthDays(info, '2026-12-08')
  expect(days.missing.map(day => day.date)).toEqual(['2026-12-02', '2026-12-07'])
  expect(days).toMatchObject({ reported: 2, later: 540 })
  expect(monthDays({ ...info, reported: undefined }, '2026-12-08').missing.map(day => day.date)).toEqual(['2026-12-02', '2026-12-06', '2026-12-07'])
  // A finished month has no later days; a month that has not started has nothing missing.
  expect(monthDays(info, '2027-01-05')).toMatchObject({ reported: 3, later: 0 })
  expect(monthDays(info, '2026-11-30')).toMatchObject({ reported: 3, later: 0, missing: [] })
})

test('a project opens to its tasks and to its own reports, newest first, with the month before beside it', () => {
  const task = (date: string, minutes: number, name: string, x: Partial<InsightRow> = {}) => at(date, minutes, { task: name, comment: `${name} note`, from: '09:00', to: '10:00', ...x })
  const now = data([
    task('2026-12-01', 60, 'Design'), task('2026-12-02', 120, 'Build'), task('2026-12-02', 30, 'Design', { from: '08:00', customer: ' ACME ' }),
    task('2026-12-02', 45, 'Plan', { customer: 'Globex', project: 'Data' }), at('2026-12-24', 999)
  ], { month: '2026-12' })
  const then = data([at('2026-11-02', 200), at('2026-11-02', 90, { customer: 'Umbra', project: 'Umbra' })], { month: '2026-11' })
  const model = buildModel(months('2026-12'), loaded(now, then), '2026-12-02')
  const [prev, cur] = model.views.slice(-2).map(view => view.like!)
  const lines = projectLines(cur, prev)
  expect(lines.map(line => [line.customer, line.minutes, line.before])).toEqual([['Acme', 210, 200], ['Globex', 45, 0]])
  expect(lines[0].tasks).toEqual([{ task: 'Build', minutes: 120 }, { task: 'Design', minutes: 90 }])
  expect(lines[0].reports.map(report => [report.date, report.from, report.task, report.comment])).toEqual([
    ['2026-12-02', '08:00', 'Design', 'Design note'], ['2026-12-02', '09:00', 'Build', 'Build note'], ['2026-12-01', '09:00', 'Design', 'Design note']
  ])
  expect(projectLines(cur, null)[0].before).toBeNull()
  expect(droppedProjects(cur, prev)).toEqual([{ customer: 'Umbra', project: 'Umbra', minutes: 90 }])
  expect(projectNames('Umbra', ' umbra ')).toEqual(['Umbra'])
  expect(projectNames('Umbra', 'Data', () => 'Renamed')).toEqual(['Renamed', 'Data'])
  expect(projectNames('', '')).toEqual(['Unassigned'])
  expect(dayText('2026-12-13')).toBe('Sun 13 Dec')
})

test('commitments are calculated from the complete calendar only, and measured at the same point of the month before', () => {
  const calendar = (name: string) => workDays(name, [], []).map(day => ({ date: day.date, minWorkLog: 9 }))
  const cur = whole('2026-12', 180, { days: calendar('2026-12') })
  const prev = whole('2026-11', 240, { days: calendar('2026-11') })
  const model = buildModel(months('2026-12'), loaded(cur, prev), '2026-12-23')
  const slice = model.views[4].like!
  const [goal] = goalsFor(cur, '2026-12-23', [commit()])!
  const earlier = goalsFor(prev, slice.through, [commit()], slice.rows)!
  expect(goal).toMatchObject({ target: 4968, actual: 17 * 180, status: 'Behind' })
  expect(paceText(goal, model, slice, earlier[0], '1–23 Nov')).toBe(`Expected by now ${clock(goal.expected)}, ${Math.round((goal.actual * 100) / goal.expected)}% reached · 1–23 Nov: 111%`)
  expect(goalsFor({ ...cur, days: cur.days.slice(1) }, '2026-12-23', [commit()])).toBeNull()
  expect(goalsFor({ ...cur, holidaysKnown: false }, '2026-12-23', [commit()])).toBeNull()
})

test('suggestions are the known ones, the most useful first, and their facts never carry a name', () => {
  const rows = [
    ...whole('2026-12', 60).rows, at('2026-12-02', 600, { category: 'unknown', customer: 'סולאר הדגמה', project: 'x' }),
    at('2026-12-03', 700, { customer: 'Globex', project: 'Data', meeting: true })
  ]
  const model = buildModel(months('2026-12'), loaded(data(rows, { month: '2026-12' }), whole('2026-11', 480)), '2026-12-23')
  const [prev, cur] = model.views.slice(-2).map(view => view.like!)
  const goal: Goal = {
    key: 'k', customer: 'Acme', project: 'Platform', percent: 40, target: 4968, expected: 3672, actual: 1020, future: 0, daysLeft: 7.3, status: 'Behind'
  }
  const tips = buildTips(cur, prev, '2026-11', true, [goal], 2, true)
  expect(tips.map(tip => tip.id)).toEqual(['behind', 'unlogged', 'unknown', 'client', 'meetings', 'total'])
  expect(tips[0]).toMatchObject({ subject: { customer: 'Acme', project: 'Platform' }, text: 'is 44:12 behind the expected pace, with about 7.3 workdays of work still to log this month.' })
  expect(tips[1].text).toBe('2 workdays so far have no logged time; fill them in or record the absence.')
  expect(tips.every(tip => FACT_RE.test(tip.fact) && !/acme|globex|סולאר/i.test(tip.fact))).toBe(true)
  // Nothing reported: no advice, above all not "100% less".
  const empty = buildModel(months('2026-12'), loaded(data([], { month: '2026-12' }), whole('2026-11', 480)), '2026-12-23')
  expect(buildTips(empty.views[5].like!, empty.views[4].like, '2026-11', true, [], 17, true)).toEqual([])
})

test('in the morning nobody is sent to look for hours: today is still open and every finished day is there', () => {
  // The same hours on every workday, two of them internal, and nothing yet for today, Sunday the 6th.
  const rows = (name: string, before: string, minutes = 540) => workDays(name, [], []).filter(day => day.date < before)
    .flatMap(day => [at(day.date, minutes - 120), at(day.date, 120, { customer: 'Acme Labs', project: 'Office', category: 'internal' })])
  const at905 = (now: InsightRow[], today = '2026-12-06', unlogged = 0, then = 540) => {
    const model = buildModel(months('2026-12'), loaded(data(now, { month: '2026-12' }), data(rows('2026-11', '2026-12', then), { month: '2026-11' })), today)
    const [prev, cur] = model.views.slice(-2)
    const tips = buildTips(cur.like!, prev.like, '2026-11', model.when === 'open', [], unlogged, true)
    return [compare(cur.like!.summary.total, prev.like!.summary.total, 'before').text, ...tips.filter(tip => tip.id === 'unlogged' || / is (up|down) /.test(tip.text)).map(tip => tip.id)]
  }
  const finished = rows('2026-12', '2026-12-06')
  expect(at905(finished)).toEqual(['25% less than before'])
  expect(at905(rows('2026-12', '2026-12-02'), '2026-12-02')).toEqual(['50% less than before'])
  // The same for somebody whose day has ten hours, and with half of today reported.
  expect(at905(rows('2026-12', '2026-12-06', 600), '2026-12-06', 0, 600)).toEqual(['25% less than before'])
  expect(at905([...finished, at('2026-12-06', 240)])).toEqual(['14% less than before'])
  // One minute more than a day is gone, so it is not today alone.
  expect(at905([{ ...finished[0], minutes: finished[0].minutes - 1 }, ...finished.slice(1)])).toEqual(['25% less than before', 'total'])
  // A finished day without a report and a month that is over are judged as before, and more than last month is always told.
  expect(at905(finished, '2026-12-06', 1)).toEqual(['25% less than before', 'unlogged', 'client', 'internal', 'total'])
  expect(at905(rows('2026-12', '2027-01', 420), '2027-01-03')).toEqual(['19% less than before', 'client', 'total'])
  expect(at905(rows('2026-12', '2026-12-06', 780))).toEqual(['8% more than before', 'client'])
})

test('an order of the local model is used only when it is a list of up to three known facts', () => {
  expect(pickOrder([2, 0], 4)).toEqual([2, 0])
  for (const wrong of [null, 'x', [0, 0], [4], [-1], [0.5], [0, 1, 2, 3], ['1']]) expect(pickOrder(wrong, 4)).toEqual([])
})

test('shared projects are the ones where I and at least one colleague have time, never an internal customer', () => {
  const entry = (employeeId: string, customer: string, project: string, minutes: number, name = 'Task'): SharedProjectSourceEntry =>
    ({ employeeId, employee: `Person ${employeeId}`, customer, rawCustomer: customer, project, task: name, minutes })
  const rows = [
    entry('2', 'Acme', 'Platform', 60), entry('7', ' ACME', 'platform', 120, 'Build'), entry('7', 'Acme', 'Platform', 30, 'QA'),
    entry('2', 'Globex', 'Data', 60), // mine alone
    entry('7', 'Umbra', 'Secret', 60), entry('8', 'Umbra', 'Secret', 60), // colleagues only
    entry('2', 'Commit', 'Meetings', 60), entry('7', 'Commit', 'Meetings', 60)
  ]
  const shared = sharedWithMe(rows, '2', customer => customer === 'Commit')
  expect(shared.map(row => [row.rawCustomer, row.project, row.totalMinutes])).toEqual([['Acme', 'Platform', 210]])
  expect(shared[0].employees.find(person => person.employeeId === '7')).toMatchObject({
    employee: 'Person 7', totalMinutes: 150, tasks: [{ task: 'Build', totalMinutes: 120 }, { task: 'QA', totalMinutes: 30 }]
  })
  expect(sharedWithMe(rows, '', () => false)).toEqual([])
  expect(sharedWithMe(rows, '9', () => false)).toEqual([])
})

// The loader of the six months. Every request is held until the test answers it.
function desk() {
  const asked: string[] = []
  const open: { month: string; answer: (value: unknown) => void; fail: () => void }[] = []
  const load = (name: string) => {
    asked.push(name)
    return new Promise<unknown>((resolve, reject) => open.push({ month: name, answer: resolve, fail: () => reject(new Error('offline')) }))
  }
  const beat = () => new Promise(resolve => setTimeout(resolve, 0))
  const take = (name: string) => open.splice(open.findIndex(item => item.month === name), 1)[0]
  const answer = async (name: string, x: Partial<InsightMonth> = {}) => {
    take(name).answer(data([at(`${name}-02`, 60)], { month: name, ...x }))
    await beat()
  }
  const rest = async () => {
    while (open.length) await answer(open[0].month)
  }
  return { asked, open, load, take, answer, rest, beat }
}
const lane = (): Lane => ({ busy: 0, pump: () => {} })

test('six months are asked for once each, the visible one first and two at a time', async () => {
  const { asked, open, load, answer, rest } = desk()
  let shown: MonthEntries = {}
  const loader = createMonthLoader(load, entries => { shown = entries }, lane())
  loader.want(recentMonths('2026-12'), null)
  loader.want(recentMonths('2026-12'), null)
  expect(asked).toEqual(['2026-12', '2026-11'])
  await answer('2026-12', { token: 'A' })
  expect(shown['2026-12']).toMatchObject({ state: 'ready' })
  expect(open).toHaveLength(2)
  await rest()
  loader.want(recentMonths('2026-12'), 'A') // the tray has the same month
  expect(asked).toEqual(recentMonths('2026-12'))
  // The next month shares five of the six, and going back needs nothing.
  loader.want(recentMonths('2026-11'), null)
  await rest()
  loader.want(recentMonths('2026-12'), 'A')
  expect(asked).toEqual([...recentMonths('2026-12'), '2026-06'])
})

test('a month whose customers did not all load is read again', async () => {
  const { asked, load, answer } = desk()
  let shown: MonthEntries = {}
  const loader = createMonthLoader(load, entries => { shown = entries }, lane()), known = () => { const entry = shown['2026-12']; return entry?.state === 'ready' ? entry.data.namesKnown : 'none' }
  loader.want(['2026-12'], null)
  await answer('2026-12', { token: 'A', namesKnown: false })
  expect(known()).toBe(false)
  loader.retry()
  expect(asked).toEqual(['2026-12', '2026-12'])
  await answer('2026-12', { token: 'A' })
  expect(known()).toBeUndefined()
  loader.retry()
  expect(asked).toHaveLength(2)
})

test('an edit reloads only the visible month, keeps the old numbers meanwhile and never goes round in circles', async () => {
  const { asked, load, answer, rest } = desk()
  let shown: MonthEntries = {}
  const loader = createMonthLoader(load, entries => { shown = entries }, lane())
  const total = () => { const entry = shown['2026-12']; return entry?.state === 'ready' ? entry.data.rows[0].minutes : null }
  loader.want(recentMonths('2026-12'), null)
  await answer('2026-12', { token: 'A' })
  await rest()
  loader.want(recentMonths('2026-12'), 'B')
  expect(asked.slice(6)).toEqual(['2026-12'])
  expect(total()).toBe(60)
  await answer('2026-12', { token: 'C', rows: [at('2026-12-02', 90)] }) // HRS already has something newer than the tray
  expect(total()).toBe(90)
  loader.want(recentMonths('2026-12'), 'B')
  expect(asked).toHaveLength(7)
  loader.want(recentMonths('2026-12'), 'C')
  expect(asked).toHaveLength(7)
})

test('a stopped loader delivers nothing, and the next account waits for the open requests instead of adding to them', async () => {
  const { asked, load, answer, rest } = desk()
  const seen: string[] = []
  const shared = lane()
  const first = createMonthLoader(load, () => seen.push('first'), shared)
  first.want(recentMonths('2026-12'), null)
  first.stop()
  const second = createMonthLoader(load, entries => seen.push(`second ${Object.keys(entries).length}`), shared)
  second.want(recentMonths('2026-12'), null)
  expect(asked).toHaveLength(2) // still the two of the first account
  await answer('2026-12')
  expect(seen).toEqual([])
  expect(asked).toHaveLength(3)
  await rest()
  expect(asked).toHaveLength(8)
  expect(seen).toEqual([1, 2, 3, 4, 5, 6].map(count => `second ${count}`))
})

test('a month that fails twice is unavailable until it is asked for again, and a reply for another month is a failure', async () => {
  const { asked, open, load, take, answer, rest, beat } = desk()
  let shown: MonthEntries = {}
  const loader = createMonthLoader(load, entries => { shown = entries }, lane())
  loader.want(['2026-12', '2026-11'], null)
  await answer('2026-11')
  take('2026-12').fail()
  await beat()
  expect(shown['2026-12']).toBeUndefined()
  await expect.poll(() => open.length).toBe(1)
  take('2026-12').answer(data([at('2026-10-02', 60)], { month: '2026-10' }))
  await expect.poll(() => shown['2026-12']?.state).toBe('error')
  loader.want(['2026-12', '2026-11'], null)
  expect(asked).toEqual(['2026-12', '2026-11', '2026-12'])
  loader.retry()
  expect(shown['2026-12']).toBeUndefined()
  await rest()
  expect(shown['2026-12']).toMatchObject({ state: 'ready' })
  expect(asked).toHaveLength(4)
})
