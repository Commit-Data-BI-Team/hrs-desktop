import { expect, test } from '@playwright/test'
import type { Step, StepEdit, StepRow } from '../../src/ai/contract'
import { writeFacts } from '../../src/ai/facts'
import { editsOf, keepGuesses, rowsOf, wrongRows } from '../../src/ai/rows'
import { patient, recent, say } from '../../src/ai/say'
import { lookingText, problemText, REMOVES, toCheck } from '../../src/ai/words'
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
  expect(made([{ said, from: '20:00', to: '24:00' }], said)[0]).toMatchObject({ from: '20:00', to: '23:59' })
  expect(wrong([{ said, from: '22:00', to: '', minutes: 180 }], said)).toContain('do not fit')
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
  expect(rows).toEqual([{ date: '2026-12-20', from: '09:00', to: '13:30', routeId: 'r-101', comment: 'Prepared slides', defaultHours: false, moved: { date: '2026-12-21', was } }])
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
  const other = { taskId: 103, hours_HHMM: '1:00', from: '08:00', to: '09:00', comment: 'New' } as never
  expect(sameReports([held], none.was)).toEqual([0])
  expect(sameReports([other, held], none.was)).toEqual([1])
  expect(sameReports([held, held], none.was)).toEqual([0, 1])
  expect(sameReports([other], none.was)).toEqual([])
})

test('a report that moves keeps its length, or takes the hours that were said', () => {
  const to = (more: Partial<StepEdit>) => { const [{ date, from, to }] = editsOf(step({ kind: 'edit', edits: [edit({ date: '2026-12-20', ...more })] }), facts, 'x').rows; return `${date} ${from}-${to}` }
  expect(to({})).toBe('2026-12-20 09:00-13:30')
  expect(to({ from: '10:00' })).toBe('2026-12-20 10:00-13:30')
  expect(to({ to: '15:00' })).toBe('2026-12-20 09:00-15:00')
  expect(to({ to: '15:00', minutes: 120 })).toBe('2026-12-20 13:00-15:00')
  expect(to({ from: '14:00' })).toBe('2026-12-20 14:00-18:30')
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
  const query = { about: 'reports' as const, from: '2026-11-01', to: '2026-11-30', versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '' as const, only: '' as const, list: false }
  expect(lookingText([query], '2026-12-27')).toBe('Reading November…')
  expect(lookingText([{ ...query, versusFrom: '2025-10-01', versusTo: '2025-10-31' }], '2026-12-27')).toBe('Reading October 2025 – November…')
  expect(lookingText([{ ...query, from: '2026-12-20', to: '2026-12-20' }], '2026-12-27')).toBe('Reading Sun 20 Dec…')
  expect(lookingText([{ ...query, about: 'caps', from: '', to: '' }], '2026-12-27')).toBe('Reading the hour budgets…')
})
