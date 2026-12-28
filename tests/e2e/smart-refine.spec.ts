import { expect, test } from '@playwright/test'
import type { Route } from '../../src/smartLog'
import type { PlanRow } from '../../src/smartPlan'
import { plainChange } from '../../src/smartRefine'

// Plain corrections of what is on screen, read without the model. Today is Thursday 24 December 2026.
const today = '2026-12-24'
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme', 'Website', 'Design'), route(102, 'נויה', 'אתר', 'פיתוח'), route(103, 'Orchid Labs', 'Prototype', 'Review'), route(104, 'נויה', 'אתר', 'בדיקות'), route(105, 'מרגנית', 'פורטל', 'פיתוח')]
const row = (date: string, from: string, to: string, routeId = 'r101', comment = 'slides'): PlanRow => ({ date, from, to, comment, routeId, defaultHours: false })
const say = (got: ReturnType<typeof plainChange>) => !got ? got : Array.isArray(got)
  ? got.map(r => [r.date.slice(8), r.from ? r.from + '-' + r.to : r.durationMinutes + 'm', r.routeId || r.customerName, r.comment].join(' ')) : got.question
const one = (text: string, base = row('2026-12-23', '09:00', '11:00', 'r102')) => say(plainChange(text, [base], today, routes))

const FIXES: [string, string][] = [
  ['add 30 minutes', '23 09:00-11:30 r102 slides'], ['תוסיף חצי שעה', '23 09:00-11:30 r102 slides'], ['להאריך בשעה', '23 09:00-12:00 r102 slides'], ['פחות שעה', '23 09:00-10:00 r102 slides'],
  ['finish at 13:00', '23 09:00-13:00 r102 slides'], ['לסיים ב-13:00', '23 09:00-13:00 r102 slides'], ['start at 8:30', '23 08:30-11:00 r102 slides'], ['move it an hour later', '23 10:00-12:00 r102 slides'],
  ['תשנה למרגנית', '23 09:00-11:00 r105 slides'], ['לא נויה, מרגנית', '23 09:00-11:00 r105 slides'], ['רוצה שתעביר את זה למרגנית', '23 09:00-11:00 r105 slides'], ['move to Orchid Labs', '23 09:00-11:00 r103 slides'],
  ['בדיקות במקום פיתוח', '23 09:00-11:00 r104 slides'], ['מרגנית 10-12', '23 10:00-12:00 r105 slides'],
  ['לא אתמול, שלשום', '22 09:00-11:00 r102 slides'], ['20/12', '20 09:00-11:00 r102 slides'], ['change the date to 20/12/2026', '20 09:00-11:00 r102 slides'], ['ביום שלישי', '22 09:00-11:00 r102 slides'],
  ['שלשום 10-12, הערה: אפיון ובדיקות', '22 10:00-12:00 r102 אפיון ובדיקות'], ['add 30 minutes, move to Acme', '23 09:00-11:30 r101 slides']
]
for (const [text, want] of FIXES) test(`"${text}" corrects the one report on screen`, () => { expect(one(text)).toEqual([want]) })
test('"same for today" adds the same report on another day', () => {
  expect(one('same for today')).toEqual(['23 09:00-11:00 r102 slides', '24 09:00-11:00 r102 slides'])
  expect(one('גם היום')).toEqual(['23 09:00-11:00 r102 slides', '24 09:00-11:00 r102 slides'])
})
test('a customer with several tasks leaves the task open', () => {
  expect(plainChange('move to נויה', [row('2026-12-23', '09:00', '11:00')], today, routes)).toMatchObject([{ routeId: '', customerName: 'נויה', candidateIds: ['r102', 'r104'] }])
})
test('a report without a start keeps its length, or gets a start or an end', () => {
  const loose = { ...row('2026-12-24', '', ''), durationMinutes: 180 }
  expect([one('add 30 minutes', loose), one('start at 10', loose), one('finish at 15:00', loose), one('move to Orchid Labs', loose)])
    .toEqual([['24 210m r101 slides'], ['24 10:00-13:00 r101 slides'], ['24 12:00-15:00 r101 slides'], ['24 180m r103 slides']])
})
// New reports, sums, free words and wrong names are for the full reader, which asks when it has to.
for (const text of ['add Acme 13-15', 'תוסיף שעה למרגנית', 'remove', 'code review', '10-12 code review', 'split it 50/50 with Acme', 'לא מרגנית, Acme', 'move to Nowhere', '10-12 and 13-14', 'לא'])
  test(`"${text}" is left to the full reader`, () => { expect(one(text)).toBeNull() })

const week = ['20', '21', '22', '23', '24'].map(day => row('2026-12-' + day, '09:00', '17:00'))
const list = (text: string, base = week) => { const got = say(plainChange(text, base, today, routes)); return Array.isArray(got) ? got.map(line => line.replace(' 09:00-17:00 r101 slides', '')) : got }
const LISTS: [string, string[]][] = [
  ['רק עד יום רביעי', ['20', '21', '22', '23']], ['only from 22/12', ['22', '23', '24']], ['only Tuesday', ['22']], ['רק ימים א-ג', ['20', '21', '22']], ['רק ראשון ושני', ['20', '21']],
  ['ביום שלישי מרגנית', ['20', '21', '22 09:00-17:00 r105 slides', '23', '24']], ['22/12 start at 10', ['20', '21', '22 10:00-17:00 r101 slides', '23', '24']],
  ['add 30 minutes 2026-12-21', ['20', '21 09:00-17:30 r101 slides', '22', '23', '24']],
  ['add 30 minutes (each day)', ['20', '21', '22', '23', '24'].map(d => d + ' 09:00-17:30 r101 slides')], ['הכל למרגנית', ['20', '21', '22', '23', '24'].map(d => d + ' 09:00-17:00 r105 slides')],
  ['לסיים ב-15:00', ['20', '21', '22', '23', '24'].map(d => d + ' 09:00-15:00 r101 slides')]
]
for (const [text, want] of LISTS) test(`"${text}" corrects a list`, () => { expect(list(text)).toEqual(want) })
test('a list is never changed as a whole without a word about it', () => {
  expect(list('add 30 minutes')).toBe('Which day should change?')
  for (const text of ['9-15', '8 hours', 'מרגנית', 'only Orchid Labs', 'skip Tuesday']) expect(list(text), text).toBeNull()
  const two = [row('2026-12-23', '09:00', '12:00'), row('2026-12-23', '13:00', '17:00', 'r103')]
  expect(list('add 30 minutes', two)).toBe('Which customer should change?')
  expect(list('add 30 minutes (Acme)', two)).toEqual(['23 09:00-12:30 r101 slides', '23 13:00-17:00 r103 slides'])
  expect(list('Orchid Labs add 30 minutes', two)).toEqual(['23 09:00-12:00 r101 slides', '23 13:00-17:30 r103 slides'])
  expect(list('move to מרגנית', two)).toBeNull()
})
