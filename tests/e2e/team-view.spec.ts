import { expect, test } from '@playwright/test'
import { clock } from '../../src/clock'
import { getSharedProjectKey } from '../../src/sharedProjects'
import {
  dayLabel,
  distinctPeople,
  farDay,
  hoursByCustomer,
  isFiltered,
  matchAccounts,
  missingLabel,
  NO_FILTER,
  personLines,
  personMonth,
  projectCaps,
  teamCalendar,
  teamFilter,
  teamHeadline,
  teamProjects,
  unsyncedHours,
  type HoursEntry,
  type TeamRow
} from '../../src/teamView'
import type { ProjectMission } from '../../src/types/hrs'

const month = '2026-12'
const today = '2026-12-23'
const entry = (date: string, hours: number, customer = 'Orchid Bank', taskId: string | null = '7', extra: Partial<HoursEntry> = {}): HoursEntry =>
  ({ date, customer, task: 'Review', milestone: 'Payments', minutes: hours * 60, taskId, ...extra })
const row = (date: string, hours: number, extra: Partial<TeamRow> = {}): TeamRow => ({
  date, employeeId: '11', employee: 'Dana Levi', customer: 'Orchid Bank', rawCustomer: 'Orchid Bank', project: 'Payments', task: 'Review',
  minutes: hours * 60, fromTime: '09:00', toTime: '12:00', comment: 'Ledger', taskId: '7', ...extra
})
const internal = (customer: string) => customer === 'Commit'
const dana = { id: '11', name: 'Dana Levi' }

test('missing are finished workdays without any entry: not today, not a weekend, not a holiday, whatever customer it was', () => {
  const worked = ['01', '02', '03', '06', '07', '09', '10', '14', '15', '16', '20', '21', '22'].map((day, index) => entry(`2026-12-${day}`, 9, index % 2 ? 'Orchid Bank' : 'Acme'))
  const person = personMonth(month, today, [], ['2026-12-08'], [...worked, entry('2026-12-12', 2), entry('2026-11-30', 9)])
  expect(person.missing).toEqual(['2026-12-13', '2026-12-17'])
  expect(person.total).toBe((13 * 9 + 2) * 60) // Saturday counts as hours, November does not
  expect(person.days.map(day => day.date.slice(8))).toEqual(['01', '02', '03', '06', '07', '09', '10', '13', '14', '15', '16', '17', '20', '21', '22', '23'])
  expect(person.days[person.days.length - 1].state).toBe('today')
  // The same month without the holiday list really has one more missing day.
  expect(personMonth(month, today, [], [], worked).missing).toEqual(['2026-12-08', '2026-12-13', '2026-12-17'])
  // Without the days of HRS nobody knows which ones are off: the hours are told, and no day is judged.
  expect(personMonth(month, today, null, [], worked)).toMatchObject({ missing: [], days: [], total: 13 * 9 * 60 })
})

test('a square is short below the HRS minimum, and today is done only when it is complete', () => {
  const days = [{ date: '2026-12-22', minWorkLog: 9 }, { date: '2026-12-21', minWorkLog: 4 }, { date: '2026-12-20', isHoliday: true }]
  const states = (entries: HoursEntry[]) => Object.fromEntries(personMonth(month, today, days, [], entries).days.slice(-4).map(day => [day.date.slice(8), day.state]))
  expect(states([entry('2026-12-22', 5), entry('2026-12-21', 4)])).toEqual({ 17: 'missing', 21: 'done', 22: 'short', 23: 'today' })
  expect(states([entry(today, 9)])).toMatchObject({ 23: 'done' })
  expect(states([entry(today, 3)])).toMatchObject({ 23: 'today' })
})

test('other months: nothing is missing before the month starts, and a past month is judged to its end', () => {
  expect(personMonth('2027-01', today, [], [], [])).toMatchObject({ missing: [], days: [], total: 0 })
  // November 2026: five Sundays and Mondays, four of each other workday.
  expect(personMonth('2026-11', today, [], [], []).missing).toHaveLength(22)
  expect(personMonth('2026-12', '2026-12-01', [], [], [])).toMatchObject({ missing: [], days: [{ date: '2026-12-01', state: 'today' }] })
})

test('a zero-hour day is a day off for the team, unless most of the others worked on it', () => {
  const days = [{ date: '2026-12-10', minWorkLog: 0 }, { date: '2026-12-09', minWorkLog: 0, isHoliday: true }, { date: '2026-12-08', minWorkLog: 9 }]
  const logged = (...dates: string[]) => new Map(dates.map(date => [date, 540]))
  expect(teamCalendar(days, [logged('2026-12-10'), logged()])).toEqual(days)
  expect(teamCalendar(days, [])).toEqual(days)
  const shifted = teamCalendar(days, [logged('2026-12-10', '2026-12-09'), logged('2026-12-10', '2026-12-09'), logged()])
  expect(shifted[0].minWorkLog).toBeUndefined()
  expect(shifted.slice(1)).toEqual(days.slice(1)) // a holiday stays a holiday
})

test('the first line counts people, and says apart who could not be loaded', () => {
  const line = (...people: [number, 'ready' | 'loading' | 'failed'][]) => teamHeadline(people.map(([missing, state]) => ({ missing, state })), month, today)
  expect(line([2, 'ready'], [1, 'ready'], [0, 'ready'])).toEqual({ text: '2 people have days without a report', tone: 'bad', note: '' })
  expect(line([1, 'ready'], [0, 'ready'])).toMatchObject({ text: '1 person has days without a report' })
  expect(line([0, 'ready'], [0, 'ready'])).toEqual({ text: 'Everyone is up to date', tone: 'plain', note: '' })
  // The days of somebody who did not load are never reported as missing, and never as fine either.
  expect(line([0, 'ready'], [5, 'failed'])).toEqual({ text: '1 of 2 are up to date', tone: 'plain', note: '1 could not be loaded' })
  expect(line([3, 'ready'], [0, 'failed'])).toEqual({ text: '1 person has days without a report', tone: 'bad', note: '1 could not be loaded' })
  expect(line([0, 'failed'], [0, 'failed'])).toMatchObject({ text: '2 could not be loaded', tone: 'muted' })
  expect(line([0, 'ready'], [0, 'loading'], [0, 'loading'])).toEqual({ text: 'Checking 1 of 3…', tone: 'muted', note: '' })
  expect(line([2, 'ready'], [0, 'loading'])).toMatchObject({ tone: 'bad', note: 'Checking 1 of 2…' })
  expect(teamHeadline([{ missing: 0, state: 'ready' }], '2027-01', today).text).toBe('This month has not started')
  // Without the days off nobody is behind and nobody is up to date.
  expect(teamHeadline([{ missing: 0, state: 'ready' }, { missing: 0, state: 'failed' }], month, today, false)).toEqual({ text: 'Days off are not known yet', tone: 'muted', note: '1 could not be loaded' })
  expect(teamHeadline([{ missing: 0, state: 'loading' }], month, today, false).text).toBe('Checking 0 of 1…')
  expect(teamHeadline([{ missing: 0, state: 'ready' }], '2027-01', today, false).text).toBe('This month has not started')
  expect(teamHeadline([], month, today).text).toBe('Nobody to show')
})

test('dates and hours are written as in the drawing', () => {
  expect(missingLabel(['2026-12-13', '2026-12-17'])).toBe('13, 17 Dec')
  expect(missingLabel(['2026-12-13', '2026-12-17', '2026-12-18'])).toBe('13, 17, 18 Dec')
  expect(missingLabel(['2026-12-13', '2026-12-17', '2026-12-18', '2026-12-20', '2026-12-21'])).toBe('13, 17, 18 +2')
  expect(missingLabel([])).toBe('')
  expect(dayLabel('2026-12-24')).toBe('Thu 24 Dec')
  expect(dayLabel('2027-01-03')).toBe('Sun 3 Jan')
  // A day that can be a year away says its year, but not when it is the present one.
  expect(farDay('2026-12-24', today)).toBe('Thu 24 Dec')
  expect(farDay('2027-12-02', today)).toBe('Thu 2 Dec 2027')
  expect(farDay('2027-01-03', '2027-01-01')).toBe('Sun 3 Jan')
  expect([clock(180), clock(154 * 60), clock(5), clock(-3), clock(NaN)]).toEqual(['3:00', '154:00', '0:05', '0:00', '0:00'])
})

test('the reports of a day come from HRS, with project, times and comment where the synced rows agree', () => {
  const shown = (customer: string) => (customer === 'Acme' ? 'Acme (alias)' : customer)
  const lines = personLines(dana, [entry('2026-12-01', 3), entry('2026-12-02', 5, 'Acme', '8', { milestone: '-' })], [
    row('2026-12-01', 1, { fromTime: '11:00', toTime: '12:00', comment: 'second' }), row('2026-12-01', 2, { fromTime: '09:00', toTime: '11:00', comment: 'first' }),
    row('2026-12-02', 4, { rawCustomer: 'Acme', taskId: '8' }), // HRS was changed to 5 hours afterwards
    row('2026-12-03', 9), // deleted in HRS
    row('2026-12-01', 3, { employeeId: '12' }) // somebody else
  ], shown)
  expect(lines.map(line => [line.date, line.minutes, line.fromTime, line.comment])).toEqual([
    ['2026-12-01', 120, '09:00', 'first'], ['2026-12-01', 60, '11:00', 'second'], ['2026-12-02', 300, '', '']
  ])
  expect(lines[2]).toMatchObject({ customer: 'Acme (alias)', rawCustomer: 'Acme', project: 'Acme' })
  // When the task numbers do not correspond, the same customer with the same hours on the same day is enough.
  const other = personLines(dana, [entry('2026-12-01', 3, 'Orchid Bank', '999'), entry('2026-12-01', 2, 'Acme', '998')], [row('2026-12-01', 3)], shown)
  expect(other.map(line => [line.customer, line.comment])).toEqual([['Acme (alias)', ''], ['Orchid Bank', 'Ledger']])
})

test('hours by customer and by project add up to the total', () => {
  const customers = hoursByCustomer([
    row('2026-12-01', 3), row('2026-12-02', 2, { project: 'Mobile app' }), row('2026-12-02', 1, { rawCustomer: 'orchid  bank' }), row('2026-12-02', 4, { customer: 'Commit', rawCustomer: 'Commit', project: 'Team' })
  ], internal)
  expect(customers.map(item => [item.customer, item.minutes, item.internal])).toEqual([['Orchid Bank', 360, false], ['Commit', 240, true]])
  expect(customers[0].projects.map(item => [item.project, item.minutes])).toEqual([['Payments', 240], ['Mobile app', 120]])
})

test('one filter for the screen and the export', () => {
  const omer = { employeeId: '12', employee: 'Omer Katz' }
  const rows = [row('2026-12-01', 3), row('2026-12-01', 4, omer), row('2026-12-02', 2, { project: 'Mobile app', task: 'Discovery' }), row('2026-12-02', 9, { customer: 'Commit', rawCustomer: 'Commit', project: 'Team', ...omer }), row('2026-12-03', 8, { customer: 'Commit', rawCustomer: 'Commit', project: 'Team' })]
  const projects = teamProjects(rows, internal)
  expect(projects.map(project => [project.project, project.shared, project.internal])).toEqual([['Payments', true, false], ['Mobile app', false, false], ['Team', false, true]])
  const shared = new Set(projects.filter(project => project.shared).map(project => project.key))
  const count = (change: Partial<typeof NO_FILTER>) => rows.filter(teamFilter({ ...NO_FILTER, ...change }, shared, internal)).length
  expect(count({})).toBe(5)
  expect(count({ person: '12' })).toBe(2)
  expect(count({ customer: 'orchid bank' })).toBe(3)
  expect(count({ work: `project:${getSharedProjectKey('Orchid Bank', 'Payments')}` })).toBe(2)
  expect(count({ work: 'task:discovery' })).toBe(1)
  expect(count({ internal: false })).toBe(3)
  expect(count({ shared: true })).toBe(2)
  expect(count({ shared: true, person: '12' })).toBe(1) // shared is a property of the project, not of what is left on screen
  expect(isFiltered(NO_FILTER)).toBe(false)
  for (const change of [{ person: '1' }, { customer: 'a' }, { work: 'task:a' }, { internal: false }, { shared: true }]) expect(isFiltered({ ...NO_FILTER, ...change })).toBe(true)
})

test('hours that are only in HRS are counted day by day', () => {
  const hours: Record<string, HoursEntry[]> = { 11: [entry('2026-12-01', 9), entry('2026-12-02', 5), entry('2026-12-02', 4, 'Acme', '8'), entry('2026-12-03', 1)] }
  // A synced row that is no longer in HRS on the 4th must not hide the missing ones of the 2nd.
  const rows = [row('2026-12-01', 9), row('2026-12-02', 4), row('2026-12-04', 9), row('2026-12-03', 1), row('2026-12-02', 5, { employeeId: '12' })]
  const missing = (change: Partial<typeof NO_FILTER> = {}) => unsyncedHours([dana, { id: '12', name: 'Omer Katz' }], id => hours[id], rows, { ...NO_FILTER, ...change }, internal)
  expect(missing()).toEqual([{ ...dana, minutes: 300 }])
  expect(unsyncedHours([dana], () => undefined, rows, NO_FILTER, internal)).toEqual([])
  // Under a filter only what it could have shown is counted: 4 hours for Acme, all 5 for the bank, nothing for others.
  expect(missing({ customer: 'acme' })).toEqual([{ ...dana, minutes: 240 }])
  expect(missing({ customer: 'Orchid Bank' })).toEqual([{ ...dana, minutes: 300 }])
  expect(missing({ work: `project:${getSharedProjectKey('Acme', 'Anything')}` })).toEqual([{ ...dana, minutes: 240 }])
  expect(missing({ customer: 'Somebody' })).toEqual([])
  expect(missing({ person: '12' })).toEqual([])
  hours['11'] = [entry('2026-12-02', 9, 'Commit')]
  expect(missing({ internal: false })).toEqual([])
  // Synced under the name of a shared task: every hour of the day is there, so nothing is missing for the HRS name.
  hours['11'] = [entry('2026-12-01', 9, 'Umbrella')]
  expect(missing({ customer: 'Umbrella' })).toEqual([])
})

test('two people of the same name can be told apart', () => {
  expect(distinctPeople([dana, { id: '15', name: 'Dana Levi' }, { id: '12', name: 'Omer Katz' }]).map(person => person.name)).toEqual(['Dana Levi #11', 'Dana Levi #15', 'Omer Katz'])
})

test('a project cap is never made of task caps, and it knows its first day in Israel', () => {
  const mission = (extra: Partial<ProjectMission>) => ({ id: 'm', shared: true, status: 'active', customerName: 'Orchid Bank', projectName: 'Payments', name: 'Work', cappedHours: 10, projectCappedHours: 160, projectBudgetCreatedAt: '2026-12-15T22:30:00Z', ...extra }) as ProjectMission
  expect(projectCaps([mission({}), mission({ id: 'm2', name: 'More' })])).toEqual([
    { key: getSharedProjectKey('Orchid Bank', 'Payments'), customer: 'Orchid Bank', project: 'Payments', minutes: 160 * 60, created: '2026-12-16' }
  ])
  expect(projectCaps([mission({ projectCappedHours: null })])).toEqual([])
  expect(projectCaps([mission({ archivedAt: '2026-12-01' }), mission({ status: 'archived' as ProjectMission['status'] }), mission({ shared: false })])).toEqual([])
  expect(projectCaps([mission({ projectBudgetCreatedAt: null, projectName: null })])).toMatchObject([{ project: 'Orchid Bank', created: '' }])
})

test('an allocation account belongs to an employee only by a number that no other account has', () => {
  const people = [dana, { id: '12', name: 'Omer Katz' }, { id: '1', name: 'Manager' }]
  const byNumber = matchAccounts(people, [{ id: 'a', employeeId: '11' }, { id: 'b', employeeId: '12' }, { id: 'c', employeeId: '99' }])
  expect(Array.from(byNumber.byPerson)).toEqual([['11', 'a'], ['12', 'b']])
  expect(byNumber.rest).toEqual(['c'])
  // Two accounts with one number: nobody can say which one, so neither is used.
  const twice = matchAccounts(people, [{ id: 'a', employeeId: '11' }, { id: 'b', employeeId: '11' }])
  expect(twice.byPerson.size).toBe(0)
  expect(twice.rest).toEqual(['a', 'b'])
  // The server of today sends no numbers: only the signed-in manager's own account is known.
  const own = matchAccounts(people, [{ id: 'a' }, { id: 'me' }], { employeeId: '1', profileId: 'me' })
  expect(Array.from(own.byPerson)).toEqual([['1', 'me']])
  expect(own.rest).toEqual(['a'])
  // The number the server gives wins over the one of the sign-in.
  expect(matchAccounts(people, [{ id: 'me', employeeId: '12' }], { employeeId: '1', profileId: 'me' }).byPerson.get('1')).toBeUndefined()
})
