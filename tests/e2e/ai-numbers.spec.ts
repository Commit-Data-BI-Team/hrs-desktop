import { expect, test } from '@playwright/test'
import { QUESTIONS, sourceOf } from '../ai/questions'
import type { Step, StepEdit, StepRow, Table, Turn } from '../../src/ai/contract'
import { lookUp } from '../../src/ai/look'
import { wrongNumbers } from '../../src/ai/numbers'

// Every number of an answer stands in a table or in the question. In figures or in words, in Hebrew and in English: what says the
// same passes, and what is only close does not.
const step = (more: Partial<Step>): Step => ({ kind: 'answer', text: '', choices: [], table: 0, look: [], rows: [], edits: [], ...more })
const table = (more: Partial<Table>): Table => ({ title: 'Hours', head: [], rows: [], total: [], notes: [], ...more })
const said = (text: string, tables: Table[], asked = '', turns: Turn[] = []) => wrongNumbers(step({ text }), { turns, tables }, asked)

const CUSTOMERS = table({
  title: 'Hours by customer, 1–27 Dec 2026', head: ['Customer', 'Hours', 'Share', 'Reports', 'Days'],
  rows: [['Orchid Bank', '37:30', '62%', '12', '5'], ['Globex', '22:15', '37%', '8', '4'], ['Acme Labs', '0:45', '1%', '1', '1']], total: ['Total', '60:30', '100%', '21', '7'], notes: ['9:00 more reported for later days.']
})
const REPORTS = table({
  title: 'Reports, 15–17 Dec 2026', head: ['Day', 'Time', 'Project', 'Task', 'Comment', 'Hours'],
  rows: [['Tue 15 Dec', '09:00–12:30', 'Globex', 'Sprint 14 planning', 'Fix for PROJ-120', '3:30'], ['Thu 17 Dec', '16:00–18:00', 'Globex', 'Support', '', '2:00'], ['Thu 17 Dec', '18:00–18:30', 'Globex', 'Support', '', '0:30']], total: ['3 reports', '', '', '', '', '6:00']
})
const VERSUS = table({
  title: 'Hours, 1–23 Dec 2026 and 1–30 Nov 2026', head: ['', '1–23 Dec 2026', '1–30 Nov 2026', 'Difference', 'Percent'],
  rows: [['Hours', '59:00', '81:15', '-22:15', '-27%'], ['Reports', '10', '9', '+1', '+11%'], ['Days', '11', '8', '+3', '+38%']], notes: ['1–23 Dec 2026 has 15 workdays, 1–30 Nov 2026 has 22.', 'At the same point, after 15 workdays (1–19 Nov 2026): 70:00.']
})
const EMPTY = table({ title: 'Reports, Tue 15 Dec 2026', head: ['Day', 'Hours'], notes: ['None.'] })

test('every question of the set has a true answer that passes and a false one that does not', async () => {
  for (const { ask, manager, without, queries, say, lie } of QUESTIONS) {
    const talk = { turns: [{ from: 'person' as const, text: ask }], tables: await lookUp(queries, sourceOf({ manager, without })) }
    expect(wrongNumbers(step({ text: say, table: 1 }), talk, ask), say).toBe('')
    expect(wrongNumbers(step({ text: lie, table: 1 }), talk, ask), lie).toMatch(/^Not in the tables: "/)
  }
})

test('the same length passes in every way to write it', () => {
  for (const text of [
    '37:30', '37:30 hours', '37:30 שעות', '37.5 hours', '37.5', '37.5h', '37 and a half hours', '37½ hours', 'thirty-seven and a half hours', 'thirty seven hours and a half', '37 שעות וחצי', '37 וחצי שעות', '37 וחצי', 'שלושים ושבע וחצי שעות', 'שלושים ושבע שעות וחצי',
    '37 שעות ו-30 דקות', '37 שעות ו30 דקות', '37 hours and 30 minutes', '37 hours, 30 minutes', '37h 30m', '37h30', '2250 minutes', '2,250 minutes', 'exactly 37.5 billable hours', '‏37:30‏ שעות', '**37:30**',
    '45 minutes', '45 דקות', 'ארבעים וחמש דקות', 'שלושת רבעי שעה', 'three quarters of an hour', '0.75 hours', '22 and a quarter hours', 'עשרים ושתיים שעות ורבע', '22 שעות ו-15 דקות', '22.25', 'שישים שעות וחצי', '60 and a half', '9 more hours for later days', 'עוד 9 שעות', 'תשע שעות'
  ]) expect(said(text, [CUSTOMERS]), text).toBe('')
  for (const text of [
    '38 hours', '37 hours', '37:45', '37.4 hours', '38', 'about 38 hours', 'almost 40 hours', 'כ-38 שעות', 'שלושים ושבע שעות', 'שלושים ושמונה וחצי שעות', '37 שעות ו-15 דקות', '37 hours and 15 minutes', '37h 15m', '2200 minutes', '7:30', '61 hours', 'ארבעים שעות', 'an hour', 'שעה', 'חצי שעה', 'half an hour',
    'שעתיים', '30 minutes', '0:30', '1,240 hours', 'מאה שעות', 'two hours', '5 hours', '12 hours', '-3 hours', '3 working hours', '21 שעות', 'half a day', 'חצי יום'
  ]) expect(said(text, [CUSTOMERS]), text).toMatch(/^Not in the tables: "/)
})

test('short lengths in words', () => {
  const each = (cell: string) => [table({ head: ['', 'Hours'], rows: [['Orchid Bank', cell]] })]
  for (const [cell, ...texts] of [
    ['1:00', 'an hour', 'one hour', '1 hour', 'שעה', 'שעה אחת', 'ושעה על גלובקס', '60 דקות'], ['2:00', 'two hours', 'שעתיים', 'שתי שעות', '2 שעות', 'כשעתיים'], ['1:30', 'an hour and a half', 'one and a half hours', 'שעה וחצי', '1.5 שעות', '90 דקות'], ['2:30', 'שעתיים וחצי', 'two and a half hours'],
    ['1:15', 'שעה ורבע', 'an hour and a quarter'], ['0:30', 'half an hour', 'חצי שעה', 'a half hour', '30 דקות'], ['0:15', 'רבע שעה', 'a quarter of an hour', '15 min'], ['1:45', 'שעה ושלושת רבעי', 'an hour and three quarters', 'שעה ו-45 דקות'], ['1:20', 'שעה ושליש', 'שעה ועשרים דקות', '1.33 hours'],
    ['4:30', 'half a day', 'חצי יום', 'ארבע וחצי שעות'], ['18:30', 'שמונה עשרה שעות וחצי', 'eighteen and a half hours'], ['12:00', 'שתים עשרה שעות', 'twelve hours'], ['112:30', 'מאה ושתים עשרה וחצי שעות', 'one hundred and twelve and a half hours', '112.5'], ['239:00', 'מאתיים שלושים ותשע שעות', 'two hundred and thirty-nine hours'],
    ['1240:00', '1,240 hours', 'אלף מאתיים ארבעים שעות', 'one thousand two hundred and forty hours'], ['300:00', 'שלוש מאות שעות', 'three hundred hours'], ['0:00', '0 hours', 'zero hours', 'אפס שעות', '0 שעות']
  ]) {
    for (const text of texts) expect(said(text, each(cell)), `${text} = ${cell}`).toBe('')
    for (const text of texts) expect(said(text, each('5:55')), `${text} is not 5:55`).not.toBe('')
  }
})

test('percents and parts', () => {
  for (const text of ['62%', '62 %', '62 percent', '62 אחוז', 'שישים ושניים אחוזים', '37% ו-1%', 'almost two thirds', 'about a third of it', 'כשליש', 'כמעט שני שליש', 'more than half', 'יותר מחצי', 'קצת יותר משליש', 'less than two thirds', 'just over a third', 'the whole 100%', 'less than 2 or 1%']) expect(said(text, [CUSTOMERS], text.includes('2 or') ? '2' : ''), text).toBe('')
  for (const text of ['61%', '63 percent', 'half of it', 'חצי מהזמן', 'a third of it', 'two thirds', 'שליש', 'about half', 'less than a quarter of it', 'פחות מרבע', 'more than two thirds', '37.5%', '12%', 'ten percent']) expect(said(text, [CUSTOMERS]), text).not.toBe('')
  for (const text of ['27% less', '22:15 less', '22 and a quarter hours less', 'ירידה של 27%', '3 days more', '11% more reports', 'after 15 workdays it was 70 hours', '22 workdays', 'November had 22']) expect(said(text, [VERSUS]), text).toBe('')
  for (const text of ['28% less', '22 hours less', '23 workdays', '3 reports more', '15 reports', '10 days']) expect(said(text, [VERSUS]), text).not.toBe('')
  // A half that is a time says nothing about the hours, in both languages. A half of a time that went somewhere does.
  for (const text of ['בחצי השנה האחרונה', 'במחצית השנייה של השנה', 'בחצי הראשון של החודש', 'בשליש הראשון של החודש', 'ברבע האחרון של השנה', 'במחצית החודש', 'בחצי השנה', 'לאורך חצי שנה', 'במחצית דצמבר', 'שנה וחצי', 'בשנה וחצי האחרונות', 'כחצי שנה',
    'Half a year', 'in the last half year', 'a half-year report', 'the last year and a half', 'half a month']) expect(said(text, [CUSTOMERS]), text).toBe('')
  for (const text of ['חצי השנה הלכה עליהם', 'מחצית החודש הלכה עליהם', 'יותר מחצי השבוע', 'כחצי החודש', 'חצי מהחודש', 'half the year went there', 'half of the month', 'a year of work, half of it there']) expect(said(text, [table({ title: 'Hours', head: ['Customer', 'Hours', 'Share'], rows: [['Acme', '10:00', '12%'], ['Globex', '73:20', '88%']] })]), text).not.toBe('')
  // A half or a quarter of something else is no number.
  for (const text of ['in the first half of December', 'last quarter of the year', 'the other half', 'the third one', 'the third week', 'החצי השני']) expect(said(text, [CUSTOMERS]), text).toBe('')
})

test('counts know what they count, and harmless words pass', () => {
  for (const text of [
    '12 reports', '12 דיווחים', 'שנים עשר דיווחים', 'twelve reports', 'on 5 days', 'בחמישה ימים', 'ב-5 ימים', '21 reports on 7 days', 'three customers', 'שלושה לקוחות', 'all three', 'the two biggest', 'שני הגדולים', 'שני הלקוחות האחרים', 'top 2', 'Three: Orchid Bank, Globex and Acme Labs', '8 of 21 reports',
    'one customer', 'only 1 customer', 'both', 'both of them', 'שניהם', 'לקוח אחד', 'אחת מהן', 'the first one', 'the second one', 'once', 'פעם אחת', 'ביום ראשון', 'ביום שני', 'ביום שלישי', 'בשני הקרוב', 'one of them', 'first and second', 'in the last two weeks', 'בשבועיים האחרונים', 'חודשיים', 'three months', 'nothing at all', 'everything', '', 'M', 'you were busy'
  ]) expect(said(text, [CUSTOMERS]), text).toBe('')
  for (const text of ['13 reports', '11 דיווחים', '6 days', 'בשישה ימים', '21 days', '12 days', '7 reports', '4 customers', 'ארבעה לקוחות', 'Four: Orchid Bank, Globex', 'the five biggest', 'יומיים', 'twenty reports', '2 reports', 'שני דיווחים', 'the 6 days']) expect(said(text, [CUSTOMERS]), text).not.toBe('')
  for (const text of ['two days', 'יומיים', 'three reports', 'two tasks', 'one project', 'Three things', 'שלוש פעמים', 'three times', '3 entries']) expect(said(text, [REPORTS]), text).toBe('')
  for (const text of ['three days', 'two projects', 'four reports', 'twice a day, 4 times']) expect(said(text, [REPORTS]), text).not.toBe('')
  // "and 12 more" is a part of the list as well.
  expect(said('15 customers', [{ ...CUSTOMERS, notes: ['and 12 more'] }])).toBe('')
})

test('days and times of the tables, and no other', () => {
  for (const text of [
    'on 15 December', 'Dec 15', 'December 15, 2026', '15.12', '15/12', '15.12.2026', '15/12/26', '2026-12-15', 'ב-15 בדצמבר', 'ב-15.12', 'ב-15 וב-17 בדצמבר', '15 and 17 December', 'on the 15th', 'on the 15th and 17th', 'December 15 and 17', 'ב-15 לחודש', 'ה-15', 'Tuesday the 15th', '15–17 בדצמבר', 'from 15 to 17 December',
    'in December 2026', 'דצמבר 2026', 'from 9:00 to 12:30', '09:00–12:30', '9:00-12:30', 'מ-9:00 עד 12:30', 'between 9 and 12:30', 'מתשע עד 12:30', 'at 9', 'at 4 pm', 'at 4 p.m.', 'at 16:00', 'בשעה 16:00', 'בארבע אחר הצהריים', 'from 4 to 6 in the afternoon', '6 בערב', 'at 6:30 pm', 'עד 18:30',
    'Sprint 14 planning took 3:30', 'the fix for PROJ-120', 'Sprint 14'
  ]) expect(said(text, [REPORTS]), text).toBe('')
  for (const text of [
    'on 16 December', 'on 14 December', '15 November', 'ב-15 בנובמבר', '15 December 2025', 'Dec 14', '14.12', '14/12', '2026-12-14', 'on the 14th', 'on the 15th and 16th', 'ב-14 בדצמבר', 'ב-15 וב-16 בדצמבר', '15 and 16 December', 'in December 2025', 'from 9:00 to 13:00', '09:00–12:00', 'at 10', 'at 5 pm', 'בחמש', 'עד 19:00',
    'Sprint 15 planning', 'PROJ-121', '14 days'
  ]) expect(said(text, [REPORTS]), text).not.toBe('')
  // The Hebrew dash is a dash and no vowel sign.
  for (const text of ['ב־15 בדצמבר', 'ב־15 ו־17 בדצמבר', 'ב־15 וב־17 בדצמבר', 'מ־9:00 עד 12:30', 'ב־3 דיווחים', '3:30 ב־15.12', 'בין ה־15 ל־17 בדצמבר']) expect(said(text, [REPORTS]), text).toBe('')
  for (const text of ['ב־16 בדצמבר', 'ב־15 ו־16 בדצמבר', 'מ־8:00 עד 12:30', 'ב־4 דיווחים']) expect(said(text, [REPORTS]), text).not.toBe('')
  // "In December 22 workdays" is a count and no day of December.
  expect(said('In November 22 workdays', [VERSUS])).toBe('')
  expect(said('In December 23 workdays', [VERSUS])).not.toBe('')
})

test('a zero is only said when it was looked up', () => {
  for (const text of ['0 hours', 'אפס שעות', '0 reports', '0:00']) expect(said(text, [EMPTY]), text).toBe('')
  const lost = table({ title: 'Hours, 1–31 Oct 2026', notes: ['October 2026 did not load and is not counted.'] })
  for (const text of ['0 hours', 'אפס שעות', '0 reports', '0:00']) expect(said(text, [lost]), text).not.toBe('')
})

test('the numbers of the question can be repeated, from every message of the person', () => {
  expect(said('Not 40 hours but 37:30', [CUSTOMERS], 'did I work 40 hours for Orchid?')).toBe('')
  expect(said('לא 40 שעות אלא 37:30', [CUSTOMERS], 'עבדתי 40 על אורכיד?')).toBe('')
  expect(said('On the 14th you reported nothing', [CUSTOMERS], 'what did I do on 14.12?')).toBe('')
  expect(said('ב-14 בדצמבר לא דיווחת כלום', [CUSTOMERS], 'מה עשיתי ב-14?')).toBe('')
  const turns: Turn[] = [{ from: 'person', text: 'I need 45 hours' }, { from: 'engine', text: '{"text":"You need 50 hours"}' }, { from: 'person', text: 'how far am I?' }]
  expect(said('37:30 of 45 hours', [CUSTOMERS], 'how far am I?', turns)).toBe('')
  expect(said('37:30 of 50 hours', [CUSTOMERS], 'how far am I?', turns)).toContain('"50 hours"')
  // A length in the question is no number of reports.
  expect(said('40 reports', [CUSTOMERS], 'did I work 40 hours for Orchid?')).not.toBe('')
})

test('what is wrong is named as it was said, and once', () => {
  expect(said('38 hours, then 38 hours again, and 13 reports on 6 days', [CUSTOMERS])).toBe('Not in the tables: "38 hours", "13 reports", "6 days". Write every number as it stands in a table, or look again.')
  expect(said('שלושים ושמונה שעות', [CUSTOMERS])).toContain('"שלושים ושמונה שעות"')
  expect(said('1 hour, 2 hours, 3 hours, 4 hours, 5 hours, 6 hours', [CUSTOMERS]).match(/hour/g)).toHaveLength(5)
})

test('a table that does not exist', () => {
  const talk = { turns: [], tables: [CUSTOMERS, REPORTS] }
  for (const number of [0, 1, 2]) expect(wrongNumbers(step({ text: 'Mostly Orchid Bank', table: number }), talk, '')).toBe('')
  expect(wrongNumbers(step({ text: 'Mostly Orchid Bank', table: 3 }), talk, '')).toBe('There is no table 3.')
  expect(wrongNumbers(step({ text: '38 hours', table: 3 }), talk, '')).toMatch(/^There is no table 3\. Not in the tables: "38 hours"/)
  expect(wrongNumbers(step({ text: 'Hello', table: 1 }), { turns: [], tables: [] }, '')).toBe('There is no table 1.')
})

// ---------- beside reports ----------
const row = (date: string, from: string, to: string, minutes = 0): StepRow => ({ date, from, to, minutes, task: 't1', customer: '', comment: '', meeting: '', said: '', guessed: [] })
const edit = (more: Partial<StepEdit>): StepEdit => ({ report: 'r1', remove: false, date: '', from: '', to: '', minutes: 0, task: '', comment: '', ...more })
test('beside reports the numbers of the reports count as well', () => {
  const rows = [row('2026-12-13', '09:00', '13:30'), row('2026-12-13', '13:30', '18:00'), row('2026-12-14', '', '', 540), row('2026-12-16', '09:00', '17:30')]
  const beside = (text: string, asked = '') => wrongNumbers(step({ kind: 'report', text, rows }), { turns: [], tables: [] }, asked)
  for (const text of ['', '4 reports, 26:30 in all', 'ארבעה דיווחים, 26 וחצי שעות', '9 hours on 13 December', 'three days', 'From the 13th to the 16th', 'חצי יום על כל אחד', '4.5 hours each', 'from 9:00 to 17:30', 'Filled the 13th, 14th and 16th']) expect(beside(text), text).toBe('')
  for (const text of ['5 reports', '27 hours in all', '8 hours on the 13th', 'on 17 December', 'four days', 'until 18:30']) expect(beside(text), text).toMatch(/^Not in the tables: ".*Correct it, or leave "text" empty\.$/)
  // A wrong year is found elsewhere. Here it only must not take long.
  const start = Date.now()
  for (let i = 0; i < 20; i++) wrongNumbers(step({ kind: 'report', text: '9 hours', rows: [row('0001-01-01', '09:00', '18:00'), row('9999-12-31', '09:00', '18:00')] }), { turns: [], tables: [] }, '')
  expect(Date.now() - start).toBeLessThan(1000)
  expect(wrongNumbers(step({ kind: 'edit', text: 'Now 10:00–12:00', edits: [edit({ from: '10:00', to: '12:00' })] }), { turns: [], tables: [] }, '')).toBe('')
  expect(wrongNumbers(step({ kind: 'edit', text: 'Now 3 hours', edits: [edit({ minutes: 120 })] }), { turns: [], tables: [] }, '')).toContain('"3 hours"')
  // The time of a meeting stands in the facts. It is no number of hours, and an answer takes its numbers from a table.
  const later = (text: string, kind: Step['kind'] = 'report') => wrongNumbers(step({ kind, text, rows: kind === 'report' ? rows : [] }), { turns: [], tables: [] }, '', ['16:00', '17:00'])
  expect(later('Planning at 16:00 is not over yet, so I left it out.')).toBe('')
  expect(later('Planning at 16:30 is not over yet, so I left it out.')).toContain('"16:30"')
  expect(later('You worked 16:00 hours.')).toContain('"16:00 hours"')
  expect(later('Planning is at 16:00.', 'answer')).toContain('"16:00"')
  // The number of a table means nothing beside reports. A question back can name any number, what stands before it cannot.
  expect(wrongNumbers(step({ kind: 'report', rows, table: 7 }), { turns: [], tables: [] }, '')).toBe('')
  expect(wrongNumbers(step({ kind: 'ask', text: 'Is it 4 or 5 hours?' }), { turns: [], tables: [] }, '')).toBe('')
  expect(wrongNumbers(step({ kind: 'ask', text: 'You reported 412:30 hours in December. Shall I look at November?' }), { turns: [], tables: [] }, 'how much did I work?')).toContain('"412:30')
})
