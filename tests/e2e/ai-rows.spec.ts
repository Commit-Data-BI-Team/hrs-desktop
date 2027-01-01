import { expect, test } from '@playwright/test'
import type { Step, StepEdit, StepRow, Table, Turn } from '../../src/ai/contract'
import { writeFacts } from '../../src/ai/facts'
import { editsOf, keepGuesses, rowsOf, wrongRows } from '../../src/ai/rows'
import { saidAbout } from '../../src/ai/hours'
import { heardIn, patient, recent, say } from '../../src/ai/say'
import { lookingText, problemText, REMOVES, toCheck } from '../../src/ai/words'
import { niceDate } from '../../src/niceDates'
import { exactForm, sameReports } from '../../src/reportEditRow'
import { checked, following, joinDays, keepMeetings, keepMoves, newBatch, restOf, review, startAt } from '../../src/smartBatch'
import type { Route } from '../../src/smartLog'
import { DEFAULT_WORK_NOTE } from '../../src/smartNote'
import type { ListRow } from '../../src/smartRequest'
import type { VReport } from '../../src/smartV2Types'

// From the answer of an engine to the rows of the preview: what is taken, what goes back to the engine, what the person has to look at.
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: `r-${taskId}`, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme Labs', 'Website', 'Design sync'), route(102, 'Acme Labs', 'Website', 'Support'), route(103, 'Northwind', 'Core', 'Triage'), route(104, 'גלים', 'הגירה', 'בדיקות')]
const report = (date: string, at: number, taskId: number, from: string, to: string, minutes: number, comment: string): VReport =>
  ({ date, at, taskId, from, to, durationMinutes: minutes, comment, routeId: `r-${taskId}`, defaultHours: false })
const draftRow = (date: string, from: string, to: string, routeId: string, comment: string, more: Partial<ListRow> = {}): ListRow => ({ date, from, to, routeId, comment, defaultHours: false, ...more })
const source = (draft: ListRow[] = []): Parameters<typeof writeFacts>[0] => ({
  ctx: { today: '2026-12-27', selected: '2026-12-27', meetings: [], toReport: month => month !== '2026-12' ? [] : [
    { date: '2026-12-27', from: '10:00', to: '10:30', subject: 'Weekly sync', customer: 'Northwind', logged: false, key: 'k1' }] },
  time: '14:05', routes, nicknames: [], draft, months: { '2026-12': [
    { date: '2026-12-21', target: 540, holiday: false, reports: [report('2026-12-21', 0, 101, '09:00', '13:30', 270, 'Prepared slides'), report('2026-12-21', 1, 104, '13:30', '15:30', 120, 'בדיקה')] },
    { date: '2026-12-22', target: 540, holiday: false, reports: [report('2026-12-22', 0, 103, '', '', 540, 'Tickets')] }] }
})
const know = (draft: ListRow[] = []) => writeFacts(source(draft))
const facts = know()
const row = (more: Partial<StepRow> = {}): StepRow => ({ date: '2026-12-20', from: '09:00', to: '12:00', minutes: 0, task: 't3', customer: '', comment: '', meeting: '', said: '', guessed: [], ...more })
const edit = (more: Partial<StepEdit> = {}): StepEdit => ({ report: 'r1', remove: false, date: '', from: '', to: '', minutes: 0, task: '', comment: '', ...more })
const step = (more: Partial<Step>): Step => ({ kind: 'report', text: '', choices: [], table: 0, look: [], rows: [], edits: [], ...more })
const wrong = (rows: Partial<StepRow>[], said: string, more: { kind?: Step['kind']; again?: boolean; on?: typeof facts } = {}) =>
  wrongRows(step({ kind: more.kind ?? 'report', rows: rows.map(row) }), more.on ?? facts, { said, again: !!more.again })
const made = (rows: Partial<StepRow>[], said: string, on = facts) => rowsOf(step({ rows: rows.map(row) }), on, said)

test('a clean report becomes the row of every other list', () => {
  const said = 'Northwind on Sunday 9-12, looked at the tickets'
  expect(wrong([{ said, comment: 'looked at the tickets' }], said)).toBe('')
  expect(made([{ said, comment: 'looked at the tickets' }], said)).toEqual([{ date: '2026-12-20', from: '09:00', to: '12:00', comment: 'looked at the tickets', routeId: 'r-103', defaultHours: false }])
  // Without words it has the comment of every report that has none.
  expect(made([{ said }], said)[0].comment).toBe(DEFAULT_WORK_NOTE)
})

test('days, times and numbers that do not exist go back to the engine in words', () => {
  const said = 'Northwind 9-12'
  expect(wrong([{ said, date: '2026-02-30' }], said)).toContain('Row 1: 2026-02-30 is no day to report on. Today is 2026-12-27.')
  expect(wrong([{ said, date: '2024-12-20' }], said)).toContain('2024-12-20 is no day')
  expect(wrong([{ said, date: '' }], said)).toContain('an empty date is no day')
  expect(wrong([{ said, from: '12:00', to: '09:00' }], said)).toContain('the times 12:00-09:00 with 0 minutes do not fit')
  expect(wrong([{ said, from: '', to: '' }], said)).toContain('it has no hours')
  expect(wrong([{ said, task: 't9' }], said)).toContain('t9 is no task of the facts')
  expect(wrong([{ said, task: 'm1' }], said)).toContain('m1 is no task of the facts')
  expect(wrong([{ said, meeting: 'm7' }], said)).toContain('m7 is no meeting of the facts')
  expect(wrong([{ said }, { said, from: '11:00', to: '13:00' }], said)).toContain('Row 2: 11:00-13:00 overlaps row 1 (09:00-12:00) on 2026-12-20')
  expect(wrong([{ said }, { said, from: '12:00', to: '13:00' }], said)).toBe('')
  // These are never let through, also not the second time.
  expect(wrong([{ said, task: 't9' }], said, { again: true })).toContain('t9')
})

test('a length without times is enough, and one time with a length gives the other', () => {
  const said = 'Northwind, three hours'
  expect(made([{ said, from: '', to: '', minutes: 180 }], said)[0]).toMatchObject({ from: '', to: '', durationMinutes: 180 })
  expect(made([{ said, from: '10:00', to: '', minutes: 180 }], said)[0]).toMatchObject({ from: '10:00', to: '13:00' })
  expect(made([{ said, from: '', to: '13:00', minutes: 180 }], said)[0]).toMatchObject({ from: '10:00', to: '13:00' })
  const late = 'Northwind from 20:00 until midnight'
  expect(made([{ said: late, from: '20:00', to: '24:00' }], late)[0]).toMatchObject({ from: '20:00', to: '23:59' })
  expect(wrong([{ said, from: '22:00', to: '', minutes: 180 }], said)).toContain('do not fit')
})

test('five hours that an engine puts at 18:59-23:59 are not a minute longer', () => {
  const said = 'Northwind 5 hours'
  expect(made([{ said, from: '18:59', to: '23:59' }], said)[0]).toMatchObject({ durationMinutes: 300 })
})

test('a report until midnight has its whole length, although HRS takes 23:59 for that', () => {
  const said = 'Northwind from 22 until midnight', until = (more: Partial<StepRow>, words = said) => { const [{ from, to, durationMinutes }] = made([{ said: words, ...more }], words); return from ? `${from}-${to}` : durationMinutes }
  // An engine writes it in one of these ways, and with a length alone it ends there as well.
  for (const more of [{ from: '22:00', to: '24:00' }, { from: '22:00', to: '23:59' }, { from: '22:00', to: '', minutes: 120 }, { from: '', to: '24:00', minutes: 120 }, { from: '', to: '23:59', minutes: 120 }]) {
    expect(until(more), JSON.stringify(more)).toBe('22:00-23:59')
    // Nobody named the evening, so only the length stays.
    expect(until(more, 'Northwind 2 hours'), JSON.stringify(more)).toBe(120)
  }
  expect(until({ from: '15:00', to: '24:00' }, 'Northwind 9 hours')).toBe(540)
  // The afternoon ends at six: it lies there with the same length.
  expect(until({ from: '17:00', to: '24:00' }, 'Northwind in the afternoon, 7 hours')).toBe('11:00-18:00')
  for (const more of [{ from: '22:00', to: '', minutes: 121 }, { from: '23:59', to: '24:00' }, { from: '', to: '01:00', minutes: 120 }]) expect(wrong([{ said, ...more }], said), JSON.stringify(more)).toContain('do not fit')
  // An edit of a report that has its times gives both of them to the form.
  const edited = (more: Partial<StepEdit>, words: string) => { const { from, to, minutes } = editsOf(step({ kind: 'edit', edits: [edit(more)] }), facts, words).requests[0].exact![0]; return `${from}-${to} ${minutes}` }
  for (const more of [{ from: '22:00', to: '24:00' }, { from: '22:00', minutes: 120 }, { to: '24:00', minutes: 120 }, { to: '23:59', minutes: 120 }]) {
    expect(edited(more, 'the Acme report of Monday was from 22 until midnight'), JSON.stringify(more)).toBe('22:00-23:59 0')
    expect(edited(more, 'the Acme report of Monday was 2 hours'), JSON.stringify(more)).toBe('- 120')
  }
  expect(edited({ to: '24:00' }, 'the Acme report of Monday was until midnight')).toBe('-23:59 0')
  // Of this one only the length is known. HRS keeps that, or it has times that came later, and then the form needs both of them.
  for (const more of [{ from: '22:00', to: '24:00' }, { from: '22:00', minutes: 120 }, { from: '22:00', to: '23:59' }]) expect(edited({ report: 'r3', ...more }, 'Northwind on Tuesday was from 22 until midnight, 2 hours'), JSON.stringify(more)).toBe('22:00-23:59 120')
})

test('the "and" inside of a length divides nothing: "in the evening an hour and a half of Acme"', () => {
  const both = (text: string, first: Partial<StepRow>, second: Partial<StepRow>, own: string, on = [text, own]) => on.map(said => made([{ from: '09:00', to: '12:00', ...first, said: said === text ? text : 'Northwind' }, { ...second, said }], text).filter(({ routeId }) => routeId !== 'r-103').map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes).pop())
  const north = { task: 't3' }, acme = { task: 't1' }, waves = { task: 't4' }
  for (const [length, to] of [['an hour and a half', '20:30'], ['two and a half hours', '21:30'], ['an hour and a quarter', '20:15'], ['2 hours and a half', '21:30'], ['an hour and half', '20:30'], ['an hour and 20 minutes', '20:20'], ['two hours', '21:00']])
    expect(both(`Northwind three hours and in the evening ${length} of Acme`, north, { ...acme, from: '19:00', to }, 'Acme'), length).toEqual([`19:00-${to}`, `19:00-${to}`])
  for (const [length, to] of [['שעה וחצי', '20:30'], ['שעתיים וחצי', '21:30'], ['שעה ורבע', '20:15'], ['3 וחצי שעות', '22:30'], ['שעה ושלושת רבעי', '20:45'], ['שעה ועשרים דקות', '20:20'], ['שעתיים', '21:00']])
    expect(both(`Northwind שלוש שעות ובערב ${length} של גלים`, north, { ...waves, from: '19:00', to }, 'גלים'), length).toEqual([`19:00-${to}`, `19:00-${to}`])
  // A second length is one of the next report, and the evening of the first one is not its own.
  for (const text of ['Northwind in the evening for an hour and half an hour of Acme', 'Northwind in the evening for an hour and a half hour of Acme', 'Northwind in the evening for an hour and 30 minutes of Acme', 'Northwind in the evening for an hour and a quarter of an hour of Acme'])
    expect(both(text, { ...north, from: '19:00', to: '20:00' }, { ...acme, from: '20:00', to: '20:30' }, 'Acme'), text).toEqual([30, 30])
  expect(both('Northwind בערב שעה וחצי שעה גלים', { ...north, from: '19:00', to: '20:00' }, { ...waves, from: '20:00', to: '20:30' }, 'גלים')).toEqual([30, 30])
})

test('midnight is the end of the day, also when it is written as 00:00, as HRS does', () => {
  const said = 'Northwind from 22 until midnight'
  for (const more of [{ from: '22:00', to: '00:00' }, { from: '', to: '00:00', minutes: 120 }, { from: '22:00', to: '00:00', minutes: 120 }]) {
    expect(wrong([{ said, ...more }], said), JSON.stringify(more)).toBe('')
    expect(made([{ said, ...more }], said)[0], JSON.stringify(more)).toMatchObject({ from: '22:00', to: '23:59' })
  }
  // The same change of a report that ends at midnight, as HRS writes it and as the app does.
  const { ctx, ...rest } = source(), changed = (end: string, words: string, more: Partial<StepEdit>) => {
    const on = writeFacts({ ...rest, ctx, months: { '2026-12': [{ date: '2026-12-21', target: 540, holiday: false, reports: [report('2026-12-21', 0, 101, '22:00', end, end === '00:00' ? 120 : 119, 'Release')] }] } })
    const { rows: [moved], requests } = editsOf(step({ kind: 'edit', edits: [edit(more)] }), on, words), { from, to, minutes } = requests[0]?.exact![0] ?? { ...moved, minutes: moved.durationMinutes ?? 0 }
    return from || to ? `${from}-${to}` : minutes
  }
  for (const end of ['00:00', '23:59']) {
    expect(changed(end, 'the Acme report of Monday was until midnight', { to: '00:00' }), end).toBe('-23:59')
    // It was in the evening before, so it stays there.
    expect(changed(end, 'the Acme report of Monday was 3 hours', { from: '21:00', to: '24:00' }), end).toBe('21:00-23:59')
    expect(changed(end, 'move the Acme report of Monday to Sunday', { date: '2026-12-20' }), end).toBe('22:00-23:59')
  }
  for (const end of ['00:00', '23:59']) {
    const on = writeFacts({ ...rest, ctx, months: { '2026-12': [{ date: '2026-12-21', target: 540, holiday: false, reports: [report('2026-12-21', 0, 101, '22:00', end, end === '00:00' ? 120 : 119, 'Release')] }] } })
    for (const words of ['Acme design on Tuesday like on Monday', 'Acme design on Tuesday, same as Monday']) expect(made([{ date: '2026-12-22', task: 't1', from: '22:00', to: '24:00', said: words }], words, on)[0], `${words}, ${end}`).toMatchObject({ from: '22:00', to: '23:59' })
  }
})

test('hours that nobody said are on a quarter of an hour between nine and six', () => {
  const times = (said: string, rows: string[], more: { on?: typeof facts; date?: string; kind?: Step['kind'] } = {}) => {
    const all = rows.map(at => row({ said, comment: '', ...(more.date ? { date: more.date } : {}), from: at.split('-')[0], to: at.split('-')[1] }))
    return rowsOf(step({ kind: more.kind ?? 'report', rows: all }), more.on ?? facts, said).map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  }
  // The app finds a free time for a report that has only a length.
  expect(times('Northwind 5 hours at random hours', ['17:42-22:42'])).toEqual([300])
  expect(times('Northwind 5 hours', ['08:00-13:00'])).toEqual([300])
  expect(times('all day Northwind', ['08:00-17:00'])).toEqual([540])
  expect(times('13.12-17.12 Northwind 4 hours a day', ['07:15-11:15'])).toEqual([240])
  expect(times('Search 7, prices 19, photos 5, random hours', ['18:42-23:42', '05:18-07:18'])).toEqual([300, 120])
  // These numbers are lengths or belong to the work.
  expect(times('Sprint 14 for Northwind, front end, 3 hours', ['18:20-21:20'])).toEqual([180])
  // What was said stays, however odd it is.
  for (const [said, at] of [['Northwind 8:47-12:13', '08:47-12:13'], ['נורת\'ווינד מ-7 עד 8 בבוקר', '07:00-08:00'], ['from six to eight in the evening Northwind', '18:00-20:00'], ['Northwind at half past eight, 4 hours', '08:30-12:30'],
    ['נורת\'ווינד משמונה וחצי עד חמש', '08:30-17:00'], ['נורת\'ווינד מ-10 עד 7', '10:00-19:00']]) expect(times(said, [at]), said).toEqual([at])
  // Between which hours it was, or in which part of the day: there, on the quarter of an hour, and still one behind the other.
  expect(times('tonight 2 hours Northwind, in the evening', ['20:10-22:10'])).toEqual(['20:00-22:00'])
  expect(times('in the evening Northwind and Acme', ['19:10-20:10', '20:10-21:10'])).toEqual(['19:00-20:00', '20:00-21:00'])
  expect(times('random hours between 10 and 16, 3 hours of Northwind', ['11:07-14:07'])).toEqual(['11:00-14:00'])
  expect(times('random hours after 19:00, 2 hours of Northwind', ['19:20-21:20'])).toEqual(['19:15-21:15'])
  expect(times('random hours between 10 and 16 for both', ['10:07-12:20', '12:20-15:00'])).toEqual(['10:00-12:13', '12:13-14:53'])
  // Halves of an odd day follow each other, and the rest follows the report that is there.
  expect(times('half a day Northwind, half a day Acme', ['09:00-13:12', '13:12-17:24'])).toEqual(['09:00-13:12', '13:12-17:24'])
  expect(times('the rest Northwind', ['15:30-18:00'], { date: '2026-12-21' })).toEqual(['15:30-18:00'])
  expect(times('2 more hours of Northwind', ['18:00-20:00'], { date: '2026-12-21' })).toEqual([120])
  expect(times('Northwind 12 hours', ['08:10-20:10'])).toEqual([720])
  // Nor on a day that is full, whoever its reports are for. The app finds a place inside the day (smart-slots.spec.ts).
  const full = { date: '2026-12-23', on: writeFacts({ ...source(), months: { '2026-12': [{ date: '2026-12-23', target: 540, holiday: false,
    reports: [report('2026-12-23', 0, 103, '09:00', '16:00', 420, 'x'), report('2026-12-23', 1, 104, '16:00', '19:00', 180, 'y')] }] } }) }
  for (const said of ['Northwind 3 hours', 'add 3 more hours of Northwind', 'נורת\'ווינד 3 שעות', 'תוסיף לי עוד 3 שעות נורת\'ווינד', 'random hours, Northwind 3 hours'])
    for (const at of ['16:00-19:00', '17:30-20:30', '19:00-22:00', '18:12-21:12']) expect(times(said, [at], full), said + ' ' + at).toEqual([180])
  // An order names no hour either.
  for (const said of ['Northwind 3 hours and then Acme an hour', 'נורת\'ווינד 3 שעות ואז אקמה שעה', 'then Northwind 3 hours, after that Acme an hour'])
    for (const at of [['16:00-19:00', '19:00-20:00'], ['19:00-22:00', '22:00-23:00']]) expect(times(said, at, full), said).toEqual([180, 60])
  // In the afternoon is before six. When there is no room, the app finds another place.
  for (const said of ['Northwind 3 hours in the afternoon', 'נורת\'ווינד 3 שעות אחר הצהריים']) {
    expect(times(said, ['16:10-19:10'])).toEqual(['15:00-18:00'])
    expect(times(said, ['16:10-19:10'], full)).toEqual([180])
    expect(times(said, ['14:00-17:00'])).toEqual(['14:00-17:00'])
  }
  expect(times('in the afternoon Northwind 2 hours and Acme an hour', ['16:00-18:00', '18:00-19:00'])).toEqual([60, '16:00-18:00'])
  // The draft is what the screen shows, and what was done before is done again at the same times.
  const draft = [draftRow('2026-12-20', '17:42', '18:42', 'r-103', 'x')]
  expect(times('', ['17:42-18:42'], { on: know(draft), kind: 'change' })).toEqual(['17:42-18:42'])
  expect(times('like on Monday', ['13:30-15:30'])).toEqual(['13:30-15:30'])
  // An edit has its times from the engine, so there it is told once.
  const odd = (said: string, more: Partial<StepEdit>, again = false) => wrongRows(step({ kind: 'edit', edits: [edit(more)] }), facts, { said, again })
  expect(odd('random hours please', { from: '17:42', to: '21:42' })).toContain('Edit 1: 17:42-21:42 are no random hours of a workday.')
  expect(odd('random hours please', { from: '17:42', to: '21:42' }, true)).toBe('')
  for (const more of [{ from: '10:15', to: '14:15' }, { minutes: 60 }]) expect(odd('random hours please', more)).toBe('')
  expect(odd('make it 8:47 to 12', { from: '08:47', to: '12:00' })).toBe('')
})

test('an hour that was named stays, also for the report behind it, and in a change', () => {
  // [words of the row, its times, its day]. The words of a row are its own part of the message.
  type Part = [string, string, string?]
  const times = (said: string, parts: Part[], more: { on?: typeof facts; kind?: Step['kind']; lately?: string; now?: string; tables?: Table[] } = {}) =>
    rowsOf(step({ kind: more.kind ?? 'report', rows: parts.map(([own, at, date]) => row({ said: own, date: date ?? '2026-12-20', from: at.split('-')[0], to: at.split('-')[1] })) }), more.on ?? facts, said, more)
      .map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  const stay = (said: string, parts: Part[], more: Parameters<typeof times>[2] = {}) => expect(times(said, parts, more), said).toEqual(parts.map(([, at]) => at))
  // What follows a named start, or comes before a named end.
  stay('from 19:00 Northwind 2 hours, then Acme 1 hour', [['from 19:00 Northwind 2 hours', '19:00-21:00'], ['then Acme 1 hour', '21:00-22:00']])
  stay('from 7 to 8 Northwind, then an hour of Acme', [['from 7 to 8 Northwind', '07:00-08:00'], ['then an hour of Acme', '08:00-09:00']])
  stay('from 12 Acme 3 hours, Northwind 3 hours, גלים 1 hour', [['from 12 Acme 3 hours', '12:00-15:00'], ['Northwind 3 hours', '15:00-18:00'], ['גלים 1 hour', '18:00-19:00']])
  stay('התחלתי ב-14, נורת\'ווינד 3 שעות ואקמה 3 שעות', [['התחלתי ב-14, נורת\'ווינד 3 שעות ואקמה 3 שעות', '14:00-17:00'], ['התחלתי ב-14, נורת\'ווינד 3 שעות ואקמה 3 שעות', '17:00-20:00']])
  stay('סיימתי ב-21:00 עם גלים שעתיים, לפני זה נורת\'ווינד שעה', [['לפני זה נורת\'ווינד שעה', '18:00-19:00'], ['סיימתי ב-21:00 עם גלים שעתיים', '19:00-21:00']])
  stay('yesterday evening Northwind 2 hours and Acme 1 hour', [['yesterday evening Northwind 2 hours', '19:00-21:00'], ['Acme 1 hour', '21:00-22:00']])
  // Both ends are named, so they say nothing about the next one. Also when the engine has all the words for each of them.
  expect(times('Acme 16-18, Northwind 3 hours', [['Acme 16-18', '16:00-18:00'], ['Northwind 3 hours', '18:00-21:00']])).toEqual([180, '16:00-18:00'])
  const both = 'Acme 9-12, Northwind 8 hours'
  expect(times(both, [[both, '09:00-12:00'], [both, '12:00-20:00']])).toEqual([480, '09:00-12:00'])
  stay('Acme 9-12, then Northwind 8 hours', [['Acme 9-12', '09:00-12:00'], ['then Northwind 8 hours', '12:00-20:00']])
  // Between two hours, and behind one that leaves no room before six.
  stay('Northwind 3 hours between 14 and 20', [['Northwind 3 hours between 14 and 20', '16:00-19:00']])
  stay('Northwind 2 hours after 17:00', [['Northwind 2 hours after 17:00', '17:30-19:30']])
  // The start of another day says nothing about the evening of this one.
  expect(times('Sunday 9-12 Northwind, Thursday 10 hours', [['Sunday 9-12 Northwind', '09:00-12:00'], ['Thursday 10 hours', '09:00-19:00', '2026-12-24']])).toEqual(['09:00-12:00', 600])
  stay('Sunday 17-21 Northwind, Monday only 3 hours', [['Sunday 17-21 Northwind', '17:00-21:00'], ['Monday only 3 hours', '17:00-20:00', '2026-12-21']])
  // The same hours on another day.
  stay('Sunday 19-21 Northwind, same on Monday', [['Sunday 19-21 Northwind', '19:00-21:00'], ['same on Monday', '19:00-21:00', '2026-12-21']])
  stay('Sunday 10:20-12:50 Northwind, and the same hours on Monday for Acme', [['Sunday 10:20-12:50 Northwind', '10:20-12:50'], ['the same hours on Monday for Acme', '10:20-12:50', '2026-12-21']])
  // Words for the evening, the morning and the hours outside of work.
  for (const said of ['tonight 2 hours Northwind', 'worked evenings on Northwind, 2 hours', 'Northwind 2 hours after work', 'Northwind 2 hours after office hours', 'נורת\'ווינד אמש שעתיים', 'נורת\'ווינד שעתיים בערבים', 'נורת\'ווינד שעתיים בשעה מאוחרת',
    'נורת\'ווינד שעתיים אחרי שעות העבודה', 'Northwind on the 20th, 8pm, 2 hours', 'Dec 20, 8pm Northwind 2 hours']) stay(said, [[said, '20:00-22:00']])
  // Like another day. Its times are in the facts, or only in a table.
  for (const said of ['Northwind like yesterday, an hour less', 'the same as on December 14', 'נורת\'ווינד כמו אתמול, שעה פחות', 'כמו ב-14.12 נורת\'ווינד', 'Northwind 8 hours as usual']) stay(said, [[said, '08:30-16:30']])
  // Names, tickets and years are no hours: מוקד is a call center, and "late" is a part of "related".
  for (const said of ['Northwind 5 hours, ABC-1230', 'Northwind 5 hours in December 2026', 'Northwind 5 hours, related tests', 'Northwind 5 hours, translate the texts', 'נורת\'ווינד 5 שעות, מוקד השירות', 'נורת\'ווינד 5 שעות, אירופה המערבית', 'נורת\'ווינד 5 שעות, דוח 2026',
    'Northwind 5 hours, port 1521', 'Northwind 5 hours, one of two tables', 'נורת\'ווינד 5 שעות, שלוש טבלאות', 'נורת\'ווינד 5 שעות, שגיאה 500'])
    expect(times(said, [[said, '17:42-22:42']]), said).toEqual([300])
  for (const said of ['Northwind ABC-12 from 17:42, 5 hours', 'Northwind 1742-2242', 'Northwind 1742 for 5 hours', 'נורת\'ווינד רבע לשש 5 שעות']) stay(said, [[said, '17:42-22:42']])
  for (const said of ['Northwind 5 hours, late', 'נורת\'ווינד 5 שעות מאוחר']) expect(times(said, [[said, '17:42-22:42']]), said).toEqual(['17:30-22:30'])
  expect(times('נורת\'ווינד 5 שעות אחר הצוהריים', [['נורת\'ווינד 5 שעות אחר הצוהריים', '17:42-22:42']])).toEqual(['13:00-18:00'])
  // Something is counted, or the part of the day is a name or a greeting. In the morning is not in the evening either.
  for (const said of ['נורת\'ווינד 5 שעות, סנכרון בין 2 מערכות', 'נורת\'ווינד 5 שעות, מידע מ-3 מקורות', 'נורת\'ווינד 5 שעות, עד 5 משתמשים', 'Northwind 5 hours, access to 5 users', 'Northwind 5 hours, changes to one of the tables', 'נורת\'ווינד בבאר שבע 5 שעות',
    'נורת\'ווינד 5 שעות, טעינת 500 רשומות', 'נורת\'ווינד 5 שעות, כולל ישיבת בוקר', 'נורת\'ווינד 5 שעות, תיקון ריצת לילה', 'Northwind 5 hours, a bug of an earlier release', 'בוקר טוב, נורת\'ווינד 5 שעות', 'Good evening, Northwind 5 hours', 'נורת\'ווינד 5 שעות בבוקר'])
    expect(times(said, [[said, '17:42-22:42']]), said).toEqual([300])
  for (const said of ['נורת\'ווינד שעה אחת', 'Northwind one hour', 'Northwind one more hour']) expect(times(said, [[said, '17:42-18:42']]), said).toEqual([60])
  for (const said of ['נורת\'ווינד משמרת לילה', 'נורת\'ווינד 5 שעות הערב', 'Northwind 5 hours, evening']) expect(times(said, [[said, '18:00-23:00']]), said).toEqual(['18:00-23:00'])
  // "Then" goes on behind a report of HRS, also with a break, but not at any minute, and it can be a word like any other.
  for (const [said, at, stays] of [['ואחר כך נורת\'ווינד שעתיים', '15:30-17:30', true], ['ואחר כך נורת\'ווינד שעתיים', '17:30-19:30', false], ['אז עשיתי גם נורת\'ווינד שעתיים', '15:42-17:42', false], ['Northwind 2 hours, preparing the next release', '17:30-19:30', false]] as const)
    expect(times(said, [[said, at, '2026-12-21']]), said).toEqual([stays ? at : 120])
  for (const then of ['אחכ', 'אח"כ', 'ומיד אחרי', 'ואחרי כן', 'ואחרי זה', 'ואז']) stay(`נורת'ווינד 17-20 ${then} גלים שעתיים`, [['נורת\'ווינד 17-20', '17:00-20:00'], [`${then} גלים שעתיים`, '20:00-22:00']])
  // A day that is copied keeps its times. They are in a list that was looked up, or the words say so.
  for (const said of ['תעתיק את הדיווח של 10.12 להיום', 'תשכפל את יום חמישי', 'copy Dec 10 to today', 'copy the report of 10/12']) stay(said, [[said, '08:30-16:30']])
  const list = { title: '', head: ['Day', 'Start', 'End', 'Hours'], rows: [['Thu 10 Dec', '08:30', '16:30', '8:00']], total: [], notes: [] }
  stay('log them today as well', [['log them today as well', '08:30-16:30']], { tables: [list] })
  for (const said of ['log them today as well', 'Northwind 8 hours, copy data from 3 servers']) expect(times(said, [[said, '08:30-16:30']]), said).toEqual([480])
  // Neither tests nor a length are a day.
  for (const said of ['Northwind 5 hours, things like tests', 'like 5 hours of Northwind', 'Northwind 5 hours, like marketing asked', 'logged as 2 reports, Northwind 5 hours', 'נורת\'ווינד כמו 5 שעות', 'נורת\'ווינד 5 שעות, דברים כמו בדיקות'])
    expect(times(said, [[said, '17:42-22:42']]), said).toEqual([300])
  // Random hours after or between hours that were named.
  for (const [said, at, rounded] of [['random hours after 18:00, 2 hours of Northwind', '18:20-20:20', '18:15-20:15'], ['random hours after 17:00, 2 hours of Northwind', '17:42-19:42', '17:30-19:30'], ['random hours between 5 and 9 pm, 2 hours of Northwind', '17:15-19:15'],
    ['random hours between 18 and 22, Northwind 2 hours', '19:30-21:30'], ['נורת\'ווינד שעתיים בשעות רנדומליות בין 18 ל-22', '19:30-21:30'], ['נורת\'ווינד שעתיים בשעות אקראיות בין השעות 19 ל-22', '19:45-21:45'], ['random hours from 7 to 10, Northwind 2 hours', '07:30-09:30'],
    ['random hours until 20, Northwind 2 hours', '17:30-19:30']]) expect(times(said, [[said, at]]), said).toEqual([rounded ?? at])
  for (const said of ['random hours between 9 and 18, Northwind 5 hours', 'random hours from 9, Northwind 5 hours', 'random hours between 9 and 6, Northwind 5 hours', 'שעות אקראיות מ-9 עד 18, נורת\'ווינד 5 שעות'])
    for (const at of ['17:42-22:42', '18:00-23:00']) expect(times(said, [[said, at]]), said + ' ' + at).toEqual([300])
  // Variables are a word of the work.
  stay('גלים ב-19 שעתיים, הוספת משתנים לדוח', [['גלים ב-19 שעתיים, הוספת משתנים לדוח', '19:00-21:00']])
  // A change keeps what was named in the draft, also when the message does not say it again.
  const change = (was: string, said: string, parts: Part[], stays: boolean, more: Partial<ListRow> & { now?: string } = {}) => {
    const { now, ...mark } = more, on = know(was.split(' ').map(at => draftRow('2026-12-20', at.split('-')[0], at.split('-')[1], 'r-103', 'x', mark)))
    expect(times(said, parts, { on, kind: 'change', now }), `${was}: ${said}`).toEqual(parts.map(([, at]) => stays ? at : (Number(at.slice(6, 8)) - Number(at.slice(0, 2))) * 60))
  }
  change('08:50-12:20', 'Northwind 8:50-12:20\nadd 30 minutes', [['', '08:50-12:50']], true)
  change('18:00-20:00', 'Northwind 18-20\nadd an hour', [['', '18:00-21:00']], true)
  change('18:00-22:00', 'Northwind 18-22\nhalf of it was Acme', [['', '18:00-20:00'], ['half of it was Acme', '20:00-22:00']], true)
  change('18:00-20:00', 'Northwind 18-20\nand then two hours of Acme', [['', '18:00-20:00'], ['and then two hours of Acme', '20:00-22:00']], true)
  change('16:00-18:00', 'Northwind 16-18\nmake it from 16 to 19', [['', '16:00-19:00']], true)
  // A longer one that would go on after six begins earlier. One that was in the evening goes on.
  const longer = (was: string, said: string, at: string, more: Partial<ListRow> = {}) =>
    times(said, [['', at]], { on: know([draftRow('2026-12-20', was.split('-')[0], was.split('-')[1], 'r-103', 'x', more)]), kind: 'change' })
  expect(longer('16:00-18:00', 'Northwind 16-18\nmake it 3 hours', '16:00-19:00')).toEqual(['15:00-18:00'])
  expect(longer('16:00-18:00', 'Northwind 2 hours\nadd an hour', '16:00-19:00')).toEqual(['15:00-18:00'])
  expect(longer('09:00-17:00', 'Northwind 8 hours\nadd two hours', '09:00-19:00')).toEqual(['08:00-18:00'])
  // Another time for a report, also when the engine had to ask which one.
  const drawn = { suggested: true }
  for (const move of ['move it two hours forward', 'two hours later', 'תדחה את זה בשעתיים', 'תזיז את זה שעתיים קדימה']) change('15:00-18:00', `Northwind 3 hours\n${move}`, [['', '17:00-20:00']], true, drawn)
  for (const move of ['an hour earlier', 'תקדים בשעה', 'שעה יותר מוקדם']) change('09:00-12:00', `Northwind 3 hours\n${move}`, [['', '08:00-11:00']], true, drawn)
  change('15:00-18:00', 'Northwind 3 hours\nתדחה את זה בשעתיים\nNorthwind', [['Northwind', '17:00-20:00']], true, { ...drawn, now: 'תדחה את זה בשעתיים\nNorthwind' })
  // Nobody named this start: the app drew it. One that was set in the draft stays.
  change('15:45-17:45', 'Northwind 2 hours\nmake it 4 hours', [['', '15:45-19:45']], false, drawn)
  change('19:00-21:00', 'in the evening Northwind 2 hours\nadd an hour', [['', '19:00-22:00']], true, drawn)
  // What was said about reports that are done says nothing about these.
  expect(times('Acme today 9-12\nNorthwind 5 hours', [['Northwind 5 hours', '17:42-22:42']], { lately: 'Northwind 5 hours' })).toEqual([300])
})

test('after six an engine keeps only what somebody named, however full the day is', () => {
  type Part = [string, string, string?, Partial<StepRow>?]
  const [full, before] = ['2026-12-27', '2026-12-26']
  /** The day of these reports is full until six. */
  const on = (draft: ListRow[] = [], more: Partial<Parameters<typeof writeFacts>[0]['ctx']> = {}) => {
    const { ctx, ...rest } = source(draft)
    return writeFacts({ ...rest, ctx: { ...ctx, ...more }, months: { '2026-12': [{ date: full, target: 540, holiday: false, reports: [report(full, 0, 103, '09:00', '18:00', 540, 'x')] }] } })
  }
  const times = (said: string, parts: Part[], more: Parameters<typeof rowsOf>[3] & { on?: typeof facts; kind?: Step['kind'] } = {}) =>
    rowsOf(step({ kind: more.kind ?? 'report', rows: parts.map(([own, at, date, rest]) => row({ said: own, date: date ?? full, from: at.split('-')[0], to: at.split('-')[1], ...rest })) }), more.on ?? on(), said, more)
      .map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  const stay = (said: string, at: string, more?: Parameters<typeof times>[2]) => expect(times(said, [[said, at]], more), said).toEqual([at])
  const open = (said: string, at = '18:00-21:00', more?: Parameters<typeof times>[2]) => expect(times(said, [[said, at]], more), said).toEqual([Number(at.slice(6, 8)) * 60 - Number(at.slice(0, 2)) * 60])
  // An hour with its minutes in words.
  for (const said of ['Northwind at half past six, 2 hours', 'Northwind at six thirty, 2 hours', 'Northwind from 6 thirty for 2 hours', 'נורת\'ווינד משש וחצי שעתיים']) stay(said, '18:30-20:30')
  for (const [said, at] of [['Northwind until half past seven', '16:30-19:30'], ['Northwind at twenty to seven, 2 hours', '18:40-20:40'], ['Northwind at twenty past six, 2 hours', '18:20-20:20'], ['Northwind at six forty five, 2 hours', '18:45-20:45'],
    ['נורת\'ווינד מעשרים לשבע שעתיים', '18:40-20:40'], ['נורת\'ווינד משש ועשרים שעתיים', '18:20-20:20']]) stay(said, at)
  // Numbers that count something, or belong to the work.
  for (const said of ['Northwind 3 hours, upgraded Postgres to 12', 'Northwind 3 hours, showed the demo to 10 people', 'Northwind 3 hours, 18 tickets', 'Northwind 3 hours, 21 tickets', 'נורת\'ווינד 3 שעות, טיפול ב-6 תקלות', 'Northwind 3 hours, 6 tickets']) open(said)
  // An hour stays one, also in front of the work.
  stay('נורת\'ווינד ב-19 פגישות עם הצוות, שעתיים', '19:00-21:00')
  stay('Northwind at 19 meetings with the team, 2 hours', '19:00-21:00')
  // Words for the evening that say something about the work.
  for (const said of ['Northwind 3 hours, will add details later', 'Northwind 3 hours, dashboard for late payments', 'Northwind 3 hours, end of day report', 'Northwind 3 hours, the overnight job failed', 'Northwind 3 hours, overtime calculation',
    'נורת\'ווינד 3 שעות, סניף מערב', 'נורת\'ווינד 3 שעות, דוח סוף יום']) open(said)
  for (const said of ['Northwind 3 hours, worked late', 'worked late yesterday, Northwind 3 hours', 'Northwind 3 hours at the end of the day', 'Northwind 3 hours overtime', 'נורת\'ווינד 3 שעות בסוף היום', 'נורת\'ווינד 3 שעות מאוחר', 'נורת\'ווינד 3 שעות, מהערב']) stay(said, '18:00-21:00')
  // The evening by what people do at home, and the early morning too.
  for (const said of ['Northwind 3 hours after dinner', 'after supper Northwind 3 hours', 'Northwind 3 hours before dinner', 'Northwind 3 hours before bed', 'Northwind 3 hours before I went to sleep', 'after the kids went to sleep Northwind 3 hours', 'Northwind 3 hours when my kids were already asleep',
    'Northwind 3 hours, once the children were in bed', 'Northwind 3 hours after putting the baby to bed', 'נורת\'ווינד 3 שעות אחרי ארוחת ערב', 'ואחרי ארוחת הערב נורת\'ווינד 3 שעות', 'נורת\'ווינד 3 שעות לעת ערב', 'נורת\'ווינד 3 שעות לפני השינה', 'נורת\'ווינד 3 שעות לפני שהלכתי לישון',
    'אחרי שהילדים נרדמו נורת\'ווינד 3 שעות', 'נורת\'ווינד 3 שעות כשהילדים כבר ישנו', 'לאחר שהקטנים הלכו לישון נורת\'ווינד 3 שעות']) stay(said, '18:00-21:00')
  for (const said of ['Northwind 2 hours before breakfast', 'נורת\'ווינד שעתיים לפני ארוחת בוקר']) stay(said, '06:00-08:00')
  // The same words can be about the work.
  for (const said of ['Northwind 3 hours, ordered dinner for the team', 'Northwind 3 hours, dinner module', 'Northwind 3 hours, after that the server went to sleep', 'Northwind 3 hours, a bug when the tablet was asleep', 'Northwind 3 hours, hospital beds', 'נורת\'ווינד 3 שעות, הזמנת ארוחת ערב לצוות', 'נורת\'ווינד 3 שעות, מצב שינה',
    'נורת\'ווינד 3 שעות, גיבוי לפני שינוי הגרסה', 'נורת\'ווינד 3 שעות, אתר לילדים']) open(said)
  for (const said of ['Northwind 2 hours, breakfast for the team', 'נורת\'ווינד שעתיים, הזמנת ארוחת בוקר']) open(said, '06:00-08:00')
  // "As usual" says something about the evening only when a report was there in the evening.
  for (const said of ['Northwind 3 hours, support as usual', 'נורת\'ווינד 3 שעות, תמיכה כרגיל', 'Northwind 3 hours, copy the data of November']) open(said)
  stay('Northwind 3 hours as usual', '18:00-21:00', { earlier: [{ from: '18:00', to: '20:00' }] })
  // What was named for the report before says nothing about the next one, unless it is the same once more.
  const earlier = [{ from: '18:00', to: '20:00' }]
  for (const [said, at] of [['today Northwind 3 hours', '18:00-21:00'], ['today Northwind 2 hours', '18:00-20:00']]) open(said, at, { earlier })
  for (const said of ['the same today', 'today as well', 'גם היום', 'אותו דבר היום']) stay(said, '18:00-20:00', { earlier })
  // The evening of another report, of another day, of a meeting or of the draft.
  expect(times('yesterday 18-20 Acme, today Northwind 3 hours', [['yesterday 18-20 Acme', '18:00-20:00', before, { task: 't1' }], ['today Northwind 3 hours', '18:00-21:00']])).toEqual(['18:00-20:00', 180])
  expect(times('yesterday 18-20 Acme, today Northwind 2 hours', [['yesterday 18-20 Acme', '18:00-20:00', before, { task: 't1' }], ['today Northwind 2 hours', '18:00-20:00']])).toEqual(['18:00-20:00', 120])
  expect(times('yesterday 18-20 Acme, today the same for Northwind', [['yesterday 18-20 Acme', '18:00-20:00', before, { task: 't1' }], ['today the same for Northwind', '18:00-20:00']])).toEqual(['18:00-20:00', '18:00-20:00'])
  const free = '2026-12-23'
  for (const said of ['Acme 16-18 planning next sprint, Northwind 2 hours', 'Acme 16-18 a bug that breaks the export, Northwind 2 hours', 'Acme 16-18 המשכתי את ההגירה, Northwind 2 hours'])
    expect(times(said, [[said.split(', ')[0], '16:00-18:00', free, { task: 't1' }], ['Northwind 2 hours', '18:00-20:00', free]]), said).toEqual([120, '16:00-18:00'])
  for (const [said, own] of [['Acme 16-18, then Northwind 2 hours', 'then Northwind 2 hours'], ['Acme 16-18 and then Northwind 2 hours', 'Northwind 2 hours'], ['Acme 16-18 ואז Northwind 2 hours', 'Northwind 2 hours']])
    expect(times(said, [['Acme 16-18', '16:00-18:00', free, { task: 't1' }], [own, '18:00-20:00', free]]), said).toEqual(['16:00-18:00', '18:00-20:00'])
  const meeting = { date: free, from: '17:30', to: '18:30', subject: 'Weekly sync', customer: 'Northwind', logged: false, key: 'k1' }, met = on([], { toReport: () => [meeting] })
  const sync: Part = ['log the weekly sync', '17:30-18:30', free, { meeting: 'm1' }]
  expect(times('log the weekly sync and two hours of Acme', [sync, ['two hours of Acme', '18:30-20:30', free, { task: 't1' }]], { on: met })).toEqual([120, '17:30-18:30'])
  expect(times('log the weekly sync and then two hours of Acme', [sync, ['then two hours of Acme', '18:30-20:30', free, { task: 't1' }]], { on: met })).toEqual(['17:30-18:30', '18:30-20:30'])
  // A meeting has its own hours, not those that an engine gives it.
  expect(times('log the weekly sync', [['log the weekly sync', '19:00-20:00', free, { meeting: 'm1' }]], { on: met })).toEqual(['17:30-18:30'])
  expect(times('log the weekly sync, it took two hours', [['log the weekly sync, it took two hours', '17:30-19:30', free, { meeting: 'm1' }]], { on: met })).toEqual(['17:30-19:30'])
  const evening = on([draftRow(free, '17:00', '19:00', 'r-103', 'x')])
  expect(times('from 17:00 Northwind 2 hours\nadd Acme 2 hours', [['', '17:00-19:00', free], ['add Acme 2 hours', '19:00-21:00', free, { task: 't1' }]], { on: evening, kind: 'change' })).toEqual([120, '17:00-19:00'])
  expect(times('from 17:00 Northwind 2 hours\nand then Acme 2 hours', [['', '17:00-19:00', free], ['and then Acme 2 hours', '19:00-21:00', free, { task: 't1' }]], { on: evening, kind: 'change' })).toEqual(['17:00-19:00', '19:00-21:00'])
  // A change that only makes it longer, moves it to another day or belongs to the work names no hour of the evening. "Two hours later" does.
  const draft = on([draftRow(free, '15:00', '18:00', 'r-103', 'x')])
  for (const said of ['make it 4 hours', 'an hour more, push to production', 'an hour more and move the ticket to done', 'עוד שעה, דחיפה לייצור'])
    expect(times(said, [[said, '15:00-19:00', free]], { on: draft, kind: 'change' }), said).toEqual(['14:00-18:00'])
  expect(times('move it to Tuesday', [['move it to Tuesday', '18:00-21:00', '2026-12-22']], { on: draft, kind: 'change' })).toEqual([180])
  for (const [said, at] of [['two hours later', '17:00-20:00'], ['תזיז שעתיים קדימה', '17:00-20:00'], ['finish at 19:00', '15:00-19:00']]) expect(times(said, [[said, at, free]], { on: draft, kind: 'change' }), said).toEqual([at])
  // A report that was in the evening stays there when its day or its task changes.
  const party = on([draftRow(free, '18:00', '20:00', 'r-103', 'x')])
  for (const task of ['t3', 't1']) expect(times('that was yesterday', [['that was yesterday', '18:00-20:00', '2026-12-22', { task }]], { on: party, kind: 'change' })).toEqual(['18:00-20:00'])
  expect(times('move it a bit', [['move it a bit', '18:30-20:30', free]], { on: party, kind: 'change' })).toEqual(['18:30-20:30'])
  expect(times('and Acme 2 hours on Tuesday', [['', '18:00-20:00', free], ['and Acme 2 hours on Tuesday', '18:00-20:00', '2026-12-22', { task: 't1' }]], { on: party, kind: 'change' })).toEqual([120, '18:00-20:00'])
  // An hour of the morning is no word for the evening.
  expect(times('Northwind at 10 for an hour, in the afternoon Acme 2 hours and גלים 2 hours', [['Northwind at 10 for an hour', '10:00-11:00', free], ['in the afternoon Acme 2 hours', '16:00-18:00', free, { task: 't1' }], ['גלים 2 hours', '18:00-20:00', free, { task: 't4' }]]))
    .toEqual([120, '10:00-11:00', '16:00-18:00'])
})

test('words that only look like an hour, like "then" or like "the same" bring no report out of the day', () => {
  type Part = [string, string, string?, Partial<StepRow>?]
  const [full, free, before] = ['2026-12-27', '2026-12-23', '2026-12-22']
  const on = (reports: Parameters<typeof report>[], draft: ListRow[] = []) => {
    const { ctx, ...rest } = source(draft)
    return writeFacts({ ...rest, ctx, months: { '2026-12': [...new Set(reports.map(([date]) => date))].map(date => ({ date, target: 540, holiday: false, reports: reports.filter(([day]) => day === date).map(all => report(...all)) })) } })
  }
  const nine = on([[full, 0, 103, '09:00', '18:00', 540, 'x']])
  const times = (said: string, parts: Part[], more: Parameters<typeof rowsOf>[3] & { on?: typeof facts; kind?: Step['kind'] } = {}) =>
    rowsOf(step({ kind: more.kind ?? 'report', rows: parts.map(([own, at, date, rest]) => row({ said: own, date: date ?? full, from: at.split('-')[0], to: at.split('-')[1], ...rest })) }), more.on ?? nine, said, more)
      .map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  const stay = (said: string, at: string, more?: Parameters<typeof times>[2]) => expect(times(said, [[said, at]], more), said).toEqual([at])
  const open = (said: string, at: string, more?: Parameters<typeof times>[2]) => expect(times(said, [[said, at]], more), said).toEqual([Number(at.slice(6, 8)) * 60 - Number(at.slice(0, 2)) * 60])
  // A number that belongs to the word in front of it, or counts what stands behind it.
  for (const said of ['Northwind 3 hours, upgrade to Postgres 18', 'Northwind 3 hours sprint 18', 'Northwind 3 hours, Java 21 migration', 'נורת\'ווינד 3 שעות, ספרינט 18', 'נורת\'ווינד 3 שעות, שדרוג לגרסה 21', 'Northwind 3 hours, interviewed 21 people',
    'Northwind 3 hours at 6 customer sites', 'נורת\'ווינד 3 שעות ב-6 אתרי לקוח']) open(said, '18:00-21:00')
  for (const said of ['Northwind 19 for 2 hours', 'call with Dana 19, Northwind 2 hours', 'Northwind at 7 status call, 2 hours', 'Northwind at 7 this evening, 2 hours', 'Northwind 7pm, 2 hours', 'Northwind 1900, 2 hours', 'Northwind at 19 status meeting, 2 hours', 'נורת\'ווינד 19, שעתיים',
    'נורת\'ווינד ב-7 פגישות עם הצוות, שעתיים']) stay(said, '19:00-21:00')
  // Six in the morning is not six in the evening.
  for (const said of ['Northwind from 6am, 3 hours', 'Northwind at 6 in the morning, 3 hours', 'נורת\'ווינד ב-6 בבוקר 3 שעות', 'Northwind 6am-9am']) {
    open(said, '18:00-21:00')
    stay(said, '06:00-09:00')
  }
  // An hour of something else says nothing about the early morning either.
  for (const said of ['Northwind 3 hours, sprint 7', 'Northwind 3 hours, 7 tickets', 'נורת\'ווינד 3 שעות, שיחה עם דנה ב-14']) open(said, '07:00-10:00')
  open('Northwind 3 hours, call with Dana at 10', '06:00-09:00')
  for (const said of ['Northwind at 7, 3 hours', 'Northwind until 10, 3 hours', 'Northwind 3 hours before work', 'נורת\'ווינד מ-7 שלוש שעות', 'Northwind 7-10, call with Dana at 14']) stay(said, '07:00-10:00')
  stay('before 9 Northwind an hour', '07:30-08:30')
  // Work of the night, and what is done later.
  for (const said of ['Northwind 3 hours, the night job failed', 'Northwind 3 hours, midnight batch', 'Northwind 3 hours, the nightly build', 'נורת\'ווינד 3 שעות, אשלים פרטים מאוחר יותר', 'נורת\'ווינד 3 שעות, תהליך הלילה נפל']) open(said, '18:00-21:00')
  for (const said of ['Northwind 3 hours at night', 'Northwind 3 hours in the evening', 'נורת\'ווינד 3 שעות בלילה']) stay(said, '18:00-21:00')
  // "Then" stands in front of the next report or behind it. Anywhere else it is a word of the work.
  const next = (said: string, own: string) => times(said, [[said.split(', ')[0], '16:00-18:00', free, { task: 't1' }], [own, '18:00-20:00', free]])
  for (const own of ['Northwind 2 hours continued the migration', 'Northwind 2 hours planning next sprint', 'נורת\'ווינד שעתיים המשכתי את ההגירה', 'Northwind 2 hours fixed the export and then tested it']) expect(next(`Acme 16-18, ${own}`, own), own).toEqual([120, '16:00-18:00'])
  for (const own of ['continued with Northwind 2 hours', 'next Northwind 2 hours', 'Northwind 2 hours after that', 'המשכתי לעבוד על נורת\'ווינד שעתיים', 'after a short break Northwind 2 hours', 'then worked on Northwind for 2 hours'])
    expect(next(`Acme 16-18, ${own}`, own), own).toEqual(['16:00-18:00', '18:00-20:00'])
  // "The 3 hours" says which report moves, not how far.
  const draft = on([[full, 0, 103, '09:00', '18:00', 540, 'x']], [draftRow(free, '15:00', '18:00', 'r-103', 'x')])
  expect(times('move the 3 hours to Tuesday', [['move the 3 hours to Tuesday', '18:00-21:00', before]], { on: draft, kind: 'change' })).toEqual([180])
  expect(times('move it by 3 hours', [['move it by 3 hours', '18:00-21:00', free]], { on: draft, kind: 'change' })).toEqual(['18:00-21:00'])
  // A report with a length of its own is another one. "The same" and "only" are not.
  const earlier = [{ from: '18:00', to: '20:00' }]
  for (const said of ['today also Northwind 2 hours', 'today Northwind again, 2 hours', 'גם היום נורת\'ווינד שעתיים']) open(said, '18:00-20:00', { earlier })
  for (const said of ['the same today, but 2 hours', 'today as well', 'היום אותו דבר, שעתיים']) stay(said, '18:00-20:00', { earlier })
  expect(times('yesterday 18-20 Northwind, today Northwind 2 hours', [['yesterday 18-20 Northwind', '18:00-20:00', before], ['today Northwind 2 hours', '18:00-20:00', free]])).toEqual(['18:00-20:00', 120])
  // Over the report of another customer only when the words ask for that. The app looks for another place first.
  const some = on([[free, 0, 101, '09:00', '12:00', 180, 'x']])
  expect(times('Northwind 3 hours', [['Northwind 3 hours', '09:00-12:00', free]], { on: some })).toEqual([180])
  expect(times('Northwind 3 hours', [['Northwind 3 hours', '12:00-15:00', free]], { on: some })).toEqual(['12:00-15:00'])
  for (const said of ['Northwind 3 hours in parallel', 'נורת\'ווינד 3 שעות במקביל', 'Northwind 9-12']) expect(times(said, [[said, '09:00-12:00', free]], { on: some }), said).toEqual(['09:00-12:00'])
})

test('every report has the hours of its own words, and an hour is no count of what stands behind it', () => {
  type Part = [string, string, Partial<StepRow>?, string?]
  const free = '2026-12-23', acme = { task: 't1' }
  const times = (said: string, parts: Part[], more: Parameters<typeof rowsOf>[3] & { on?: typeof facts; kind?: Step['kind'] } = {}) =>
    rowsOf(step({ kind: more.kind ?? 'report', rows: parts.map(([own, at, rest, date]) => row({ said: own, date: date ?? free, from: at.split('-')[0], to: at.split('-')[1], ...rest })) }), more.on ?? facts, said, more)
      .map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  const stay = (said: string, at: string) => expect(times(said, [[said, at]]), said).toEqual([at])
  // How exact an hour is, and what the work is called.
  for (const said of ['נורת\'ווינד 3 שעות עד בערך 8', 'Northwind 3 hours until almost 8', 'Northwind from just before 5, 3 hours', 'Northwind, start time 5, 3 hours', 'Northwind scheduled for 5, 3 hours', 'נורת\'ווינד 3 שעות עד 20 פגישות עם הצוות']) stay(said, '17:00-20:00')
  for (const said of ['Northwind from 7am ETL fixes for 2 hours', 'Northwind until 9am build fixes, 2 hours']) stay(said, '07:00-09:00')
  for (const said of ['נורת\'ווינד ב-8 דוחות חודשיים, שעתיים', 'נורת\'ווינד מ-8 בדיקות, שעתיים']) stay(said, '08:00-10:00')
  for (const said of ['Northwind 2 hours, a problem of the 7am job', 'Northwind 2 hours, 7 monthly reports']) expect(times(said, [[said, '07:00-09:00']]), said).toEqual([120])
  // The next line, or a length, is nothing that is counted.
  for (const said of ['Northwind 3 hours till 8\n3 hours of Acme', 'Northwind מ-17 3 שעות\n3 hours of Acme', 'Northwind at 17 3 hours of support\nAcme 3 hours'])
    for (const own of [said.split('\n'), [said, said]]) expect(times(said, [[own[0], '17:00-20:00'], [own[1], '20:00-23:00', acme]]), said).toEqual([180, '17:00-20:00'])
  // An evening of one report is not the one of the next, also when the engine has all the words for both.
  for (const said of ['Northwind from 17 for 3 hours, Acme 3 hours', 'Northwind from 17 for 3 hours and Acme 3 hours', 'Northwind from 17 for 3 hours and 3 hours of Acme', 'Northwind 3 hours in the evening, Acme 3 hours', 'Northwind מ-17 3 שעות ו-Acme 3 שעות', 'Acme 3 hours, Northwind from 17 for 3 hours'])
    for (const own of [[said, said], said.startsWith('Acme') ? said.split(', ').reverse() : said.split(/, | and | ו-/)]) expect(times(said, [[own[0], '17:00-20:00'], [own[1], '20:00-23:00', acme]]), said).toEqual([180, '17:00-20:00'])
  // It is the one of both when it stands in front of them, when the next one goes on from there, and when they have one hour together.
  for (const said of ['from 17 Northwind 3 hours and Acme 3 hours', 'in the evening Northwind 3 hours, Acme 3 hours', 'Northwind from 17 for 3 hours, then Acme 3 hours', 'Northwind and Acme from 17, 3 hours each', 'נורת\'ווינד ו-Acme מ-17, 3 שעות כל אחד', 'Northwind 17-20, Acme 20-23'])
    expect(times(said, [[said, '17:00-20:00'], [said, '20:00-23:00', acme]]), said).toEqual(['17:00-20:00', '20:00-23:00'])
  for (const pause of ['הפסקה של שעה', 'שעה הפסקה', 'a break of an hour', 'an hour break']) expect(times(`נורת'ווינד 17-19, ${pause}, Acme שעתיים`, [['נורת\'ווינד 17-19', '17:00-19:00'], ['Acme שעתיים', '20:00-22:00', acme]]), pause).toEqual(['17:00-19:00', '20:00-22:00'])
  // The engine knows a customer by a name that the app does not. What was said about both stays for both.
  expect(times('התחלתי עם נורת\'ווינד ו-Acme מ-17, 3 שעות כל אחד', [['נורת\'ווינד', '17:00-20:00'], ['Acme', '20:00-23:00', acme]])).toEqual(['17:00-20:00', '20:00-23:00'])
  expect(saidAbout('תזיז את נורת\'ווינד ואת Acme ל-17', routes)('Northwind')).toContain('17')
  // A longer report begins before nine only when it did before.
  const draft = (...at: [string, string, string][]) => know(at.map(([from, to, id]) => draftRow(free, from, to, id, 'x')))
  const longer = (said: string, on: typeof facts, at: string, more: Part[]) => times(said, [['', at, acme], ...more], { on, kind: 'change' })
  expect(longer('make Acme 3 hours', draft(['09:00', '11:00', 'r-101'], ['11:00', '12:00', 'r-103']), '08:00-11:00', [['', '11:00-12:00']])).toEqual([180, '11:00-12:00'])
  expect(longer('make Acme 3 hours', draft(['08:00', '10:00', 'r-101']), '08:00-11:00', [])).toEqual(['08:00-11:00'])
  // One hour for several customers.
  const three = draft(['15:00', '17:00', 'r-101'], ['15:00', '17:00', 'r-103'], ['15:00', '17:00', 'r-104'])
  expect(longer('Extend Acme, Northwind and גלים until 19:00', three, '15:00-19:00', [['', '15:00-19:00'], ['', '15:00-19:00', { task: 't4' }]])).toEqual(['15:00-19:00', '15:00-19:00', '15:00-19:00'])
  const about = saidAbout('Extend Acme, Northwind and גלים until 19:00', routes)
  for (const { customerName } of routes) expect(about(customerName), customerName).toContain('until 19:00')
  expect(saidAbout('Acme 5 hours, גלים 17-22', routes)('Acme Labs')).not.toContain('17-22')
  // Hours that the app drew for one day, on another day where a report stands in that place.
  const drawn = know([draftRow(free, '09:00', '12:00', 'r-103', 'x', { suggested: true })]), same = (at: string, said = 'the same for Dec 21') => times(said, [['', '09:00-12:00'], [said, at, {}, '2026-12-21']], { on: drawn, kind: 'change' })
  for (const at of ['09:00-12:00', '15:30-18:30']) expect(same(at), at).toEqual([180, '09:00-12:00'])
  for (const said of ['the same hours on Dec 21', 'אותן שעות ב-21.12']) expect(same('09:00-12:00', said), said).toEqual(['09:00-12:00', '09:00-12:00'])
  // An hour behind any word for a change, but not a number in the work of another report.
  const nine = draft(['09:00', '12:00', 'r-101'])
  for (const said of ['update Acme to 17:00', 'fix Acme, should be 5pm', 'switch it to 17']) expect(longer(said, nine, '17:00-20:00', []), said).toEqual(['17:00-20:00'])
  expect(times('add Northwind 3 hours, upgrade to 18', [['', '09:00-12:00', acme], ['add Northwind 3 hours, upgrade to 18', '18:00-21:00']], { on: nine, kind: 'change' })).toEqual([180, '09:00-12:00'])
  for (const said of ['Northwind 3 hours, updated Postgres to 18', 'Northwind 3 hours, fixed the upgrade to 18']) expect(times(said, [[said, '18:00-21:00']]), said).toEqual([180])
})

/** Several reports in one text. tasks: the word for each of them, with its customer and its task. */
const evenings = (tasks = ['Acme', 'Orchid', 'Globex', 'גלים', 'לביא'].map(name => [name, name, 'Support'])) => {
  const names = tasks.map(([name]) => name), several = tasks.map(([, customer, task], i) => route(101 + i, customer, 'Portal', task)), wrong: string[] = []
  /** "Acme 17-20, Orchid 3h@22": the times of every report, or a length alone, for which the app finds a time. Without a day it is the 23rd. */
  const read = (list: string) => list ? list.split(', ').map(one => {
    const [name, at, day = '23'] = one.split(/[ @]/), [from, to] = at.split('-').map(hour => hour.includes(':') ? hour : `${hour.padStart(2, '0')}:00`), i = names.indexOf(name)
    return { name: tasks[i][1], i, date: `2026-12-${day}`, from, to, says: `${name} ${to ? `${from}-${to}` : `${parseInt(at) * 60}`} ${day}` }
  }) : []
  /** The last line is the message now, and draft was there before it. cuts: the words that an engine copied for each report. Without them it is tried with the whole text for every one, with the name and with nothing. */
  const check = (said: string, engine: string, { wanted = engine, draft = '', cuts }: { wanted?: string; draft?: string; cuts?: string[] } = {}) => {
    const on = writeFacts({ ...source(read(draft).map(({ i, date, from, to }) => draftRow(date, from, to, `r-${101 + i}`, 'x'))), routes: several, months: { '2026-12': [] } }), message = said.split('\n').pop()!
    for (const words of cuts ? [cuts] : [...new Set([said, message, ''])].map(text => read(engine).map(({ name }) => text || (message.includes(name) ? name : '')))) {
      const rows = read(engine).map(({ i, date, from, to }, n) => row({ date, from, to, task: `t${i + 1}`, said: words[n] }))
      const got = rowsOf(step({ kind: draft ? 'change' : 'report', rows }), on, said).map(({ date, routeId, from, to, durationMinutes }) => `${names[Number(routeId.slice(2)) - 101]} ${from ? `${from}-${to}` : durationMinutes} ${date.slice(8)}`)
      if (got.sort().join(', ') !== read(wanted).map(({ says }) => says).sort().join(', ')) wrong.push(`${said} · ${words.join(' | ')} · ${got.join(', ')}`)
    }
  }
  return { check, wrong }
}

test('an evening that was said for several reports is the one of each of them, and of no other report', () => {
  const { check, wrong } = evenings()
  // One hour for all of them. It is where the first one begins, so the third one does not lose it either.
  check('Acme and Orchid at 17, 3 hours each', 'Acme 17-20, Orchid 20-23')
  check('גלים ולביא ב-17, 3 שעות כל אחד', 'גלים 17-20, לביא 20-23')
  check('Acme and Orchid from 17, an hour each', 'Acme 17-18, Orchid 18-19')
  check('גלים ולביא מ-17, שעה כל אחד', 'גלים 17-18, לביא 18-19')
  check('Acme 3 hours and Orchid 3 hours, both at 17', 'Acme 17-20, Orchid 20-23')
  check('Acme and Orchid at 14, 3 hours each', 'Acme 14-17, Orchid 17-20')
  check('From 17 Acme 2 hours, Orchid an hour and Globex an hour', 'Acme 17-19, Orchid 19-20, Globex 20-21')
  check('מ-17 גלים שעתיים, לביא שעה ו-Globex שעה', 'גלים 17-19, לביא 19-20, Globex 20-21')
  check('in the evening Acme 2 hours, Orchid an hour, Globex an hour', 'Acme 18-20, Orchid 20-21, Globex 21-22')
  check('בערב גלים שעתיים, לביא שעה, Globex שעה', 'גלים 18-20, לביא 20-21, Globex 21-22')
  check('Acme in the evening for 2 hours, then Orchid an hour, then Globex an hour', 'Acme 18-20, Orchid 20-21, Globex 21-22')
  check('Acme from 17 for 2 hours, then Orchid an hour and Globex an hour', 'Acme 17-19, Orchid 19-20, Globex 20-21')
  check('גלים מ-17 שעתיים, ואז לביא שעה ו-Globex שעה', 'גלים 17-19, לביא 19-20, Globex 20-21')
  check('Acme and Orchid at 17, 2 hours each, closed 7 tickets', 'Acme 17-19, Orchid 19-21')
  // Some of them are still inside of the day.
  check('At 16, Acme an hour, Orchid an hour and Globex 2 hours', 'Acme 16-17, Orchid 17-18, Globex 18-20')
  check('ב-16, גלים שעה, לביא שעה ו-Globex שעתיים', 'גלים 16-17, לביא 17-18, Globex 18-20')
  check('Acme, Orchid and Globex at 16, an hour each', 'Acme 16-17, Orchid 17-18, Globex 18-19')
  check('Acme 3 hours, Orchid 3 hours\nMove both to 17', 'Acme 17-20, Orchid 20-23', { draft: 'Acme 9-12, Orchid 12-15' })
  check('גלים 3 שעות, לביא 3 שעות\nתזיז את שניהם ל-17', 'גלים 17-20, לביא 20-23', { draft: 'גלים 9-12, לביא 12-15' })
  check('Acme 3 hours\nfrom 17 Acme 3 hours and Orchid 2 hours', 'Acme 17-20, Orchid 20-22', { draft: 'Acme 9-12' })
  check('Acme from 17 for 2 hours\nadd Orchid at 19, 2 hours', 'Acme 17-19, Orchid 19-21', { draft: 'Acme 17-19' })
  // An engine can copy the hour for one of them alone, and the words of one for the other as well.
  check('Acme and Orchid at 17, 3 hours each', 'Acme 17-20, Orchid 20-23', { cuts: ['Acme and Orchid at 17', 'Orchid at 17, 3 hours each'] })
  check('Acme 3 hours and Orchid 3 hours, both at 17', 'Acme 17-20, Orchid 20-23', { cuts: ['Acme 3 hours', 'Orchid 3 hours, both at 17'] })
  check('Acme from 17 for 2 hours, then Orchid an hour and Globex an hour', 'Acme 17-19, Orchid 19-20, Globex 20-21', { cuts: ['Acme from 17 for 2 hours', 'then Orchid an hour', 'Globex an hour'] })
  check('Acme an hour, Globex an hour, Orchid 2 hours, all in the evening', 'Acme 18-19, Globex 19-20, Orchid 20-22', { cuts: ['Acme an hour', 'Globex an hour', 'Orchid 2 hours, all in the evening'] })
  // They were in the evening before, and only take longer now or begin elsewhere. The first of them was in it, too.
  for (const longer of ['Acme was 3 hours and Orchid 2 hours', 'make both an hour longer']) check(`Acme from 17 for 2 hours, then Orchid for an hour\n${longer}`, 'Acme 17-20, Orchid 20-22', { draft: 'Acme 17-19, Orchid 19-20' })
  for (const longer of ['גלים היה 3 שעות ולביא שעתיים', 'תאריך את שניהם בשעה']) check(`גלים מ-17 שעתיים ואז לביא שעה\n${longer}`, 'גלים 17-20, לביא 20-22', { draft: 'גלים 17-19, לביא 19-20' })
  check('From 17 Acme an hour, Orchid 2 hours\nmake Acme 2 hours', 'Acme 17-19, Orchid 19-21', { draft: 'Acme 17-18, Orchid 18-20' })
  check('מ-17 גלים שעה, לביא שעה, Globex שעה\nגלים היה שעתיים', 'גלים 17-19, לביא 19-20, Globex 20-21', { draft: 'גלים 17-18, לביא 18-19, Globex 19-20' })
  check('From 17 Acme 2 hours, Orchid an hour\nswap them', 'Orchid 17-18, Acme 18-20', { draft: 'Acme 17-19, Orchid 19-20' })
  check('Acme 17-19, Orchid 20-21\nboth took an hour longer', 'Acme 17-20, Orchid 21-23', { draft: 'Acme 17-19, Orchid 20-21' })
  // The same evening, behind the other one or beside it.
  for (const at of ['19-21', '17-19']) {
    check('Acme from 17 for 2 hours, and the same for Orchid', `Acme 17-19, Orchid ${at}`)
    check('גלים מ-17 שעתיים, ואותו דבר ללביא', `גלים 17-19, לביא ${at}`)
    check('Acme from 17 for 2 hours\nthe same for Orchid', `Acme 17-19, Orchid ${at}`, { draft: 'Acme 17-19' })
  }
  // The hour stands behind the last one, and the first one begins there.
  check('Acme 2 hours and Orchid 3 hours from 17', 'Acme 17-19, Orchid 19-22')
  check('שעתיים גלים ו-3 שעות לביא מ-17', 'גלים 17-19, לביא 19-22')
  check('שעתיים גלים ו-3 שעות, לביא מ-17', 'גלים 17-19, לביא 19-22')
  check('Acme an hour, Globex an hour and Orchid 3 hours at 17', 'Acme 17-18, Globex 18-19, Orchid 19-22')
  check('Acme 2 hours and Orchid 3 hours from 17', 'Acme 17-19, Orchid 19-22', { cuts: ['Acme 2 hours', 'Orchid 3 hours from 17'] })
  // The evening stands behind the work of the day, and is the one of all that come behind it. The nine of "9-18" is no nine in the evening.
  for (const evening of ['in the evening', 'in the evening,', 'from 19', 'at 19,']) {
    check(`Acme 9-18, ${evening} Orchid 2 hours and Globex an hour`, 'Acme 9-18, Orchid 19-21, Globex 21-22')
    check(`Acme 9-18\n${evening} Orchid 2 hours, Globex an hour`, 'Acme 9-18, Orchid 19-21, Globex 21-22', { draft: 'Acme 9-18' })
  }
  for (const evening of ['ובערב', 'בערב,', 'מ-19']) {
    check(`גלים 9-18, ${evening} לביא שעתיים ו-Globex שעה`, 'גלים 9-18, לביא 19-21, Globex 21-22')
    check(`גלים 8-17\n${evening} לביא שעתיים ו-Globex שעה`, 'גלים 8-17, לביא 19-21, Globex 21-22', { draft: 'גלים 8-17' })
  }
  check('Acme 9-18, from 18 Orchid 2 hours and Globex an hour', 'Acme 9-18, Orchid 18-20, Globex 20-21')
  check('Acme 9-18 and after dinner Orchid 2 hours and Globex an hour', 'Acme 9-18, Orchid 19-21, Globex 21-22')
  check('גלים 9-18, אחרי שהילדים נרדמו לביא שעתיים ו-Globex שעה', 'גלים 9-18, לביא 19-21, Globex 21-22')
  check('Acme 9-18 and in the evening, Orchid 2 hours, Globex an hour', 'Acme 9-18, Orchid 19-21, Globex 21-22')
  check('Acme 9-17, Orchid and Globex at 19, 2 hours each', 'Acme 9-17, Orchid 19-21, Globex 21-23')
  check('Acme 10-18, Orchid and Globex at 17, an hour each', 'Acme 10-18, Orchid 17-18, Globex 18-19')
  check('Acme 9-18, in the evening Orchid from 19 to 21 and Globex an hour', 'Acme 9-18, Orchid 19-21, Globex 21-22')
  check('Acme 9-18, in the evening Orchid 2 hours and the same for Globex', 'Acme 9-18, Orchid 18-20, Globex 20-22')
  check('Acme 9-17\nIn the evening:\nOrchid 2 hours\nGlobex an hour', 'Acme 9-17, Orchid 18-20, Globex 20-21', { cuts: ['Acme 9-17', 'Orchid 2 hours', 'Globex an hour'] })
  check('Acme 9-18, in the evening Orchid 2 hours and Globex an hour', 'Acme 9-18, Orchid 19-21, Globex 21-22', { cuts: ['Acme 9-18, in the evening', 'Orchid 2 hours', 'Globex an hour'] })
  // The engine left a break between them.
  check('In the evening Acme 2 hours, Orchid an hour and Globex an hour', 'Acme 18-20, Orchid 20:30-21:30, Globex 21:30-22:30')
  check('Acme 9-18, in the evening Orchid 2 hours and Globex an hour', 'Acme 9-18, Orchid 19-21, Globex 21:15-22:15')
  check('בערב גלים שעתיים ולביא שעה', 'גלים 18-20, לביא 20:30-21:30')
  check('מ-17 גלים שעתיים, לביא שעה', 'גלים 17-19, לביא 19:30-20:30')
  check('Acme from 17 for 2 hours, Orchid an hour', 'Acme 17-19, Orchid 19:30-20:30', { wanted: 'Acme 17-19, Orchid 1h' })
  // It is not the one of a report in front of it, or of the next one when it is said for a single report.
  check('Acme 3 hours, Orchid 3 hours, in the evening Globex 2 hours', 'Acme 15-18, Orchid 18-21, Globex 21-23', { wanted: 'Acme 3h, Orchid 3h, Globex 21-23' })
  check('Acme 9-17, Orchid from 18 for 2 hours, Globex an hour', 'Acme 9-17, Orchid 18-20, Globex 20-21', { wanted: 'Acme 9-17, Orchid 18-20, Globex 1h' })
  check('Acme 9-17, 18-20 Orchid, Globex an hour', 'Acme 9-17, Orchid 18-20, Globex 20-21', { wanted: 'Acme 9-17, Orchid 18-20, Globex 1h' })
  check('8-17 Acme, Orchid an hour from 17, Globex an hour', 'Acme 8-17, Orchid 17-18, Globex 18-19', { wanted: 'Acme 8-17, Orchid 17-18, Globex 1h' })
  check('Acme, 9-18, Orchid 19-21, Globex 2 hours', 'Acme 9-18, Orchid 19-21, Globex 21-23', { wanted: 'Acme 9-18, Orchid 19-21, Globex 2h' })
  check('Acme 9-17\nin the evening Orchid 2 hours\nGlobex an hour', 'Acme 9-17, Orchid 18-20, Globex 20-21', { wanted: 'Acme 9-17, Orchid 18-20, Globex 1h' })
  // Everyone has hours of its own, also in front of the name.
  check('17-19, Acme, 20-22, Orchid', 'Acme 17-19, Orchid 20-22')
  check('ב-17, גלים, שעתיים, ב-20, לביא, שעתיים', 'גלים 17-19, לביא 20-22')
  // It was said for one of them. The others stay inside of the day.
  check('Acme from 17 for 3 hours, Orchid 3 hours', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  check('גלים מ-17 3 שעות, לביא 3 שעות', 'גלים 17-20, לביא 20-23', { wanted: 'גלים 17-20, לביא 3h' })
  check('Acme, from 17, 3 hours, Orchid 3 hours', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  check('Acme at 17 for 2 hours, Orchid an hour, Globex an hour', 'Acme 17-19, Orchid 19-20, Globex 20-21', { wanted: 'Acme 17-19, Orchid 1h, Globex 1h' })
  check('Acme 3 hours, at 17, Orchid 3 hours', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  check('Acme, 2 hours, at 17 and Orchid 2 hours', 'Acme 17-19, Orchid 19-21', { wanted: 'Acme 17-19, Orchid 2h' })
  check('גלים, שעתיים, ב-17 ולביא שעתיים', 'גלים 17-19, לביא 19-21', { wanted: 'גלים 17-19, לביא 2h' })
  check('Acme at 16 for an hour, Orchid an hour, Globex 2 hours', 'Acme 16-17, Orchid 17-18, Globex 18-20', { wanted: 'Acme 16-17, Orchid 17-18, Globex 2h' })
  check('Acme 3 hours; Orchid, 2 hours, until 23', 'Acme 17-20, Orchid 21-23', { wanted: 'Acme 3h, Orchid 21-23', cuts: ['Acme 3 hours', 'Orchid, 2 hours, until 23'] })
  check('Acme 3 hours and Orchid 3 hours from 17', 'Orchid 17-20, Acme 20-23', { wanted: 'Orchid 17-20, Acme 3h' })
  check('Acme 3 hours and Orchid 3 hours in the evening', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 3h, Orchid 20-23' })
  check('call with Dana at 10, Acme 3 hours, Orchid 3 hours', 'Acme 15-18, Orchid 18-21', { wanted: 'Acme 15-18, Orchid 3h' })
  check('Acme from 15 for 3 hours, and the same for Orchid', 'Acme 15-18, Orchid 18-21', { wanted: 'Acme 15-18, Orchid 3h' })
  // So do those that only made room for it.
  for (const said of ['Acme 3 hours, Orchid 3 hours\nmove Acme to 17', 'move Acme to 17']) check(said, 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h', draft: 'Acme 9-12, Orchid 12-15', cuts: ['move Acme to 17', ''] })
  // A report that is added does not go on in the evening of the draft.
  check('From 17 Acme 2 hours\nadd Orchid 2 hours', 'Acme 17-19, Orchid 19-21', { wanted: 'Acme 17-19, Orchid 2h', draft: 'Acme 17-19' })
  check('From 17 Acme 2 hours\nmake Acme 3 hours and add Orchid 2 hours', 'Acme 17-20, Orchid 20-22', { wanted: 'Acme 17-20, Orchid 2h', draft: 'Acme 17-19' })
  check('make it 2 hours, and add 2 hours of Acme', 'Acme 17-19, Acme 19-21', { wanted: 'Acme 17-19, Acme 2h', draft: 'Acme 17-20' })
  check('Acme 3 hours\nadd Orchid 8 hours at 9', 'Acme 9-12, Orchid 12-20', { wanted: 'Acme 9-12, Orchid 8h', draft: 'Acme 9-12' })
  // An engine knows who אקמה is, and the app does not.
  check('From 17 אקמה 2 hours, Orchid an hour', 'Acme 17-19, Orchid 19-20', { cuts: ['From 17 אקמה 2 hours', 'Orchid an hour'] })
  check('החל מ-17 אקמה שעתיים, לביא שעה', 'Acme 17-19, לביא 19-20', { cuts: ['החל מ-17 אקמה שעתיים', 'לביא שעה'] })
  check('אקמה from 17 for 3 hours, Orchid 3 hours', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h', cuts: ['אקמה from 17 for 3 hours', 'Orchid 3 hours'] })
  for (const said of ['Orchid ב-17 3 שעות ואקמה 3 שעות', 'Orchid from 17 for 3 hours, אקמה 3 hours']) check(said, 'Orchid 17-20, Acme 20-23', { wanted: 'Orchid 17-20, Acme 3h', cuts: [said, said] })
  check('move Acme to 17', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h', draft: 'Acme 9-12, Orchid 12-15' })
  expect(wrong).toEqual([])
})

test('the end of a sentence and a sign divide the words of two reports as a comma does', () => {
  const { check, wrong } = evenings()
  for (const between of ['. ', '.\n', '! ', '... ', ' - ', ' – ', ' + ', ' / ']) {
    // It was said for one of them.
    check(`Acme from 17 for 3 hours${between}Orchid 3 hours`, 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
    check(`Orchid 3 hours${between}Acme from 17 for 3 hours`, 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
    check(`גלים מ-17 3 שעות${between}לביא 3 שעות`, 'גלים 17-20, לביא 20-23', { wanted: 'גלים 17-20, לביא 3h' })
    check(`לביא 3 שעות${between}בערב גלים שעתיים`, 'גלים 18-20, לביא 20-23', { wanted: 'גלים 18-20, לביא 3h' })
    // Everyone has its own, or it was said for all of them.
    check(`Acme 17 - 19${between}Orchid 19 - 21`, 'Acme 17-19, Orchid 19-21')
    check(`Acme from 17 for 2 hours${between}then Orchid 2 hours`, 'Acme 17-19, Orchid 19-21')
    check(`From 17 Acme 2 hours${between}Orchid 2 hours`, 'Acme 17-19, Orchid 19-21')
    check(`Acme 9-17${between}in the evening: Orchid 2 hours, Globex an hour`, 'Acme 9-17, Orchid 18-20, Globex 20-21')
    check(`Acme 2 hours${between}Orchid 2 hours${between}both in the evening`, 'Acme 18-20, Orchid 20-22')
    check(`גלים שעתיים${between}לביא שעתיים${between}הכל בערב`, 'גלים 18-20, לביא 20-22')
  }
  check('Acme 2 hours, Orchid 2 hours. All in the evening.', 'Acme 18-20, Orchid 20-22')
  check('Acme 2 hours, Orchid 2 hours. In the evening.', 'Acme 18-20, Orchid 20-22')
  check('Acme / Orchid - from 17 - 2 hours each', 'Acme 17-19, Orchid 19-21')
  check('היום 3 שעות גלים בערב ושעתיים לביא', 'גלים 19-22, לביא 22-24', { wanted: 'גלים 19-22, לביא 2h' })
  // A sentence without a customer is about what stands in front of it.
  check('Acme 3 hours. Started at 17. Orchid 3 hours.', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  check('Acme 2 hours\nOrchid 2 hours. In the evening.', 'Orchid 18-20, Acme 20-22', { wanted: 'Orchid 18-20, Acme 2h' })
  // Only what goes on in the same sentence, or behind a colon, is in that evening.
  check('Acme 9-17. In the evening Orchid 2 hours. Globex an hour.', 'Acme 9-17, Orchid 18-20, Globex 20-21', { wanted: 'Acme 9-17, Orchid 18-20, Globex 1h' })
  check('Acme 9-17. In the evening: Orchid 2 hours. Globex an hour.', 'Acme 9-17, Orchid 18-20, Globex 20-21')
  // No end of a sentence, and no sign between two reports.
  check('At 5 p.m. Acme 2 hours, Orchid 2 hours', 'Acme 17-19, Orchid 19-21')
  check('Acme 3 hrs. from 17, Orchid 3 hrs.', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  check('Acme for approx. 3 hours from 17, Orchid 3 hours', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  check('Acme 17 - 19 - Orchid 2 hours', 'Acme 17-19, Orchid 19-21', { wanted: 'Acme 17-19, Orchid 2h' })
  check('Acme 2 hours from 17 - 2 hours of Orchid', 'Acme 17-19, Orchid 19-21', { wanted: 'Acme 17-19, Orchid 2h' })
  check('2 שעות גלים מ-17 - 2 שעות לביא', 'גלים 17-19, לביא 19-21', { wanted: 'גלים 17-19, לביא 2h' })
  check('Acme - from 17 - 3 hours, Orchid - 3 hours', 'Acme 17-20, Orchid 20-23', { wanted: 'Acme 17-20, Orchid 3h' })
  expect(wrong).toEqual([])
})

test('the evening of one task or of one day is not the one of the next, also when both are of one customer', () => {
  const { check, wrong } = evenings([['Design', 'Acme', 'Design'], ['Support', 'Acme', 'Support'], ['Orchid', 'Orchid', 'Migration'], ['עיצוב', 'גלים', 'עיצוב'], ['תמיכה', 'גלים', 'תמיכה']])
  // It was said for one of the two tasks.
  check('Acme design from 17 for 3 hours, support 3 hours', 'Design 17-20, Support 20-23', { wanted: 'Design 17-20, Support 3h' })
  check('Acme design from 17 for 3 hours\nAcme support 3 hours', 'Design 17-20, Support 20-23', { wanted: 'Design 17-20, Support 3h' })
  check('Acme design from 17 for 3 hours and support 3 hours', 'Design 17-20, Support 20-23', { wanted: 'Design 17-20, Support 3h' })
  check('Acme support 3 hours, in the evening design 2 hours', 'Design 18-20, Support 20-23', { wanted: 'Design 18-20, Support 3h' })
  check('Acme: design in the evening 2 hours, support 3 hours', 'Design 18-20, Support 20-23', { wanted: 'Design 18-20, Support 3h' })
  check('גלים עיצוב מ-17 3 שעות, תמיכה 3 שעות', 'עיצוב 17-20, תמיכה 20-23', { wanted: 'עיצוב 17-20, תמיכה 3h' })
  check('גלים תמיכה 3 שעות, בערב עיצוב שעתיים', 'עיצוב 18-20, תמיכה 20-23', { wanted: 'עיצוב 18-20, תמיכה 3h' })
  check('Acme support from 17 for 2 hours, talked about the design, design 2 hours', 'Support 17-19, Design 19-21', { wanted: 'Support 17-19, Design 2h' })
  // An engine took the hour for the other one. The one that the words give it to keeps it.
  check('Acme design 9-12, support 12-14\nmove support to 17', 'Support 17-19, Design 19-22', { wanted: 'Support 17-19, Design 3h', draft: 'Design 9-12, Support 12-14' })
  check('Acme design 9-12\nmove the design to 17 and add support 2 hours', 'Design 17-20, Support 20-22', { wanted: 'Design 17-20, Support 2h', draft: 'Design 9-12' })
  // It was said for both of them.
  check('Acme from 17: design 2 hours, support 2 hours', 'Design 17-19, Support 19-21')
  check('In the evening Acme design 2 hours, support 2 hours', 'Design 18-20, Support 20-22')
  check('Acme design and support from 17, 2 hours each', 'Design 17-19, Support 19-21')
  check('Acme design 2 hours, support 2 hours, both in the evening', 'Design 18-20, Support 20-22')
  check('Acme design from 17 for 2 hours, then support 2 hours', 'Design 17-19, Support 19-21')
  check('Orchid 9-17, in the evening Acme design 2 hours and support an hour', 'Orchid 9-17, Design 18-20, Support 20-21')
  check('גלים: בערב עיצוב שעתיים ותמיכה שעה', 'עיצוב 18-20, תמיכה 20-21')
  check('מ-17 גלים עיצוב שעתיים, תמיכה שעה', 'עיצוב 17-19, תמיכה 19-20')
  check('Acme design 17-19, support 19-21', 'Design 17-19, Support 19-21')
  check('Acme design 9-12, support 12-14\nmove both to 17', 'Design 17-20, Support 20-22', { draft: 'Design 9-12, Support 12-14' })
  // It was said for one of the two days, however the day is written.
  for (const [one, two] of [['Tuesday', 'Wednesday'], ['22.12', '23.12'], ['Dec 22', 'Dec 23'], ['Tuesday 22.12', 'Wednesday 23.12'], ['On the 22nd', 'on the 23rd']]) {
    check(`${one} Acme design 18-20, ${two} Acme design 3 hours`, 'Design 18-20@22, Design 18-21@23', { wanted: 'Design 18-20@22, Design 3h@23' })
    check(`${one} Acme design from 18 for 2 hours, ${two} 3 hours`, 'Design 18-20@22, Design 18-21@23', { wanted: 'Design 18-20@22, Design 3h@23' })
    check(`${one}:\nAcme design 18-20\nOrchid 2 hours\n${two}:\nAcme design 3 hours`, 'Design 18-20@22, Orchid 20-22@22, Design 18-21@23', { wanted: 'Design 18-20@22, Orchid 2h@22, Design 3h@23' })
  }
  for (const [one, two] of [['ביום שלישי', 'ביום רביעי'], ['22.12', '23.12'], ['ב-22 לחודש', 'ב-23 לחודש'], ['ב-22 בדצמבר', 'ב-23 בדצמבר']]) {
    check(`${one} גלים עיצוב בערב שעתיים, ${two} גלים עיצוב 3 שעות`, 'עיצוב 18-20@22, עיצוב 18-21@23', { wanted: 'עיצוב 18-20@22, עיצוב 3h@23' })
    check(`${one} גלים עיצוב 18-20\n${two} גלים עיצוב 3 שעות`, 'עיצוב 18-20@22, עיצוב 18-21@23', { wanted: 'עיצוב 18-20@22, עיצוב 3h@23' })
  }
  check('Acme design 18-20 on Tuesday, Orchid 3 hours, support 2 hours on Wednesday', 'Design 18-20@22, Orchid 20-23@22, Support 18-20@23', { wanted: 'Design 18-20@22, Orchid 3h@22, Support 2h@23' })
  check('Acme Tuesday design 18-20, support 2 hours, Wednesday design 3 hours', 'Design 18-20@22, Support 20-22@22, Design 18-21@23', { wanted: 'Design 18-20@22, Support 2h@22, Design 3h@23' })
  check('Acme design 18-20 on Tuesday\non Wednesday 3 hours', 'Design 18-20@22, Design 18-21@23', { wanted: 'Design 18-20@22, Design 3h@23', draft: 'Design 18-20@22' })
  // It was said for each of these days.
  check('Monday to Wednesday Acme design 17-20', 'Design 17-20@21, Design 17-20@22, Design 17-20@23')
  check('On Monday and on Tuesday Acme design from 18 for 2 hours', 'Design 18-20@21, Design 18-20@22')
  check('Acme design from 18 for 2 hours on Monday, Tuesday and Wednesday', 'Design 18-20@21, Design 18-20@22, Design 18-20@23')
  check('Every day this week in the evening Acme design 2 hours', 'Design 18-20@21, Design 18-20@22, Design 18-20@23')
  check('Every day this week Acme design 17-20, on Tuesday only 2 hours', 'Design 17-20@21, Design 17-19@22, Design 17-20@23')
  check('In the evening: Monday Acme design 2 hours, Tuesday Acme design 3 hours', 'Design 18-20@21, Design 18-21@22')
  check('Acme design from 18: Monday 2 hours, Tuesday 3 hours', 'Design 18-20@21, Design 18-21@22')
  check('Acme design on Monday 2 hours, on Tuesday 3 hours, both in the evening', 'Design 18-20@21, Design 18-21@22')
  check('Acme design 18-20 on Monday and the same on Tuesday', 'Design 18-20@21, Design 18-20@22')
  check('מיום שני עד יום רביעי גלים עיצוב 17-20', 'עיצוב 17-20@21, עיצוב 17-20@22, עיצוב 17-20@23')
  check('ב-21 וב-22 לחודש גלים עיצוב מ-17 3 שעות', 'עיצוב 17-20@21, עיצוב 17-20@22')
  check('מה-21 לחודש עד 23 לחודש גלים עיצוב 17-20', 'עיצוב 17-20@21, עיצוב 17-20@22, עיצוב 17-20@23')
  check('כל יום השבוע גלים עיצוב בערב שעתיים', 'עיצוב 18-20@21, עיצוב 18-20@22, עיצוב 18-20@23')
  check('21.12 גלים עיצוב 18-20\n22.12 כנ״ל', 'עיצוב 18-20@21, עיצוב 18-20@22')
  expect(wrong).toEqual([])
})

test('an evening that was named stays, whatever stands around it', () => {
  type Part = [string, string, string?, Partial<StepRow>?]
  type More = Parameters<typeof rowsOf>[3] & { on?: typeof facts; kind?: Step['kind']; date?: string }
  const free = '2026-12-23', times = (said: string, parts: Part[], more: More = {}) =>
    rowsOf(step({ kind: more.kind ?? 'report', rows: parts.map(([own, at, date, rest]) => row({ said: own, date: date ?? free, from: at.split('-')[0], to: at.split('-')[1], ...rest })) }), more.on ?? facts, said, more)
      .map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  const stay = (said: string, at: string, more: More = {}) => expect(times(said, [[more.kind === 'change' ? '' : said, at, more.date]], more), said).toEqual([at])
  // The word behind the hour looks like many things, but it is the name of the customer or the work.
  for (const said of ['אתמול ב-5 גלים שעתיים', 'אתמול מ-17 גלים שעתיים', 'אתמול משעה 17 גלים שעתיים', 'Northwind yesterday from 5 fixing bugs, 2 hours', 'Northwind yesterday at 5 this and that, 2 hours', 'Northwind at 5pm status call, 2 hours', 'גלים בשעה 5 דוחות חודשיים, שעתיים']) stay(said, '17:00-19:00')
  stay('Northwind yesterday at 7 pm status call, 1 hour', '19:00-20:00')
  // It is moved to an hour, so that is where it begins.
  const nine = know([draftRow(free, '09:00', '12:00', 'r-104', 'x')])
  for (const said of ['תזיז את גלים מ-9 ל-17', 'move it to 17:00', 'push it to 5pm', 'change the start to 17:00', 'תעביר ל-17:00']) stay(said, '17:00-20:00', { on: nine, kind: 'change' })
  // Without any word that moves something it is an end.
  expect(times('Northwind 3 hours, due to 17:00', [['Northwind 3 hours, due to 17:00', '17:00-20:00']])).toEqual([180])
  // An hour of twelve that is said in full, and one that is the whole answer.
  for (const said of ['אתמול גלים התחלתי 10 סיימתי 8', 'Northwind yesterday started 10 finished 8', 'גלים מ-10 עד השעה 8', 'Northwind, start 10, end 8']) stay(said, '10:00-20:00')
  for (const said of ['גלים בסביבות 5, 3 שעות', 'גלים 5 אחה"צ, 3 שעות', 'Northwind about 5, 3 hours', 'Northwind 5 in the afternoon, 3 hours', 'גלים אחרי השעה 5, 3 שעות']) stay(said, '17:00-20:00')
  for (const answer of ['5', 'at 5', '17']) expect(times(`Northwind yesterday 3 hours\n${answer}`, [[answer, '17:00-20:00']]), answer).toEqual(['17:00-20:00'])
  // Late work, not late payments.
  for (const said of ['yesterday worked late northwind 3 hours', 'Northwind 3 hours yesterday, worked late due to the outage', 'late call with the US team yesterday, Northwind 3 hours', 'overnight deployment for Northwind, 3 hours', 'end of day release, Northwind 3 hours']) stay(said, '18:00-21:00')
  for (const said of ['Northwind 3 hours, late payments', 'Northwind 3 hours, overnight job', 'Northwind 3 hours, end of day report', 'Northwind 3 hours, overtime rules']) expect(times(said, [[said, '18:00-21:00']]), said).toEqual([180])
  // How far it moves, also with the name in between and with a half behind the hour.
  const three = know([draftRow(free, '15:00', '18:00', 'r-103', 'x')])
  for (const said of ['push Northwind two hours', 'push Northwind by two hours', 'two hours later']) stay(said, '17:00-20:00', { on: three, kind: 'change' })
  for (const said of ['an hour and a half later', 'push it an hour and a half']) stay(said, '16:30-19:30', { on: three, kind: 'change' })
  // A meeting that began at another time than the calendar has.
  const { ctx, ...rest } = source(), sync = { date: '2026-12-27', from: '17:30', to: '18:30', subject: 'Weekly sync', customer: 'Northwind', logged: false, key: 'k1' }
  const met = writeFacts({ ...rest, ctx: { ...ctx, toReport: month => month === '2026-12' ? [sync] : [] } }), meeting = { meeting: 'm1', task: '' }
  for (const [said, at] of [['log the weekly sync, it started an hour later', '18:30-19:30'], ['the weekly sync was moved to 19:00, log it', '19:00-20:00'], ['log the weekly sync', '17:30-18:30']] as const) expect(times(said, [[said, at, sync.date, meeting]], { on: met }), said).toEqual([at])
  expect(times('log the weekly sync', [['log the weekly sync', '19:00-20:00', sync.date, meeting]], { on: met })).toEqual(['17:30-18:30'])
  // It goes to another day and gets another length, and still begins when it began.
  const evening = know([draftRow('2026-12-27', '18:00', '20:00', 'r-101', 'x')])
  for (const said of ['that was yesterday, and it took 3 hours', 'זה היה אתמול, 3 שעות']) stay(said, '18:00-21:00', { on: evening, kind: 'change', date: '2026-12-26' })
  // Behind the report of another customer.
  const two = know([draftRow(free, '17:00', '19:00', 'r-103', 'x')])
  for (const said of ['add Acme 2 hours right after', 'add Acme 2 hours after Northwind', 'and then Acme 2 hours']) expect(times(said, [['', '17:00-19:00', free], [said, '19:00-21:00', free, { task: 't1' }]], { on: two, kind: 'change' }), said).toEqual(['17:00-19:00', '19:00-21:00'])
  // From noon is a start.
  for (const said of ['Northwind yesterday from noon, 7 hours', 'אתמול מהצהריים 7 שעות גלים', 'Northwind since midday, 7 hours']) stay(said, '12:00-19:00')
})

test('changes of several reports of one customer do not share their hours: each has those of its task and its day', () => {
  const many = [...routes, route(105, 'גלים', 'הגירה', 'עיצוב')], { ctx, ...rest } = source()
  const day = (date: string, ...tasks: number[]) => ({ date, target: 540, holiday: false, reports: tasks.map((task, i) => report(date, i, task, ['09:00', '11:00', '14:00'][i], ['11:00', '14:00', '15:00'][i], [120, 180, 60][i], 'x')) })
  // r1 design and r2 support on Monday, r3 design on Tuesday, r4 בדיקות and r5 עיצוב on Wednesday.
  const on = writeFacts({ ...rest, ctx, routes: many, months: { '2026-12': [day('2026-12-21', 101, 102), day('2026-12-22', 101), day('2026-12-23', 104, 105)] } })
  const at = (said: string, ...edits: [report: string, hours: string, more?: Partial<StepEdit>][]) => {
    const { requests } = editsOf(step({ kind: 'edit', edits: edits.map(([report, hours, more]) => edit({ report, from: hours.split('-')[0], to: hours.split('-')[1], ...more })) }), on, said)
    return requests.flatMap(({ exact }) => exact!).map(({ from, to, minutes }) => from || to ? `${from}-${to}` : minutes)
  }
  const evening: [string, string][] = [['r1', '18:00-20:00'], ['r2', '20:00-23:00']]
  for (const said of ['Monday: Acme design was in the evening, 2 hours, Acme support was 3 hours', 'Monday: Acme support was 3 hours, Acme design was in the evening, 2 hours', 'On Monday Acme design was 2 hours in the evening and Acme support 3 hours',
    'Acme design was in the evening, 2 hours. Acme support was 3 hours', 'Acme design 2 hours, in the evening, Acme support 3 hours', 'Acme: design in the evening, 2 hours, support 3 hours', 'Acme design 18-20\nAcme support 3 hours'])
    expect(at(said, ...evening), said).toEqual(['18:00-20:00', 180])
  for (const said of ['ביום רביעי גלים בדיקות היה בערב, שעתיים, גלים עיצוב 3 שעות', 'גלים עיצוב 3 שעות, גלים בדיקות בערב שעתיים'])
    expect(at(said, ['r4', '18:00-20:00'], ['r5', '20:00-23:00']), said).toEqual(['18:00-20:00', 180])
  for (const said of ['Acme design on Monday was in the evening, 2 hours, on Tuesday 3 hours', 'Tuesday Acme design 3 hours, Monday Acme design in the evening 2 hours', 'Acme on 21.12 was from 18 to 20, on 22.12 3 hours'])
    expect(at(said, ['r1', '18:00-20:00'], ['r3', '20:00-23:00']), said).toEqual(['18:00-20:00', 180])
  // The task that it goes to is one of its own.
  expect(at('Acme design of Monday goes to triage in the evening, 2 hours, Acme support was 3 hours', ['r1', '18:00-20:00', { task: 't3' }], ['r2', '20:00-23:00'])).toEqual(['18:00-20:00', 180])
  // What is said about both of them stays, and so do hours that were named, whatever the engine took for the report.
  for (const said of ['Acme design 2 hours and Acme support 3 hours, both in the evening', 'In the evening: Acme design 2 hours, Acme support 3 hours', 'Acme from 18: design 2 hours, support 3 hours', 'Acme design 18-20, Acme support 20-23',
    'Acme support 18-20, Acme design 20-23', 'both Acme reports of Monday were in the evening, 2 hours and 3 hours', 'Acme design 2 hours, Acme support 3 hours, in the evening'])
    expect(at(said, ...evening), said).toEqual(['18:00-20:00', '20:00-23:00'])
})
test('the hours of a change in HRS count when they were named anywhere in the request', async () => {
  const at = (said: string, more: Partial<StepEdit>, words = said) => { const { rows, requests } = editsOf(step({ kind: 'edit', edits: [edit(more)] }), facts, said, words), [{ from, to, minutes, loose }] = requests[0]?.exact ?? [{ ...rows[0], minutes: rows[0].durationMinutes ?? 0 }]
    return from || to ? `${from}-${to}${loose ? ' loose' : ''}` : `${minutes}${loose ? ' loose' : ''}` }
  // r1 is Acme on Monday from 09:00 to 13:30.
  expect(at('Support', { from: '17:00', to: '20:00' }, 'change the Acme report of Monday to 17-20\nSupport')).toBe('17:00-20:00')
  expect(at('Acme 17-20\nגלים 9-12', { from: '17:00', to: '20:00' })).toBe('17:00-20:00')
  // The hours of one report say nothing about another one.
  expect(at('Acme 5 hours\nגלים 17-22', { from: '17:00', to: '22:00' })).toBe('300')
  // It goes to that customer.
  expect(at('Monday morning was גלים 17-22', { from: '17:00', to: '22:00', task: 't4' })).toBe('17:00-22:00')
  expect(at('make it 5 hours', { from: '14:00', to: '19:00' })).toBe('300')
  expect(at('make it 3 hours', { from: '06:00', to: '09:00' })).toBe('180')
  expect(at('make it 3 hours from 6', { from: '06:00', to: '09:00' })).toBe('06:00-09:00')
  // It is moved to an hour, and its end is told with other words.
  for (const verb of ['Update', 'Switch', 'Correct', 'Bring']) expect(at(`${verb} the Acme report of Monday to 5pm`, { from: '17:00' }), verb).toBe('17:00-')
  expect(at('Update the Acme report of Monday to 7am', { from: '07:00', to: '11:30' })).toBe('07:00-11:30')
  for (const said of ['move the Acme report of Monday to 17:00', 'push the Acme report of Monday to 17:00', 'תעביר את Acme של יום שני ל-17:00']) expect(at(said, { from: '17:00' }), said).toBe('17:00-')
  for (const said of ['תאריך את הדיווח של יום שני עד השעה 8', 'Monday finished at 8', 'יום שני סיימתי 8']) expect(at(said, { to: '20:00' }), said).toBe('-20:00')
  // The comment of the report has the name of another customer.
  const met = [report('2026-12-21', 0, 101, '09:00', '10:00', 60, 'Meeting with Northwind')], { ctx, ...rest } = source(), other = writeFacts({ ...rest, ctx, months: { '2026-12': [{ date: '2026-12-21', target: 540, holiday: false, reports: met }] } })
  const moved = 'change the meeting with Northwind on Monday to 19-20'
  expect(editsOf(step({ kind: 'edit', edits: [edit({ from: '19:00', to: '20:00' })] }), other, moved).requests[0].exact![0]).toMatchObject({ from: '19:00', to: '20:00' })
  // To another part of the day.
  expect(at('move the Acme report of Monday to the morning', { from: '07:00', to: '11:30' })).toBe('09:00-13:30')
  expect(at('move the Acme report of Monday to the afternoon', { from: '14:30', to: '19:00' })).toBe('13:30-18:00')
  // Its times are not known here, so the form ends it at six.
  expect(at('Northwind was 5 hours', { report: 'r3', from: '14:00', to: '19:00' })).toBe('300')
  // On another day, at a time that nobody named: after six it keeps its own hours instead, and where it stands it may lie over others.
  expect(at('move the Acme report to Sunday', { date: '2026-12-20', from: '14:00' })).toBe('09:00-13:30 loose')
  expect(at('move the Acme report to Sunday', { date: '2026-12-20', from: '10:00', to: '14:30' })).toBe('10:00-14:30 loose')
  expect(at('move the Acme report to Sunday from 14:00', { date: '2026-12-20', from: '14:00' })).toBe('14:00-18:30')
  expect(at('move the Acme report to Sunday', { date: '2026-12-20' })).toBe('09:00-13:30 loose')
  // The whole way: the engine asks which report is meant, and the answer has no hours.
  const steps = [step({ kind: 'ask', text: 'Which one?', choices: ['Design sync', 'Support'] }), step({ kind: 'edit', edits: [edit({ from: '17:00', to: '20:00' })] })]
  const way = { source: source(), doing: () => {}, current: () => true, turn: async () => ({ step: steps.shift()! }) }
  const asked = await say('change the Acme report of Monday to 17-20', null, way), answered = 'talk' in asked ? await say('Design sync', asked.talk, way) : asked
  expect('said' in answered && answered.said.kind === 'edits' && answered.said.requests[0].exact![0]).toMatchObject({ from: '17:00', to: '20:00' })
})

test('one more of the same is no repeat, and a report that only lost its time is not asked about again', () => {
  const day = { '2026-12-20': { occupied: [{ taskId: 103, from: '09:00', to: '11:00', minutes: 120, comment: 'standup' }] } }
  const seen = (said: string, more: Partial<StepRow>, held: Parameters<typeof checked>[1] = day) => review(checked(newBatch(made([{ said, comment: 'standup', ...more }], said)), held, routes, () => 0), routes).view.map(({ it, off }) => `${it.from}-${it.to} ${it.on ? 'on' : off}`)
  for (const said of ['two more hours of Northwind, standup', 'another 2 hours Northwind, standup', 'עוד שעתיים נורת\'ווינד, standup', 'נורת\'ווינד 2 שעות נוספות, standup']) {
    expect(seen(said, { from: '11:00', to: '13:00' }), said).toEqual(['11:00-13:00 on'])
    expect(seen(said, { from: '', to: '', minutes: 120 }), said).toEqual(['11:00-13:00 on'])
  }
  expect(seen('Northwind 2 hours, standup', { from: '11:00', to: '13:00' })).toEqual(['11:00-13:00 already in HRS'])
  // The work itself can be done once more.
  for (const comment of ['בדקתי עוד פעם את הדשבורד', 'דוח שעות נוספות', 'another report for the board', 'checked it for another hour'])
    expect(seen(`נורת'ווינד שעתיים, ${comment}`, { from: '11:00', to: '13:00', comment }, { '2026-12-20': { occupied: [{ ...day['2026-12-20'].occupied[0], comment }] } }), comment).toEqual(['11:00-13:00 already in HRS'])
  expect(seen('another 2 hours Northwind, another report for the board', { from: '11:00', to: '13:00', comment: 'another report for the board' }, { '2026-12-20': { occupied: [{ ...day['2026-12-20'].occupied[0], comment: 'another report for the board' }] } })).toEqual(['11:00-13:00 on'])
  // The engine moves a report of the draft into the evening to make room. Only its time is open now.
  const on = know([draftRow('2026-12-20', '09:00', '12:00', 'r-101', 'slides', { suggested: true })])
  const [moved] = rowsOf(step({ kind: 'change', rows: [row({ task: 't1', comment: 'slides', from: '18:00', to: '21:00' }), row({ said: 'add גלים 9-12', task: 't4' })] }), on, 'Acme 3 hours, slides\nadd גלים 9-12', { now: 'add גלים 9-12' })
  expect(moved).toMatchObject({ from: '', to: '', durationMinutes: 180, routeId: 'r-101' })
  expect(moved.guessed).toBeUndefined()
})

test('a named hour is never taken for something else', () => {
  type Part = [string, string, string?]
  const times = (said: string, parts: Part[], more: { on?: typeof facts; kind?: Step['kind']; lately?: string; now?: string; tables?: Table[] } = {}) =>
    rowsOf(step({ kind: more.kind ?? 'report', rows: parts.map(([own, at, date]) => row({ said: own, date: date ?? '2026-12-20', from: at.split('-')[0], to: at.split('-')[1] })) }), more.on ?? facts, said, more)
      .map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  const stay = (said: string, parts: Part[], more: Parameters<typeof times>[2] = {}) => expect(times(said, parts, more), said).toEqual(parts.map(([, at]) => at))
  // A word that ends like "ה-13", and Thursday.
  for (const said of ['פגישה עם משה 8-9', 'שיחה עם שלמה 8-9 נורת\'ווינד', 'יום ה 8-9 נורת\'ווינד', 'ביום ה 8 עד 9 נורת\'ווינד', 'פגישה עם משה 8, שעה אחת']) stay(said, [[said, '08:00-09:00']])
  const half = 'ימים א-ה 8-17 חצי נורת\'ווינד וחצי גלים'
  stay(half, [[half, '08:00-12:30'], [half, '12:30-17:00'], [half, '08:00-12:30', '2026-12-21'], [half, '12:30-17:00', '2026-12-21']])
  for (const said of ['נורת\'ווינד מה-13 לחודש 5 שעות', 'נורת\'ווינד ב-ה 13, 5 שעות', 'נורת\'ווינד מה13 עד ה17, 5 שעות']) expect(times(said, [[said, '17:42-22:42']]), said).toEqual([300])
  // The day is the heading of a list.
  for (const day of ['21.12:', '21/12:', 'Dec 21:', 'on the 21st:', 'ה-21:']) expect(times(`${day}\nNorthwind 3 hours`, [['Northwind 3 hours', '18:00-21:00']]), day).toEqual([180])
  // The hours stand in front of the date.
  for (const said of ['Northwind 8-17 Dec 23', 'נורת\'ווינד 8-17, 23 בדצמבר', 'נורת\'ווינד 8-17, 13-17 לחודש', 'Northwind 8h-17h', 'Northwind 8:00h-17:00h', 'Northwind 08:00:00 17:00:00', 'Northwind 8 to 17, Dec 23']) stay(said, [[said, '08:00-17:00']])
  stay('Northwind 7-4 December 23rd', [['Northwind 7-4 December 23rd', '07:00-16:00']])
  stay('Northwind and Acme 8-17 Dec 23, half each', [['Northwind and Acme 8-17 Dec 23, half each', '08:00-12:30'], ['Northwind and Acme 8-17 Dec 23, half each', '12:30-17:00']])
  expect(times('8-17 Dec Northwind 5 hours a day', [['8-17 Dec Northwind 5 hours a day', '17:42-22:42']])).toEqual([300])
  // What follows the days is a length and no day.
  for (const length of ['Dec 4.5 hours a day', 'Dec 4,5 h', 'בדצמבר 4.5 שעות ביום', 'בדצמבר 4.5 שע ביום', 'לחודש 4.5 שעות', 'Dec, 4.5 hours'])
    expect(times(`Northwind 13-17 ${length}`, [[`Northwind 13-17 ${length}`, '17:42-22:12'], [`Northwind 13-17 ${length}`, '08:12-12:42', '2026-12-23']]), length).toEqual([270, 270])
  expect(times('Northwind 13-17 Dec 5 full days', [['Northwind 13-17 Dec 5 full days', '09:42-18:42']])).toEqual([540])
  // A list of notes, and a quarter to eight.
  const notes = '8:30: Northwind\n9:00: Acme\n13:00: גלים'
  stay(notes, [['8:30: Northwind', '08:30-09:00'], ['9:00: Acme', '09:00-13:00'], ['13:00: גלים', '13:00-17:00']])
  stay('מ-8: נורת\'ווינד 3 שעות, גלים שעתיים', [['מ-8: נורת\'ווינד 3 שעות', '08:00-11:00'], ['גלים שעתיים', '11:00-13:00']])
  stay('ברבע ל-8 נורת\'ווינד, שעה', [['ברבע ל-8 נורת\'ווינד, שעה', '07:45-08:45']])
  // A shorter day keeps the start of the others, and what follows a break is still behind it.
  stay('Sunday to Tuesday 8-17 Northwind, on Tuesday only 6 hours', [['Sunday to Tuesday 8-17 Northwind', '08:00-17:00'], ['Sunday to Tuesday 8-17 Northwind', '08:00-17:00', '2026-12-21'], ['on Tuesday only 6 hours', '08:00-14:00', '2026-12-22']])
  stay('17-19 נורת\'ווינד, חצי שעה הפסקה, גלים שעתיים', [['17-19 נורת\'ווינד', '17:00-19:00'], ['חצי שעה הפסקה, גלים שעתיים', '19:30-21:30']])
  // The night and the early morning.
  for (const said of ['תקלה לפנות בוקר, שעתיים נורת\'ווינד', 'נורת\'ווינד לפנות בוקר']) stay(said, [[said, '04:00-06:00']])
  for (const said of ['תורנות לילה נורת\'ווינד', 'נורת\'ווינד במוצאי שבת', 'נורת\'ווינד במוצ"ש', 'Northwind on the late shift', 'שבת ערב נורת\'ווינד', 'נורת\'ווינד לקראת ערב']) stay(said, [[said, '19:00-23:00']])
  // The list as the app shows it has both times in one cell.
  const list = { title: '', head: ['Day', 'Time', 'Project', 'Task', 'Comment', 'Hours'], rows: [['Thu 3 Dec', '08:00–17:00', 'Northwind / Core', 'Triage', 'x', '9:00']], total: [], notes: [] }
  for (const said of ['log them today as well', 'תרשום את זה גם להיום']) stay(said, [[said, '08:00-17:00']], { tables: [list] })
  // A change moves a report, whatever the word for it is. One that comes on top of it is not moved.
  const change = (was: string, said: string, parts: Part[]) => times(said, parts, { on: know(was.split(' ').map(at => draftRow('2026-12-20', at.split('-')[0], at.split('-')[1], 'r-103', 'x', { suggested: true }))), kind: 'change' })
  for (const move of ['הכל שעה קודם', 'an hour sooner', 'start when the others start']) expect(change('09:00-18:00', `Northwind all day\n${move}`, [['', '08:00-17:00']]), move).toEqual(['08:00-17:00'])
  for (const pause of ['תוסיף הפסקה של חצי שעה ביניהם', 'add a half-hour break between them'])
    for (const at of ['12:30-18:30', '12:30-18:00']) expect(change('09:00-12:00 12:00-18:00', `Northwind 3 hours, Acme 6 hours\n${pause}`, [['', '09:00-12:00'], ['', at]]), pause).toEqual(['09:00-12:00', at])
  expect(change('09:00-12:00', 'Northwind 3 hours\nadd Acme, 3 hours', [['', '09:00-12:00'], ['add Acme, 3 hours', '18:20-21:20']])).toEqual([180, '09:00-12:00'])
  expect(change('09:00-12:00', 'Northwind 3 hours\nat random hours please', [['', '18:20-21:20']])).toEqual([180])
  // Other hours were asked for, but nobody said these.
  for (const other of ['not the same hours every day', 'שלא יהיו אותן שעות כל יום', 'תגוון את השעות', 'vary the start', 'תשנה את השעות', 'make the hours look more natural'])
    expect(times(`Northwind 5 hours a day\n${other}`, [['', '17:42-22:42'], ['', '08:17-13:17', '2026-12-23']], { kind: 'change', on: know(['2026-12-20', '2026-12-23'].map(date => draftRow(date, '09:00', '14:00', 'r-103', 'x', { suggested: true }))) }), other).toEqual([300, 300])
})

test('the same once more has the hours of the step before, as long as somebody named them', () => {
  const engine = (rows: Partial<StepRow>[], kind: Step['kind'] = 'report') => ({ from: 'engine' as const, text: JSON.stringify(step({ kind, rows: rows.map(row) })) }), person = (text: string) => ({ from: 'person' as const, text })
  const again = (turns: Turn[]) => {
    const last = JSON.parse(turns[turns.length - 1].text) as Step
    return rowsOf(last, facts, turns.flatMap(({ from, text }) => from === 'person' ? [text] : []).join('\n'), heardIn(turns)).map(({ from, to, durationMinutes }) => from ? `${from}-${to}` : durationMinutes)
  }
  const same = (first: string, at: string) => {
    const [from, to] = at.split('-')
    return again([person(first), engine([{ date: '2026-12-03', said: first, from, to }]), person('אותו דבר ב-4.12'), engine([{ date: '2026-12-04', said: 'אותו דבר ב-4.12', from, to }])])
  }
  expect(same('3.12 נורת\'ווינד 8-17', '08:00-17:00')).toEqual(['08:00-17:00'])
  expect(same('3.12 נורת\'ווינד מ-19:00 שעתיים', '19:00-21:00')).toEqual(['19:00-21:00'])
  expect(same('3.12 נורת\'ווינד 5 שעות', '17:42-22:42')).toEqual([300])
  // Only one of the two had hours. The app has drawn the others.
  const two = (date: string, said: string): Partial<StepRow>[] => [{ date, said, from: '09:00', to: '12:00' }, { date, said, task: 't1', from: '17:42', to: '22:42' }]
  const mixed = [person('3.12 Northwind 9-12 and Acme 5 hours'), engine(two('2026-12-03', '3.12 Northwind 9-12 and Acme 5 hours')), person('the same for Dec 4'), engine(two('2026-12-04', 'the same for Dec 4'))]
  expect(again(mixed)).toEqual([300, '09:00-12:00'])
  // An hour less keeps the start that was named.
  expect(again([person('3.12 Northwind 8-17'), engine([{ date: '2026-12-03', from: '08:00', to: '17:00' }]), person('the same for Dec 4, but an hour less'), engine([{ date: '2026-12-04', from: '08:00', to: '16:00' }])])).toEqual(['08:00-16:00'])
  // The hours stood beside a question, and only a day comes after the answer.
  for (const go of ['ok, log it on 3.12', 'log it on Dec 3', 'תרשום את זה ב-3 בדצמבר'])
    expect(again([person('I worked 8-17 on Northwind, how many hours am I missing?'), { from: 'engine', text: JSON.stringify(step({ kind: 'answer', text: '9:00' })) }, person(go), engine([{ date: '2026-12-03', said: go, from: '08:00', to: '17:00' }])]), go).toEqual(['08:00-17:00'])
  // Also after a change, and with something else in between.
  expect(again([person('3.12 Northwind all day'), engine([{ date: '2026-12-03', from: '09:00', to: '18:00' }]), person('make it 7 to 16'), engine([{ date: '2026-12-03', from: '07:00', to: '16:00' }], 'change'),
    person('how many hours is that?'), { from: 'engine', text: JSON.stringify(step({ kind: 'answer', text: '9:00' })) }, person('the same for Dec 4'), engine([{ date: '2026-12-04', said: 'the same for Dec 4', from: '07:00', to: '16:00' }])])).toEqual(['07:00-16:00'])
})

test('at random hours several reports of one day are drawn as well, and in their order otherwise', () => {
  const starts = (said: string) => {
    const batch = newBatch(rowsOf(step({ rows: ['2026-12-20', '2026-12-23'].flatMap(date => [120, 180].map(minutes => row({ said, date, from: '', to: '', minutes }))) }), facts, said))
    return checked(batch, { '2026-12-20': 'free', '2026-12-23': 'free' }, routes, () => 0.5).items.map(({ from, to }) => `${from}-${to}`)
  }
  expect(starts('Northwind 2 hours and 3 hours on Sunday and Wednesday')).toEqual(['09:00-11:00', '11:00-14:00', '09:00-11:00', '11:00-14:00'])
  const drawn = starts('Northwind 2 hours and 3 hours on Sunday and Wednesday at random hours')
  expect(drawn).not.toContain('09:00-11:00')
  expect(new Set(drawn).size).toBe(4)
  for (const at of drawn) expect(at >= '09:00' && at.slice(6) <= '18:00', at).toBe(true)
})

test('a customer without a task is a choice between the tasks of that customer, never another one', () => {
  const said = 'Acme 9-12'
  expect(wrong([{ said, task: '', customer: 'Acme Labs' }], said)).toBe('')
  expect(made([{ said, task: '', customer: 'acme labs' }], said)[0]).toMatchObject({ routeId: '', customerName: 'Acme Labs', candidateIds: ['r-101', 'r-102'] })
  // The only task of a customer is no question.
  expect(made([{ said: 'Northwind', task: '', customer: 'Northwind' }], 'Northwind')[0]).toMatchObject({ routeId: 'r-103' })
  const batch = checked(newBatch(made([{ said, task: '', customer: 'Acme Labs' }], said)), { '2026-12-20': 'free' }, routes)
  expect(review(batch, routes)).toMatchObject({ hint: 'Choose the task above.', groups: [{ name: 'Acme Labs', options: [{ id: 'r-101' }, { id: 'r-102' }] }] })
  // A name that nobody knows is told once, and then stands on the row as it was said.
  expect(wrong([{ said: 'Contoso 9-12', task: '', customer: 'Contoso' }], 'Contoso 9-12')).toContain('"Contoso" is no customer of the facts')
  expect(wrong([{ said: 'Contoso 9-12', task: '', customer: 'Contoso' }], 'Contoso 9-12', { again: true })).toBe('')
  expect(made([{ said: 'Contoso 9-12', task: '', customer: 'Contoso' }], 'Contoso 9-12')[0]).toMatchObject({ routeId: '', aliasSource: 'Contoso' })
})

test('a task of another customer than the one who was named is refused, and then marked', () => {
  const said = 'Northwind 9-12'
  expect(wrong([{ said, task: 't1' }], said)).toContain('which names Northwind. t1 is a task of Acme Labs')
  expect(wrong([{ said, task: 't1' }], said, { again: true })).toBe('')
  expect(made([{ said, task: 't1' }], said)[0]).toMatchObject({ routeId: 'r-101', guessed: ['task'] })
  // The app does not know every way to write a name. It knows גלים here, which has its row, and it does not take the other one for a mistake.
  const both = "חצי יום גלים וחצי יום נורת'ווינד", half = { said: both, from: '', to: '', minutes: 270 }
  expect(wrong([{ ...half, task: 't4' }, { ...half, task: 't3' }], both)).toBe('')
  expect(made([{ ...half, task: 't4' }, { ...half, task: 't3' }], both).map(({ guessed }) => guessed)).toEqual([undefined, undefined])
  expect(wrong([{ ...half, task: 't3' }], both)).toContain('which names גלים. t3 is a task of Northwind')
})

test('what the engine added itself is on the row, until the person sets it', () => {
  const said = 'Acme 9-12'
  const [one] = made([{ said, task: 't1', guessed: ['task', 'hours'] }], said)
  expect(one).toMatchObject({ routeId: 'r-101', customerName: 'Acme Labs', candidateIds: ['r-101', 'r-102'], guessed: ['task', 'hours'] })
  expect(toCheck(one.guessed)).toBe('Check task, hours')
  expect(toCheck()).toBe('')
  // Whoever has one task only is not guessed.
  expect(made([{ said: 'Northwind 9-12', guessed: ['task'] }], 'Northwind 9-12')[0].guessed).toBeUndefined()
  const batch = checked(newBatch([one]), { '2026-12-20': 'free' }, routes)
  expect(startAt(batch.items[0], '10:00').guessed).toEqual(['task'])
})

test('a report that nobody spoke of, another day and other hours than the ones said are to be looked at', () => {
  const marks = (more: Partial<StepRow>, said: string, on = facts) => made([{ said, ...more }], said, on)[0].guessed ?? []
  expect(marks({}, 'Northwind 9-12')).toEqual([])
  expect(marks({ from: '08:00', to: '20:00' }, 'Northwind 9-12')).toEqual(['hours'])
  expect(marks({ from: '18:00', to: '20:00' }, 'Northwind 6 to 8')).toEqual([])
  expect(marks({ date: '2026-12-22' }, 'Northwind 9-12 today')).toEqual(['day'])
  expect(marks({ date: '2026-12-26' }, 'אתמול נורת\'ווינד 9-12')).toEqual([])
  expect(marks({ date: '2026-12-21' }, 'Northwind 9-12 on 20.12')).toEqual(['day'])
  expect(marks({ date: '2026-12-22' }, 'today')).toEqual(['task', 'day'])
  expect(made([{ said: 'and Northwind the whole week' }], 'Acme 9-12')[0].guessed).toEqual(['day', 'task', 'hours'])
  // The task of another report is meant, or that of the draft.
  for (const said of ['same tomorrow', 'today, too', 'גם היום', 'כמו אתמול']) expect(marks({ date: said === 'same tomorrow' ? '2026-12-28' : '2026-12-27' }, said), said).toEqual([])
  expect(marks({ date: '2026-12-27' }, 'today', know([draftRow('2026-12-27', '09:00', '11:00', 'r-103', 'x')]))).toEqual([])
  // Several days or hours in the same words say nothing about one row.
  expect(marks({ date: '2026-12-22' }, 'every day since yesterday Northwind 9-12 and 13-17')).toEqual([])
})

test('a customer in the comment is not the customer of the report', () => {
  const said = 'אקמי 9-12 שיחה עם Northwind על תקלה', it = { task: 't2', comment: 'שיחה עם Northwind על תקלה', said }
  expect(wrong([it], said)).toBe('')
  expect(made([it], said)[0].guessed).toBeUndefined()
})

test('two reports at the same time are asked about once', () => {
  const said = 'acme support 9-17 and in between northwind call 11-12', both = [{ task: 't2', to: '17:00', said: 'acme support 9-17' }, { from: '11:00', to: '12:00', comment: 'call', said: 'northwind call 11-12' }]
  expect(wrong(both, said)).toContain('11:00-12:00 overlaps row 1')
  expect(wrong(both, said, { again: true })).toBe('')
})

test('a comment is made of what was said, of a meeting or of an older report', () => {
  const said = 'גלים, הכנתי מצגת ללקוח'
  const it = { task: 't4', said }
  expect(wrong([{ ...it, comment: 'הכנת מצגת ללקוח' }], said)).toBe('')
  expect(wrong([{ ...it, comment: 'Prepared slides' }], said)).toBe('')
  expect(wrong([{ ...it, comment: 'Weekly sync' }], said)).toBe('')
  expect(wrong([{ ...it, comment: 'הכנת מצגת ותיאום תקציב' }], said)).toContain('words that the person did not say: ותיאום, תקציב')
  expect(wrong([{ ...it, comment: 'תיאום תקציב', guessed: ['comment'] }], said)).toBe('')
  // Told once. What it insists on is marked, whatever it says about it.
  expect(made([{ ...it, comment: 'הכנת מצגת ותיאום תקציב' }], said)[0].guessed).toEqual(['comment'])
  // A slip of the keyboard is corrected.
  expect(wrong([{ task: 't2', comment: 'Fixed the login', said: 'acme support 9-12 fixd teh login' }], 'acme support 9-12 fixd teh login')).toBe('')
  expect(wrong([{ ...it, comment: 'הכנתי מצגת ללקוח' }], 'גלים, הכנתי מצגט ללקוח')).toContain('"said" is not in the message: מצגת')
  // A number that nobody said is never a small thing.
  expect(wrong([{ ...it, comment: 'הכנת מצגת 7' }], said)).toContain('7')
})

test('"said" is copied from the message', () => {
  expect(wrong([{ said: 'Northwind until noon' }], 'Northwind 9-12')).toContain('"said" is not in the message: until, noon')
  expect(wrong([{ said: '' }], 'Northwind 9-12')).toContain('"said" is empty')
  expect(wrong([{ said: '' }], 'Northwind 9-12', { kind: 'change', on: know([draftRow('2026-12-20', '09:00', '12:00', 'r-103', 'x')]) })).toBe('')
})

test('a meeting gives its times and its title, and marks itself as reported', () => {
  const said = 'the meeting of today for Northwind', it = { date: '2026-12-27', from: '', to: '', meeting: 'm1', said }
  expect(wrong([it], said)).toBe('')
  expect(made([it], said)[0]).toMatchObject({ from: '10:00', to: '10:30', comment: 'Weekly sync', meeting: 'k1' })
  expect(wrong([{ ...it, date: '2026-12-20' }], said)).toContain('the meeting m1 is on 2026-12-27')
  expect(wrong([it, { ...it, from: '11:00', to: '11:30' }], said)).toContain('the meeting m1 is row 1 already')
})

test('a draft is changed as a whole, and what was guessed in it stays a guess', () => {
  const draft = [draftRow('2026-12-20', '09:00', '12:00', 'r-101', 'slides', { guessed: ['task', 'hours'] }), draftRow('2026-12-21', '09:00', '12:00', 'r-103', 'tickets')], on = know(draft)
  expect(wrong([{ said: 'x' }], 'x', { on })).toContain('There is a draft on the screen')
  expect(wrong([{ said: 'x' }], 'x', { kind: 'change' })).toContain('There is no draft on the screen')
  const rows = rowsOf(step({ kind: 'change', rows: [row({ task: 't1', to: '13:00', comment: 'slides', said: 'one hour more on Sunday' }), row({ date: '2026-12-21', comment: 'tickets' })] }), on, 'one hour more on Sunday')
  expect(keepGuesses(draft, rows).map(({ to, guessed }) => [to, guessed])).toEqual([['13:00', ['task']], ['12:00', undefined]])
  // Another task: the guess was answered.
  expect(keepGuesses(draft, [draftRow('2026-12-20', '09:00', '12:00', 'r-102', 'slides')])[0].guessed).toBeUndefined()
  // Times that the app drew are still its own when the change leaves them alone.
  const drawn = [draftRow('2026-12-20', '10:15', '12:15', 'r-101', 'slides', { suggested: true }), draftRow('2026-12-21', '10:15', '12:15', 'r-101', 'slides')]
  expect(keepGuesses(drawn, [drawn[0], { ...drawn[0], to: '13:15' }, drawn[1]].map(({ suggested, ...row }) => row)).map(row => !!row.suggested)).toEqual([true, false, false])
  // They go along to another day, where the app looks for a place again. Hours that the words name are nobody's guess any more.
  const mine = { ...drawn[0], loose: true }, sunday = [{ ...mine, date: '2026-12-19', suggested: undefined, loose: undefined }]
  expect(keepGuesses([mine], sunday)).toEqual([{ date: '2026-12-19', from: '', to: '', durationMinutes: 120, comment: 'slides', routeId: 'r-101', defaultHours: false }])
  expect(keepGuesses([mine], sunday, () => true)).toEqual([{ date: '2026-12-19', from: '10:15', to: '12:15', comment: 'slides', routeId: 'r-101', defaultHours: false }])
  expect(keepGuesses([{ ...mine, suggested: undefined, fixed: true }], sunday)).toMatchObject([{ from: '10:15', to: '12:15', loose: true, fixed: true }])
  // One that stays and an equal one on another day are two reports.
  expect(keepGuesses([mine], [mine, ...sunday])).toMatchObject([{ from: '10:15', suggested: true }, { from: '10:15' }])
  // The mark of a meeting goes on with its row, as in every change.
  const meeting = draftRow('2026-12-20', '09:00', '12:00', 'r-101', 'slides', { meeting: 'k9' })
  expect(keepMeetings(newBatch([meeting]).items, rows)[0].meeting).toBe('k9')
  // It is behind that row only, also when another one of the same day has the same words.
  expect(keepMeetings(newBatch([meeting]).items, [draftRow('2026-12-20', '13:00', '14:00', 'r-103', 'slides'), meeting]).map(row => row.meeting)).toEqual([undefined, 'k9'])
})

test('reports of HRS are changed day by day, removals last, and nothing is changed by a mistake', () => {
  const said = 'Monday until 14:00, delete the test, and Tuesday on Acme support'
  const good = step({ kind: 'edit', edits: [edit({ report: 'r3', task: 't2' }), edit({ report: 'r2', remove: true }), edit({ to: '14:00' })] })
  expect(wrongRows(good, facts, { said, again: false })).toBe('')
  expect(editsOf(good, facts, said)).toEqual({ rows: [], requests: [
    { date: '2026-12-21', instruction: said, selector: '', exact: [
      { was: { at: 0, of: 2, taskId: 101, minutes: 270, comment: 'Prepared slides' }, from: '', to: '14:00', minutes: 0, comment: '', option: '' },
      { was: { at: 1, of: 2, taskId: 104, minutes: 120, comment: 'בדיקה' }, remove: true, from: '', to: '', minutes: 0, comment: '', option: '' }] },
    { date: '2026-12-22', instruction: said, selector: '', exact: [{ was: { at: 0, of: 1, taskId: 103, minutes: 540, comment: 'Tickets' }, from: '', to: '', minutes: 0, comment: '', option: 'hrs:102' }] }] })
  const bad = (edits: StepEdit[]) => wrongRows(step({ kind: 'edit', edits }), facts, { said, again: true })
  expect(bad([edit({ report: 'r9', minutes: 60 })])).toContain('r9 is no report of the facts')
  expect(bad([edit()])).toContain('nothing changes in r1')
  expect(bad([edit({ from: '12:00', to: '10:00' })])).toContain('12:00-10:00 do not fit')
  expect(bad([edit({ task: 't77' })])).toContain('t77 is no task')
  expect(bad([edit({ minutes: 60 }), edit({ remove: true })])).toContain('r1 is in this step twice')
})

test('a report that moves to another day is written there first and removed afterwards', () => {
  const said = 'Monday belongs to Sunday', was = { at: 0, of: 2, taskId: 101, minutes: 270, comment: 'Prepared slides' }
  const { rows, requests } = editsOf(step({ kind: 'edit', edits: [edit({ date: '2026-12-20' })] }), facts, said)
  expect(rows).toEqual([{ date: '2026-12-20', from: '09:00', to: '13:30', routeId: 'r-101', comment: 'Prepared slides', defaultHours: false, loose: true, moved: { date: '2026-12-21', was } }])
  expect(requests).toEqual([])
  const old = { date: '2026-12-21', instruction: '', selector: '', exact: [{ was, remove: true, from: '', to: '', minutes: 0, comment: '', option: '' }] }
  expect(following(undefined, rows)).toEqual([old])
  // What the same text changes there besides comes first, and each day is opened once.
  const more = editsOf(step({ kind: 'edit', edits: [edit({ date: '2026-12-20' }), edit({ report: 'r2', remove: true }), edit({ report: 'r3', to: '17:00' })] }), facts, said)
  expect(following(more.requests, more.rows).map(({ date, exact }) => [date, exact!.map(one => one.was.at)])).toEqual([['2026-12-21', [1, 0]], ['2026-12-22', [0]]])
  // A report that waits already is not asked for a second time.
  expect(joinDays([old], [old, { ...old, date: '2026-12-22' }, { ...old, exact: [...old.exact, { ...old.exact[0], was: { ...was, at: 1 } }] }]).map(({ date, exact }) => [date, exact!.map(one => one.was.at)]))
    .toEqual([['2026-12-21', [0]], ['2026-12-22', [0]], ['2026-12-21', [1]]])
  // A day that is told without times gives only the length.
  expect(editsOf(step({ kind: 'edit', edits: [edit({ report: 'r3', date: '2026-12-20' })] }), facts, said).rows).toEqual([
    { date: '2026-12-20', from: '', to: '', durationMinutes: 540, routeId: 'r-103', comment: 'Tickets', defaultHours: false, moved: { date: '2026-12-22', was: { at: 0, of: 1, taskId: 103, minutes: 540, comment: 'Tickets' } } }])
})

test('the old place of a report goes on with its row, and never to another one', () => {
  const moved = { date: '2026-12-21', was: { at: 0, of: 2, taskId: 101, minutes: 270, comment: 'Slides' } }
  const first = draftRow('2026-12-20', '09:00', '12:00', 'r-101', DEFAULT_WORK_NOTE), its = draftRow('2026-12-20', '12:00', '16:30', 'r-101', 'Slides', { moved })
  const { moved: _, ...bare } = its, after = (...rows: ListRow[]) => keepMoves([first, its], rows).map(row => row.moved ? `${row.date} ${row.from}` : '')
  expect(after(first, bare)).toEqual(['', '2026-12-20 12:00'])
  expect(after(first, { ...bare, date: '2026-12-19', from: '10:00', to: '14:30' })).toEqual(['', '2026-12-19 10:00'])
  expect(after({ ...first, routeId: 'r-103' }, { ...bare, comment: 'Workshop', routeId: 'r-104' })).toEqual(['', '2026-12-20 12:00'])
  // Only the task is still the same.
  expect(after(first, draftRow('2026-12-19', '10:00', '11:00', 'r-101', 'Workshop'))).toEqual(['', '2026-12-19 10:00'])
  // It was left out: nothing is removed in HRS, also when the row that stays has the same task, or another one the same day.
  expect(after(first)).toEqual([''])
  expect(after(first, draftRow('2026-12-20', '13:00', '14:00', 'r-103', 'Call'))).toEqual(['', ''])
  expect(keepMoves([first, { ...its, comment: DEFAULT_WORK_NOTE }], [first, draftRow('2026-12-20', '13:00', '14:00', 'r-103', DEFAULT_WORK_NOTE)]).map(row => row.moved)).toEqual([undefined, undefined])
  // One that has its own keeps it, and what was said about the draft reaches the engine with it.
  expect(keepMoves([first, its], [first, its]).map(row => row.moved)).toEqual([undefined, moved])
  expect(know([its]).text).toContain('1. 2026-12-20 Sun 12:00-16:30 t1 "Slides" (moves here from 2026-12-21)')
  // After a stopped save the rows that are sent then bring it along, and what is unclear in HRS never does.
  const stopped = (stat: Record<number, 'saved' | 'not sent' | 'check HRS'>) => restOf({ ...newBatch([first, its]), phase: 'done', stat }).items.map(row => row.moved)
  expect(stopped({ 0: 'saved', 1: 'not sent' })).toEqual([moved])
  expect(stopped({ 0: 'not sent', 1: 'check HRS' })).toEqual([undefined])
})

test('the form of a report takes exact values, and finds the report on the day as it is now', () => {
  const held = { taskId: 101, hours_HHMM: '4:30', from: '09:00', to: '13:30', comment: 'Prepared slides [HRS-PM:1]' } as never
  const none = { was: { at: 0, of: 1, taskId: 101, minutes: 270, comment: 'Prepared slides' }, from: '', to: '', minutes: 0, comment: '', option: '' }
  expect(exactForm(held, none)).toMatchObject({ from: '09:00', to: '13:30', comment: 'Prepared slides' })
  expect(exactForm(held, { ...none, to: '14:00', comment: 'Slides' })).toMatchObject({ from: '09:00', to: '14:00', comment: 'Slides' })
  expect(exactForm(held, { ...none, minutes: 120 })).toMatchObject({ from: '09:00', to: '11:00' })
  expect(exactForm(held, { ...none, from: '10:00', minutes: 120 })).toMatchObject({ from: '10:00', to: '12:00' })
  expect(exactForm(held, { ...none, to: '15:00', minutes: 120 })).toMatchObject({ from: '13:00', to: '15:00' })
  // It would end after midnight: the end stays open instead of becoming another time.
  expect(exactForm(held, { ...none, from: '23:00', minutes: 120 })).toMatchObject({ from: '23:00', to: '' })
  // A length alone ends at six, unless the report was in the evening before.
  expect(exactForm({ ...held, from: '15:00', to: '18:00' }, { ...none, minutes: 240 })).toMatchObject({ from: '14:00', to: '18:00' })
  expect(exactForm({ ...held, from: '15:00', to: '18:30' }, { ...none, minutes: 240 })).toMatchObject({ from: '15:00', to: '19:00' })
  expect(exactForm({ ...held, from: '15:00', to: '18:00' }, { ...none, from: '16:00', minutes: 240 })).toMatchObject({ from: '16:00', to: '20:00' })
  const other = { taskId: 103, hours_HHMM: '1:00', from: '08:00', to: '09:00', comment: 'New' } as never
  expect(sameReports([held], none.was)).toEqual([0])
  expect(sameReports([other, held], none.was)).toEqual([1])
  expect(sameReports([held, held], none.was)).toEqual([0, 1])
  expect(sameReports([other], none.was)).toEqual([])
})

test('a report that moves keeps its length, or takes the hours that were said', () => {
  const to = (more: Partial<StepEdit>, said = 'x') => { const [{ date, from, to }] = editsOf(step({ kind: 'edit', edits: [edit({ date: '2026-12-20', ...more })] }), facts, said).rows; return `${date} ${from}-${to}` }
  expect(to({})).toBe('2026-12-20 09:00-13:30')
  expect(to({ from: '10:00' })).toBe('2026-12-20 10:00-13:30')
  expect(to({ to: '15:00' })).toBe('2026-12-20 09:00-15:00')
  expect(to({ to: '15:00', minutes: 120 })).toBe('2026-12-20 13:00-15:00')
  expect(to({ from: '14:00' }, 'to Sunday at 14:00')).toBe('2026-12-20 14:00-18:30')
  expect(to({ from: '14:00' }, 'to Sunday')).toBe('2026-12-20 09:00-13:30')
})

test('rows that a change leaves out are said', async () => {
  const draft = [draftRow('2026-12-20', '09:00', '12:00', 'r-103', 'tickets'), draftRow('2026-12-21', '09:00', '12:00', 'r-103', 'tickets')]
  const change = async (rows: StepRow[], text = '') => {
    const heard = await say('only until 11', null, { source: { ...source(draft) }, doing: () => {}, current: () => true, turn: async () => ({ step: step({ kind: 'change', rows, text }) }) })
    return 'said' in heard && heard.said.kind === 'rows' ? heard.said.notice : heard
  }
  const kept = row({ to: '11:00', comment: 'tickets', said: 'only until 11' })
  expect(await change([kept])).toBe('1 removed.')
  expect(await change([kept], 'Sunday is shorter.')).toBe('1 removed. Sunday is shorter.')
  expect(await change([kept, row({ date: '2026-12-21', comment: 'tickets' })])).toBe('')
})

test('only words that take something away ask for a deletion', () => {
  for (const text of ['delete yesterday', 'please remove the 9-12 one', 'take it out', 'wipe Sunday', 'תמחקי את אתמול', 'למחוק את יום ראשון', 'תעיף את הדיווח של אתמול', 'להסיר', 'תבטל את יום רביעי', 'תוריד את הפגישה'])
    expect(REMOVES.test(text), text).toBe(true)
  for (const text of ['Blue Harbor 9-12 today', 'Acme until 11', 'move Sunday to Monday', 'דודו חצי יום', 'תשנה את אתמול ל-9 עד 12']) expect(REMOVES.test(text), text).toBe(false)
})

test('what was said about reports that are done does not count for the next ones', () => {
  const person = (text: string) => ({ from: 'person' as const, text }), engine = (kind: Step['kind']) => ({ from: 'engine' as const, text: JSON.stringify(step({ kind })) }), app = { from: 'app' as const, text: 'The app cannot take this step:' }
  const first = [person('Acme today 9-12'), engine('report')], lately = (turns: Turn[]) => heardIn(turns).lately, now = (turns: Turn[]) => heardIn(turns).now
  expect(lately(first)).toBe('Acme today 9-12')
  expect(lately([...first, person('Northwind 5 hours'), engine('report')])).toBe('Northwind 5 hours')
  // A change belongs to the draft, and so does everything that was said about it.
  const second = [...first, person('Northwind 2 hours'), engine('report'), person('make it 4 hours'), engine('change')]
  expect(lately(second)).toBe('Northwind 2 hours\nmake it 4 hours')
  expect(lately([...second, person('and Tuesday as well'), engine('change')])).toBe('Northwind 2 hours\nmake it 4 hours\nand Tuesday as well')
  expect(lately([...second, person('Support tomorrow'), engine('report')])).toBe('Support tomorrow')
  // An answer to a question goes on with it, and a step that the app refused was none.
  expect(lately([...first, person('Acme yesterday evening'), engine('ask'), person('Support'), engine('report'), app, engine('report')])).toBe('Acme yesterday evening\nSupport')
  expect(lately([...first, person('remove the last one'), engine('edit'), person('Northwind 19-21'), engine('look'), app, engine('report')])).toBe('Northwind 19-21')
  // The draft was read without an engine.
  expect(lately([person('half of it was Acme'), engine('change')])).toBe('half of it was Acme')
  // An answered question is over, unless the next words only say yes to it.
  const asked = [person('what did I do yesterday morning?'), engine('answer')]
  expect(lately([...asked, person('Northwind 5 hours'), engine('report')])).toBe('Northwind 5 hours')
  expect(lately([...asked, person('log the same today'), engine('report')])).toBe('what did I do yesterday morning?\nlog the same today')
  // Of a change, what came since the last step stands alone, with the answer to a question of the engine.
  const moved = [...second, person('move it two hours'), engine('ask'), person('Northwind'), engine('change')]
  expect(now(moved)).toBe('move it two hours\nNorthwind')
  expect(lately(moved)).toBe('Northwind 2 hours\nmake it 4 hours\nmove it two hours\nNorthwind')
})

test('the end of a long conversation begins with the person', () => {
  const turn = (from: 'person' | 'engine' | 'app', size: number) => ({ from, text: from[0].repeat(size) })
  const long = [turn('person', 10), turn('engine', 10), turn('app', 50_000), turn('engine', 10), turn('person', 20), turn('engine', 20_000), turn('person', 30)]
  expect(recent(long).map(({ from, text }) => [from, text.length])).toEqual([['person', 20], ['engine', 20_000], ['person', 30]])
  expect(recent(long.slice(4))).toHaveLength(3)
  expect(recent(Array.from({ length: 90 }, (_, i) => turn(i % 2 ? 'engine' : 'person', 1)))).toHaveLength(40)
  // The message itself always goes, however long it is, and so does what was looked up for it.
  expect(recent([turn('person', 10), turn('engine', 5), turn('app', 90_000)])).toHaveLength(3)
})

test('a phone that slept asks again when it is back, and a lost connection does not', async () => {
  const page = Object.assign(new EventTarget(), { hidden: false }), sleep = (hidden: boolean) => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')) }
  Object.assign(globalThis, { document: page })
  try {
    let asked = 0, waiting = true
    const step = { step: { kind: 'answer', text: 'Hello' } } as never
    const turn = patient(async () => {
      asked++
      if (asked === 1) { sleep(true); throw Error('Load failed') }
      return step
    }, () => waiting)
    const answer = turn({ facts: '', turns: [] })
    await new Promise(done => setTimeout(done, 20))
    expect(asked).toBe(1)
    sleep(false)
    expect(await answer).toBe(step)
    // The page was in front all the time, so there is no connection.
    let tries = 0
    const lost = patient(async () => { tries++; throw Error('Load failed') }, () => waiting)
    expect(await lost({ facts: '', turns: [] })).toEqual({ problem: 'network' })
    expect(tries).toBe(1)
    // Cancelled meanwhile: nobody asks for it again.
    asked = 0
    waiting = false
    expect(await turn({ facts: '', turns: [] })).toEqual({ problem: 'network' })
    expect(asked).toBe(1)
  } finally { delete (globalThis as { document?: unknown }).document }
})

test('one short sentence for everything an engine can do', () => {
  expect(problemText('busy', 'claude')).toBe('Claude is busy')
  expect(problemText('key', 'chatgpt')).toBe('ChatGPT needs a new sign-in')
  expect(problemText('key', 'claude')).toBe('Claude has to be connected again')
  expect(problemText('program', 'claude')).toBe('Claude cannot use its sign-in on this computer')
  expect(problemText('withheld', 'gemini')).toBe('Gemini is locked on this computer')
  const query = { about: 'reports' as const, from: '2026-11-01', to: '2026-11-30', versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '' as const, only: '' as const, list: false }
  expect(lookingText([query], '2026-12-27')).toBe('Reading November…')
  expect(lookingText([{ ...query, versusFrom: '2025-10-01', versusTo: '2025-10-31' }], '2026-12-27')).toBe('Reading October 2025 – November…')
  expect(lookingText([{ ...query, from: '2026-12-20', to: '2026-12-20' }], '2026-12-27')).toBe(`Reading ${niceDate('2026-12-20')}…`)
  expect(lookingText([{ ...query, about: 'caps', from: '', to: '' }], '2026-12-27')).toBe('Reading the hour budgets…')
})
