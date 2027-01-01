import { expect, test } from '@playwright/test'
import { signedOutText } from '../../src/hrsErrors'
import { planPersonalWrites } from '../../src/personalReportInventory'
import { detectReportIntent, readEdit, selectorMatches } from '../../src/reportEditDraft'
import {
  checkEdit, editedDay, editOptions, editSummary, exactForm, formOf, issueAfter, lengthOf, retimed, plainProblem, savedComment, searchOptions, shortLength, shownComment,
  type EditMission, type EditTask, type ReportRow
} from '../../src/reportEditRow'

// Invented customers, projects and tasks only.
const task = (taskId: number, taskName: string, customerName: string, projectName: string, more: Partial<EditTask> = {}): EditTask =>
  ({ taskId, taskName, customerName, projectName, projectInstance: projectName + ' 2026', isActiveTask: true, ...more })
const tasks = [
  task(101, 'ייעוץ', 'קמעונאות הדגמה', 'פרויקט BI'), task(102, 'פיתוח', 'קמעונאות הדגמה', 'פרויקט BI'),
  task(103, 'שעות מומחה', 'ספורט הדגמה', 'מכרז BI'),
  task(104, 'Architecture', 'Orchid Bank', 'Data platform'), task(105, 'Discovery', 'Orchid Bank', 'Data platform'),
  task(106, 'Discovery', 'Birch Foods', 'Reporting'), task(107, 'Vacation', 'Own company', 'Absence'), task(108, 'Sick', 'Own company', 'Absence')
]
const shared = (id: string, name: string, base: number, customerName: string, projectName: string | null, more: Partial<EditMission> = {}): EditMission =>
  ({ id, name, customerName, projectName, hrsTaskIds: [String(base)], virtual: true, shared: true, jiraIssueKey: 'DEMO-' + base, ...more })
const row = (taskId: number, from: string, to: string, comment: string, more: object = {}): ReportRow & { reporting_mode?: string } => {
  const t = tasks.find(x => x.taskId === taskId)!
  const length = (Number(to.slice(0, 2)) * 60 + Number(to.slice(3))) - (Number(from.slice(0, 2)) * 60 + Number(from.slice(3)))
  return { taskId, taskName: t.taskName, projectInstance: t.projectInstance!, reporting_from: 'HOME', from, to, comment,
    hours_HHMM: String(Math.floor(length / 60)).padStart(2, '0') + ':' + String(length % 60).padStart(2, '0'), ...more }
}
const DAY = '2026-12-01'

test('a changed task replaces only that row: new task and project instance, same place, siblings untouched', () => {
  const day = [row(101, '08:00', '09:00', 'first'), row(103, '09:00', '12:30', 'גיבוש דרישות', { reporting_mode: 'FROM_TO' }), row(102, '13:00', '14:00', 'last')]
  const next = editedDay(day, new Map([[1, { task: tasks[3], comment: 'גיבוש דרישות' }]]))
  expect(next[1]).toEqual({ taskId: 104, taskName: 'Architecture', projectInstance: 'Data platform 2026', reporting_from: 'HOME',
    from: '09:00', to: '12:30', hours_HHMM: '03:30', comment: 'גיבוש דרישות' })
  expect(next).toHaveLength(3)
  expect(next[0]).toBe(day[0])
  expect(next[2]).toBe(day[2])
  // Task and time together.
  expect(editedDay(day, new Map([[1, { task: tasks[3], from: '10:00', hours: '02:00', comment: 'new words' }]]))[1])
    .toMatchObject({ taskId: 104, from: '10:00', to: '12:00', hours_HHMM: '02:00', comment: 'new words' })
  // The comment alone: everything HRS said about the row stays, including its mode.
  expect(editedDay(day, new Map([[1, { comment: 'only the words' }]]))[1]).toEqual({ ...day[1], comment: 'only the words' })
  // Without a project instance the new row carries the project name, as a new report does.
  expect(editedDay(day, new Map([[0, { task: { ...tasks[4], projectInstance: undefined }, comment: 'first' }]]))[0].projectInstance).toBe('Data platform')
})

test('a report without a start and end keeps its own task', () => {
  const hourly = { ...row(107, '09:00', '18:00', 'day off'), from: '', to: '' }
  expect(() => editedDay([hourly], new Map([[0, { task: tasks[3], comment: 'x' }]]))).toThrow(/only the hours/)
  expect(editedDay([hourly], new Map([[0, { hours: '04:30', comment: 'half a day' }]]))[0]).toEqual({ ...hourly, hours_HHMM: '04:30', comment: 'half a day' })
  const form = formOf(hourly, 'hrs:107')
  expect(checkEdit(DAY, [hourly], 0, form, tasks[3])).toMatchObject({ change: null, field: 'option' })
  expect(checkEdit(DAY, [hourly], 0, { ...form, hours: '4.5' }, null)).toMatchObject({ problem: '', change: { hours: '04:30', comment: 'day off' } })
  expect(checkEdit(DAY, [hourly], 0, { ...form, hours: '0' }, null)).toMatchObject({ change: null, field: 'hours' })
  expect(checkEdit(DAY, [hourly], 0, { ...form, hours: '9' }, null).problem).toBe('Nothing changed yet.')
})

test('a report until midnight, which HRS writes as 00:00, is changed like any other', () => {
  const late = { ...row(103, '22:00', '23:00', 'release night'), to: '00:00', hours_HHMM: '02:00' }, day = [row(103, '09:00', '12:00', 'first'), late], form = formOf(late, 'hrs:103')
  const check = (change: Partial<typeof form>) => checkEdit(DAY, day, 1, { ...form, ...change }, null)
  expect([lengthOf('22:00', '00:00'), lengthOf('00:00', '00:00'), lengthOf('22:00', '21:00')]).toEqual(['02:00', null, null])
  expect(editedDay(day, new Map([[1, { comment: 'release and rollback' }]]))[1]).toEqual({ ...late, comment: 'release and rollback' })
  expect(check({ comment: 'release and rollback' })).toMatchObject({ problem: '', change: { from: '22:00', hours: '02:00', comment: 'release and rollback' } })
  expect(check({ from: '21:00' })).toMatchObject({ problem: '', change: { from: '21:00', hours: '03:00' } })
  expect(check({ from: '11:00' }).problem).toBe('This time overlaps another report of the same HRS task (09:00–12:00).')
  expect(checkEdit(DAY, day, 0, { ...formOf(day[0], 'hrs:103'), to: '23:00' }, null).problem).toBe('This time overlaps another report of the same HRS task (22:00–00:00).')
  // A length that ends at midnight, and one that would go on after it.
  const exact = (minutes: number) => exactForm(late, { from: '', to: '', minutes, comment: '' } as Parameters<typeof exactForm>[1])
  expect(exact(120)).toMatchObject({ from: '22:00', to: '00:00' })
  expect(exact(60)).toMatchObject({ from: '22:00', to: '23:00' })
  expect(exact(180).to).toBe('')
  expect(() => editedDay(day, new Map([[1, { hours: '03:00', comment: 'too long' }]]))).toThrow(/same day/)
  expect(retimed({ from: '09:00', to: '12:00' }, { from: '21:00', to: '00:00' }, false)).toEqual({ from: '15:00', to: '18:00', chosen: true })
})

test('a marker in an old comment is hidden, survives an edit and leaves with the task', () => {
  const raw = 'Prepared  slides [HRS-PM:abc]'
  expect(shownComment(raw)).toBe('Prepared  slides')
  expect(savedComment(raw, 'Prepared  slides', false)).toBe(raw)
  expect(savedComment(raw, 'Sent slides', false)).toBe('Sent slides [HRS-PM:abc]')
  expect(savedComment(raw, 'Prepared  slides', true)).toBe('Prepared  slides')
  expect(savedComment('two\nlines ', 'two\nlines', false)).toBe('two\nlines ')
})

test('Save is offered only for a change HRS can take, and the reason is named', () => {
  const day = [row(103, '09:00', '12:30', 'first'), row(104, '12:30', '14:00', 'second'), row(103, '15:00', '16:00', 'third')]
  const form = formOf(day[0], 'hrs:103')
  const check = (change: Partial<typeof form>, to: EditTask | null = null) => checkEdit(DAY, day, 0, { ...form, ...change }, to)
  expect(check({})).toEqual({ change: null, problem: 'Nothing changed yet.', field: '' })
  expect(check({ to: '13:00' })).toMatchObject({ problem: '', change: { from: '09:00', hours: '04:00', comment: 'first' } })
  expect(check({ from: '' }).field).toBe('from')
  expect(check({ to: '' }).field).toBe('to')
  expect(check({ to: '09:00' }).field).toBe('to')
  expect(check({ comment: 'ab' }).field).toBe('comment')
  // The same HRS task may not overlap itself; another task may.
  expect(check({ to: '15:30' }).problem).toContain('overlaps another report of the same HRS task (15:00–16:00)')
  expect(check({ to: '13:30' }).problem).toBe('')
  expect(check({ to: '13:30' }, tasks[3]).problem).toContain('(12:30–14:00)')
  // Touching is not overlapping.
  expect(check({}, tasks[3])).toMatchObject({ problem: '', change: { task: { taskId: 104 }, comment: 'first' } })
})

test('a second absence on one day is refused, changing the kind of absence is not', () => {
  const day = [row(107, '09:00', '18:00', 'day off'), row(103, '19:00', '20:00', 'evening')]
  expect(checkEdit(DAY, day, 1, formOf(day[1], 'hrs:103'), tasks[7]).problem).toContain('already has an absence')
  expect(checkEdit(DAY, day, 0, formOf(day[0], 'hrs:107'), tasks[7]).problem).toBe('')
})

test('the list offers what the manual form offers, for all customers at once', () => {
  const missions = [
    shared('s1', 'Discovery phase', 105, 'Orchid Bank', 'Data platform'), shared('s2', 'Elsewhere', 104, 'Other customer', 'Data platform'),
    shared('local', 'Own list', 102, 'קמעונאות הדגמה', null, { shared: false }), shared('cap', 'Only a cap', 103, 'ספורט הדגמה', null, { virtual: false, shared: false })
  ]
  const more = [
    ...tasks, task(120, 'Hidden task', 'Birch Foods', 'Secret'), task(121, 'Old', 'Birch Foods', 'Reporting', { isActiveTask: false }),
    task(130, 'Support', 'Elm Radio', 'Legacy', { isActiveTask: false }), task(140, 'Twin', 'Birch Foods', 'Reporting', { date: '2026-01-01' }),
    task(141, 'Twin', 'Birch Foods', 'Reporting', { date: '2026-06-01' }), task(101, 'ייעוץ', 'קמעונאות הדגמה', 'פרויקט BI')
  ]
  const { options, current } = editOptions({ tasks: more, missions, hidden: ['Secret'], favorites: ['מכרז BI'],
    shownName: name => name === 'Orchid Bank' ? 'Orchid' : name, nicknames: [{ alias: 'the bank', customer: 'Orchid Bank' }],
    row: row(103, '09:00', '10:00', 'x'), mission: null })
  const values = options.map(o => o.value)
  expect(new Set(values).size).toBe(values.length)
  // A shared task stands for the HRS task behind it; a mission that only holds a cap is no choice.
  expect(values).toEqual(expect.arrayContaining(['pm-mission:s1', 'pm-mission:local', 'hrs:101', 'hrs:103', 'hrs:104', 'hrs:106', 'hrs:130', 'hrs:141']))
  for (const hidden of ['hrs:105', 'hrs:102', 'hrs:120', 'hrs:121', 'hrs:140', 'pm-mission:s2', 'pm-mission:cap']) expect(values, hidden).not.toContain(hidden)
  // Favourite projects first.
  expect(options[0].value).toBe('hrs:103')
  expect(current.value).toBe('hrs:103')
  const bank = options.find(o => o.value === 'pm-mission:s1')!
  expect(bank).toMatchObject({ label: 'Orchid · Data platform · Discovery phase · Shared', customer: 'Orchid', taskId: 105, missionId: 's1' })
  for (const words of ['orchid disc', 'the bank phase', 'Orchid Bank phase']) expect(searchOptions(options, words).map(o => o.value), words).toEqual(['pm-mission:s1'])
  // The shown name with Hebrew in it carries invisible direction marks. Editing it still finds the task.
  expect(searchOptions(options, '\u2068ספורט הדגמה\u2069 · \u2068מכרז BI\u2069 · שעות').map(o => o.value)).toEqual(['hrs:103'])
  expect(searchOptions(options, '')).toHaveLength(options.length)
  expect(searchOptions(options, 'nothing like this')).toEqual([])
})

test('the present task is always in the list, and a shared task never offers the bare task behind it', () => {
  const gone = { ...row(103, '09:00', '10:00', 'x'), taskId: 999, taskName: 'Closed task', projectInstance: 'Old project' }
  const closed = editOptions({ tasks, missions: [], row: gone, mission: null })
  expect(closed.current).toMatchObject({ value: 'hrs:999', label: 'Old project · Closed task' })
  expect(closed.options).toContainEqual(closed.current)
  // The shared task was renamed to another customer: its base would be listed again.
  const moved = shared('s1', 'Discovery phase', 105, 'Renamed customer', null)
  const list = editOptions({ tasks, missions: [moved], row: row(105, '09:00', '10:00', 'x'), mission: moved })
  expect(list.current).toMatchObject({ value: 'pm-mission:s1', customer: 'Renamed customer', project: 'Renamed customer', label: 'Renamed customer · Discovery phase · Shared' })
  expect(list.options.map(o => o.value)).not.toContain('hrs:105')
  expect(list.options.map(o => o.value)).toContain('hrs:104')
})

test('the summary names the first difference, the times and a new comment', () => {
  const { options, current } = editOptions({ tasks, missions: [], row: row(105, '09:00', '12:30', 'x'), mission: null })
  const first = formOf(row(105, '09:00', '12:30', 'words'), current.value)
  const by = (value: string) => options.find(o => o.value === value)!
  const summary = (change: Partial<typeof first>) => editSummary(row(105, '09:00', '12:30', 'words'), { ...first, ...change }, current, by(change.option ?? current.value))
  expect(summary({ option: 'hrs:103', to: '13:00' })).toEqual({ parts: [{ was: 'Orchid Bank', now: 'ספורט הדגמה' }, { was: '09:00–12:30', now: '09:00–13:00' }], comment: false })
  expect(summary({ option: 'hrs:104', comment: 'other' })).toEqual({ parts: [{ was: 'Discovery', now: 'Architecture' }], comment: true })
  // A length has no leading zero, a time of day has one.
  expect(['09:00', '04:30', '00:15', '12:05', ''].map(shortLength)).toEqual(['9:00', '4:30', '0:15', '12:05', ''])
})

test('the Jira issue follows the task: shared tasks own one, a customer keeps the linked one', () => {
  const plain = (customer: string) => ({ mission: null, customer })
  const mission = { mission: shared('s1', 'Discovery phase', 105, 'Orchid Bank', null), customer: 'Orchid Bank' }
  expect(issueAfter('OLD-1', plain('A'), plain('A'), 'MAP-1')).toBe('OLD-1')
  expect(issueAfter('OLD-1', plain('A'), plain('B'), 'MAP-1')).toBe('MAP-1')
  expect(issueAfter('OLD-1', plain('A'), plain('B'), null)).toBeNull()
  expect(issueAfter(null, plain('A'), plain('B'), 'MAP-1')).toBeNull()
  expect(issueAfter(null, plain('A'), mission, null)).toBe('DEMO-105')
  expect(issueAfter('DEMO-105', mission, plain('Orchid Bank'), 'MAP-1')).toBe('MAP-1')
})

const list = editOptions({ tasks, missions: [], nicknames: [{ alias: 'הבנק', customer: 'Orchid Bank' }], row: row(103, '09:00', '12:30', 'גיבוש דרישות'), mission: null })
const base = { from: '09:00', to: '12:30', comment: 'גיבוש דרישות' }
const read = (text: string, current = 'hrs:103') => readEdit(text, { date: DAY, today: '2026-12-02', base, choices: list.options, current })

test('the free text line understands another customer or task in Hebrew and English', () => {
  for (const [text, option] of [
    ['move to Orchid Bank Architecture', 'hrs:104'], ['Move this report to Orchid Bank, task: Architecture', 'hrs:104'],
    ['תעביר לקמעונאות הדגמה פיתוח', 'hrs:102'], ['העבר את הדיווח ל-Architecture', 'hrs:104'], ['משימה: פיתוח', 'hrs:102'],
    ['תעביר ללקוח Birch Foods', 'hrs:106'], ['change customer from ספורט הדגמה to Birch Foods', 'hrs:106'], ['customer: Birch Foods', 'hrs:106'],
    ['change to Architecture', 'hrs:104'], ['Birch Foods', 'hrs:106'], ['שנה לקוח ל-Birch Foods', 'hrs:106'], ['move from ספורט הדגמה to Birch Foods', 'hrs:106']
  ] as const) expect(read(text).option, text).toBe(option)
  for (const text of ['move to Birch Foods 09:00–13:00', 'תעביר ל-Birch Foods 9:00-13:00', 'move to Birch Foods and change the hours to 09:00-13:00'])
    expect(read(text), text).toMatchObject({ option: 'hrs:106', from: '09:00', to: '13:00', comment: base.comment, message: '' })
  expect(read('move to Birch Foods 4h, prepared slides')).toMatchObject({ option: 'hrs:106', from: '09:00', to: '13:00', comment: 'prepared slides' })
  expect(read('move to Birch Foods, comment: move to the new office')).toMatchObject({ option: 'hrs:106', comment: 'move to the new office' })
})

test('several or no matching tasks ask for a choice and keep the rest of the sentence', () => {
  expect(read('תעביר ל-Orchid Bank עד 13:00')).toMatchObject({ option: null, search: 'Orchid Bank', to: '13:00' })
  expect(read('תעביר ל-Orchid Bank').message).toMatch(/^2 tasks match/)
  expect(read('move to Discovery')).toMatchObject({ option: null, search: 'Discovery' })
  // Within the present customer a task name is enough.
  expect(read('move to Discovery', 'hrs:104').option).toBe('hrs:105')
  expect(read('תעביר להבנק').search).toBe('הבנק')
  expect(read('move to Orchid Bank, task: Painting')).toMatchObject({ option: null, search: 'Painting', comment: base.comment })
  expect(read('move to Nowhere Ltd')).toMatchObject({ option: null, search: 'Nowhere Ltd', comment: base.comment })
  expect(read('move to ספורט הדגמה')).toMatchObject({ option: 'hrs:103', message: expect.stringContaining('already on') })
})

test('ordinary words stay a comment or a time, as before', () => {
  for (const [text, comment] of [
    ['prepared slides for the board', 'prepared slides for the board'], ['Discovery', 'Discovery'], ['move files to the server', 'move files to the server'],
    ['comment: move to Orchid Bank', 'move to Orchid Bank'], ['project kickoff meeting', 'project kickoff meeting'], ['לימוד המערכת', 'לימוד המערכת']
  ]) {
    const got = read(text)
    expect(got.option, text).toBeNull()
    expect(got.search, text).toBe('')
    expect(got.comment.endsWith(comment.replace(/^project /, '')), text + ' -> ' + got.comment).toBe(true)
  }
  expect(read('10:00-12:00, ייעוץ')).toMatchObject({ from: '10:00', to: '12:00', comment: 'ייעוץ', option: null })
  for (const bad of ['tomorrow 10–12', 'move to Birch Foods tomorrow', 'change to 20h', '09:00-12:30']) expect(() => read(bad), bad).toThrow()
})

test('a report that has only hours takes a new length and comment from the text, not times or a task', () => {
  const hours = (text: string) => readEdit(text, { date: DAY, today: '2026-12-02', base: { from: '', to: '', comment: 'day off', hours: '09:00' }, choices: list.options, current: 'hrs:107' })
  for (const [text, length] of [['add 30 minutes', '09:30'], ['תקצר ל-4 שעות', '04:00'], ['half an hour less', '08:30']]) expect(hours(text), text).toMatchObject({ hours: length, from: '', to: '' })
  for (const text of ['finish at 13:00', 'move 30 minutes later', 'reduce by 10h']) expect(() => hours(text), text).toThrow()
  expect(hours('4h')).toMatchObject({ hours: '04:00', comment: 'day off', option: null })
  expect(hours('comment: half a day')).toMatchObject({ hours: '09:00', comment: 'half a day' })
  expect(() => hours('10:00-12:00')).toThrow(/only the hours/)
  expect(() => hours('move to Orchid Bank Architecture')).toThrow(/only the hours/)
})

test('typed words change a report until midnight as they change every other one', () => {
  const late = (text: string, to = '00:00', from = '22:00') => { const got = readEdit(text, { date: DAY, today: '2026-12-02', base: { from, to, comment: 'release' }, choices: list.options, current: 'hrs:103' }); return `${got.from}-${got.to} ${got.comment}${got.option ? ' ' + got.option : ''}` }
  // HRS writes this midnight as 00:00, and so it goes back.
  for (const [text, result] of [['comment: rollback done', '22:00-00:00 rollback done'], ['rollback done', '22:00-00:00 rollback done'], ['start at 21:00', '21:00-00:00 release'], ['תתחיל ב-21:00', '21:00-00:00 release'],
    ['an hour less', '22:00-23:00 release'], ['שעה פחות', '22:00-23:00 release'], ['shorten by 30 minutes', '22:00-23:30 release'], ['an hour earlier', '21:00-23:00 release'], ['1 hour', '22:00-23:00 release'], ['until 23:00', '22:00-23:00 release'],
    ['21:00-00:00', '21:00-00:00 release'], ['21:00-24:00', '21:00-00:00 release'], ['21:00-23:59', '21:00-23:59 release'], ['start at 21:00, comment: 20:00-00:00 window', '21:00-00:00 20:00-00:00 window'],
    ['move to Orchid Bank Architecture', '22:00-00:00 release hrs:104']] as const) expect(late(text), text).toBe(result)
  // The app ends a report at 23:59, so that is where one ends that was not until midnight in HRS.
  for (const [text, result] of [['21:00-00:00', '21:00-23:59 release'], ['21:00-24:00', '21:00-23:59 release'], ['until 24:00', '20:00-23:59 release'], ['עד 00:00', '20:00-23:59 release'], ['add an hour', '20:00-23:59 release'], ['make it 4 hours', '20:00-23:59 release'], ['an hour later', '21:00-23:59 release']] as const)
    expect(late(text, '23:00', '20:00'), text).toBe(result)
  // Another day is still another day, and what is there already is no change.
  for (const text of ['add an hour', '3 hours', 'an hour later']) expect(() => late(text), text).toThrow('same day')
  for (const text of ['22:00-00:00', 'until 24:00', '2 hours']) expect(() => late(text), text).toThrow('No changes')
  expect(() => late('until 24:00', '23:59')).toThrow('No changes')
  expect(() => late('00:00-09:00', '23:00', '20:00')).not.toThrow()
})

test('Smart Log asks about a longer or shorter report: no new report, no wrong total', () => {
  for (const text of ["extend yesterday's report by 30 minutes", 'shorten yesterday by 1h', 'להאריך את הדיווח של אתמול בחצי שעה', 'תקצר את הדיווח של אתמול בשעה'])
    expect(detectReportIntent(text, '2026-12-02'), text).toMatchObject({ kind: 'clarify', message: expect.stringContaining('longer or shorter') })
  expect(detectReportIntent("extend yesterday's report to 4h", '2026-12-02')).toMatchObject({ kind: 'edit', date: DAY, instruction: '4h' })
  for (const text of ['extend the login page 2h', 'תאריך: אתמול, שעתיים פיתוח', 'תוסיף שעה לאתמול']) expect(detectReportIntent(text, '2026-12-02').kind, text).toBe('create')
})

test('a request from Smart Log selects its row by whole words', () => {
  expect(selectorMatches('בספורט', ['ספורט הדגמה'])).toBe(true)
  expect(selectorMatches('Orchid', ['Orchid Bank'])).toBe(true)
  expect(selectorMatches('Orch', ['Orchid Bank'])).toBe(false)
  expect(selectorMatches('', [])).toBe(true)
})

test('commands about the time change only the times: one end, more or less, or the whole report', () => {
  // The report is 09:00–12:30.
  for (const [text, from, to] of [
    ['start at 8:30', '08:30', '12:30'], ['התחלתי ב-8:30', '08:30', '12:30'], ['finish at 13:00', '09:00', '13:00'], ['סיימתי בארבע', '09:00', '16:00'],
    ['שנה את הסיום ל-13:00', '09:00', '13:00'], ['change the end to 13:00', '09:00', '13:00'], ['start at 8:30 and finish at 13:00', '08:30', '13:00'],
    ['התחלתי ב-8:30 וסיימתי ב-13:00', '08:30', '13:00'], ['add 30 minutes', '09:00', '13:00'], ['add half an hour', '09:00', '13:00'], ['+30m', '09:00', '13:00'],
    ['תוסיף חצי שעה', '09:00', '13:00'], ['להאריך בשעה', '09:00', '13:30'], ['תאריך ב-30 דקות', '09:00', '13:00'], ['1 hour more', '09:00', '13:30'],
    ['shorten by 30 minutes', '09:00', '12:00'], ['תקצר ב-30 דקות', '09:00', '12:00'], ['חצי שעה פחות', '09:00', '12:00'],
    ['extend to 4h', '09:00', '13:00'], ['להאריך ל-4 שעות', '09:00', '13:00'], ['להאריך עד 14:00', '09:00', '14:00'],
    // A start behind the end moves the report, its length stays.
    ['start at 13:00', '13:00', '16:30'],
    ['start 30 minutes earlier', '08:30', '12:30'], ['תסיים חצי שעה מאוחר יותר', '09:00', '13:00'],
    ['one more hour', '09:00', '13:30'], ['make it 30 minutes longer', '09:00', '13:00'], ['longer by 30 minutes', '09:00', '13:00'], ['2 fewer hours', '09:00', '10:30'],
    ['2h', '09:00', '11:00'], ['half an hour', '09:00', '09:30'], ['only 2h', '09:00', '11:00'], ['רק שעתיים', '09:00', '11:00'], ['make it 10:00-12:00', '10:00', '12:00'],
    ['start at 10:00 for 2h', '10:00', '12:00'], ['זה התחיל ב-10:00 ונגמר ב-12:00', '10:00', '12:00'], ['change the report to finish at 13:00', '09:00', '13:00'],
    ['move it an hour later', '10:00', '13:30'], ['להזיז חצי שעה קדימה', '09:30', '13:00'], ['להקדים בשעה', '08:00', '11:30'], [DAY + ' add 30 minutes', '09:00', '13:00'], ['yesterday add 30 minutes', '09:00', '13:00']
  ]) expect(read(text), text).toEqual({ ...base, from, to, option: null, search: '', message: '', exact: false })
  expect(read('move to Birch Foods and add 30 minutes, prepared slides')).toMatchObject({ option: 'hrs:106', from: '09:00', to: '13:00', comment: 'prepared slides' })
  expect(read('תעביר ל-Birch Foods ותוסיף חצי שעה')).toMatchObject({ option: 'hrs:106', from: '09:00', to: '13:00', comment: base.comment })
  // The rest of the sentence is the comment as it was typed.
  for (const [text, comment] of [['finish at 13:00, wrote docs and 3 reports', 'wrote docs and 3 reports'], ['finish at 13:00, fixed login; update docs', 'fixed login; update docs'], ['add tests for login 4h', 'add tests for login']])
    expect(read(text), text).toMatchObject({ from: '09:00', to: '13:00', comment })
  // The same first words without a time are a comment.
  for (const text of ['add tests for login', 'end to end tests', 'another review of the plan', 'start of sprint planning', 'סיום פיתוח', 'עוד בדיקות'])
    expect(read(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: text })
  // Half understood or impossible: nothing is filled.
  for (const text of ['add 2h testing', '2h more testing', 'by 30 minutes', 'move 30 minutes', 'push it back 30 minutes', 'reduced load time by 30 minutes', 'change the comment', 'שנה לקוח', '10:00-11:00, comment:', 'cut 5h', 'extend by 12h', 'finish at 8:00', 'tomorrow add 30 minutes', 'finish at 12:30']) expect(() => read(text), text).toThrow()
})

test('a long odd text is answered at once', () => {
  const started = Date.now()
  for (const word of ['extend ', 'להאריך ', 'start ', 'the report ', 'עוד ', 'שעה ו', 'move to Birch Foods, ', 'לל', 'by 1h ', 'change the comment to a, ']) for (const end of ['', 'x', '1h']) {
    const text = word.repeat(60) + end
    try { read(text) } catch { /* refused */ }
    detectReportIntent(text, '2026-12-02')
  }
  expect(Date.now() - started).toBeLessThan(10_000)
})

test('a comment that is named as one is taken word for word, also with times and names in it', () => {
  for (const [text, comment] of [
    ['comment: add 30 minutes of buffer', 'add 30 minutes of buffer'], ['הערה: פגישה של 30 דקות עם Orchid Bank', 'פגישה של 30 דקות עם Orchid Bank'],
    ['change the comment to reviewed, tested and shipped in 2h', 'reviewed, tested and shipped in 2h'], ['שנה את ההערה לתיקון נתונים', 'תיקון נתונים'], ['comment: fixed DEMO-17', 'fixed DEMO-17']
  ]) expect(read(text), text).toEqual({ ...base, comment, option: null, search: '', message: '', exact: true })
  expect(read('finish at 13:00 and change the comment to done with 9-10')).toMatchObject({ from: '09:00', to: '13:00', comment: 'done with 9-10' })
  // After "change the comment to …" a last part that is plainly another change still counts.
  expect(read('change the comment to fixed login, 10:00-12:00')).toMatchObject({ from: '10:00', to: '12:00', comment: 'fixed login', option: null })
  expect(read('שנה את ההערה לתיקון נתונים ותעביר ל-Birch Foods')).toMatchObject({ from: '09:00', to: '12:30', comment: 'תיקון נתונים', option: 'hrs:106' })
  expect(read('change the comment to kickoff, move to the new office')).toMatchObject({ comment: 'kickoff, move to the new office', option: null })
  expect(() => read('comment: ' + base.comment)).toThrow(/No changes/)
  expect(() => read('comment: x [HRS-PM:abc]')).toThrow()
})

test('the month copy of a moved report: the old project loses the hours, the new one has them once', () => {
  type Place = { task: number; customer: string; project: string; shared?: string }
  const bank: Place = { task: 104, customer: 'orchid bank', project: 'data platform' }
  const foods: Place = { task: 106, customer: 'birch foods', project: 'reporting' }
  const phase: Place = { ...bank, shared: 's1' }, other: Place = { ...bank, shared: 's2' }, abroad: Place = { ...foods, task: 104, shared: 's3' }
  // The rows as App.tsx sends them and as the server keeps them.
  const copy = (place: Place, from: string, to: string, index: number, comment = 'work') => ({
    id: ['hrs', 7, DAY, place.task, place.customer, place.project, '01:00', comment, from, to, index].join('|'), attribution_fallback: false,
    employee_id: 7, employee_name: 'Fixture', customer: place.customer, project: place.project, task_id: place.task, task_name: place.shared ?? 'task ' + place.task,
    report_date: DAY, seconds: 3600, comment, reporting_from: 'HOME', from_time: from, to_time: to, shared_fictive_task_id: place.shared ?? null, source: 'hrs' })
  const saved = ({ attribution_fallback: _, ...row }: ReturnType<typeof copy>) => ({ ...row, synced_by: 'me' })
  const plan = (was: Place, now: Place, from = '09:00', to = '10:00') => {
    // A second report of the target task keeps its place next to the moved one.
    const stays = copy(now, '12:00', '13:00', 1, 'other')
    const before = [saved(copy(was, '09:00', '10:00', 0)), saved(stays)], after = [copy(now, from, to, 0), stays]
    const { creates, updates, stale, adopt, review } = planPersonalWrites(after, before, 'me', new Set([DAY]))
    expect([adopt, review]).toEqual([[], 0])
    const rows = [...before.filter(row => !stale.includes(row.id) && !updates.some(u => u.id === row.id)), ...creates, ...updates]
    return rows.map(row => [row.customer, row.task_id, row.shared_fictive_task_id, row.from_time].join(' ')).sort()
  }
  const done = (place: Place, from = '09:00') => ['12:00', from].map(at => [place.customer, place.task, place.shared, at].join(' ')).sort()
  for (const [was, now] of [[bank, foods], [bank, { ...foods, shared: 's4' }], [phase, foods], [phase, other], [other, phase], [phase, abroad]] as const) {
    expect(plan(was, now), was.shared + ' to ' + now.shared).toEqual(done(now))
    expect(plan(was, now, '08:00', '09:00'), 'also with a new time').toEqual(done(now, '08:00'))
  }
  // Leaving a shared task for the bare HRS task behind it would not reach the copy. That is why editOptions never offers it.
  expect(plan(abroad, bank)).toEqual(['birch foods 104 s3 09:00', 'orchid bank 104  12:00'])
})

test('errors reach the user without technical prefixes', () => {
  const remote = (text: string) => Error("Error invoking remote method 'hrs:logWork': Error: " + text)
  expect(plainProblem(remote('HRS rejected the save (400).'))).toBe('HRS rejected the save (400). Nothing was saved.')
  expect(plainProblem(remote('AUTH_REQUIRED'))).toBe('HRS ended the sign-in. Sign in again. Nothing was saved.')
  expect(plainProblem(remote('JIRA_DELETE_UNCERTAIN: Verify the result before retrying.'))).toBe('Verify the result before retrying.')
  expect(plainProblem(remote('JIRA 500: try later'))).toBe('JIRA 500: try later.')
  expect(plainProblem(Error('Orchid Bank / Payments is capped at 40h.'))).toBe('Orchid Bank / Payments is capped at 40h.')
  // An outage and a missing connection say what happened, alone and in the middle of a longer message.
  expect(signedOutText(String(remote('HRS_TEMPORARY_UNAVAILABLE: HRS returned 503')))).toMatch(/^(?:Error: )?HRS is not available at the moment\.$/)
  expect(signedOutText('Stopped at Mon 21 Dec 09:00: HRS returned 502. Confirmed 1 of 3')).toBe('Stopped at Mon 21 Dec 09:00: HRS is not available at the moment. Confirmed 1 of 3')
  expect(signedOutText("Error invoking remote method 'hrs:logWork': TypeError: fetch failed")).toBe('There is no connection.')
})
