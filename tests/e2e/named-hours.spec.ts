import { expect, test } from '@playwright/test'
import { writeFacts } from '../../src/ai/facts'
import { rowsOf } from '../../src/ai/rows'
import type { Route } from '../../src/smartLog'

// Every way to name an hour, with every kind of work around it. What was named stays, and what an engine chose alone is inside of the day.
const route = (taskId: number, customerName: string, name: string): Route => ({ id: `r${taskId}`, taskId, taskValue: String(taskId), name, projectName: 'Portal', customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme', 'Support'), route(102, 'Northwind Systems', 'Core'), route(103, 'גלים', 'בדיקות'), route(104, 'בנק אורנים', 'דוחות')]
const facts = writeFacts({ ctx: { today: '2026-12-24', selected: '2026-12-24', meetings: [], toReport: () => [] }, time: '14:05', routes, nicknames: [], draft: [], months: { '2026-12': [] } })
const NAMES = [['Acme', 't1'], ['northwind systems', 't2'], ['גלים', 't3'], ['אורנים', 't4']], DAYS = ['', 'on Dec 23 ', 'אתמול ']
const WORK = ['', ', meeting with Dana', ', פגישה עם דנה', ', fixed 4 tickets', ', sprint 18', ', Postgres 17 upgrade', ', reviewed 20 rows', ', גרסה 20', ', 17 קבצים', ', migration to v20', ', status call', ', due to the outage', ' (support)', ', הדרכה ל-20 איש', ', הדרכה ל-17 משתתפים',
  ', training for 20 participants', ', דוחות חודשיים', ', continued the migration', ', המשכתי את ההגירה', ', in 5 branches', ', ב-5 סניפים', ', moved the data', ', changed the schema', ', העברתי נתונים', ', PR 18', ', budget 1800', ', $18', ', 18 ש"ח']
const EVENING = ['{N} from 17 for 3 hours', '{N} at 5pm, 3 hours', '{N} 17-20', '{N} 5-8pm', '{N} 3 hours until 20:00', '3 hours {N} starting at 17', '{N} started at 5 for 3 hours', '{N} 3 hours in the evening', '{N} 3 hours tonight', '{N} finished at 8pm, 3 hours', '{N} 3 hours till 8', "{N} 5 o'clock, 3 hours",
  '{N} after work 3 hours', '{N} between 17 and 20', '{N} from five to eight', 'at 5 {N} 3 hours', 'from 17 {N} 3 hours', '{N} worked late 3 hours', 'started 5 {N} finished 8', '{N} 1700-2000', '{N} 3 hours from 5 in the afternoon', '{N} מ-17 3 שעות', '{N} מ-5 עד 8', '{N} 3 שעות בערב', '{N} 3 שעות עד 8',
  'התחלתי ב-17 {N} 3 שעות', '{N} סיימתי ב-20, 3 שעות', '{N} החל מ-17:00, 3 שעות', '{N} בשעה 5 אחר הצהריים 3 שעות', '{N} 3 שעות בלילה', '{N} בין 17 ל-20', '{N} מחמש עד שמונה', 'ב-5 {N} 3 שעות', 'מ-17 {N} 3 שעות', 'התחלתי 5 {N} סיימתי 8', '{N} 3 שעות מהשעה 17', '{N} 5 בערב 3 שעות', '{N} עד השעה 20:00 3 שעות']
const EARLY = ['{N} from 6am 3 hours', '{N} at 6 in the morning, 3 hours', '{N} 6-9', '{N} early morning 3 hours', '{N} before work 3 hours', '{N} 3 hours until 9', '{N} from 6 to 9', 'started 6 {N} finished 9', '{N} מ-6 בבוקר 3 שעות', '{N} מוקדם בבוקר 3 שעות', '{N} עד 9 3 שעות', '{N} ב-6 3 שעות', '{N} משש עד תשע', '{N} לפנות בוקר 3 שעות']
const OPEN = ['{N} 3 hours', '3 hours of {N}', '3h {N}', '{N} three hours', '{N} 3 שעות', 'עבדתי 3 שעות על {N}', '{N} שלוש שעות', 'log 3 hours for {N}', '{N} 180 minutes', '{N} 3 hours in the afternoon', '{N} 3 שעות אחר הצהריים', '{N} 3 hours in the morning', '{N} 3 שעות בבוקר']
const MORE = [', late payments', ', evening batch', ', night job failed', ', אשלים פרטים מאוחר יותר', ', planning next sprint', ', end of day report', ', build 18', ', release 18.2', ', room 1800', ', 18 tickets', ', 18 תקלות', ', ABC-18', ', section 18', ', nightly build', ', early access program', ', גיבוי לילה', ', bug #18', ', גיל 18', ', 18%', ', the 6am job failed', ', 1800 rows']
const made = (said: string, task: string, at: string) => {
  const [from, to] = at.split('-'), [row] = rowsOf({ kind: 'report', text: '', choices: [], table: 0, look: [], edits: [], rows: [{ date: '2026-12-23', from, to, minutes: 0, task, customer: '', comment: 'work', meeting: '', said, guessed: [] }] }, facts, said)
  return row.from ? `${row.from}-${row.to}` : row.durationMinutes
}
const every = (work: string[], phrases: string[], look: (said: string, task: string) => void) => {
  for (const [name, task] of NAMES) for (const day of DAYS) for (const words of work) for (const phrase of phrases) look(day + phrase.replace('{N}', name) + words, task)
}

test('an hour that was named stays, whatever the work is called', () => {
  const lost: string[] = []
  every(WORK, EVENING, (said, task) => { if (made(said, task, '17:00-20:00') !== '17:00-20:00') lost.push(said) })
  every(WORK, EARLY, (said, task) => { if (made(said, task, '06:00-09:00') !== '06:00-09:00') lost.push(said) })
  expect(lost).toEqual([])
})

test('hours that nobody named are between nine and six, whatever the work is called', () => {
  const late: string[] = []
  every([...WORK, ...MORE], OPEN, (said, task) => {
    for (const at of ['18:00-21:00', '17:00-20:00', '16:40-19:40', '20:00-23:00', '06:00-09:00']) {
      const got = made(said, task, at)
      if (got !== 180 && got !== (/morning$|בבוקר$|morning[,\s(]|בבוקר[,\s(]/.test(said) ? '09:00-12:00' : '15:00-18:00')) late.push(`${said} · ${at} · ${got}`)
    }
  })
  expect(late).toEqual([])
})

/** The words in front of a start and of an end, how exact it is, and the hour itself. */
const LEAD = {
  he: { start: ['מ-', 'ב-', 'החל מ-', 'משעה ', 'בשעה ', 'התחלתי ב-', 'התחלתי ', 'נכנסתי ב-', 'אחרי ', 'לקראת '], end: ['עד ', 'עד השעה ', 'סיימתי ב-', 'סיימתי ', 'יצאתי ב-', 'הסתיים ב-', 'נשארתי עד ', 'עבדתי עד '] },
  en: { start: ['from ', 'at ', 'since ', 'starting at ', 'started at ', 'started ', 'began at ', 'arrived at ', 'start: ', 'start time ', 'scheduled for ', 'as of ', '@'], end: ['until ', 'till ', 'til ', 'to ', 'up to ', 'by ', 'finished at ', 'finished ', 'ended at ', 'stopped at ', 'left at ', 'end: ', 'end time ', 'stayed until '] }
}
const NEAR = { he: ['', 'בערך ', 'כמעט ', 'לערך ', 'סביבות ', 'אולי ', 'לפחות '], en: ['', 'about ', 'around ', 'almost ', 'nearly ', 'roughly ', 'approximately ', 'maybe ', 'at least ', 'just before ', 'just after ', 'some time after '] }
const HOURS = { late: { he: { start: ['5', '17', '17:00', 'חמש', '5 בערב'], end: ['8', '20', '20:00', 'שמונה', '8 בערב'] }, en: { start: ['5', '17', '17:00', '5pm', 'five', '5ish'], end: ['8', '20', '20:00', '8pm', 'eight', '8ish'] } },
  early: { he: { start: ['6', '06:00', 'שש', '6 בבוקר'], end: ['9', '09:00', 'תשע', '9 בבוקר'] }, en: { start: ['6', '06:00', '6am', 'six'], end: ['9', '09:00', '9am', 'nine'] } } }

test('an hour stays with every word in front of it', () => {
  const lost: string[] = []
  for (const [part, at] of [['late', '17:00-20:00'], ['early', '06:00-09:00']] as const) for (const [lang, name, task, length] of [['he', 'גלים', 't3', '3 שעות'], ['en', 'Acme', 't1', '3 hours']] as const) for (const side of ['start', 'end'] as const)
    for (const lead of LEAD[lang][side]) for (const near of NEAR[lang]) for (const hour of HOURS[part][lang][side]) {
      // "After almost five" and "by just after eight" are no words of anybody.
      if (/\b(?:before|after) $/.test(near) && /\b(?:by|after) $/.test(lead)) continue
      for (const said of [`${name} ${length} ${lead}${near}${hour}`, `${name} ${lead}${near}${hour}, ${length}`]) if (made(said, task, at) !== at) lost.push(`${said} · ${made(said, task, at)}`)
    }
  expect(lost).toEqual([])
})

test('of two reports in one text each has only its own hours', () => {
  const wrong: string[] = [], pair = (text: string, first: string, second: string, task: string) => {
    const rows = [[first, 't1', '17:00', '20:00'], [second, task, '20:00', '23:00']].map(([said, task, from, to]) => ({ date: '2026-12-23', from, to, minutes: 0, task, customer: '', comment: 'work', meeting: '', said, guessed: [] }))
    return rowsOf({ kind: 'report', text: '', choices: [], table: 0, look: [], edits: [], rows }, facts, text).map(row => row.from ? `${row.from}-${row.to}` : row.durationMinutes).join(' ')
  }
  for (const day of DAYS) for (const words of ['', ', meeting with Dana', ', דוחות חודשיים', ' (support)', ', 17 קבצים']) for (const phrase of EVENING.filter(phrase => /^\{N\}/.test(phrase) && !/tonight|לילה/.test(phrase))) for (const [other, task] of [['גלים 3 שעות', 't3'], ['3 hours of גלים', 't3'], ['northwind 3 hours', 't2'], ['אורנים 3 שעות', 't4']])
    for (const joint of [', ', '\n', ' and ', ' ו']) {
      if (joint === ' ו' && !/^[א-ת]/.test(other)) continue
      const own = day + phrase.replace('{N}', 'Acme') + words, text = own + joint + other
      for (const got of [pair(text, own, other, task), pair(text, text, text, task)]) if (got !== '180 17:00-20:00') wrong.push(`${text} · ${got}`)
    }
  expect(wrong).toEqual([])
})
