import { expect, test } from '@playwright/test'
import { NOW, PEOPLE, QUESTIONS, RETAIL, ROUTES, TODAY, monthOf, sourceOf } from '../ai/questions'
import type { Query, Table } from '../../src/ai/contract'
import { lookUp, type LookMeeting, type LookSource } from '../../src/ai/look'
import { apart, findName, hasEither, hasWords, type Known } from '../../src/ai/names'
import { spanOf } from '../../src/ai/tables'
import { clock } from '../../src/clock'
import { meetingKey, meetingsInHrs } from '../../src/meetingsToReport'
import { labelWords } from '../../src/smartNames'
import { buildModel, compare, goalsFor, projectLines, projectNames, shareText } from '../../src/monthModel'
import { monthDays, type InsightMonth, type InsightRow } from '../../src/personalInsights'
import { dayLabel, hoursByCustomer, personLines, personMonth, projectCaps, taskCaps, teamCalendar } from '../../src/teamView'

// The tables that the app computes for an engine: the questions of tests/ai/questions.ts with their exact numbers, the same numbers as
// My month and Team by their own code, names in many spellings, and what is said when something is not known.
const DEC = { from: '2026-12-01', to: TODAY }, NOV = { from: '2026-11-01', to: '2026-11-30' }
const query = (more: Partial<Query> = {}): Query => ({
  about: 'reports', from: DEC.from, to: DEC.to, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', only: '', list: false, ...more
})
const look = async (more: Partial<Query>, source: LookSource = sourceOf()) => (await lookUp([query(more)], source))[0]
const minutes = (cell: string) => { const [, sign, hours, rest] = /^([+-]?)(\d+):(\d\d)$/.exec(cell)!; return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(rest)) }
const column = ({ head, rows }: Table, name: string) => { expect(head).toContain(name); return rows.map(row => row[head.indexOf(name)]) }
const sum = (table: Table, name = 'Hours') => column(table, name).reduce((all, cell) => all + minutes(cell), 0)

test.describe('the questions', () => {
  expect(QUESTIONS.length).toBeGreaterThanOrEqual(40)
  for (const { ask, manager, without, queries, tables } of QUESTIONS) test(ask, async () => {
    const found = await lookUp(queries, sourceOf({ manager, without }))
    expect(found).toHaveLength(tables.length)
    found.forEach((table, i) => {
      expect(table).toMatchObject(tables[i])
      for (const row of [...table.rows, ...(table.total.length ? [table.total] : [])]) expect(row).toHaveLength(table.head.length)
    })
  })
})

// ---------- the same as on the screens ----------
test('My month: the total, its parts, the projects with their tasks, the missing days and the comparison', async () => {
  const data = monthOf('2026-12'), before = monthOf('2026-11'), ready = (month: InsightMonth) => ({ state: 'ready' as const, data: month })
  const model = buildModel(['2026-11', '2026-12'], { '2026-11': ready(before), '2026-12': ready(data) }, TODAY), [{ whole: november, like }, { whole }] = model.views, { summary } = whole!
  const all = await look({}), days = monthDays(data, TODAY)
  expect(all.total.slice(1, 5)).toEqual([clock(summary.total), '100%', String(whole!.rows.length), String(days.reported)])
  expect(all.rows.map(row => row.slice(0, 3))).toEqual(([['Customers', summary.client], ['Internal', summary.internal], ['Unknown', summary.unknown]] as const).map(([name, part]) => [name, clock(part), shareText(part, summary.total)]))
  expect(all.notes).toEqual([`${clock(summary.meetings!)} of it in meetings.`])
  expect((await look({ to: '2026-12-31' })).notes).toContain(`${clock(days.later)} more reported for later days.`)

  expect((await look({ by: 'project' })).rows.map(row => row.slice(0, 2))).toEqual(summary.projects.map(({ customer, project, minutes: part }) => [projectNames(customer, project).join(' / '), clock(part)]))
  const lines = projectLines(whole!, like), payments = lines.find(({ project }) => project === 'Payments')!
  expect((await look({ projects: ['Payments'], by: 'task' })).rows.map(row => [row[0], row[2]])).toEqual(payments.tasks.map(({ task, minutes: part }) => [task, clock(part)]))
  expect((await look({ projects: ['Payments'], list: true })).rows.map(row => row[1])).toEqual([...payments.reports].reverse().map(({ from, to }) => `${from}–${to}`))

  const missing = await look({ about: 'days', only: 'missing' })
  expect(missing.rows.map(([day]) => day)).toEqual(days.missing.map(({ date }) => dayLabel(date)))
  expect(missing.total.at(-1)).toBe(clock(days.missing.reduce((left, day) => left + day.target - day.minutes, 0)))

  const versus = await look({ versusFrom: NOV.from, versusTo: NOV.to }), [hours] = versus.rows
  expect(hours.slice(0, 3)).toEqual(['Hours', clock(summary.total), clock(november!.summary.total)])
  expect(compare(summary.total, november!.summary.total, 'November').short).toBe(`${hours[4].slice(1)} less`)
  expect(versus.notes[1]).toBe(`At the same point, after ${like!.workdays} workdays (1–19 Nov 2026): ${clock(like!.summary.total)}.`)
  // The other way round it is the same comparison.
  expect((await look({ ...NOV, versusFrom: DEC.from, versusTo: DEC.to })).notes[1]).toBe(versus.notes[1])

  const [goal] = goalsFor(data, TODAY, sourceOf().goals)!, goals = await look({ about: 'caps', from: '', to: '', projects: ['Payments'] })
  expect(goals.rows.at(-1)).toEqual(['Orchid Bank / Payments', 'Your goal, December 2026, behind', clock(goal.target), clock(goal.actual), clock(goal.target - goal.actual), `${Math.floor((goal.actual * 100) / goal.target)}%`])
  expect(goals.notes).toContain(`Orchid Bank / Payments: ${clock(goal.expected)} of the goal by today.`)
})

test('Team: everybody\'s hours, missing days, customers and caps', async () => {
  const source = sourceOf({ manager: true }), team = source.team!, { days, holidays } = monthOf('2026-12'), rows = await team.rows('2026-12')
  const members = await Promise.all(PEOPLE.map(async person => ({ person, entries: await team.hours(person.id, DEC.from, DEC.to) })))
  const shared = teamCalendar(days, members.filter(({ person }) => person.id !== team.self).map(({ entries }) => new Map(entries.map(entry => [entry.date, entry.minutes]))))
  const months = members.map(({ person, entries }) => ({ person, entries, month: personMonth('2026-12', TODAY, person.id === team.self ? days : shared, holidays, entries) }))
  const people = await look({ about: 'team', by: 'person' }, source)
  expect(people.rows.map(row => [row[0], row[1], row[4]]).sort()).toEqual(months.map(({ person, month }) => [person.name, clock(month.total), String(month.missing.length)]).sort())

  const lines = months.flatMap(({ person, entries }) => personLines(person, entries, rows, name => name)), byCustomer = hoursByCustomer(lines, () => false)
  expect((await look({ about: 'team', by: 'customer' }, source)).rows.map(row => row.slice(0, 2))).toEqual(byCustomer.map(({ customer, minutes: part }) => [customer, clock(part)]))
  const projects = byCustomer.flatMap(({ customer, projects: list }) => list.map(({ project, minutes: part }) => [projectNames(customer, project).join(' / '), clock(part)]))
  expect((await look({ about: 'team', by: 'project' }, source)).rows.map(row => row.slice(0, 2)).sort()).toEqual(projects.sort())

  const missing = await look({ about: 'team', only: 'missing' }, source)
  expect(missing.rows.map(row => [row[0], row[2]]).sort()).toEqual(months.flatMap(({ person, month }) => (month.missing.length ? [[person.name, String(month.missing.length)]] : [])).sort())

  const caps = await look({ about: 'caps', from: '', to: '' }, source), used = await Promise.all(projectCaps(source.missions!).map(async cap => [cap.minutes, await source.used(cap.customer, cap.project)]))
  const tasks = taskCaps(source.missions!, source.taskUsed).map(({ cap, used: spent }) => [cap.minutes, spent])
  expect(caps.rows.filter(row => row[1].endsWith('cap')).map(row => [row[2], row[3]]).sort()).toEqual([...used, ...tasks].map(pair => pair.map(value => clock(value!))).sort())
})

test('a day that is off only for the manager is a workday for the others', async () => {
  const source = sourceOf({ manager: true }), base = monthOf('2026-12'), asked = new Set<string>()
  const month = async () => ({ ...base, days: base.days.map(day => (day.date === '2026-12-14' ? { ...day, minWorkLog: 0 } : day)) }), at = { from: '2026-12-14', to: '2026-12-14' }
  const team = { ...source.team!, hours: (id: string, from: string, to: string) => { asked.add(id); return source.team!.hours(id, from, to) } }
  // Only the hours of everybody show whose day off it is.
  expect((await look({ about: 'days', people: ['Dana'], ...at }, { ...source, team, month })).rows).toEqual([['Dana Levi', '1', '9:00', '9:00', '0:00']])
  expect(asked.size).toBe(PEOPLE.length)
  expect((await look({ about: 'days', ...at }, { ...source, month })).rows).toEqual([['Mon 14 Dec', '0:00', '9:00', '0:00']])
})

// ---------- sums that hold for every month ----------
/** The same numbers in each run. */
function dice(seed: number) {
  let state = seed
  return (count: number) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * count) }
}
test('whatever the grouping, the rows make the total and the days are the days of the month', async () => {
  for (let seed = 1; seed <= 25; seed++) {
    const roll = dice(seed * 7919), base = monthOf('2026-12'), places = [['Orchid Bank', 'Payments', 'Ledger review'], ['Orchid Bank', 'Mobile app', 'Screens'], [RETAIL, 'אתר חדש', 'פיתוח'], ['Globex', 'Globex', 'Support'], ['Commit', 'Management', 'One on one'], ['', '', '']]
    const rows = Array.from({ length: 5 + roll(60) }, (): InsightRow => {
      const [customer, project, task] = places[roll(places.length)], date = `2026-12-${String(1 + roll(31)).padStart(2, '0')}`
      return { date, customer, project, task, minutes: roll(6) ? 5 * (1 + roll(120)) : 0, meeting: false, category: !customer ? 'unknown' : customer === 'Commit' ? 'internal' : 'client', from: '', to: '', comment: '' }
    })
    const month = { ...base, rows, reported: [...new Set(rows.map(({ date }) => date))] }, source = { ...sourceOf(), month: async () => month }
    const total = rows.filter(({ date }) => date <= TODAY).reduce((all, row) => all + row.minutes, 0), all = await look({}, source), days = monthDays(month, TODAY)
    expect(minutes(all.total[1])).toBe(total)
    expect(all.total[4]).toBe(String(days.reported))
    for (const by of ['customer', 'project', 'task', 'day', 'week', 'month', 'weekday'] as const) expect(sum(await look({ by }, source)), `${seed} ${by}`).toBe(total)
    const each = await Promise.all(['Orchid Bank', RETAIL, 'Globex', 'Commit', 'No customer'].map(name => look({ customers: [name] }, source)))
    expect(each.filter(table => table.rows.length).reduce((part, table) => part + sum(table), 0), `${seed} each customer`).toBe(total)
    const list = await look({ list: true }, source)
    if (rows.length <= 40) expect(sum(list), `${seed} list`).toBe(total)
    const work = await look({ about: 'days' }, source), weeks = await look({ about: 'days', by: 'week' }, source), short = await look({ about: 'days', only: 'short' }, source), missing = await look({ about: 'days', only: 'missing' }, source)
    expect(minutes(work.total[2]), `${seed} days`).toBe(total)
    expect(sum(weeks, 'Reported')).toBe(total)
    expect(minutes(work.total[3])).toBe(minutes((short.total.at(-1) ?? '0:00')) + minutes(missing.total.at(-1) ?? '0:00'))
    expect(missing.rows).toHaveLength(days.missing.length)
  }
})

// ---------- names ----------
const known = (...names: string[]) => names.map((label): Known => ({ key: label, label, ways: [label] }))
const customersOf = (...names: string[]) => names.map(customerName => ({ ...ROUTES[0], id: customerName, customerName, projectName: customerName, name: 'Work' }))
const CUSTOMERS = ['Orchid Bank', 'Orchid Labs', 'Globex', 'Northwind', 'Acme Labs', RETAIL, 'ספורט הדגמה', 'בנק הדגמה', 'Phoenix Insurance', 'Blue River Foods', 'חברת החשמל דוגמה']
const PERSONS = ['Tal Ron', 'Dana Levi', 'Omer Katz', 'נועה בר', 'Dan Levi', 'יוסי כהן', 'Michal Shani', 'Gil Alon', 'Shira Ben-David']

test('a customer is found in Hebrew and in Latin letters, short and with a prefix', () => {
  const find = (name: string) => findName(name, known(...CUSTOMERS), customersOf(...CUSTOMERS)).hits.map(({ label }) => label)
  for (const [asked, ...wanted] of [
    ['orchid bank', 'Orchid Bank'], ['בנק אורכיד', 'Orchid Bank'], ['לאורכיד בנק', 'Orchid Bank'], ['אורכיד לאבס', 'Orchid Labs'], ['גלובקס', 'Globex'], ['לגלובקס', 'Globex'], ["נורת'ווינד", 'Northwind'], ['נורתווינד', 'Northwind'], ['north wind', 'Northwind'],
    ['אקמי', 'Acme Labs'], ['קמעונאות', RETAIL], ['sport', 'ספורט הדגמה'], ['הספורט', 'ספורט הדגמה'], ['בנק הדגמה', 'בנק הדגמה'], ['פניקס', 'Phoenix Insurance'], ['הפניקס', 'Phoenix Insurance'], ['בלו ריבר', 'Blue River Foods'], ['חברת חשמל', 'חברת החשמל דוגמה'],
    // A name that fits several is all of them.
    ['Orchid', 'Orchid Bank', 'Orchid Labs'], ['אורכיד', 'Orchid Bank', 'Orchid Labs'], ['הדגמה', RETAIL, 'ספורט הדגמה', 'בנק הדגמה']
  ]) expect(find(asked), asked).toEqual(wanted)
  for (const asked of ['Initech', 'Umbrella', 'Orchid Insurance', 'Orchid Retail', 'שקמה', 'לקוח', 'the', '', 'x', '123']) expect(find(asked), asked).toEqual([])
})

test('a colleague is found by the first name, and never taken for somebody whose name only looks like it', () => {
  const find = (name: string) => findName(name, known(...PERSONS)).hits.map(({ label }) => label)
  for (const [asked, ...wanted] of [
    ['דנה', 'Dana Levi'], ['דן', 'Dan Levi'], ['דנה לוי', 'Dana Levi'], ['לוי', 'Dana Levi', 'Dan Levi'], ['עומר', 'Omer Katz'], ['עומר כץ', 'Omer Katz'], ['Noa', 'נועה בר'], ['noa bar', 'נועה בר'], ['טל', 'Tal Ron'], ['Yossi', 'יוסי כהן'],
    ['מיכל שני', 'Michal Shani'], ['גיל', 'Gil Alon'], ['שירה', 'Shira Ben-David']
  ]) expect(find(asked), asked).toEqual(wanted)
  for (const asked of ['דינה', 'Dina', 'Dena', 'Ran', 'רן', 'Gal', 'גל', 'Bob', 'דנה כהן', 'Tal Levi']) expect(find(asked), asked).toEqual([])
  expect(findName('דנה כהן', known(...PERSONS)).close.map(({ label }) => label)).toEqual(['יוסי כהן', 'Dan Levi', 'Dana Levi'])
})

test('two spellings of one name sound the same, and two names do not', () => {
  const plain = (name: string) => labelWords(name).join(' ')
  for (const [a, b] of [
    ['נועה', 'Noa'], ['דנה', 'Dana'], ['יעל', 'Yael'], ['מיכל', 'Michal'], ['שירה', 'Shira'], ['עידו', 'Ido'], ['איתי', 'Itay'], ['רוני', 'Roni'], ['אביב', 'Aviv'], ['אורכיד', 'Orchid'], ['גלובקס', 'Globex'], ['פניקס', 'Phoenix'], ['הדר', 'Hadar'], ['אלון', 'Alon'], ['ליאור', 'Lior']
  ]) expect(apart(plain(a), plain(b)), `${a} ${b}`).toBeLessThanOrEqual(.15)
  for (const [a, b] of [['דנה', 'Dan'], ['דנה', 'Dina'], ['רן', 'Ron'], ['גל', 'Gil'], ['אלון', 'Ilan'], ['Dana', 'Dena'], ['Ron', 'Ran'], ['Tal', 'Gal'], ['מאי', 'Moria'], ['Globex', 'Globant']]) expect(apart(plain(a), plain(b)), `${a} ${b}`).toBeGreaterThan(.15)
})

test('words of a comment are found with prefixes and endings, and only as whole words', () => {
  for (const [asked, comment] of [
    ['migration', 'Data migration to the new ledger'], ['באג', 'תיקון באגים'], ['פגישות', 'הפגישה עם הלקוח'], ['הסבה', 'הסבת נתונים לענן'], ['ענן', 'מעבר לענן'], ['עליה', 'עלייה לאוויר'], ['fixing', 'Login fix'], ['release', 'released to production'],
    ['plan', 'sprint planning'], ['deploy', 'Deployment'], ['sprint planning', 'Planning of the sprint'], ['PROJ-12', 'work on PROJ-12'], ['', 'anything']
  ]) expect(hasWords(asked)(comment), `${asked} in ${comment}`).toBe(true)
  for (const [asked, comment] of [['test', 'latest build'], ['ai', 'said'], ['bug', 'debugging'], ['PROJ-12', 'PROJ-123'], ['sprint planning', 'sprint review'], ['product', 'to production'], ['use', 'user']]) expect(hasWords(asked)(comment), `${asked} in ${comment}`).toBe(false)
})

test('of several words with a line between them one is enough', async () => {
  for (const [asked, comment] of [['migration | הסבה', 'הסבת נתונים לענן'], ['migration | הסבה', 'Data migration'], ['sprint planning | release', 'The release'], ['fix |', 'Login fix'], [' | ', 'anything']]) expect(hasEither(asked)(comment), `${asked} in ${comment}`).toBe(true)
  for (const [asked, comment] of [['migration | הסבה', 'Login fix'], ['sprint planning | release', 'sprint review'], ['fix |', 'anything']]) expect(hasEither(asked)(comment), `${asked} in ${comment}`).toBe(false)
  const both = await look({ words: 'planning | import', list: true }), each = await Promise.all(['planning', 'import'].map(words => look({ words, list: true })))
  expect(both.title).toContain('with "planning" or "import"')
  expect(both.rows.map(row => row.join()).sort()).toEqual([...new Set(each.flatMap(({ rows }) => rows.map(row => row.join())))].sort())
  expect((await look({ words: 'nowhere | never' })).notes[0]).toBe('No comment has "nowhere" or "never".')
})

test('a name in the wrong list, a nickname and the name of this device find the same customer', async () => {
  const source = { ...sourceOf(), shown: (name: string) => (name === 'Globex' ? 'The Globe' : name), routes: ROUTES.map(route => ({ ...route, alias: route.customerName === 'Globex' ? 'The Globe' : '', learnedAliases: route.customerName === 'Globex' ? ['סגולים'] : [] })) }
  for (const name of ['Globex', 'the globe', 'סגולים']) expect((await look({ customers: [name] }, source)).rows[0].slice(0, 2), name).toEqual(['The Globe', '18:30'])
  expect((await look({ customers: ['Payments'] })).rows[0].slice(0, 2)).toEqual(['Orchid Bank / Payments', '43:00'])
  expect((await look({ tasks: ['Orchid Bank'] })).rows[0].slice(0, 2)).toEqual(['Orchid Bank', '59:00'])
  expect((await look({ customers: ['אורכיד'], projects: ['Mobile app'], tasks: ['screens'] })).rows[0].slice(0, 2)).toEqual(['Orchid Bank / Mobile app · Screens', '16:00'])
})

test('a name that fits nothing gets no numbers, and the others of the question keep theirs', async () => {
  expect(await look({ customers: ['Payments of Globex'] })).toMatchObject({ rows: [], total: [], head: [] })
  const wrong = await look({ customers: ['Globex'], projects: ['Payments'] })
  expect(wrong).toMatchObject({ rows: [], notes: ['"Payments" fits no project of Globex.'] })
  const one = await look({ customers: ['Globex', 'Initech'] })
  expect(one.rows).toEqual([['Globex', '18:30', '17%', '4', '4', '4:38']])
  expect(one.notes).toEqual(['"Initech" fits no customer.'])
  const nobody = await look({ about: 'team', people: ['Bob'] }, sourceOf({ manager: true }))
  expect(nobody).toMatchObject({ rows: [], notes: ['"Bob" fits nobody in the team.'] })
})

// ---------- the time ----------
test('times are repaired, and what is still to come does not count', () => {
  const span = (from: string, to: string, months?: number) => { const { notes, ...rest } = spanOf(from, to, TODAY, months); return { ...rest, notes: notes.length } }
  expect(span('2026-11-01', '2026-11-31')).toEqual({ from: '2026-11-01', to: '2026-11-30', until: '', notes: 0 })
  expect(span('2026-11-30', '2026-11-01')).toEqual({ from: '2026-11-01', to: '2026-11-30', until: '', notes: 0 })
  expect(span('2026-12-01', '2026-12-31')).toEqual({ from: '2026-12-01', to: TODAY, until: '2026-12-31', notes: 0 })
  expect(span('2026-12-27', '2026-12-31')).toEqual({ from: '2026-12-27', to: '2026-12-31', until: '', notes: 0 })
  expect(span('2026-12-27', '')).toEqual({ from: '2026-12-27', to: '2026-12-31', until: '', notes: 0 })
  expect(span('', '')).toEqual({ from: '2026-01-01', to: TODAY, until: '', notes: 1 })
  expect(span('2024-03-05', '')).toEqual({ from: '2026-01-01', to: TODAY, until: '', notes: 1 })
  expect(span('', '', 3)).toEqual({ from: '2026-10-01', to: TODAY, until: '', notes: 1 })
  expect(span('nonsense', '2026-13-45')).toEqual({ from: '2026-01-01', to: TODAY, until: '', notes: 1 })
  // A time without a beginning or an end, as an engine can write it.
  for (const end of ['2030-12-31', '2099-12-31', '9999-12-31']) expect(span('2026-12-01', end), end).toEqual({ from: '2026-12-01', to: TODAY, until: '2027-01-31', notes: 0 })
  expect(span('2028-03-01', '9999-12-31')).toEqual({ from: '2028-03-01', to: '2028-03-31', until: '', notes: 0 })
  expect(span('9999-12-31', '2026-12-01')).toEqual({ from: '2026-12-01', to: TODAY, until: '2027-01-31', notes: 0 })
  for (const always of ['0001-01-01', '1970-01-01', '9999-12-01']) expect(span(always, '9999-12-31'), always).toEqual({ from: '2026-01-01', to: TODAY, until: '2027-01-31', notes: 1 })
  // The year that ends next month is still this year.
  expect(span('2026-02-01', '2027-01-31')).toEqual({ from: '2026-02-01', to: TODAY, until: '2027-01-31', notes: 0 })
})

test('weeks begin on Sunday, and a week or a month without a report is a row, a day is not', async () => {
  const weeks = await look({ from: '2026-11-22', to: '2026-12-12', by: 'week' })
  expect(column(weeks, 'Week')).toEqual(['22–28 Nov', '29 Nov – 5 Dec', '6–12 Dec'])
  expect((await look({ from: '2026-10-01', to: '2026-11-30', by: 'month' })).rows.map(row => row.slice(0, 2))).toEqual([['October 2026', '0:00'], ['November 2026', '185:00']])
  expect(column(await look({ from: '2026-12-06', to: '2026-12-12', by: 'day' }), 'Day')).toEqual(['Sun 6 Dec', 'Wed 9 Dec', 'Fri 11 Dec'])
})

// ---------- what does not load ----------
test('what did not load is said and is never a zero', async () => {
  const gone = await look({ from: '2026-10-01' }, sourceOf({ without: ['2026-10', '2026-11', '2026-12'] }))
  expect(gone).toMatchObject({ head: [], rows: [], notes: ['October 2026, November 2026, December 2026 did not load and are not counted.'] })
  const part = await look({ from: '2026-11-22', by: 'week' }, sourceOf({ without: ['2026-11'] }))
  expect(column(part, 'Week')).toEqual(['1–5 Dec', '6–12 Dec', '13–19 Dec', '20–23 Dec'])
  expect(part.notes[0]).toBe('November 2026 did not load and is not counted.')
  for (const more of [{ about: 'days' as const }, { about: 'days' as const, only: 'missing' as const }, { about: 'meetings' as const }, { customers: ['Globex'] }, { list: true }])
    expect(await look(more, sourceOf({ without: ['2026-12'] })), JSON.stringify(more)).toMatchObject({ rows: [], notes: ['December 2026 did not load and is not counted.'] })
  expect(await look({ about: 'meetings', ...NOV })).toMatchObject({ rows: [], notes: ['The calendar of November 2026 was never synced.'] })

  const people = await look({ about: 'team', by: 'person' }, sourceOf({ manager: true, without: ['7003'] }))
  expect(column(people, 'Person')).toEqual(['Dana Levi', 'נועה בר', 'Tal Ron'])
  expect(people.notes).toEqual(['Omer Katz did not load and is not counted.'])
  expect(await look({ about: 'team', people: ['Omer'], by: 'customer' }, sourceOf({ manager: true, without: ['7003'] }))).toMatchObject({ rows: [], notes: ['Omer Katz did not load and is not counted.'] })
  // Without its calendar nobody knows who has missing days, but the hours are known.
  const hours = await look({ about: 'team', by: 'person' }, sourceOf({ manager: true, without: ['2026-12'] }))
  expect(hours.head).toEqual(['Person', 'Hours', 'Share', 'Days'])
  expect(hours.notes).toEqual(['Missing days are not known, because the calendar did not load.'])
  // Without the synced reports the hours are still those of HRS, but nobody knows the comments.
  const bare = sourceOf({ manager: true, without: ['rows 2026-12'] })
  expect((await look({ about: 'team', by: 'customer' }, bare)).total[1]).toBe('496:15')
  expect(await look({ about: 'team', words: 'import' }, bare)).toMatchObject({ rows: [], notes: ['The projects, times and comments of December 2026 did not load.'] })

  const month = { ...monthOf('2026-12'), holidaysKnown: false }
  expect((await look({ about: 'days' }, { ...sourceOf(), month: async () => month })).notes).toContain('The holidays of December 2026 did not load, so one may count as a workday.')
  // HRS did not name the closed tasks, so their projects stand as customers. Every table of these reports says so.
  const unnamed = { ...sourceOf(), month: async () => ({ ...monthOf('2026-12'), namesKnown: false as const }) }
  expect((await look({ about: 'reports', by: 'customer' }, unnamed)).notes).toContain('Some customers of December 2026 did not load, so their projects stand in their place.')
  const caps = await look({ about: 'caps', from: '', to: '' }, sourceOf({ manager: true, without: ['caps'] }))
  expect(caps.notes).toContain('The caps are not known.')
  expect(column(caps, 'Kind')).toEqual(['Your goal, December 2026, behind'])
  const used = await look({ about: 'caps', from: '', to: '', customers: ['Globex'] }, sourceOf({ manager: true, without: ['Globex'] }))
  expect(used.rows).toEqual([['Globex', 'Project cap', '100:00', '—', '—', '—']])
  expect(used.notes).toContain('How much of Globex is used did not load.')
})

test('two times are compared only by those who loaded for both', async () => {
  const source = sourceOf({ manager: true }), team = { ...source.team!, hours: (id: string, from: string, to: string) => (id === '7003' && from < '2026-12' ? Promise.reject(new Error('HRS returned 503.')) : source.team!.hours(id, from, to)) }
  const table = await look({ about: 'team', by: 'person', versusFrom: NOV.from, versusTo: NOV.to }, { ...source, team })
  expect(column(table, 'Person')).toEqual(['Dana Levi', 'נועה בר', 'Tal Ron'])
  expect(table.total.slice(1, 3)).toEqual([clock(140 * 60 + 133 * 60 + 107 * 60 + 15), '185:00'])
  expect(table.notes).toEqual(['Omer Katz did not load and is not counted.'])
})

test('it never throws, and one table that fails leaves the others alone', async () => {
  const source = { ...sourceOf(), shown: (name: string) => { if (name === 'Globex') throw new Error('broken'); return name } }
  const [broken, fine] = await lookUp([query({ by: 'customer' }), query({ about: 'days', only: 'over' })], source)
  expect(broken).toEqual({ title: '', head: [], rows: [], total: [], notes: ['This could not be looked up.'] })
  expect(fine.rows).toHaveLength(2)
  expect(await lookUp([], sourceOf())).toEqual([])
})

test('at most two requests at a time, and nothing is read twice for one sentence', async () => {
  let running = 0, peak = 0
  const asked: string[] = [], slow = async <T,>(name: string, value: Promise<T>) => { asked.push(name); peak = Math.max(peak, ++running); await new Promise(done => setTimeout(done, 5)); running--; return value }
  const source = sourceOf({ manager: true }), team = source.team!
  await lookUp([query({ from: '2026-07-01' }), query({ from: '2026-07-01', by: 'customer' }), query({ about: 'team', by: 'person' }), query({ about: 'caps', from: '', to: '' })], {
    ...source, month: month => slow(month, source.month(month)), used: (...at) => slow(`used ${at.join()}`, source.used(...at)),
    team: { ...team, hours: (...at) => slow(at.join(), team.hours(...at)), rows: month => slow(`rows ${month}`, team.rows(month)) }
  })
  expect(peak).toBe(2)
  expect(new Set(asked).size).toBe(asked.length)
  expect(asked).toHaveLength(6 + 4 + 1 + 3)
})

test('forty rows at most, the newest of a list and the largest of a grouping', async () => {
  const base = monthOf('2026-12'), rows = Array.from({ length: 52 }, (_, i): InsightRow => ({
    date: `2026-12-${String(1 + (i % 20)).padStart(2, '0')}`, customer: `Customer ${String(i).padStart(2, '0')}`, project: 'One', task: 'Work', minutes: 10 + i, meeting: false, category: 'client', from: '', to: '', comment: ''
  }))
  const source = { ...sourceOf(), month: async () => ({ ...base, rows, reported: [] }) }, all = rows.reduce((part, row) => part + row.minutes, 0)
  const by = await look({ by: 'customer' }, source), list = await look({ list: true }, source)
  expect(by.rows).toHaveLength(40)
  expect(by.rows[0].slice(0, 2)).toEqual(['Customer 51', clock(61)])
  expect(by.notes).toEqual(['and 12 more'])
  expect(minutes(by.total[1])).toBe(all)
  expect(list.rows).toHaveLength(40)
  expect([list.rows[0][0], list.rows.at(-1)![0]]).toEqual(['Sat 5 Dec', 'Sun 20 Dec'])
  expect(list.total).toEqual(['52 reports', '', '', '', clock(all)])
  expect(list.notes).toEqual(['and 12 more, earlier'])
})

// ---------- who may see what ----------
test('colleagues are only for a manager, however the question is put', async () => {
  for (const more of [{ about: 'team' as const }, { by: 'person' as const }, { people: ['Dana'] }, { about: 'days' as const, people: ['Dana'] }, { about: 'team' as const, only: 'missing' as const }])
    expect(await look(more), JSON.stringify(more)).toEqual({ title: 'Team', head: [], rows: [], total: [], notes: ['Only a manager sees this.'] })
  // "me" is nobody else.
  expect((await look({ people: ['אני'] })).total[1]).toBe('107:15')
  expect(await look({ about: 'team', only: 'toReport' }, sourceOf({ manager: true }))).toMatchObject({ rows: [], notes: ['Only your own calendar is known here.'] })
  // A manager whose people did not load is not told to be none.
  const boss = sourceOf({ manager: true })
  for (const team of [null, { ...boss.team!, people: [] }]) expect(await look({ about: 'team' }, { ...boss, team })).toMatchObject({ rows: [], notes: ['The team is not available.'] })
})

test('without Team only the own projects say how much of their cap is used', async () => {
  const asked: string[] = [], source = sourceOf(), watched = { ...source, used: (customer: string, project: string) => { asked.push(project); return source.used(customer, project) } }
  const mine = await look({ about: 'caps', from: '', to: '' }, watched)
  expect(column(mine, 'Project')).toEqual(['Globex', 'Orchid Bank / Payments', 'Orchid Bank / Mobile app · Screens', 'Orchid Bank / Payments'])
  const other = await look({ about: 'caps', from: '', to: '', customers: ['Northwind'] }, watched)
  expect(other.rows).toEqual([['Northwind', 'Project cap', '50:00', '—', '—', '—']])
  expect(other.notes).toContain('Only a manager sees how much of Northwind is used.')
  expect(asked.sort()).toEqual(['Globex', 'Payments'])
  expect((await look({ about: 'caps', from: '', to: '', customers: ['Northwind'] }, sourceOf({ manager: true }))).rows).toEqual([['Northwind', 'Project cap', '50:00', '0:00', '50:00', '0%']])
  expect(await look({ about: 'caps', from: '', to: '', customers: [RETAIL] })).toMatchObject({ rows: [], notes: ['There is no cap and no goal.'] })
  expect((await look({ about: 'caps', from: '', to: '' }, { ...source, goals: null })).notes).toContain('Your goals did not load.')
  // A cap of a whole project has no task name, so nothing finds it by one.
  expect(await look({ about: 'caps', from: '', to: '', tasks: ['.*'] })).toMatchObject({ title: 'Caps', rows: [], notes: [expect.stringMatching(/^"\.\*" fits no task\./)] })
  // What did not load can hold one, so nobody says that there is none.
  expect(await look({ about: 'caps', from: '', to: '', customers: [RETAIL] }, { ...source, missions: null })).toMatchObject({ rows: [], notes: ['The caps are not known.'] })
})

// ---------- the times that HRS leaves out of a month ----------
const untimed = (day: LookSource['day']): LookSource => ({ ...sourceOf({ noTimes: true }), day })
test('the days of a short list are asked for their times, a long list does without', async () => {
  const asked: string[] = [], source = untimed(date => { asked.push(date); return sourceOf().day(date) }), week = { from: '2026-12-13', to: '2026-12-19', list: true }
  expect(await look(week, source)).toEqual(await look(week))
  expect(asked.sort()).toEqual(['2026-12-13', '2026-12-14', '2026-12-16', '2026-12-17'])
  expect((await look({ list: true }, source)).head).toEqual(['Day', 'Project', 'Task', 'Comment', 'Hours'])
  expect(asked).toHaveLength(4)
  // A day that does not answer keeps its reports.
  const silent = await look(week, untimed(() => Promise.reject(Error('HRS returned 503.'))))
  expect(silent.head).toEqual(['Day', 'Project', 'Task', 'Comment', 'Hours'])
  expect(silent.total).toEqual(['6 reports', '', '', '', '31:45'])
})
test('each report gets its own times, and what HRS keeps by hours alone gets none', async () => {
  const row = (task: string, taskId: number, comment = 'Call', more: Partial<InsightRow> = {}): InsightRow => ({ ...monthOf('2026-12').rows[0], date: '2026-12-22', minutes: 60, task, taskId, comment, from: '', to: '', ...more })
  const report = (taskId: number, from: string, to: string, comment = 'Call') => ({ date: '2026-12-22', minutes: 60, taskId, comment, from, to })
  const source: LookSource = {
    ...sourceOf(), month: async () => ({ ...monthOf('2026-12'), rows: [row('Hours', 3, 'Call', { from: '00:00', to: '00:00' }), row('One', 1), row('Two', 2), row('One', 1), row('New', 1, 'Just now')] }),
    day: async () => [report(2, '09:00', '10:00'), report(1, '10:00', '11:00'), report(1, '14:00', '15:00'), report(3, '', '')]
  }
  const list = await look({ from: '2026-12-22', to: '2026-12-22', list: true }, source)
  expect(list.rows.map(cells => [cells[1], cells[3]])).toEqual([['', 'Hours'], ['', 'New'], ['09:00–10:00', 'Two'], ['10:00–11:00', 'One'], ['14:00–15:00', 'One']])
})
test('a meeting that was reported in other words is known by its times, as on Log', async () => {
  const all = monthOf('2026-12').rows.concat(monthOf('2026-11').rows).filter(({ date }, i, rows) => date <= TODAY && rows[i - 1]?.date !== date).map(({ date, from, to }): Omit<LookMeeting, 'reported'> => ({ subject: `Talk of ${date}`, startTime: `${date} ${from}`, endTime: `${date} ${to}`, customer: '', people: [] }))
  const asked: string[] = [], meetings: LookSource['meetings'] = (month, reports) => {
    const own = all.filter(({ startTime }) => startTime.startsWith(month)), held = meetingsInHrs(own, reports)
    return own.map(meeting => ({ ...meeting, reported: held.has(meetingKey(meeting)) }))
  }
  const source = { ...untimed(date => { asked.push(date); return sourceOf().day(date) }), meetings }
  expect(await look({ about: 'meetings', only: 'toReport' }, source)).toMatchObject({ title: 'Meetings to report, 1–23 Dec 2026', rows: [], notes: ['None.'] })
  expect(new Set(asked).size).toBe(asked.length)
  expect(asked).toHaveLength(all.filter(({ startTime }) => startTime > DEC.from).length)
  // Not more days than a month has, the newest first, and the rest is said.
  asked.length = 0
  const both = await look({ about: 'meetings', only: 'toReport', from: NOV.from, by: 'month' }, source), open = all.length - 31
  expect(asked).toHaveLength(31)
  expect(both.rows.map(cells => cells.slice(0, 2))).toEqual([['November 2026', String(open)], ['December 2026', '0']])
  expect(both.notes).toEqual([`Without the times of ${open} days, a meeting that was reported in other words counts as open.`])
  // The same when a day does not answer.
  const silent = await look({ about: 'meetings', only: 'toReport', from: '2026-12-22' }, { ...untimed(() => Promise.reject(Error('HRS returned 503.'))), meetings })
  expect(silent).toMatchObject({ notes: ['Without the times of 2 days, a meeting that was reported in other words counts as open.'] })
  expect(silent.rows).toHaveLength(2)
})

// ---------- days and meetings ----------
test('a report without any length is a day with a report, as on My month', async () => {
  const base = monthOf('2026-12'), month = { ...base, reported: [...base.reported!, '2026-12-07'] }, source = { ...sourceOf(), month: async () => month }
  expect((await look({}, source)).total[4]).toBe(String(monthDays(month, TODAY).reported))
  expect(column(await look({ about: 'days', only: 'missing' }, source), 'Day')).toEqual(['Tue 15 Dec'])
  expect(column(await look({ about: 'days', only: 'short' }, source), 'Day')).toEqual(['Thu 3 Dec', 'Mon 7 Dec', 'Wed 16 Dec'])
})

test('days with a customer are the hours of that customer, day by day', async () => {
  const days = await look({ about: 'days', customers: ['Globex'] })
  expect(days.title).toBe('Hours by day for Globex, 1–23 Dec 2026')
  expect(column(days, 'Day')).toEqual(['Tue 1 Dec', 'Fri 11 Dec', 'Wed 16 Dec', 'Mon 21 Dec'])
  expect((await look({ about: 'days', only: 'missing', customers: ['Globex'] })).notes).toContain('These are whole days, whatever the customer.')
})

test('meetings by customer, by person and by week, each once in the sum', async () => {
  const customers = await look({ about: 'meetings', by: 'customer' })
  expect(customers.rows).toEqual([['No customer', '3', '5:00', '63%', '2'], ['Orchid Bank', '2', '2:00', '25%', '1'], ['Commit', '1', '1:00', '13%', '0']])
  const people = await look({ about: 'meetings', by: 'person' })
  expect(people.rows).toEqual([['Dana Levi', '4', '3:30', '2'], ['No names', '1', '3:00', '0'], ['Omer Katz', '2', '2:30', '1'], ['נועה בר', '1', '1:00', '1']])
  expect(people.total).toEqual(['Total', '6', '8:00', '3'])
  expect((await look({ about: 'meetings', by: 'week' })).rows.map(row => row.slice(0, 2))).toEqual([['1–5 Dec', '1'], ['6–12 Dec', '1'], ['13–19 Dec', '3'], ['20–23 Dec', '1']])
  // A title that names the customer is enough, and so is somebody who took part.
  expect(column(await look({ about: 'meetings', customers: ['Globex'], list: true, to: '2026-12-31' }), 'Meeting')).toEqual(['Globex kickoff', 'Globex demo'])
  // From today on, as an engine can write it.
  expect(column(await look({ about: 'meetings', list: true, from: TODAY, to: '9999-12-31' }), 'Meeting')).toEqual(['Orchid planning', 'Globex demo'])
  expect(column(await look({ about: 'meetings', people: ['נועה'], list: true }), 'Meeting')).toEqual(['Design review'])
  expect(column(await look({ about: 'meetings', words: 'review', list: true }), 'Meeting')).toEqual(['Design review'])
  expect(await look({ about: 'meetings', customers: ['Initech'] })).toMatchObject({ rows: [], notes: ['"Initech" fits no meeting.'] })
  const versus = await look({ about: 'meetings', from: '2026-12-13', to: '2026-12-19', versusFrom: '2026-12-01', versusTo: '2026-12-12' })
  expect(versus.rows).toEqual([['Meetings', '3', '2', '+1', '+50%'], ['Hours', '5:00', '2:30', '+2:30', '+100%'], ['To report', '1', '1', '0', '0%']])
})

test('a meeting that is reported, open, past midnight or still to come is told apart as on Log', async () => {
  const meeting = (subject: string, day: string, from: string, to: string, more: Partial<LookMeeting> = {}): LookMeeting => ({ subject, startTime: `2026-12-${day} ${from}`, endTime: `2026-12-${day} ${to}`, customer: '', people: [], reported: false, ...more })
  const twice = meeting('Standup', '20', '09:00', '09:15'), source = { ...sourceOf(), now: NOW, meetings: () => [twice, { ...twice }, meeting('Now', '23', '14:30', '15:30'), meeting('Over', '23', '14:00', '15:00'), meeting('Done', '21', '10:00', '11:00', { reported: true }), meeting('No length', '21', '10:00', '10:00')] }
  expect((await look({ about: 'meetings', list: true }, source)).rows.map(row => [row[2], row[4]])).toEqual([['Standup', 'To report'], ['Done', 'Reported'], ['Over', 'To report'], ['Now', 'Later']])
  expect(await look({ about: 'meetings', only: 'toReport', by: 'day' }, source)).toMatchObject({ rows: [['Sun 20 Dec', '1', '0:15', '20%', '1'], ['Wed 23 Dec', '1', '1:00', '80%', '1']] })
  expect(await look({ about: 'meetings', from: '2026-12-01', to: '2026-12-10' }, { ...source, meetings: () => [] })).toMatchObject({ rows: [['All', '0', '0:00']], notes: [] })
})

test('a meeting that was reported ahead is still to come, whatever the meetings are added up by', async () => {
  const talk = (day: string, reported = true): LookMeeting => ({ subject: 'Talk', startTime: `2026-12-${day} 09:00`, endTime: `2026-12-${day} 11:00`, customer: 'Globex', people: ['Dana Levi'], reported })
  const source = { ...sourceOf(), meetings: (month: string) => (month === '2026-12' ? [talk('08'), talk('15'), talk('29'), talk('30', false)] : []) }, year = { about: 'meetings', to: '2026-12-31' } as const
  for (const by of ['', 'customer', 'person', 'day', 'week', 'month'] as const) {
    const { rows, total, notes } = await look({ ...year, by }, source)
    expect((total.length ? total : rows[0]).slice(1, 3), by).toEqual(['2', '4:00'])
    expect(notes, by).toEqual(expect.arrayContaining(['2 more are still to come: 4:00.']))
  }
  expect(column(await look({ ...year, by: 'day' }, source), 'Day')).toEqual(['Tue 8 Dec', 'Tue 15 Dec'])
  expect((await look({ ...year, versusFrom: NOV.from, versusTo: NOV.to }, source)).rows[1].slice(0, 3)).toEqual(['Hours', '4:00', '0:00'])
  // One by one they are all there, and so they are for whoever asks for what is to come.
  const list = await look({ ...year, list: true }, source)
  expect([list.rows.map(row => row[4]), list.notes, list.title]).toEqual([['Reported', 'Reported', 'Reported', 'Later'], ['2 of them are still to come: 4:00.'], 'Meetings, 1–31 Dec 2026'])
  const past = { ...source, meetings: (month: string) => (month === '2026-12' ? [talk('08'), talk('15', false)] : []) }
  expect((await look({ ...year, list: true }, past)).notes).toEqual(['None after today.'])
  expect(await look({ ...year, only: 'toReport' }, past)).toMatchObject({ title: 'Meetings to report, 1–23 Dec 2026', notes: [] })
  expect(await look({ ...year, from: '2026-12-24', by: 'customer' }, source)).toMatchObject({ rows: [['Globex', '2', '4:00', '0']], notes: [] })
  // What was reported ahead for later today is in the reports of today, too.
  expect(await look({ about: 'meetings', by: 'customer' }, { ...source, meetings: () => [{ ...talk('23'), startTime: '2026-12-23 16:00', endTime: '2026-12-23 17:00' }] })).toMatchObject({ rows: [['Globex', '1', '1:00', '0']], notes: [] })
})
