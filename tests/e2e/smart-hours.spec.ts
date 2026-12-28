// Hours and days the way people write them, read without a window and without the model. All names are invented or are public institutions.
// Today is Thursday 24 December 2026.
import { expect, test } from '@playwright/test'
import { writeHours } from '../../src/smartHours'
import type { Route } from '../../src/smartLog'
import { readSentence } from '../../src/smartRead'
import { buildSmartContext } from '../../src/smartV2Context'

const today = '2026-12-24'
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'בנק לביא', 'הגירה', 'בדיקות'), route(102, 'Acme', 'Portal', 'Development'), route(103, 'Orchid Labs', 'Prototype', 'Prototype')]
const calendar = Array.from({ length: 31 }, (_, i) => {
  const date = `2026-12-${String(i + 1).padStart(2, '0')}`
  return { date, reports: [], isHoliday: false, minWorkLog: new Date(date).getUTCDay() > 4 ? 0 : 9 }
})
const ctx = () => buildSmartContext({
  today, selected: today, routes, open: () => ({ live: async () => true, timed: async () => [] }), holidays: async () => new Set<string>(),
  read: async (a: string, b: string) => ({ days: calendar.filter(d => d.date >= a && d.date <= b) }), dateKey: (d: { date: string }) => d.date,
  target: (d: { minWorkLog: number }) => d.minWorkLog * 60, mission: () => null, clean: () => '', range: () => null, own: calendar, closed: () => new Set<string>(),
  meetings: () => []
} as never)
type Row = { date: string; from: string; to: string; comment: string }
const read = async (text: string) => (await readSentence(text, { ctx: ctx(), routes, ranked: routes, hear: async () => undefined as never, ai: false } as never, () => true)) as never as
  { kind: string; notice?: string; draft?: Row & { dateField: string; warnings: string[] }; rows?: Row[] }
const rows = async (text: string): Promise<Row[]> => {
  const r = await read(text)
  if (r.draft) expect(r.draft.warnings).toEqual([])
  return r.draft ? [{ ...r.draft, date: r.draft.dateField }] : r.rows ?? []
}
const span = (r: Row) => `${r.from}-${r.to}`
const days = (list: Row[]) => list.map(r => Number(r.date.slice(8)))

for (const [text, hours] of [
  ['Acme 8.30-17.00', '08:30-17:00'], ['Acme 9-5', '09:00-17:00'], ['לביא 2-5', '14:00-17:00'], ['לביא 02:00-05:00', '02:00-05:00'],
  ['Acme 9am-5pm', '09:00-17:00'], ['Acme 9-11 pm', '21:00-23:00'], ['Acme between 2 and 4 pm', '14:00-16:00'],
  ['לביא 2-4 אחה"צ', '14:00-16:00'], ['לביא משמונה בבוקר עד שתיים בצהריים', '08:00-14:00'], ['לביא מתשע וחצי עד חמש וחצי', '09:30-17:30'],
  ['לביא אתמול 9 עד 5 וחצי', '09:00-17:30'], ['לביא 9 בבוקר שעתיים', '09:00-11:00'], ['לביא 6-9', '06:00-09:00'], ['Acme 22-23 בלילה', '22:00-23:00']
]) test(`"${text}" is ${hours}`, async () => { expect((await rows(text)).map(span)).toEqual([hours]) })

test('two intervals of one day are two reports', async () => {
  expect((await rows('Acme 9-11 slides, 2-4pm review')).map(span)).toEqual(['09:00-11:00', '14:00-16:00'])
})

// An hour that belongs to the words of the work never blocks the hours of the report, and stays in the comment.
for (const [text, comment] of [
  ['Acme 9-11 comment: call at 14:00 with Dana', 'call at 14:00 with Dana'], ['Acme 9-11 comment: call at 2pm with Dana', 'call at 2pm with Dana'],
  ['לביא 9-11 הערה: שדרוג מ-22 עד 23', 'שדרוג מ-22 עד 23'], ['לביא 9-11 הערה: שדרוג ב-10 בלילה', 'שדרוג ב-10 בלילה'],
  ['Acme 9-11, prepare for the 2pm demo', 'prepare for the 2pm demo'], ['Acme 9-11 call at 3pm', 'call at 3pm'],
  ['לביא 9-11 הכנה לפגישה ב-3 אחר הצהריים', 'הכנה לפגישה ב-3 אחר הצהריים'], ['Acme 9-11, deploy at night', 'deploy at night'],
  ['לביא 9-11 פגישה עם דנה ב-14:00 לגבי הדוחות', 'פגישה עם דנה ב-14:00 לגבי הדוחות'], ['Acme 9-11 prepared the call at 14:00', 'prepared the call at 14:00']
]) test(`"${text}" keeps its hours and its words`, async () => {
  const [row, ...more] = await rows(text)
  expect([more.length, span(row), row.comment]).toEqual([0, '09:00-11:00', comment])
})
test('the hours of a note are not rewritten', () => {
  expect(writeHours('Acme 9-5 comment: moved from 2-5').replace(/\s+/g, ' ')).toBe('Acme 09:00-17:00 comment: moved from 2-5')
})

for (const [text, wanted] of [
  ['לביא 13,17 לחודש 9-11', [13, 17]], ['לביא 13 ו-17 לחודש 9-11', [13, 17]], ['לביא 13/12, 17/12 9-11', [13, 17]], ['לביא 13.12, 17.12 9-11', [13, 17]],
  ['Acme the 13th and 17th 9-11', [13, 17]], ['Acme 13 and 17 December 9-11', [13, 17]], ['Acme December 13 and 17 9-11', [13, 17]],
  ['לביא מה13 עד ה17 9-11', [13, 14, 15, 16, 17]], ['לביא בין ה-13 ל-17 בחודש 9-11', [13, 14, 15, 16, 17]],
  ['Acme between the 13th and 17th of December 9-11', [13, 14, 15, 16, 17]], ['כל השבוע חוץ מיום שלישי לביא 9-11', [20, 21, 23, 24]]
] as [string, number[]][]) test(`"${text}" is reported on ${wanted.join(', ')} December`, async () => {
  const list = await rows(text)
  expect(days(list)).toEqual(wanted)
  expect(Array.from(new Set(list.map(span)))).toEqual(['09:00-11:00'])
})

// 1 to 15 December without the days that are left out. The hours typed after them stay.
const most = [1, 2, 3, 6, 7, 8, 9, 10, 13, 14, 15], without = (...out: number[]) => most.filter(d => !out.includes(d))
for (const [text, wanted] of [
  ['לביא מ-1/12 עד 15/12 חוץ מ-3/12 9-17', without(3)], ['לביא מ-1/12 עד 15/12 חוץ מ-3/12, 7/12 9-17', without(3, 7)],
  ['לביא מ-1/12 עד 15/12 חוץ מ-3 ו-7 לחודש 9-17', without(3, 7)], ['לביא מ-1/12 עד 15/12 בלי 3/12, 7/12 9-17', without(3, 7)],
  ['לביא מ-1/12 עד 15/12 9-17 חוץ מ-3/12 ו-7/12 ו-8/12', without(3, 7, 8)], ['לביא מ-1/12 עד 15/12 חוץ מיום שלישי 9-17', without(1, 8, 15)],
  ['לביא מ-1/12 עד 15/12 9-17 בלי ימי שלישי', without(1, 8, 15)], ['Acme from 1/12 to 15/12 except 3/12 and 7/12 9-17', without(3, 7)],
  ['Acme 1-15 December except the 3rd and 7th 9-17', without(3, 7)], ['Acme from 1/12 to 15/12 9-17 skip 3/12 and 7/12', without(3, 7)],
  ['Acme from 1/12 to 15/12 9-17 not 3/12', without(3)], ['לביא מ-1/12 עד 15/12 חוץ מה-3 וה-7 9-17', without(3, 7)],
  ['לביא מ-1/12 עד 15/12 9-17 חוץ מה3 עד ה7', without(3, 6, 7)], ['Acme from 1/12 to 15/12 except 3/12 to 7/12, 9-17', without(3, 6, 7)],
  ['Acme from 1/12 to 15/12 excluding 3-7/12 9-17', without(3, 6, 7)], ['לביא מ-1/12 עד 15/12 9-17 חוץ מיום ראשון ושני', without(6, 7, 13, 14)],
  ['לביא מ-1/12 עד 15/12 בלי סופי שבוע וחגים 9-17', most], ['Acme from 1/12 to 15/12 without weekends 9-17', most]
] as [string, number[]][]) test(`"${text}" leaves out the right days and keeps 9-17`, async () => {
  const list = await rows(text)
  expect(days(list)).toEqual(wanted)
  expect(Array.from(new Set(list.map(span)))).toEqual(['09:00-17:00'])
  expect(Array.from(new Set(list.map(r => r.comment)))).toEqual(['שוטף'])
})

// Without a day the words behind "without" are words of the work.
for (const [text, comment] of [
  ['Acme from 1/12 to 15/12 9-17 slides without tests', 'slides without tests'], ['לביא מ-1/12 עד 15/12 9-17 אפיון בלי דנה', 'אפיון בלי דנה'],
  ['Acme from 1/12 to 15/12 9-17 skip lunch', 'skip lunch']
]) test(`"${text}" keeps "${comment}"`, async () => {
  const list = await rows(text)
  expect(days(list)).toEqual(most)
  expect(Array.from(new Set(list.map(r => r.comment)))).toEqual([comment])
})

const week = [20, 21, 22, 23, 24], before = [13, 14, 15, 16, 17]
for (const [text, wanted, comment] of [
  ['לביא השבוע 9-17', week, 'שוטף'], ['Acme this week 9-17 slides', week, 'slides'], ['Acme 9-17 this week', week, 'שוטף'], ['לביא שבוע שעבר 9-17 אפיון', before, 'אפיון'],
  ['Acme last week 9-17', before, 'שוטף'], ['לביא כל השבוע 8 שעות ביום', week, 'שוטף'], ['Acme this week 8h a day slides', week, 'slides'], ['לביא כל יום השבוע 9-17', week, 'שוטף'],
  // Here the week is a word of the work.
  ['Acme 9-17 plan for this week', [24], 'plan for this week'], ['לביא 9-17 סיכום השבוע', [24], 'סיכום השבוע']
] as [string, number[], string][]) test(`"${text}" is reported on ${wanted.length} days`, async () => {
  const list = await rows(text)
  expect(days(list)).toEqual(wanted)
  expect(Array.from(new Set(list.map(r => r.comment)))).toEqual([comment])
})

for (const text of ['לא עבדתי אתמול', "I didn't work yesterday", 'כמה שעות דיווחתי אתמול?', 'how many hours did I report yesterday?'])
  test(`"${text}" makes no report`, async () => {
    const r = await read(text)
    expect([r.kind, r.draft, r.rows]).toEqual(['none', undefined, undefined])
    expect(r.notice).toMatch(/nothing to log|was not understood/)
  })

// The numbers in these are a length that is still open. They were reported as times of the day, at three in the morning or from 10:00 to 15:00.
for (const [text, said, one] of [
  ['לביא אתמול 3-4 שעות', '3-4 שעות', '4 שעות'], ['לביא 3 – 4 שעות פיתוח', '3 – 4 שעות', '4 שעות'], ['לביא בין 3 ל-4 שעות', '3 ל-4 שעות', '4 שעות'], ['לביא 3 עד 4 שעות', '3 עד 4 שעות', '4 שעות'],
  ['לביא 3 או 4 שעות', '3 או 4 שעות', '4 שעות'], ['לביא שלוש-ארבע שעות', 'שלוש-ארבע שעות', '4 שעות'], ['לביא שעתיים-שלוש', 'שעתיים-שלוש', '3 שעות'], ['לביא שעתיים שלוש', 'שעתיים שלוש', '3 שעות'],
  ['לביא שעה או שעתיים', 'שעה או שעתיים', '2 שעות'], ['לביא 10-15 דקות', '10-15 דקות', '15 דקות'], ['לביא 1.5-2 שעות', '1.5-2 שעות', '2 שעות'], ['לביא ב-3 - 4 שעות', '3 - 4 שעות', '4 שעות'],
  ['לביא כל יומיים מה-13 בין 3 ל-6 שעות', '3 ל-6 שעות', '6 שעות'], ['לביא 20-24.12 8-9 שעות ביום', '8-9 שעות', '9 שעות'], ['לביא 9-12, Acme 3-4 שעות', '3-4 שעות', '4 שעות'],
  ['Acme yesterday 3-4 hours', '3-4 hours', '4 hours'], ['Acme 2-3h support', '2-3h', '3 h'], ['Acme between 3 and 4 hours', '3 and 4 hours', '4 hours'], ['Acme two to three hours', 'two to three hours', '3 hours'],
  ['Acme 5-10 min', '5-10 min', '10 min'], ['Acme an hour or two', 'an hour or two', '2 hours'], ['Acme sprint 3 - 4 hours', '3 - 4 hours', '4 hours'], ['Acme 9-12 estimate of 3-4 hours', '3-4 hours', '4 hours'],
  ['לביא מ-3 ל-4 שעות', '3 ל-4 שעות', '4 שעות'], ['Acme 7-9 hours', '7-9 hours', '9 hours'], ['Acme 8-10 hours', '8-10 hours', '10 hours'], ['לביא 7-8 שעות', '7-8 שעות', '8 שעות']
]) test(`"${text}" asks for one length`, async () => {
  const typed = (words: string) => (/[א-ת]/.test(words) ? `"\u2067${words}\u2069"` : `"${words}"`), r = await read(text) as { kind: string; error?: string }
  expect(r).toMatchObject({ kind: 'error', error: `${typed(said)} is not one length. Write one, for example ${typed(one)}, or the times, for example "9-13". If it belongs to the comment, write it after ${typed(/[א-ת]/.test(text) ? 'הערה:' : 'note:')}.` })
})
for (const [text, hours, comment] of [
  ['Acme 9-12 hours', '09:00-12:00', 'שוטף'], ['Acme 9-17 hours', '09:00-17:00', 'שוטף'], ['לביא 9-17 שעות', '09:00-17:00', 'שוטף'], ['Acme hours 9-12', '09:00-12:00', 'שוטף'], ['לביא שעות 3-4', '15:00-16:00', 'שוטף'],
  ['לביא 9-12 שעות נוספות', '09:00-12:00', 'שעות נוספות'], ['Acme 9-12 hours report', '09:00-12:00', 'hours report'], ['Acme 9-12 note: 3-4 hours left', '09:00-12:00', '3-4 hours left'],
  ['לביא 9-12 הערה: עוד 3-4 שעות', '09:00-12:00', 'עוד 3-4 שעות'],
  // Nobody works "9 to 11 hours": these are the times, and so is every pair behind "from the hour".
  ['Acme 9-10 hours', '09:00-10:00', 'שוטף'], ['Acme 9-11 hours', '09:00-11:00', 'שוטף'], ['Acme from 9 until 11 hours', '09:00-11:00', 'שוטף'], ['Acme 11-12 hrs', '11:00-12:00', 'שוטף'], ['לביא 10-12 שעות', '10:00-12:00', 'שוטף'],
  ['לביא 10-12 שעות נוספות', '10:00-12:00', 'שעות נוספות'], ['לביא משעה 9 עד 11 שעות', '09:00-11:00', 'שוטף'], ['לביא משעה 7 עד 9 שעות', '07:00-09:00', 'שוטף'],
  // "to 12 hours" is no length behind the start of the same pair.
  ['Acme from 9 to 12h', '09:00-12:00', 'שוטף'], ['Acme 9-17h', '09:00-17:00', 'שוטף'], ['לביא מ-9 ל-12 שעות', '09:00-12:00', 'שוטף'], ['לביא 9 ל-12 שעות', '09:00-12:00', 'שוטף'], ['לביא מהשעה 9 ל-12 שעות', '09:00-12:00', 'שוטף']
]) test(`"${text}" has times`, async () => { expect((await rows(text)).map(r => [span(r), r.comment])).toEqual([[hours, comment]]) })
// "12 hours" beside the start of the same pair was a length of its own: five days of twelve hours.
for (const text of ['last week Acme between 9 and 12 hours each day', 'last week Acme between 9 and 12 hours', 'last week Acme from 9 to 12 hours', 'שבוע שעבר לביא בין 9 ל-12 שעות', 'שבוע שעבר לביא מ-9 ל-12 שעות כל יום', '13-17.12 Acme between 9 and 12 hours'])
  test(`"${text}" is three hours a day`, async () => { const list = await rows(text); expect([days(list), [...new Set(list.map(span))]]).toEqual([[13, 14, 15, 16, 17], ['09:00-12:00']]) })
test('the days of a range beside a length stay days', async () => {
  const long = (list?: Row[]) => list?.map(r => [r.date.slice(8), (r as { durationMinutes?: number }).durationMinutes])
  for (const text of ['Acme between Dec 13 and Dec 17 8 hours each day', 'Acme from 13 to 17 December 8 hours each day', 'לביא בין 13.12 ל-17.12 8 שעות כל יום']) expect(long((await read(text)).rows), text).toEqual(['13', '14', '15', '16', '17'].map(d => [d, 480]))
  expect(long((await read('Acme Dec 9 to 12 hours')).rows)).toEqual([['09', 720]])
})
for (const text of ['Acme Dec 3 - 4 hours', 'Acme 3 Dec - 4 hours', 'Acme on the 3rd - 4 hours', 'לביא 3.12 - 4 שעות', 'לביא 3/12 - 4 שעות', 'לביא ה-3 - 4 שעות'])
  test(`"${text}" is a day and a length`, async () => {
    expect((await rows(text)).map(r => [r.date, (r as { durationMinutes?: number }).durationMinutes, r.comment])).toEqual([['2026-12-03', 240, 'שוטף']])
  })

for (const text of ['לביא 9-17 בכל יום חול מה-13 עד ה-17', 'לביא 9-17 כל יום חול מ-13.12 עד 17.12', 'לביא 9-17 בימי חול מ-13.12 עד 17.12', 'לביא 9-17 כל ימי החול מ-13.12 עד 17.12', 'לביא בימי עבודה 13-17.12 9-17',
  'לביא 9-17 בכל ימי העבודה בין 13.12 ל-17.12', 'Acme 9-17 on workdays 13.12-17.12', 'Acme 9-17 all workdays Dec 13 - Dec 17', 'Acme 9-17 on weekdays from Dec 13 to Dec 17', 'Acme 9-17 all working days from 13.12 to 17.12'])
  test(`"${text}" says which days, and nothing about the work`, async () => {
    const list = await rows(text)
    expect(days(list)).toEqual([13, 14, 15, 16, 17])
    expect([...new Set(list.map(r => `${span(r)} ${r.comment}`))]).toEqual(['09:00-17:00 שוטף'])
  })
for (const [text, comment] of [['לביא 9-12 חישוב ימי עבודה', 'חישוב ימי עבודה'], ['Acme 13-14.12 9-12 workdays report', 'workdays report'], ['לביא 13-14.12 9-12 ימי עבודה של הצוות', 'ימי עבודה של הצוות']])
  test(`in "${text}" the workdays are the work`, async () => { expect([...new Set((await rows(text)).map(r => r.comment))]).toEqual([comment]) })
for (const [text, wanted, comment] of [
  ['Acme 13-14.12 9-12 note: daily', [13, 14], 'daily'], ['Acme 13-14.12 9-12 note: a call every day', [13, 14], 'a call every day'], ['לביא 13-14.12 9-12 הערה: שיחה כל יום', [13, 14], 'שיחה כל יום'],
  ['Acme every day 13.12-14.12 9-12 note: all weekdays', [13, 14], 'all weekdays'], ['Acme 9-12 note: a call every day', [24], 'a call every day'], ['לביא 9-12 הערה: דוח של כל שבוע', [24], 'דוח של כל שבוע']
] as [string, number[], string][]) test(`"${text}" keeps every word behind the mark, and none of them says which days`, async () => {
  const list = await rows(text)
  expect([days(list), [...new Set(list.map(r => `${span(r)} ${r.comment}`))]]).toEqual([wanted, ['09:00-12:00 ' + comment]])
})
