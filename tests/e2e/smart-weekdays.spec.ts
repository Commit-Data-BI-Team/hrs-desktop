import { expect, test } from '@playwright/test'
import { niceRange } from '../../src/niceDates'
import type { Route } from '../../src/smartLog'
import { writeWeekdays } from '../../src/smartWeekdays'

// Days by their name. Today is Thursday 24 December 2026; hours are reported afterwards, so a name is the last such day.
const TODAY = '2026-12-24'
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme', 'Website', 'Design'), route(102, 'נויה', 'אתר', 'פיתוח'), route(103, 'Orchid Labs', 'Prototype', 'Review')]
const read = (text: string, today = TODAY) => writeWeekdays(text, today, routes)
const text = (typed: string, today = TODAY) => { const got = read(typed, today); return 'text' in got ? got.text.replace(/\s+/g, ' ').trim() : got.question }

const DAYS: [string, string][] = [
  ['Sun–Thu Acme 9–17', '20/12/2026 - 24/12/2026 Acme 9–17'],
  ['ימים א-ה נויה 9-17', '20/12/2026 - 24/12/2026 נויה 9-17'],
  ['נויה ראשון עד חמישי 9-17', 'נויה 20/12/2026 - 24/12/2026 9-17'],
  ['Acme Sunday to Wednesday 9-17', 'Acme 20/12/2026 - 23/12/2026 9-17'],
  ['נויה א-ה 9-17', 'נויה 20/12/2026 - 24/12/2026 9-17'],
  ['ימים א-ה שבוע שעבר נויה 9-17', '13/12/2026 - 17/12/2026 נויה 9-17'],
  ['Sun-Thu last week Acme 9-17', '13/12/2026 - 17/12/2026 Acme 9-17'],
  ['חופשה מיום ראשון עד יום חמישי הבא', 'חופשה 27/12/2026 - 31/12/2026'],
  ['ימים א-ה נויה 9-17 הערה: הכנה ליום ראשון, סעיפים א-ד', '20/12/2026 - 24/12/2026 נויה 9-17 הערה: הכנה ליום ראשון, סעיפים א-ד'],
  ['ביום שלישי נויה 9-11', '22/12/2026 נויה 9-11'],
  ['נויה 9-11 ביום שלישי', 'נויה 9-11 22/12/2026'],
  ["יום ג' נויה 9-11", '22/12/2026 נויה 9-11'],
  ['Tuesday Acme 9-11, prep for the demo', '22/12/2026 Acme 9-11, prep for the demo'],
  ['log Tuesday Acme 9-11', 'log 22/12/2026 Acme 9-11'],
  ['שני נויה 9-11', '21/12/2026 נויה 9-11'],
  ['ביום שלישי שבוע שעבר נויה 9-11', '15/12/2026 נויה 9-11'],
  ['ראשון, שלישי וחמישי נויה 9-17', '20/12/2026, 22/12/2026, 24/12/2026 נויה 9-17'],
  ['Acme Mon and Wed 9-11 review', '21/12/2026, 23/12/2026 Acme 9-11 review'],
  ['Friday Acme 9-11', '18/12/2026 Acme 9-11'],
  ['תשנה את הדיווח של יום שלישי ל-9-11', 'תשנה את הדיווח של 22/12/2026 ל-9-11'],
  ["change Tuesday's report to 9-11", 'change 22/12/2026 report to 9-11']
]
for (const [typed, dated] of DAYS) test(`"${typed}" is read as dates`, () => { expect(text(typed)).toBe(dated) })

// A weekday can also be a word of the work, a number or a repeat: such a sentence stays exactly as it was typed.
const WORDS = [
  'נויה 9-11 הכנת שני דוחות', 'שני דוחות נויה 9-11', 'בשני פרויקטים של נויה 9-11', 'נויה 9-11 מפגש ראשון', 'נויה סעיפים א-ה 9-11', 'נויה 9-11 כתיבת סעיפים א-ג',
  'נויה בחמישי לחודש 9-11', 'Acme 9-11 sat with Dana', 'Acme 9-11 monday board setup', 'Acme yesterday 9-11 prep for Sunday', 'Tuesday Acme 9-11 prep for Sunday demo',
  'Acme every Tuesday 9-11', 'נויה כל יום שלישי 9-11', 'נויה 9-11 הערה: ביום שלישי דיברנו', 'Acme 9-11', 'נויה 9-11 ראשון לציון', 'תשנה את הדיווח של יום שלישי לנויה'
]
for (const typed of WORDS) test(`"${typed}" stays as typed`, () => { expect(read(typed)).toEqual({ text: typed }) })

test('a week that is not over yet is asked about, and both answers work', () => {
  const asked = read('Sun–Thu Acme 9–17', '2026-12-23')
  expect(asked).toEqual({ question: 'Which week do you mean?', choices: [
    { label: `This week, ${niceRange('2026-12-20', '2026-12-24')}`, answer: 'this week' }, { label: `Last week, ${niceRange('2026-12-13', '2026-12-17')}`, answer: 'last week' }] })
  expect(text('Sun–Thu Acme 9–17 this week', '2026-12-23')).toBe('20/12/2026 - 24/12/2026 Acme 9–17')
  expect(text('Sun–Thu Acme 9–17 last week', '2026-12-23')).toBe('13/12/2026 - 17/12/2026 Acme 9–17')
  expect(text('ימים א-ג נויה 9-17', '2026-12-23')).toBe('20/12/2026 - 22/12/2026 נויה 9-17')
})
test('every line has its own days', () => {
  expect(text('ביום ראשון נויה 9-11\nביום שני Acme 13-15')).toBe('20/12/2026 נויה 9-11 21/12/2026 Acme 13-15')
})
