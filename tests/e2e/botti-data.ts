import type { MonthEntries } from '../../src/monthLoader'
import type { InsightMonth, InsightRow } from '../../src/personalInsights'

// Six invented months of one consultant with a few customers, as the app reads them out of HRS. Every matter has a beginning, some days and an end.

export const TODAY = '2026-12-17'
type Matter = {
  customer: string; project: string; task: string; taskId: number; missionId?: string; issueKey?: string; category?: InsightRow['category']; meeting?: true
  /** The days, and what was written on each of them. */
  days: [date: string, hours: number, comment: string][]
}
const weekly = (from: string, to: string, hours: number, comment: string) => {
  const days: Matter['days'] = []
  for (let day = new Date(`${from}T12:00:00Z`); day.toISOString().slice(0, 10) <= to; day = new Date(day.getTime() + 7 * 86_400_000)) days.push([day.toISOString().slice(0, 10), hours, comment])
  return days
}
export const MATTERS: Matter[] = [
  { customer: 'Acme', project: 'Web shop', task: 'Payments screen', taskId: 11, missionId: 'm-pay', issueKey: 'NW-42', days: [
    ['2026-10-12', 3, 'אפיון מסך תשלומים'], ['2026-10-13', 4.5, 'המשך אפיון התשלומים'], ['2026-10-19', 6, 'פיתוח מסך התשלומים'], ['2026-10-20', 7, 'פיתוח מסך התשלומים'], ['2026-10-26', 5, 'NW-42 login error בתשלומים'],
    ['2026-11-02', 4, 'תיקונים במסך התשלומים'], ['2026-11-16', 3, 'בדיקות של מסך התשלומים'], ['2026-12-01', 5, 'NW-42 deployed'], ['2026-12-08', 2, 'הדרכה על התשלומים']] },
  { customer: 'Acme', project: 'Web shop', task: 'Payments screen', taskId: 11, missionId: 'm-refund', issueKey: 'NW-57', days: [
    ['2026-12-02', 4, 'אפיון זיכויים במסך התשלומים'], ['2026-12-03', 6.5, 'פיתוח זיכויים'], ['2026-12-09', 6, 'המשך זיכויים'], ['2026-12-15', 5, 'בדיקות זיכויים'], ['2026-12-16', 3.5, 'המשך']] },
  { customer: 'גלים', project: 'ממשקים', task: 'ממשק הזמנות', taskId: 21, missionId: 'm-orders', days: [
    ['2026-09-07', 6, 'בניית ממשק הזמנות'], ['2026-09-08', 8, 'המשך מאתמול'], ['2026-09-14', 7, 'בדיקות ממשק הזמנות'], ['2026-11-09', 5, 'תקלה בממשק ההזמנות'], ['2026-11-10', 4, 'המשך'], ['2026-12-10', 5.5, 'הרחבת ממשק הזמנות לספקים'], ['2026-12-14', 6, 'ממשק ספקים']] },
  { customer: 'Contoso', project: 'Reports', task: 'Sales dashboard', taskId: 31, missionId: 'm-dash', issueKey: 'CT-9', days: [
    ['2026-07-06', 7, 'Sales dashboard kickoff'], ['2026-07-07', 8, 'Data model for the sales dashboard'], ['2026-07-13', 6, 'Sales dashboard, first version'], ['2026-08-03', 8, 'Sales dashboard filters'], ['2026-08-04', 6, 'cont.'], ['2026-08-17', 7, 'Dashboard review with finance'],
    ['2026-10-05', 5, 'Sales dashboard slow query'], ['2026-10-06', 6, 'Sales dashboard slow query, new index'], ['2026-11-23', 7, 'Regional view for the sales dashboard'], ['2026-11-24', 8, 'Regional view'], ['2026-12-07', 6, 'Regional view, fixes after review']] },
  { customer: 'Contoso', project: 'Reports', task: 'Meetings', taskId: 32, meeting: true, days: weekly('2026-07-05', '2026-12-13', 1, 'Weekly status') },
  { customer: 'Globex', project: 'Cloud move', task: 'Migration', taskId: 41, missionId: 'm-move', days: [
    ['2026-07-20', 8, 'Migration plan'], ['2026-07-21', 8, 'Migration plan'], ['2026-08-10', 9, 'Migration step 1, storage'], ['2026-08-11', 8, 'Migration step 1, storage'], ['2026-08-24', 8.5, 'Migration step 2, database'], ['2026-08-25', 9, 'Migration step 2, database'],
    ['2026-09-15', 8, 'Checks after the migration'], ['2026-09-29', 7, 'Checks after the migration'], ['2026-11-11', 6, 'Costs after the migration'], ['2026-12-06', 7.5, 'Backup of the moved database']] },
  { customer: 'Northwind', project: 'Support', task: 'Support', taskId: 51, days: [
    ['2026-07-14', 2, 'שוטף'], ['2026-08-18', 3, 'שוטף'], ['2026-09-09', 2, 'תקלה בייצוא לאקסל'], ['2026-10-07', 1.5, 'שוטף'], ['2026-11-17', 2.5, 'Export to Excel fails for large files'], ['2026-12-02', 2, 'Export fixed'], ['2026-12-10', 1.5, 'שוטף']] },
  { customer: 'Orchid', project: 'Training', task: 'Course', taskId: 61, days: [['2026-10-21', 8, 'Course for new analysts'], ['2026-12-13', 6, 'Course for new analysts, day 2']] },
  { customer: 'Office', project: 'Internal', task: 'Internal', taskId: 71, category: 'internal', days: [...weekly('2026-07-09', '2026-12-10', 1.5, 'Team meeting'), ['2026-09-01', 6, 'Interviews'], ['2026-12-17', 3, 'Planning of next year']] }
]
/** Days without anything written down get the rest from these, so that a month looks like a month. */
const FILL: Omit<Matter, 'days'>[] = [
  { customer: 'Acme', project: 'Web shop', task: 'Web shop', taskId: 12 }, { customer: 'Globex', project: 'Cloud move', task: 'Migration', taskId: 41, missionId: 'm-move' },
  { customer: 'Contoso', project: 'Reports', task: 'Sales dashboard', taskId: 31, missionId: 'm-dash' }, { customer: 'גלים', project: 'ממשקים', task: 'ממשק הזמנות', taskId: 21, missionId: 'm-orders' }
]
const NOTES = [['Product page', 'Search in the shop', 'עמוד מוצר', 'Shop, checkout texts'], ['Network rules', 'Migration, access rights', 'Monitoring'], ['Dashboard colours', 'New columns for finance', 'Export of the dashboard'], ['מיפוי שדות', 'תיעוד ממשק', 'שיפור ביצועים']]

const LONG = [9, 8.5, 9, 10.5, 9, 7.5, 9.5, 9, 6, 9, 11]
const HOLIDAYS = ['2026-09-13', '2026-09-21', '2026-09-27', '2026-10-04']
const LEFT_OUT = ['2026-08-31', '2026-10-28', '2026-12-09', '2026-12-15']
export function monthOf(month: string, today = TODAY): InsightMonth {
  const days: InsightMonth['days'] = [], rows: InsightRow[] = [], count = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()
  for (let i = 1; i <= count; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`, weekday = new Date(`${date}T12:00:00Z`).getUTCDay(), isHoliday = HOLIDAYS.includes(date)
    const work = weekday < 5 && !isHoliday
    days.push({ date, minWorkLog: work ? 9 : 0, isHoliday })
    if (date > today) continue
    const own = MATTERS.flatMap(({ days, category = 'client', meeting = false, ...matter }) => days.filter(([day]) => day === date).map(([, hours, comment]): InsightRow => ({ ...matter, date, category, meeting: !!meeting, minutes: hours * 60, comment })))
    rows.push(...own)
    const left = LONG[(i * 5 + Number(month.slice(5))) % LONG.length] * 60 - own.reduce((sum, { minutes }) => sum + minutes, 0), at = i + Number(month.slice(5)) * 3, k = Math.floor(at / 3) % FILL.length
    if (work && left > 0 && !LEFT_OUT.includes(date)) rows.push({ ...FILL[k], date, category: 'client', meeting: false, minutes: left, comment: NOTES[k][at % NOTES[k].length] })
  }
  return { month, days, holidays: HOLIDAYS.filter(date => date.startsWith(month)), holidaysKnown: true, rows, reported: [...new Set(rows.map(row => row.date))], calendar: true }
}
export const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
export const entriesOf = (today = TODAY): MonthEntries =>
  Object.fromEntries(MONTHS.map(month => [month, { state: 'ready' as const, data: monthOf(month, today), seen: null, made: null, at: 0 }]))
export const rows = (today = TODAY) => MONTHS.flatMap(month => monthOf(month, today).rows)
