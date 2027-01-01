import { expect, test } from '@playwright/test'
import type { Table } from '../../src/ai/contract'
import { directionOf, saidMarks, togetherIn } from '../../src/ai/said'
import { blocksOf, copyOf, directionOfPage, emptyText, isLong, linesOf, notesOf, placesOf } from '../../src/botti/compose'
import type { Made } from '../../src/botti/behind'
import { dig } from '../../src/botti/dig'
import { gridsOf, worth } from '../../src/botti/grid'
import type { Calc, Data, Dig, Dimension, Field, View } from '../../src/botti/page'
import { givenOf } from '../../src/botti/plot/cast'
import { layOut } from '../../src/botti/plot/layout'
import { liveOf } from '../../src/botti/plot/plot'
import { isAmount } from '../../src/botti/values'
import { exactOf, figureOf, firstOf, hoursOf, leadsTo, numbersOf, reportsOf, sectionsOf, threadsOf, toldOf, type Shower } from '../../src/botti/read'
import { worldOf } from '../ai/botti-world'
import { tint } from './botti-chart-scenes'
import { rows, TODAY } from './botti-data'
import { DECEMBER, HALF, lookUp, plain, QUARTER } from './botti-tables'
import { read, show } from './sentences'

// What a page of Botti shows, without a window: whatever an engine puts together, every number is one of its table.

const DESK = { text: 12, small: 11, mono: false, touch: false }
const NOVEMBER = { versusFrom: '2026-11-01', versusTo: '2026-11-17' }
const [customers, months, gaps, days, caps, mail, meetings, reports, compared, everyDay, work] = await lookUp(
  { by: 'customer' }, { by: 'month', split: 'customer', ...QUARTER }, { about: 'days', only: 'gaps' }, { about: 'days', by: 'month', ...QUARTER }, { about: 'caps', ...QUARTER }, { about: 'mail' }, { about: 'meetings', only: 'toReport' },
  { list: true, from: '2026-12-06', to: '2026-12-10' }, { by: 'customer', ...NOVEMBER }, { by: 'day', ...HALF }, { by: 'work' }
)
const minutes = (is: (row: ReturnType<typeof rows>[number]) => boolean, from = '2026-12-01') => rows().filter(row => row.date >= from && is(row)).reduce((sum, row) => sum + row.minutes, 0)
const clock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
const figure = (table: Table, row: string, field: string, of = '') => { const { value, of: whole, part } = figureOf({ name: '', row, field, of }, gridsOf(table, TODAY), TODAY); return [value, whole, part === null ? null : Math.round(part)] }
type Items = Extract<View, { as: 'items' }>
const items = (table: Table, view: Partial<Items>, shower?: Shower) => sectionsOf({ as: 'items', title: '', note: '', width: 'full', table: 1, name: '', more: [], value: '', bar: '', group: '', sort: '', top: 0, ...view }, gridsOf(table, TODAY), TODAY, shower)
const chart = (view: Partial<Extract<View, { as: 'chart' }>>, ...layers: object[]): Extract<View, { as: 'chart' }> =>
  ({ as: 'chart', title: '', note: '', width: 'full', table: 1, facet: '', sort: '', top: 0, lines: [], near: [], ...view, layers: layers.map(layer => ({ mark: 'bar', x: '', y: '', x2: '', color: '', size: '', label: '', stack: '', ...layer })) as never })
const text = (view: Partial<Extract<View, { as: 'text' }>>): View => ({ as: 'text', title: '', note: '', width: 'full', text: '', tone: '', ...view })

test('a figure is found by its row and its column, whatever their capitals and spaces are', () => {
  const acme = clock(minutes(({ customer }) => customer === 'Acme')), all = clock(minutes(() => true))
  expect(figure(customers, 'Acme', 'Hours')).toEqual([acme, '', null])
  expect(figure(customers, ' acme ', 'hours')).toEqual([acme, '', null])
  expect(figure(customers, 'גלים', 'Reports')).toEqual(['3', '', null])
  for (const total of ['total', 'Total', 'TOTAL', '']) expect(figure(customers, total, 'Hours')).toEqual([all, '', null])
  // A day by its words, by its date and by the words in front of its sums.
  expect(figure(gaps, 'Tue 15 Dec', 'Missing')).toEqual(['4:00', '', null])
  expect(figure(gaps, '2026-12-15', 'Missing')).toEqual(['4:00', '', null])
  expect(figure(gaps, gaps.total[0], 'Missing')).toEqual(figure(gaps, 'total', 'Missing'))
  for (const december of ['December 2026', 'December', 'Dec', '2026-12-01']) expect(figure(days, december, 'Workdays')[0], december).toBe('13')
})
test('a figure with a whole has its part, and more than everything is full', () => {
  expect(figure(days, 'Total', 'Reported', 'Target')).toEqual([clock(minutes(() => true, QUARTER.from)), '495:00', 96])
  // The share of one row in the sum of its own column.
  expect(figure(customers, 'Acme', 'Hours', 'Hours')).toEqual(figure(customers, 'Acme', 'Hours', 'total'))
  expect(figure(customers, 'Acme', 'Hours', 'Hours')[2]).toBe(40)
  expect(figure(caps, 'Globex / Cloud move', 'Used', 'Cap')).toEqual(['214:00', '200:00', 100])
  expect(figureOf({ name: 'Globex', row: 'Globex / Cloud move', field: 'Used', of: 'Cap' }, gridsOf(caps, TODAY), TODAY)).toMatchObject({ name: 'Globex', tone: 'over' })
  expect(figure(caps, 'Globex', 'Left')).toEqual(['14:00 over', '', null])
})
test('what is not there is a dash and never a zero', () => {
  const empty = ['—', '', null]
  for (const [row, field] of [['Fabrikam', 'Hours'], ['Acme', 'Weeks'], ['', ''], ['Acme', '']]) expect(figure(customers, row, field), `${row} ${field}`).toEqual(empty)
  // Two rows begin with it, and nobody knows which one is meant.
  expect(figure(caps, 'Acme', 'Used')).toEqual(empty)
  // Two customers can share a day, so their days are no sum, and neither are the percents of two budgets.
  expect(figure(months, 'December 2026', 'Days')).toEqual(empty)
  expect(figure(caps, 'total', 'Percent')).toEqual(empty)
  expect(figureOf({ name: '', row: 'total', field: 'Hours', of: '' }, gridsOf(undefined, TODAY), TODAY)).toMatchObject({ value: '—', made: { rows: [] } })
  expect(figure({ title: '', head: [], rows: [], total: [], notes: ['No mail is connected here.'] }, 'total', 'Hours')).toEqual(empty)
})
test('a table by two dimensions answers in both of its forms', () => {
  const november = minutes(({ date, customer }) => date.startsWith('2026-11') && customer === 'גלים', QUARTER.from)
  expect(figure(months, 'November 2026', 'גלים')[0]).toBe(clock(november))
  expect(figure(months, 'גלים', 'Hours')[0]).toBe(clock(minutes(({ customer }) => customer === 'גלים', QUARTER.from)))
  expect(figure(months, 'total', 'Acme')[0]).toBe(clock(minutes(({ customer }) => customer === 'Acme', QUARTER.from)))
  expect(figure(months, 'total', 'Hours')[0]).toBe(clock(minutes(() => true, QUARTER.from)))
  // The rows behind a number of the wide form are those of its whole month.
  const { made } = figureOf({ name: '', row: 'November', field: 'Hours', of: '' }, gridsOf(months, TODAY), TODAY)
  expect(hoursOf(reportsOf(months.data, made))).toBe(figure(months, 'November', 'Hours')[0])
})
test('a table of an older version has its words, and that is enough', () => {
  const { data: _, ...old } = customers
  expect(figure(old, 'Acme', 'Hours', 'total')).toEqual(figure(customers, 'Acme', 'Hours', 'total'))
  expect(items(old, { name: 'Customer', value: 'Hours', bar: 'Hours', sort: 'least' })[0].lines.map(({ name }) => name)).toEqual(items(customers, { name: 'Customer', value: 'Hours', sort: 'least' })[0].lines.map(({ name }) => name))
  const { data: __, ...worked } = days
  expect(exactOf(worked, gridsOf(worked, TODAY), { fields: [], sort: '' }).table).toEqual({ ...worked, notes: [] })
})

test('the lines of a list stand in the order that the view asks for, and what is left over stands last', async () => {
  const table = plain('', [{ name: 'Kind of work', kind: 'name', of: 'group' }, { name: 'Hours', kind: 'hours' }], [['Repairs', 300], ['Not sorted', 900], ['New screens', 600], ['Meetings', null], ['Other', 700]])
  const names = (sort: Items['sort']) => items(table, { name: 'Kind of work', value: 'Hours', sort })[0].lines.map(({ name }) => name)
  expect(names('')).toEqual(['Repairs', 'Not sorted', 'New screens', 'Meetings', 'Other'])
  expect(names('most')).toEqual(['New screens', 'Repairs', 'Meetings', 'Not sorted', 'Other'])
  expect(names('least')).toEqual(['Repairs', 'New screens', 'Meetings', 'Other', 'Not sorted'])
  expect(names('name')).toEqual(['Meetings', 'New screens', 'Repairs', 'Not sorted', 'Other'])
  // By name a month follows the month before it, and not the alphabet.
  const [byMonth] = await lookUp({ by: 'month', ...HALF }), [section] = items(byMonth, { name: 'Month', value: 'Hours', sort: 'name' })
  expect(section.lines.map(({ name }) => name.split(' ')[0])).toEqual(['July', 'August', 'September', 'October', 'November', 'December'])
})
test('groups have a sum where one makes sense, and a group for every line is no group', () => {
  const byKind = items(caps, { name: 'Project', more: ['Used', 'Left'], value: 'Percent', bar: 'Percent', group: 'Kind', sort: 'most' })
  expect(byKind.map(({ name, sum, lines }) => [name, sum, lines.length])).toEqual([['Goal', '', 6], ['Project cap', '', 4], ['Task cap', '', 2]])
  expect(byKind[1].lines[0]).toMatchObject({ name: 'Globex / Cloud move', more: '214:00 used · 14:00 over', value: '107%', bar: 100, tone: 'over' })
  // A goal is there to be reached: it is never red.
  expect(byKind[0].lines.every(({ tone }) => !tone)).toBe(true)
  const byCustomer = items(meetings, { name: 'Meeting', more: ['Day', 'Time'], value: 'Hours', group: 'Customer' })
  expect(byCustomer.map(({ name }) => name)).toEqual(['Acme', 'Globex', 'גלים'])
  const byDay = items(reports, { name: 'Comment', more: ['Task'], value: 'Hours', group: 'Day' })
  expect(byDay.map(({ name }) => name)).toEqual(['Sun 6 Dec', 'Mon 7 Dec', 'Tue 8 Dec', 'Wed 9 Dec', 'Thu 10 Dec'])
  expect(byDay[1].sum).toBe(clock(minutes(({ date }) => date === '2026-12-07')))
  const loose = items(reports, { name: 'Task', value: 'Hours', group: 'Comment' })
  expect([loose.length, loose[0].name]).toEqual([1, ''])
  expect(loose[0].lines.map(({ more }) => more)).toEqual(reports.rows.map(row => row[reports.head.indexOf('Comment')]))
})
test('a goal that is nearly reached does not look like a cap that is nearly used up', () => {
  const both = plain('Budgets', [{ name: 'Project', kind: 'name', of: 'project' }, { name: 'Kind', kind: 'name' }, { name: 'Hours', kind: 'hours' }, { name: 'Used', kind: 'hours' }, { name: 'Percent', kind: 'percent' }], [['Acme / Web shop', 'Goal', 6000, 5700, 95], ['Globex / Cloud move', 'Project cap', 6000, 5700, 95]])
  const found = (row: string) => { const { part, tone } = figureOf({ name: '', row, field: 'Used', of: 'Hours' }, gridsOf(both, TODAY), TODAY); return [part, tone] }
  expect([found('Acme / Web shop'), found('Globex / Cloud move')]).toEqual([[95, ''], [95, 'over']])
  // A table knows which of its rows are goals, also when nobody asked for the column that says it.
  expect(exactOf(both, gridsOf(both, TODAY), { fields: ['Project', 'Used', 'Percent'], sort: 'name' }).goals).toEqual([true, false])
})
test('the first lines, and never one alone behind "Show all"', () => {
  const byDay = items(reports, { name: 'Comment', value: 'Hours', group: 'Day' }), all = byDay.flatMap(({ lines }) => lines)
  expect(firstOf(byDay, all.length - 1)).toEqual(byDay)
  expect(firstOf(byDay, 4).flatMap(({ lines }) => lines)).toEqual(all.slice(0, 4))
  expect(firstOf(byDay, 4).every(({ lines }) => lines.length)).toBe(true)
})
test('the quiet line says what a value is, and says together what belongs together', async () => {
  const more = (table: Table, ...fields: string[]) => items(table, { name: table.head[0], more: fields, value: 'Hours' })[0].lines[0].more
  expect(more(customers, 'Reports', 'Days')).toBe('11 reports · 9 days')
  expect(more(customers, 'Share')).toBe('40%')
  expect(items(gaps, { name: 'Day', more: ['Reported', 'Target'], value: 'Missing' })[0].lines.map(({ more }) => more)[1]).toBe('6:00 of 9:00')
  // The target of every day is the same, so it is not said behind every day.
  expect(items(gaps, { name: 'Day', more: ['Target'], value: 'Missing' })[0].lines[0].more).toBe('')
  expect(items(mail, { name: 'To do', more: ['Who', 'Until'] })[0].lines.map(({ more }) => more).slice(1, 4)).toEqual(['נועה בר · until Thu 17 Dec', 'Dana Levi · until Sun 20 Dec', 'Omer Cohen'])
  const [money] = await lookUp({ by: 'customer', calc: [{ name: 'Money', how: '[Hours] * 300', as: 'number', unit: '₪' }] }), worth = items(money, { name: 'Customer', more: ['First', 'Last', 'Reports', 'Money'] })[0].lines
  expect(worth.filter(({ name }) => ['Acme', 'Orchid'].includes(name)).map(({ more }) => more)).toEqual(['1–16 Dec · 11 reports · 12,900 ₪', 'Sun 13 Dec · 1 report · 1,800 ₪'])
  // What stands out has another kind of number in every row, so its numbers are words. The hours that are left can say more than that.
  const found = plain('', [{ name: 'Finding', kind: 'text' }, { name: 'Now', kind: 'text' }, { name: 'Before', kind: 'text' }], [['Acme took more', '40%', '31%'], ['A long day', '13:30', '9:00'], ['A gap', '4:00', null]])
  expect(items(found, { name: 'Finding', more: ['Before'], value: 'Now' })[0].lines.map(({ more, value }) => [value, more])).toEqual([['40%', '31% before'], ['13:30', '9:00 before'], ['4:00', '']])
  expect(items(caps, { name: 'Project', more: ['Task', 'Month', 'Left'] })[0].lines.map(({ more }) => more.split(' · ').pop())).toEqual(caps.rows.map(row => row[caps.head.indexOf('Left')]).map(left => (left.endsWith('over') ? left : `${left} left`)))
})
test('lines of one name say what tells them apart', async () => {
  const more = (...fields: string[]) => Object.fromEntries(items(caps, { name: 'Project', more: fields, value: 'Percent', group: 'Kind' }).map(({ name, lines }) => [name, lines.map(({ more }) => more)]))
  expect(more('Used')).toEqual({
    Goal: ['October · 54:00 used', 'November · 40:30 used', 'October · 56:30 used', 'November · 61:00 used', 'December · 43:00 used', 'December · 17:00 used'], 'Task cap': ['Payments screen · 39:30 used', 'Refunds · 25:00 used'],
    'Project cap': ['214:00 used', '251:00 used', '212:00 used', '64:00 used']
  })
  // Whoever says it already says it once.
  expect(more('Month', 'Used').Goal).toEqual(more('Used').Goal)
  const [status] = await lookUp({ list: true, customers: ['Contoso'] }), weekly = items(status, { name: 'Comment', value: 'Hours' })[0].lines.filter(({ name }) => name === 'Weekly status')
  expect(weekly.map(({ more }) => more)).toEqual(['Sun 6 Dec', 'Sun 13 Dec'])
})
test('bars are as long as their part, or as the largest one', () => {
  const [{ lines }] = items(customers, { name: 'Customer', value: 'Hours', bar: 'Hours' }), most = minutes(({ customer }) => customer === 'Acme')
  expect(lines[0].bar).toBe(100)
  expect(lines[1].bar).toBeCloseTo((minutes(({ customer }) => customer === lines[1].name) * 100) / most, 5)
  expect(items(customers, { name: 'Customer', bar: 'Share' })[0].lines[0].bar).toBeCloseTo(40.4, 1)
  expect(items(gaps, { name: 'Day', bar: 'Target' })[0].lines[0].bar).toBeNull()
  expect(items(gaps, { name: 'Day', bar: 'Missing' })[0].lines[0].tone).toBe('over')
})

test('what still has to be reported begins a sentence that Smart Log understands', async () => {
  const [week] = await lookUp({ about: 'days', from: '2026-12-13' }), missing = items(week, { name: 'Day', value: 'Missing' })[0].lines
  expect(missing.map(({ day, log }) => [day, log])).toEqual([['2026-12-13', ''], ['2026-12-14', 'Mon 14 Dec, '], ['2026-12-15', 'Tue 15 Dec, '], ['2026-12-16', ''], ['2026-12-17', '']])
  expect(show(await read(`${missing[2].log}Acme 9-12 design`, TODAY))).toEqual(['15.12, 9-12 Acme, design'])
  const logs = items(meetings, { name: 'Meeting', value: 'Hours' })[0].lines.map(({ log }) => log)
  expect(logs).toEqual(['Tue 8 Dec 14:00-15:00, Acme, note: Acme demo', 'Thu 10 Dec 16:00-17:00, Globex, note: Backup test with Globex', 'Wed 16 Dec 11:00-11:30, גלים, note: פגישת סטטוס גלים'])
  expect([...show(await read(logs[0], TODAY)), ...show(await read(logs[2], TODAY))]).toEqual(['8.12, 14-15 Acme, Acme demo', '16.12, 11-11:30 גלים, פגישת סטטוס גלים'])
  // A title can hold a time, a length or a day of its own.
  for (const title of ['2h workshop', 'Sync from 9 to 12', 'Tomorrow: plan', 'Q4 review, 30 minutes', 'Delete the old report']) {
    const [{ lines: [{ log }] }] = items(plain('Meetings to report', [{ name: 'Day', kind: 'day' }, { name: 'From', kind: 'time' }, { name: 'To', kind: 'time' }, { name: 'Meeting', kind: 'text' }, { name: 'Customer', kind: 'name' }], [['2026-12-08', ['14:00', 840], ['15:30', 930], title, 'Acme Labs']]), { name: 'Meeting', more: ['Day', 'From', 'To'] })
    expect(show(await read(log, TODAY)), title).toEqual([`8.12, 14-15:30 Acme, ${title}`])
  }
})
test('nothing is offered for what is reported, for a day that did not come yet and for somebody else', () => {
  const fields = [{ name: 'Day', kind: 'day' as const }, { name: 'Person', kind: 'name' as const }, { name: 'Missing', kind: 'hours' as const }]
  expect(items(plain('', fields, [['2026-12-15', 'Dana Levi', 540]]), { name: 'Person', more: ['Day'], value: 'Missing' })[0].lines[0]).toMatchObject({ day: '', log: '' })
  expect(items(plain('', [fields[0], fields[2]], [['2026-12-20', 540]]), { name: 'Day', value: 'Missing' })[0].lines[0]).toMatchObject({ day: '2026-12-20', log: '' })
  const meeting = (state: string) => items(plain('', [fields[0], { name: 'Meeting', kind: 'text' }, { name: 'State', kind: 'text' }], [['2026-12-08', 'Demo', state]]), { name: 'Meeting' })[0].lines[0].log
  expect([meeting('To report'), meeting('Reported'), meeting('Later')]).toEqual(['Tue 8 Dec, note: Demo', '', ''])
})

test('a table shows the columns that were asked for, a name first and the numbers in line at the end', () => {
  const exact = (table: Table, fields: string[], sort: Items['sort'] = '') => exactOf(table, gridsOf(table, TODAY), { fields, sort })
  expect(exact(customers, ['Hours', 'reports']).table.head).toEqual(['Customer', 'Hours', 'Reports'])
  expect(exact(customers, ['Hours', 'reports']).table.total).toEqual(['Total', clock(minutes(() => true)), '29'])
  expect(exact(customers, ['Weeks']).table.head).toEqual(customers.head)
  const chrono = exact(reports, ['Day', 'Comment', 'Hours'])
  expect([chrono.table.head, chrono.ends]).toEqual([['Day', 'Comment', 'Hours'], [2]])
  // Picked columns of a table by two dimensions, and all of them.
  expect(exact(months, []).table).toEqual({ ...months, data: undefined, notes: [] })
  expect(exact(months, ['Month', 'Globex', 'Acme']).table).toMatchObject({ head: ['Month', 'Globex', 'Acme'], rows: months.rows.map(row => ['Month', 'Globex', 'Acme'].map(name => row[months.head.indexOf(name)])) })
  expect(exact(months, ['Month', 'Customer', 'Hours']).table.rows).toHaveLength(months.data!.rows.length)
  expect(exact(customers, [], 'least').table.rows.map(([, hours]) => hours)).toEqual([...customers.rows].reverse().map(([, hours]) => hours))
})
test('the numbers of the rows are for the engine', () => {
  expect(work.head[0]).toBe('No.')
  const { table: { head, rows, total } } = exactOf(work, gridsOf(work, TODAY), { fields: [], sort: '' })
  expect({ head, rows, total }).toEqual({ head: work.head.slice(1), rows: work.rows.map(row => row.slice(1)), total: ['Total', ...work.total.slice(2)] })
  expect(figure(work, 'total', 'Hours')).toEqual([clock(minutes(() => true)), '', null])
})
test('every row is there, also those that were not read, and each has its own numbers', async () => {
  const { table: { rows }, made } = exactOf(everyDay, gridsOf(everyDay, TODAY), { fields: ['Day', 'Hours'], sort: '' })
  expect([rows.length, everyDay.rows.length]).toEqual([everyDay.data!.rows.length, 40])
  rows.forEach((row, i) => expect(hoursOf(reportsOf(everyDay.data, made[i])), row[0]).toBe(row[1]))
  // The words of a time leave out its beginning. With a second dimension the rest is put together, also for what has no column of its own.
  for (const split of ['customer', 'task'] as const) {
    const [wide] = await lookUp({ by: 'day', split, ...HALF }), { table: { head, rows }, made } = exactOf(wide, gridsOf(wide, TODAY), { fields: [], sort: '' }), names = head.slice(1).filter(name => name !== 'Other' && name !== 'Total')
    expect([rows.length, rows.slice(-40)]).toEqual([everyDay.data!.rows.length, wide.rows])
    expect(head.includes('Other')).toBe(split === 'task')
    rows.forEach((row, i) => {
      const reports = reportsOf(wide.data, made[i]), sum = (is: (name: string) => boolean) => hoursOf(reports.filter(report => is(report[split])))
      expect(row.slice(1)).toEqual([...names.map(name => sum(own => own === name)), ...(split === 'task' ? [sum(own => !names.includes(own))] : []), hoursOf(reports)])
    })
  }
})
test('words that are not those of the values are not taken', () => {
  const mixed: Table = { ...customers, rows: [...customers.rows].reverse() }
  expect(exactOf(mixed, gridsOf(mixed, TODAY), { fields: ['Customer', 'Hours'], sort: '' }).table.rows).toEqual(customers.rows.map(([name, hours]) => [name, hours]))
})
test('a line of the words is found in the values, however the words call it, and nothing stands there twice', () => {
  const { head, rows, data } = months, shown = (table: Table) => { const { table: read, from } = exactOf(table, gridsOf(table, TODAY), { fields: [], sort: '' }); return { rows: read.rows, from } }
  // An engine reads "Dec 2026", and the values are kept as 2026-12.
  const [, second] = head.map((name, i) => ({ name, i })), renamed: Table = { ...months, rows: rows.map(([name, ...numbers]) => [`${name.slice(0, 3)}. 2026`, ...numbers]), data: { ...data!, rows: data!.rows.map(([month, ...cells]) => [String(month).slice(0, 7), ...cells]) } }
  expect(shown(renamed)).toEqual({ rows: renamed.rows, from: shown(months).from })
  expect(figureOf({ name: '', row: 'Dec. 2026', field: second.name, of: '' }, gridsOf(renamed, TODAY), TODAY).made.rows.length).toBeGreaterThan(0)
  // Two customers can have a task of the same name. The keys tell them apart.
  const field = (name: string, kind: 'name' | 'hours', of?: 'task' | 'month') => ({ name, kind, ...(of ? { of } : {}) }), pairs = [['Support', 'October', 60], ['Support', 'November', 30], ['Support', 'October', 90], ['Support', 'November', 15]]
  const twins: Table = {
    title: 'Hours by task and month', head: ['Task', 'October', 'November', 'Total'], rows: [['Support', '1:00', '0:30', '1:30'], ['Support', '1:30', '0:15', '1:45']], total: ['Total', '2:30', '0:45', '3:15'], notes: [],
    data: { fields: [field('Task', 'name', 'task'), field('Month', 'name', 'month'), field('Hours', 'hours')], rows: pairs, keys: [{ of: 'task', all: ['acme', 'acme', 'globex', 'globex'] }, { of: 'month', all: ['10', '11', '10', '11'] }] }
  }
  expect(shown(twins)).toEqual({ rows: twins.rows, from: [[0, 1], [2, 3]] })
})
test('whatever the app looks up is read as it is written, with every row and by any two dimensions', async () => {
  const all: Dimension[] = ['customer', 'task', 'work', 'kind', 'day', 'week', 'month', 'weekday', 'hour']
  const looks: Partial<Dig>[] = [
    ...(['reports', 'meetings', 'days'] as const).flatMap(about => all.flatMap(by => ['' as const, ...all].map(split => ({ about, by, split, ...QUARTER })))), ...all.map(by => ({ by, ...NOVEMBER })), { list: true, ...QUARTER }, { about: 'meetings', list: true, ...QUARTER }, { about: 'caps', ...QUARTER }, { about: 'mail' },
    ...(['', 'month'] as const).map((split): Partial<Dig> => ({ by: 'customer', split, ...QUARTER, calc: [{ name: 'Money', how: '[Hours] * 300', as: 'number', unit: '₪' }] }))
  ]
  // Every number here is written with the same minus, and a long comment is cut only for the engine.
  const tables = await lookUp(...looks), same = (shown: string, words: string) => (words.endsWith('…') ? shown.startsWith(words.slice(0, -1)) : shown === words.replace(/^-(?=\d)/, '−')), wrong: string[] = []
  tables.forEach((table, i) => {
    const { head, rows, total, data, notes } = table, grids = gridsOf(table, TODAY), { table: shown, from, ends } = exactOf(table, grids, { fields: [], sort: '' }), what = JSON.stringify(looks[i])
    const lines = grids.length > 1 ? new Set(data!.keys![0].all).size : data!.rows.length, skip = notes[0]?.includes('more, earlier') ? lines - rows.length : 0, places = shown.head.map(name => head.indexOf(name))
    // What a day is called is left empty when nobody knows it. Only an amount is a dash.
    if (shown.rows.some(row => row.some((cell, at) => cell === '—' && !ends.includes(at)))) wrong.push(`${what}: a dash for a name`)
    if (shown.rows.length !== lines || from.flat().sort((a, b) => a - b).some((row, k) => row !== k)) wrong.push(`${what}: ${shown.rows.length} of ${lines} rows`)
    if ([...shown.head].sort().join() !== head.filter(name => name !== 'No.').sort().join()) wrong.push(`${what}: ${shown.head.join()}`)
    rows.forEach((row, k) => places.forEach((at, column) => { if (!same(shown.rows[k + skip][column], row[at])) wrong.push(`${what}: ${shown.rows[k + skip][column]} for ${row[at]}`) }))
    if (total.length) places.forEach((at, column) => { if (column && !same(shown.total[column], total[at])) wrong.push(`${what}: ${shown.total[column]} for the sum ${total[at]}`) })
  })
  expect(wrong).toEqual([])
})
test('beside a column for each month the most is the one with the largest sum', async () => {
  const [wide] = await lookUp({ by: 'customer', split: 'month', ...HALF }), grids = gridsOf(wide, TODAY), size = (text: string) => Number(text.split(':')[0]) + Number(text.split(':')[1]) / 60
  const sums = ({ head, rows }: Table) => rows.map(row => size(row[head.indexOf('Total')])), most = (all: number[]) => [...all].sort((a, b) => b - a)
  // The first month has another order, so it would show.
  expect(wide.rows.map(row => size(row[1]))).not.toEqual(most(wide.rows.map(row => size(row[1]))))
  for (const view of [{ fields: [], sort: 'most' }, { fields: ['Customer', wide.head[1], 'Total'], sort: 'most' }] as const) { const { table } = exactOf(wide, grids, { ...view, fields: [...view.fields] }); expect(sums(table)).toEqual(most(sums(table))) }
  const { table } = exactOf(wide, grids, { fields: [], sort: 'least' }), numbers = numbersOf(chart({ sort: 'most' }, { x: 'Hours', y: 'Customer', color: 'Month' }), wide, grids).table
  expect(sums(table)).toEqual(most(sums(table)).reverse())
  expect(sums(numbers)).toEqual(most(sums(numbers)))
  // A list that shows no number of its own has the same order, and one month that is asked for has its own.
  expect(items(wide, { name: 'Customer', more: [wide.head[1]], sort: 'most' })[0].lines.map(({ name }) => name)).toEqual(numbers.rows.map(([name]) => name))
  const { table: month } = exactOf(wide, grids, { fields: ['Customer', wide.head[1]], sort: 'most' })
  expect(month.rows.map(row => size(row[1]))).toEqual(most(month.rows.map(row => size(row[1]))))
})
test('the numbers of a chart are those that it is drawn from', () => {
  const numbers = (table: Table, ...layers: object[]) => numbersOf(chart({}, ...layers), table, gridsOf(table, TODAY)).table
  expect(numbers(customers, { mark: 'pie', size: 'Hours', color: 'Customer' }).head).toEqual(['Customer', 'Hours', 'Share'])
  expect(numbers(months, { x: 'Month', y: 'Hours', color: 'Customer' })).toMatchObject({ head: months.head, rows: months.rows })
  expect(numbers(compared, { x: 'Difference', y: 'Customer' })).toMatchObject({ head: ['Customer', 'Difference'], total: ['Total', '−9:30'] })
})

test('the reports behind a number: once each, the newest first, with what tells them apart', () => {
  const at = customers.data!.rows.findIndex(([name]) => name === 'Contoso'), reports = reportsOf(customers.data, { rows: [at, at] }), told = toldOf(reports)
  expect(hoursOf(reports)).toBe(figure(customers, 'Contoso', 'Hours')[0])
  expect(told.map(({ report }) => report.date)).toEqual([...told.map(({ report }) => report.date)].sort().reverse())
  // All of them are of one customer and one project, so only the tasks are named.
  expect(told[0]).toMatchObject({ what: 'Weekly status', where: 'Meetings', isNew: true })
  expect(toldOf(reports.map(report => ({ ...report, comment: '', task: 'Support' })))[0]).toMatchObject({ what: 'Support', where: '' })
  expect(reportsOf(undefined, { rows: [1, 2] })).toEqual([])
  expect(reportsOf(customers.data, { rows: [99] })).toEqual([])
})

test('a number of one time or of one column opens its own reports, and a difference those of both times', async () => {
  const [weeks, whole] = await lookUp({ by: 'week', split: 'customer' }, NOVEMBER), [now, before] = compared.head.slice(1, 3), acme = (month: string, to: string) => clock(rows().filter(({ date, customer }) => date.startsWith(month) && date.slice(8) <= to && customer === 'Acme').reduce((sum, { minutes }) => sum + minutes, 0))
  /** What the opened reports make together, and the months that they are of. */
  const opens = ({ data }: Table, made: Made) => { const some = reportsOf(data, made); return [hoursOf(some), [...new Set(some.map(({ date }) => date.slice(0, 7)))].sort().join()] }
  const pressed = (table: Table, row: string, field: string) => { const { value, made } = figureOf({ name: '', row, field, of: '' }, gridsOf(table, TODAY), TODAY); return [value, ...opens(table, made)] }
  const [december, november] = [acme('2026-12', '17'), acme('2026-11', '17')], [all, earlier] = [now, before].map(field => figure(compared, 'total', field)[0])
  expect(pressed(compared, 'Acme', now)).toEqual([december, december, '2026-12'])
  expect(pressed(compared, 'Acme', before)).toEqual([november, november, '2026-11'])
  expect(pressed(compared, 'total', now)).toEqual([all, all, '2026-12'])
  expect(pressed(compared, 'total', before)).toEqual([earlier, earlier, '2026-11'])
  for (const field of ['Difference', 'Percent']) expect(pressed(compared, 'Acme', field).slice(1), field).toEqual([clock(minutes(({ date, customer }) => customer === 'Acme' && (date >= '2026-12-01' || date <= '2026-11-17'), '2026-11-01')), '2026-11,2026-12'])
  // Both times as a whole: a row for each, and how much more it is stands in the first one.
  expect(pressed(whole, now, 'Hours')).toEqual([all, all, '2026-12'])
  expect(pressed(whole, now, 'Difference').slice(2)).toEqual(['2026-11,2026-12'])
  // A column for each customer, also for all weeks together.
  for (const row of ['6–12 Dec', 'total']) for (const field of weeks.head.slice(1)) { const [value, sum] = pressed(weeks, row, field); expect(sum, `${row} ${field}`).toBe(value) }

  // The lines of a list, the rows of a table, the marks of a chart and the names of its colours do the same.
  for (const value of [before, now]) for (const line of items(compared, { name: 'Customer', value, bar: value })[0].lines) expect(opens(compared, line.made)[0], `${line.name} ${value}`).toBe(line.value)
  expect(opens(compared, items(compared, { name: 'Customer', value: 'Difference' })[0].lines.find(({ name }) => name === 'Acme')!.made)[1]).toBe('2026-11,2026-12')
  const { table: shown, made } = exactOf(compared, gridsOf(compared, TODAY), { fields: ['Customer', before], sort: 'most' })
  expect(shown.rows.map((_, i) => opens(compared, made[i])[0])).toEqual(shown.rows.map(([, value]) => value))
  const { spots, keys } = layOut(givenOf(chart({}, { x: now, y: 'Customer' }, { x: before, y: 'Customer' }), compared, tint, TODAY), { wide: 374, look: DESK, all: true })
  expect(keys.map(({ text, ...key }) => [text, ...opens(compared, key)])).toEqual([[now, all, '2026-12'], [before, earlier, '2026-11']])
  for (const spot of spots) { const { part, tip } = spot, value = tip.parts.find(({ key }) => key === part)?.value; if (value) expect(opens(compared, spot)[0], spot.said).toBe(value) }
})

test('whatever number is pressed, the reports that open make exactly this number', async () => {
  const calc = (name: string, how: string): Calc => ({ name, how, as: 'hours', unit: '' }), sums = [calc('So far', 'running([Hours])'), calc('Before', 'before([Hours])'), calc('All', 'total([Hours])'), calc('Both', '[Hours] + [1:Hours]')]
  const summer = await lookUp({ by: 'customer', from: '2026-07-01', to: '2026-09-30' }), looks: Partial<Dig>[] = [
    { by: 'customer', calc: sums }, { by: 'customer', ...NOVEMBER, calc: [calc('Then', '[1–17 Nov 2026] * 1')] }, { by: 'week', ...NOVEMBER }, { by: 'hour' }, { by: 'hour', split: 'customer' }, { by: 'day', split: 'hour' }, { by: 'customer', split: 'hour', ...QUARTER, calc: sums.slice(0, 3) },
    { by: 'week', split: 'task', ...HALF }, { by: 'day', split: 'work', ...HALF }, { by: 'customer', calc: sums, where: [{ field: 'Hours', is: 'most', value: '3' }] }, { list: true, calc: sums.slice(0, 2) }, { about: 'days', by: 'week' }, { about: 'days', by: 'weekday', ...NOVEMBER },
    { about: 'meetings', by: 'customer', from: '2026-10-01', to: '2026-12-22' }, { about: 'meetings', by: 'week', split: 'person' }, { about: 'meetings', by: 'hour', ...NOVEMBER }, { about: 'meetings', ...NOVEMBER }, { about: 'reports', ...NOVEMBER }
  ]
  const tables = (await Promise.all(looks.map(async look => dig([{ about: 'reports', from: '2026-12-01', to: TODAY, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', split: '', groups: [], only: '', list: false, calc: [], ...look }], worldOf(), null, summer)))).flat(), wrong: string[] = []
  let pressed = 0
  tables.forEach((table, t) => {
    const { data } = table, grids = gridsOf(table, TODAY), isSum = ({ name, kind }: Field) => (kind === 'hours' && !/^(?:Per day|Target|Missing|Difference)$/.test(name)) || /^(?:Reports|Meetings|To report)$/.test(name)
    const check = (what: string, value: string, made: Made) => {
      const some = reportsOf(data, made), number = worth(value)
      if (number === null) return
      pressed++
      if (Math.abs((value.includes(':') ? some.reduce((sum, { minutes }) => sum + minutes, 0) : some.length) - number) > .5) wrong.push(`${JSON.stringify(looks[t])}: ${what} is ${value} and opens ${some.length} with ${hoursOf(some)}`)
    }
    for (const grid of grids) for (const field of grid.fields.filter(isSum)) {
      const [{ name }] = grid.fields, { table: { rows }, made } = exactOf(table, [grid], { fields: [name, field.name], sort: 'most' })
      for (const row of ['total', ...grid.rows.map(({ text: [first] }) => first)]) { const found = figureOf({ name: '', row, field: field.name, of: '' }, [grid], TODAY); check(`the figure ${row} ${field.name}`, found.value, found.made) }
      for (const line of sectionsOf({ as: 'items', title: '', note: '', width: 'full', table: 1, name, more: [], value: field.name, bar: '', group: '', sort: '', top: 0 }, [grid], TODAY)[0].lines) check(`the line ${line.name} ${field.name}`, line.value, line.made)
      rows.forEach(([first, value], i) => check(`the row ${first} ${field.name}`, value, made[i]))
    }
    const [first, second] = data!.fields, amounts = data!.fields.filter(field => isSum(field) && field.kind === 'hours' && field.adds !== false).map(({ name }) => name), split = isAmount(second) || second.kind === 'time' ? '' : second.name
    for (const x of amounts) for (const layers of [[{ x, y: first.name, color: split }], [{ x, y: first.name }, { x: amounts[amounts.length - 1], y: first.name }], [{ mark: 'pie', size: x, color: first.name }], [{ mark: 'cell', x: first.name, y: split, color: x }], [{ mark: 'dot', x: first.name, y: split, size: x }]]) {
      if (layers.length > 1 && x === amounts[amounts.length - 1]) continue
      const { spots } = layOut(givenOf(chart({ top: 3 }, ...layers), table, tint, TODAY), { wide: 374, look: DESK, all: false })
      for (const spot of spots) check(`the mark ${spot.said}`, spot.tip.parts.find(({ key }) => key === spot.part)?.value ?? spot.tip.value, spot)
    }
  })
  expect(wrong.slice(0, 5)).toEqual([])
  expect(pressed).toBeGreaterThan(4000)
})

test('a mark without reports leads to its day, or nowhere, and never to an empty list', async () => {
  const [week, crossed, cells] = await lookUp({ about: 'days', from: '2026-10-25', to: '2026-10-29' }, { by: 'month', split: 'customer', ...HALF }, { by: 'day', split: 'customer', from: '2026-12-15' })
  const lead = (table: Table, ...rows: number[]) => leadsTo(table.data, gridsOf(table, TODAY), { rows }), at = ({ data }: Table, ...names: string[]) => data!.rows.findIndex(row => names.every((name, i) => row[i] === name))
  expect(week.data!.rows.map((_, row) => lead(week, row))).toEqual(['reports', 'reports', 'reports', { day: '2026-10-28' }, 'reports'])
  // Two days without reports are no day, and one of them beside a day with reports has something to open.
  const wed = at(week, '2026-10-28')
  expect([lead(week, wed, wed), lead({ ...week, data: { ...week.data!, behind: week.data!.rows.map(() => []) } }, wed, wed - 1), lead(week, wed, wed - 1)]).toEqual([{ day: '2026-10-28' }, null, 'reports'])
  // 0:00 of a customer in a month has nothing behind it, and on a day it still has the day.
  expect([crossed.data!.rows[at(crossed, '2026-07-01', 'Orchid')][2], lead(crossed, at(crossed, '2026-07-01', 'Orchid')), lead(crossed, at(crossed, '2026-07-01', 'Acme'))]).toEqual([0, null, 'reports'])
  expect(lead(cells, at(cells, '2026-12-15', 'Office'))).toEqual({ day: '2026-12-15' })
  // Hour budgets have no reports, and the day of a colleague is not one of this person.
  expect([caps.data!.behind, lead(caps, 0), lead(caps), lead({ ...customers, data: undefined }, 0)]).toEqual([undefined, null, null, null])
  expect(lead(plain('', [{ name: 'Person', kind: 'name' }, { name: 'Day', kind: 'day' }, { name: 'Hours', kind: 'hours' }], [['Dana Levi', '2026-12-15', 0]], { behind: [[]] }), 0)).toBeNull()
})

test('the colour names of the longest days open what is drawn of them, and each of them has a mark', async () => {
  const [days, weeks] = await lookUp({ by: 'day', split: 'customer', ...QUARTER }, { by: 'week', split: 'customer', ...HALF })
  for (const [table, y, top] of [[days, 'Day', 5], [weeks, 'Week', 3]] as const) {
    const { spots, keys, more } = layOut(givenOf(chart({ sort: 'most', top }, { x: 'Hours', y, color: 'Customer' }), table, tint, TODAY), { wide: 374, look: DESK, all: false }), marks = new Set(reportsOf(table.data, { rows: spots.flatMap(({ rows }) => rows) }))
    expect(more).toBeUndefined()
    expect(keys.length).toBeGreaterThan(1)
    for (const key of keys) {
      const own = reportsOf(table.data, key), mine = spots.filter(({ of }) => of === key.of)
      expect([key.text, mine.length > 0, own.every(report => marks.has(report)), hoursOf(own)]).toEqual([key.text, true, true, hoursOf(reportsOf(table.data, { rows: mine.flatMap(({ rows }) => rows) }))])
    }
  }
})
test('small charts with longest days of their own name only what one of them shows', async () => {
  const [table] = await lookUp({ by: 'day', split: 'customer', ...QUARTER }), { data } = table, weekdays: Table = { ...table, head: [...table.head, 'Half'], rows: table.rows.map((row, i) => [...row, String(data!.rows[i][0]) < '2026-11-10' ? 'First' : 'Second']), data: { ...data!, fields: [...data!.fields, { name: 'Half', kind: 'name' }], rows: data!.rows.map(row => [...row, String(row[0]) < '2026-11-10' ? 'First' : 'Second']) } }
  const { spots, keys } = layOut(givenOf(chart({ sort: 'most', top: 3, facet: 'Half' }, { x: 'Hours', y: 'Day', color: 'Customer' }), weekdays, tint, TODAY), { wide: 374, look: DESK, all: false })
  expect(keys.length).toBeGreaterThan(1)
  for (const key of keys) expect([key.text, hoursOf(reportsOf(data, key))]).toEqual([key.text, hoursOf(reportsOf(data, { rows: spots.filter(({ of }) => of === key.of).flatMap(({ rows }) => rows) }))])
  // The days of both charts have all of their customers.
  const whole = spots.filter(({ of }) => !of), parts = spots.filter(({ of }) => of)
  expect(hoursOf(reportsOf(data, { rows: parts.flatMap(({ rows }) => rows) }))).toBe(hoursOf(reportsOf(data, { rows: whole.flatMap(({ rows }) => rows) })))
})
test('the line about what is not drawn opens these reports, and pairs that never happened are not in it', async () => {
  const linesOf = (table: Table, view: ReturnType<typeof chart>) => layOut(givenOf(view, table, tint, TODAY), { wide: 374, look: DESK, all: false }).spots.filter(({ key }) => key === 'lost')
  for (const [by, x] of [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['weekday', 'Weekday']] as const) {
    const [table] = await lookUp({ by, split: 'customer', ...(by === 'month' ? HALF : DECEMBER) })
    expect([by, linesOf(table, chart({}, { mark: 'tile', x, color: 'Customer', size: 'Hours' })).map(({ title }) => title)]).toEqual([by, []])
  }
  const report = (date: string, minutes: number) => ({ ...reportsOf(customers.data, { rows: [0] })[0], date, minutes }), [backup, search, nothing] = [report('2026-12-03', 90), report('2026-12-07', 60), report('2026-12-08', 0)]
  const tasks = plain('Tasks', [{ name: 'Week', kind: 'week' }, { name: 'Task', kind: 'name' }, { name: 'Hours', kind: 'hours' }], [['2026-12-06', 'Refunds', 60], ['2026-12-13', 'Export', 90], [null, 'Backup', 90], [null, 'Search', 60]], { behind: [[], [], [backup], [search]] }), [lost, ...others] = linesOf(tasks, chart({}, { x: 'Week', y: 'Hours' }))
  // It names rows and no amount, so it is all of their reports.
  expect([lost.title, lost.fields, reportsOf(tasks.data, lost), leadsTo(tasks.data, gridsOf(tasks, TODAY), lost), others]).toEqual(['Not drawn: 2 rows without Week', [], [search, backup], 'reports', []])
  // An amount of nothing is still said when somebody reported it, or when nobody knows whether.
  const zero = (behind?: (typeof backup)[][]) => linesOf(plain('Tasks', [{ name: 'Task', kind: 'name' }, { name: 'Hours', kind: 'hours' }], [['Refunds', 60], ['Export', 90], ['Backup', 0]], { behind }), chart({}, { mark: 'tile', color: 'Task', size: 'Hours' })).map(({ title }) => title)
  expect([zero([[search], [backup], [nothing]]), zero(), zero([[search], [backup], []])]).toEqual([['Not drawn: 1 row without Hours'], ['Not drawn: 1 row without Hours'], []])
})
test('only what leads somewhere can be pressed in a chart', async () => {
  const [crossed] = await lookUp({ by: 'month', split: 'customer', ...HALF }), grids = gridsOf(crossed, TODAY), { spots } = layOut(givenOf(chart({}, { mark: 'cell', x: 'Month', y: 'Customer', color: 'Hours' }), crossed, tint, TODAY), { wide: 374, look: DESK, all: false })
  const live = liveOf(spots, made => leadsTo(crossed.data, grids, made) !== null)
  expect(live.size).toBeGreaterThan(5)
  expect(live.size).toBeLessThan(spots.length)
  expect(spots.filter(({ key }) => live.has(key)).every(spot => reportsOf(crossed.data, spot).length > 0)).toBe(true)
  expect(spots.filter(({ key }) => !live.has(key)).every(spot => !reportsOf(crossed.data, spot).length)).toBe(true)
})

test('matters are handed on with the rows that are shown, and with their days in the same order', () => {
  const all = {} as NonNullable<Data['threads']>['all'], ids = ['refunds', 'export', 'backup'], lines = ids.map((id, i) => ({ id, date: `2026-12-0${i + 1}` })) as unknown as NonNullable<NonNullable<Data['threads']>['lines']>
  expect(threadsOf({ all, ids }, [2, 0])).toEqual({ all, ids: ['backup', 'refunds'] })
  expect(threadsOf({ all, ids, lines }, [1, 7, 0])).toEqual({ all, ids: ['export', 'refunds'], lines: [lines[1], lines[0]] })
})

test('tasks out of the mail and matters get a heading for each group, unless their own list says it already', () => {
  // As the mail is read with the customers of the person: with the numbers of its rows, and a category that an engine made.
  const cells: [who: string, customer: string | null, state: string, sort: string][] = [['Dana Levi', 'Acme', 'open', 'Contracts'], ['Omer Cohen', null, 'open', 'Not sorted'], ['נועה בר', 'גלים', 'open', 'Dates'], ['Tal Ron', 'Contoso', 'waiting', 'Dates'], ['Lior Gal', 'Acme', 'waiting', 'Contracts']]
  const inbox = plain('Tasks from the mail', [
    { name: 'No.', kind: 'count' }, { name: 'To do', kind: 'text' }, { name: 'Who', kind: 'name', of: 'person' }, { name: 'Customer', kind: 'name', of: 'customer' }, { name: 'State', kind: 'name' }, { name: 'About', kind: 'name', of: 'group' }
  ], cells.map(([who, ...more], i) => [i + 1, `Answer ${who}`, who, ...more]), { mail: cells.map((_, i) => ({ id: `${i}` })) as unknown as Data['mail'] })
  const headings = (group: string, shower?: Shower) => items(inbox, { name: 'To do', group }, shower).map(({ name, lines }) => [name, lines.flatMap(({ from }) => from)])
  // Each customer has one, also when there are nearly as many as there are tasks. What belongs to nobody stands last.
  expect(headings('Customer', 'mail')).toEqual([['Acme', [0, 4]], ['גלים', [2]], ['Contoso', [3]], ['—', [1]]])
  expect(headings('About', 'mail')).toEqual([['Contracts', [0, 4]], ['Dates', [2, 3]], ['Not sorted', [1]]])
  // The list has "To do" and "Waiting for others" itself, and each task says who it is about.
  expect(headings('State', 'mail')).toEqual([['', [0, 1, 2, 3, 4]]])
  expect(headings('Who', 'mail')).toEqual([['', [0, 1, 2, 3, 4]]])
  // Matters say their customer. A list of this page can say a customer in front of each line.
  expect(headings('Customer', 'matters')).toEqual([['', [0, 4, 2, 3, 1]]])
  expect(headings('State', 'matters')).toEqual([['open', [0, 1, 2]], ['waiting', [3, 4]]])
  expect(headings('Customer')).toEqual([['', [0, 4, 2, 3, 1]]])
  // The numbers of the rows are for the engine, whatever it asks for.
  expect(items(inbox, { name: '', more: ['No.', 'Who'] }, 'mail')[0].lines.map(({ name, more }) => [name, more])).toEqual(cells.map(([who]) => [`Answer ${who}`, who]))
  expect(exactOf(inbox, gridsOf(inbox, TODAY), { fields: ['No.', 'To do', 'Customer'], sort: '' }).table.head).toEqual(['To do', 'Customer'])
  expect(items(mail, { name: 'To do', group: 'State' }, 'mail')).toHaveLength(1)
})
test('a page is read from the side of its answer, and without one from that of its other words', () => {
  const side = (say: string, ...views: View[]) => directionOfPage({ say, views }, [customers, months]), hebrew = text({ title: 'סיכום', text: 'דצמבר היה חודש של Acme.' }), english = text({ title: 'Summary', text: 'December was a month of גלים.' })
  expect(side('עבדת 43:00 שעות אצל Acme.', english)).toBe('rtl')
  expect(side('You worked 43:00 for Acme.', hebrew)).toBe('ltr')
  // Names of the other language do not turn it around, however many there are.
  expect(side('גלים took 12:00, less than in November.', hebrew)).toBe('ltr')
  expect(side('Contoso ו-Globex היו הקיץ, Acme הוא הסתיו.', english)).toBe('rtl')
  expect(side('ב-Northwind: "Export fixed", ב-Acme: "Payments screen, first version"', english)).toBe('rtl')
  // The name of a customer and a number are no sentence.
  expect([side('Acme: 43:00', hebrew), side('גלים: 12:00', english)]).toEqual(['rtl', 'ltr'])
  expect([side('', hebrew), side('', english), side('', chart({ note: 'רק שעות שדווחו.' })), side('')]).toEqual(['rtl', 'ltr', 'rtl', 'ltr'])
})
/** A line with <each name>, [what is read from left to right] and {what follows the line}. A range of digits in it ends at the |. */
const kept = (words: string) => {
  let line = '', done = 0
  for (const { from, to, dir, isName, digits } of togetherIn(words, directionOf(words))) {
    line += `${words.slice(done, from)}${isName ? '<' : dir === 'ltr' ? '[' : '{'}${digits ? `${words.slice(from, digits)}|${words.slice(digits, to)}` : words.slice(from, to)}${isName ? '>' : dir === 'ltr' ? ']' : '}'}`
    done = to
  }
  return line + words.slice(done)
}
test('a Latin name in a Hebrew line stands for itself, so what stands around it stays at its side', () => {
  for (const line of [
    'ב-<Northwind>: "<Export fixed>", כנראה סגירה של התקלה.', 'עבדת אצל <Acme>, <Globex> ו-<Contoso>', 'לקוח חדש (<Acme>) הגיע.', 'ב-<Acme / Web shop> עבדת {4:00 שעות}', '<NW-42> נסגר, וגם <C#> ו-<C++>.', '<Acme> הוביל עם [43:00]', 'רוב הזמן הלך ל-<Acme>',
    'עבודה על <R&D>, <Next.js> ו-<Smith & Sons>.', 'המעבר ל-<Office 365> של <O\'Neil>', 'לפי לקוח: <Acme> [43:00], <Globex> [19:00]', 'ראה <https://example.com/browse/NW-42?x=1>, או שאל.', 'מה עם <Globex>: <Cloud move>?'
  ]) expect(kept(line.replace(/[<>[\]{}|]/g, ''))).toBe(line)
  // In an English line Hebrew names need nothing.
  for (const line of ['גלים took [16:30] less than Acme: "quiet"', 'For גלים, אורנים (new) and Acme.']) expect(kept(line.replace(/[[\]]/g, ''))).toBe(line)
})
test('a time, a date and a range are never torn in two, and are read from left to right', () => {
  for (const line of [
    '[Tue 8 Dec] · [14:00–15:00]', 'From [Tue 8 Dec], [14:00–15:00], for גלים', 'From [29 Oct – 4 Nov] it was [43:00]', 'ביום רביעי, {2 בדצמבר}, [13:00–15:00]', 'בין [1–17 Dec 2026] ל-[Tue 8 Dec]', 'עלייה של [+12%], ירידה של [−16:30]', '{8 בדצמבר – 4 בינואר} היו עמוסים',
    'הדיווחים של {8–10| בדצמבר}', 'צריך עוד {2–3| שעות}', 'זה [40–50%] מהזמן'
  ]) expect(kept(line.replace(/[<>[\]{}|]/g, ''))).toBe(line)
  // Long and strange texts take no time.
  const start = Date.now()
  for (const words of ['a+'.repeat(4000), `${'1'.repeat(3000)} אבג ${'1.'.repeat(1500)}`, 'Acme / '.repeat(1500)]) expect(kept(`${words} אב`)).toContain('אב')
  expect(Date.now() - start).toBeLessThan(2000)
})
test('two halves share a line, and one alone takes all of it', () => {
  const half = (view: View): View => ({ ...view, width: 'half' }), wide = chart({}), small = half(chart({})), places = (...views: View[]) => placesOf(views, [customers, months])
  expect(places(small, small, wide, small, text({ title: 'Mail' }), small)).toEqual(['half', 'half', 'full', 'full', 'heading', 'full'])
  expect(places(small, small, small)).toEqual(['half', 'half', 'full'])
  expect(linesOf(places(wide, small, small, wide))).toEqual([[0], [1, 2], [3]])
  // Nine columns and a long letter do not fit into half a page.
  const table = (number: number, fields: string[] = []): View => half({ as: 'table', title: '', note: '', width: 'full', table: number, fields, sort: '', top: 0 })
  expect(places(small, table(2))).toEqual(['full', 'full'])
  expect(places(small, table(1, ['Customer', 'Hours']))).toEqual(['half', 'half'])
  expect(places(small, half(text({ text: 'x'.repeat(400) })))).toEqual(['full', 'full'])
  // A dot or a note needs its card.
  expect([places(text({ title: 'Mail', tone: 'warn' })), places(text({ title: 'Mail', note: 'So far' }))]).toEqual([['full'], ['full']])
})
test('two halves stand beside each other only when they are about as high as each other', () => {
  const half = (view: View): View => ({ ...view, width: 'half' }), places = (...views: View[]) => placesOf(views.map(half), [customers, gaps, days])
  const ring = chart({ title: 'By customer' }, { mark: 'ring', color: 'Customer', size: 'Hours' }), columns = chart({ table: 3 }, { x: 'Month', y: 'Reported' }), list = chart({ top: 4 }, { x: 'Hours', y: 'Customer' }), words = text({ text: 'Acme had a deadline on 1 December.' })
  const figures = (count: number): View => ({ as: 'numbers', title: '', note: '', width: 'full', table: 1, figures: Array.from({ length: count }, () => ({ name: 'Acme', row: 'Acme', field: 'Hours', of: '' })) })
  for (const pair of [[ring, columns], [list, columns], [figures(1), words], [figures(1), figures(2)], [columns, figures(2)], [ring, figures(3)]]) expect(places(...pair)).toEqual(['half', 'half'])
  // One number, or a sentence, beside a ring with six names would stand in an empty card.
  for (const pair of [[ring, figures(1)], [words, ring], [columns, figures(1)]]) expect(places(...pair)).toEqual(['full', 'full'])
  expect(places(ring, figures(1), figures(1))).toEqual(['full', 'half', 'half'])
})
test('a note is said once, where the column that it explains is shown', () => {
  const [used, ...goals] = caps.notes, view = (table: number, fields: string[]): View => ({ as: 'table', title: '', note: '', width: 'full', table, fields, sort: '', top: 0 })
  expect([used.startsWith('Used '), goals.length]).toEqual([true, 2])
  expect(notesOf([view(1, ['Project', 'Percent']), view(1, ['Project', 'Used'])], [caps])).toEqual([goals, [used]])
  expect(notesOf([view(1, ['Project', 'Percent'])], [caps])).toEqual([goals])
  expect(notesOf([view(1, []), view(2, []), text({ text: 'x' }), view(7, [])], [caps, { ...caps, notes: [used, 'October 2026 did not load and is not counted.'] }])).toEqual([[used, ...goals], ['October 2026 did not load and is not counted.'], [], []])
  // All rows are here, so nothing is left out.
  expect(everyDay.notes[0]).toMatch(/^and \d+ more, earlier/)
  expect([notesOf([view(1, [])], [everyDay]), notesOf([view(1, [])], [{ ...everyDay, data: undefined }])]).toEqual([[everyDay.notes.slice(1)], [everyDay.notes]])
  // What only the engine needed to know is no note for a person.
  expect(notesOf([view(1, [])], [{ ...caps, notes: ['There is no field "Rate".', used], data: { ...caps.data!, hints: ['There is no field "Rate".'] } }])).toEqual([[used]])
})
test('what stands in the place of nothing', () => {
  const none = (...notes: string[]): Table => ({ title: '', head: [], rows: [], total: [], notes })
  expect([emptyText(undefined), emptyText(none()), emptyText(none('None.')), emptyText(none('No mail is connected here.'))]).toEqual(['There are no numbers for this.', 'None.', 'None.', ''])
})
test('a longer text has paragraphs, lists and small headings, and is copied without the marks of a chat', () => {
  const letter = 'דצמבר עד עכשיו: 106:30 שעות.\nרובן ל-Acme.\n\n**Acme**\n- מסך התשלומים, 32:00\n- חנות — 11:00\n\n## Globex\n1. Backup\n2. Access'
  expect(blocksOf(letter)).toEqual([{ kind: 'text', text: 'דצמבר עד עכשיו: 106:30 שעות.\nרובן ל-Acme.' }, { kind: 'head', text: 'Acme' }, { kind: 'list', numbered: false, items: ['מסך התשלומים, 32:00', 'חנות, 11:00'] }, { kind: 'head', text: 'Globex' }, { kind: 'list', numbered: true, start: 1, items: ['Backup', 'Access'] }])
  expect(copyOf(letter)).toBe('דצמבר עד עכשיו: 106:30 שעות.\nרובן ל-Acme.\n\nAcme\n- מסך התשלומים, 32:00\n- חנות, 11:00\n\nGlobex\n1. Backup\n2. Access')
  expect([isLong(letter), isLong('All days have their hours.'), isLong('- Goal: 82:48\n- So far: 43:00')]).toEqual([true, false, false])
  expect(blocksOf(' \n\n')).toEqual([])
})
test('a point keeps its number when something stands between it and the one before', () => {
  const startsOf = (text: string) => blocksOf(text).flatMap(block => (block.kind === 'list' && block.numbered ? [[block.start, block.items.length]] : []))
  expect(startsOf('1. Acme\n- Payments\n- Refunds\n2. גלים\nשני דברים פתוחים.\n3. Globex\n4. Contoso')).toEqual([[1, 1], [2, 1], [3, 2]])
  // Whatever number a line has, it is the one that Copy gives as well.
  expect(startsOf('1. Acme\n2. Contoso\n\n1. Globex\n3. Orchid\n4) Northwind')).toEqual([[1, 2], [1, 1], [3, 2]])
})
test('a list that has the same number at every point is counted', () => {
  const startsOf = (text: string) => blocksOf(text).flatMap(block => (block.kind === 'list' && block.numbered ? [[block.start, block.items.length]] : []))
  expect([startsOf('1. Acme\n1. Contoso\n1. Globex'), startsOf('1. Acme\n\n1. Contoso\n\n1. Globex')]).toEqual([[[1, 3]], [[1, 3]]])
  // Also with points of their own between them.
  expect(startsOf('1. Acme\n- Payments\n1. Contoso\n- Migration\n1. Globex\n1. Orchid')).toEqual([[1, 1], [2, 1], [3, 2]])
  // Below other words, after a list that counts, and further inside, 1 is the first one again.
  expect(startsOf('Done:\n1. Acme\nOpen:\n1. Contoso')).toEqual([[1, 1], [1, 1]])
  expect(startsOf('1. Acme\n2. Contoso\n1. Globex')).toEqual([[1, 2], [1, 1]])
  expect(startsOf('1. Acme\n   1. Payments\n   1. Refunds')).toEqual([[1, 1], [1, 2]])
})
test('in the answer the lengths and percents stand out, or else the counts, but no time of the day', () => {
  const strong = (words: string) => saidMarks(words).filter(({ isStrong }) => isStrong).map(({ from, to }) => words.slice(from, to))
  expect(strong('You reported 43:00 of 117:00, that is 40%.')).toEqual(['43:00', '117:00', '40%'])
  expect(strong('רוב החודש הלך ל-Acme: 43:00, שהם 40%.')).toEqual(['43:00', '40%'])
  expect(strong('December stands at 107:30, and Tue 8 Dec at 12:30 of 40:00.')).toEqual(['107:30', '12:30', '40:00'])
  expect(strong('Acme · Web shop went from 46:00 in 1–17 Nov to 11:00 in December so far.')).toEqual(['46:00', '11:00'])
  expect(strong('Acme took 3:00 from 9:00 to 12:00.')).toEqual(['3:00'])
  expect(strong('The review is at 12:30.')).toEqual([])
  expect(strong('Eleven reports on 9 days')).toEqual(['Eleven reports', '9 days'])
  // The number of an issue stays with its letters, and the sign of money with its number.
  expect(strong('NW-42 took 5:00.')).toEqual(['5:00'])
  expect(strong('At 300 ₪ an hour December is worth 31,950 ₪, and 40% of it is Acme.')).toEqual(['300 ₪', '31,950 ₪', '40%'])
  expect(strong('That is $1,200 for 4 days.')).toEqual(['$1,200'])
  expect(strong('You spent an hour on 5 reports.')).toEqual(['an hour'])
})

test('whatever is put together, nothing fails and no word of a machine is shown', async () => {
  let seed = 11
  const next = (most: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * most) }, one = <T>(list: T[]) => list[next(list.length)], some = <T>(list: T[], most: number) => Array.from({ length: next(most + 1) }, () => one(list))
  const good = [customers, months, gaps, days, caps, mail, meetings, reports, compared, work, ...(await lookUp({ by: 'weekday' }, { by: 'week', split: 'task', ...QUARTER }, { by: 'customer', from: '2026-12-20', to: '2026-12-24' }))]
  /** Tables of older versions, and those whose words and values do not agree. */
  const spoil = (table: Table): Table => one<() => Table>([
    () => table, () => ({ ...table, data: undefined }), () => ({ ...table, rows: table.rows.slice(1) }), () => ({ ...table, rows: [], total: [] }), () => ({ ...table, head: table.head.slice(1) }), () => ({ ...table, total: [] }), () => ({ ...table, rows: table.rows.map(row => row.slice(0, next(row.length))) }),
    () => ({ ...table, data: table.data && { ...table.data, behind: undefined, rows: table.data.rows.map(row => row.map(cell => (next(5) ? cell : null))) } }), () => ({ ...table, data: table.data && { ...table.data, fields: table.data.fields.slice(0, 1) } }), () => ({ ...table, data: table.data && { ...table.data, rows: table.data.rows.map(row => row.slice(0, 1)) } })
  ])()
  const names = [...new Set(good.flatMap(({ head, data }) => [...head, ...(data?.fields ?? []).map(({ name }) => name)]))], words = ['', 'total', 'Total', 'Acme', 'גלים', 'Nobody', 'December', '2026-12-15', 'undefined?', ...names]
  for (let round = 0; round < 3000; round++) {
    const table = spoil(one(good)), grids = gridsOf(table, TODAY), sort = one(['', 'name', 'most', 'least'] as const), name = () => one(words)
    const lines = items(table, { name: name(), more: some(words, 3), value: name(), bar: name(), group: name(), sort }), exact = exactOf(table, grids, { fields: some(words, 5), sort }), drawn = numbersOf(chart({ facet: name(), sort }, { x: name(), y: name(), color: name(), size: name() }), table, grids), found = figureOf({ name: name(), row: name(), field: name(), of: name() }, grids, TODAY)
    const said = [found.name, found.value, found.of, ...[exact, drawn].flatMap(({ table: { head, rows, total } }) => [head, ...rows, total].flat()), ...firstOf(lines, 1 + next(9)).flatMap(({ name, sum, lines }) => [name, sum, ...lines.flatMap(({ name, more, value, log }) => [name, more, value, log])])]
    expect(said.filter(text => typeof text !== 'string' || (text !== 'undefined?' && /undefined|NaN|null|\[object|Invalid/.test(text))), `round ${round}`).toEqual([])
    const parts = [found.part, ...lines.flatMap(({ lines }) => lines.map(({ bar }) => bar))].filter((part): part is number => part !== null)
    expect(parts.every(part => part >= 0 && part <= 100), `round ${round}`).toBe(true)
    // Every line, and every row of an exact table, still knows where it comes from.
    expect(exact.from.length, `round ${round}`).toBe(exact.table.rows.length)
    expect([found.made, ...exact.made].flatMap(made => reportsOf(table.data, made)).every(({ date }) => /^\d{4}-\d\d-\d\d$/.test(date))).toBe(true)
  }
})
