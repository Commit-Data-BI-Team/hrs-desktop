// The ways people really write a report and change one, read without a window and without the model. All names are invented or are public institutions.
// Today is Thursday 24 December 2026.
import { expect, test } from '@playwright/test'
import { readEdit } from '../../src/reportEditDraft'
import type { Route } from '../../src/smartLog'
import { readSentence, reviseRows } from '../../src/smartRead'
import { buildSmartContext } from '../../src/smartV2Context'

const today = '2026-12-24'
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'בנק לביא', 'הגירה', 'בדיקות'), route(102, 'מרגנית', 'פורטל', 'פיתוח'), route(103, 'Acme', 'Website', 'Support'), route(104, 'Orchid Labs', 'Prototype', 'Review')]
const calendar = Array.from({ length: 62 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)
  return { date, reports: [], isHoliday: false, minWorkLog: new Date(date).getUTCDay() > 4 ? 0 : 9 }
})
const reader = () => ({ routes, ranked: routes, hear: async () => undefined as never, ai: false, ctx: buildSmartContext({
  today, selected: today, routes, open: () => ({ live: async () => true, timed: async () => [] }), holidays: async () => new Set<string>(),
  read: async (a: string, b: string) => ({ days: calendar.filter(d => d.date >= a && d.date <= b) }), dateKey: (d: { date: string }) => d.date,
  target: (d: { minWorkLog: number }) => d.minWorkLog * 60, mission: () => null, clean: () => '', range: () => null, own: calendar, closed: () => new Set<string>(),
  meetings: () => []
} as never) }) as never
type Row = { date: string; from: string; to: string; comment: string; routeId: string; durationMinutes?: number }
const who = (row: { routeId?: string }) => ({ r101: 'לביא', r102: 'מרגנית', r103: 'Acme', r104: 'Orchid' })[row.routeId ?? ''] ?? '?'
const hours = (row: Row) => row.from ? `${Number(row.from.slice(0, 2))}${row.from.slice(2) === ':00' ? '' : row.from.slice(2)}-${Number(row.to.slice(0, 2))}${row.to.slice(2) === ':00' ? '' : row.to.slice(2)}` : `${row.durationMinutes}m`
/** "23 9-12 Acme design": the day of the month (with the month when it is another one), the hours, the customer and the comment. */
const show = (rows: Row[]) => rows.map(row => [Number(row.date.slice(8)) + (row.date.slice(5, 7) === '12' ? '' : '/' + Number(row.date.slice(5, 7))), hours(row), who(row), row.comment].join(' '))
const read = async (text: string) => await readSentence(text, reader(), () => true) as never as
  { kind: string; rows?: Row[]; draft?: Row & { dateField: string; dateUnread?: boolean; warnings: string[] } }
async function rows(text: string): Promise<Row[]> {
  const got = await read(text)
  if (!got.draft) return got.rows ?? []
  return got.draft.warnings.length || got.draft.dateUnread ? [] : [{ ...got.draft, date: got.draft.dateField }]
}

const REPORTS: [string, ...string[]][] = [
  // Words of the work that sound like the project, the task or an order stay in the comment.
  ['Acme yesterday 9-12 support call with Dana', '23 9-12 Acme support call with Dana'], ['לביא אתמול 9-12 בדיקות קבלה עם דנה', '23 9-12 לביא בדיקות קבלה עם דנה'],
  ['Acme yesterday 9-12 customer meeting', '23 9-12 Acme customer meeting'], ['לביא אתמול 9-12 פרויקט חדש', '23 9-12 לביא פרויקט חדש'],
  ['Acme yesterday 9-12 update report', '23 9-12 Acme update report'], ["Acme's team meeting yesterday 9-12", '23 9-12 Acme team meeting'],
  // The order itself does not.
  ['אתמול הייתי בלביא 9-12, אפיון', '23 9-12 לביא אפיון'], ['spent 3 hours at Acme yesterday, design', '23 180m Acme design'], ['תשים לי לביא אתמול 9-12 אפיון', '23 9-12 לביא אפיון'],
  ['Please log Acme yesterday 9-12 design', '23 9-12 Acme design'],
  // Hours.
  ['לביא אתמול 8.30-17 אפיון', '23 8:30-17 לביא אפיון'], ['לביא אתמול מ-9 ל-12 אפיון', '23 9-12 לביא אפיון'], ['לביא אתמול בין השעות 9 ל-12 אפיון', '23 9-12 לביא אפיון'],
  ['לביא אתמול בין 9 עד 12 אפיון', '23 9-12 לביא אפיון'], ['לביא אתמול בערב 7-9 דיפלוי', '23 19-21 לביא דיפלוי'], ['לביא ברביעי בבוקר 9-12 אפיון', '23 9-12 לביא אפיון'],
  ['Acme this morning 9-12 design', '24 9-12 Acme design'], ['לביא הבוקר 9-12 אפיון', '24 9-12 לביא אפיון'],
  ['לביא אתמול 14:30 שעה פגישה עם דנה', '23 14:30-15:30 לביא פגישה עם דנה'], ['לביא היום 10:00 ישיבת צוות שעה וחצי', '24 10-11:30 לביא ישיבת צוות'],
  ['Acme today 14:30 call with Dana 45 minutes', '24 14:30-15:15 Acme call with Dana'],
  ['לביא אתמול התחלתי ב-8 סיימתי ב-17 אפיון', '23 8-17 לביא אפיון'], ['Acme yesterday started at 8 finished at 5 design', '23 8-17 Acme design'], ['לביא אתמול מ-10 עד השעה 11 אפיון', '23 10-11 לביא אפיון'],
  ['לביא אתמול 3 שעות מ-2 אפיון', '23 14-17 לביא אפיון'], ['Acme yesterday from 2 for 3 hours design', '23 14-17 Acme design'], ['לביא אתמול 3 שעות מ-02:00 אפיון', '23 2-5 לביא אפיון'],
  // Lengths.
  ['Acme yesterday 2h30 design', '23 150m Acme design'],
  ['לביא אתמול 1.5 שעה אפיון', '23 90m לביא אפיון'], ['לביא אתמול 2,5 שעות אפיון', '23 150m לביא אפיון'], ['לביא אתמול 3 וחצי שעות אפיון', '23 210m לביא אפיון'],
  ['לביא אתמול שעה ו-45 אפיון', '23 105m לביא אפיון'], ["לביא אתמול 45 דק' אפיון", '23 45m לביא אפיון'], ['לביא אתמול 3:30 שעות אפיון', '23 210m לביא אפיון'],
  ['Acme yesterday three hours design', '23 180m Acme design'], ['Acme yesterday an hour and a half design', '23 90m Acme design'], ['Acme yesterday half an hour design', '23 30m Acme design'],
  ['Acme yesterday 3 hours and a half design', '23 210m Acme design'],
  // Numbers and days that belong to the work, behind a complete report.
  ['לביא אתמול 3 שעות נתונים מ-3 מקורות', '23 180m לביא נתונים מ-3 מקורות'], ['לביא אתמול 9-12 דוח מע"מ 18%', '23 9-12 לביא דוח מע"מ 18%'],
  ['לביא 9-12 הכנה לדמו של מחר', '24 9-12 לביא הכנה לדמו של מחר'], ['Acme today 9-12 fixing the bug from yesterday', '24 9-12 Acme fixing the bug from yesterday'],
  ['לביא היום 9-12 דוח מתחילת החודש', '24 9-12 לביא דוח מתחילת החודש'], ['Acme yesterday 9-12 upgrade 3.11 to 3.12', '23 9-12 Acme upgrade 3.11 to 3.12'],
  ['לביא אתמול 3 שעות הטעינה של 06:00', '23 180m לביא הטעינה של 06:00'],
  // A number that counts something beside a length brings no report into the evening. In front of a meeting it is an hour.
  ['Acme yesterday 5 hours at 3 sites', '23 300m Acme 3 sites'], ['Acme yesterday 5 hours at three sites', '23 300m Acme three sites'], ['Acme yesterday 3 hours migrated users from 6 teams', '23 180m Acme migrated users from 6 teams'],
  ['Acme yesterday 6 hours migrated users from one team', '23 360m Acme migrated users from one team'], ['לביא אתמול 3 שעות ב-5 סביבות', '23 180m לביא 5 סביבות'], ['לביא אתמול 3 שעות טיפול ב-6 תקלות', '23 180m לביא טיפול ב-6 תקלות'],
  ['לביא אתמול 3 שעות ב-20 קבצים', '23 180m לביא 20 קבצים'], ['Acme yesterday 2 hours at 19 meetings with the team', '23 19-21 Acme meetings with the team'], ['לביא אתמול שעתיים ב-19 פגישות צוות', '23 19-21 לביא פגישות צוות'],
  ['Acme yesterday 2 hours at 3 meetings with the team', '23 15-17 Acme meetings with the team'], ['לביא אתמול שעתיים ב-3 פגישות צוות', '23 15-17 לביא פגישות צוות'], ['Acme yesterday 2 hours from 10 design', '23 10-12 Acme design'],
  ['Acme yesterday 3 hours rollout at 5 customer sites', '23 180m Acme rollout at 5 customer sites'], ['Acme yesterday 6 hours at one of the sites', '23 360m Acme one of the sites'], ['Acme yesterday 4 hours feedback from 3 people', '23 240m Acme feedback from 3 people'],
  ['לביא אתמול 3 שעות תמיכה ב-5 אתרי לקוח', '23 180m לביא תמיכה ב-5 אתרי לקוח'], ['לביא אתמול 3 שעות ב-6 סביבות', '23 180m לביא 6 סביבות'], ['Acme yesterday 3 hours at 7 sites', '23 180m Acme 7 sites'], ['לביא אתמול 3 שעות ב-5 דוחות', '23 180m לביא 5 דוחות'],
  // Any other word behind it is the work that began at that hour.
  ['Acme yesterday 3 hours at 5 status meeting', '23 17-20 Acme status meeting'], ['Acme yesterday 3 hours at 5 across teams', '23 17-20 Acme across teams'], ['Acme yesterday 6 hours at one customer meeting', '23 13-19 Acme customer meeting'],
  ['לביא אתמול 3 שעות ב-17 דוחות', '23 17-20 לביא דוחות'], ['לביא אתמול 3 שעות ב-17 היכרות עם הצוות', '23 17-20 לביא היכרות עם הצוות'], ['Acme yesterday 3 hours at 8 design', '23 8-11 Acme design'],
  ['לביא אתמול 3 שעות ב-10 אפיון', '23 10-13 לביא אפיון'], ['Acme yesterday 2 hours at 10:00 sites', '23 10-12 Acme sites'],
  // One day.
  ["לביא ב-ד' 9-12 אפיון", '23 9-12 לביא אפיון'], ["לביא יום ד' 23.12 9-12 אפיון", '23 9-12 לביא אפיון'], ['Acme Wednesday 23 Dec 9-12 design', '23 9-12 Acme design'],
  ['לביא ב-23 9-12 אפיון', '23 9-12 לביא אפיון'], ['לביא 23-12-26 9-12 אפיון', '23 9-12 לביא אפיון'], ['לביא 23,12 9-12 אפיון', '23 9-12 לביא אפיון'],
  ['Acme 2026/12/23 9-12 design', '23 9-12 Acme design'], ['Acme Dec. 23 9-12 design', '23 9-12 Acme design'], ['לביא לפני שלושה ימים 9-12 אפיון', '21 9-12 לביא אפיון'],
  ['לביא ב-30 לחודש שעבר 9-12 אפיון', '30/11 9-12 לביא אפיון'], ['לביא ביום חמישי הקודם 9-12 אפיון', '17 9-12 לביא אפיון'], ['Acme last Tue 9-12 design', '22 9-12 Acme design'],
  ['Acme Dec 22, 3 hours, design', '22 180m Acme design'],
  // Several days.
  ["לביא ב-ד' וב-ה' 9-12 אפיון", '23 9-12 לביא אפיון', '24 9-12 לביא אפיון'], ["א' וג' לביא 9-12 אפיון", '20 9-12 לביא אפיון', '22 9-12 לביא אפיון'],
  ['לביא ה-20 ה-21 וה-23 9-12', '20 9-12 לביא שוטף', '21 9-12 לביא שוטף', '23 9-12 לביא שוטף'], ['Acme last Sunday to last Tuesday 9-17', '20 9-17 Acme שוטף', '21 9-17 Acme שוטף', '22 9-17 Acme שוטף'],
  ['לביא 9-17 כתיבת דוחות ראשון ושלישי', '20 9-17 לביא כתיבת דוחות', '22 9-17 לביא כתיבת דוחות'], ['Acme 9-17 data model Mon-Wed', '21 9-17 Acme data model', '22 9-17 Acme data model', '23 9-17 Acme data model'],
  ["א' לביא 9-12 אפיון, ב' מרגנית 13-17 כתיבת דוח", '20 9-12 לביא אפיון', '21 13-17 מרגנית כתיבת דוח'],
  // A day for each customer, every one with its own hours.
  ['לביא אתמול 9-12 והיום מרגנית 13-17', '23 9-12 לביא שוטף', '24 13-17 מרגנית שוטף']
]
for (const [text, ...want] of REPORTS) test(`"${text}"`, async () => { expect(show(await rows(text))).toEqual(want) })

test('"two more hours" is no repeat of a report that is there, and "more" in a comment says nothing about that', async () => {
  const more = async (text: string) => (await rows(text) as (Row & { more?: boolean })[]).map(row => !!row.more)
  for (const text of ['another 2 hours Acme yesterday, standup', 'עוד שעתיים Acme', 'לביא אתמול עוד 3 שעות אפיון', 'Acme 2 שעות נוספות', 'עוד חצי שעה לביא אפיון']) expect(await more(text), text).toEqual([true])
  for (const text of ['Acme 2 hours, one more test', 'Acme 2 hours, note: 2 more hours of tests', 'Acme 2 hours, עוד בדיקות', 'לביא שעתיים, עוד שתי בדיקות', 'Acme 2 hours, moreover']) expect(await more(text), text).toEqual([false])
  expect(await more('Acme yesterday 2 hours design\nלביא אתמול עוד שעתיים אפיון')).toEqual([false, true])
})

for (const text of ['Acme workdays this week 9-17', 'Acme daily this week 9-17', 'לביא כל ימי השבוע 9-17', 'לביא ימי עבודה השבוע 9-17', 'לביא כל השבוע 9-17 חוץ מסוף שבוע'])
  test(`"${text}" is every workday of the week`, async () => { expect((await rows(text)).map(row => Number(row.date.slice(8)))).toEqual([20, 21, 22, 23, 24]) })

// A word that is almost a day, or a period that says no day, is asked about. The day on screen never takes its place.
for (const text of ['לביא אתמל 9-12 אפיון', 'לביא ביום שלשי 9-12 אפיון', 'Acme yesteday 9-12 design', 'Acme wensday 9-12 design', 'Acme data model this week 9-17', 'לביא אפיון דוחות השבוע 9-17', 'Acme last 3 days 9-17'])
  test(`"${text}" asks for the day`, async () => { expect((await read(text)).draft?.dateUnread).toBe(true) })
test('names of days that count or name parts of the work are no days', async () => {
  for (const text of ['לביא 9-17 שלב ראשון ושני', 'לביא 9-17 סעיפים א-ה', "לביא 9-17 קבוצות א'-ג'"]) expect(show(await rows(text)), text).toEqual(['24 9-17 ' + text.replace(/ 9-17/, '')])
})

// Changes of a draft.
const CHANGES: [string, [string, ...string[]][]][] = [
  ['Acme yesterday 9-12 design', [
    ['until 3', '23 9-15 Acme design'], ['רק עד 3', '23 9-15 Acme design'], ['from 10', '23 10-12 Acme design'], ['it was at 14:00', '23 14-17 Acme design'], ['זה התחיל ב-2', '23 14-17 Acme design'], ['זה היה ב-14:00', '23 14-17 Acme design'],
    ['started an hour late', '23 10-12 Acme design'], ['סיימתי חצי שעה מוקדם', '23 9-11:30 Acme design'], ['add 30 minutes and note: call with Ron', '23 9-12:30 Acme call with Ron'],
    ['add to the note: with Ron', '23 9-12 Acme design, with Ron'], ['תוסיף להערה: עם רון', '23 9-12 Acme design, עם רון'], ['another hour', '23 9-13 Acme design'],
    ['סיימתי בשעה 3', '23 9-15 Acme design'], ['הגעתי ב-10', '23 10-12 Acme design'], ['4 hours instead of 3', '23 9-13 Acme design'], ['תעביר להיום', '24 9-12 Acme design'],
    ['Orchid and add 30 minutes', '23 9-12:30 Orchid design'], ["it's for Orchid", '23 9-12 Orchid design'], ['another 2 hours for Orchid, note: call', '23 9-12 Acme design', '23 120m Orchid call'], ['also מרגנית 13-15', '23 9-12 Acme design', '23 13-15 מרגנית שוטף']
  ]],
  ['אתמול 9-12 Acme, 13-17 מרגנית', [
    ['Acme - 2 hours', '23 9-11 Acme שוטף', '23 13-17 מרגנית שוטף'], ['מרגנית עוד חצי שעה', '23 9-12 Acme שוטף', '23 13-17:30 מרגנית שוטף'], ['add an hour to Acme', '23 9-13 Acme שוטף', '23 13-17 מרגנית שוטף'],
    ['move Acme to Orchid', '23 9-12 Orchid שוטף', '23 13-17 מרגנית שוטף'], ['תעביר את Acme למרגנית', '23 9-12 מרגנית שוטף', '23 13-17 מרגנית שוטף'], ['תוריד שעה מ-Acme', '23 9-11 Acme שוטף', '23 13-17 מרגנית שוטף'],
    ['move Acme to 10:00', '23 10-13 Acme שוטף', '23 13-17 מרגנית שוטף'], ['מרגנית מ-2', '23 9-12 Acme שוטף', '23 14-17 מרגנית שוטף']
  ]],
  ['Acme 20/12-22/12 9-17', [
    ['note for all: sprint planning', ...['20', '21', '22'].map(day => day + ' 9-17 Acme sprint planning')], ['הערה לכולם: תכנון', ...['20', '21', '22'].map(day => day + ' 9-17 Acme תכנון')],
    ['Monday - 3 hours', '20 9-17 Acme שוטף', '21 9-12 Acme שוטף', '22 9-17 Acme שוטף'], ['Tuesday an hour less', '20 9-17 Acme שוטף', '21 9-17 Acme שוטף', '22 9-16 Acme שוטף'],
 ['move to Orchid', '20 9-17 Orchid שוטף', '21 9-17 Orchid שוטף', '22 9-17 Orchid שוטף'], ['all of them 8-16', '20 8-16 Acme שוטף', '21 8-16 Acme שוטף', '22 8-16 Acme שוטף'],
    ['Monday and Tuesday 9-12', '20 9-17 Acme שוטף', '21 9-12 Acme שוטף', '22 9-12 Acme שוטף'], ['Tuesday 10-14, note: call with Ron', '20 9-17 Acme שוטף', '21 9-17 Acme שוטף', '22 10-14 Acme call with Ron'],
    ['not Tuesday', '20 9-17 Acme שוטף', '21 9-17 Acme שוטף'], ['30 hours in total', '20 8-18 Acme שוטף', '21 8-18 Acme שוטף', '22 8-18 Acme שוטף'], ['add an hour to Monday', '20 9-17 Acme שוטף', '21 9-18 Acme שוטף', '22 9-17 Acme שוטף'],
    ['from Monday 9-13', '20 9-17 Acme שוטף', '21 9-13 Acme שוטף', '22 9-13 Acme שוטף']
  ]]
]
for (const [first, changes] of CHANGES) for (const [text, ...want] of changes) test(`"${first}", then "${text}"`, async () => {
  const got = await reviseRows(text, (await rows(first)) as never, reader(), () => true) as never as { rows?: Row[] }
  expect(show(got.rows ?? [])).toEqual(want)
})
// "ב-2" can be the 2nd of the month as well, so it is asked about.
test('a change that can mean a day or an hour changes nothing', async () => {
  expect(await reviseRows('זה היה ב-2', (await rows('Acme yesterday 9-12 design')) as never, reader(), () => true)).toMatchObject({ kind: 'ask' })
})
test('words behind new hours in a list are asked about, never dropped', async () => {
  const got = await reviseRows('Acme 9-11 standup', (await rows('אתמול 9-12 Acme, 13-17 מרגנית')) as never, reader(), () => true) as never as { ask?: { question: string } }
  expect(got.ask?.question).toBe('Is "standup" the new comment? Then write "note: standup".')
})

test('"also 13-15" is one more report: only its customer is asked', async () => {
  const got = await reviseRows('וגם 13-15', (await rows('Acme yesterday 9-12 design')) as never, reader(), () => true) as never as { ask?: { question: string; choices: { label: string }[] } }
  expect([got.ask?.question, got.ask?.choices.map(c => c.label)]).toEqual(['Which customer is the new row for?', ['Acme']])
})

// The Edit form. The report is 09:00–12:30, customer Acme.
const choices = routes.map(r => ({ value: r.id, customer: r.customerName, project: r.projectName, task: r.name, customerNames: [r.customerName] }))
const change = (text: string) => readEdit(text, { date: '2026-12-23', today, base: { from: '09:00', to: '12:30', comment: 'slides' }, choices, current: 'r103' })
for (const [text, from, to, comment] of [
  ['עד 3', '09:00', '15:00', 'slides'], ['only until 3', '09:00', '15:00', 'slides'], ['start at 14:00', '14:00', '17:30', 'slides'], ['זה היה ב-14:00', '14:00', '17:30', 'slides'], ['at 2', '14:00', '17:30', 'slides'],
  ['I started 30 minutes late', '09:30', '12:30', 'slides'], ['finished an hour early', '09:00', '11:30', 'slides'], ['התחלתי חצי שעה באיחור', '09:30', '12:30', 'slides'],
  ['התחלתי ב-8 סיימתי ב-11', '08:00', '11:00', 'slides'], ['start 8 finish 11', '08:00', '11:00', 'slides'], ['בין 10 ל-12', '10:00', '12:00', 'slides'], ['ב-10', '10:00', '12:30', 'slides'], ['יצאתי ב-11:00', '09:00', '11:00', 'slides'],
  ['actually 10-12', '10:00', '12:00', 'slides'], ['שים 10-12', '10:00', '12:00', 'slides'], ['הייתי שם עד 14:00', '09:00', '14:00', 'slides'], ['תוסיף בבקשה חצי שעה', '09:00', '13:00', 'slides'], ['חסרה שעה', '09:00', '13:30', 'slides'],
  ['3 hours instead of 3.5', '09:00', '12:00', 'slides'], ['סיימתי שעה אחרי', '09:00', '13:30', 'slides'], ['התחלתי ב-10 שיחה עם רון', '10:00', '12:30', 'שיחה עם רון'], ['תכתוב שיחה עם דנה', '09:00', '12:30', 'שיחה עם דנה'],
  ['write: call with Dana', '09:00', '12:30', 'call with Dana'], ['10-12, write in the comment: call with Dana', '10:00', '12:00', 'call with Dana'], ['10-12 תכתוב בהערה: שיחה עם דנה', '10:00', '12:00', 'שיחה עם דנה'], ['write tests for login', '09:00', '12:30', 'write tests for login'],
  // The words of a comment are kept as they are, whatever they say.
  ['comment: moved 3 hours late', '09:00', '12:30', 'moved 3 hours late'], ['10-12, comment: version 12 instead of 11', '10:00', '12:00', 'version 12 instead of 11'], ['10-12, comment: Orchid instead of Acme', '10:00', '12:00', 'Orchid instead of Acme'],
  ['comment: add to the note x', '09:00', '12:30', 'add to the note x'], ['should be 10-12 not 9-12:30', '10:00', '12:00', 'slides'], ['two hours', '09:00', '11:00', 'slides'], ['2,5 שעות', '09:00', '11:30', 'slides'], ['add to the note: with Ron', '09:00', '12:30', 'slides, with Ron'], ['10:00-12:00, add to the note: with Ron', '10:00', '12:00', 'slides, with Ron']
] as const) test(`Edit: "${text}"`, () => {
  expect(change(text)).toMatchObject({ from, to, comment, option: null })
})
for (const [text, option, from, to, comment] of [
  ['לביא', 'r101', '09:00', '12:30', 'slides'], ['10-12, לביא', 'r101', '10:00', '12:00', 'slides'], ['not Acme, Orchid Labs', 'r104', '09:00', '12:30', 'slides'], ['Orchid instead of Acme', 'r104', '09:00', '12:30', 'slides'],
  ['לא Acme, לביא', 'r101', '09:00', '12:30', 'slides'], ['לביא ולא Acme', 'r101', '09:00', '12:30', 'slides'],
  ['מרגנית במקום Acme', 'r102', '09:00', '12:30', 'slides'], ['wrong customer, should be Orchid', 'r104', '09:00', '12:30', 'slides'], ['התחלתי ב-10 תעביר למרגנית', 'r102', '10:00', '12:30', 'slides'],
  ['Orchid, change the comment to call with Ron, change hours to 10-12', 'r104', '10:00', '12:00', 'call with Ron']
] as const) test(`Edit: "${text}" changes the customer`, () => { expect(change(text)).toMatchObject({ option, from, to, comment }) })
// The words of a command never end up as the comment of the report.
for (const text of ['+30', 'wrong customer', 'לקוח לא נכון', 'תוסיף שזה היה עם דנה', 'שעה אחרי', 'explained why not Acme', 'there are 3 hours', 'not Acme', 'upgrade to version 12 instead of 11'])
  test(`Edit: "${text}" is refused and changes nothing`, () => { expect(() => change(text)).toThrow(/not clear/) })
