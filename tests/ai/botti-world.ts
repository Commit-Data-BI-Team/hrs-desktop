import type { LookMeeting } from '../../src/ai/look'
import type { DigSource } from '../../src/botti/dig'
import type { MailState, MailTask } from '../../src/mail/contract'
import type { InsightRow } from '../../src/personalInsights'
import type { Route } from '../../src/smartLog'
import type { HoursEntry, TeamRow } from '../../src/teamView'
import type { ProjectMission } from '../../src/types/hrs'
import { MATTERS, monthOf, MONTHS, rows, TODAY } from '../e2e/botti-data'

// Everything that a question to Botti can reach, around the six invented months of botti-data.ts: a calendar, hour budgets, goals, mail
// and a small team. For the tests, and for trying the rules with a language model (play.mjs).

export { TODAY }
const two = (value: number) => String(value).padStart(2, '0'), clock = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`

export const ROUTES: Route[] = [...new Map(MATTERS.map(matter => [`${matter.taskId} ${matter.missionId ?? ''}`, matter])).values()].map(({ customer, project, task, taskId, missionId = '', issueKey = '' }) => ({
  id: `${taskId} ${missionId}`, taskId, taskValue: missionId || task, name: task, projectName: project, customerName: customer, alias: customer === 'גלים' ? 'Galim' : '', issue: issueKey, label: ''
}))
/** The reports of a day one after the other, from nine o'clock on. */
const timed = (some: InsightRow[]) => { let at = 540; return some.map(row => { const from = clock(at); at += row.minutes; return { ...row, from, to: clock(Math.min(at, 1439)) } }) }

// ---------- the calendar ----------
const meet = (date: string, from: string, to: string, subject: string, customer: string, reported: boolean, people = ['Dana Levi']): LookMeeting => ({ subject, startTime: `${date} ${from}`, endTime: `${date} ${to}`, customer, people, reported })
const MEETINGS: LookMeeting[] = [
  ...rows().filter(row => row.meeting).map(({ date, customer, comment = '' }) => meet(date, '10:00', '11:00', comment, customer, true, ['Dana Levi', 'Omer Cohen'])),
  ...rows().filter(({ comment }) => comment === 'Team meeting').map(({ date, customer }) => meet(date, '09:00', '10:30', 'Team meeting', customer, true, ['Dana Levi', 'Omer Cohen', 'נועה בר'])),
  meet('2026-11-18', '14:00', '15:30', 'Acme roadmap', 'Acme', false), meet('2026-12-03', '12:00', '13:00', 'Refunds, open questions', 'Acme', true), meet('2026-12-08', '14:00', '15:00', 'Acme demo', 'Acme', false),
  meet('2026-12-10', '16:00', '17:00', 'Backup test with Globex', 'Globex', false, ['Omer Cohen']), meet('2026-12-16', '11:00', '11:30', 'פגישת סטטוס גלים', 'גלים', false, ['נועה בר']), meet('2026-12-20', '10:00', '12:00', 'Orchid, plan for the next course', 'Orchid', false),
  // Tomorrow and next week.
  meet('2026-12-18', '10:00', '11:00', 'Sales dashboard, next steps', 'Contoso', false, ['Omer Cohen']), meet('2026-12-21', '14:00', '15:30', 'Payments screen, before it goes live', 'Acme', false, ['Dana Levi', 'Omer Cohen']), meet('2026-12-22', '11:00', '11:30', 'פגישת סטטוס גלים', 'גלים', false, ['נועה בר'])
]

// ---------- hour budgets and goals ----------
const mission = (id: string, customerName: string, projectName: string, name: string, more: Partial<ProjectMission>): ProjectMission => ({
  id, customerName, projectName, name, jiraIssueKey: '', hrsTaskIds: [], virtual: true, assignedEmployees: [], plannedHours: null, cappedHours: null, status: 'active' as ProjectMission['status'], dependencies: [], createdAt: '2026-06-01T08:00:00Z', updatedAt: '', shared: true, ...more
})
const MISSIONS = [
  mission('m-pay', 'Acme', 'Web shop', 'Payments screen', { cappedHours: 40, projectCappedHours: 300 }), mission('m-refund', 'Acme', 'Web shop', 'Refunds', { cappedHours: 30 }), mission('m-dash', 'Contoso', 'Reports', 'Sales dashboard', { projectCappedHours: 260 }),
  mission('m-move', 'Globex', 'Cloud move', 'Migration', { projectCappedHours: 200 }), mission('m-orders', 'גלים', 'ממשקים', 'ממשק הזמנות', { projectCappedHours: 120 })
]
const USED: Record<string, number> = { 'Web shop': 212, Reports: 251, 'Cloud move': 214, ממשקים: 64 }, TASK_USED: Record<string, number> = { 'm-pay': 39.5, 'm-refund': 25 }

// ---------- mail ----------
const mail = (id: string, todo: string, quote: string, subject: string, who: string, domain: string, asked: string, more: Partial<MailTask> = {}): MailTask => ({
  id, todo, quote, subject, who, people: [], domains: [domain], asked: `${asked}T08:20:00Z`, due: '', kind: 'do', state: 'open', answered: '', mark: '', moves: [{ at: `${asked}T08:20:00Z`, who, mine: false }], ...more
})
export const MAIL: MailState = {
  read: `${TODAY}T06:30:00Z`, from: '2026-12-03', threads: 46, left: 0, account: 'adi@studio.example', tasks: [
    mail('1', 'Send Dana the price of the refund screen', 'Can you send me the price until Sunday?', 'Refund screen', 'Dana Levi', 'acme.example', '2026-12-15', { due: '2026-12-20', kind: 'reply' }),
    mail('2', 'לאשר לנועה את רשימת השדות לספקים', 'אפשר אישור על השדות עד מחר?', 'ממשק ספקים', 'נועה בר', 'galim.example', '2026-12-16', { due: '2026-12-17', kind: 'reply' }),
    mail('3', 'Fix the total in the regional view', 'The total of the north is still wrong.', 'Regional view', 'Omer Cohen', 'contoso.example', '2026-12-08', { answered: '2026-12-08T12:00:00Z' }),
    mail('4', 'Send the results of the backup test', 'I will send you the results next week.', 'Backup test', 'Lior Gal', 'globex.example', '2026-12-06', { due: '2026-12-13', kind: 'promise', answered: '2026-12-06T14:10:00Z' }),
    mail('5', 'Choose a date for the next course', 'Which date suits you in January?', 'Next course', 'Maya Stern', 'orchid.example', '2026-12-14', { state: 'waiting', answered: '2026-12-15T09:00:00Z', kind: 'reply' }),
    mail('6', 'Send the invoice for November', 'Please send the invoice.', 'Invoice', 'Accounts', 'northwind.example', '2026-12-04', { state: 'done', answered: '2026-12-06T07:45:00Z' })
  ]
}

// ---------- the team of a manager ----------
export const PEOPLE = [{ id: '7001', name: 'Adi Shaked' }, { id: '7002', name: 'Dana Levi' }, { id: '7003', name: 'Omer Cohen' }, { id: '7004', name: 'נועה בר' }]
/** The others work on two things each, and everybody forgets some days. */
const OTHERS: Record<string, { on: [customer: string, project: string, task: string, taskId: number][]; hours: number; without: number }> = {
  7002: { on: [['Acme', 'Web shop', 'Payments screen', 11], ['Contoso', 'Reports', 'Sales dashboard', 31]], hours: 9, without: 9 }, 7003: { on: [['Globex', 'Cloud move', 'Migration', 41]], hours: 9.5, without: 50 },
  7004: { on: [['גלים', 'ממשקים', 'ממשק הזמנות', 21], ['Acme', 'Web shop', 'Web shop', 12]], hours: 8, without: 5 }
}
type Report = { date: string; customer: string; project: string; task: string; taskId: number; minutes: number; comment: string }
function reportsOf(id: string): Report[] {
  if (id === PEOPLE[0].id) return rows().map(({ date, customer, project, task = '', taskId = 0, minutes, comment = '' }) => ({ date, customer, project, task, taskId, minutes, comment }))
  const { on, hours, without } = OTHERS[id]
  return MONTHS.slice(-3).flatMap(month => monthOf(month).days).filter(({ date, minWorkLog }) => minWorkLog && date <= TODAY).flatMap(({ date }, i) => (i % without === without - 1 ? [] : [{ i, date }])).map(({ date, i }) => {
    const [customer, project, task, taskId] = on[Math.floor(i / 3) % on.length]
    return { date, customer, project, task, taskId, minutes: hours * 60, comment: task }
  })
}

/** The source of a question. manager: with the team. bare: no calendar, budgets, goals and mail. */
export function worldOf({ manager = false, bare = false } = {}): DigSource {
  return {
    today: TODAY, now: Date.parse(`${TODAY}T12:00:00Z`), shown: name => name, routes: ROUTES, manager,
    month: async month => (MONTHS.includes(month) ? monthOf(month) : { month, days: [], holidays: [], holidaysKnown: true, rows: [], reported: [], calendar: false }),
    day: async date => timed(rows().filter(row => row.date === date)).map(({ comment = '', minutes, taskId, from, to }) => ({ date, comment, minutes, taskId, from, to })),
    meetings: month => (bare || !MONTHS.includes(month) ? null : MEETINGS.filter(({ startTime }) => startTime.startsWith(month))),
    team: manager ? {
      people: PEOPLE, self: PEOPLE[0].id,
      hours: async (id, from, to) => reportsOf(id).filter(({ date }) => from <= date && date <= to).map(({ date, customer, project, task, taskId, minutes }): HoursEntry => ({ date, customer, task, milestone: project, minutes, taskId: String(taskId) })),
      rows: async month => PEOPLE.flatMap(({ id, name }) => reportsOf(id).filter(({ date }) => date.startsWith(month)).map(({ date, customer, project, task, taskId, minutes, comment }): TeamRow => ({
        date, employeeId: id, employee: name, customer, rawCustomer: customer, project, task, minutes, fromTime: '09:00', toTime: clock(540 + minutes), comment, taskId: String(taskId)
      })))
    } : null,
    missions: bare ? null : MISSIONS, used: async (_customer, project, days) => (project in USED ? USED[project] * (days ? 12 : 60) : null), taskUsed: id => (id in TASK_USED ? TASK_USED[id] * 3600 : undefined),
    goals: bare ? null : [{ id: 'g1', profileId: 'p', customer: 'Acme', project: 'Web shop', percent: 40, start: '2026-10-01', end: null }, { id: 'g2', profileId: 'p', customer: 'Contoso', project: 'Reports', percent: 25, start: '2026-10-01', end: null }],
    ...(bare ? {} : { mail: async () => MAIL })
  }
}
