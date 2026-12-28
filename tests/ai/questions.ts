import type { Query } from '../../src/ai/contract'
import type { LookMeeting, LookSource } from '../../src/ai/look'
import type { HrsReport } from '../../src/meetingsToReport'
import type { InsightMonth, InsightRow } from '../../src/personalInsights'
import type { Route } from '../../src/smartLog'
import type { HoursEntry, TeamRow } from '../../src/teamView'
import type { ProjectMission } from '../../src/types/hrs'

// Questions about the data as people ask them, with what a good engine asks the app for, the numbers that have to come out, and an
// answer that is true. Everything is invented. A real engine can be measured with the same list: `ask` goes in, `queries` are the aim.

/** A Wednesday, 15:00. */
export const TODAY = '2026-12-23', NOW = new Date('2026-12-23T15:00:00').valueOf()
export const RETAIL = 'קמעונאות הדגמה'

// ---------- one person's reports: date, customer, project, task, from, to, comment ----------
type Report = [date: string, customer: string, project: string, task: string, from: string, to: string, comment: string]
const DECEMBER: Report[] = [
  ['2026-12-01', 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '13:00', 'Reviewed the ledger import'],
  ['2026-12-01', 'Globex', 'Globex', 'Support', '13:00', '18:00', 'Login fix for two users'],
  ['2026-12-02', RETAIL, 'אתר חדש', 'פיתוח', '09:00', '18:00', 'הסבת נתונים לענן'],
  ['2026-12-03', 'Orchid Bank', 'Payments', 'Architecture', '09:00', '15:30', 'Payment flow design'],
  ['2026-12-03', 'Commit', 'Management', 'Team meeting', '15:30', '16:30', 'Weekly'],
  ['2026-12-06', 'Orchid Bank', 'Mobile app', 'Screens', '08:30', '18:30', 'First screens'],
  ['2026-12-09', RETAIL, 'אתר חדש', 'בדיקות', '09:00', '13:30', 'בדיקות לפני עלייה'],
  ['2026-12-09', 'Orchid Bank', 'Payments', 'Ledger review', '13:30', '18:00', 'Fixed the rounding'],
  ['2026-12-11', 'Globex', 'Globex', 'Support', '10:00', '12:00', 'Urgent call'],
  ['2026-12-13', 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '18:00', 'Data migration to the new ledger'],
  ['2026-12-14', 'Commit', 'Management', 'One on one', '09:00', '11:00', 'Talks with the team'],
  ['2026-12-14', RETAIL, 'אתר חדש', 'פיתוח', '11:00', '18:00', 'מסך הזמנות'],
  ['2026-12-16', 'Globex', 'Globex', 'Support', '09:00', '12:15', 'Fixing the import'],
  ['2026-12-16', 'Orchid Bank', 'Payments', 'Architecture', '12:15', '16:45', 'Review of the migration plan'],
  ['2026-12-17', 'Orchid Bank', 'Mobile app', 'Screens', '09:00', '15:00', 'Settings screen'],
  ['2026-12-20', 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '18:00', 'Month end'],
  ['2026-12-21', '', '', 'Misc', '09:00', '09:45', 'Forms'],
  ['2026-12-21', 'Globex', 'Globex', 'Support', '09:45', '18:00', 'Deployment'],
  ['2026-12-22', 'Orchid Bank', 'Payments', 'Architecture', '09:00', '12:30', 'Planning'],
  ['2026-12-22', RETAIL, 'אתר חדש', 'פיתוח', '12:30', '18:00', 'תיקון באגים'],
  ['2026-12-23', 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '11:00', 'Morning checks'],
  ['2026-12-27', 'Commit', 'Management', 'One on one', '09:00', '18:00', 'Planned']
]
const on = (days: number[], ...rest: [string, string, string, string, string, string]): Report[] => days.map(day => [`2026-11-${String(day).padStart(2, '0')}`, ...rest])
const NOVEMBER: Report[] = [
  ...on([1, 2, 3, 4, 5], 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '18:00', 'Ledger'),
  ...on([8, 9, 10], 'Orchid Bank', 'Mobile app', 'Screens', '09:00', '18:00', 'Drafts'),
  ...on([11, 12, 15], RETAIL, 'אתר חדש', 'פיתוח', '09:00', '18:00', 'פיתוח'),
  ...on([16, 17], 'Globex', 'Globex', 'Support', '09:00', '18:00', 'Support'),
  ...on([18], 'Commit', 'Management', 'Team meeting', '09:00', '18:00', 'Offsite'),
  ...on([19], 'Orchid Bank', 'Payments', 'Architecture', '09:00', '18:00', 'Diagrams'),
  ...on([22, 23, 24, 25], RETAIL, 'אתר חדש', 'בדיקות', '09:00', '17:00', 'בדיקות'),
  ...on([29, 30], 'Globex', 'Globex', 'Support', '09:00', '18:00', 'Support')
]
const TASKS: [customer: string, project: string, task: string][] = [
  ['Orchid Bank', 'Payments', 'Ledger review'], ['Orchid Bank', 'Payments', 'Architecture'], ['Orchid Bank', 'Mobile app', 'Screens'], [RETAIL, 'אתר חדש', 'פיתוח'], [RETAIL, 'אתר חדש', 'בדיקות'],
  ['Globex', 'Globex', 'Support'], ['Commit', 'Management', 'Team meeting'], ['Commit', 'Management', 'One on one'], ['Northwind', 'Northwind', 'Advice']
]
const idOf = (customer: string, project: string, task: string) => 100 + TASKS.findIndex(known => known.join() === [customer, project, task].join())
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const INTERNAL = 'Commit', two = (value: number) => String(value).padStart(2, '0')
/** Nine hours from Sunday to Thursday. HRS has a holiday on 8 December, a day off on the 10th and a short day on the 17th. */
function calendar(month: string) {
  const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
  return Array.from({ length: count }, (_, i) => {
    const date = `${month}-${two(i + 1)}`, free = new Date(`${date}T00:00:00Z`).getUTCDay() > 4
    return { date, minWorkLog: free || date === '2026-12-10' ? 0 : date === '2026-12-17' ? 6 : 9, isHoliday: date === '2026-12-08' }
  })
}
export function monthOf(month: string): InsightMonth {
  const reports = month === '2026-12' ? DECEMBER : month === '2026-11' ? NOVEMBER : []
  return {
    month, days: calendar(month), holidays: [], holidaysKnown: true, calendar: month === '2026-12', reported: [...new Set(reports.map(([date]) => date))],
    rows: reports.map(([date, customer, project, task, from, to, comment]): InsightRow => ({
      date, customer, project, task, taskId: idOf(customer, project, task), from, to, comment, minutes: minutesOf(to) - minutesOf(from), meeting: project === 'Management', category: !customer ? 'unknown' : customer === INTERNAL ? 'internal' : 'client'
    }))
  }
}

/** The same day as HRS tells it when it is asked for this day alone. */
const dayOf = (date: string): HrsReport[] => [...DECEMBER, ...NOVEMBER].filter(([on]) => on === date).map(([, customer, project, task, from, to, comment]) => ({ date, taskId: idOf(customer, project, task), minutes: minutesOf(to) - minutesOf(from), comment, from, to }))

// ---------- the team of a manager ----------
export const PEOPLE = [{ id: '7001', name: 'Tal Ron' }, { id: '7002', name: 'Dana Levi' }, { id: '7003', name: 'Omer Katz' }, { id: '7004', name: 'נועה בר' }]
const december = (days: number[], ...rest: [string, string, string, string, string, string]): Report[] => days.map(day => [`2026-12-${two(day)}`, ...rest])
const TEAM: Record<string, Report[]> = {
  7001: [...DECEMBER, ...NOVEMBER],
  7002: [
    ...december([1, 2, 3, 6, 7, 9, 10, 13, 14, 15, 16, 17, 20, 21, 22], 'Orchid Bank', 'Payments', 'Architecture', '09:00', '18:00', 'Interfaces'),
    ...december([23], 'Orchid Bank', 'Payments', 'Architecture', '09:00', '14:00', 'Interfaces')
  ],
  7003: [
    ...december([1, 2, 3, 6, 7, 9, 10, 15, 16, 20], 'Globex', 'Globex', 'Support', '09:00', '18:00', 'Tickets'),
    ...december([14], 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '13:00', 'Import'), ...december([14], 'Globex', 'Globex', 'Support', '13:00', '18:00', 'Tickets'),
    ...december([21], 'Globex', 'Globex', 'Support', '09:00', '17:00', 'Tickets'), ...december([22], 'Orchid Bank', 'Payments', 'Ledger review', '09:00', '18:00', 'Import')
  ],
  7004: [
    ...december([1, 2, 3, 6, 7, 9, 10, 17], RETAIL, 'אתר חדש', 'פיתוח', '09:00', '18:00', 'עגלת קניות'), ...december([13, 14, 15, 16], RETAIL, 'אתר חדש', 'פיתוח', '09:00', '17:30', 'תשלום'),
    ...december([20, 21, 22], 'Orchid Bank', 'Mobile app', 'Screens', '09:00', '18:00', 'Icons')
  ]
}
export const ROUTES: Route[] = TASKS.map(([customerName, projectName, name]) => ({ id: `${customerName} ${name}`, taskId: idOf(customerName, projectName, name), taskValue: name, name, projectName, customerName, alias: '', issue: '', label: '' }))
const hoursOf = (id: string, from: string, to: string): HoursEntry[] => TEAM[id].filter(([date]) => from <= date && date <= to).map(([date, customer, project, task, start, end]) => ({
  date, customer, task, milestone: project, minutes: minutesOf(end) - minutesOf(start), taskId: customer ? String(idOf(customer, project, task)) : null
}))
const rowsOf = (month: string): TeamRow[] => PEOPLE.flatMap(({ id, name }) => TEAM[id].filter(([date]) => date.startsWith(month)).map(([date, customer, project, task, fromTime, toTime, comment]) => ({
  date, employeeId: id, employee: name, customer: customer || 'No customer', rawCustomer: customer || 'No customer', project: project || customer || 'No customer', task, minutes: minutesOf(toTime) - minutesOf(fromTime), fromTime, toTime, comment,
  taskId: customer ? String(idOf(customer, project, task)) : null
})))

// ---------- the calendar, the caps and a goal ----------
const MEETINGS: (LookMeeting & { month?: string })[] = [
  { subject: 'Weekly sync', startTime: '2026-12-01 10:00', endTime: '2026-12-01 11:00', customer: 'Orchid Bank', people: ['Dana Levi'], reported: true },
  { subject: 'Globex kickoff', startTime: '2026-12-07 12:00', endTime: '2026-12-07 13:30', customer: '', people: ['Omer Katz'], reported: false },
  { subject: 'Holiday', startTime: '2026-12-08 00:00', endTime: '2026-12-09 00:00', customer: '', people: [], reported: false },
  { subject: 'פגישת צוות', startTime: '2026-12-14 09:00', endTime: '2026-12-14 10:00', customer: 'Commit', people: ['Dana Levi', 'Omer Katz'], reported: true },
  { subject: 'Design review', startTime: '2026-12-15 09:00', endTime: '2026-12-15 10:00', customer: 'Orchid Bank', people: ['Dana Levi', 'נועה בר'], reported: false },
  { subject: 'Late release', startTime: '2026-12-16 22:00', endTime: '2026-12-17 01:00', customer: '', people: [], reported: false },
  { subject: 'One on one', startTime: '2026-12-22 13:00', endTime: '2026-12-22 13:30', customer: '', people: ['Dana Levi'], reported: false },
  { subject: 'Orchid planning', startTime: '2026-12-23 16:00', endTime: '2026-12-23 17:00', customer: 'Orchid Bank', people: [], reported: false },
  { subject: 'Globex demo', startTime: '2026-12-28 11:00', endTime: '2026-12-28 12:30', customer: '', people: [], reported: false }
]
const mission = (id: string, customerName: string, projectName: string, name: string, caps: Partial<ProjectMission>): ProjectMission => ({
  id, customerName, projectName, name, jiraIssueKey: '', hrsTaskIds: [], virtual: false, assignedEmployees: [], plannedHours: null, cappedHours: null, status: 'active' as ProjectMission['status'], dependencies: [], createdAt: '2026-06-01T08:00:00Z', updatedAt: '', shared: true, ...caps
})
const MISSIONS = [
  mission('m1', 'Orchid Bank', 'Payments', 'Ledger review', { projectCappedHours: 200 }), mission('m2', 'Globex', 'Globex', 'Support', { projectCappedHours: 100 }),
  mission('m3', 'Orchid Bank', 'Mobile app', 'Screens', { cappedHours: 40 }), mission('m4', 'Northwind', 'Northwind', 'Advice', { projectCappedHours: 50 })
]
const USED: Record<string, number> = { Payments: 154.5, Globex: 112.5, Northwind: 0 }, USED_IN_DECEMBER: Record<string, number> = { Payments: 98, Globex: 121.5, Northwind: 0 }

/** Everything as the app hands it over. without: months, people or caps that do not load. noTimes: as HRS really answers, a month has no start and end. */
export function sourceOf({ manager = false, without = [] as string[], noTimes = false } = {}): LookSource {
  const loaded = <T,>(name: string, value: () => T) => (without.includes(name) ? Promise.reject(new Error('HRS returned 503.')) : Promise.resolve(value()))
  return {
    today: TODAY, now: NOW, shown: customer => customer, routes: ROUTES,
    month: name => loaded(name, () => {
      const month = monthOf(name)
      return noTimes ? { ...month, rows: month.rows.map(row => ({ ...row, from: '', to: '' })) } : month
    }),
    day: date => loaded(date, () => dayOf(date)),
    meetings: month => (month === '2026-12' ? MEETINGS : null),
    manager, team: manager ? { people: PEOPLE, self: '7001', hours: (id, from, to) => loaded(id, () => hoursOf(id, from, to)), rows: month => loaded(`rows ${month}`, () => rowsOf(month)) } : null,
    missions: without.includes('caps') ? null : MISSIONS,
    used: async (_customer, project, days) => (without.includes(project) ? null : (days ? USED_IN_DECEMBER : USED)[project] * 60),
    taskUsed: id => (id === 'm3' ? 30 * 3600 : 0),
    goals: [{ id: 'g1', profileId: 'p1', customer: 'Orchid Bank', project: 'Payments', percent: 50, start: '2026-12-01', end: null }]
  }
}

// ---------- the questions ----------
export type Expected = { title?: string; head?: string[]; rows: string[][]; total?: string[]; notes?: string[] }
export type Question = {
  ask: string
  /** Only a manager gets this answer. */
  manager?: true
  without?: string[]
  queries: Query[]
  tables: Expected[]
  /** A true answer in the language of the question, and one with a number that is not there. */
  say: string
  lie: string
}
const q = (about: Query['about'], more: Partial<Query> = {}): Query => ({
  about, from: '', to: '', versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', only: '', list: false, ...more
})
const DEC = { from: '2026-12-01', to: TODAY }, NOV = { from: '2026-11-01', to: '2026-11-30' }, day = (date: string) => ({ from: `2026-12-${date}`, to: `2026-12-${date}` })
const LATER = '9:00 more reported for later days.'

export const QUESTIONS: Question[] = [
  {
    ask: 'כמה שעות עבדתי על אורכיד החודש?', queries: [q('reports', { ...DEC, customers: ['אורכיד'] })],
    tables: [{ title: 'Hours for Orchid Bank, 1–23 Dec 2026', head: ['Customer', 'Hours', 'Of all hours', 'Reports', 'Days', 'Per day'], rows: [['Orchid Bank', '59:00', '55%', '10', '10', '5:54']], total: [], notes: [] }],
    say: 'עבדת על Orchid Bank ‏59 שעות החודש, 55% מהזמן שלך.', lie: 'עבדת על Orchid Bank ‏61 שעות החודש.'
  },
  {
    ask: 'how does that compare with November?', queries: [q('reports', { ...DEC, versusFrom: NOV.from, versusTo: NOV.to, customers: ['Orchid Bank'] })],
    tables: [{
      title: 'Hours for Orchid Bank, 1–23 Dec 2026 and 1–30 Nov 2026', head: ['', '1–23 Dec 2026', '1–30 Nov 2026', 'Difference', 'Percent'],
      rows: [['Hours', '59:00', '81:00', '-22:00', '-27%'], ['Reports', '10', '9', '+1', '+11%'], ['Days', '10', '9', '+1', '+11%'], ['Per day', '5:54', '9:00', '-3:06', '-34%']],
      notes: ['1–23 Dec 2026 has 15 workdays, 1–30 Nov 2026 has 22.', 'At the same point, after 15 workdays (1–19 Nov 2026): 81:00.']
    }],
    say: 'That is 22 hours less than in November, when it was 81 hours (27% less).', lie: 'That is 23 hours less than in November.'
  },
  {
    ask: 'באיזה ימים חסר לי?', queries: [q('days', { ...DEC, only: 'missing' }), q('days', { ...DEC, only: 'short' })],
    tables: [
      { title: 'Days without a report, 1–23 Dec 2026', head: ['Day', 'Target', 'Reported', 'Missing'], rows: [['Mon 7 Dec', '9:00', '0:00', '9:00'], ['Tue 15 Dec', '9:00', '0:00', '9:00']], total: ['2 days', '18:00', '0:00', '18:00'],
        notes: ['Besides, 2 days with too few hours: 2:45 missing.', 'Today is not over, so it is not missing.'] },
      { title: 'Days with too few hours, 1–23 Dec 2026', rows: [['Thu 3 Dec', '9:00', '7:30', '1:30'], ['Wed 16 Dec', '9:00', '7:45', '1:15']], total: ['2 days', '18:00', '15:15', '2:45'], notes: ['Besides, 2 days without a report: 18:00 missing.', 'Today is not over, so it is not missing.'] }
    ],
    say: 'ב-7 וב-15 בדצמבר אין דיווח בכלל. ב-3 בדצמבר חסרה שעה וחצי, וב-16 שעה ורבע.', lie: 'ב-7 וב-14 בדצמבר אין דיווח בכלל.'
  },
  {
    ask: 'מה עשיתי ביום שלישי שעבר?', queries: [q('reports', { ...day('15'), list: true })],
    tables: [{ title: 'Reports, Tue 15 Dec 2026', rows: [], total: [], notes: ['None.'] }],
    say: 'ביום שלישי, 15 בדצמבר, לא דיווחת כלום.', lie: 'ביום שלישי, 16 בדצמבר, לא דיווחת כלום.'
  },
  {
    ask: 'What did I do yesterday?', queries: [q('reports', { ...day('22'), list: true })],
    tables: [{
      title: 'Reports, Tue 22 Dec 2026', head: ['Day', 'Time', 'Project', 'Task', 'Comment', 'Hours'],
      rows: [['Tue 22 Dec', '09:00–12:30', 'Orchid Bank / Payments', 'Architecture', 'Planning', '3:30'], ['Tue 22 Dec', '12:30–18:00', `${RETAIL} / אתר חדש`, 'פיתוח', 'תיקון באגים', '5:30']], total: ['2 reports', '', '', '', '', '9:00']
    }],
    say: 'Two things: planning for Orchid Bank from 9:00 to 12:30, then five and a half hours of bug fixes.', lie: 'Two things: planning for Orchid Bank from 9:00 to 13:00.'
  },
  {
    ask: 'who worked on Orchid this month?', manager: true, queries: [q('team', { ...DEC, customers: ['Orchid'], by: 'person' })],
    tables: [{
      title: 'Team hours by person for Orchid Bank, 1–23 Dec 2026', head: ['Person', 'Hours', 'Share', 'Days'],
      rows: [['Dana Levi', '140:00', '59%', '16'], ['Tal Ron', '59:00', '25%', '10'], ['נועה בר', '27:00', '11%', '3'], ['Omer Katz', '13:00', '5%', '2']], total: ['Total', '239:00', '100%', '16'], notes: []
    }],
    say: 'Mostly Dana Levi, with 140 hours. You had 59, נועה בר 27 and Omer Katz 13.', lie: 'Mostly Dana Levi, with 104 hours.'
  },
  {
    ask: 'מי עבד על אורכיד החודש?', queries: [q('team', { ...DEC, customers: ['Orchid Bank'], by: 'person' })],
    tables: [{ head: [], rows: [], total: [], notes: ['Only a manager sees this.'] }],
    say: 'את השעות של אחרים רואה רק מנהל.', lie: 'שלושה אנשים עבדו על זה.'
  },
  {
    ask: 'כמה נשאר מהמכסה של אורכיד?', manager: true, queries: [q('caps', { customers: ['אורכיד'] })],
    tables: [{
      title: 'Caps and goals for Orchid Bank', head: ['Project', 'Kind', 'Hours', 'Used', 'Left', 'Percent'],
      rows: [
        ['Orchid Bank / Payments', 'Project cap', '200:00', '154:30', '45:30', '77%'], ['Orchid Bank / Mobile app · Screens', 'Task cap', '40:00', '30:00', '10:00', '75%'],
        ['Orchid Bank / Payments', 'Your goal, December 2026, behind', '93:00', '43:00', '50:00', '46%']
      ],
      notes: ['Used is what everybody reported since the cap was set.', 'Orchid Bank / Payments: 66:00 of the goal by today.']
    }],
    say: 'ב-Payments נשארו 45 וחצי שעות מתוך 200, ובמשימה Screens עשר שעות.', lie: 'ב-Payments נשארו 54:30 שעות מתוך 200.'
  },
  {
    ask: 'which meetings did I not report?', queries: [q('meetings', { ...DEC, only: 'toReport', list: true })],
    tables: [{
      title: 'Meetings to report, 1–23 Dec 2026', head: ['Day', 'Time', 'Meeting', 'Customer', 'Hours'],
      rows: [['Mon 7 Dec', '12:00–13:30', 'Globex kickoff', '', '1:30'], ['Tue 15 Dec', '09:00–10:00', 'Design review', 'Orchid Bank', '1:00'], ['Tue 22 Dec', '13:00–13:30', 'One on one', '', '0:30']], total: ['3 meetings', '', '', '', '3:00']
    }],
    say: 'Three: Globex kickoff on 7 December, Design review on the 15th and One on one yesterday, 3 hours in all.', lie: 'Four: Globex kickoff, Design review, One on one and Late release.'
  },
  {
    ask: 'כמה שעות עבדתי החודש?', queries: [q('reports', { from: '2026-12-01', to: '2026-12-31' })],
    tables: [{
      title: 'Hours, 1–23 Dec 2026', head: ['', 'Hours', 'Share', 'Reports', 'Days', 'Per day'],
      rows: [['Customers', '103:30', '97%', '18', '14', '7:24'], ['Internal', '3:00', '3%', '2', '2', '1:30'], ['Unknown', '0:45', '1%', '1', '1', '0:45']], total: ['Total', '107:15', '100%', '21', '14', '7:40'], notes: [LATER, '3:00 of it in meetings.']
    }],
    say: 'עד היום 107:15 שעות, מהן 103 וחצי ללקוחות.', lie: 'עד היום 116:15 שעות.'
  },
  {
    ask: 'break down my hours by customer', queries: [q('reports', { ...DEC, by: 'customer' })],
    tables: [{
      title: 'Hours by customer, 1–23 Dec 2026', head: ['Customer', 'Hours', 'Share', 'Reports', 'Days'],
      rows: [['Orchid Bank', '59:00', '55%', '10', '10'], [RETAIL, '26:00', '24%', '4', '4'], ['Globex', '18:30', '17%', '4', '4'], ['Commit', '3:00', '3%', '2', '2'], ['No customer', '0:45', '1%', '1', '1']], total: ['Total', '107:15', '100%', '21', '14']
    }],
    say: `Orchid Bank comes first with 59 hours (55%), then ${RETAIL} with 26 and Globex with 18.5.`, lie: `Orchid Bank comes first with 59 hours, then ${RETAIL} with 26 and Globex with 19.5.`
  },
  {
    ask: 'על איזה פרויקט עבדתי הכי הרבה?', queries: [q('reports', { ...DEC, by: 'project' })],
    tables: [{
      title: 'Hours by project, 1–23 Dec 2026', head: ['Project', 'Hours', 'Share', 'Reports', 'Days'],
      rows: [
        ['Orchid Bank / Payments', '43:00', '40%', '8', '8'], [`${RETAIL} / אתר חדש`, '26:00', '24%', '4', '4'], ['Globex', '18:30', '17%', '4', '4'], ['Orchid Bank / Mobile app', '16:00', '15%', '2', '2'], ['Commit / Management', '3:00', '3%', '2', '2'],
        ['No customer', '0:45', '1%', '1', '1']
      ]
    }],
    say: 'על Payments של Orchid Bank: ארבעים ושלוש שעות, 40% מהזמן.', lie: 'על Payments של Orchid Bank: ארבעים ושמונה שעות.'
  },
  {
    ask: 'how much time went into each task on Payments?', queries: [q('reports', { ...DEC, projects: ['Payments'], by: 'task' })],
    tables: [{
      title: 'Hours by task for Orchid Bank / Payments, 1–23 Dec 2026', head: ['Task', 'Project', 'Hours', 'Share', 'Reports', 'Days'],
      rows: [['Ledger review', 'Orchid Bank / Payments', '28:30', '66%', '5', '5'], ['Architecture', 'Orchid Bank / Payments', '14:30', '34%', '3', '3']], total: ['Total', '', '43:00', '100%', '8', '8']
    }],
    say: 'Two thirds went into Ledger review (28:30), the rest into Architecture (14.5 hours).', lie: 'Half of it went into Ledger review (28:30).'
  },
  {
    ask: 'כמה עבדתי כל שבוע?', queries: [q('reports', { ...DEC, by: 'week' })],
    tables: [{
      title: 'Hours by week, 1–23 Dec 2026', head: ['Week', 'Hours', 'Share', 'Reports', 'Days', 'Per day'],
      rows: [['1–5 Dec', '25:30', '24%', '5', '3', '8:30'], ['6–12 Dec', '21:00', '20%', '4', '3', '7:00'], ['13–19 Dec', '31:45', '30%', '6', '4', '7:56'], ['20–23 Dec', '29:00', '27%', '6', '4', '7:15']], total: ['Total', '107:15', '100%', '21', '14', '7:40']
    }],
    say: 'בשבוע הראשון 25:30, אחר כך 21, 31:45, ועד עכשיו 29 שעות השבוע.', lie: 'בשבוע הראשון 25:30, אחר כך 21, 31:15.'
  },
  {
    ask: 'באיזה יום בשבוע אני עובד הכי הרבה?', queries: [q('reports', { ...DEC, by: 'weekday' })],
    tables: [{
      head: ['Weekday', 'Hours', 'Share', 'Reports', 'Days', 'Per day'],
      rows: [['Sunday', '28:00', '26%', '3', '3', '9:20'], ['Monday', '18:00', '17%', '4', '2', '9:00'], ['Tuesday', '18:00', '17%', '4', '2', '9:00'], ['Wednesday', '27:45', '26%', '6', '4', '6:56'], ['Thursday', '13:30', '13%', '3', '2', '6:45'], ['Friday', '2:00', '2%', '1', '1', '2:00']]
    }],
    say: 'ביום ראשון: 28 שעות בסך הכול, בממוצע 9:20 ליום.', lie: 'ביום ראשון: 28 שעות בסך הכול, בממוצע 9:30 ליום.'
  },
  {
    ask: 'when did I work on the migration?', queries: [q('reports', { ...DEC, words: 'migration', list: true })],
    tables: [{
      title: 'Reports with "migration", 1–23 Dec 2026',
      rows: [['Sun 13 Dec', '09:00–18:00', 'Orchid Bank / Payments', 'Ledger review', 'Data migration to the new ledger', '9:00'], ['Wed 16 Dec', '12:15–16:45', 'Orchid Bank / Payments', 'Architecture', 'Review of the migration plan', '4:30']], total: ['2 reports', '', '', '', '', '13:30']
    }],
    say: 'Twice: on Sunday 13 December the whole day, and on the 16th from 12:15 to 16:45.', lie: 'Three times: on 13, 14 and 16 December.'
  },
  {
    ask: 'כמה זמן הלך על תיקוני באגים?', queries: [q('reports', { ...DEC, words: 'באג' })],
    tables: [{ title: 'Hours with "באג", 1–23 Dec 2026', rows: [['"באג"', '5:30', '5%', '1', '1', '5:30']] }],
    say: 'חמש שעות וחצי, ביום אחד.', lie: 'חמש וחצי שעות, בשלושה ימים.'
  },
  {
    ask: 'How many hours did I work in November?', queries: [q('reports', NOV)],
    tables: [{ title: 'Hours, 1–30 Nov 2026', rows: [['Customers', '176:00', '95%', '20', '20', '8:48'], ['Internal', '9:00', '5%', '1', '1', '9:00']], total: ['Total', '185:00', '100%', '21', '21', '8:49'], notes: ['At least 9:00 of it in meetings.'] }],
    say: 'You worked 185 hours on 21 days.', lie: 'You worked 185 hours on 22 days.'
  },
  {
    ask: 'תשווה בין דצמבר לנובמבר לפי לקוח', queries: [q('reports', { ...DEC, versusFrom: NOV.from, versusTo: NOV.to, by: 'customer' })],
    tables: [{
      title: 'Hours by customer, 1–23 Dec 2026 and 1–30 Nov 2026', head: ['Customer', '1–23 Dec 2026', '1–30 Nov 2026', 'Difference', 'Percent'],
      rows: [['Orchid Bank', '59:00', '81:00', '-22:00', '-27%'], [RETAIL, '26:00', '59:00', '-33:00', '-56%'], ['Globex', '18:30', '36:00', '-17:30', '-49%'], ['Commit', '3:00', '9:00', '-6:00', '-67%'], ['No customer', '0:45', '0:00', '+0:45', 'new']],
      total: ['Total', '107:15', '185:00', '-77:45', '-42%'], notes: ['1–23 Dec 2026 has 15 workdays, 1–30 Nov 2026 has 22.', 'At the same point, after 15 workdays (1–19 Nov 2026): 135:00.']
    }],
    say: `בסך הכול 107:15 מול 185 שעות. הירידה הגדולה היא ב${RETAIL}: 33 שעות פחות.`, lie: `בסך הכול 107:15 מול 175 שעות.`
  },
  {
    ask: 'כמה ימי עבודה היו בנובמבר, וכמה חסר לי?', queries: [q('days', { ...NOV, by: 'month' })],
    tables: [{ title: 'Days by month, 1–30 Nov 2026', head: ['Month', 'Workdays', 'Target', 'Reported', 'Missing'], rows: [['November 2026', '22', '198:00', '185:00', '13:00']], total: [] }],
    say: 'עשרים ושניים ימי עבודה, וחסרות 13 שעות.', lie: 'עשרים ואחד ימי עבודה, וחסרות 13 שעות.'
  },
  {
    ask: 'which days did I work overtime?', queries: [q('days', { ...DEC, only: 'over' })],
    tables: [{ title: 'Days over the target, 1–23 Dec 2026', head: ['Day', 'Target', 'Reported', 'Over'], rows: [['Sun 6 Dec', '9:00', '10:00', '1:00'], ['Fri 11 Dec', '0:00', '2:00', '2:00']], total: ['2 days', '9:00', '12:00', '3:00'], notes: [] }],
    say: 'On Sunday 6 December by one hour, and on Friday the 11th you worked 2 hours on a day off.', lie: 'On Sunday 6 December by 90 minutes.'
  },
  {
    ask: 'אילו ימי חופש היו החודש?', queries: [q('days', { ...DEC, only: 'off' })],
    tables: [{
      title: 'Days off, 1–23 Dec 2026', head: ['Day', 'Kind', 'Reported'],
      rows: [
        ['Fri 4 Dec', 'Weekend', '0:00'], ['Sat 5 Dec', 'Weekend', '0:00'], ['Tue 8 Dec', 'Holiday', '0:00'], ['Thu 10 Dec', 'Day off', '0:00'], ['Fri 11 Dec', 'Weekend', '2:00'], ['Sat 12 Dec', 'Weekend', '0:00'], ['Fri 18 Dec', 'Weekend', '0:00'],
        ['Sat 19 Dec', 'Weekend', '0:00']
      ],
      total: ['8 days', '', '2:00']
    }],
    say: 'חוץ מסופי השבוע: חג ב-8 בדצמבר ויום חופש ב-10.', lie: 'חוץ מסופי השבוע: חג ב-9 בדצמבר.'
  },
  {
    ask: 'How much did I work last week?', queries: [q('reports', { from: '2026-12-13', to: '2026-12-19' })],
    tables: [{ title: 'Hours, 13–19 Dec 2026', rows: [['Customers', '29:45', '94%', '5', '4', '7:26'], ['Internal', '2:00', '6%', '1', '1', '2:00']], total: ['Total', '31:45', '100%', '6', '4', '7:56'], notes: ['2:00 of it in meetings.'] }],
    say: 'You worked 31:45 last week, on four days.', lie: 'You worked 31:45 last week, on five days.'
  },
  {
    ask: 'גלובקס או אורכיד, על מי עבדתי יותר?', queries: [q('reports', { ...DEC, customers: ['גלובקס', 'אורכיד'] })],
    tables: [{
      title: 'Hours by customer for Globex, Orchid Bank, 1–23 Dec 2026', head: ['Customer', 'Hours', 'Of all hours', 'Reports', 'Days'],
      rows: [['Orchid Bank', '59:00', '55%', '10', '10'], ['Globex', '18:30', '17%', '4', '4']], total: ['Total', '77:30', '72%', '14', '12']
    }],
    say: 'על Orchid Bank: 59 שעות מול 18:30 על Globex.', lie: 'על Orchid Bank: 59 שעות מול 18:45 על Globex.'
  },
  {
    ask: 'How many hours went to Initech?', queries: [q('reports', { ...DEC, customers: ['Initech'] })],
    tables: [{ title: 'Hours, 1–23 Dec 2026', head: [], rows: [], total: [], notes: ['"Initech" fits no customer.'] }],
    say: 'I found no customer called Initech.', lie: 'Initech got 12 hours.'
  },
  {
    ask: 'כמה שעות היו על Orchid Retail?', queries: [q('reports', { ...DEC, customers: ['Orchid Retail'] })],
    tables: [{ rows: [], total: [], notes: [`"Orchid Retail" fits no customer. Closest: Orchid Bank, ${RETAIL}.`] }],
    say: 'אין לקוח בשם Orchid Retail. התכוונת ל-Orchid Bank?', lie: 'על Orchid Retail עבדת 59 שעות.'
  },
  {
    ask: 'ועל נורת\'ווינד?', queries: [q('reports', { ...DEC, customers: ["נורת'ווינד"] })],
    tables: [{ title: 'Hours for Northwind, 1–23 Dec 2026', rows: [['Northwind', '0:00', '0%', '0', '0', '—']], total: [] }],
    say: 'על Northwind עוד לא דיווחת החודש, 0 שעות.', lie: 'על Northwind דיווחת 3 שעות.'
  },
  {
    ask: 'מי לא דיווח החודש?', manager: true, queries: [q('team', { ...DEC, only: 'missing' })],
    tables: [{
      title: 'Days without a report by person for the team, 1–23 Dec 2026', head: ['Person', 'Dates', 'Days', 'Target', 'Reported', 'Missing'],
      rows: [['Omer Katz', '13, 17 Dec', '2', '15:00', '0:00', '15:00'], ['Tal Ron', '7, 15 Dec', '2', '18:00', '0:00', '18:00']], total: ['Total', '', '4', '33:00', '0:00', '33:00']
    }],
    say: 'לעומר חסרים 13 ו-17 בדצמבר (15 שעות), ולך 7 ו-15 בדצמבר.', lie: 'לעומר חסרים 13 ו-18 בדצמבר.'
  },
  {
    ask: 'how many hours did everybody work in December?', manager: true, queries: [q('team', { ...DEC, by: 'person' })],
    tables: [{
      title: 'Team hours by person, 1–23 Dec 2026', head: ['Person', 'Hours', 'Share', 'Days', 'Days missing'],
      rows: [['Dana Levi', '140:00', '28%', '16', '0'], ['נועה בר', '133:00', '27%', '15', '0'], ['Omer Katz', '116:00', '23%', '13', '2'], ['Tal Ron', '107:15', '22%', '14', '2']], total: ['Total', '496:15', '100%', '17', '4']
    }],
    say: 'Dana Levi 140, נועה בר 133, Omer Katz 116 and you 107:15, together 496 hours and 15 minutes.', lie: 'Together 496 hours and 45 minutes.'
  },
  {
    ask: 'מה דנה עשתה אתמול?', manager: true, queries: [q('team', { ...day('22'), people: ['דנה'], list: true })],
    tables: [{ title: 'Team reports for Dana Levi, Tue 22 Dec 2026', head: ['Day', 'Time', 'Person', 'Project', 'Task', 'Comment', 'Hours'], rows: [['Tue 22 Dec', '09:00–18:00', 'Dana Levi', 'Orchid Bank / Payments', 'Architecture', 'Interfaces', '9:00']], total: ['1 report', '', '', '', '', '', '9:00'] }],
    say: 'דנה עבדה תשע שעות על Architecture, מ-9 עד 18.', lie: 'דנה עבדה שמונה שעות על Architecture.'
  },
  {
    ask: 'How much did Omer do for Orchid?', manager: true, queries: [q('team', { ...DEC, people: ['Omer'], customers: ['Orchid'] })],
    tables: [{ title: 'Team hours by person for Omer Katz · Orchid Bank, 1–23 Dec 2026', head: ['Person', 'Hours', 'Days'], rows: [['Omer Katz', '13:00', '2']], total: [] }],
    say: 'Omer Katz worked 13 hours on it, on 2 days.', lie: 'Omer Katz worked 13 hours on it, on 3 days.'
  },
  {
    ask: 'על אילו לקוחות הצוות עובד?', manager: true, queries: [q('team', { ...DEC, by: 'customer' })],
    tables: [{
      title: 'Team hours by customer, 1–23 Dec 2026', head: ['Customer', 'Hours', 'Share', 'People', 'Days'],
      rows: [['Orchid Bank', '239:00', '48%', '4', '16'], [RETAIL, '132:00', '27%', '2', '13'], ['Globex', '121:30', '24%', '2', '13'], ['Commit', '3:00', '1%', '1', '2'], ['No customer', '0:45', '<1%', '1', '1']], total: ['Total', '496:15', '100%', '4', '17']
    }],
    say: `בעיקר Orchid Bank, כמעט חצי: 48%. אחריו ${RETAIL} עם 132 שעות ו-Globex עם 121.5.`, lie: 'בעיקר Orchid Bank: 58%.'
  },
  {
    ask: 'is anybody short on hours?', manager: true, queries: [q('team', { ...DEC, only: 'short' })],
    tables: [{
      head: ['Person', 'Dates', 'Days', 'Target', 'Reported', 'Missing'],
      rows: [['נועה בר', '13, 14, 15, 16 Dec', '4', '36:00', '34:00', '2:00'], ['Tal Ron', '3, 16 Dec', '2', '18:00', '15:15', '2:45'], ['Omer Katz', '21 Dec', '1', '9:00', '8:00', '1:00']], total: ['Total', '', '7', '63:00', '57:15', '5:45']
    }],
    say: 'נועה בר is 2 hours short on four days, you are 2:45 short and Omer Katz an hour on 21 December.', lie: 'נועה בר is 2 hours short on five days.'
  },
  {
    ask: 'Which caps are used up?', manager: true, queries: [q('caps', { only: 'over' })],
    tables: [{ title: 'Caps', rows: [['Globex', 'Project cap', '100:00', '112:30', '12:30 over', '113%']] }],
    say: 'Only the one of Globex: 112.5 of 100 hours, so 12:30 over.', lie: 'Only the one of Globex: 112.5 of 110 hours.'
  },
  {
    ask: 'how much of the Payments cap was used this month?', manager: true, queries: [q('caps', { ...DEC, projects: ['Payments'] })],
    tables: [{
      head: ['Project', 'Kind', 'Hours', 'Used', 'Left', 'Percent', '1–23 Dec 2026'],
      rows: [['Orchid Bank / Payments', 'Project cap', '200:00', '154:30', '45:30', '77%', '98:00'], ['Orchid Bank / Payments', 'Your goal, December 2026, behind', '93:00', '43:00', '50:00', '46%', '—']]
    }],
    say: '98 hours this month, and 154:30 of 200 in all.', lie: '89 hours this month.'
  },
  {
    ask: 'אני עומד ביעד שלי?', queries: [q('caps', { projects: ['Payments'] })],
    tables: [{ rows: [['Orchid Bank / Payments', 'Project cap', '200:00', '154:30', '45:30', '77%'], ['Orchid Bank / Payments', 'Your goal, December 2026, behind', '93:00', '43:00', '50:00', '46%']], notes: ['Used is what everybody reported since the cap was set.', 'Orchid Bank / Payments: 66:00 of the goal by today.'] }],
    say: 'אתה קצת מאחור: 43 שעות מתוך 93, ועד היום היו צריכות להיות 66.', lie: 'אתה קצת מאחור: 43 שעות מתוך 96.'
  },
  {
    ask: 'כמה פגישות היו לי החודש?', queries: [q('meetings', DEC)],
    tables: [{
      title: 'Meetings, 1–23 Dec 2026', head: ['', 'Meetings', 'Hours', 'Share'], rows: [['Reported', '2', '2:00', '25%'], ['To report', '3', '3:00', '38%'], ['Past midnight', '1', '3:00', '38%']], total: ['Total', '6', '8:00', '100%'],
      notes: ['1 more is still to come: 1:00.']
    }],
    say: 'שש פגישות עד עכשיו, שמונה שעות. שלוש מהן עוד לא דווחו.', lie: 'שבע פגישות עד עכשיו, שמונה שעות.'
  },
  {
    ask: 'How long were my meetings with Orchid?', queries: [q('meetings', { ...DEC, customers: ['Orchid'], list: true })],
    tables: [{
      title: 'Meetings for Orchid Bank, 1–23 Dec 2026', head: ['Day', 'Time', 'Meeting', 'Customer', 'State', 'Hours'],
      rows: [['Tue 1 Dec', '10:00–11:00', 'Weekly sync', 'Orchid Bank', 'Reported', '1:00'], ['Tue 15 Dec', '09:00–10:00', 'Design review', 'Orchid Bank', 'To report', '1:00'], ['Wed 23 Dec', '16:00–17:00', 'Orchid planning', 'Orchid Bank', 'Later', '1:00']], total: ['3 meetings', '', '', '', '', '3:00'],
      notes: ['1 of them is still to come: 1:00.']
    }],
    say: 'Three meetings of an hour each, and one of them is still to come today at 16:00.', lie: 'Three meetings of two hours each.'
  },
  {
    ask: 'what meetings do I have next week?', queries: [q('meetings', { from: '2026-12-27', to: '2026-12-31', list: true })],
    tables: [{ title: 'Meetings, 27–31 Dec 2026', rows: [['Mon 28 Dec', '11:00–12:30', 'Globex demo', '', 'Later', '1:30']], total: ['1 meeting', '', '', '', '', '1:30'], notes: [] }],
    say: 'Only one: Globex demo on Monday 28 December, 11:00–12:30.', lie: 'Only one: Globex demo on Monday 28 December, 11:30–12:30.'
  },
  {
    ask: 'כמה שעות נשארו לי לעבוד עד סוף החודש?', queries: [q('days', { from: '2026-12-24', to: '2026-12-31', by: 'month' }), q('days', { from: '2026-12-01', to: '2026-12-31', by: 'month' })],
    tables: [
      { rows: [['December 2026', '6', '54:00', '9:00', '—']] },
      { title: 'Days by month, 1–23 Dec 2026', rows: [['December 2026', '15', '132:00', '107:15', '20:45']], notes: ['Today is not over, so it is not missing.', 'Still to come through Thu 31 Dec: 6 workdays, 54:00.', LATER] }
    ],
    say: 'נשארו שישה ימי עבודה, 54 שעות. 9 מהן כבר מדווחות, וחסרות 20:45 מהימים שעברו.', lie: 'נשארו שישה ימי עבודה, 45 שעות.'
  },
  {
    ask: 'What is already reported for the 27th?', queries: [q('reports', { ...day('27'), list: true })],
    tables: [{ rows: [['Sun 27 Dec', '09:00–18:00', 'Commit / Management', 'One on one', 'Planned', '9:00']], total: ['1 report', '', '', '', '', '9:00'] }],
    say: 'One report of 9 hours, Commit / Management.', lie: 'One report of 8 hours, Commit / Management.'
  },
  {
    ask: 'Payments and the mobile app, how many hours each?', queries: [q('reports', { ...DEC, projects: ['Payments', 'mobile app'] })],
    tables: [{
      title: 'Hours by project for Orchid Bank / Payments, Orchid Bank / Mobile app, 1–23 Dec 2026', rows: [['Orchid Bank / Payments', '43:00', '40%', '8', '8'], ['Orchid Bank / Mobile app', '16:00', '15%', '2', '2']], total: ['Total', '59:00', '55%', '10', '10']
    }],
    say: '43 hours on Payments and 16 on the mobile app.', lie: '43 hours on Payments and 6 on the mobile app.'
  },
  {
    ask: 'כמה זמן הלך על תמיכה?', queries: [q('reports', { ...DEC, tasks: ['Support'] })],
    tables: [{ title: 'Hours for Support, 1–23 Dec 2026', head: ['Task', 'Hours', 'Of all hours', 'Reports', 'Days', 'Per day'], rows: [['Support', '18:30', '17%', '4', '4', '4:38']] }],
    say: 'שמונה עשרה שעות וחצי, 17% מהזמן.', lie: 'שמונה עשרה שעות ורבע.'
  },
  {
    ask: 'כמה עבדתי על Ledger ביום ראשון האחרון?', queries: [q('reports', { ...day('20'), tasks: ['ledger'] })],
    tables: [{ title: 'Hours for Ledger review, Sun 20 Dec 2026', rows: [['Ledger review', '9:00', '100%', '1', '1', '9:00']] }],
    say: 'יום שלם: 9 שעות, מתשע בבוקר.', lie: 'יום שלם: 8 שעות.'
  },
  {
    ask: 'how many hours are missing in each week?', queries: [q('days', { ...DEC, by: 'week' })],
    tables: [{
      title: 'Days by week, 1–23 Dec 2026', head: ['Week', 'Workdays', 'Target', 'Reported', 'Missing'],
      rows: [['1–5 Dec', '3', '27:00', '25:30', '1:30'], ['6–12 Dec', '3', '27:00', '21:00', '9:00'], ['13–19 Dec', '5', '42:00', '31:45', '10:15'], ['20–23 Dec', '4', '36:00', '29:00', '0:00']], total: ['Total', '15', '132:00', '107:15', '20:45']
    }],
    say: 'Most in the week of 13–19 December: 10:15. Before that 9 hours, and an hour and a half in the first week.', lie: 'Most in the week of 13–19 December: 10:45.'
  },
  {
    ask: 'כמה עבדתי השנה לפי חודש?', queries: [q('reports', { from: '2026-10-01', to: '2026-12-31', by: 'month' })], without: ['2026-10'],
    tables: [{ title: 'Hours by month, 1 Oct – 23 Dec 2026', rows: [['November 2026', '185:00', '63%', '21', '21', '8:49'], ['December 2026', '107:15', '37%', '21', '14', '7:40']], total: ['Total', '292:15', '100%', '42', '35', '8:21'], notes: ['October 2026 did not load and is not counted.', LATER] }],
    say: 'בנובמבר 185 שעות ובדצמבר 107:15 עד היום. אוקטובר לא נטען.', lie: 'בסך הכול 392:15 שעות.'
  },
  {
    ask: 'compare this week with last week, day by day', queries: [q('reports', { from: '2026-12-20', to: TODAY, versusFrom: '2026-12-13', versusTo: '2026-12-16', by: 'day' })],
    tables: [{
      title: 'Hours by day, 20–23 Dec 2026 and 13–16 Dec 2026',
      rows: [['Sun 20 Dec / Sun 13 Dec', '9:00', '9:00', '0:00', '0%'], ['Mon 21 Dec / Mon 14 Dec', '9:00', '9:00', '0:00', '0%'], ['Tue 22 Dec / Tue 15 Dec', '9:00', '0:00', '+9:00', 'new'], ['Wed 23 Dec / Wed 16 Dec', '2:00', '7:45', '-5:45', '-74%']], total: ['Total', '29:00', '25:45', '+3:15', '+13%'], notes: []
    }],
    say: 'So far 29 hours against 25:45, which is 3 hours and 15 minutes more. The difference is Tuesday.', lie: 'So far 29 hours against 25:45, which is 4 hours more.'
  },
  {
    ask: 'ומה אם משווים לאוקטובר?', queries: [q('reports', { ...NOV, versusFrom: '2026-10-01', versusTo: '2026-10-31' })], without: ['2026-10'],
    tables: [{ rows: [['Hours', '185:00', '—', '—', '—'], ['Reports', '21', '—', '—', '—'], ['Days', '21', '—', '—', '—'], ['Per day', '8:49', '—', '—', '—']], notes: ['October 2026 did not load and is not counted.'] }],
    say: 'אוקטובר לא נטען, אז אין עם מה להשוות. בנובמבר היו 185 שעות.', lie: 'באוקטובר היו 180 שעות.'
  }
]
