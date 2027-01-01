import { expect, test } from '@playwright/test'
import { worldOf } from '../ai/botti-world'
import { entriesOf, monthOf, rows, TODAY } from './botti-data'
import type { Table } from '../../src/ai/contract'
import { ROWS } from '../../src/ai/tables'
import { shiftDay } from '../../src/capForecast'
import { clock } from '../../src/clock'
import { weekday } from '../../src/commitments'
import type { Lineage, WorkRow, WorkThread } from '../../src/botti/contract'
import { dig, sortBy, type DigSource, type Sorted } from '../../src/botti/dig'
import { isAmount, written } from '../../src/botti/dig/sheet'
import { mattersOf } from '../../src/botti/known'
import { lineage } from '../../src/botti/threads'
import type { Calc, Cell, Dig, Dimension, Finding, Sorting, Where } from '../../src/botti/page'
import type { InsightRow } from '../../src/personalInsights'

// The tables behind the pages of Botti, without a window: whatever is asked, both forms of a table say the same, nothing gets lost in a
// sum, and what nobody knows is not a zero.

const NO: Dig = { about: 'reports', from: '2026-10-01', to: TODAY, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', split: '', groups: [], only: '', list: false, calc: [] }
const DEC = { from: '2026-12-01', to: TODAY }, NOV = { from: '2026-11-01', to: '2026-11-30' }, SUMMER = { from: '2026-07-01', to: '2026-09-30' }
const own = (from: string, to: string) => rows().filter(({ date }) => from <= date && date <= to), sum = (some: { minutes: number }[]) => some.reduce((all, { minutes }) => all + minutes, 0)

/** A stand-in for putting the reports in order: a task is a matter, and a comment that says nothing goes with the one before. As in the app, the id comes from the first report. */
function inOrder(all: WorkRow[]): Lineage {
  const threads: WorkThread[] = [], known = new Map<string, number>(), of = all.map(row => {
    const key = `${row.customer} ${row.missionId ?? row.taskId}`, says = !/^(?:שוטף|המשך|cont\.)$/.test(row.comment ?? '')
    if (!known.has(key) && says) known.set(key, threads.push({ id: `${row.date} ${key}`, name: row.comment ?? '', customer: row.customer, project: row.project, tasks: [row.task ?? ''], issueKeys: [key], first: row.date, last: row.date, days: 0, minutes: 0, steps: [], series: row.comment === 'Weekly status', after: [] }) - 1)
    return known.get(key) ?? -1
  })
  const pay = threads.findIndex(({ tasks: [task] }) => task === 'Payments screen'), refund = threads.findIndex(({ name }) => name.startsWith('אפיון זיכויים'))
  if (pay >= 0 && refund > pay) threads[refund].after.push({ id: threads[pay].id, words: ['תשלומים'] })
  return { threads, of }
}
const FINDINGS: Finding[] = [
  { id: 'a', text: 'Acme took 40% of December', value: 40.4, before: 31, kind: 'percent', tone: '', weight: 40, question: 'Compare December with November', day: '' },
  { id: 'b', text: 'Wed 9 Dec misses 3:00', value: 180, before: null, kind: 'hours', tone: 'warn', weight: 80, question: '', day: '2026-12-09' }
]
const DOMAINS: Record<string, string> = { 'acme.example': 'Acme', 'galim.example': 'גלים', 'contoso.example': 'Contoso', 'globex.example': 'Globex' }
const world = (more: Partial<DigSource> = {}, kind: Parameters<typeof worldOf>[0] = {}): DigSource => ({
  ...worldOf(kind), threads: async (from, to) => { const some = own(from, to); return { rows: some, all: inOrder(some) } }, findings: async () => FINDINGS, customerOf: ([domain]) => DOMAINS[domain] ?? '', internal: customer => customer === 'Office', ...more
})
const WORLD = world(), TEAM = world({}, { manager: true })

const look = async (more: Partial<Dig>, source = WORLD, sorted: Sorted | null = null, known: Table[] = []) => sound((await dig([{ ...NO, ...more }], source, sorted, known))[0])
const at = ({ data }: Table, name: string) => { const found = data!.fields.findIndex(field => field.name === name); expect(found, `${name} in ${data!.fields.map(field => field.name).join(', ')}`).toBeGreaterThanOrEqual(0); return found }
const values = (table: Table, name: string) => { const column = at(table, name); return table.data!.rows.map(row => row[column]) }
const whole = (table: Table, name = 'Hours') => table.data!.total![at(table, name)]
const column = (table: Table, name: string) => { expect(table.head).toContain(name); return table.rows.map(row => row[table.head.indexOf(name)]) }
const calc = (name: string, how: string, as: Calc['as'], unit = ''): Calc => ({ name, how, as, unit })
const where = (field: string, is: Where['is'], value: string): Where => ({ field, is, value })
const minutesOf = (text: string) => { const [, sign, hours, rest] = /^([+-]?)(\d+):(\d\d)$/.exec(text)!; return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(rest)) }

/** What is true of every table: both of its forms have the same rows, a text is what its value says, and what adds up makes the sum. */
function sound(table: Table) {
  const { title, head, rows: lines, total, notes } = table, { fields, rows, total: sums = [], keys = [], behind, hints = [] } = table.data!, wrong: string[] = []
  const same = (what: string, found: unknown, wanted: unknown) => { if (found !== wanted) wrong.push(`${what}: ${JSON.stringify(found)} and not ${JSON.stringify(wanted)}`) }, near = (what: string, found: number, wanted: number, by = .05) => { if (!(Math.abs(found - wanted) <= by)) wrong.push(`${what}: ${found} and not ${wanted}`) }
  same('not looked up', notes.includes('This could not be looked up.'), false)
  for (const hint of hints) same(`note "${hint}"`, notes.includes(hint), true)
  for (const line of [...lines, ...(total.length ? [total] : [])]) same('width of a line', line.length, head.length)
  for (const row of [...rows, ...(sums.length ? [sums] : [])]) same('width of a row', row.length, fields.length)
  for (const list of [...keys.map(({ all }) => all), ...(behind ? [behind] : [])]) same('rows', list.length, rows.length)
  same('fields of one name', new Set(fields.map(({ name }) => name.toLowerCase())).size, fields.length)
  fields.forEach((field, i) => {
    if (isAmount(field) && field.adds !== false && typeof sums[i] === 'number') near(`sum of ${field.name}`, rows.reduce((all, row) => all + Number(row[i] ?? 0), 0), sums[i])
    for (const row of rows) if (row[i] !== null) same(`kind of ${field.name}`, typeof row[i], ['name', 'text', 'day', 'week', 'month'].includes(field.kind) ? 'string' : 'number')
  })

  const isWide = keys.length === 2 && head.includes('Total'), firsts = isWide ? [...new Set(keys[0].all)] : rows.map((_, i) => String(i)), cut = firsts.length - lines.length, early = cut > 0 && notes[0].includes('earlier')
  same('lines', lines.length, Math.min(head[0] === 'No.' ? 250 : ROWS, firsts.length))
  if (cut) same('note', notes[0], `and ${cut} more${early ? ', earlier' : ''}: you read the ${early ? 'last' : 'first'} ${lines.length} of ${firsts.length} rows, a view shows all of them.`)
  const skip = early ? cut : 0
  if (!isWide) lines.forEach((line, i) => line.forEach((text, j) => {
    if (head[j] === 'No.') return same('number', text, String(i + 1))
    const field = fields.find(({ name }) => name === head[j])
    if (!field) return same('field', undefined, head[j])
    const value = rows[i + skip][fields.indexOf(field)], said = written(field, value, TODAY)
    if (text === 'new' || (text === '' && isAmount(field))) return same(head[j], value, null)
    if (text.endsWith(' over')) return same(head[j], `-${text.slice(0, -5)}`, said)
    if (/ and \d+ more$/.test(text)) return same(text, said.startsWith(text.replace(/ and \d+ more$/, ', ')), true)
    return text.endsWith('…') ? same(text, said.startsWith(text.slice(0, -1)), true) : same(head[j], text.replace(/^\+/, ''), said)
  }))
  else {
    // By two dimensions: every line and every column has its own sum, also with an "Other" or an "Earlier".
    const main = fields.findIndex(isAmount), last = head.indexOf('Total'), from = head.findIndex((_, j) => j > 0 && lines.some(line => /^(?:\d+:\d\d|—)$/.test(line[j]))), number = (text: string) => (/\d/.test(text) ? minutesOf(text) : 0), added = (texts: string[]) => texts.reduce((all, text) => all + number(text), 0)
    // A meeting of three people is in three columns, and once in the sum.
    if (fields[main].adds !== false) lines.forEach((line, i) => {
      same(`line ${line[0]}`, added(line.slice(from, last)), number(line[last]))
      near(`line ${line[0]}`, number(line[last]), rows.reduce((all, row, k) => all + (keys[0].all[k] === firsts[i + skip] ? Number(row[main] ?? 0) : 0), 0), .5)
    })
    if (total.length) near('sum of the sums', number(total[last]), Number(sums[main]), .5)
    if (total.length && fields[main].adds !== false) {
      same('last line', added(total.slice(from, last)), number(total[last]))
      if (!cut) for (let j = from; j <= last; j++) same(`column ${head[j]}`, added(lines.map(line => line[j])), number(total[j]))
    }
  }
  expect(wrong.slice(0, 5), title).toEqual([])
  return table
}

// ---------- every dimension ----------
const GROUPS: Sorting = { table: 1, name: 'Kind of customer', groups: [{ name: 'Shops', rows: [1] }, { name: 'Data', rows: [2, 3] }] }
/** The categories of the first three customers: Acme, Contoso, גלים. */
const sortedCustomers = async () => sortBy(GROUPS, [await look({ by: 'customer' })]) as Sorted
const sunday = (date: string) => shiftDay(date, -weekday(date))
/** Where a report belongs, counted here once more in the simplest way. */
const PLACES: Record<Exclude<Dimension, 'person' | 'hour' | 'thread'>, (row: InsightRow) => Cell> = {
  customer: ({ customer }) => customer, project: ({ customer, project }) => `${customer} / ${project}`, task: ({ task }) => task!, work: ({ comment }) => comment!, kind: ({ category }) => (category === 'internal' ? 'Internal' : 'Customers'),
  group: ({ customer }) => ({ Acme: 'Shops', Contoso: 'Data', גלים: 'Data' })[customer] ?? 'Not sorted', day: ({ date }) => date, week: ({ date }) => sunday(date), month: ({ date }) => `${date.slice(0, 7)}-01`, weekday: ({ date }) => weekday(date)
}
const DIMS = Object.keys(PLACES) as (keyof typeof PLACES)[]
const added = (pairs: [place: string, minutes: number][]) => { const all = new Map<string, number>(); for (const [place, minutes] of pairs) if (minutes) all.set(place, (all.get(place) ?? 0) + minutes); return Object.fromEntries([...all].sort(([a], [b]) => (a < b ? -1 : 1))) }

test('by every dimension the hours are where the reports are', async () => {
  const sorted = await sortedCustomers(), all = own(NO.from, NO.to)
  for (const by of DIMS) {
    const table = await look({ by }, WORLD, sorted), hours = at(table, 'Hours')
    expect(added(table.data!.rows.map(row => [String(row[0]), Number(row[hours])])), by).toEqual(added(all.map(row => [String(PLACES[by](row)), row.minutes])))
    expect(whole(table), by).toBe(sum(all))
    expect(table.data!.keys).toMatchObject([{ of: by }])
    // The reports behind a row are its hours.
    table.data!.behind!.forEach((some, i) => expect(sum(some), by).toBe(table.data!.rows[i][hours]))
  }
})

test('any two dimensions together, both ways', async () => {
  const sorted = await sortedCustomers(), all = own(NO.from, NO.to)
  for (const by of DIMS) for (const split of DIMS) if (by !== split) {
    const table = await look({ by, split }, WORLD, sorted), hours = at(table, 'Hours'), name = `${by} and ${split}`
    expect(added(table.data!.rows.map(row => [`${row[0]} | ${row[1]}`, Number(row[hours])])), name).toEqual(added(all.map(row => [`${PLACES[by](row)} | ${PLACES[split](row)}`, row.minutes])))
    expect(whole(table), name).toBe(sum(all))
    expect(table.data!.keys, name).toMatchObject([{ of: by }, { of: split }])
    expect(table.title, name).toMatch(/^Hours by .+ and .+, 1 Oct – 17 Dec 2026$/)
  }
  // Twice the same is once.
  const twice = await look({ by: 'customer', split: 'customer' })
  expect(twice.notes).toEqual([])
  expect(twice.data).toEqual((await look({ by: 'customer' })).data)
})

test('hours of the day: a report is in every hour that it touches, and once in the count', async () => {
  const table = await look({ ...DEC, by: 'hour' }), all = own(DEC.from, DEC.to)
  expect(whole(table)).toBe(sum(all))
  expect(values(table, 'Hour')).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
  expect(table.rows[0]).toEqual(['09:00–10:00', '13:00', '12%', '13'])
  // Every day begins at nine, so nobody is counted twice before ten.
  expect(values(table, 'Hours').every(value => Number(value) <= 13 * 60)).toBe(true)
  expect(table.data!.behind![0][0]).toMatchObject({ from: '09:00', to: '10:00', minutes: 60, comment: 'NW-42 deployed', whole: { minutes: 300 } })
  for (const split of ['customer', 'work', 'weekday', 'week', 'day'] as const) for (const pair of [{ by: 'hour', split }, { by: split, split: 'hour' }] as const) {
    const both = await look({ ...DEC, ...pair })
    expect(whole(both), `${pair.by} and ${pair.split}`).toBe(sum(all))
    expect(whole(both, 'Reports')).toBe(all.length)
  }
  // The times of the last 31 days are read, and what has none is said.
  const long = await look({ by: 'hour' }), known = own('2026-11-05', TODAY)
  expect(whole(long)).toBe(sum(known))
  expect(long.notes).toEqual([`The times of ${clock(sum(own(NO.from, '2026-11-04')))} are not known, so they are not here. The first day with times is Thu 5 Nov.`])
  // A night belongs to both of its days' hours.
  const night = await look({ ...DEC, by: 'hour' }, world({ day: async date => (date === '2026-12-01' ? [{ date, comment: 'NW-42 deployed', minutes: 300, taskId: 11, from: '22:30', to: '03:30' }] : []) }))
  expect(night.data!.rows.filter(([, minutes]) => minutes).map(([hour, minutes]) => [hour, minutes])).toEqual([[0, 60], [1, 60], [2, 60], [3, 30], [22, 30], [23, 60]])
})

test('matters: of reports, by any other dimension, and with those that are in none', async () => {
  const all = own(NO.from, NO.to), { threads, of } = inOrder(all), nameOf = (row: InsightRow) => threads[of[all.indexOf(row)]]?.name ?? 'No clear matter'
  const table = await look({ by: 'thread' }), names = added(all.map((row, i) => [threads[of[i]]?.name ?? 'No clear matter', row.minutes])), hours = at(table, 'Hours')
  expect(added(table.data!.rows.map(row => [String(row[0]), Number(row[hours])]))).toEqual(names)
  // What is in no matter stands last, however much it is.
  expect(table.rows.at(-1)!.slice(0, 3)).toEqual(['No clear matter', '', '1:30'])
  for (const split of DIMS.filter(of => of !== 'group')) {
    const both = await look({ by: 'thread', split }), other = await look({ by: split, split: 'thread' })
    expect(whole(both), split).toBe(sum(all))
    expect(added(both.data!.rows.map(row => [`${row[0]} | ${row[1]}`, Number(row[at(both, 'Hours')])])), split).toEqual(added(all.map(row => [`${nameOf(row)} | ${PLACES[split](row)}`, row.minutes])))
    expect(whole(other), split).toBe(sum(all))
  }
})

test('pieces of work: the same words are the same work, each has a number, and many of them are read', async () => {
  const [first] = rows(), report = (comment: string, date: string, more: Partial<InsightRow> = {}): InsightRow => ({ ...first, customer: 'Acme', project: 'Web shop', task: 'Web shop', taskId: 12, missionId: undefined, minutes: 60, comment, date, ...more })
  const some = [report('Fix the export', '2026-12-01'), report('fix  the export.', '2026-12-02'), report(' "FIX THE EXPORT" ', '2026-12-03'), report('Fix the exports', '2026-12-03'), report('fix the export', '2026-12-03', { task: 'Payments screen', taskId: 11 }), report('', '2026-12-03'), report('...', '2026-12-03')]
  const source = (list: InsightRow[]) => world({ month: async month => ({ ...monthOf(month), rows: list.filter(({ date }) => date.startsWith(month)) }) }), table = await look({ ...DEC, by: 'work' }, source(some))
  expect(table.head).toEqual(['No.', 'Comment', 'Task', 'Project', 'Hours', 'Reports'])
  expect(table.rows).toEqual([
    ['1', 'Fix the export', 'Web shop', 'Acme / Web shop', '3:00', '3'], ['2', 'No comment', 'Web shop', 'Acme / Web shop', '2:00', '2'], ['3', 'Fix the exports', 'Web shop', 'Acme / Web shop', '1:00', '1'], ['4', 'fix the export', 'Payments screen', 'Acme / Web shop', '1:00', '1']
  ].sort((a, b) => minutesOf(b[4]) - minutesOf(a[4]) || a[1].localeCompare(b[1])).map((row, i) => [String(i + 1), ...row.slice(1)]))
  expect(table.data!.behind![0].map(({ comment }) => comment)).toEqual(['Fix the export', 'fix  the export.', '"FIX THE EXPORT"'])

  const many = await look({ ...DEC, by: 'work' }, source(Array.from({ length: 300 }, (_, i) => report(`Ticket ${i}, ${'a long story '.repeat(12)}`, '2026-12-02', { minutes: 5 + i }))))
  expect(many.rows).toHaveLength(250)
  expect(many.data!.rows).toHaveLength(300)
  expect(many.notes).toEqual(['and 50 more: you read the first 250 of 300 rows, a view shows all of them.'])
  expect(many.rows[0][1]).toMatch(/^Ticket 299, a long story .+…$/)
  expect(many.rows[0][1].length).toBeLessThanOrEqual(90)
})

// ---------- sums ----------
function dice(seed: number) {
  let state = seed
  return (count: number) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * count) }
}
test('whatever the months hold, nothing gets lost in a sum', async () => {
  const names = ['Acme', 'Globex', 'Contoso', 'Northwind', 'Orchid', 'Office', 'גלים', 'אורנים', 'Initech', 'Umbrella', 'Hooli', ''], words = ['Review', 'review.', 'Fix the export', 'תקלה', 'שוטף', '']
  for (let seed = 1; seed <= 20; seed++) {
    const roll = dice(seed * 7919), made = Array.from({ length: 10 + roll(150) }, (): InsightRow => {
      const customer = names[roll(names.length)], task = customer ? ['Support', 'Migration', 'Payments screen'][roll(3)] : ''
      return { date: shiftDay('2026-10-01', roll(90)), customer, project: customer && ['Web shop', 'Support'][roll(2)], task, taskId: roll(6), minutes: roll(8) ? 5 * (1 + roll(120)) : 0, meeting: false, category: !customer ? 'unknown' : customer === 'Office' ? 'internal' : 'client', comment: words[roll(words.length)] }
    })
    const source = world({ month: async month => ({ ...monthOf(month), rows: made.filter(({ date }) => date.startsWith(month)) }), threads: async (from, to) => { const some = made.filter(({ date }) => from <= date && date <= to); return { rows: some, all: inOrder(some) } } }), total = sum(made.filter(({ date }) => date <= TODAY))
    const first = await look({ by: 'customer' }, source), sorted = sortBy({ table: 1, name: 'Sort', groups: [{ name: 'A', rows: [1, 3] }, { name: 'B', rows: [2] }] }, [first]) as Sorted
    const all: Dimension[] = ['customer', 'project', 'task', 'work', 'thread', 'group', 'kind', 'day', 'week', 'month', 'weekday']
    for (const by of all) expect(whole(await look({ by }, source, sorted)), `${seed} ${by}`).toBe(total)
    for (let i = 0; i < 25; i++) {
      const by = all[roll(all.length)], split = all[roll(all.length)], table = await look({ by, split }, source, sorted)
      expect(whole(table), `${seed} ${by} and ${split}`).toBe(total)
    }
    // Each category on its own, and what is in none, is everything again.
    const parts = await Promise.all(['A', 'B', 'Not sorted'].map(name => look({ by: 'task', groups: [name] }, source, sorted)))
    expect(parts.reduce((left, part) => left - Number(whole(part)), total), `${seed} categories`).toBe(0)
  }
})

test('a line for each week and each month of the time, also without anything in it', async () => {
  const only = { customers: ['Orchid'] }, weeks = await look({ ...only, by: 'week' }), months = await look({ ...only, by: 'month', split: 'task' })
  expect(weeks.rows).toHaveLength(12)
  expect(weeks.rows[1]).toEqual(['4–10 Oct', '0:00', '0%', '0', '0', '—'])
  expect(weeks.notes).toEqual(['Of 27 Sep – 3 Oct only the days from Thu 1 Oct count.'])
  expect(months.rows).toEqual([['October 2026', '8:00', '8:00'], ['November 2026', '0:00', '0:00'], ['December 2026', '6:00', '6:00']])
  // Every table calls a week the same.
  const names = column(await look({ by: 'week' }), 'Week')
  for (const more of [{ split: 'customer' }, { split: 'work' }, { about: 'days' }, { about: 'meetings' }, { about: 'days', only: 'missing' }] as const) expect(column(await look({ by: 'week', ...more }), 'Week')).toEqual(names)
  const cut = await look({ by: 'month', from: '2026-10-05', to: '2026-11-20' })
  expect(cut.notes).toEqual(['Of October 2026 only the days from Mon 5 Oct count.', 'Of November 2026 only the days through Fri 20 Nov count.'])
})

test('a wide table has seven names, the others are one, and the values have all of them', async () => {
  const table = await look({ from: '2026-07-01', by: 'month', split: 'work' }), names = table.head.slice(1, -1)
  expect(names).toHaveLength(8)
  expect(names.at(-1)).toBe('Other')
  expect(table.notes.at(-1)).toMatch(/^Other is .+ and \d+ more\.$/)
  expect(new Set(values(table, 'Comment')).size).toBeGreaterThan(40)
  // Eight names are eight, because an "Other" with one name in it says less.
  const tasks = await look({ by: 'week', split: 'task', customers: ['Acme', 'Globex', 'Contoso', 'Northwind', 'גלים', 'Orchid'] })
  expect(tasks.head).toEqual(['Week', 'Sales dashboard', 'Web shop', 'ממשק הזמנות', 'Migration', 'Payments screen', 'Course', 'Meetings', 'Support', 'Total'])
  // Of many days the last ones are read.
  const days = await look({ by: 'customer', split: 'day' })
  expect(days.head.slice(0, 2)).toEqual(['Customer', 'Earlier'])
  expect(days.head).toHaveLength(15)
  // Two tasks of one name are told apart.
  const same = await look({ ...DEC, by: 'week', split: 'task' }, world({ month: async month => ({ ...monthOf(month), rows: monthOf(month).rows.map(row => (row.task === 'Internal' ? { ...row, task: 'Web shop' } : row)) }) }))
  expect(same.head).toContain('Web shop (Acme / Web shop)')
  expect(same.head).toContain('Web shop (Office / Internal)')
})

// ---------- two times ----------
test('two times side by side, by a name, by a time and as a whole', async () => {
  const both = { ...DEC, versusFrom: NOV.from, versusTo: NOV.to }, now = own(DEC.from, DEC.to), then = own(NOV.from, NOV.to), sorted = await sortedCustomers(), labels = ['1–17 Dec 2026', '1–30 Nov 2026']
  for (const by of ['customer', 'project', 'task', 'work', 'kind', 'group', 'weekday'] as const) {
    const table = await look({ ...both, by }, WORLD, sorted), sides = [now, then]
    labels.forEach((label, side) => expect(added(table.data!.rows.map(row => [String(row[0]), Number(row[at(table, label)])])), `${by} ${label}`).toEqual(added(sides[side].map(row => [String(PLACES[by](row)), row.minutes]))))
    for (const row of table.data!.rows) { const [a, b, difference, percent] = row.slice(at(table, labels[0])) as number[]; expect(difference).toBe(a - b); if (b) expect(percent).toBeCloseTo(((a - b) * 100) / b); else expect(percent).toBe(null) }
    expect(table.data!.total!.slice(at(table, labels[0]), at(table, labels[0]) + 3)).toEqual([sum(now), sum(then), sum(now) - sum(then)])
  }
  const customers = await look({ ...both, by: 'customer' })
  expect(customers.rows.find(([name]) => name === 'Orchid')).toEqual(['Orchid', '6:00', '0:00', '+6:00', 'new'])
  expect(customers.notes).toEqual(['1–17 Dec 2026 has 13 workdays, 1–30 Nov 2026 has 22.', 'At the same point, after 13 workdays (1–17 Nov 2026): 116:00.'])

  // The first week with the first week. What has no partner stands alone.
  const weeks = await look({ ...both, by: 'week' })
  expect(weeks.head.slice(0, 2)).toEqual(['Week', 'Compared with'])
  expect(weeks.rows.map(row => row.slice(0, 2))).toEqual([['29 Nov – 5 Dec', '1–7 Nov'], ['6–12 Dec', '8–14 Nov'], ['13–19 Dec', '15–21 Nov'], ['', '22–28 Nov'], ['', '29 Nov – 5 Dec']])
  expect(weeks.rows[3].slice(2)).toEqual(['—', '45:30', '—', '—'])
  expect([whole(weeks, labels[0]), whole(weeks, labels[1]), whole(weeks, 'Difference')]).toEqual([sum(now), sum(then), sum(now) - sum(then)])

  const all = await look(both)
  expect(all.head).toEqual(['Time', 'Hours', 'Reports', 'Days', 'Per day', 'Difference', 'Percent'])
  expect(all.rows.map(row => row.slice(0, 3))).toEqual([[labels[0], '106:30', '29'], [labels[1], '197:30', '39']])
  expect(all.rows[0].slice(-2)).toEqual(['-91:00', '-46%'])
  expect(all.notes.at(-1)).toBe('Difference and Percent are of Hours.')
  // A second dimension has no place beside a second time.
  expect((await look({ ...both, by: 'customer', split: 'week' })).data!.hints).toEqual(['Two times are compared by customer only, so split week was left out.'])
})

// ---------- categories ----------
test('of two times that share days each report is once behind a row', async () => {
  const time = { from: '2026-12-13', to: TODAY, versusFrom: DEC.from, versusTo: TODAY }
  for (const about of ['reports', 'days'] as const) expect((await look({ ...time, about })).data!.behind!.map(some => [some.length, sum(some)]), about).toEqual([[10, 39.5 * 60], [29, 106.5 * 60]])
  for (const [more, all, source] of [
    [{ by: 'month' }, 29], [{ by: 'customer' }, 29], [{ by: 'weekday' }, 29], [{ by: 'work' }, 29], [{ about: 'days', by: 'month' }, 29], [{ about: 'days', by: 'weekday' }, 29], [{ about: 'meetings', by: 'customer' }, 8], [{ about: 'team', by: 'customer' }, 62, TEAM]
  ] as [Partial<Dig>, number, DigSource?][]) {
    // The longer time has everything of the shorter one, so its number is what they are together.
    const table = await look({ ...time, ...more }, source), behind = table.data!.behind!, name = JSON.stringify(more)
    expect(behind.map(sum), name).toEqual(values(table, '1–17 Dec 2026'))
    expect(behind.flat(), name).toHaveLength(all)
  }
  // By their place in the time the first week stands beside another one. A week that both times have is in two rows then, and in the sum of all rows once.
  for (const about of ['reports', 'days'] as const) {
    const behind = (await look({ ...time, about, by: 'week' })).data!.behind!
    expect([behind.map(some => some.length), new Set(behind.flat()).size], about).toEqual([[17, 12, 10], 29])
  }
  // Two reports with the same words are two.
  const twins = having([report('2026-12-14', 'Acme', 2), report('2026-12-14', 'Acme', 2), report('2026-12-02', 'Acme', 1)])
  for (const by of ['customer', 'month', 'week'] as const) expect(new Set((await look({ ...time, by }, twins)).data!.behind!.flat()).size, by).toBe(3)
})

test('categories of pieces of work hold for any other time, and what nobody sorted stays visible', async () => {
  const work = await look({ ...DEC, by: 'work' }), rowsOf = (test: (comment: string) => boolean) => work.rows.filter(([, comment]) => test(comment)).map(([number]) => Number(number)), isTalk = (comment: string) => /status|meeting|planning/i.test(comment), isRefund = (comment: string) => comment.includes('זיכויים')
  const sorted = sortBy({ table: 1, name: 'Kind of work', groups: [{ name: 'Talking', rows: rowsOf(isTalk) }, { name: 'Refunds', rows: rowsOf(isRefund) }] }, [work]) as Sorted
  expect(sorted).toMatchObject({ name: 'Kind of work', of: 'work' })
  const groups = await look({ ...DEC, by: 'group' }, WORLD, sorted), all = own(DEC.from, DEC.to), of = (test: (comment: string) => boolean) => sum(all.filter(({ comment = '' }) => test(comment)))
  expect(added(groups.data!.rows.map(row => [String(row[0]), Number(row[1])]))).toEqual(added([['Not sorted', sum(all) - of(isTalk) - of(isRefund)], ['Refunds', of(isRefund)], ['Talking', of(isTalk)]]))
  expect(groups.rows.at(-1)![0]).toBe('Not sorted')
  expect(groups.head[0]).toBe('Kind of work')
  expect(groups.notes).toEqual([`${work.rows.length - rowsOf(isTalk).length - rowsOf(isRefund).length} pieces of work with ${clock(sum(all) - of(isTalk) - of(isRefund))} are not sorted.`])

  // The same categories in another time: the weekly meeting is known there, too, and everything else is new.
  const before = await look({ ...SUMMER, by: 'group' }, WORLD, sorted), summer = own(SUMMER.from, SUMMER.to), talk = sum(summer.filter(({ comment }) => comment === 'Weekly status' || comment === 'Team meeting'))
  expect(added(before.data!.rows.map(row => [String(row[0]), Number(row[1])]))).toEqual(added([['Not sorted', sum(summer) - talk], ['Talking', talk]]))
  expect(whole(before)).toBe(sum(summer))

  // What is in none is called so in the language of the categories, and it is found by either name.
  const hebrew = sortBy({ table: 1, name: 'סוג עבודה', groups: [{ name: 'פגישות', rows: rowsOf(isTalk) }, { name: 'ללא סיווג', rows: rowsOf(isRefund) }] }, [work]) as Sorted, groupsOf = async (more: Partial<Dig>) => (await look({ ...DEC, ...more }, WORLD, hebrew)).data!.rows.map(([name, minutes]) => [name, minutes])
  expect(added(await groupsOf({ by: 'group' }) as [string, number][])).toEqual(added([['פגישות', of(isTalk)], ['ללא סיווג', sum(all) - of(isTalk)]]))
  for (const name of ['Not sorted', 'ללא סיווג']) expect(await groupsOf({ by: 'group', groups: [name] })).toEqual([['ללא סיווג', sum(all) - of(isTalk)]])

  // Only some of them, with everything else that a question can have.
  const refunds = await look({ ...DEC, by: 'day', groups: ['refunds'] }, WORLD, sorted)
  expect(refunds.title).toBe('Hours by day for Refunds, 1–17 Dec 2026')
  expect(whole(refunds)).toBe(of(isRefund))
  const list = await look({ ...DEC, list: true, groups: ['Refunds', 'Talking'] }, WORLD, sorted)
  expect(whole(list)).toBe(of(isRefund) + of(isTalk))
  expect(new Set(column(list, 'Kind of work'))).toEqual(new Set(['Refunds', 'Talking']))
  expect(whole(await look({ ...DEC, by: 'customer', groups: ['Not sorted'] }, WORLD, sorted))).toBe(sum(all) - of(isTalk) - of(isRefund))
  const none = await look({ ...DEC, by: 'customer', groups: ['Travel'] }, WORLD, sorted)
  expect([none.rows, none.notes[0]]).toEqual([[], 'There is no category "Travel". The categories are Talking, Refunds.'])
  // A table of what was sorted says for each row where it is.
  const again = await look({ ...DEC, by: 'work' }, WORLD, sorted)
  expect(values(again, 'Kind of work')).toEqual(values(again, 'Comment').map(text => (isTalk(String(text)) ? 'Talking' : isRefund(String(text)) ? 'Refunds' : 'Not sorted')))
  // Hours of the day are put into categories as everything else, and a report that goes on over noon is in both.
  const hours = await look({ ...DEC, by: 'hour' }), day = sortBy({ table: 1, name: 'Part of the day', groups: [{ name: 'Morning', rows: [1, 2, 3] }, { name: 'Afternoon', rows: [4, 5, 6, 7, 8] }] }, [hours]) as Sorted
  const parts = await look({ ...DEC, by: 'group' }, WORLD, day), morning = await look({ ...DEC, by: 'customer', groups: ['Morning'] }, WORLD, day)
  const times = (await Promise.all([...new Set(all.map(({ date }) => date))].map(date => WORLD.day(date)))).flatMap(reports => reports ?? []), touching = (from: string, to: string) => String(times.filter(report => report.from! < to && report.to! > from).length)
  expect(parts.rows.map(row => [row[0], row[1], row[3]])).toEqual([['Afternoon', '57:30', touching('12:00', '17:00')], ['Morning', '39:00', touching('09:00', '12:00')], ['Not sorted', '10:00', touching('17:00', '23:00')]])
  expect(whole(parts, 'Reports')).toBe(all.length)
  expect(whole(morning)).toBe(39 * 60)
  expect(whole(await look({ ...DEC, list: true, groups: ['Morning'] }, WORLD, day))).toBeGreaterThan(39 * 60)
  // Meetings have the categories of customers, but not those of comments or tasks.
  expect((await look({ about: 'meetings', by: 'group' }, WORLD, await sortedCustomers())).data!.rows.map(([name]) => name)).toEqual(['Data', 'Shops', 'Not sorted'])
  expect((await look({ by: 'group' })).notes).toEqual(['There are no categories yet.'])
})

test('categories of matters hold for a longer time, in which a matter began earlier and has another id', async () => {
  const december = await look({ about: 'threads', ...DEC }), rowsAt = december.data!.rows.flatMap((row, i) => (Number(row[at(december, 'Hours')]) > 15 * 60 ? [i + 1] : [])), sorted = sortBy({ table: 1, name: 'Size', groups: [{ name: 'Big', rows: rowsAt }] }, [december]) as Sorted
  const { all: short, ids } = december.data!.threads!, big = rowsAt.map(row => short.threads.find(({ id }) => id === ids[row - 1])!.issueKeys[0]), all = own(NO.from, NO.to), { threads, of } = inOrder(all), of2 = (some: InsightRow[]) => sum(some.filter(row => big.includes(threads[of[all.indexOf(row)]]?.issueKeys[0])))
  expect(big.length).toBeGreaterThan(1)
  expect(threads.filter(({ issueKeys: [key], id }) => big.includes(key) && !ids.includes(id)).length).toBeGreaterThan(0)
  for (const more of [{ by: 'group' }, { by: 'group', split: 'month' }, { by: 'customer', groups: ['Big'] }, { about: 'threads', groups: ['Big'] }] as Partial<Dig>[]) {
    const table = await look(more, WORLD, sorted), hours = at(table, 'Hours')
    expect(table.data!.rows.reduce((left, row) => left + (more.groups || row[0] === 'Big' ? Number(row[hours]) : 0), 0), JSON.stringify(more)).toBe(of2(all))
  }
  const two = await look({ by: 'group', ...DEC, versusFrom: NOV.from, versusTo: NOV.to }, WORLD, sorted)
  expect(two.data!.rows.find(([name]) => name === 'Big')!.slice(1, 3)).toEqual([DEC, NOV].map(({ from, to }) => of2(all.filter(({ date }) => from <= date && date <= to))))
})

test('the real rules for matters lose nothing, and a category never goes to the same words of another customer', async () => {
  const over = (list: InsightRow[]) => world({ month: async month => ({ ...monthOf(month), rows: list.filter(({ date }) => date.startsWith(month)) }), threads: async (from, to) => { const some = list.filter(({ date }) => from <= date && date <= to); return { rows: some, all: lineage(some) } } })
  const all = own(NO.from, NO.to), source = over(rows())
  for (const more of [{ by: 'thread' }, { by: 'thread', split: 'month' }, { by: 'week', split: 'thread' }, { by: 'hour', split: 'thread', ...DEC }] as Partial<Dig>[]) expect(whole(await look(more, source)), JSON.stringify(more)).toBe(sum(all.filter(({ date }) => date >= (more.from ?? NO.from))))
  const table = await look({ about: 'threads' }, source), { of } = table.data!.threads!.all
  expect(Number(whole(table)) + sum(all.filter((_, i) => of[i] < 0))).toBe(sum(all))

  const report = (date: string, customer: string, comment: string, minutes: number): InsightRow => ({ ...all[0], date, customer, project: 'Support', task: 'Support', taskId: undefined, missionId: undefined, minutes, comment })
  const twins = over([report('2026-11-24', 'Acme', 'Invoice export', 120), report('2026-11-25', 'Contoso', 'Invoice export', 90), report('2026-12-02', 'Acme', 'Invoice export', 60), report('2026-12-02', 'Contoso', 'Invoice export', 60), report('2026-12-03', 'Acme', 'Login page', 180)])
  const december = await look({ about: 'threads', ...DEC }, twins), parts = async (customer: string) => {
    const row = december.data!.rows.findIndex(([name, of]) => name === 'Invoice export' && of === customer) + 1, sorted = sortBy({ table: 1, name: 'Whose', groups: [{ name: 'This one', rows: [row] }] }, [december]) as Sorted
    return (await look({ by: 'group', from: NOV.from }, twins, sorted)).data!.rows.map(([name, minutes]) => [name, minutes])
  }
  expect(await parts('Acme')).toEqual([['This one', 180], ['Not sorted', 330]])
  expect(await parts('Contoso')).toEqual([['This one', 150], ['Not sorted', 360]])
})

test('what is wrong with a sorting is said at once and in full', async () => {
  const customers = await look({ by: 'customer' }), two = await look({ by: 'customer', split: 'week' }), list = await look({ list: true }), tables = [customers, two, list], sort = (more: Partial<Sorting>) => sortBy({ table: 1, name: 'Kind', groups: [{ name: 'A', rows: [1] }], ...more }, tables)
  expect(sort({ table: 7 })).toBe('There is no table 7, so nothing was sorted.')
  for (const table of [2, 3]) expect(sort({ table })).toBe(`Table ${table} cannot be sorted, because its rows are not single customers, projects, tasks, pieces of work, matters or tasks from the mail. Look by one of them first.`)
  expect(sort({ name: ' ', groups: [{ name: 'A', rows: [1, 2, 99] }, { name: 'B', rows: [2] }, { name: '', rows: [3] }] })).toBe('Nothing was sorted. The categories have no name. Table 1 has no row 99. It has 7 customers. Row 2 is in "A" and in "B". A category has no name.')
  expect(sort({ groups: [] })).toBe('Nothing was sorted. No row is in a category.')
  // Twice the same name is one category, and "Not sorted" is what is in none.
  const good = sort({ groups: [{ name: 'Big', rows: [1] }, { name: 'big ', rows: [2, 2] }, { name: 'not sorted', rows: [3] }] }) as Sorted
  expect([...good.groupOf.values()]).toEqual(['Big', 'Big'])
  // A name that a column has already would be there twice, in whatever table the categories stand.
  expect(good.name).toBe('Kind group')
  sound((await dig([{ ...NO, by: 'kind', split: 'group' }], WORLD, good))[0])
  const matters = await look({ about: 'threads' }), others: [Partial<Dig>, DigSource?][] = [
    [{ by: 'customer' }], [{ by: 'work' }], [{ by: 'week' }], [{ ...DEC, list: true }], [{ ...DEC, by: 'hour' }], [{ customers: ['Acme'] }], [{ ...DEC, by: 'week', versusFrom: NOV.from, versusTo: NOV.to }], [{ about: 'threads', by: 'day' }],
    [{ about: 'meetings', list: true }], [{ about: 'meetings', by: 'person' }], [{ about: 'team', by: 'customer' }, TEAM], [{ about: 'team', list: true, ...DEC }, TEAM]
  ]
  const names = new Set([matters, ...await Promise.all(others.map(([more, source]) => look(more, source)))].flatMap(({ data }) => data!.fields.map(({ name }) => name)).filter(name => !/2026/.test(name)))
  expect([...names].filter(name => (sortBy({ table: 1, name, groups: [{ name: 'A', rows: [1] }] }, [matters]) as Sorted).name !== `${name} group`)).toEqual([])
})

// ---------- columns of one's own ----------
test('money by the hour, for each row, in every wide line and in the sum', async () => {
  const money = [calc('Money', '[Hours] * 250', 'number', '₪')], months = await look({ by: 'month', calc: money })
  expect(column(months, 'Money')).toEqual(['42,875 ₪', '49,375 ₪', '26,625 ₪'])
  expect(months.total.at(-1)).toBe('118,875 ₪')
  expect(months.data!.fields.at(-1)).toEqual({ name: 'Money', kind: 'number', unit: '₪' })
  for (const more of [{ by: 'customer' }, { by: 'customer', split: 'week' }, { list: true }, { by: 'work' }, {}] as Partial<Dig>[]) expect(whole(await look({ ...more, calc: money }), 'Money')).toBeCloseTo(475.5 * 250)
  const wide = await look({ by: 'month', split: 'customer', calc: money })
  expect(wide.head.slice(-2)).toEqual(['Total', 'Money'])
  expect(column(wide, 'Money')).toEqual(['42,875 ₪', '49,375 ₪', '26,625 ₪'])

  // What is divided is divided in the sum, too, and what goes on from row to row has none.
  const more = await look({ by: 'month', calc: [calc('A day', '[Hours] / [Days]', 'hours'), calc('Until now', 'running([Hours])', 'hours'), calc('More', '[Hours] - before([Hours])', 'hours'), calc('Of the most', '[A day] / max([A day]) * 100', 'percent')] })
  expect(more.total.slice(-4)).toEqual(['8:39', '', '', ''])
  expect(column(more, 'Until now')).toEqual(['171:30', '369:00', '475:30'])
  expect(column(more, 'More')).toEqual(['—', '26:00', '-91:00'])
  // The week before is the one of the same customer.
  const each = await look({ by: 'month', split: 'customer', calc: [calc('More', '[Hours] - before([Hours])', 'hours')] }), acme = each.data!.rows.filter(row => row[1] === 'Acme')
  expect(acme.map(row => row[at(each, 'More')])).toEqual([null, 61 * 60 - 56.5 * 60, 43 * 60 - 61 * 60])
})

test('the notes that only an engine needs are marked, so a page can leave them out', async () => {
  const hints = async (more: Partial<Dig>, source = WORLD) => { const table = await look(more, source), marked = table.data!.hints ?? []; return [marked, table.notes.filter(note => !marked.includes(note))] }
  expect(await hints({ by: 'customer', calc: [calc('A', '[Hors]', 'hours')], where: [where('Nothing', 'is', '3'), where('Hours', 'min', '60:00')] })).toEqual([
    ['There is no field "Nothing", so nothing was left out for it. The fields are Customer, Hours, Share, Reports, Days, First, Last, Projects, Tasks.', '"A" was left out: there is no field "Hors". The fields are Customer, Hours, Share, Reports, Days, First, Last, Projects, Tasks.'], ['Only with 60:00 hours or more.']
  ])
  const [cut, said] = await hints({ list: true, where: [where('Hours', 'min', '0:30')] })
  expect([cut, said]).toEqual([[expect.stringMatching(/^and \d+ more, earlier: /), expect.stringMatching(/^The times are not here, /)], ['Only with 0:30 hours or more.']])
  expect(await hints({ about: 'days', by: 'week', split: 'weekday', ...NOV })).toEqual([['The numbers are Reported.'], ['Of 29 Nov – 5 Dec only the days through Mon 30 Nov count.']])
  // What did not load, or is not sorted, is for everybody.
  expect(await hints({ by: 'month' }, world({ month: async month => { if (month === '2026-11') throw new Error('offline'); return monthOf(month) } }))).toEqual([[], ['November 2026 did not load and is not counted.']])
})

test('a wrong column is left out, and the note says what is there', async () => {
  const table = await look({ by: 'customer', calc: [calc('Bad', '[Hors] * 2', 'hours'), calc('Hours', '1', 'number'), calc('', '1', 'number'), calc('Good', '[ hours ] / 0', 'number')] })
  expect(table.head).toEqual(['Customer', 'Hours', 'Share', 'Reports', 'Days', 'First', 'Last', 'Good'])
  expect(new Set(column(table, 'Good'))).toEqual(new Set(['—']))
  expect(table.notes).toEqual(['"Bad" was left out: there is no field "Hors". The fields are Customer, Hours, Share, Reports, Days, First, Last, Projects, Tasks.', 'There is a field "Hours" already, so yours was left out.', 'A column without a name was left out.'])
})

test('a sum that stands in every row is not added up again', async () => {
  const known = [await look({ by: 'customer' })], all = [calc('All', 'total([Hours])', 'hours'), calc('Since October', 'total([1:Hours])', 'hours')]
  const table = await look({ ...DEC, by: 'customer', calc: all }, WORLD, null, known), few = await look({ ...DEC, by: 'customer', calc: all, where: [where('Hours', 'min', '15')] }, WORLD, null, known), wide = await look({ ...DEC, by: 'week', split: 'customer', calc: all }, WORLD, null, known)
  for (const [{ total, rows }, all] of [[table, '106:30'], [few, '79:00'], [wide, '106:30']] as const) for (const line of [...rows, total]) expect(line.slice(-2)).toEqual([all, '475:30'])
  expect(table.data!.fields[at(table, 'All')].adds).toBe(false)
  // A column of such a column: a part of it is a part. Beside something of each row it has no sum, as the mean has none.
  const more = [...all, calc('Part', '[Hours] / [All] * 100', 'percent'), calc('A day', '[All] / 13', 'hours'), calc('Others', '[All] - [Hours]', 'hours'), calc('Above', '[Hours] - [A day]', 'hours'), calc('Rest', 'total([Hours]) - [Hours]', 'hours')]
  expect((await look({ ...DEC, by: 'customer', calc: more }, WORLD, null, known)).total.slice(-7)).toEqual(['106:30', '475:30', '100%', '8:12', '', '', ''])
})

test('a formula over two tables finds the row that is about the same', async () => {
  const meetings = await look({ about: 'meetings', by: 'month' }), share = [calc('In meetings', '[1:Hours] / [Hours] * 100', 'percent')]
  const months = await look({ by: 'month', calc: share }, WORLD, null, [meetings]), said = values(months, 'In meetings') as number[]
  ;[690 / 10290, 750 / 11850, 510 / 6390].forEach((part, i) => expect(said[i]).toBeCloseTo(part * 100))
  expect(whole(months, 'In meetings')).toBeCloseTo((1950 / 28530) * 100)
  // A table of the same look counts on, after those of the conversation.
  const [, second] = await dig([{ ...NO, by: 'customer', from: SUMMER.from, to: SUMMER.to }, { ...NO, by: 'customer', calc: [calc('Before', '[2:Hours]', 'hours')] }], WORLD, null, [meetings])
  const summer = own(SUMMER.from, SUMMER.to), before = (name: string) => sum(summer.filter(({ customer }) => customer === name))
  sound(second)
  second.data!.rows.forEach(row => expect(row.at(-1), String(row[0])).toBe(before(String(row[0]))))
  // By customer and month, the hours of a month stand in every row of it, and once in the sum.
  const both = await look({ by: 'month', split: 'customer', calc: [calc('Of the month', '[Hours] / [2:Hours] * 100', 'percent')] }, WORLD, null, [meetings, await look({ by: 'month' })])
  expect(column(both, 'Of the month')).toEqual(['100%', '100%', '100%'])
  expect(whole(both, 'Of the month')).toBeCloseTo(100)
  const wrong = await look({ by: 'customer', calc: [calc('A', '[9:Hours]', 'hours'), calc('B', '[1:Nothing]', 'hours'), calc('C', '[1:Hours]', 'hours')] }, WORLD, null, [meetings])
  expect(wrong.notes).toEqual(['"A" was left out: there is no table 9 before this one.', '"B" was left out: table 1 has no field "Nothing". Its fields are Month, Meetings, Hours, Share, To report.', '"C" was left out: table 1 has no row that is about the same as one of these.'])
})

// ---------- one table against another ----------
const TEN = ['01', '02', '03', '06', '07', '08', '09', '10', '13', '14'].map(day => `2026-12-${day}`)
const report = (date: string, customer: string, hours: number, more: Partial<InsightRow> = {}): InsightRow => ({ date, customer, project: 'Support', task: 'Support', taskId: 1, minutes: hours * 60, comment: 'Support', meeting: false, category: 'client', ...more })
const talk = (date: string, customer: string) => ({ subject: 'Talk', startTime: `${date} 09:00`, endTime: `${date} 10:00`, customer, people: ['Dana Levi'], reported: true })
/** A world with nothing but these reports and these meetings. */
const having = (some: InsightRow[], meetings: ReturnType<typeof talk>[] = [], more: Partial<DigSource> = {}) =>
  world({ month: async month => ({ ...monthOf(month), rows: some.filter(({ date }) => date.startsWith(month)), reported: [] }), meetings: month => meetings.filter(({ startTime }) => startTime.startsWith(month)), ...more })
/** Seven hours a day for Acme and two for the office, one of which is a meeting. */
const OFFICE = having(TEN.flatMap(date => [report(date, 'Acme', 7), report(date, 'Office', 2)]), TEN.map(date => talk(date, 'Office')))
const PART = calc('In meetings', '[1:Hours] / [Hours] * 100', 'percent'), REST = calc('Without meetings', '[Hours] - [1:Hours]', 'hours'), MORE = calc('More', '[Hours] - [1:Hours]', 'hours')
const last = (table: Table, count = 1) => [...table.rows, table.total].map(line => line.slice(-count))

test('who is not in the other table has nothing there, and the sum is one sum against the other', async () => {
  const meetings = await look({ ...DEC, about: 'meetings', by: 'customer' }, OFFICE), hours = await look({ ...DEC, by: 'customer', calc: [PART, REST] }, OFFICE, null, [meetings])
  expect(hours.rows.map(([name]) => name)).toEqual(['Acme', 'Office'])
  expect(last(hours, 2)).toEqual([['0%', '70:00'], ['50%', '10:00'], ['11%', '80:00']])
  expect(hours.notes).toEqual([])
  // 8:30 of 106:30 in the invented world, where two customers have no meeting.
  const other = await look({ ...DEC, by: 'customer', calc: [PART, REST] }, WORLD, null, [await look({ ...DEC, about: 'meetings', by: 'customer' })])
  expect([other.total.slice(-2), other.notes]).toEqual([['8%', '98:00'], []])
  // Without any meeting at all.
  const quiet = having(TEN.map(date => report(date, 'Acme', 7)))
  expect(last(await look({ ...DEC, by: 'customer', calc: [PART] }, quiet, null, [await look({ ...DEC, about: 'meetings', by: 'customer' }, quiet)]))[0]).toEqual(['0%'])
  // What stands in several rows of this table counts once in the sum.
  const month = await look({ ...DEC, by: 'month', split: 'customer', calc: [REST, calc('At least a day', 'max([1:Hours], 8)', 'hours')] }, OFFICE, null, [await look({ ...DEC, about: 'meetings', by: 'month' }, OFFICE)])
  expect([values(month, 'Without meetings'), whole(month, 'Without meetings')]).toEqual([[60 * 60, 10 * 60], 80 * 60])
  expect([values(month, 'At least a day'), whole(month, 'At least a day')]).toEqual([[10 * 60, 10 * 60], 10 * 60])
  // Nobody knows yet what is missing today, so today is in neither of the two sums.
  const days = await look({ ...DEC, about: 'days', list: true }), missing = await look({ ...DEC, by: 'day', calc: [calc('Missing', '[1:Missing] / [Hours] * 100', 'percent')] }, WORLD, null, [days])
  expect([values(missing, 'Missing').at(-1), whole(missing, 'Missing')]).toEqual([null, expect.closeTo((Number(whole(days, 'Missing')) * 100) / sum(own(DEC.from, '2026-12-16')))])
})

test('two dimensions, categories and columns of columns keep the sums of both tables', async () => {
  const sorted = await sortedCustomers(), about = { ...DEC, about: 'meetings' } as const, all = [clock(sum(own(DEC.from, DEC.to)) - 510), '8%']
  for (const [first, then] of [[{ by: 'customer' }, { by: 'customer', split: 'week' }], [{ by: 'week', split: 'customer' }, { by: 'customer', split: 'week' }], [{ by: 'week', split: 'customer' }, { by: 'customer' }], [{ by: 'group' }, { by: 'group' }], [{ by: 'weekday' }, { by: 'weekday', split: 'group' }], [{ by: 'kind' }, { by: 'kind' }], [{ by: 'hour' }, { by: 'hour' }]] as const) {
    const table = await look({ ...DEC, ...then, calc: [REST, PART] }, WORLD, sorted, [await look({ ...about, ...first }, WORLD, sorted)]), name = JSON.stringify([first, then])
    expect(table.total.slice(-2), name).toEqual(all)
    expect(table.notes.filter(note => / total/.test(note)), name).toEqual([])
  }
  const days = await look({ ...DEC, about: 'days', by: 'week', calc: [calc('In meetings', '[1:Hours] / [Reported] * 100', 'percent')] }, WORLD, null, [await look({ ...about, by: 'week' })])
  expect(days.total.at(-1)).toBe('8%')
  // A column of a column: what has no total there has none here.
  const chain = [PART, REST, calc('Money', '[Without meetings] * 250', 'number'), calc('Again', '[In meetings] * [Hours] / 100', 'hours')], good = await look({ ...DEC, by: 'customer', calc: chain }, WORLD, null, [await look({ ...about, by: 'customer' })])
  expect(good.total.slice(-4)).toEqual(['8%', '98:00', '24,500', '8:30'])
  const part = await look({ ...DEC, by: 'customer', calc: chain }, WORLD, null, [await look({ ...about, by: 'customer', customers: ['Acme'] })])
  expect(part.total.slice(-4)).toEqual(['', '', '', ''])
  // Two sums that are not made of their rows: hours a day, and days that customers share.
  const november = { from: '2026-11-01', to: '2026-11-30' }, daily = await look({ ...DEC, by: 'weekday', calc: [calc('More a day', '[Per day] - [1:Per day]', 'hours')] }, WORLD, null, [await look({ ...november, by: 'weekday' })])
  expect(whole(daily, 'More a day')).toBeCloseTo(sum(own(DEC.from, DEC.to)) / 13 - sum(own(november.from, november.to)) / 22)
  const shared = await look({ ...DEC, by: 'customer', calc: [calc('More days', '[Days] - [1:Days]', 'number')] }, WORLD, null, [await look({ ...november, by: 'customer' })])
  expect(shared.total.at(-1)).toBe('-9')
})

test('what only the other table has is in the sum, too, and is named', async () => {
  // The question turned round: which part of the hours were these meetings?
  const hours = await look({ ...DEC, by: 'customer' }, OFFICE), meetings = await look({ ...DEC, about: 'meetings', by: 'customer', calc: [calc('Of the hours', '[Hours] / [1:Hours] * 100', 'percent')] }, OFFICE, null, [hours])
  expect(last(meetings)).toEqual([['50%'], ['11%']])
  expect(meetings.notes).toEqual(['Of the hours also counts in its total what is only in "Hours by customer, 1–17 Dec 2026": Acme with 70:00.'])

  // Another month: Globex is new, and Contoso is gone. The app's own comparison says the same.
  const two = having([...TEN.flatMap(date => [report(date, 'Acme', 4), report(date, 'Globex', 4)]), ...TEN.flatMap(date => [report(date.replace('-12-', '-11-'), 'Acme', 4), report(date.replace('-12-', '-11-'), 'Contoso', 1)])]), time = { from: '2026-11-01', to: '2026-11-17' }
  const november = await look({ ...time, by: 'customer' }, two), december = await look({ ...DEC, by: 'customer', calc: [MORE, calc('In percent', '([Hours] - [1:Hours]) / [1:Hours] * 100', 'percent'), calc('Then', '[1:Hours]', 'hours')] }, two, null, [november])
  const compared = await look({ ...DEC, versusFrom: time.from, versusTo: time.to, by: 'customer' }, two)
  expect(last(december, 3)).toEqual([['0:00', '0%', '40:00'], ['40:00', '—', '0:00'], ['30:00', '60%', '50:00']])
  expect([whole(december, 'More'), whole(december, 'In percent')]).toEqual([whole(compared, 'Difference'), whole(compared, 'Percent')])
  expect(december.notes).toEqual(['More', 'In percent', 'Then'].map(name => `${name} also counts in its total what is only in "Hours by customer, 1–17 Nov 2026": Contoso with 10:00.`))
  // Its values do not make its sum any more, so nothing stacks them.
  expect(december.data!.fields[at(december, 'More')].adds).toBe(false)
  // A line that is shown no more takes its part out of the sum, and so does a formula that is not a sum itself.
  const some = await look({ ...DEC, by: 'customer', calc: [MORE], where: [where('More', 'min', '1:00')] }, two, null, [november])
  expect([last(some)[0], whole(some, 'More'), some.notes]).toEqual([['40:00'], 40 * 60, ['Only where More is 1:00 or more.']])
  const rise = await look({ ...DEC, by: 'customer', calc: [calc('Rise', 'max([Hours] - [1:Hours], 0)', 'hours')] }, two, null, [november])
  expect([last(rise), rise.notes]).toEqual([[['0:00'], ['40:00'], ['']], ['Rise has no total: only "Hours by customer, 1–17 Nov 2026" has Contoso with 10:00.']])
})

test('what the other table was not asked for, or what did not load, is not nothing', async () => {
  const hours = async (known: Table, source = WORLD) => look({ ...DEC, by: 'customer', calc: [PART] }, source, null, [known]), about = { ...DEC, about: 'meetings', by: 'customer' } as const
  const named = await hours(await look({ ...about, customers: ['Acme', 'Globex'] }))
  expect(last(named)).toEqual([['5%'], ['5%'], ['—'], ['—'], ['—'], ['—'], ['—'], ['']])
  expect([whole(named, 'In meetings'), named.notes]).toEqual([null, ['In meetings has no total: "Meetings by customer for Acme · Globex, 1–17 Dec 2026" says nothing about Contoso, גלים, Office and 2 more.']])
  const few = await hours(await look({ ...about, where: [where('Hours', 'min', '2:00')] }))
  expect(few.notes).toEqual(['In meetings has no total: "Meetings by customer, 1–17 Dec 2026" says nothing about Globex, גלים, Orchid and 1 more.'])
  // Only the customers that were asked for: then the others are missing in the sum as well.
  const own = await look({ ...DEC, by: 'customer', customers: ['Acme', 'Globex'], calc: [PART] }, WORLD, null, [await look(about)])
  expect([last(own), own.notes]).toEqual([[['5%'], ['5%'], ['5%']], []])
  // A part of everything leaves nobody out: a customer without such a comment has none of these hours.
  const tests = await look({ ...DEC, by: 'customer', words: 'NW-42' }), part = await look({ ...DEC, by: 'customer', calc: [calc('Tests', '[1:Hours] / [Hours] * 100', 'percent')] }, WORLD, null, [tests])
  expect(whole(part, 'Tests')).toBeCloseTo((Number(whole(tests)) * 100) / Number(whole(part)))
  expect([values(part, 'Tests').includes(null), part.notes]).toEqual([false, []])

  // The calendar of November was never synced.
  const long = { from: '2026-11-01', to: TODAY }, lost = world({ meetings: month => (month === '2026-11' ? null : WORLD.meetings(month, [])) }), known = await look({ ...long, about: 'meetings', by: 'customer' }, lost)
  const missing = await look({ ...long, by: 'customer', calc: [PART] }, lost, null, [known])
  expect(missing.notes).toEqual(['In meetings does not count November 2026: missing in "Meetings by customer, 1 Nov – 17 Dec 2026".', 'In meetings has no total: "Meetings by customer, 1 Nov – 17 Dec 2026" says nothing about Northwind, Orchid.'])
  const turned = await look({ ...long, about: 'meetings', by: 'customer', calc: [calc('Of the hours', '[Hours] / [1:Hours] * 100', 'percent')] }, lost, null, [await look({ ...long, by: 'customer' }, lost)])
  expect(turned.notes.at(-1)).toMatch(/^Of the hours has no total: only "Hours by customer, 1 Nov – 17 Dec 2026" has .*Orchid with 6:00/)
  // A budget is no part of a sum, and who has none has no budget of nothing.
  const budgets = await look({ about: 'caps', where: [where('Kind', 'is', 'project cap')] }), used = await look({ ...DEC, by: 'project', calc: [calc('Of the budget', '[Hours] / [1:Cap] * 100', 'percent')] }, WORLD, null, [budgets])
  expect([values(used, 'Of the budget').includes(null), whole(used, 'Of the budget'), used.notes]).toEqual([true, null, []])
})

test('what another table cannot have is not nothing there: a matter with another id, a guest, a title, an hour that nobody knows', async () => {
  const against = async (first: Partial<Dig>, then: Partial<Dig>, source = WORLD, sorted: Sorted | null = null, field = 'Hours') => look({ ...DEC, ...then, calc: [calc('There', `[1:${field}]`, 'hours')] }, source, sorted, [await look({ ...DEC, ...first }, source, sorted)])
  const left = '"There" was left out: table 1 has no row that is about the same as one of these.', real = world({ threads: async (from, to) => { const some = own(from, to); return { rows: some, all: lineage(some) } } }), matters = await look({ about: 'threads', ...DEC }, real), sorted = sortBy({ table: 1, name: 'Size', groups: [{ name: 'First', rows: [1, 2] }] }, [matters]) as Sorted
  // A word leaves nothing out, as every other matter has none of these hours. A customer or a category that was asked for leaves out the others.
  for (const [first, isIn, isKnown] of [
    [{}, () => true, true], [{ words: 'זיכויים' }, name => name.includes('זיכויים'), true], [{ customers: ['Contoso'] }, (_, customer) => customer === 'Contoso', false], [{ groups: ['First'] }, name => values(matters, 'Matter').indexOf(name) < 2, false]
  ] as [Partial<Dig>, (name: string, customer: string) => boolean, boolean][]) {
    const table = await against({ about: 'threads', ...first }, { by: 'thread' }, real, sorted), name = JSON.stringify(first)
    // What is in no matter is not among them.
    expect(values(table, 'There'), name).toEqual(table.data!.rows.map(([matter, customer], i) => (matter === 'No clear matter' ? null : isIn(String(matter), String(customer)) ? values(table, 'Hours')[i] : isKnown ? 0 : null)))
    expect(table.notes.at(-1), name).toMatch(isKnown ? /says nothing about No clear matter\.$/ : /says nothing about .* and \d more\.$/)
  }
  // Read for November only, a matter that goes on in December has another id.
  const november = await against({ by: 'thread', ...NOV }, { by: 'thread' }, real)
  expect(values(november, 'There').map(value => value === null)).toEqual(values(november, 'Matter').map(name => name !== 'No clear matter'))
  // "Weekly status" is a comment and the title of a meeting.
  expect((await against({ by: 'work' }, { about: 'meetings', by: 'work' })).notes.at(-1)).toBe(left)
  // A name that stood in the wrong list leaves out the other customers all the same.
  const contoso = await against({ by: 'customer', tasks: ['Contoso'] }, { by: 'customer' })
  expect(values(contoso, 'There')).toEqual(values(contoso, 'Customer').map((name, i) => (name === 'Contoso' ? values(contoso, 'Hours')[i] : null)))
  // Omer Cohen is not in this team.
  const team = TEAM.team!, few = world({ team: { ...team, people: team.people.filter(({ name }) => name !== 'Omer Cohen') } }, { manager: true }), of = (table: Table) => Object.fromEntries(table.data!.rows.map(([name], i) => [name, values(table, 'There')[i]]))
  for (const [about, field] of [['team', 'Hours'], ['days', 'Missing']] as const) {
    const people = await against({ about, by: 'person' }, { about: 'meetings', by: 'person' }, few, null, field)
    expect(of(people), about).toEqual({ 'Dana Levi': expect.any(Number), 'Omer Cohen': null, 'נועה בר': expect.any(Number) })
    expect(people.notes.at(-1), about).toContain('says nothing about Omer Cohen.')
  }
  // The calendar is that of Adi Shaked, who is in all of its meetings and in none of its rows.
  const calls = world({ meetings: month => (month === '2026-12' ? [talk('2026-12-09', 'Acme')] : []) }, { manager: true }), met = async (people: string[]) => of(await against({ about: 'meetings', by: 'person', people }, { about: 'team', by: 'person' }, calls))
  for (const people of [[], ['me']]) expect(await met(people)).toEqual({ 'Dana Levi': 60, 'Omer Cohen': 0, 'נועה בר': 0, 'Adi Shaked': null })
  expect(await met(['Dana Levi'])).toEqual({ 'Dana Levi': 60, 'Omer Cohen': null, 'נועה בר': null, 'Adi Shaked': null })
  // The times of October are not known, so nobody knows either whether something was done at seven.
  const early = world({ meetings: month => (month === '2026-12' ? [{ ...talk('2026-12-09', 'Acme'), startTime: '2026-12-09 07:00' }] : []) }), hours = (from: string) => against({ by: 'hour', from }, { about: 'meetings', by: 'hour' }, early)
  expect([values(await hours(DEC.from), 'There'), values(await hours('2026-11-01'), 'There').slice(0, 2)]).toEqual([[0, 0, 13 * 60], [null, null]])
  expect((await hours('2026-11-01')).notes[0]).toBe(`There does not count ${clock(sum(own('2026-11-01', '2026-11-04')))} without a time: missing in "Hours by hour of the day, 1 Nov – 17 Dec 2026".`)
})

test('a day without anything in the other table counts, and one outside of its time does not', async () => {
  const half = having(TEN.flatMap(date => [report(date, 'Acme', 7), report(date, 'Office', 2)]), [...TEN.slice(0, 5).map(date => talk(date, 'Office')), talk('2026-12-15', 'Office')])
  const days = await look({ ...DEC, by: 'day', calc: [PART, REST] }, half, null, [await look({ ...DEC, about: 'meetings', by: 'day' }, half)])
  expect(last(days, 2)).toEqual([...TEN.map((_, i) => (i < 5 ? ['11%', '8:00'] : ['0%', '9:00'])), ['7%', '84:00']])
  expect(days.notes).toEqual(['In meetings', 'Without meetings'].map(name => `${name} also counts in its total what is only in "Meetings by day, 1–17 Dec 2026": Tue 15 Dec with 1:00.`))
  const week = await look({ ...DEC, by: 'day', calc: [REST] }, half, null, [await look({ from: '2026-12-06', to: '2026-12-12', about: 'meetings', by: 'day' }, half)])
  expect(last(week)).toEqual([...TEN.map((_, i) => [i < 3 || i > 7 ? '—' : i < 5 ? '8:00' : '9:00']), ['']])
  expect(week.notes).toEqual(['Without meetings has no total: "Meetings by day, 6–12 Dec 2026" says nothing about Tue 1 Dec, Wed 2 Dec, Thu 3 Dec and 2 more.'])
  // The other way round the days outside are not a part of this table either.
  const short = await look({ from: '2026-12-06', to: '2026-12-12', about: 'meetings', by: 'day', calc: [calc('Of the hours', '[Hours] / [1:Hours] * 100', 'percent')] }, half, null, [await look({ ...DEC, by: 'day' }, half)])
  expect(short.total.at(-1)).toBe('4%')
  expect(short.notes).toEqual(['Of the hours also counts in its total what is only in "Hours by day, 1–17 Dec 2026": Tue 8 Dec with 9:00, Wed 9 Dec with 9:00, Thu 10 Dec with 9:00.'])
})

test('whatever two tables hold, the total is one sum against the other', async () => {
  const names = ['Acme', 'Globex', 'Contoso', 'Northwind', 'Office', 'גלים'], times = [{ from: '2026-10-01', to: TODAY }, DEC, NOV, { from: '2026-11-29', to: '2026-12-05' }], sorted = await sortedCustomers(), dims = ['customer', 'group', 'day', 'week', 'month', 'weekday'] as const
  type By = (typeof dims)[number]
  type Item = Pick<InsightRow, 'date' | 'customer' | 'minutes'>
  const placeOf = (of: By, item: Item) => String(PLACES[of](item as InsightRow)), found = { whole: 0, more: 0, unknown: 0 }
  for (let seed = 1; seed <= 250; seed++) {
    const roll = dice(seed * 6007), pick = <T>(from: readonly T[]) => from[roll(from.length)], day = () => shiftDay('2026-10-01', roll(78))
    const reports = Array.from({ length: 1 + roll(40) }, () => report(day(), pick(names), 1 + roll(6))), talks = Array.from({ length: roll(25) }, (_, i) => ({ ...talk(day(), pick(names)), subject: `Talk ${i}` })), source = having(reports, talks)
    const all: Record<string, Item[]> = { reports, meetings: talks.map(({ startTime, customer }) => ({ date: startTime.slice(0, 10), customer, minutes: 60 })) }
    const asking = (by: By) => { const split = pick(['', '', ...dims] as const); return { ...pick(times), about: pick(['reports', 'meetings'] as const), by, split: split === by ? '' as const : split } }
    const a = asking(pick(dims)), b = asking(a.split ? pick([a.by, a.split]) : a.by), name = JSON.stringify([seed, a, b]), shared = [b.by, b.split].filter((of): of is By => of !== '' && [a.by, a.split].includes(of))
    const itemsOf = ({ about, from, to }: typeof a) => all[about].filter(({ date }) => from <= date && date <= to), placesOf = (item: Item) => shared.map(of => placeOf(of, item)).join()
    /** Of a day outside of its time a table knows nothing. What has a name it knows, also when it has none of it. A day says everything about the time. */
    const isTime = (of: By) => (shared.includes('day') ? of === 'day' : of !== 'customer' && of !== 'group')
    const timesIn = ({ from, to }: typeof a) => { const days: string[] = []; for (let date = from; date <= to; date = shiftDay(date, 1)) days.push(date); return new Set(days.map(date => shared.map(of => (isTime(of) ? placeOf(of, { date, customer: '', minutes: 0 }) : '')).join())) }
    const nameless = (row: Cell[]) => row.map((cell, i) => (isTime(shared[i]) ? String(cell) : '')).join(), [reach, reachOfB] = [timesIn(a), timesIn(b)]

    const table = await look({ ...b, calc: [REST, PART] }, source, sorted, [await look(a, source, sorted)]), { rows, fields } = table.data!
    if (!fields.some(field => field.name === 'In meetings')) { expect(table.notes.join(), name).toMatch(/^None\.|no row that is about the same|has no rows/); continue }
    const own = rows.map(row => shared.map(of => row[fields.findIndex(field => (of === 'group' ? field.name === sorted.name : field.name.toLowerCase() === of))])), there = itemsOf(a), hours = values(table, 'Hours')
    own.forEach((places, i) => expect(values(table, 'Without meetings')[i], `${name} ${places}`).toBe(reach.has(nameless(places)) ? Number(hours[i]) - sum(there.filter(item => placesOf(item) === places.join())) : null))
    const total = [whole(table, 'Without meetings'), whole(table, 'In meetings')], says = (what: string) => table.notes.some(note => note.startsWith(`Without meetings ${what}`))
    if (!own.every(places => reach.has(nameless(places)))) {
      expect([total, says('has no total')], name).toEqual([[null, null], true])
      found.unknown += 1
    } else if (rows.length) {
      const both = there.filter(item => reachOfB.has(nameless(shared.map(of => placeOf(of, item))))), mine = sum(itemsOf(b)), more = both.filter(item => !own.some(places => places.join() === placesOf(item)))
      expect(total[0], name).toBe(mine - sum(both))
      if (mine) expect(total[1], name).toBeCloseTo((sum(both) * 100) / mine)
      expect([says('has no total'), says('also counts in its total')], name).toEqual([false, more.length > 0])
      found[more.length ? 'more' : 'whole'] += 1
    }
  }
  expect(Object.values(found).every(count => count > 25), JSON.stringify(found)).toBe(true)
})

// ---------- filters ----------
test('only the rows for which something holds, and the sum is theirs', async () => {
  const names = async (...tests: Where[]) => { const table = await look({ by: 'customer', where: tests }); return [table.data!.rows.map(([name]) => name), table.notes[0], whole(table)] }
  expect(await names(where('share', 'min', '20%'))).toEqual([['Acme', 'Contoso'], 'Only with a share of 20% or more.', 272 * 60])
  expect(await names(where('Hours', 'max', '14:00'))).toEqual([['Orchid', 'Northwind'], 'Only with 14:00 hours or less.', 21.5 * 60])
  expect(await names(where('Customer', 'not', 'acme'), where('Hours', 'min', '80'))).toEqual([['Contoso', 'גלים'], 'Without Acme. Only with 80:00 hours or more.', 196 * 60])
  expect(await names(where('Customer', 'has', 'north'))).toEqual([['Northwind'], 'Only with "north" in Customer.', 7.5 * 60])
  expect(await names(where('Last', 'min', '2026-12-16'))).toEqual([['Acme', 'Globex', 'Office'], 'Only where Last is Wed 16 Dec or later.', 258 * 60])
  expect(await names(where('Last', 'is', 'Thu 17 Dec'))).toEqual([['Globex', 'Office'], 'Only where Last is Thu 17 Dec.', 97.5 * 60])
  // A share is still the share of everything, and what does not exist leaves nothing out.
  expect(whole(await look({ by: 'customer', where: [where('Share', 'min', '20')] }), 'Share')).toBeCloseTo((272 / 475.5) * 100)
  const [all, note] = await names(where('Nothing', 'is', '1'))
  expect([(all as Cell[]).length, note]).toEqual([7, 'There is no field "Nothing", so nothing was left out for it. The fields are Customer, Hours, Share, Reports, Days, First, Last, Projects, Tasks.'])
  expect((await look({ by: 'customer', where: [where('Customer', 'min', 'a'), where('Hours', 'min', 'many')] })).notes).toEqual(['Customer has no more and less, so nothing was left out for it.', '"many" is no value of Hours, so nothing was left out for it.'])

  // Several values with a line between them, and a name that has such a line itself.
  expect(await names(where('Customer', 'is', 'Orchid | northwind'))).toEqual([['Orchid', 'Northwind'], 'Only Orchid and Northwind.', 21.5 * 60])
  expect(await names(where('Customer', 'has', 'north|orch'))).toEqual([['Orchid', 'Northwind'], 'Only with "north" or "orch" in Customer.', 21.5 * 60])
  expect(await names(where('Customer', 'not', 'Acme | Contoso | גלים'), where('Last', 'is', 'Thu 17 Dec | Tue 8 Dec'))).toEqual([['Globex', 'Office'], 'Without Acme, Contoso and גלים. Only where Last is Thu 17 Dec or Tue 8 Dec.', 97.5 * 60])
  const line = rows().map(row => (row.customer === 'Acme' ? { ...row, customer: 'Acme | Orchid' } : row)), named = await look({ by: 'customer', where: [where('Customer', 'is', 'Acme | Orchid')] }, world({ month: async month => ({ ...monthOf(month), rows: line.filter(({ date }) => date.startsWith(month)) }) }))
  expect(named.rows.map(([name]) => name)).toEqual(['Acme | Orchid'])

  // Times, columns of one's own, and what is not known.
  expect((await look({ by: 'week', where: [where('Week', 'min', '6–12 Dec')] })).rows.map(([week]) => week)).toEqual(['6–12 Dec', '13–19 Dec'])
  expect((await look({ by: 'month', where: [where('Month', 'is', 'november 2026')] })).rows.map(([month]) => month)).toEqual(['November 2026'])
  expect((await look({ by: 'weekday', where: [where('Weekday', 'not', 'Thu')] })).rows.map(([day]) => day)).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday'])
  expect((await look({ by: 'customer', calc: [calc('Money', '[Hours] * 100', 'number', '₪')], where: [where('Money', 'min', '15,000 ₪')] })).rows.map(([name]) => name)).toEqual(['Acme'])
  expect((await look({ ...DEC, versusFrom: NOV.from, versusTo: NOV.to, by: 'customer', where: [where('Percent', 'is', 'new')] })).rows.map(([name]) => name)).toEqual(['Orchid'])
  expect((await look({ ...DEC, versusFrom: NOV.from, versusTo: NOV.to, by: 'customer', where: [where('Difference', 'max', '-20:00')] })).rows.map(([name]) => name)).toEqual(['Globex', 'Contoso', 'גלים'])
  expect((await look({ by: 'month', split: 'customer', where: [where('Hours', 'min', '40:00')] })).rows).toEqual([['October 2026', '56:30', '54:00', '', '110:30'], ['November 2026', '61:00', '40:30', '48:00', '149:30'], ['December 2026', '43:00', '', '', '43:00']])
  const none = await look({ by: 'customer', where: [where('Hours', 'min', '900:00')] })
  expect([none.rows, none.total, none.notes]).toEqual([[], [], ['None.', 'Only with 900:00 hours or more.']])
})

test('the largest and the smallest rows are asked for by their number', async () => {
  const ask = async (more: Partial<Dig>, ...tests: Where[]) => { const { rows, notes, total } = await look({ ...more, where: tests }); return [rows.map(([name]) => name), notes, total[1]] }
  expect(await ask({ by: 'customer' }, where('Hours', 'most', '2'))).toEqual([['Acme', 'Contoso'], ['Only the 2 with the most hours.'], '272:00'])
  expect(await ask({ by: 'customer' }, where('Hours', 'least', '1'))).toEqual([['Northwind'], ['Only the one with the fewest hours.'], undefined])
  // The other filters come first, wherever they stand.
  expect(await ask({ by: 'customer' }, where('Hours', 'most', '2'), where('Customer', 'not', 'Acme'))).toEqual([['Contoso', 'גלים'], ['Without Acme. Only the 2 with the most hours.'], '196:00'])
  expect(await ask({ by: 'customer' }, where('Last', 'most', '2 rows'))).toEqual([['Globex', 'Office'], ['Only the last 2, by Last.'], '97:30'])

  // Of days that are equally long the latest ones are taken, and how many others there are is said. The table keeps its order.
  const days = await look({ by: 'day' }), all = values(days, 'Hours') as number[], top = Math.max(...all), same = values(days, 'Day').filter((_, i) => all[i] === top), long = await look({ by: 'day', where: [where('Hours', 'most', '3')] })
  expect(same.length).toBeGreaterThan(3)
  expect([values(long, 'Day'), long.notes]).toEqual([same.slice(-3), [`Only the 3 with the most hours. ${same.length - 3} more ${same.length === 4 ? 'has' : 'have'} ${clock(top)}, too.`]])
  // What there is anyway leaves nothing out, and a value that is not known is neither the largest nor the smallest.
  expect((await look({ by: 'customer', where: [where('Hours', 'most', '20')] })).notes).toEqual([])
  const both = { ...DEC, versusFrom: NOV.from, versusTo: NOV.to, by: 'customer' } as const, compared = await look(both), known = values(compared, 'Percent').filter(value => value !== null)
  expect(known.length).toBeLessThan(compared.rows.length)
  expect((await look({ ...both, where: [where('Percent', 'least', '50')] })).rows).toHaveLength(known.length)
  expect((await look({ by: 'customer', where: [where('Customer', 'most', '3'), where('Hours', 'most', 'many')] })).notes).toEqual(['Customer has no more and less, so nothing was left out for it.', '"many" is no number of rows, so nothing was left out for Hours.'])
  // Who is not among the largest is not nothing for another table.
  const leader = await look({ ...DEC, by: 'customer', where: [where('Hours', 'most', '1')] }), beside = await look({ ...DEC, by: 'customer', calc: [calc('Top', '[1:Hours]', 'hours')] }, WORLD, null, [leader])
  expect(values(beside, 'Top').filter(value => value === null)).toHaveLength(beside.rows.length - 1)
  // By two dimensions a row is one of them in one of the others.
  expect(values(await look({ by: 'month', split: 'customer', where: [where('Hours', 'most', '1')] }), 'Customer')).toEqual(['Acme'])
})

test('a total of one\'s own is of the rows that a filter left', async () => {
  const all = [calc('All', 'total([Left])', 'hours'), calc('Mean', 'mean([Left])', 'hours'), calc('Most', 'max([Left])', 'hours'), calc('So far', 'running([Left])', 'hours')]
  const goals = await look({ about: 'caps', calc: all, where: [where('Kind', 'is', 'Goal')] }), left = values(goals, 'Left').map(Number), sum = left.reduce((all, one) => all + one, 0)
  expect(left.length).toBeGreaterThan(1)
  expect(['All', 'Mean', 'Most', 'So far'].map(name => values(goals, name).at(-1))).toEqual([sum, sum / left.length, Math.max(...left), sum])
  // The largest ones count as well, and the row before is the one that stands before it.
  const two = await look({ by: 'customer', calc: [calc('Part', '[Hours] / total([Hours]) * 100', 'percent'), calc('More', '[Hours] - before([Hours])', 'hours')], where: [where('Hours', 'most', '2')] })
  expect([whole(two, 'Part'), values(two, 'More')]).toEqual([100, [null, (values(two, 'Hours') as number[])[1] - (values(two, 'Hours') as number[])[0]]])
  // What is only in another table was left out here, so it is not missing.
  const there = [await look({ ...DEC, by: 'customer' })], beside = await look({ ...DEC, by: 'customer', calc: [calc('Twice', '[Hours] + [1:Hours]', 'hours')], where: [where('Customer', 'not', 'Acme')] }, WORLD, null, there)
  expect([whole(beside, 'Twice'), beside.notes]).toEqual([2 * Number(whole(beside)), ['Without Acme.']])

  // A filter on such a column can only come after it. Then the engine is told what the total is of.
  const part = calc('Part', '[Hours] / total([Hours]) * 100', 'percent'), late = await look({ by: 'customer', calc: [part], where: [where('Part', 'min', '20'), where('Customer', 'not', 'Acme')] }), kept = values(late, 'Hours') as number[], rest = Number(whole(await look({ by: 'customer', where: [where('Customer', 'not', 'Acme')] })))
  values(late, 'Part').forEach((part, i) => expect(part).toBeCloseTo((kept[i] / rest) * 100))
  expect([late.notes, late.data!.hints]).toEqual([['Part also counts the rows that were left out after it.', 'Without Acme. Only where Part is 20% or more.'], ['Part also counts the rows that were left out after it.']])
  expect((await look({ by: 'customer', calc: [part], where: [where('Part', 'min', '0')] })).data!.hints).toBeUndefined()
  const none = await look({ ...DEC, by: 'customer', calc: [calc('Twice', '[Hours] + [1:Hours]', 'hours')], where: [where('Customer', 'is', 'Nobody')] }, WORLD, null, there)
  expect([none.rows, none.notes]).toEqual([[], ['None.', 'Only Nobody.']])
})

test('a filter and columns of one\'s own say what a slow and plain way says', async () => {
  let seed = Number(process.env.SEED || 11), late = 0, cut = 0
  const pick = <V>(all: readonly V[]) => { seed = (seed * 1103515245 + 12345) % 2147483648; return all[Math.floor((seed / 2147483648) * all.length)] }, near = (a: Cell | undefined, b: Cell | undefined) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < .001)
  const add = (all: number[]) => all.reduce((sum, one) => sum + one, 0), [there] = [await look({ ...NOV, by: 'customer' })], beside = new Map(there.data!.rows.map(row => [row[0], Number(row[at(there, 'Hours')])]))
  for (let round = 0; round < Number(process.env.ROUNDS ?? 200); round++) {
    const by = pick(['customer', 'customer', 'project', 'day', 'week', 'month', 'weekday', 'work'] as const), q = { by, from: pick(['2026-07-01', '2026-10-01', '2026-12-01']) }, all = await look(q), hours = values(all, 'Hours').map(Number), first = values(all, all.data!.fields[0].name)
    const limit = pick([0, 60, 300, 900, 2400]), least = pick([0, 0, 2]), most = pick([0, 0, 3, 5]), part = pick([0, 0, 10, 30])
    const ofAll = calc('Of all', '[Hours] / total([Hours]) * 100', 'percent'), columns = [ofAll, calc('Mean', 'mean([Hours])', 'hours'), calc('Middle', 'median([Hours])', 'hours'), calc('Top', 'max([Hours])', 'hours'), calc('So far', 'running([Hours])', 'hours'), calc('More', '[Hours] - before([Hours])', 'hours'), ...(by === 'customer' ? [calc('Both', '[Hours] + [1:Hours]', 'hours')] : [])]
    const tests = [...(limit ? [where('Hours', 'min', clock(limit))] : []), ...(least && by !== 'day' ? [where('Days', 'min', String(least))] : []), ...(part ? [where('Of all', 'min', String(part))] : []), ...(most ? [where('Hours', 'most', String(most))] : [])], turned = pick([tests, [...tests].reverse()])
    const table = await look({ ...q, calc: columns, where: turned }, WORLD, null, [there]), label = JSON.stringify([q, turned])

    let left = hours.map((_, i) => i).filter(i => hours[i] >= limit && (by === 'day' || Number(values(all, 'Days')[i]) >= least))
    const ranked = (some: number[]) => { const isLast = ['day', 'week', 'month'].includes(by), best = [...some].sort((a, b) => hours[b] - hours[a] || (isLast ? b - a : a - b)).slice(0, most); return some.filter(i => best.includes(i)) }
    if (most && !part) left = ranked(left)
    const seen = left, sum = add(seen.map(i => hours[i])), sorted = seen.map(i => hours[i]).sort((a, b) => a - b), half = sorted.length / 2
    if (part) left = left.filter(i => Math.round((hours[i] / sum) * 100) >= part)
    if (most && part) left = ranked(left)
    expect(table.data!.rows.map(([name]) => name), label).toEqual(left.map(i => first[i]))
    if (!left.length) continue
    const want: Record<string, (i: number) => Cell> = {
      'Of all': i => (hours[i] / sum) * 100, Mean: () => sum / seen.length, Middle: () => (half % 1 ? sorted[Math.floor(half)] : (sorted[half - 1] + sorted[half]) / 2), Top: () => Math.max(...sorted),
      'So far': i => add(seen.slice(0, seen.indexOf(i) + 1).map(i => hours[i])), More: i => (seen.indexOf(i) ? hours[i] - hours[seen[seen.indexOf(i) - 1]] : null), ...(by === 'customer' ? { Both: i => hours[i] + (beside.get(first[i]) ?? 0) } : {})
    }
    for (const [name, value] of Object.entries(want)) values(table, name).forEach((found, i) => expect(near(found, value(left[i])), `${label} ${name} ${i}: ${found} and not ${value(left[i])}`).toBe(true))
    expect(near(whole(table, 'Of all'), (add(left.map(i => hours[i])) / sum) * 100), `${label} the total`).toBe(true)
    if (by === 'customer' && (limit || left.length < hours.length)) expect(near(whole(table, 'Both'), add(left.map(i => Number(want.Both(i))))), `${label} both`).toBe(true)
    expect(table.notes.some(note => note.endsWith('that were left out after it.')), label).toBe(left.length < seen.length)
    if ((tests.some(({ is }) => is !== 'most') || left.length < hours.length) && left.length > 1) expect(table.total[0], label).toMatch(new RegExp(`^${left.length} `))
    if (left.length < seen.length) late++
    if (left.length < hours.length) cut++
  }
  expect([late > 20, cut > 60], `${late} ${cut}`).toEqual([true, true])
})

test('a table that was filtered says how many rows it has', async () => {
  const first = async (more: Partial<Dig>, ...tests: Where[]) => (await look({ ...more, where: tests })).total[0]
  const days = await look({ by: 'day', where: [where('Customers', 'min', '3')] })
  expect(days.total[0]).toBe(`${days.data!.rows.length} days`)
  expect(await first({ by: 'customer' }, where('Hours', 'max', '14:00'))).toBe('2 customers')
  expect(await first({ by: 'customer' }, where('Hours', 'most', '3'))).toBe('3 customers')
  expect(await first({ by: 'work' }, where('Reports', 'min', '2'))).toMatch(/^\d+ pieces of work$/)
  expect(await first({ by: 'month', split: 'customer' }, where('Hours', 'min', '40:00'))).toBe('3 months')
  const { total: [rows, ...sums] } = await look({ about: 'caps', where: [where('Kind', 'is', 'Goal')] })
  expect([rows, new Set(sums)]).toEqual(['6 rows', new Set([''])])
  expect(await first({ about: 'meetings', by: 'work' }, where('Hours', 'min', '0:30'))).toMatch(/^\d+ titles$/)
  expect(await first({ ...DEC, list: true }, where('Weekday', 'is', 'Thu'))).toMatch(/^\d+ reports$/)
  expect([await first({ by: 'customer' }), await first({ about: 'caps' }), await first({ by: 'customer' }, where('Hours', 'least', '1'))]).toEqual(['Total', undefined, undefined])
})

test('different customers are counted once, also over the days that a filter left', async () => {
  for (const [least, most] of [['1', '1'], ['2', '2'], ['2', '9']]) {
    const days = await look({ by: 'day', calc: [calc('Again', '[Customers]', 'count')], where: [where('Customers', 'min', least), where('Customers', 'max', most)] }), kept = new Set(values(days, 'Day')), different = new Set(own(NO.from, NO.to).filter(({ date }) => kept.has(date)).map(({ customer }) => customer)).size
    expect(kept.size).toBeGreaterThan(1)
    expect([whole(days, 'Customers'), whole(days, 'Again'), days.total[days.head.indexOf('Customers')]]).toEqual([different, different, String(different)])
  }
})

test('an engine reads every field that its question used', async () => {
  const head = async (more: Partial<Dig>) => (await look(more)).head
  const days = await look({ by: 'day', where: [where('Customers', 'min', '3')] })
  expect([days.head, column(days, 'Customers').every(text => Number(text) >= 3)]).toEqual([['Day', 'Hours', 'Share', 'Reports', 'Customers'], true])
  expect(await head({ by: 'day' })).toEqual(['Day', 'Hours', 'Share', 'Reports'])
  expect(await head({ by: 'work', where: [where('Last', 'min', '2026-12-01'), where('Days', 'most', '3')] })).toEqual(['No.', 'Comment', 'Task', 'Project', 'Hours', 'Reports', 'Days', 'Last'])
  expect(await head({ by: 'customer', calc: [calc('A task', '[Hours] / [Tasks]', 'hours'), calc('Half', '[A task] / 2', 'hours')] })).toEqual(['Customer', 'Hours', 'Share', 'Reports', 'Days', 'First', 'Last', 'Tasks', 'A task', 'Half'])
  // Only what is in this table: the tasks of another one are not these.
  // A field that has to be read, and leaves nothing out.
  const all = await look({ about: 'mail' }), read = await look({ about: 'mail', where: [where('Subject', 'has', '')] })
  expect([read.head, read.rows.length, read.total, read.notes]).toEqual([[...all.head, 'Subject'], all.rows.length, [...all.total, ''], all.notes])
  expect((await look({ by: 'customer', calc: [calc('Before', '[1:Tasks]', 'count')] }, WORLD, null, [await look({ ...NOV, by: 'customer' })])).head).toEqual(['Customer', 'Hours', 'Share', 'Reports', 'Days', 'First', 'Last', 'Before'])
  // Which days they are is still said, because a page may leave the column out.
  const list = await look({ ...DEC, list: true, where: [where('Weekday', 'is', 'Thu')] })
  expect([new Set(column(list, 'Weekday')), list.notes.at(-1)]).toEqual([new Set(['Thursday']), 'Only Thursday.'])
})

test('what a filter kept is said the way a person says it', async () => {
  const said = async (more: Partial<Dig>, ...tests: Where[]) => (await look({ ...more, where: tests })).notes.find(note => /^(?:Only|Without)/.test(note)) ?? ''
  for (const [more, field, is, value, words] of [
    // Names, as the table writes them, and what is empty.
    [{ by: 'customer' }, 'Customer', 'not', 'ACME', 'Without Acme.'], [{ by: 'customer' }, 'Customer', 'is', 'Acme', 'Only Acme.'], [{ by: 'project' }, 'Customer', 'is', 'none', 'Only where Customer is empty.'], [{ by: 'project' }, 'Customer', 'not', '-', 'Only where Customer is not empty.'],
    // Amounts.
    [{ by: 'work' }, 'Reports', 'min', '2', 'Only with 2 reports or more.'], [{ by: 'work' }, 'Reports', 'min', '1', 'Only with 1 report or more.'], [{ by: 'work' }, 'Reports', 'max', '3', 'Only with 3 reports or fewer.'], [{ by: 'work' }, 'Reports', 'is', '2 | 3', 'Only with 2 or 3 reports.'], [{ by: 'work' }, 'Reports', 'not', '1', 'Without those with 1 report.'],
    [{ about: 'days', by: 'day' }, 'Missing', 'min', '1:00', 'Only with 1:00 missing or more.'], [{ about: 'days', by: 'week' }, 'Days missing', 'min', '1', 'Only with 1 day missing or more.'], [{ by: 'week' }, 'Per day', 'min', '8', 'Only with 8:00 per day or more.'], [{ about: 'caps' }, 'Percent', 'min', '80', 'Only with 80% or more.'],
    [{ ...DEC, versusFrom: NOV.from, versusTo: NOV.to, by: 'customer' }, '1–17 Dec 2026', 'min', '20', 'Only where 1–17 Dec 2026 is 20:00 or more.'],
    // Days. Those that all stand in the table need no words.
    [{ by: 'day' }, 'Day', 'is', 'Thu 17 Dec | Wed 16 Dec', ''], [{ by: 'day' }, 'Day', 'is', 'Thu 17 Dec | Sat 12 Dec', 'Only Thu 17 Dec and Sat 12 Dec.'], [{ by: 'day' }, 'Day', 'min', '2026-12-10', 'Only from Thu 10 Dec.'], [{ by: 'week' }, 'Week', 'max', '2026-12-06', 'Only until 6–12 Dec.'],
    [{ by: 'weekday' }, 'Weekday', 'not', 'Thu', 'Without Thursday.'], [{ list: true, ...DEC }, 'Weekday', 'is', 'Thu', 'Only Thursday.'], [{ by: 'day' }, 'Day', 'most', '5', 'Only the last 5.'], [{ by: 'day' }, 'Day', 'least', '1', 'Only the first one.'], [{ by: 'customer' }, 'Last', 'max', '2026-12-10', 'Only where Last is Thu 10 Dec or earlier.'],
    // Everything else.
    [{ about: 'mail' }, 'State', 'is', 'open | waiting', 'Only where State is open or waiting.'], [{ about: 'mail' }, 'State', 'not', 'done', 'Only where State is not done.'], [{ by: 'work' }, 'Comment', 'has', 'refund', 'Only with "refund" in Comment.']
  ] as [Partial<Dig>, string, Where['is'], string, string][]) expect(await said(more, where(field, is, value)), `${field} ${is} ${value}`).toBe(words)
  expect(await said({ by: 'day' }, where('Day', 'is', Array.from({ length: 9 }, (_, i) => `2026-08-0${i + 1}`).join(' | ')))).toBe('Only Sat 1 Aug, Sun 2 Aug, Mon 3 Aug, Tue 4 Aug, Wed 5 Aug, Thu 6 Aug and 3 more.')
  expect(await said({ by: 'customer', calc: [calc('Money', '[Hours] * 100', 'number', '₪')] }, where('Money', 'most', '2'))).toBe('Only the 2 with the highest Money.')
})

// ---------- lists ----------
test('a list has the times of its reports and what a calendar needs', async () => {
  const list = await look({ ...DEC, list: true }), all = own(DEC.from, DEC.to)
  expect(list.head).toEqual(['Day', 'Time', 'Project', 'Task', 'Comment', 'Hours'])
  expect(list.total).toEqual([`${all.length} reports`, '', '', '', '', '106:30'])
  expect(list.data!.fields.map(({ name }) => name)).toEqual(['Day', 'Time', 'Project', 'Task', 'Comment', 'Hours', 'Customer', 'From', 'To', 'Week', 'Weekday', 'Month'])
  for (const row of list.data!.rows) { const [day, , , , , minutes, , from, to, week, weekDay, month] = row; expect(Number(to) - Number(from)).toBe(minutes); expect([week, weekDay, month]).toEqual([sunday(String(day)), weekday(String(day)), `${String(day).slice(0, 7)}-01`]) }
  expect(list.data!.hints).toBeUndefined()
  // The times of a day are a request of their own, so a long list has none, unless the question is about them.
  const days: string[] = [], source = world({ day: async date => { days.push(date); return worldOf().day(date) } }), month = { list: true, from: '2026-11-17', to: TODAY }
  const short = await look(month, source), cut = 'and 6 more, earlier: you read the last 40 of 46 rows, a view shows all of them.'
  expect([short.head, short.data!.hints]).toEqual([['Day', 'Project', 'Task', 'Comment', 'Hours'], [cut, 'The times are not here, because these are more than 14 days. With by hour a list has those of the last 31 days.']])
  expect(days).toEqual([])
  const timed = await look({ ...month, by: 'hour' }, source)
  expect(days).toHaveLength(new Set(own(month.from, month.to).map(({ date }) => date)).size)
  expect([timed.title, timed.head[1], timed.notes, timed.data!.rows.length, whole(timed)]).toEqual(['Reports, 17 Nov – 17 Dec 2026', 'Time', [cut], short.data!.rows.length, whole(short)])
  const late = await look({ ...month, where: [where('To', 'min', '19:00')] }, source)
  expect(days).toHaveLength(2 * new Set(own(month.from, month.to).map(({ date }) => date)).size)
  expect(late.data!.rows.length).toBeGreaterThan(0)
  expect(values(late, 'To').every(time => Number(time) >= 19 * 60)).toBe(true)
  expect(late.notes).toEqual(['Only where To is 19:00 or later.'])
  const [, unknown] = (await look({ ...month, from: '2026-10-01', where: [where('To', 'min', '19:00')] }, source)).notes
  expect(unknown).toBe(`The times of ${own('2026-10-01', '2026-11-04').length} reports are not known.`)
  const long = await look({ list: true, from: '2026-07-01' })
  expect(long.data!.rows).toHaveLength(208)
  expect(long.notes[0]).toBe('and 168 more, earlier: you read the last 40 of 208 rows, a view shows all of them.')
  expect(long.head).toEqual(['Day', 'Project', 'Task', 'Comment', 'Hours'])
  expect(long.data!.fields.map(({ name }) => name)).not.toContain('From')
})

test('days have their target, what is missing, why they are free and their place in a calendar', async () => {
  const days = await look({ about: 'days', from: '2026-09-27' }), state = (day: string, table = days) => table.data!.rows.find(row => row[0] === day)?.[at(table, 'State')]
  expect(days.data!.fields.map(({ name }) => name)).toEqual(['Day', 'Target', 'Reported', 'Missing', 'State', 'Week', 'Weekday', 'Month'])
  expect(['2026-10-01', '2026-12-09', '2026-10-28', '2026-10-04', '2026-10-09'].map(day => state(day))).toEqual(['', 'short', 'missing', 'holiday', undefined])
  // Of today nobody knows yet what will be missing.
  const today = await look({ about: 'days', ...DEC, to: '2026-12-31' }, world({ today: '2026-12-15' }))
  expect([today.rows.at(-1), state('2026-12-15', today)]).toEqual([['Tue 15 Dec', '9:00', '5:00', '—', 'later'], 'later'])
  expect(today.notes).toEqual(['Today is not over, so it is not missing.', 'Still to come through Thu 31 Dec: 12 workdays, 108:00.', '18:00 more reported for later days.'])
  expect(values(days, 'Missing').reduce<number>((all, value) => all + Number(value), 0)).toBe(whole(days, 'Missing'))
  const months = await look({ about: 'days', by: 'month' })
  expect(whole(months, 'Reported')).toBe(sum(own(NO.from, NO.to)))
  for (const by of ['week', 'month', 'weekday'] as const) expect(whole(await look({ about: 'days', only: 'missing', by }), 'Missing'), by).toBe(whole(await look({ about: 'days', only: 'missing' }), 'Missing'))
  // A whole day has no customer. The hours have one.
  const hours = await look({ about: 'days', by: 'customer' }), reports = await look({ by: 'customer' })
  expect(hours.data!.rows).toEqual(reports.data!.rows)
  expect((await look({ about: 'days', by: 'day', split: 'customer' })).data!.rows).toEqual((await look({ by: 'day', split: 'customer' })).data!.rows)
  const two = await look({ about: 'days', ...DEC, versusFrom: NOV.from, versusTo: NOV.to })
  expect(two.rows.map(row => row.slice(0, 5))).toEqual([['1–17 Dec 2026', '13', '117:00', '106:30', '12:30'], ['1–30 Nov 2026', '22', '198:00', '197:30', '8:00']])
})

// ---------- what is not known ----------
test('a month that did not load is unknown, is said, and is in no sum', async () => {
  const source = world({ month: async month => { if (month === '2026-11') throw new Error('offline'); return monthOf(month) } }), known = sum(own(NO.from, NO.to)) - sum(own(NOV.from, NOV.to)), said = 'November 2026 did not load and is not counted.'
  for (const split of ['', 'customer', 'task', 'work', 'weekday'] as const) {
    const months = await look({ by: 'month', split }, source), november = months.data!.rows.filter(([month]) => month === '2026-11-01')
    expect(november.length, split).toBeGreaterThan(0)
    for (const row of november) expect(row[at(months, 'Hours')], split).toBe(null)
    expect(months.rows[1].slice(1).every(text => text === '—'), months.rows[1].join()).toBe(true)
    expect(whole(months), split).toBe(known)
    expect(months.notes, split).toContain(said)
  }
  const weeks = await look({ by: 'week' }, source)
  expect(column(weeks, 'Hours')).toEqual(['9:00', '37:00', '45:30', '46:00', '34:00', '—', '—', '—', '—', '26:30', '40:30', '39:30'])
  expect(weeks.notes).toContain('A part of 29 Nov – 5 Dec did not load.')
  // Two times are compared only when both are there in full.
  const two = await look({ ...DEC, by: 'customer', versusFrom: NOV.from, versusTo: NOV.to }, source)
  expect(two.rows[0]).toEqual(['Acme', '43:00', '—', '—', '—'])
  expect(two.total).toEqual(['Total', '106:30', '—', '—', '—'])
  // A formula with an unknown value is unknown, and its sum is about the months that are known.
  const money = await look({ by: 'month', calc: [calc('Money', '[Hours] * 100', 'number'), calc('A day', '[Hours] / [Days]', 'hours')] }, source)
  expect(column(money, 'Money')).toEqual(['17,150', '—', '10,650'])
  expect(money.total.slice(-2)).toEqual([String((known / 60) * 100).replace(/(\d)(\d{3})$/, '$1,$2'), '8:25'])
  for (const more of [{ by: 'customer' }, { list: true }, { by: 'group' }, { about: 'days' }, { about: 'days', by: 'month' }, { about: 'meetings', by: 'month' }, { about: 'meetings', list: true }] as Partial<Dig>[]) expect((await look(more, source, await sortedCustomers())).notes, JSON.stringify(more)).toContain(said)
  expect((await look({ ...NOV, by: 'customer' }, source)).rows).toEqual([])
})

test('matters of a month that did not load are missing, and that is said', async () => {
  // As in the app: the months on the screen are there, and an older one is read for the question.
  const offline = (gone: string[]) => async (month: string) => { if (gone.includes(month)) throw new Error('offline'); return monthOf(month) }, groups = { plan: null, items: [] }
  const source = (gone: string[], ofReports = gone, screen = ['2026-11', '2026-12']): DigSource => {
    const entries = Object.fromEntries(Object.entries(entriesOf()).filter(([month]) => screen.includes(month) && !gone.includes(month))), look = world({ month: offline(gone) })
    return world({ month: offline(ofReports), threads: (from, to) => mattersOf(from, to, look, entries, screen, () => groups) })
  }
  const said = 'October 2026 did not load and is not counted.', lost = source(['2026-10']), all = await look({ about: 'threads' }, source([])), known = own(NOV.from, TODAY), silent = '1:30 more have no comment that says what they are about.'
  expect([whole(all), all.notes.filter(note => /load/.test(note))]).toEqual([sum(own(NO.from, NO.to)) - 180, []])
  const part = await look({ about: 'threads' }, lost), days = await look({ about: 'threads', by: 'day' }, lost)
  expect([whole(part), part.notes]).toEqual([sum(known) - 90, [said, silent]])
  expect([whole(days), days.notes.at(-1)]).toEqual([sum(known), said])
  // Nothing of October is known, and that is not "None."
  const october = { from: '2026-10-01', to: '2026-10-31' }
  for (const by of ['', 'day', 'thread', 'month'] as const) expect((await look({ about: 'threads', by, ...october }, lost)).notes, by).toEqual([said])
  expect((await look({ about: 'threads', customers: ['Acme'], ...october }, lost)).notes).toEqual([said])
  expect((await look({ about: 'threads', customers: ['Northwind'], words: 'nothing of this', from: '2026-10-01', to: NOV.to }, lost)).notes).toEqual(['None.', said])
  // A time without any report is none, and it did load.
  const quiet = world({ month: async month => ({ ...monthOf(month), rows: [] }) })
  expect((await look({ about: 'threads' }, { ...quiet, threads: (from, to) => mattersOf(from, to, quiet, {}, [], () => groups) })).notes).toEqual(['None.'])
  // The reports are there, and only what they belong to is not.
  const apart = await look({ by: 'thread' }, source(['2026-10'], []))
  expect([whole(apart), values(apart, 'Hours').at(-1), apart.notes]).toEqual([sum(own(NO.from, NO.to)), sum(own(october.from, october.to)) + 90, ['The matters of October 2026 did not load.']])
  expect((await look({ by: 'thread', ...DEC }, source(['2026-10'], []))).notes).toEqual([])
  expect((await look({ by: 'thread' }, lost)).notes).toEqual([said])
  // A matter that began later had no hours before, unless a part of that time is not known.
  const more = async (from: string) => { const before = await look({ about: 'threads', from, to: NOV.to }, lost); return [before, await look({ about: 'threads', ...DEC, calc: [MORE] }, lost, null, [before])] }
  const [november, december] = await more(NOV.from), [, unsure] = await more(october.from)
  expect([whole(december, 'More'), december.notes]).toEqual([Number(whole(december)) - Number(whole(november)), [silent, 'More also counts in its total what is only in "Matters, 1–30 Nov 2026": Export to Excel fails for large files with 2:30.']])
  expect([whole(unsure, 'More'), unsure.notes]).toEqual([null, [silent, 'More does not count October 2026: missing in "Matters, 1 Oct – 30 Nov 2026".', 'More has no total: "Matters, 1 Oct – 30 Nov 2026" says nothing about Export fixed, זיכויים, Course for new analysts and 1 more.']])
})

test('names are found as everywhere, and one that fits nothing says so', async () => {
  for (const [name, title] of [['acme', 'Acme'], ['Galim', 'גלים'], ['contosso', 'Contoso']]) expect((await look({ customers: [name], by: 'month' })).title).toBe(`Hours by month for ${title}, 1 Oct – 17 Dec 2026`)
  const none = await look({ customers: ['Initech'], by: 'month' })
  expect([none.rows, none.notes[0]]).toEqual([[], '"Initech" fits no customer.'])
  // Asked by its name, a customer has its part of all hours.
  expect((await look({ customers: ['Acme'] })).rows[0].slice(0, 3)).toEqual(['Acme', '160:30', '34%'])
  // The name that is shown can be the person's own one. The words and the values have the same.
  const shown = await look({ by: 'project' }, world({ shown: name => (name === 'Acme' ? 'Acme Ltd' : name) }))
  expect(values(shown, 'Project')[0]).toBe('Acme Ltd / Web shop')
  expect(new Set(shown.data!.behind![0].map(({ customer }) => customer))).toEqual(new Set(['Acme Ltd']))
})

// ---------- meetings, the team and budgets ----------
test('meetings by every dimension that they have', async () => {
  const all = await look({ about: 'meetings' })
  expect(all.rows.map(row => row.slice(0, 3))).toEqual([['Reported', '23', '28:30'], ['To report', '4', '4:00']])
  for (const by of ['customer', 'project', 'task', 'work', 'kind', 'month', 'week', 'day', 'weekday', 'hour', 'person'] as const) {
    const table = await look({ about: 'meetings', by })
    expect([whole(table, 'Meetings'), whole(table)], by).toEqual([27, 32.5 * 60])
    for (const split of ['customer', 'work', 'month', 'weekday', 'person', 'hour'] as const) expect(whole(await look({ about: 'meetings', by, split })), `${by} and ${split}`).toBe(32.5 * 60)
  }
  // Two people in one meeting are one meeting.
  expect((await look({ about: 'meetings', by: 'person' })).notes).toEqual(['A meeting of several people is in the row of each of them, and once in the sum.'])
  const list = await look({ about: 'meetings', list: true, ...DEC })
  expect(list.data!.fields.map(({ name }) => name)).toEqual(['Day', 'Time', 'Meeting', 'Customer', 'State', 'Hours', 'People', 'From', 'To', 'Week', 'Weekday', 'Month'])
  expect((await look({ about: 'meetings', only: 'toReport' })).total).toEqual(['4 meetings', '', '', '', '4:00', ''])
  expect(whole(await look({ about: 'meetings', only: 'toReport', by: 'customer' }), 'Meetings')).toBe(4)
  expect((await look({ about: 'meetings', by: 'thread' })).notes).toEqual(['Matters are known only for reports, not for meetings.'])
  const two = await look({ about: 'meetings', by: 'customer', ...DEC, versusFrom: NOV.from, versusTo: NOV.to })
  expect(two.data!.total!.slice(1, 4)).toEqual([510, 750, -240])
  expect((await look({ about: 'meetings' }, world({ meetings: () => null }))).notes).toEqual(['The calendar of October 2026, November 2026, December 2026 was never synced.'])
})

test('a list of meetings says who is in them', async () => {
  const many = ['Dana Levi', 'Omer Cohen', 'Levi, Noa', 'A', 'B', 'C', 'D', 'E'], source = having([], [{ ...talk('2026-12-08', 'Acme'), people: many }, { ...talk('2026-12-09', 'Globex'), people: [] }]), time = { about: 'meetings', list: true, from: '2026-12-01', to: TODAY } as const
  const list = await look(time, source)
  expect(column(list, 'People')).toEqual(['Dana Levi, Omer Cohen, Levi, Noa, A, B, C and 2 more', ''])
  // What is not printed is found all the same.
  expect(values(list, 'People')).toEqual([many.join(', '), null])
  expect((await look({ ...time, where: [where('People', 'has', 'E')] }, source)).rows).toHaveLength(1)
  expect((await look({ ...time, where: [where('People', 'is', '-')] }, source)).rows.map(([, , , customer]) => customer)).toEqual(['Globex'])
  expect((await look(time, having([], [{ ...talk('2026-12-08', 'Acme'), people: [] }]))).head).not.toContain('People')
})

test('a meeting that was reported ahead is still to come in every table', async () => {
  const source = having(TEN.map(date => report(date, 'Acme', 7)), [talk('2026-12-08', 'Acme'), talk('2026-12-15', 'Globex'), talk('2026-12-22', 'Acme'), { ...talk('2026-12-23', 'Acme'), reported: false }]), time = { about: 'meetings', from: '2026-12-01', to: '2026-12-31' } as const, said = '2 more are still to come: 2:00.'
  for (const by of ['', 'customer', 'work', 'person', 'kind', 'hour', 'day', 'week', 'month', 'weekday'] as const) for (const split of ['', 'customer', 'week', 'day'] as const) {
    const table = await look({ ...time, by, split }, source), name = `${by} and ${split}`
    expect([whole(table), table.notes.includes(said)], name).toEqual([120, true])
    if (!split) expect(whole(table, 'Meetings'), name).toBe(2)
    for (const row of table.data!.rows) for (const [i, { kind }] of table.data!.fields.entries()) if (kind === 'day') expect(String(row[i]) <= TODAY, `${name} ${row[i]}`).toBe(true)
  }
  expect((await look({ ...time, list: true }, source)).data!.rows).toHaveLength(4)
  expect(whole(await look({ ...time, from: '2026-12-18', by: 'customer' }, source))).toBe(120)
})

test('what the calendar knows of the days to come is found, and that it knows nothing is said', async () => {
  const ask = (more: Partial<Dig>, source = WORLD) => look({ about: 'meetings', from: '2026-12-06', to: '2026-12-31', list: true, ...more }, source)
  // The list goes as far as it was asked for, and so does its title.
  const contoso = await ask({ customers: ['Contoso'] })
  expect([contoso.title, column(contoso, 'Day'), contoso.notes]).toEqual(['Meetings for Contoso, 6–31 Dec 2026', ['Sun 6 Dec', 'Sun 13 Dec', 'Fri 18 Dec'], ['1 of them is still to come: 1:00.']])
  expect(column(await ask({ from: '2026-12-18', to: '2026-12-18' }), 'Meeting')).toEqual(['Sales dashboard, next steps'])
  const globex = await ask({ customers: ['Globex'] })
  expect([globex.title, globex.notes]).toEqual(['Meetings for Globex, 6–31 Dec 2026', ['None after today.']])
  expect((await ask({ customers: ['Globex'], to: TODAY })).notes).toEqual([])
  // What is to be reported is over.
  const open = await ask({ only: 'toReport' })
  expect([open.title, open.notes]).toEqual(['Meetings to report, 6–17 Dec 2026', []])
  // A month without a calendar says so itself, and not that there is nothing.
  expect((await ask({ customers: ['Globex'], to: '2027-01-15' })).notes).toEqual(['The calendar of January 2027 was never synced.'])

  // A sum ends today. How to get the others is for the engine alone.
  const sums = await ask({ list: false, by: 'customer' }), hint = 'What comes after today is not counted here: ask from 2026-12-18 for it.'
  expect([sums.title, sums.notes, sums.data!.hints]).toEqual(['Meetings by customer, 6–17 Dec 2026', expect.arrayContaining([hint, '4 more are still to come: 5:00.']), [hint]])
  const later = await ask({ list: false, by: 'customer', from: '2026-12-18' })
  expect([later.rows.map(([name, count]) => [name, count]), later.notes]).toEqual([[['Orchid', '1'], ['Acme', '1'], ['Contoso', '1'], ['גלים', '1']], []])
})

test('a team by person, by customer and by any two dimensions, with its missing days', async () => {
  const people = await look({ about: 'team' }, TEAM), total = 1781.5 * 60
  expect(people.rows.map(row => [row[0], row[1], row[4]])).toEqual([['Omer Cohen', '513:00', '1'], ['Adi Shaked', '475:30', '1'], ['Dana Levi', '441:00', '6'], ['נועה בר', '352:00', '10']])
  // Days without a report, days with too few hours, and what is missing in both: the same as in the days themselves, for each of them and in the sum.
  const gaps = await look({ about: 'team', ...DEC }, TEAM), due = await look({ about: 'team', ...DEC, by: 'day', split: 'person', only: 'gaps' }, TEAM)
  const [short, none] = [gaps.rows.find(([name]) => name === 'Adi Shaked')!, column(gaps, 'Days missing')]
  expect([gaps.head.slice(3), short.slice(4, 7)]).toEqual([['Days', 'Days missing', 'Days short', 'Missing', 'First', 'Last'], ['0', '5', '12:30']])
  expect(none.some(count => count !== '0')).toBe(true)
  for (const [i, name] of values(gaps, 'Person').entries()) {
    const own = due.data!.rows.filter((_, row) => values(due, 'Person')[row] === name).reduce<number>((all, row) => all + Number(row[at(due, 'Missing')]), 0)
    expect([values(gaps, 'Missing')[i]], String(name)).toEqual([own])
  }
  expect(whole(gaps, 'Missing')).toBe(whole(due, 'Missing'))
  for (const [name, only] of [['Days missing', 'missing'], ['Days short', 'short']] as const) expect(whole(gaps, name), name).toBe(whole(await look({ about: 'team', ...DEC, by: 'person', only }, TEAM), 'Days'))
  expect((await look({ about: 'days', by: 'week', from: '2026-11-29' })).head).toEqual(['Week', 'Workdays', 'Target', 'Reported', 'Missing', 'Days missing', 'Days short'])
  // Hours by days are the day of one person, also for all of them together.
  const daily = await look({ about: 'team', calc: [calc('A day', '[Hours] / [Days]', 'hours')] }, TEAM), days = values(daily, 'Days') as number[], count = days.reduce((all, one) => all + one, 0)
  expect([whole(daily, 'Days'), daily.data!.fields[at(daily, 'Days')].adds]).toEqual([count, undefined])
  expect(whole(daily, 'A day')).toBeCloseTo(total / count)
  // Only the engine has to know which of them is asking.
  expect([daily.notes.at(-1), daily.data!.hints]).toEqual(['Adi Shaked is the person who asks.', ['Adi Shaked is the person who asks.']])
  expect((await look({ about: 'team', people: ['Dana'], by: 'person' }, TEAM)).notes).toEqual([])
  for (const by of ['person', 'customer', 'project', 'task', 'work', 'kind', 'day', 'week', 'month', 'weekday'] as const) {
    expect(whole(await look({ about: 'team', by }, TEAM)), by).toBe(total)
    for (const split of ['person', 'customer', 'week', 'task'] as const) expect(whole(await look({ about: 'team', by, split }, TEAM)), `${by} and ${split}`).toBe(total)
  }
  expect((await look({ about: 'team', by: 'thread' }, TEAM)).notes).toEqual(['Matters are known only for your own reports.'])
  const missing = await look({ about: 'team', only: 'missing', ...DEC }, TEAM)
  expect(missing.head).toEqual(['Person', 'Dates', 'Days', 'Target', 'Reported', 'Missing'])
  expect((await look({ about: 'team', only: 'missing', list: true, ...DEC }, TEAM)).data!.keys!.map(({ of }) => of)).toEqual(['day', 'person'])
  // One person by the name, and somebody without a report is there, too.
  expect((await look({ about: 'team', people: ['Dana'], by: 'customer' }, TEAM)).title).toBe('Team hours by customer for Dana Levi, 1 Oct – 17 Dec 2026')
  expect((await look({ about: 'team', from: '2026-12-10', to: '2026-12-10' }, TEAM)).rows.map(([name]) => name).sort()).toEqual(['Adi Shaked', 'Dana Levi', 'Omer Cohen', 'נועה בר'])
  for (const more of [{ about: 'team' }, { by: 'person' }, { by: 'customer', split: 'person' }] as Partial<Dig>[]) expect((await look(more)).notes).toEqual(['Only a manager sees this.'])
})

test('budgets and goals say what they are, how full they are and where they stand', async () => {
  const caps = await look({ about: 'caps', from: '', to: '' })
  expect(caps.data!.fields.map(({ name, kind }) => `${name} ${kind}`)).toEqual(['Project name', 'Task name', 'Kind name', 'Month month', 'State name', 'Cap hours', 'Used hours', 'Left hours', 'Percent percent', 'Customer name'])
  expect(new Set(values(caps, 'Kind'))).toEqual(new Set(['Project cap', 'Task cap', 'Goal']))
  const move = caps.data!.rows.find(([project]) => project === 'Globex / Cloud move')!, line = caps.rows.find(([project]) => project === 'Globex / Cloud move')!
  expect([move[at(caps, 'State')], move[at(caps, 'Left')], move[at(caps, 'Percent')]]).toEqual(['over', -14 * 60, 107])
  expect(line.slice(-2)).toEqual(['14:00 over', '107%'])
  expect(caps.data!.rows.filter(row => row[at(caps, 'Kind')] === 'Goal').map(row => row[at(caps, 'Month')])).toEqual(['2026-12-01', '2026-12-01'])
  // They are never one sum, and a filter reads them as any other table.
  expect(caps.total).toEqual([])
  expect((await look({ about: 'caps', from: '', to: '', where: [where('Percent', 'min', '80%'), where('Kind', 'is', 'project cap')] })).rows.map(([project]) => project)).toEqual(['Globex / Cloud move', 'Contoso / Reports'])
  const week = await look({ about: 'caps', from: '', to: '', calc: [calc('A week', '[Left] / 2', 'hours')] })
  expect([week.data!.fields.at(-1), whole(week, 'A week')]).toEqual([{ name: 'A week', kind: 'hours', adds: false }, null])
  // Hours that nobody could read are not known.
  const unknown = await look({ about: 'caps', from: '', to: '' }, world({ used: async () => null }))
  expect(unknown.data!.rows.filter(row => row[at(unknown, 'Kind')] === 'Project cap').every(row => row[at(unknown, 'Used')] === null && row[at(unknown, 'State')] === null)).toBe(true)
  expect((await look({ about: 'caps', ...DEC })).head).toContain('1–17 Dec 2026')
})

// ---------- matters, mail and what stands out ----------
test('matters from their first report to the last one, as rows and for drawing', async () => {
  const table = await look({ about: 'threads' }), all = own(NO.from, NO.to), { threads, of } = inOrder(all), { ids, all: lineage } = table.data!.threads!
  expect(table.title).toBe('Matters, 1 Oct – 17 Dec 2026')
  expect(table.head).toEqual(['Matter', 'Customer', 'First', 'Last', 'Days', 'Hours', 'Steps', 'After', 'Comes again'])
  expect(ids).toHaveLength(table.data!.rows.length)
  expect(lineage).toEqual({ threads, of })
  ids.forEach((id, i) => {
    const mine = all.filter((_, k) => threads[of[k]]?.id === id), { name, customer } = threads.find(thread => thread.id === id)!, days = new Set(mine.map(({ date }) => date)).size
    expect(table.data!.rows[i].filter((_, k) => k !== 2 && k !== at(table, 'Since')).slice(0, 7), name).toEqual([name, customer, mine[0].date, mine.at(-1)!.date, days, sum(mine), days])
  })
  expect(table.rows.find(([name]) => name.startsWith('אפיון זיכויים'))!.slice(-2)).toEqual(['אפיון מסך תשלומים', 'no'])
  expect(values(table, 'First')).toEqual([...values(table, 'First')].sort())
  expect(table.notes).toEqual([`${clock(sum(all.filter((_, i) => of[i] < 0)))} more have no comment that says what they are about.`])
  // A word gives the whole matter in which it stands, and a customer only its own.
  const word = await look({ about: 'threads', words: 'זיכויים' })
  expect(whole(word)).toBe(sum(all.filter(({ missionId }) => missionId === 'm-refund')))
  expect(new Set(values(await look({ about: 'threads', customers: ['Contoso'] }), 'Customer'))).toEqual(new Set(['Contoso']))
  // By another dimension it is the hours of the matters.
  const weeks = await look({ about: 'threads', by: 'week' }), reports = await look({ by: 'week', split: 'thread' })
  expect(weeks).toEqual(reports)
})

test('a matter says whose the shown reports of it are, the one with the most hours first', async () => {
  // One issue that is on the tasks of two customers.
  const login = (date: string, customer: string, project: string, hours: number) => report(date, customer, hours, { project, comment: 'Login page' }), names = ['Login page', 'Interviews']
  const some = [login('2026-12-01', 'Acme', 'Web shop', 5), login('2026-12-02', 'Acme', 'Web shop', 4), login('2026-12-03', 'Office', 'Internal', 3), login('2026-12-06', 'Office', 'Internal', 2), report('2026-12-07', 'Globex', 1, { comment: 'Interviews' }), report('2026-12-08', 'Contoso', 1, { comment: '' })]
  const threads = names.map((name, i): WorkThread => ({ id: name, name, customer: ['Acme', 'Globex'][i], project: ['Web shop', 'Support'][i], tasks: [], issueKeys: [], first: '2026-12-01', last: '2026-12-07', days: 0, minutes: 0, steps: [], series: false, after: [] }))
  const source = having(some, [], { threads: async () => ({ rows: some, all: { threads, of: some.map(({ comment }) => names.indexOf(comment!)) } }) })
  const whose = async (more: Partial<Dig>, name = 'Customer') => values(await look({ ...DEC, about: 'threads', ...more }, source), name)
  expect(await whose({})).toEqual(['Acme, Office', 'Globex'])
  expect(await whose({ from: '2026-12-02' })).toEqual(['Office, Acme', 'Globex'])
  expect(await whose({ from: '2026-12-03' })).toEqual(['Office', 'Globex'])
  expect(await whose({ customers: ['Office'] })).toEqual(['Office'])
  expect(await whose({}, 'Project')).toEqual(['Acme / Web shop, Office / Internal', 'Globex / Support'])
  // The same in the hours by matter, alone, beside another time and week by week. What is in no matter is nobody's.
  expect(await whose({ about: 'reports', by: 'thread' })).toEqual(['Acme, Office', 'Globex', null])
  expect(await whose({ about: 'reports', by: 'thread', customers: ['Office'] })).toEqual(['Office'])
  expect(await whose({ about: 'reports', by: 'thread', from: '2026-12-06', versusFrom: '2026-12-02', versusTo: '2026-12-05' })).toEqual(['Office, Acme', 'Globex', null])
  expect(await whose({ about: 'reports', by: 'thread', split: 'week', from: '2026-12-02', to: '2026-12-12' })).toEqual(['Office, Acme', 'Office, Acme', 'Globex', 'Globex', null, null])
  // Each customer has only its own hours.
  expect((await look({ ...DEC, by: 'thread', split: 'customer' }, source)).data!.rows.filter(([name]) => name === 'Login page').map(row => row.slice(1, 4))).toEqual([['Acme', 9 * 60, 64.3], ['Office', 5 * 60, 35.7]].map(([name, minutes]) => [name, expect.anything(), minutes]))
  // Whoever looks for one of the two finds it.
  const kept = async (is: Where['is'], value: string) => values(await look({ ...DEC, about: 'threads', where: [where('Customer', is, value)] }, source), 'Matter')
  expect([await kept('is', 'office'), await kept('is', 'Acme'), await kept('is', 'Acme, Office'), await kept('not', 'Office'), await kept('is', 'Globex | Office')]).toEqual([['Login page'], ['Login page'], ['Login page'], ['Interviews'], ['Login page', 'Interviews']])
  // A name can have a comma of its own.
  const comma = await look({ ...DEC, about: 'threads', where: [where('Customer', 'is', 'contoso, inc.')] }, { ...source, shown: name => (name === 'Office' ? 'Contoso, Inc.' : name) })
  expect(values(comma, 'Customer')).toEqual(['Acme, Contoso, Inc.'])
})

test('a matter that is longer than the question counts only the days that were asked for', async () => {
  // The app reads the months around it, too, so that a matter has its whole story.
  const all = own('2026-07-01', TODAY), whole_ = { rows: all, all: lineage(all) }, wide = world({ threads: async () => whole_ }), week = { from: '2026-12-13', to: TODAY }, mine = own(week.from, week.to)
  const table = await look({ about: 'threads', ...week }, wide), { ids, days } = table.data!.threads!, { threads, of } = whole_.all, silent = sum(all.filter(({ date }, i) => date >= week.from && of[i] < 0))
  expect(whole(table)).toBe(sum(mine) - silent)
  expect(days).toEqual([week.from, week.to])
  expect([...values(table, 'First'), ...values(table, 'Last')].every(date => String(date) >= week.from)).toBe(true)
  // Since when it goes on is said beside it, when that was before.
  expect(values(table, 'Since')).toEqual(ids.map(id => threads.find(thread => thread.id === id)!.first))
  expect(table.head).toContain('Since')
  expect(whole(await look({ about: 'threads', by: 'day', ...week }, wide))).toBe(sum(mine))
  expect(whole(await look({ by: 'thread', ...week }, wide))).toBe(sum(mine))
  expect((await look({ about: 'threads', ...week, customers: ['Umbrella'] }, wide)).notes[0]).toContain('Umbrella')
})

test('matters told day by day, with every hour of the days', async () => {
  const real = world({ threads: async (from, to) => { const some = own(from, to); return { rows: some, all: lineage(some) } } }), daily = (more: Partial<Dig> = {}) => look({ about: 'threads', by: 'day', ...DEC, ...more }, real)
  const table = await daily(), all = own(DEC.from, DEC.to), { threads, ids, lines } = { threads: lineage(all).threads, ...table.data!.threads! }
  expect(table.title).toBe('Matters by day, 1–17 Dec 2026')
  expect(table.head).toEqual(['Day', 'Matter', 'Work', 'Customer', 'Hours'])
  expect(whole(table)).toBe(sum(all))
  expect(values(table, 'Day')).toEqual([...values(table, 'Day')].sort())
  // Each row is a line of the part that the screen draws, and it has its own reports behind it.
  expect(lines!.map(({ date, text, minutes }) => [date, text, minutes])).toEqual(table.data!.rows.map(row => [row[at(table, 'Day')], row[at(table, 'Work')], row[at(table, 'Hours')]]))
  expect(ids.map(id => threads.find(thread => thread.id === id)?.name ?? 'No clear matter')).toEqual(values(table, 'Matter'))
  expect(table.data!.behind!.map(sum)).toEqual(values(table, 'Hours'))
  expect(table.data!.behind!.flat()).toHaveLength(all.length)
  // What is left out of the table is not drawn either.
  const globex = await daily({ customers: ['Globex'] }), long = await daily({ where: [where('Hours', 'min', '6:00')] })
  expect(new Set(globex.data!.threads!.lines!.map(({ customer }) => customer))).toEqual(new Set(['Globex']))
  expect(long.data!.threads!.lines!.map(({ minutes }) => minutes)).toEqual(values(long, 'Hours'))
  expect(long.data!.threads!.ids).toHaveLength(long.data!.rows.length)
  // A day is read by the clock when the times are known.
  const day = '2026-12-09', clocked = world({ threads: async () => { const some = own(day, day).map((row, i) => ({ ...row, from: `1${i}:30`, to: `1${i}:45` })); return { rows: some, all: lineage(some) } } }), one = await look({ about: 'threads', by: 'day', from: day, to: day }, clocked)
  expect(column(one, 'Began')[0]).toBe('10:30')
})

test('mail: open tasks first, and those that are done only for whoever asks', async () => {
  const mail = await look({ about: 'mail' })
  expect(mail.head).toEqual(['To do', 'Who', 'Customer', 'Until', 'State', 'Answered', 'Asked', 'Kind'])
  expect(mail.rows.map(row => [row[1], row[4], row[5]])).toEqual([['Lior Gal', 'open', 'yes'], ['נועה בר', 'open', 'no'], ['Dana Levi', 'open', 'no'], ['Omer Cohen', 'open', 'yes'], ['Maya Stern', 'waiting', 'yes']])
  expect(mail.data!.mail!.map(({ who }) => who)).toEqual(mail.rows.map(row => row[1]))
  expect(mail.notes).toEqual(['The mail since Thu 3 Dec was read on Thu 17 Dec.', 'Besides, 1 task is done or hidden.'])
  const states = async (more: Partial<Dig>) => (await look({ about: 'mail', ...more })).rows.map(row => `${row[1]} ${row[4]}`)
  expect(await states({ only: 'off' })).toEqual(['Accounts done'])
  expect(await states({ words: 'invoice' })).toEqual(['Accounts done'])
  expect(await states({ where: [where('State', 'is', 'done')] })).toEqual(['Accounts done'])
  expect(await states({ where: [where('State', 'not', 'done')] })).toHaveLength(5)
  expect(await states({ only: 'over' })).toEqual(['Lior Gal open'])
  expect(await states({ only: 'missing' })).toEqual(['נועה בר open', 'Dana Levi open'])
  expect(await states({ customers: ['Galim'] })).toEqual(['נועה בר open'])
  expect(await states({ people: ['Dana'] })).toEqual(['Dana Levi open'])
  expect(await states({ where: [where('Until', 'max', '2026-12-17')] })).toEqual(['Lior Gal open', 'נועה בר open'])
  const none = await look({ about: 'mail', customers: ['Orchid', 'Umbrella'] })
  expect(none.notes[0]).toBe('"Umbrella" is in none of these mails.')
})

test('mail: tasks are put into categories like everything else', async () => {
  const mail = await look({ about: 'mail' }), who = (table: Table) => table.data!.rows.map(row => row[at(table, 'Who')])
  expect((await look({ about: 'mail', by: 'group' })).notes[0]).toBe('These tasks are in no categories yet.')
  const sorted = sortBy({ table: 1, name: 'Subject', groups: [{ name: 'Money', rows: [1, 3] }, { name: 'Dates', rows: [2] }] }, [mail]) as Sorted, again = await look({ about: 'mail', by: 'group' }, WORLD, sorted)
  expect([sorted.name, sorted.of]).toEqual(['Subject group', 'mail'])
  expect(again.data!.fields[at(again, 'Subject group')]).toEqual({ name: 'Subject group', kind: 'name', of: 'group' })
  expect(values(again, 'Subject group')).toEqual(['Money', 'Dates', 'Money', 'Not sorted', 'Not sorted'])
  expect(who(await look({ about: 'mail', groups: ['money'] }, WORLD, sorted))).toEqual([who(mail)[0], who(mail)[2]])
  expect(who(await look({ about: 'mail', groups: ['Dates', 'not sorted'] }, WORLD, sorted))).toEqual([1, 3, 4].map(row => who(mail)[row]))
  // Whatever else is asked for has none of them, and says so.
  expect((await look({ by: 'group' }, WORLD, sorted)).notes).toEqual(['The categories are those of tasks from the mail.'])
  expect((await look({ about: 'meetings', by: 'group' }, WORLD, sorted)).notes).toEqual(['The categories are for tasks from the mail, and a meeting has none.'])
})

test('how many different customers, projects and tasks a time has, and that they do not add up', async () => {
  const days = await look({ ...DEC, by: 'day' }), all = own(DEC.from, DEC.to), count = (some: InsightRow[], of: (row: InsightRow) => unknown) => new Set(some.map(of)).size
  days.data!.rows.forEach(row => { const some = all.filter(({ date }) => date === row[0]); expect(['Customers', 'Tasks'].map(name => row[at(days, name)]), String(row[0])).toEqual([count(some, ({ customer }) => customer), count(some, ({ customer, project, task }) => [customer, project, task].join())]) })
  expect(whole(days, 'Customers')).toBe(count(all, ({ customer }) => customer))
  expect([days.data!.fields[at(days, 'Customers')], days.head.includes('Customers')]).toEqual([{ name: 'Customers', kind: 'count', adds: false }, false])
  const most = Math.max(...(values(days, 'Customers') as number[]))
  expect((await look({ ...DEC, by: 'day', where: [where('Customers', 'min', String(most))] })).rows.length).toBe((values(days, 'Customers') as number[]).filter(value => value === most).length)
  // A customer has projects and tasks, and a task has none of them.
  const names = async (by: Dimension, source = WORLD, about: Dig['about'] = 'reports') => (await look({ about, by }, source)).data!.fields.map(({ name }) => name).filter(name => ['Customers', 'Projects', 'Tasks'].includes(name))
  expect([await names('customer'), await names('project'), await names('task'), await names('week'), await names('person', TEAM, 'team')]).toEqual([['Projects', 'Tasks'], ['Tasks'], [], ['Customers', 'Projects', 'Tasks'], ['Customers', 'Projects', 'Tasks']])
})

test('what is not connected, not allowed or not loaded is a table without rows and one note', async () => {
  const bare = worldOf(), notes = async (more: Partial<Dig>, source: DigSource) => { const table = await look(more, source); expect(table.rows).toEqual([]); return table.notes }, no = async () => { throw new Error('offline') }
  expect(await notes({ about: 'mail' }, worldOf({ bare: true }))).toEqual(['No mail is connected here.'])
  expect(await notes({ about: 'mail' }, world({ mail: no }))).toEqual(['The mail did not load.'])
  expect(await notes({ about: 'mail' }, world({ mail: async () => ({ read: '', from: '', threads: 0, left: 0, account: '', tasks: [] }) }))).toEqual(['The mail was not read.'])
  expect(await notes({ about: 'threads' }, bare)).toEqual(['Matters are not known here.'])
  expect(await notes({ by: 'thread' }, bare)).toEqual(['Matters are not known here.'])
  expect(await notes({ about: 'threads' }, world({ threads: async () => null }))).toEqual(['The matters did not load.'])
  expect(await notes({ by: 'week', split: 'thread' }, world({ threads: no }))).toEqual(['The matters did not load.'])
  expect(await notes({ about: 'findings' }, bare)).toEqual(['What stands out is not known here.'])
  expect(await notes({ about: 'findings' }, world({ findings: no }))).toEqual(['What stands out did not load.'])
  expect(await notes({ about: 'findings', ...DEC }, world({ findings: async () => [], month: no }))).toEqual(['December 2026 did not load and is not counted.'])
  expect(await notes({ about: 'findings', ...DEC }, world({ findings: async () => [] }))).toEqual(['None.'])
  // While the month is being read, nothing yet is not nothing.
  expect(await notes({ about: 'findings', ...DEC }, world({ findings: async () => null }))).toEqual(['What stands out is not known yet: the month is still being read.'])
  // Whoever presses one of them asks what stands behind it. The strongest is the first one here, too.
  expect((await look({ about: 'findings' })).data!.asks).toEqual([...FINDINGS].sort((a, b) => b.weight - a.weight).map(({ question }) => question))
  expect((await look({ about: 'findings' })).rows).toEqual([['Wed 9 Dec misses 3:00', '3:00', '—', 'Wed 9 Dec'], ['Acme took 40% of December', '40%', '31%', '']].map(row => row.map(text => (text === '—' ? '' : text))))
})

// ---------- many questions at once ----------
test('mail and matters are read once, and the other tables do not wait for them', async () => {
  const done: string[] = [], calls: string[] = [], open: (() => void)[] = [], slow = <T>(name: string, value: T) => async () => { calls.push(name); await new Promise<void>(resolve => open.push(resolve)); done.push(name); return value }
  const rowsAll = own(NO.from, NO.to), source = world({ mail: slow('mail', (await worldOf().mail!())!), threads: slow('threads', { rows: rowsAll, all: inOrder(rowsAll) }), month: async month => { done.push(month); return monthOf(month) } })
  const asked = dig([{ ...NO, about: 'mail' }, { ...NO, about: 'threads' }, { ...NO, about: 'mail', only: 'off' }, { ...NO, by: 'thread' }, { ...NO, by: 'customer' }, { ...NO, by: 'month' }], source, null)
  await expect.poll(() => open.length).toBe(2)
  await expect.poll(() => done).toEqual(['2026-10', '2026-11', '2026-12'])
  open.forEach(go => go())
  const tables = await asked
  expect(calls.sort()).toEqual(['mail', 'threads'])
  expect(tables.map(({ rows: lines }) => lines.length > 0)).toEqual([true, true, true, true, true, true])
  tables.forEach(sound)
})

test('it never throws, whatever breaks around it', async () => {
  const broken = () => { throw new Error('broken') }, looks: Dig[] = (['reports', 'days', 'meetings', 'team', 'caps', 'threads', 'mail', 'findings'] as const).map(about => ({ ...NO, about }))
  for (const manager of [true, false]) {
    const tables = await dig(looks, { ...worldOf({ manager }), month: broken, day: broken, meetings: broken, used: broken, taskUsed: broken, threads: broken, mail: broken, findings: broken, team: manager ? { people: [], self: '', hours: broken, rows: broken } : null } as unknown as DigSource, null)
    expect(tables).toHaveLength(looks.length)
    for (const { rows: lines, notes } of tables) { expect(lines).toEqual([]); expect(notes.length).toBeGreaterThan(0) }
  }
  // Nonsense in a question is not the end of a look either.
  const odd = await dig([{ ...NO, from: 'x', to: '2026-02-31' }, { ...NO, by: 'nothing' as Dimension }, { ...NO, by: 'customer', where: [where('Hours', 'more' as 'min', '1')] }, { ...NO, by: 'customer', from: TODAY, to: '2026-10-01' }], WORLD, null)
  expect(odd).toHaveLength(4)
  expect(whole(odd[3])).toBe(sum(own(NO.from, NO.to)))
})

// What language models asked for when they played the engine on invented questions.
const ASKED: Partial<Dig>[] = [
  { by: 'week', split: 'customer' }, { by: 'work', split: 'customer' }, { by: 'week', split: 'weekday' }, { by: 'day', split: 'customer' }, { by: 'week', split: 'task', customers: ['Acme', 'Contoso'] }, { list: true, customers: ['Acme'], from: '2026-01-01' },
  { by: 'customer', ...DEC, versusFrom: '2026-11-01', versusTo: '2026-11-17' }, { about: 'days', from: TODAY, to: TODAY }, { about: 'days', from: '2026-12-13', to: '2026-12-19' }, { about: 'days', from: '2026-07-01' }, { about: 'days', only: 'gaps', from: '2026-07-01' }, { about: 'days', by: 'week', only: 'gaps' },
  { about: 'meetings', only: 'toReport', list: true }, { about: 'meetings', ...DEC, versusFrom: NOV.from, versusTo: NOV.to }, { by: 'customer', calc: [calc('Of the year', '[Hours] / 1038 * 100', 'percent')] }, { about: 'mail', list: true }, { about: 'mail', from: '2026-12-13', to: '2026-12-19' },
  { about: 'caps' }, { about: 'caps', from: '', to: '' }, { about: 'caps', customers: ['Globex'], from: '', to: '' }, { about: 'threads', customers: ['Acme'] }, { about: 'threads', by: 'week' }, { about: 'threads', by: 'customer' }, { about: 'threads', list: true }, { about: 'findings' }
]
test('the questions of real models all have an answer', async () => {
  for (const more of ASKED) {
    const table = await look(more)
    expect(table.rows.length, JSON.stringify(more)).toBeGreaterThan(0)
  }
  const team = await look({ about: 'team', by: 'person', only: 'gaps', from: '2026-12-13' }, TEAM)
  expect(team.rows.length).toBeGreaterThan(0)
})
