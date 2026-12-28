import { expect, test } from '@playwright/test'
import { readMonths, writeFacts, type Months } from '../../src/ai/facts'
import type { Route } from '../../src/smartLog'
import { buildSmartContext } from '../../src/smartV2Context'
import type { VMeeting } from '../../src/smartV2Types'

// What an engine is told before it reads a message. No window, no engine; every name is invented.
const route = (taskId: number, customerName: string, projectName: string, name: string, alias = ''): Route =>
  ({ id: `hrs-route-${taskId}`, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias, label: name })
const routes = [route(70101, 'Acme Labs', 'Website', 'Design sync', 'The lab'), route(70102, 'Acme Labs', 'Website', 'Support'), route(70103, 'גלים', 'הגירה', 'בדיקות')]
const TODAY = '2026-12-27'
type Row = { taskId: number; hours_HHMM: string; comment: string; from?: string; to?: string; exact?: [string, string] }
const row = (taskId: number, hours_HHMM: string, comment: string, exact?: [string, string]): Row => ({ taskId, hours_HHMM, comment, exact })
const HELD: Record<string, Row[]> = {
  '2026-11-30': [row(70102, '09:00', 'Old words')],
  '2026-12-10': [row(70101, '09:00', 'Told no more')],
  '2026-12-21': [row(70101, '04:30', 'Prepared slides [HRS-PM:0000-secret-1]', ['09:00', '13:30']), row(70103, '02:00', 'בדיקה עם noa@example.invalid', ['13:30', '15:30'])],
  '2026-12-22': [row(70999, '09:00', 'Closed task')]
}
/** The app's own context over days in memory: a month comes without times, as HRS sends it. */
function world({ fails = '', meetings = [] as VMeeting[], selected = TODAY, held = HELD } = {}) {
  const asked: string[] = [], days = Array.from({ length: 92 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), workday = new Date(date).getUTCDay() < 5
    return { date, isHoliday: date === '2026-12-24', minWorkLog: workday ? 9 : 0, reports: held[date] ?? (workday && date < '2026-12-20' && !(date in HELD) && date > '2026-11-30' ? [row(70101, '09:00', 'Regular')] : []) }
  })
  const ctx = buildSmartContext({
    today: TODAY, selected, routes, open: () => ({ live: async () => true, timed: async () => [] }), holidays: async () => new Set<string>(),
    read: async (from: string, to: string) => from.startsWith(fails || 'never') ? null : { days: days.filter(day => day.date >= from && day.date <= to) },
    dateKey: (day: { date: string }) => day.date, target: (day: { minWorkLog: number }) => day.minWorkLog * 60, mission: () => null, clean: (entry: Row) => entry.comment, range: () => null,
    times: async (date: string, reports: Row[]) => { asked.push(date); return reports.map(({ exact }) => ({ from: exact?.[0] ?? '', to: exact?.[1] ?? '' })) },
    name: (entry: Row) => `Old customer | Task ${entry.taskId === 70999 ? 'of last year' : ''}`, own: [], meetings: () => meetings, toReport: (month: string) => meetings.filter(({ date, to }) => date.startsWith(month) && `${date} ${to}` < `${TODAY} 14:05`)
  } as never)
  return { ctx, asked }
}
const facts = async (more: Partial<Parameters<typeof writeFacts>[0]> = {}, options: Parameters<typeof world>[0] = {}, known?: Parameters<typeof writeFacts>[1]) => {
  const { ctx, asked } = world(options)
  return { ...writeFacts({ ctx, time: '14:05', routes, nicknames: [{ alias: 'גלי', customer: 'גלים' }] as never, months: await readMonths(ctx), draft: [], ...more }, known), asked }
}

test('the tasks, the days and the hour are told in short lines, and nothing of the inside of the app', async () => {
  const { text, asked } = await facts()
  expect(text).toContain(['TASKS: number, customer | project | task. Most used first.', 't1 Acme Labs | Website | Design sync', 't2 Acme Labs | Website | Support', 't3 גלים | הגירה | בדיקות'].join('\n'))
  expect(text).toContain('OTHER NAMES OF CUSTOMERS\nAcme Labs = The lab\nגלים = גלי')
  expect(text).toContain('Today is 2026-12-27 Sun, 14:05. Chosen in the calendar: 2026-12-27 Sun. A usual workday has 9:00.')
  // The last days have their times and comments. Another day has lengths, and HRS is not asked about it once more.
  expect(text).toMatch(/2026-12-21 Mon 6:30\/9:00 missing 2:30: r\d+ 09:00-13:30 t1 "Prepared slides"; r\d+ 13:30-15:30 t3 "בדיקה עם"/)
  expect(text).toMatch(/2026-12-10 Thu 9:00\/9:00: r\d+ 9:00 t1\n/)
  expect(asked.sort()).toEqual(['2026-12-21', '2026-12-22'])
  expect(text).toMatch(/2026-12-22 Tue 9:00\/9:00: r\d+ 9:00 another task: Old customer\/Task of last year "Closed task"/)
  expect(text).toContain('\n2026-12-20 Sun 0:00/9:00 missing 9:00\n')
  expect(text).toContain('\n2026-12-24 Thu holiday\n')
  // Today can still be filled, so nothing is missing in it. A weekend without a report is not worth a line.
  expect(text).toContain('\n2026-12-27 Sun 0:00/9:00 today\n')
  expect(text).not.toContain('2026-12-25')
  expect(text).toContain('\n2026-11-01 Sun 0:00/9:00 missing 9:00\n')
  for (const secret of ['7010', 'hrs-route', 'HRS-PM', 'secret', '@', 'Old words']) expect(text).not.toContain(secret)
})

test('a chosen day of an earlier month brings that month and the one before, and is told exactly', async () => {
  const { text, asked } = await facts({}, { selected: '2026-11-30' })
  expect(text).toMatch(/2026-11-30 Mon 9:00\/9:00: r\d+ 9:00 t2 "Old words"/)
  expect(text).toContain('Chosen in the calendar: 2026-11-30 Mon')
  expect(text).toContain('2026-10-01 Thu')
  expect(text).toContain('2026-12-27 Sun')
  expect(asked).toContain('2026-11-30')
})

test('a month that did not answer is said, and is not a month without reports', async () => {
  const { text } = await facts({}, { fails: '2026-11' })
  expect(text).toContain('2026-11: HRS did not answer. Nothing is known about its days.')
  expect(text).not.toContain('2026-11-01')
  expect(text).toContain('2026-12-21 Mon')
})

test('a number means the same as long as the conversation lasts', async () => {
  const first = await facts()
  // Another order of the tasks, one report less and a new one.
  const held = { ...HELD, '2026-12-20': [row(70102, '01:00', 'New')], '2026-12-21': HELD['2026-12-21'].slice(1) }
  const next = await facts({ routes: [...routes].reverse() }, { held }, first.numbers)
  expect(next.text).toContain('t3 גלים | הגירה | בדיקות\nt2 Acme Labs | Website | Support\nt1 Acme Labs')
  const number = (text: string, comment: string) => new RegExp(`(r\\d+) [\\d:-]+ t\\d "${comment}"`).exec(text)?.[1]
  expect(number(next.text, 'בדיקה עם')).toBe(number(first.text, 'בדיקה עם'))
  expect(next.reports.has(number(first.text, 'Prepared slides')!)).toBe(false)
  expect(first.numbers.r).not.toContain(next.numbers.r.at(-1))
  expect(next.reports.get(number(next.text, 'New')!)).toMatchObject({ date: '2026-12-20', taskId: 70102 })
})

test('two equal reports of one day keep two numbers', async () => {
  const { reports } = await facts({}, { held: { '2026-12-21': [row(70101, '01:00', 'Same'), row(70101, '01:00', 'Same')] } })
  expect([...reports.values()].filter(({ date }) => date === '2026-12-21').map(({ at }) => at)).toEqual([0, 1])
})

test('only the meetings that are still to report are told, and those of today that are not over', async () => {
  const meeting = (date: string, from: string, to: string, subject: string, more: Partial<VMeeting> = {}): VMeeting => ({ date, from, to, subject, logged: false, key: `internal-${subject}`, ...more })
  const { text, meetings } = await facts({}, { meetings: [meeting('2026-12-27', '16:00', '17:00', 'Planning'), meeting('2026-12-27', '10:00', '10:30', 'Weekly sync noa@example.invalid', { customer: 'Acme Labs' }),
    meeting('2026-12-28', '10:00', '11:00', 'Tomorrow'), meeting('2026-12-27', '18:00', '19:00', 'Told already', { logged: true })] })
  expect(text).toContain('MEETINGS THAT ARE NOT REPORTED\nm1 2026-12-27 Sun 10:00-10:30 "Weekly sync" | Acme Labs\nm2 2026-12-27 Sun 16:00-17:00 "Planning" (not over yet)\n')
  expect(text).not.toMatch(/Tomorrow|Told already|internal/)
  expect(meetings.get('m2')?.key).toBe('internal-Planning')
})

test('the draft on the screen is told with everything that is open or guessed', async () => {
  const { text } = await facts({ draft: [
    { date: '2026-12-20', from: '09:00', to: '12:00', routeId: routes[2].id, comment: 'מצגת', defaultHours: false },
    { date: '2026-12-21', from: '', to: '', durationMinutes: 90, routeId: '', customerName: 'Acme Labs', candidateIds: [routes[0].id], comment: 'Call', defaultHours: false, guessed: ['task'] }
  ] })
  expect(text).toContain('DRAFT ON THE SCREEN, not saved yet, 4:30 in total\n1. 2026-12-20 Sun 09:00-12:00 t3 "מצגת"\n2. 2026-12-21 Mon 1:30 without times task open, customer Acme Labs "Call" (guessed: task)')
})

test('very long lists are cut, and the text says so', async () => {
  const many = Array.from({ length: 420 }, (_, i) => route(80000 + i, `Customer ${i}`, 'Project', 'Task')), months: Months = { '2026-12': [{ date: '2026-12-21', target: 540, holiday: false,
    reports: [{ date: '2026-12-21', from: '', to: '', durationMinutes: 540, comment: 'x'.repeat(400), routeId: many[410].id, defaultHours: false, at: 0, taskId: 80410 }] }] }
  const { text, whole } = await facts({ routes: many, months })
  expect(text).toContain('(119 more tasks are not listed)')
  expect(text).toMatch(/\nt301 Customer 410 \| Project \| Task\n/)
  expect(text).toContain('Customers without a listed task: Customer 300, Customer 301')
  expect(text.length).toBeLessThan(20_000)
  // A comment that is cut in the text is taken over as it was written.
  expect(whole.get(/"(x+…)"/.exec(text)![1])).toBe('x'.repeat(400))
})
