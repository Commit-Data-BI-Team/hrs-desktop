import { expect, test } from '@playwright/test'
import { worldOf } from '../ai/botti-world'
import { monthOf, rows, TODAY } from './botti-data'
import type { Table } from '../../src/ai/contract'
import { shiftDay } from '../../src/capForecast'
import { clock } from '../../src/clock'
import { dig, type DigSource } from '../../src/botti/dig'
import { wrongView } from '../../src/botti/fit'
import type { Dig, Dimension, Layer, View } from '../../src/botti/page'
import { plainPage, viewOf } from '../../src/botti/plain'
import { sentenceOf } from '../../src/botti/sentence'
import { picked, shapeOf, wordsOf } from '../../src/botti/shape'
import { lineage } from '../../src/botti/threads'

// The page for a single table when nobody composed one, with the real tables of many questions: which form it gets, and what the app says
// about it. The same table without its values, as an older answer has it, must be readable, too.

type Asked = Partial<Dig> & { manager?: boolean }
const NO: Dig = { about: 'reports', from: '2026-12-01', to: TODAY, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', split: '', groups: [], only: '', list: false, calc: [] }
const HALF = { from: '2026-07-01' }, NOV = { from: '2026-11-01', to: '2026-11-30' }, TUESDAY = { from: '2026-12-08', to: '2026-12-08' }, THEN = { versusFrom: '2026-11-01', versusTo: '2026-11-17' }, ALL = { about: 'caps' as const, from: '', to: '' }
const table = async ({ manager = false, ...asked }: Asked, more: Partial<DigSource> = {}): Promise<Table> => {
  const source: DigSource = { ...worldOf({ manager }), internal: customer => customer === 'Office', threads: async (from, to) => { const own = rows().filter(({ date }) => from <= date && date <= to); return { rows: own, all: lineage(own) } }, ...more }
  return (await dig([{ ...NO, ...asked }], source, null))[0]
}
const bare = ({ title, head, rows, total, notes }: Table): Table => ({ title, head, rows, total, notes }), plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '')

/** A view in one line: "ring color=Customer size=Hours". */
function formOf(view: View): string {
  const part = (name: string, value: string | number | string[]) => (value && String(value) ? [`${name}=${value}`] : [])
  const mark = ({ mark, ...places }: Layer) => [mark, ...Object.entries(places).flatMap(([name, field]) => part(name, field))].join(' ')
  switch (view.as) {
    case 'chart': return [view.layers.map(mark).join(' + '), ...part('sort', view.sort), ...part('top', view.top), ...view.lines.map(({ at, text }) => `line ${text} ${at}`)].join(', ')
    case 'items': return ['items', ...part('name', view.name), ...part('more', view.more), ...part('value', view.value), ...part('bar', view.bar), ...part('group', view.group), ...part('sort', view.sort), ...part('top', view.top)].join(' ')
    case 'numbers': return `numbers ${view.figures.map(({ name, row, field, of }) => `${name}: ${row}/${field}${of && ` of ${of}`}`).join(', ')}`
    default: return view.as
  }
}
const CASES: Record<string, [asked: Asked, form: string, english: string, hebrew: string][]> = {
  'one time as a whole': [
    [{}, 'numbers Hours: total/Hours, Internal: Internal/Hours of Hours, Days: total/Days', '106:30 from 1 to 17 December, 6:00 of it internal.', '106:30 שעות בין 1 ל-17 בדצמבר, 6:00 מהן פנימיות.'],
    [{ customers: ['Acme'], by: 'customer' }, 'numbers Hours: Acme/Hours, Of all hours: Acme/Of all hours, Days: Acme/Days', '43:00 for Acme from 1 to 17 December, 40% of all hours.', '43:00 שעות עבור Acme בין 1 ל-17 בדצמבר, 40% מכל השעות.'],
    [{ about: 'meetings' }, 'numbers Hours: total/Hours, To report: To report/Hours of Hours, Meetings: total/Meetings', '8:30 in 8 meetings from 1 to 17 December, 2:30 of it not reported yet.', '8:30 שעות ב-8 פגישות בין 1 ל-17 בדצמבר, 2:30 מהן עוד לא דווחו.']
  ],
  'parts of a whole': [
    [{ by: 'customer' }, 'ring color=Customer size=Hours', '106:30 from 1 to 17 December, 43:00 of it for Acme.', '106:30 שעות בין 1 ל-17 בדצמבר, 43:00 מהן עבור Acme.'],
    [{ by: 'customer', ...TUESDAY }, 'numbers Contoso: Contoso/Hours of Hours, Acme: Acme/Hours of Hours', '6:00 on Tuesday 8 December, most of it for Contoso.', '6:00 שעות ביום שלישי, 8 בדצמבר, רובן עבור Contoso.'],
    [{ by: 'task' }, 'items name=Task more=Project value=Hours bar=Hours sort=most top=10', '106:30 from 1 to 17 December, 32:00 of it for Payments screen.', '106:30 שעות בין 1 ל-17 בדצמבר, 32:00 מהן עבור Payments screen.'],
    // Colleagues are compared, not divided.
    [{ about: 'team', by: 'person', manager: true }, 'bar x=Hours y=Person, sort=most', '399:30 from 1 to 17 December, 114:00 of it by Omer Cohen.', '399:30 שעות בין 1 ל-17 בדצמבר, 114:00 מהן של Omer Cohen.']
  ],
  'what runs in time': [
    [{ by: 'month', ...HALF }, 'bar x=Month y=Hours', '1038:00 from 1 July to 17 December, the most in July: 201:00.', '1038:00 שעות מ-1 ביולי עד 17 בדצמבר, הכי הרבה ביולי: 201:00.'],
    [{ by: 'day', ...HALF }, 'cell x=Week y=Weekday color=Hours', '1038:00 from 1 July to 17 December.', '1038:00 שעות מ-1 ביולי עד 17 בדצמבר.'],
    [{ by: 'weekday' }, 'bar x=Weekday y=Hours', '106:30 from 1 to 17 December, the most on Thursdays: 26:00.', '106:30 שעות בין 1 ל-17 בדצמבר, הכי הרבה בימי חמישי: 26:00.'],
    [{ by: 'month', from: '2026-11-01' }, 'numbers November 2026: November 2026/Hours, December 2026: December 2026/Hours', '304:00 from 1 November to 17 December, the most in November: 197:30.', '304:00 שעות מ-1 בנובמבר עד 17 בדצמבר, הכי הרבה בנובמבר: 197:30.']
  ],
  'two dimensions': [
    [{ by: 'month', split: 'customer', ...HALF }, 'bar x=Month y=Hours color=Customer stack=stack', '1038:00 from 1 July to 17 December, the most in July: 201:00.', '1038:00 שעות מ-1 ביולי עד 17 בדצמבר, הכי הרבה ביולי: 201:00.'],
    [{ by: 'week', split: 'weekday', ...HALF }, 'cell x=Week y=Weekday color=Hours', '1038:00 from 1 July to 17 December.', '1038:00 שעות מ-1 ביולי עד 17 בדצמבר.'],
    // A task belongs to one project, so it stands below it.
    [{ by: 'project', split: 'task' }, 'items name=Task value=Hours group=Project sort=most top=12', '106:30 from 1 to 17 December, 43:00 of it for Acme / Web shop.', '106:30 שעות בין 1 ל-17 בדצמבר, 43:00 מהן עבור Acme / Web shop.']
  ],
  'two times': [
    [{ ...THEN }, 'numbers 1–17 Dec 2026: 1–17 Dec 2026/Hours, 1–17 Nov 2026: 1–17 Nov 2026/Hours, Difference: 1–17 Dec 2026/Difference', '106:30 from 1 to 17 December, 9:30 less than from 1 to 17 November.', '106:30 שעות בין 1 ל-17 בדצמבר, 9:30 פחות מאשר בין 1 ל-17 בנובמבר.'],
    [{ by: 'customer', ...THEN }, 'bar x=Difference y=Customer, sort=most', '106:30 from 1 to 17 December, 9:30 less than from 1 to 17 November. The largest change is גלים: 16:30 less.', '106:30 שעות בין 1 ל-17 בדצמבר, 9:30 פחות מאשר בין 1 ל-17 בנובמבר. השינוי הגדול ביותר: גלים, 16:30 פחות.'],
    [{ by: 'week', ...THEN }, 'bar x=Week y=1–17 Dec 2026 + tick x=Week y=1–17 Nov 2026', '106:30 from 1 to 17 December, 9:30 less than from 1 to 17 November.', '106:30 שעות בין 1 ל-17 בדצמבר, 9:30 פחות מאשר בין 1 ל-17 בנובמבר.']
  ],
  'days': [
    [{ about: 'days' }, 'bar x=Day y=Reported, line Target 9:00', '106:30 of 117:00 from 1 to 17 December, 12:30 missing on 5 days, other days make up for some of it.', '106:30 מתוך 117:00 שעות בין 1 ל-17 בדצמבר, חסרות 12:30 ב-5 ימים, ימים אחרים משלימים חלק מהן.'],
    // Three long days make up for some of it, so how much is missing would look like a mistake.
    [{ about: 'days', by: 'week' }, 'bar x=Week y=Reported + tick x=Week y=Target', '106:30 of 117:00 from 1 to 17 December.', '106:30 מתוך 117:00 שעות בין 1 ל-17 בדצמבר.'],
    [{ about: 'days', only: 'gaps' }, 'items name=Day more=Reported,Target value=Missing top=10', '12:30 missing on 5 days from 1 to 17 December.', 'חסרות 12:30 שעות ב-5 ימים בין 1 ל-17 בדצמבר.'],
    [{ about: 'days', only: 'over' }, 'items name=Day more=Reported,Target value=Over top=10', '2:00 over the target on 2 days from 1 to 17 December.', '2:00 שעות מעבר ליעד ביומיים בין 1 ל-17 בדצמבר.'],
    [{ about: 'days', only: 'off', from: '2026-09-01', to: '2026-09-30' }, 'items name=Day more=State value=Reported top=10', '11 days off in September.', '11 ימי חופש בספטמבר.'],
    // Of days off their number counts, not the few hours on them.
    [{ about: 'days', only: 'off', by: 'month', ...HALF }, 'bar x=Month y=Days', '52 days off from 1 July to 17 December.', '52 ימי חופש מ-1 ביולי עד 17 בדצמבר.']
  ],
  'one by one': [
    [{ list: true }, 'items name=Comment more=Time,Project,Task value=Hours group=Day top=20', '106:30 in 29 reports from 1 to 17 December.', '106:30 שעות ב-29 דיווחים בין 1 ל-17 בדצמבר.'],
    [{ list: true, ...TUESDAY }, 'items name=Comment more=Time,Project,Task value=Hours top=20', '6:00 in 2 reports on Tuesday 8 December.', '6:00 שעות בשני דיווחים ביום שלישי, 8 בדצמבר.'],
    [{ about: 'meetings', only: 'toReport' }, 'items name=Meeting more=Time,Customer value=Hours group=Day top=20', '2:30 in 3 meetings from 1 to 17 December.', '2:30 שעות ב-3 פגישות בין 1 ל-17 בדצמבר.'],
    // They are shown with everything that can be done with them, and a second sentence about them would say nothing new.
    [{ about: 'threads' }, 'items name=Matter more=Customer value=Hours', '', ''], [{ about: 'mail', from: '', to: '' }, 'items name=To do more=Who,Until', '', '']
  ],
  // That there is none is said once. A table that says more than that, or by when there was one, stays.
  'nothing': [
    [{ by: 'customer', from: '2025-01-01', to: '2025-12-31' }, '', 'No hours in 2025.', 'אין שעות ב-2025.'],
    [{ about: 'days', only: 'missing' }, 'table', 'No days without a report from 1 to 17 December.', 'אין ימים בלי דיווח בין 1 ל-17 בדצמבר.'],
    [{ about: 'days', only: 'missing', by: 'week' }, 'table', 'No days without a report from 1 to 17 December.', 'אין ימים בלי דיווח בין 1 ל-17 בדצמבר.'],
    // Nothing but zeros is no picture.
    [{ about: 'days', by: 'weekday', from: '2026-12-12', to: '2026-12-12' }, 'table', '0:00 on Saturday 12 December.', '0:00 שעות ביום שבת, 12 בדצמבר.']
  ]
}
for (const [name, cases] of Object.entries(CASES)) test(`the page of a table: ${name}`, async () => {
  for (const [asked, form, english, hebrew] of cases) {
    const found = await table(asked), { say, views, next } = plainPage(found, 1), about = JSON.stringify(asked)
    expect([views.map(formOf), next], about).toEqual([form ? [form] : [], []])
    expect([plain(say), plain(sentenceOf(found, 'כמה שעות?'))], about).toEqual([english, hebrew])
    for (const view of views) expect(view, about).toMatchObject({ title: found.title, table: 1, note: '', width: 'full' })
  }
})

test('the number of the table and what an engine said stay as they are', async () => {
  const found = await table({ by: 'customer' })
  expect(viewOf(found, 3)).toMatchObject({ table: 3, title: 'Hours by customer, 1–17 Dec 2026' })
  expect(plainPage(found, 2, 'Mostly the shop.', 'כמה?')).toMatchObject({ say: 'Mostly the shop.', views: [{ table: 2 }], next: [] })
  // The year is only said when the question names it.
  expect(sentenceOf(found, 'How was December 2026?')).toBe('106:30 from 1 to 17 December 2026, 43:00 of it for Acme.')
})

test('nobody is the largest where some customers did not load', async () => {
  const nameless: Partial<DigSource> = { month: async month => ({ ...monthOf(month), ...(month === '2026-11' ? { namesKnown: false as const } : {}) }) }, english = async (asked: Asked) => plain(sentenceOf(await table(asked, nameless)))
  expect(await english({ by: 'customer', ...NOV })).toBe('197:30 in November.')
  expect(await english({ by: 'customer', ...THEN })).toBe('106:30 from 1 to 17 December, 9:30 less than from 1 to 17 November.')
  expect(await english({ by: 'project', split: 'task', ...NOV })).toBe('197:30 in November.')
  expect(await english({ by: 'customer' })).toBe('106:30 from 1 to 17 December, 43:00 of it for Acme.')
  expect(await english({ by: 'weekday', ...NOV })).toMatch(/^197:30 in November, the most on /)
})
test('tasks of the same name are told apart by their project', async () => {
  const same: Partial<DigSource> = { month: async month => { const data = monthOf(month); return { ...data, rows: data.rows.map(row => ({ ...row, task: 'Support', missionId: undefined, taskId: undefined })) } } }, english = async (asked: Asked) => plain(sentenceOf(await table(asked, same)))
  expect(await english({ by: 'task' })).toBe('106:30 from 1 to 17 December, 43:00 of it for Acme / Web shop · Support.')
  expect(await english({ by: 'task', split: 'week' })).toBe('106:30 from 1 to 17 December, 43:00 of it for Acme / Web shop · Support.')
  expect(await english({ by: 'task', ...THEN })).toBe('106:30 from 1 to 17 December, 9:30 less than from 1 to 17 November. The largest change is גלים / ממשקים · Support: 16:30 less.')
  expect(await english({ by: 'task', projects: ['Web shop'] })).toBe('43:00 for Support from 1 to 17 December.')
})

// ---------- caps and goals ----------

const mission = (await_: { name: string; hours: number; of: 'task' | 'project' }) => [{ id: await_.name, customerName: 'Acme', projectName: 'Web shop', name: await_.name, jiraIssueKey: '', hrsTaskIds: [], virtual: true, assignedEmployees: [], plannedHours: null, status: 'active', shared: true, dependencies: [], createdAt: '', updatedAt: '', cappedHours: await_.of === 'task' ? await_.hours : null, projectCappedHours: await_.of === 'project' ? await_.hours : null }] as unknown as DigSource['missions']
test('a cap says whether its hours are used or left, and a goal is no cap', async () => {
  const goal = { goals: [{ id: 'g', profileId: 'p', customer: 'Contoso', project: 'Reports', percent: 25, start: '2026-10-01', end: null }], missions: null }
  const one = (used: number): Partial<DigSource> => ({ goals: null, missions: mission({ name: 'Web shop', hours: 100, of: 'project' }), used: async (_customer, _project, days) => (days ? 0 : used * 60) })
  const cases: [Partial<DigSource>, form: string, english: string, hebrew: string][] = [
    [one(80), 'numbers Acme / Web shop: Acme / Web shop/Used of Cap, Left: Acme / Web shop/Left', '80:00 of 100:00 used, 20:00 left.', 'נוצלו 80:00 מתוך 100:00, נשארו 20:00.'],
    [one(104), 'numbers Acme / Web shop: Acme / Web shop/Used of Cap, Against the cap: Acme / Web shop/Left', '104:00 of 100:00 used, 4:00 over.', 'נוצלו 104:00 מתוך 100:00, 4:00 מעבר לתקרה.'],
    [{ goals: null, missions: mission({ name: 'Search', hours: 40, of: 'task' }), taskUsed: () => 39.5 * 3600 }, 'numbers Search: Acme / Web shop/Used of Cap, Left: Acme / Web shop/Left', '39:30 of 40:00 used, 0:30 left.', 'נוצלו 39:30 מתוך 40:00, נשארו 0:30.'],
    // Full is good here, so it is a line with a bar and never a single red number.
    [goal, 'items name=Project more=Used,Left value=Percent bar=Percent top=8', '17:00 of 51:45, 34:45 to go.', '17:00 מתוך 51:45, נשארו 34:45.'],
    [{}, 'items name=Project more=Task,Kind,Used,Left value=Percent bar=Percent top=8', 'Globex / Cloud move is over its limit: 214:00 of 200:00.', 'Globex / Cloud move מעבר לתקרה: 214:00 מתוך 200:00.']
  ]
  for (const [more, form, english, hebrew] of cases) {
    const found = await table(ALL, more)
    expect([formOf(viewOf(found, 1)), plain(sentenceOf(found)), plain(sentenceOf(found, 'כמה נשאר?'))]).toEqual([form, english, hebrew])
    expect(wrongView(viewOf(found, 1), [found])).toBe('')
  }
})

// ---------- whatever is asked ----------

const BY: Dimension[] = ['customer', 'project', 'task', 'work', 'kind', 'day', 'week', 'month', 'weekday', 'hour'], TIMES = [{}, HALF, NOV, TUESDAY]
test('whatever is asked, the view can be drawn and every number that is said stands in the table', async () => {
  const forms = new Set<string>()
  const asked: Asked[] = [
    ...TIMES.flatMap(time => BY.flatMap(by => [{ ...time, by }, { ...time, by, customers: ['Acme'] }, { ...time, by, ...THEN }])), ...BY.flatMap(by => BY.filter(split => split !== by).map(split => ({ by, split, ...HALF }))),
    ...TIMES.flatMap(time => (['customer', 'week', 'month', 'person', 'weekday', 'kind'] as const).flatMap(by => [{ ...time, about: 'meetings' as const, by }, { ...time, about: 'team' as const, by, manager: true }])), ...TIMES.flatMap(time => (['', 'missing', 'short', 'gaps', 'over', 'off'] as const).flatMap(only => (['', 'week', 'month', 'weekday'] as const).map(by => ({ ...time, about: 'days' as const, only, by }))))
  ]
  for (const one of asked) {
    const found = await table(one), about = JSON.stringify(one)
    for (const [table, isWhole] of [[found, true], [bare(found), false]] as const) {
      const { say, views: [view] } = plainPage(table, 1), hebrew = sentenceOf(table, 'כמה שעות?')
      if (view) forms.add(view.as === 'chart' ? view.layers.map(({ mark }) => mark).join('+') : view.as)
      if (view) expect(wrongView(view, [table]), `${about} ${isWhole}`).toBe('')
      else expect([table.rows, say === ''], about).toEqual([[], false])
      expect(say + hebrew, about).not.toMatch(/NaN|undefined|null|Infinity|\s\s|\.\.|\s[.,]/)
      // Its words, its values and its sums. How far two of them are apart is the only thing that is worked out here.
      const known = new Set([...table.rows.flat(), ...table.total, ...(table.data?.rows.flatMap(row => row.map((cell, i) => wordsOf(table.data!.fields[i], cell))) ?? [])].flatMap(cell => cell.match(/\d+:\d\d|\d+%/g) ?? []))
      const sums = shapeOf(table)?.fields.flatMap(({ kind }, i) => (kind === 'hours' ? [clock(shapeOf(table)!.rows.reduce((all, row) => all + (Number(row[i]) || 0), 0))] : [])) ?? []
      for (const number of `${say} ${hebrew}`.match(/\d+:\d\d|\d+%/g) ?? []) expect([...known, ...sums], `${about} ${say}`).toContain(number)
    }
  }
  expect([...forms].sort()).toEqual(['bar', 'bar+tick', 'cell', 'items', 'line', 'numbers', 'ring', 'table'].filter(form => forms.has(form)))
  expect(forms.size).toBeGreaterThanOrEqual(7)
})

// ---------- some rows of a table ----------

test('with only some of its rows a table still says the same about each of them', async () => {
  const found = await table({ about: 'threads', from: shiftDay(TODAY, -40) }), shape = shapeOf(found)!, some = [shape.rows[3], shape.rows[0]], { rows: words, total, data } = picked(shape, some), { ids, lines, all } = data!.threads!
  expect(data!.rows).toEqual(some)
  expect(words.map(([name]) => name)).toEqual(some.map(([name]) => name))
  expect(ids).toEqual([found.data!.threads!.ids[3], found.data!.threads!.ids[0]])
  expect(ids.map(id => all.threads.find(thread => thread.id === id)!.name)).toEqual(some.map(([name]) => name))
  expect([data!.behind, data!.keys!.map(({ all }) => all)]).toEqual([[3, 0].map(at => found.data!.behind![at]), found.data!.keys!.map(({ all }) => [3, 0].map(at => all[at]))])
  expect(lines?.length ?? 2).toBe(2)
  // The sum of all of them is not that of these.
  expect([total, data!.total]).toEqual([[], undefined])
  expect(picked(shape, [...shape.rows].reverse())).toMatchObject({ total: found.total, notes: found.notes })
})
test('a note goes with the row that it is about', async () => {
  const found = await table(ALL), shape = shapeOf(found)!, note = found.notes.find(note => / of the goal by today\.$/.test(note))!, name = note.slice(0, note.indexOf(': ')), isIts = (row: (typeof shape.rows)[number]) => shape.title(row) === name
  expect(shape.rows.some(isIts)).toBe(true)
  expect(picked(shape, shape.rows.filter(isIts)).notes).toContain(note)
  expect(picked(shape, shape.rows.filter(row => !isIts(row))).notes).not.toContain(note)
})
test('rows that the words left out are written when they are picked', async () => {
  const found = await table({ by: 'day', ...HALF }), shape = shapeOf(found)!
  expect(shape.rows.length).toBeGreaterThan(found.rows.length)
  // The oldest days are not among the words, and "82 more" is not true of a single one.
  const { rows: [first], notes } = picked(shape, [shape.rows[0]])
  expect([first.slice(0, 2), notes]).toEqual([['Wed 1 Jul 2026', clock(shape.amount(shape.rows[0], 'Hours'))], []])
})
