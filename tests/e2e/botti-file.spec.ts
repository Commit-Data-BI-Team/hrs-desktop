import { expect, test } from '@playwright/test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import * as XLSX from 'xlsx'
import type { Table } from '../../src/ai/contract'
import { createAsk, type AskSource } from '../../src/botti/ask'
import { dig } from '../../src/botti/dig'
import { excelOf } from '../../src/botti/file'
import type { Behind, ExcelFile, FileAsk, ThoughtAnswer } from '../../src/botti/page'
import { readThought } from '../../src/botti/rules'
import { mended, NO_DIG, think, wrongPage } from '../../src/botti/think'
import { excelQuery, namesFile, toExcel } from '../../src/botti/toExcel'
import { sheetNames } from '../../src/workbook'
import { ROUTES, TODAY, worldOf } from '../ai/botti-world'
import { lookUp, plain, QUARTER } from './botti-tables'
import { mainProcess } from './main-process'

// An answer of Botti as an Excel file: what stands in it when Excel opens it, who may ask for it and how, and where it is saved. No window,
// no real engine, and never the real Downloads folder.

type Sheets = FileAsk['sheets']
const sheet = (table: number, as: Sheets[number]['as'] = 'table', name = '') => ({ name, table, as })
const make = (tables: Table[], sheets: Sheets, name = '', source = worldOf()) => excelOf({ name, sheets }, tables, source)
const open = ({ content }: ExcelFile) => XLSX.read(content, { type: 'base64', cellNF: true })
const gridOf = (file: ExcelFile, name?: string, raw = false) => { const book = open(file); return XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name ?? book.SheetNames[0]], { header: 1, raw, defval: '' }) }
const cellAt = (file: ExcelFile, at: string): XLSX.CellObject | undefined => open(file).Sheets[open(file).SheetNames[0]][at]
const isRightToLeft = (file: ExcelFile) => Boolean(open(file).Workbook?.Views?.[0]?.RTL)
const report = (more: Partial<Behind>): Behind => ({ date: '2026-12-01', from: '09:00', to: '10:00', minutes: 60, customer: 'Acme', project: 'Web shop', task: 'Web shop', comment: 'Orders page', person: '', ...more })
/** A table of one customer with these reports behind it. */
const madeOf = (reports: Behind[]) => plain('Hours by customer for Acme, 1–17 Dec 2026', [{ name: 'Customer', kind: 'name' }, { name: 'Hours', kind: 'hours' }], [['Acme', reports.reduce((sum, { minutes }) => sum + minutes, 0)]], { behind: [reports] })

test('the reports of a month: one row each, with real dates, times and lengths, a filter and what they are together', async () => {
  const [table] = await lookUp({ by: 'customer' }), file = await make([table], [sheet(1, 'reports')]), rows = gridOf(file), book = open(file), page = book.Sheets.Reports
  expect([file.name, file.said, book.SheetNames]).toEqual(['December 2026.xlsx', '29 reports, 106:30', ['Reports']])
  expect(rows[0]).toEqual(['Date', 'Day', 'From', 'To', 'Hours', 'Decimal hours', 'Customer', 'Project', 'Task', 'Comment'])
  // The month itself has no times: those of each day were read for the file.
  expect(rows[1]).toEqual(['2026-12-01', 'Tuesday', '09:00', '14:00', '5:00', '5.00', 'Acme', 'Web shop', 'Payments screen', 'NW-42 deployed'])
  expect(rows).toHaveLength(31)
  expect(rows[30].slice(0, 6)).toEqual(['TOTAL', '', '', '', '106:30', '106.50'])
  expect(page['!autofilter']).toEqual({ ref: 'A1:J30' })
  expect([page.A2, page.C2, page.E2, page.F2].map(cell => [cell.t, cell.z])).toEqual([['n', 'yyyy-mm-dd'], ['n', 'hh:mm'], ['n', '[h]:mm'], ['n', '0.00']])
  expect(page.A2.v).toBe((Date.UTC(2026, 11, 1) - Date.UTC(1899, 11, 30)) / 86_400_000)
  // What Excel adds up is what stands below.
  const sum = (column: string) => Array.from({ length: 29 }, (_, i) => Number(page[`${column}${i + 2}`].v)).reduce((all, one) => all + one, 0)
  expect([sum('E') * 24, sum('F'), page.F31.v]).toEqual([expect.closeTo(106.5, 6), expect.closeTo(106.5, 6), 106.5])
  // In the order of time.
  expect(rows.slice(1, 30).map(row => `${row[0]} ${row[2]}`)).toEqual(rows.slice(1, 30).map(row => `${row[0]} ${row[2]}`).sort())
})

test('a list of reports is the same file, and that of colleagues says whose each one is', async () => {
  const [list, short] = await lookUp({ list: true }, { list: true, customers: ['Acme'] })
  expect(gridOf(await make([list], [sheet(1)]))).toEqual(gridOf(await make(await lookUp({ by: 'day' }), [sheet(1, 'reports')])))
  expect(await make([short], [sheet(1)])).toMatchObject({ name: 'Acme December 2026.xlsx', said: '11 reports, 43:00' })
  const both = gridOf(await make([madeOf([report({ person: 'Dana Levi' }), report({ person: 'Omer Cohen', from: '08:00' })])], [sheet(1, 'reports')]))
  expect(both[0]).toContain('Person')
  expect(both.slice(1, 3).map(row => row[6])).toEqual(['Omer Cohen', 'Dana Levi'])
})

test('a day that does not load leaves only its own times empty and is named, and without an answer nobody asks for all the days', async () => {
  const [table] = await lookUp({ by: 'customer' }), asked: string[] = [], world = worldOf(), offline = new Error('offline')
  const one = await make([table], [sheet(1, 'reports'), sheet(1, 'reports', 'Again')], '', { ...world, day: async date => { asked.push(date); if (date === '2026-12-03') throw offline; return world.day(date) } }), rows = gridOf(one).slice(1, 30)
  expect([...new Set(rows.filter(row => !row[2]).map(row => row[0]))]).toEqual(['2026-12-03'])
  expect([one.notes, gridOf(one).slice(-3).map(row => row[0]), gridOf(one, 'Again').at(-1)![0]]).toEqual([['The times of Thu 3 Dec 2026 did not load.'], ['TOTAL', '', 'The times of Thu 3 Dec 2026 did not load.'], 'The times of Thu 3 Dec 2026 did not load.'])
  // Two sheets read a day once.
  expect(asked.length).toBe(new Set(asked).size)
  asked.length = 0
  const none = await make([table], [sheet(1, 'reports')], '', { ...world, day: async date => { asked.push(date); throw offline } })
  expect(asked.length).toBeLessThan(5)
  expect(gridOf(none)[1].slice(0, 5)).toEqual(['2026-12-01', 'Tuesday', '', '', '5:00'])
  expect([none.said, none.notes]).toEqual(['29 reports, 106:30', [expect.stringMatching(/^The times of Tue 1 Dec 2026, .* and \d+ more did not load\.$/)]])
})

test('what is missing is said beside the file and in it', async () => {
  const world = worldOf(), source = { ...world, month: async (name: string) => { if (name === '2026-11') throw new Error('offline'); return world.month(name) } }, lost = 'November 2026 did not load and is not counted.'
  const [list, sums] = await dig([{ ...NO_DIG, from: '2026-07-01', to: TODAY, list: true }, { ...NO_DIG, from: '2026-07-01', to: TODAY, by: 'customer' }], source, null)
  for (const as of ['reports', 'table'] as const) {
    const file = await make([sums], [sheet(1, as)], '', source)
    expect([file.notes, gridOf(file).slice(-3).map(row => row[0])], as).toEqual([[lost], ['TOTAL', '', lost]])
  }
  // What is meant for an engine is not said to a person: the file has the times and all rows.
  expect(list.notes.length).toBeGreaterThan(1)
  expect((await make([list], [sheet(1)], '', source)).notes).toEqual([lost])
})

test('a file without a name is called like what was asked for: a week, a day and a task are no month', async () => {
  const [week, day, task, two, half, versus, caps] = await lookUp({ from: '2026-12-13', list: true }, { from: TODAY, list: true }, { tasks: ['Payments screen'], list: true }, { customers: ['Acme', 'Contoso'], list: true }, { from: '2026-07-01', by: 'customer' }, { by: 'customer', versusFrom: '2026-11-01', versusTo: '2026-11-30' }, { about: 'caps', from: '', to: '' })
  for (const [table, as, name] of [
    [week, 'table', '13–17 Dec 2026'], [day, 'table', 'Thu 17 Dec 2026'], [task, 'table', 'Payments screen December 2026'], [two, 'table', 'Acme, Contoso December 2026'], [half, 'reports', 'July – December 2026'],
    [versus, 'table', 'Hours by customer December 2026 and November 2026'], [caps, 'table', 'Caps and goals']
  ] as const) expect.soft((await make([table], [sheet(1, as)])).name, table.title).toBe(`${name}.xlsx`)
  const titled = async (title: string) => (await make([{ ...madeOf([report({})]), title }], [sheet(1, 'reports')])).name.replace('.xlsx', '')
  for (const [title, name] of [
    ['Reports, 1–30 Nov 2026', 'November 2026'], ['Reports, 1–29 Nov 2026', '1–29 Nov 2026'], ['Reports, 2–30 Nov 2026', '2–30 Nov 2026'], ['Reports, 1 Nov 2025 – 31 Jan 2026', 'November 2025 – January 2026'], ['Reports for Acme with "API", 1–28 Feb 2026', 'Acme with API February 2026'], ['Team hours by person, 1–30 Nov 2026', 'Team November 2026']
  ]) expect.soft(await titled(title), title).toBe(name)
  // Several times have no time together.
  expect((await make([half, week], [sheet(1), sheet(2)])).name).toBe('Hours by customer.xlsx')
})

test('a table keeps every row and every column with the kind of its values, and its totals', async () => {
  const [sums, caps, meetings, cost] = await lookUp({ by: 'customer' }, { about: 'caps', from: '', to: '' }, { about: 'meetings', list: true }, { by: 'customer', calc: [{ name: 'Cost', how: '[Hours] * 250', as: 'number', unit: '₪' }] })
  const file = await make([sums], [sheet(1)]), page = open(file).Sheets['Hours by customer']
  expect([file.name, file.said]).toEqual(['Hours by customer December 2026.xlsx', '7 rows, 106:30'])
  expect(gridOf(file).slice(0, 2)).toEqual([['Customer', 'Hours', 'Share', 'Reports', 'Days', 'First', 'Last'], ['Acme', '43.00 h', '40%', '11', '9', '2026-12-01', '2026-12-16']])
  expect([page.B2.v, page.C2.v, page.C2.z, page.B9.v, page.A9.v]).toEqual([43, expect.closeTo(0.40375586, 6), '0%', 106.5, 'TOTAL'])
  // More than a day and less than nothing are both numbers.
  const limits = gridOf(await make([caps], [sheet(1)]), undefined, true), left = limits[0].indexOf('Left')
  expect([limits[1][limits[0].indexOf('Cap')], limits[1][left]]).toEqual([200, -14])
  // What stands in one column on the screen has columns of its own.
  const met = await make([meetings], [sheet(1)])
  expect([gridOf(met)[0], gridOf(met)[1].slice(0, 5)]).toEqual([['Day', 'Weekday', 'From', 'To', 'Meeting', 'Customer', 'State', 'Hours', 'People'], ['2026-12-03', 'Thursday', '09:00', '10:30', 'Team meeting']])
  const money = gridOf(await make([cost], [sheet(1)]))
  expect([money[0].at(-1), money[1].at(-1), money.at(-1)!.at(-1)]).toEqual(['Cost (₪)', '10,750', '26,625'])
})

test('a table by two dimensions has a column for each value of the second one, whole months and weeks as dates', async () => {
  const [weeks, months] = await lookUp({ by: 'week', split: 'customer', ...QUARTER }, { by: 'project', split: 'month', ...QUARTER }), file = await make([weeks, months], [sheet(1), sheet(2, 'table', 'Projects')]), book = open(file)
  expect([file.said, book.SheetNames]).toEqual(['2 sheets, 19 rows', ['Hours by week and customer', 'Projects']])
  const [head, first, ...rows] = gridOf(file, undefined, true), last = rows.at(-3)!
  expect(file.notes).toEqual([rows.at(-1)![0]])
  expect([head[0], head.at(-1), head.length, first[0] instanceof Date]).toEqual(['Week from', 'Total', 9, true])
  expect([last[0], last.at(-1)]).toEqual(['TOTAL', 475.5])
  for (const at of head.keys()) if (at) expect([first, ...rows.slice(0, -3)].reduce((sum, row) => sum + Number(row[at]), 0)).toBeCloseTo(Number(last[at]), 6)
  expect(gridOf(file, 'Projects')[0]).toEqual(['Project', 'October 2026', 'November 2026', 'December 2026', 'Total'])
})

test('words stay words, whatever they begin with and however long they are, and Hebrew is read from the right', async () => {
  const comments = ['=1+1', '+972', '-5 open', '@home', '=HYPERLINK("http://example.invalid","x")', 'x'.repeat(40_000)], file = await make([madeOf(comments.map(comment => report({ comment })))], [sheet(1, 'reports')]), page = open(file).Sheets.Reports
  const cells = comments.map((_, i) => page[`J${i + 2}`] as XLSX.CellObject)
  expect(cells.map(({ t, f }) => [t, f])).toEqual(comments.map(() => ['s', undefined]))
  expect(cells.map(({ v }) => v)).toEqual(comments.map(comment => comment.slice(0, 32_767)))
  expect(isRightToLeft(file)).toBe(false)
  const hebrew = await make([madeOf([report({ customer: 'גלים', project: 'ממשקים', task: 'ממשק הזמנות', comment: 'בדיקת API של הספק' })])], [sheet(1, 'reports', 'דיווחים')], 'דצמבר 2026')
  expect([hebrew.name, open(hebrew).SheetNames, isRightToLeft(hebrew), cellAt(hebrew, 'J2')?.v]).toEqual(['דצמבר 2026.xlsx', ['דיווחים'], true, 'בדיקת API של הספק'])
})

test('a year of reports is whole, also what no engine was shown', async () => {
  const many = Array.from({ length: 6000 }, (_, i) => report({ date: `2026-${String(i % 12 + 1).padStart(2, '0')}-${String(i % 28 + 1).padStart(2, '0')}`, comment: `Matter ${i}`, minutes: 15 })), file = await make([madeOf(many)], [sheet(1, 'reports')])
  expect([file.name, file.said]).toEqual(['Acme December 2026.xlsx', '6000 reports, 1500:00'])
  const rows = gridOf(file)
  expect([rows.length, new Set(rows.map(row => row[9])).size, rows.at(-1)!.slice(4, 6)]).toEqual([6002, 6002, ['1500:00', '1500.00']])
  expect(file.content.length).toBeLessThan(8_000_000)
})

test('Excel takes the names of the sheets, and every system the name of the file', async () => {
  const names = sheetNames(['Acme / Web [shop]: a*b?', 'Acme / Web [shop]: A*B?', "'quoted'", 'History', '', 'x'.repeat(40), 'X'.repeat(40)])
  expect(names).toEqual(['Acme Web shop a b', 'Acme Web shop A B (2)', 'quoted', 'History (2)', 'Sheet 5', 'x'.repeat(31), `${'X'.repeat(27)} (2)`])
  for (const name of names) expect(name).toMatch(/^[^[\]:*?/\\]{1,31}$/)
  const table = madeOf([report({})])
  for (const [name, want] of [['../../etc/passwd', 'etc-passwd'], ['December.xlsx', 'December'], ['a:b*c', 'a-b-c'], ['  ', 'Acme December 2026'], ['...', 'Acme December 2026'], ['x'.repeat(200), 'x'.repeat(80)]]) expect((await make([table], [sheet(1, 'reports')], name)).name, name).toBe(`${want}.xlsx`)
})

// ---------- what an engine may ask for ----------

test('an engine says which tables become a file, and a wrong part of it is refused like any other', async () => {
  const page = (file: unknown) => ({ kind: 'page', say: '', file }), given = { name: 'December', sheets: [{ name: 'Reports', table: 1, as: 'reports' }] }
  expect(readThought(page(given))).toEqual({ kind: 'page', page: { say: '', views: [], next: [], file: given } })
  for (const empty of [undefined, null, {}, { name: '', sheets: [] }]) expect(readThought({ kind: 'page', say: 'Yes.', file: empty })).toEqual({ kind: 'page', page: { say: 'Yes.', views: [], next: [] } })
  for (const wrong of ['December.xlsx', { name: 'x', sheets: [{ table: 'one' }] }, { name: 'x', sheets: [{ table: 1, as: 'pdf' }] }]) expect(readThought({ kind: 'page', say: 'Yes.', file: wrong }), JSON.stringify(wrong)).toBeNull()
  // Nobody asks again, so what can be read is the answer.
  expect(readThought({ kind: 'page', say: 'Yes.', file: { name: 'x', sheets: [{ table: 1, as: 'pdf' }, { table: 2, as: 'table' }] } }, true)).toMatchObject({ page: { file: { sheets: [{ table: 2 }] } } })

  const tables = [...await lookUp({ by: 'customer' }, { about: 'meetings', list: true }), { title: 'Nothing', head: [], rows: [], total: [], notes: [] }], pageWith = (sheets: Sheets, name = '') => ({ say: '', views: [], next: [], file: { name, sheets } })
  const wrong = (sheets: Sheets, name = '') => wrongPage(pageWith(sheets, name), tables, ['December to Excel'])
  expect(wrong([sheet(1, 'reports'), sheet(2)], 'December 2026')).toBe('')
  expect(wrong([sheet(9)])).toBe('Sheet 1 of the file: There is no table 9. There are tables 1 to 3.')
  expect(wrong([sheet(1), sheet(3)])).toBe('Sheet 2 of the file: Table 3 has no rows, so there is nothing to export.')
  expect(wrong([sheet(2, 'reports')])).toContain('is not made of reports')
  expect(wrong([sheet(1)], 'December, 412:30')).toContain('"412:30"')
  expect(mended(pageWith([sheet(9), sheet(1, 'table', 'All 999:30')], 'December'), tables, [])).toMatchObject({ file: { name: 'December', sheets: [{ name: '', table: 1 }] } })
  expect(mended(pageWith([sheet(9)]), tables, [])).not.toHaveProperty('file')
})

test('an engine that forgets the file is told once, and then the app takes what the answer shows', async () => {
  const run = async (question: string, ...answers: object[]) => {
    const calls: string[] = []
    const got = await think(question, null, { about: 'NOW', source: worldOf(), month: '2026-12', current: () => true, doing: () => {}, think: async ({ turns }) => { calls.push(turns.map(({ text }) => text).join('\n')); return { thought: readThought(answers[calls.length - 1])! } } })
    return { calls, page: 'said' in got && got.said.kind === 'page' ? got.said.shown.page : null }
  }
  const words = { kind: 'page', say: 'I cannot attach a file.', views: [{ as: 'table', table: 1 }] }, file = { kind: 'page', say: 'Every report of December.', file: { name: 'December', sheets: [{ table: 1, as: 'reports' }] } }
  const told = await run('Export December to Excel', words, file)
  expect(told.calls).toHaveLength(2)
  expect(told.calls[1]).toContain('The person asks for an Excel file and the page has none.')
  expect(told.page).toMatchObject({ say: 'Every report of December.', file: { name: 'December' } })
  expect((await run('תוציא לי את דצמבר לאקסל', words, words)).page?.file).toEqual({ name: '', sheets: [sheet(1)] })
  // Without a view nobody knows which table was meant.
  expect((await run('Export December to Excel', { kind: 'page', say: 'No.' }, { kind: 'page', say: 'No.' })).page).not.toHaveProperty('file')
  const other = await run('How many hours went into the export to Excel?', words)
  expect([other.calls.length, other.page?.file]).toEqual([1, undefined])
})

// ---------- in words ----------

test('sentences that ask for a file, and what it is about', () => {
  const read = (text: string) => { const got = toExcel(text); return got && `${got.rest}${got.sure ? '' : ' ?'}` }
  for (const [text, want] of Object.entries({
    'export December to Excel': 'December', 'Export this to Excel': '', 'Excel of Northwind this month': 'Northwind this month', 'Can you give me December as an Excel file, please?': 'December', 'I need a spreadsheet': '', 'to excel': '', 'save this table to a file': '', 'export to Excel November': 'November',
    'תוציא לי את דצמבר לאקסל': 'דצמבר', 'תייצא את זה לאקסל': '', 'אפשר לייצא את נובמבר לקובץ אקסל?': 'נובמבר', 'תכין לי קובץ אקסל של Acme החודש': 'Acme החודש', 'אקסל של דצמבר': 'דצמבר', 'תוריד לי את הטבלה הזאת לקובץ': '', 'תוציא לי לאקסל את דצמבר': 'דצמבר', 'תעשי לי גיליון של השבוע': 'השבוע',
    'אפשר להוציא את דצמבר לאקסל': 'דצמבר', 'אני רוצה להוציא את דצמבר לאקסל': 'דצמבר', 'תוכל להוציא לי אקסל של דצמבר?': 'דצמבר', 'להוציא את זה לאקסל': '', 'אני צריך קובץ של נובמבר': 'נובמבר', 'תעשה מזה אקסל': '', 'תכיני לי אקסל מהטבלה הזאת': '', 'תכין לי מסמך אקסל של דצמבר': 'דצמבר', 'תייצא את הטבלה למעלה לאקסל': '',
    'export the table above to Excel': '', 'export your answer to Excel': '', 'make an Excel file out of this': '', 'put the last table in a spreadsheet': '',
    'export December': 'December ?', 'דצמבר באקסל': 'דצמבר ?', 'תייצא': ' ?'
  })) { expect.soft(read(text), text).toBe(want); expect.soft(namesFile(text), text).toBe(true) }
  for (const text of ['How much did I work in December?', 'fix Excel file', 'כמה שעות עבדתי החודש?', 'Acme 3 hours Excel training']) expect.soft(read(text), text).toBeNull()
  for (const text of ['What did I do in December?', 'Hours by customer in December', 'מה התוצאה של דצמבר?', 'מתי יצאתי מהמשרד?', 'Who works on my profile?']) expect.soft(namesFile(text), text).toBe(false)
  // Work that was done on an export is never surely a wish for one.
  for (const text of ['Fixed the export to Excel', 'עבדתי על הייצוא לאקסל', 'how do I export to Excel?', 'Export module for Acme 3 hours']) expect.soft(toExcel(text)?.sure ?? false, text).toBe(false)
})

test('what such a sentence looks up without an engine, and what is a row of the file', async () => {
  const read = (rest: string) => { const got = excelQuery(rest, TODAY, ROUTES); return got && [got.as, got.look.about, got.look.from, got.look.by, got.look.versusFrom] }
  for (const [rest, want] of Object.entries({
    December: ['reports', 'reports', '2026-12-01', '', ''], 'Acme and Contoso in November': ['reports', 'reports', '2026-11-01', '', ''], 'December by customer': ['table', 'reports', '2026-12-01', 'customer', ''], 'דצמבר לפי פרויקט': ['table', 'reports', '2026-12-01', 'project', ''],
    'my meetings of December': ['table', 'meetings', '2026-12-01', '', ''], המכסות: ['table', 'caps', '', '', ''], 'the missing days of November': ['table', 'days', '2026-11-01', '', ''], 'the hours of the team in November': ['reports', 'team', '2026-11-01', 'person', ''], 'December compared to November': ['table', 'reports', '2026-12-01', 'customer', '2026-11-01']
  })) expect.soft(read(rest), rest).toEqual(want)
  expect(read('the zebra')).toBeNull()
  const [team] = await dig([{ ...NO_DIG, about: 'team', from: '2026-11-01', to: '2026-11-30', by: 'person' }], worldOf({ manager: true }), null), rows = gridOf(await make([team], [sheet(1, 'reports')], '', worldOf({ manager: true })))
  expect(rows[0].slice(6)).toEqual(['Person', 'Customer', 'Project', 'Task', 'Comment'])
  expect(new Set(rows.slice(1, -1).map(row => row[6])).size).toBe(4)
})

/** The screen of Botti. saves: what happens to a file, one after the other. */
function screen(saves: (string | null | Error)[] | 'phone' = [], ...answers: object[]) {
  const saved: { name: string; choose?: boolean }[] = [], shared: string[] = [], opened: unknown[] = [], there = { file: true }
  const desktop = {
    saveDownload: async ({ name, choose }: { name: string; choose?: boolean }) => {
      saved.push({ name, ...(choose && { choose }) })
      const next = saves.length ? (saves as (string | null | Error)[]).shift()! : name
      if (next instanceof Error) throw next
      return next && { id: `id ${next}`, name: next }
    },
    openDownload: async (...what: unknown[]) => { opened.push(what); return there.file }
  }
  const ai = { stop: async () => {}, think: async (): Promise<ThoughtAnswer> => ({ thought: readThought(answers.shift())! }) }
  Object.assign(globalThis, { window: { hrs: { ai, saveExport: async ({ defaultPath }: { defaultPath: string }) => { shared.push(defaultPath); return defaultPath }, ...(saves === 'phone' ? {} : desktop) } }, document: Object.assign(new EventTarget(), { hidden: false }) })
  const now = { world: worldOf(), seen: {} }, source: AskSource = { engine: answers.length ? 'claude' : null, routes: ROUTES, look: () => now.world, month: '2026-12', customers: [], seen: () => now.seen }, store = createAsk()
  return { store, now, saved, shared, opened, there, ask: async (text: string) => { await store.ask(text, source); await new Promise(setImmediate); return store.get() }, file: () => store.get().shown?.file, at: () => { const { shown } = store.get(); return shown?.file && store.fileAt(shown.file) } }
}
test.afterEach(() => { for (const name of ['window', 'document']) Reflect.deleteProperty(globalThis, name) })

test('without an engine plain sentences make the file, and "this" is the answer in front', async () => {
  const { ask, saved, file, store } = screen()
  for (const [text, name, said] of [
    ['export December to Excel', 'December 2026.xlsx', '29 reports, 106:30'], ['תוציא לי את דצמבר לאקסל', 'December 2026.xlsx', '29 reports, 106:30'], ['Excel of Acme this month', 'Acme December 2026.xlsx', '11 reports, 43:00'],
    ['export November by customer to Excel', 'Hours by customer November 2026.xlsx', /^\d rows, 197:30$/], ['export', 'December 2026.xlsx', '29 reports, 106:30']
  ] as const) {
    const now = await ask(text)
    expect.soft([now.without, now.busy, file()?.name], text).toEqual(['', false, name])
    expect.soft(file()?.said, text).toMatch(said)
    store.close()
  }
  expect(saved).toHaveLength(5)
  await ask('Hours by project in November')
  const { tables } = store.get().shown!
  await ask('תייצא את זה לאקסל')
  expect(store.get().shown).toMatchObject({ question: 'תייצא את זה לאקסל', page: { file: { sheets: [{ table: 1, as: 'table' }] } } })
  expect([store.get().shown!.tables === tables, file()!.name]).toEqual([true, 'Hours by project November 2026.xlsx'])
  // Once more: the answer in front is the file itself.
  await ask('export this to Excel')
  expect(file()!.name).toBe('Hours by project November 2026.xlsx')
  // What cannot be read is said, and a time without reports has no file.
  expect(await ask('export the zebra to Excel')).toMatchObject({ without: 'Not understood without AI' })
  store.close()
  const none = await ask('export January 2026 to Excel')
  expect([none.shown?.question, none.shown?.file]).toEqual(['export January 2026 to Excel', undefined])
})

test('"this" of an answer that is old by now: asked again it is the question of that answer', async () => {
  const { ask, store, now, file } = screen()
  now.seen = { months: 1 }
  await ask('export November by customer to Excel')
  now.seen = { months: 2 }
  await ask('export this to Excel')
  await ask('תעשה מזה אקסל')
  expect([store.isOld(now.seen), store.get().shown!.of]).toEqual([true, 'export November by customer to Excel'])
  await ask(store.get().shown!.of!)
  expect([store.isOld(now.seen), store.get().shown!.of, file()!.name]).toEqual([false, undefined, 'Hours by customer November 2026.xlsx'])
})

test('a file that nobody asked for waits for a press', async () => {
  const { ask, store, saved, at, file } = screen([], { kind: 'page', say: 'Every report.', file: { name: 'December', sheets: [{ table: 1, as: 'reports' }] } })
  await ask('What did I do in December?')
  expect([file()?.name, saved, at()]).toEqual(['December.xlsx', [], undefined])
  await store.saveAs(file()!)
  expect([saved, at()?.state]).toEqual([[{ name: 'December.xlsx', choose: true }], 'saved'])
})

test('a file is saved once with its answer, and never again when the answer comes back', async () => {
  const answer = { kind: 'page', say: 'Every report of December.', file: { name: 'December 2026', sheets: [{ table: 1, as: 'reports' }] } }
  const { store, ask, saved, opened, there, at, file } = screen([], answer, { kind: 'page', say: 'Nothing else.' })
  await ask('I would like December as a file')
  expect([store.get().shown!.page.say, file()!.said, saved, at()]).toEqual(['Every report of December.', '29 reports, 106:30', [{ name: 'December 2026.xlsx' }], { state: 'saved', id: 'id December 2026.xlsx', name: 'December 2026.xlsx' }])
  const first = store.get().shown!
  await ask('Anything else?')
  store.reopen(first)
  store.close()
  store.reopen(first)
  expect([saved.length, at()?.state]).toEqual([1, 'saved'])
  await store.openFile(first.file!)
  await store.openFile(first.file!, 'folder')
  expect([opened, at()?.state]).toEqual([[['id December 2026.xlsx', undefined], ['id December 2026.xlsx', 'folder']], 'saved'])
  there.file = false
  await store.openFile(first.file!)
  expect(at()?.state).toBe('gone')
  await store.saveAs(first.file!)
  expect([saved.at(-1), at()?.state]).toEqual([{ name: 'December 2026.xlsx', choose: true }, 'saved'])
})

test('what cannot be saved is offered again, and a phone saves only at a press', async () => {
  const desk = screen([new Error('full'), null, 'My December.xlsx'])
  await desk.ask('export December to Excel')
  expect(desk.at()).toEqual({ state: 'failed' })
  await desk.store.saveAs(desk.file()!) // cancelled
  expect(desk.at()).toEqual({ state: 'failed' })
  await desk.store.saveAs(desk.file()!)
  expect(desk.at()).toMatchObject({ state: 'saved', name: 'My December.xlsx' })
  const phone = screen('phone')
  await phone.ask('export December to Excel')
  expect([phone.shared, phone.at()]).toEqual([[], undefined])
  await phone.store.saveAs(phone.file()!)
  expect([phone.shared, phone.at()]).toEqual([['December 2026.xlsx'], undefined])
})

// ---------- behind the page ----------

test('the app saves under a free name in Downloads, and opens only what it saved itself', async () => {
  const downloads = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-invented-downloads-')), opened: string[] = [], shown: string[] = []
  let chosen: { canceled: boolean; filePath?: string } = { canceled: true }, answer = ''
  const main = mainProcess(['ipc/downloads'], { electron: {
    app: { getPath: (name: string) => (name === 'downloads' ? downloads : '/nowhere') }, dialog: { showSaveDialog: async () => chosen }, BrowserWindow: { getFocusedWindow: () => null },
    shell: { openPath: async (file: string) => { opened.push(file); return answer }, showItemInFolder: (file: string) => { shown.push(file) } }
  } })
  let held = 0
  main.exports.registerDownloadsIpc(async (open: () => Promise<unknown>) => { held += 1; return open() })
  const { content } = await make([madeOf([report({})])], [sheet(1, 'reports')]), save = (more: object) => main.invoke('app:saveDownload', { name: 'December 2026.xlsx', content, ...more }), here = (name: string) => path.join(downloads, name)
  try {
    await fs.writeFile(here('December 2026.xlsx'), 'of somebody else')
    const first = await save({}), second = await save({})
    expect([first.name, second.name]).toEqual(['December 2026 (2).xlsx', 'December 2026 (3).xlsx'])
    expect(Object.keys(first)).toEqual(['id', 'name'])
    expect(await fs.readFile(here('December 2026.xlsx'), 'utf8')).toBe('of somebody else')
    expect((await fs.readFile(here(first.name))).toString('base64')).toBe(content)
    for (const wrong of [{ name: '../December.xlsx' }, { name: '/tmp/x.xlsx' }, { name: 'x\\y.xlsx' }, { name: 'December.command' }, { name: '.xlsx' }, { name: 'nul.xlsx' }, { content: Buffer.from('#!/bin/sh').toString('base64') }, { content: '' }, { content: `${content}!` }, { content: 'UEsDBA' + 'A'.repeat(8_000_000) }, { folder: '/tmp' }]) {
      await expect(save(wrong), JSON.stringify(wrong).slice(0, 60)).rejects.toThrow()
    }
    expect((await fs.readdir(downloads)).sort()).toEqual(['December 2026 (2).xlsx', 'December 2026 (3).xlsx', 'December 2026.xlsx'])

    expect([await main.invoke('app:openDownload', first.id), await main.invoke('app:openDownload', second.id, 'folder')]).toEqual([true, true])
    expect([opened, shown]).toEqual([[here(first.name)], [here(second.name)]])
    for (const other of [here('December 2026.xlsx'), 'December 2026.xlsx', '', undefined, { id: first.id }]) expect(await main.invoke('app:openDownload', other)).toBe(false)
    // No program for it: the folder shows it. And it can be gone.
    answer = 'No application'
    expect([await main.invoke('app:openDownload', first.id), shown.at(-1)]).toEqual([true, here(first.name)])
    await fs.rm(here(first.name))
    expect(await main.invoke('app:openDownload', first.id)).toBe(false)

    expect(await save({ choose: true })).toBeNull()
    // The tray stays while the window for saving is open, and only then.
    expect(held).toBe(1)
    chosen = { canceled: false, filePath: here('My December') }
    const own = await save({ choose: true })
    expect([own.name, await main.invoke('app:openDownload', own.id, 'folder'), shown.at(-1)]).toEqual(['My December.xlsx', true, here('My December.xlsx')])
  } finally { await fs.rm(downloads, { recursive: true }) }
})
