import { expect, test } from '@playwright/test'
import type { AiCall, Table } from '../../src/ai/contract'
import type { LookSource } from '../../src/ai/look'
import type { Dig, Thought, ThoughtAnswer } from '../../src/botti/page'
import { EXAMPLE, FIELDS, FORM, readThought, RULES, unreadIn } from '../../src/botti/rules'
import { mended, printed, think, tongue, unnamed, wrongPage, type Talking, type Thinking } from '../../src/botti/think'
import { dig, type DigSource } from '../../src/botti/dig'
import { lineage } from '../../src/botti/threads'
import { MAIL, worldOf } from '../ai/botti-world'
import { monthOf, TODAY } from './botti-data'

// From a question to a page: what an engine may answer, what is checked, and what is left when it is wrong. No window and no real engine.

const source: LookSource = {
  today: TODAY, now: Date.parse(`${TODAY}T12:00:00Z`), month: async month => monthOf(month), shown: name => name, routes: [], day: async () => [], meetings: () => null,
  manager: false, team: null, missions: null, used: async () => null, taskUsed: () => undefined, goals: null
}
const table: Table = { title: 'Hours by customer, 1–17 Dec 2026', head: ['Customer', 'Hours', 'Share'], rows: [['Acme', '62:30', '48%'], ['גלים', '20:00', '15%']], total: ['Total', '130:00', '100%'], notes: [] }
const view = { as: 'table' as const, title: '', note: '', width: 'full' as const, table: 1, fields: [], sort: '' as const, top: 0 }

/** Asks with these answers, one after the other, and keeps what the engine was told. */
async function asked(answers: (object | ThoughtAnswer)[], question = 'Where did December go?', { last = null, ...more }: Partial<Thinking> & { last?: Talking | null } = {}) {
  const calls: AiCall[] = [], doing: string[] = []
  const got = await think(question, last, {
    about: 'NOW', source, month: '2026-12', current: () => true, doing: words => doing.push(words), ...more,
    think: async call => {
      calls.push(call)
      const answer = answers[calls.length - 1] ?? { problem: 'busy' }
      return 'problem' in answer || 'thought' in answer ? answer as ThoughtAnswer : { thought: readThought(answer) as Thought }
    }
  })
  return { got, calls, doing }
}
type Got = Awaited<ReturnType<typeof asked>>['got']
const pageOf = (got: Got) => 'said' in got && got.said.kind === 'page' ? got.said.shown : null
const talkOf = (got: Got) => { if (!('talk' in got)) throw new Error('No conversation'); return got.talk }
/** All that the engine read in a call, without the last word about the language. */
const read = (call: AiCall) => call.turns.slice(0, -1).map(({ text }) => text).join('\n')

test('the form allows only what every service takes: all fields required, no empty word to choose, something short at the end of a list', () => {
  const walk = (node: any, path = ''): void => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (node.type === 'object') {
      expect(node.required, path).toEqual(Object.keys(node.properties))
      expect(node.additionalProperties, path).toBe(false)
      for (const [key, item] of Object.entries(node.properties)) walk(item, `${path}.${key}`)
    }
    if (node.type === 'array') walk(node.items, `${path}[]`)
    if (node.enum) expect(node.enum, path).not.toContain('')
  }
  walk(FORM)
  expect(readThought(EXAMPLE)).toEqual({ kind: 'ask', text: 'Which month?', choices: ['November', 'December'] })
})

test('what a service leaves out is empty, and what is no step is none', () => {
  expect(readThought({ kind: 'page', say: ' Yes. ' })).toEqual({ kind: 'page', page: { say: 'Yes.', views: [], next: [] } })
  expect(readThought({ kind: 'look', look: [{ about: 'reports', by: 'week', split: 'none' }] })).toMatchObject({ kind: 'look', doing: '', sort: [], look: [{ by: 'week', split: '', only: '', list: false, calc: [] }] })
  for (const wrong of [null, 'yes', {}, { kind: 'page' }, { kind: 'look' }, { kind: 'ask', text: ' ' }, { kind: 'look', look: [{ about: 'salaries' }] }, { kind: 'page', views: [{ as: 'chart', table: 1 }] }, { kind: 'look', look: [{ about: 'reports', from: 'yesterday' }] }]) expect(readThought(wrong), JSON.stringify(wrong)).toBeNull()
  // A view keeps only what belongs to it.
  expect(readThought({ kind: 'page', views: [{ as: 'chart', table: 2, title: 'December', layers: [{ mark: 'ring', size: 'Hours', color: 'Customer' }], figures: [{ name: 'x' }], text: 'y' }] })).toEqual({
    kind: 'page', page: { say: '', next: [], views: [{ as: 'chart', title: 'December', note: '', width: 'full', table: 2, facet: '', sort: '', top: 0, lines: [], near: [], layers: [{ mark: 'ring', x: '', y: '', x2: '', color: 'Customer', size: 'Hours', label: '', stack: '' }] }] }
  })
})

test('what is too long, empty or written another way is read, and nothing that has to be whole is cut', () => {
  const viewIn = (view: object, more: object = {}) => { const thought = readThought({ kind: 'page', say: 'Yes.', views: [{ as: 'table', table: 1, ...view }], ...more }); return thought?.kind === 'page' ? thought.page : null }
  const long = viewIn({ title: 'word '.repeat(90), note: 'One sentence of it. '.repeat(20) }, { say: 'It is so. '.repeat(3000) })!
  expect(long.views[0].note).toBe('One sentence of it. '.repeat(15).trim())
  expect(long.views[0].title).toBe('word '.repeat(60).trim())
  expect([long.say.length <= 20_000, long.say.endsWith('so.')]).toEqual([true, true])
  // An empty field can be null, a number can be text, and a word can have a capital.
  expect(viewIn({ title: null, near: null, fields: null, sort: null, table: '2', top: -1, tone: 'neutral', width: 'wide' }, { next: null, choices: null, look: null })).toMatchObject({ next: [], views: [{ table: 2, title: '', fields: [], sort: '', top: 0, width: 'full' }] })
  expect(readThought({ kind: 'Look', look: [{ about: 'Reports', by: 'Week', from: '2026-11', to: '2026-11', versusFrom: '2024-02', versusTo: '2024-02' }] })).toMatchObject({ kind: 'look', look: [{ about: 'reports', by: 'week', from: '2026-11-01', to: '2026-11-30', versusFrom: '2024-02-01', versusTo: '2024-02-29' }] })
  expect(readThought({ kind: 'look', look: [{ about: 'reports', by: 'day', where: [{ field: 'Hours', is: 'Most', value: 5 }] }] })).toMatchObject({ look: [{ where: [{ field: 'Hours', is: 'most', value: '5' }] }] })
  const how = `[Hours] ${'+ [Hours] '.repeat(60)}`.trim(), value = Array.from({ length: 40 }, (_, i) => `Customer ${i}`).join(' | ')
  expect(readThought({ kind: 'look', look: [{ about: 'reports', calc: [{ name: 'Much', how }], where: Array(8).fill({ field: 'Customer', is: 'is', value }) }] })).toMatchObject({ look: [{ calc: [{ how }], where: Array(8).fill({ value }) }] })
})

test('an engine hears what cannot be read, and the last answer is what is left of it', () => {
  const page = { kind: 'page', say: 'Yes.', views: [{ as: 'hologram', table: 1 }, { as: 'items', table: 1, name: 'Customer', sort: 'descending' }] }
  expect(readThought(page)).toBeNull()
  expect(unreadIn(page)).toMatch(/^Your last answer was\n\{"kind":"page".*\}\nIt cannot be read\. views\.0\.as: .*\nviews\.1\.sort: .*\nGive it again, whole\.$/)
  expect(readThought(page, true)).toMatchObject({ kind: 'page', page: { say: 'Yes.', views: [{ as: 'items', name: 'Customer', sort: '' }] } })
  expect(unreadIn({ kind: 'look', look: [{ about: 'reports', from: 'yesterday' }] })).toContain('look.0.from: YYYY-MM-DD or empty')
  expect(unreadIn({ kind: 'page' })).toContain('There is nothing in it.')
  expect(unreadIn(undefined)).toContain('not one whole JSON object')
  for (const nothing of [null, {}, { kind: 'page', views: [{ as: 'hologram' }] }, { kind: 'look', look: [{ about: 'salaries' }] }]) expect(readThought(nothing, true), JSON.stringify(nothing)).toBeNull()
})

test('a page is made in one step when the first tables are enough, and after a look when they are not', async () => {
  const one = await asked([{ kind: 'page', say: 'Most of December went to Acme.', views: [view] }])
  expect(one.calls).toHaveLength(1)
  expect(one.calls[0].turns.map(({ from }) => from)).toEqual(['app', 'person', 'app'])
  // The last word is always about the language, and it is not kept.
  expect(one.calls[0].turns.at(-1)!.text).toBe(tongue(['Where did December go?']))
  expect(one.calls[0].turns[0].text).toContain('Hours by customer')
  expect(pageOf(one.got)).toMatchObject({ question: 'Where did December go?', page: { say: 'Most of December went to Acme.', views: [{ as: 'table', table: 1 }] } })

  const two = await asked([{ kind: 'look', doing: 'Reading November', look: [{ about: 'reports', from: '2026-11-01', to: '2026-11-30', by: 'customer' }] }, { kind: 'page', say: 'Here it is.', views: [{ ...view, table: 5 }] }])
  expect(two.doing).toContain('Reading November')
  const last = two.calls[1].turns
  expect(last.map(({ from }) => from)).toEqual(['app', 'person', 'engine', 'app', 'app'])
  expect(last[2].text).toBe('{"kind":"look","doing":"Reading November","look":[{"about":"reports","from":"2026-11-01","to":"2026-11-30","by":"customer"}]}')
  expect(last[3].text).toContain('"table":5')
  expect(pageOf(two.got)?.tables).toHaveLength(5)
})

test('the answer has the language of the question, and two names are no language', () => {
  const hebrew = tongue(['כמה עבדתי?']), other = tongue(['How much did I work?'])
  expect([hebrew, other]).toEqual([expect.stringMatching(/^The question is in Hebrew/), expect.stringMatching(/^The question is not in Hebrew/)])
  expect(tongue(['כמה עבדתי החודש?', 'Acme'])).toBe(hebrew)
  expect(tongue(['How much did I work?', 'only Acme'])).toBe(other)
  expect(tongue(['כמה עבדתי החודש?', 'and what about Acme?'])).toBe(other)
  expect(tongue(['How much did I work for גלים in December?'])).toBe(other)
  expect(tongue(['כמה שעות עבדתי על Data Lake Migration של Contoso?'])).toBe(hebrew)
  expect(tongue(['How much did I work?', 'לפי שבוע'], [table])).toBe(hebrew)
  expect(tongue(['How much did I work?', 'גלים'], [table])).toBe(other)
  expect(tongue(['Acme'])).toBe(other)
})

test('what an engine can sort has the number of each row in front', () => {
  const data = (of: 'customer' | 'week', skipped?: number) => ({ fields: [], rows: [], keys: [{ of, all: ['a', 'b'] }], ...(skipped ? { skipped } : {}) })
  expect(JSON.parse(printed([{ ...table, data: data('customer') }], 3))).toMatchObject({ table: 3, head: ['No.', 'Customer', 'Hours', 'Share'], rows: [['1', 'Acme', '62:30', '48%'], ['2', 'גלים', '20:00', '15%']], total: ['', 'Total', '130:00', '100%'] })
  // Of a long table an engine reads the end, and the numbers are still those of all rows.
  expect(JSON.parse(printed([{ ...table, data: data('customer', 12) }], 1)).rows.map(([number]: string[]) => number)).toEqual(['13', '14'])
  for (const plain of [table, { ...table, data: data('week') }]) expect(JSON.parse(printed([plain], 1))).toMatchObject({ head: table.head, rows: table.rows, total: table.total })
})

test('a row that is named by its number has its name on the page', async () => {
  const figures = [{ name: 'Second', row: '2', field: 'Hours' }, { name: 'First', row: 'Acme', field: 'Hours' }, { name: 'All', row: 'total', field: 'Hours' }]
  const numbers = (at: number) => asked(Array(2).fill({ kind: 'page', say: 'Here.', views: [{ as: 'numbers', table: at, figures }] }))
  const [customers, months] = [pageOf((await numbers(1)).got)!, pageOf((await numbers(2)).got)!], second = customers.tables[0].rows[1][0]
  expect(customers.page.views[0]).toMatchObject({ figures: [{ row: second }, { row: 'Acme' }, { row: 'total' }] })
  // The months have no numbers in front, so "2" is no row of them.
  expect(months.page.views).not.toContainEqual(expect.objectContaining({ figures: expect.arrayContaining([expect.objectContaining({ row: 'November 2026' })]) }))
})

test('the rules name the fields of every table as they are', async () => {
  const world = worldOf({ manager: true }), DEC = { from: '2026-12-01', to: TODAY }, NO = { ...DEC, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', split: '', groups: [], only: '', list: false, calc: [] } as unknown as Dig
  const from = (date: string) => ({ from: date, to: TODAY }), rows = { rows: await Promise.all(['2026-11', '2026-12'].map(month => world.month(month))).then(all => all.flatMap(({ rows }) => rows)) }
  const source: DigSource = { ...world, customerOf: () => 'Acme', threads: async () => ({ ...rows, all: lineage(rows.rows) }), findings: async () => [{ id: 'a', text: 'Acme took 40%', value: 40, before: 31, kind: 'percent', tone: '', weight: 40, question: '', day: '' }] }
  const looks: Record<string, Partial<Dig>[]> = {
    'reports by a name': [{ by: 'customer' }, { by: 'project' }, { by: 'task' }, { by: 'thread' }, { by: 'kind' }], 'reports by day': [{ by: 'day' }], 'reports by week, month or weekday': [{ by: 'week' }, { by: 'month' }, { by: 'weekday' }], 'reports by hour': [{ by: 'hour' }], 'reports by work': [{ by: 'work' }], 'reports as a list': [{ list: true }],
    'with split': [{ by: 'week', split: 'customer' }, { by: 'customer', split: 'kind' }], 'with a second time': [{ by: 'customer', versusFrom: '2026-11-01', versusTo: '2026-11-30' }], days: [{ about: 'days', by: 'day' }, { about: 'days', only: 'over' }, { about: 'days', by: 'week' }, { about: 'days', by: 'weekday', only: 'gaps' }], meetings: [{ about: 'meetings', list: true }, { about: 'meetings', by: 'customer' }],
    team: [{ about: 'team', by: 'person' }, { about: 'team', by: 'customer' }], caps: [{ about: 'caps' }], threads: [{ about: 'threads' }, { about: 'threads', by: 'day' }], mail: [{ about: 'mail' }], findings: [{ about: 'findings' }]
  }
  expect(Object.keys(looks)).toEqual(Object.keys(FIELDS))
  const seen = new Set<string>()
  for (const [of, some] of Object.entries(looks)) {
    const tables = await dig(some.map(more => ({ ...NO, ...from('2026-12-01'), ...more })), source, null), own = new Set(tables.flatMap(({ data }) => data!.fields.map(({ name }) => name)))
    own.forEach(name => seen.add(name))
    // What stands in brackets are values, and every other word with a capital is a field.
    const named = FIELDS[of].replace(/\([^)]*\)/g, '').match(/\b\p{Lu}[\p{L}]*(?: (?:do|day|missing|short|again|report))?/gu) ?? []
    expect(named.filter(name => !own.has(name) && !(of.startsWith('team') && ['Reports', 'Per day'].includes(name))), of).toEqual([])
    // And it names everything that is there, except the names of a time and of what a table is by.
    const whose = ['with split', 'with a second time', 'team'].includes(of) ? ['Week', 'Customer', 'Kind', 'Person', 'Hours', 'Share', 'Days', 'First', 'Last', 'Customers', 'Projects', 'Tasks'] : ['Customers', 'Projects', 'Tasks', 'Week', 'Weekday', 'Month']
    if (!['mail', 'findings'].includes(of)) for (const { data } of tables) { const names = data!.fields.map(({ name }) => name); if (names.includes('Day')) expect(names, of).toEqual(expect.arrayContaining(['Week', 'Weekday', 'Month'])) }
    expect([...own].filter(name => !named.includes(name) && !whose.includes(name) && !/\d|^(?:Weight|Meetings)$/.test(name)), of).toEqual([])
    expect(RULES).toContain(`  ${of}: ${FIELDS[of]}.`)
  }
  for (const name of ['Customers', 'Projects', 'Tasks']) expect(seen.has(name)).toBe(true)
  // What they say about a filter is what it does.
  const ask = async (more: Partial<Dig>) => (await dig([{ ...NO, ...more }], source, null))[0], mail = await ask({ about: 'mail', where: [{ field: 'Subject', is: 'has', value: '' }] }), days = await ask({ about: 'days' })
  expect([mail.head.includes('Subject'), mail.rows.length]).toEqual([true, (await ask({ about: 'mail' })).rows.length])
  expect([days.data!.fields[0].name, days.rows.length > 10]).toEqual(['Day', true])
  // The values of a state that a filter can name.
  const values = async (more: Partial<Dig>, name: string) => { const [{ data }] = await dig([{ ...NO, ...more }], source, null), at = data!.fields.findIndex(field => field.name === name); return [...new Set(data!.rows.map(row => row[at]).filter(Boolean))] }
  const said = (of: string, name: string) => new RegExp(`${name} \\(([^)]*)\\)`).exec(FIELDS[of])![1].split(/, | or /)
  for (const [of, name, more] of [['days', 'State', { about: 'days', by: 'day', from: '2026-09-01' }], ['meetings', 'State', { about: 'meetings', list: true, from: '2026-11-01', to: '2026-12-31' }], ['caps', 'Kind', { about: 'caps' }], ['mail', 'Kind', { about: 'mail' }]] as const) {
    const found = await values(more as Partial<Dig>, name)
    expect(found.length, `${of} ${name}`).toBeGreaterThan(0)
    expect(found.filter(value => !said(of, name).includes(String(value))), `${of} ${name}`).toEqual([])
  }
})

test('a number that stands in no table never reaches the person', async () => {
  const wrong = { kind: 'page', say: 'Most of December went to Acme. That is 99:15 more than ever.', views: [view] }
  const again = await asked([wrong, { kind: 'page', say: 'Most of December went to Acme.', views: [view] }])
  expect(again.calls[1].turns.at(-2)).toMatchObject({ from: 'app', text: expect.stringContaining('"99:15"') })
  expect(pageOf(again.got)?.page.say).toBe('Most of December went to Acme.')
  // The second time the sentence is left out, and the rest stands.
  expect(pageOf((await asked([wrong, wrong])).got)?.page).toMatchObject({ say: 'Most of December went to Acme.', views: [{ table: 1 }] })
})

test('views, titles and lines are checked like the sentence', () => {
  const page = (views: object[]) => ({ say: 'Acme has 62:30, which is 48%.', next: ['And 2025?'], views: views as never })
  expect(wrongPage(page([view]), [table], [])).toBe('')
  expect(wrongPage(page([{ ...view, table: 7 }]), [table], [])).toContain('View 1: There is no table 7.')
  expect(wrongPage(page([{ ...view, title: 'The 71% of Acme' }]), [table], [])).toContain('"71%"')
  const chart = { as: 'chart', title: '', note: '', width: 'full', table: 1, layers: [{ mark: 'bar', x: 'Hours', y: 'Customer', x2: '', color: '', size: '', label: '', stack: '' }], facet: '', sort: '', top: 0, near: [], lines: [{ at: '9:00', text: 'A day' }, { at: 'mean', text: 'Usual' }] }
  expect(wrongPage(page([chart]), [table], [])).toContain('"9:00"')
  expect(wrongPage(page([chart]), [table], ['against 9:00 a day'])).toBe('')
  expect(mended(page([chart]), [table], [])).toMatchObject({ say: 'Acme has 62:30, which is 48%.', views: [{ lines: [{ at: 'mean', text: 'Usual' }] }] })
})

test('an engine that only looks, asks back, hands on or fails', async () => {
  const look = { kind: 'look', look: [{ about: 'reports', by: 'customer' }] }
  const only = await asked(Array(9).fill(look))
  expect(only.calls).toHaveLength(6)
  expect(only.calls[5].turns.at(-2)?.text).toContain('This was the last look.')
  expect(pageOf(only.got)?.page.views.length).toBeGreaterThan(0)
  expect((await asked([{ kind: 'ask', text: 'Which one?', choices: ['A', 'B'] }])).got).toMatchObject({ said: { kind: 'ask', question: 'Which one?', choices: ['A', 'B'] } })
  expect((await asked([{ kind: 'log' }], 'Acme 3 hours')).got).toMatchObject({ said: { kind: 'log', text: 'Acme 3 hours' } })
  expect((await asked([{ problem: 'limit' }])).got).toEqual({ problem: 'limit' })
})

// ---------- what an engine makes up ----------
const DECEMBER = { about: 'reports', from: '2026-12-01', to: TODAY, by: 'customer' }
const income = (how: string, name = 'Income') => ({ kind: 'look', look: [{ ...DECEMBER, calc: [{ name, how, unit: '₪', as: 'number' }] }] })

test('a number in a formula comes from the person or from a table, or the formula is left out', async () => {
  const done = { kind: 'page', say: 'Here.', views: [] }
  const fields = async (question: string, how: string, name?: string) => { const { calls } = await asked([income(how, name), done], question); return [Object.keys(JSON.parse(read(calls[1]).split('\n').at(-1)!).fields).includes(name ?? 'Income'), /is left out, because nobody named (.*?)\. When/.exec(read(calls[1]))?.[1] ?? ''] }
  expect(await fields('How much did I make in December?', '[Hours] * 250')).toEqual([false, '250'])
  expect(await fields('How much did I make at 250 an hour?', '[Hours] * 250')).toEqual([true, ''])
  expect(await fields('כמה הרווחתי החודש? 250 שקל לשעה', '[Hours] * 250 * 1.18')).toEqual([false, '1.18'])
  expect(await fields('כמה הרווחתי החודש? 250 שקל לשעה ועוד 18% מע"מ', '[Hours] * 250 * 1.18')).toEqual([true, ''])
  expect(await fields('How many days is that?', '[Hours] / 24 * 100')).toEqual([true, ''])
  // The name of a column is read by the person, too.
  expect(await fields('How are we doing?', '[Hours] / 2', 'Half of 71%')).toEqual([false, '71%'])
  expect(await fields('How are we doing?', '[Hours] / 2', 'Mean of 6 months')).toEqual([true, ''])
  expect(unnamed('[Hours of 40] + 3 * 60 - 1:30', [table], [])).toEqual(['1:30'])
})

test('a category cannot carry a number that nobody knows', async () => {
  const sorting = (name: string) => ({ kind: 'look', sort: [{ table: 1, name: 'Size', groups: [{ name, rows: [1] }, { name: 'The rest', rows: [2] }] }], look: [{ ...DECEMBER, by: 'group' }] })
  const { calls } = await asked([sorting('Building, 71%'), sorting('Building'), { kind: 'page', say: 'Here.', views: [] }])
  expect(read(calls[1])).toContain('"Size" is not used, because nobody named 71%.')
  expect(read(calls[2]).split('\n').at(-1)).toContain('"Building"')
  expect(read(calls[2])).not.toContain('["Building, 71%"')
})

test('a question of the engine tells nothing that no table has, also beside a choice', async () => {
  const wrong = { kind: 'ask', text: 'You reported 412:30 hours for Acme. Do you mean the web shop, with its 99:15, or everything?', choices: ['Web shop', 'Everything, 412:30', 'Only Acme (71%)', '8 hours a day', 'From 9:00 to 17:00'] }
  const again = await asked([wrong, { kind: 'ask', text: 'Do you mean the web shop or everything?', choices: ['Web shop', 'Everything'] }])
  expect(again.calls[1].turns.at(-2)).toMatchObject({ from: 'app', text: 'Not in the tables: "412:30 hours". Ask again without them.' })
  expect(again.got).toMatchObject({ said: { kind: 'ask', question: 'Do you mean the web shop or everything?', choices: ['Web shop', 'Everything'] } })
  // The second time what is told goes, and the question stands. A choice is what the person would say, so it can name any number, but not beside its name.
  expect((await asked([wrong, wrong])).got).toMatchObject({ said: { kind: 'ask', question: 'Do you mean the web shop, with its 99:15, or everything?', choices: ['Web shop', 'Everything', 'Only Acme', '8 hours a day', 'From 9:00 to 17:00'] } })
  const told = { kind: 'ask', text: 'You reported 412:30 hours for Acme.', choices: ['Yes'] }
  expect((await asked([told, told])).got).toEqual({ problem: 'form' })
})

test('the name of a figure loses what no table has', () => {
  const page = (figures: object[]) => ({ say: 'Acme leads.', next: [], views: [{ as: 'numbers', title: '', note: '', width: 'full', table: 1, figures }] as never })
  const made = mended(page([{ name: 'Acme, 71% of the goal', row: 'Acme', field: 'Hours', of: '' }, { name: 'All 160:00', row: 'total', field: 'Hours', of: '' }, { name: 'Share of Acme', row: 'Acme', field: 'Share', of: '' }]), [{ ...table, data: { fields: [{ name: 'Customer', kind: 'name' }, { name: 'Hours', kind: 'hours' }, { name: 'Share', kind: 'percent' }], rows: [['Acme', 3750, 48], ['גלים', 1200, 15]], total: ['', 7800, 100] } }], [])
  expect(made.views).toMatchObject([{ figures: [{ name: 'Acme' }, { name: 'Hours' }, { name: 'Share of Acme' }] }])
})

test('when nothing of an answer is left, only a table that was looked up for the question takes its place', async () => {
  const wrong = { kind: 'page', say: 'You need 9:47 hours a day.', views: [] }
  // The tables from the beginning are about something else.
  expect((await asked([wrong, wrong])).got).toEqual({ problem: 'form' })
  const { got } = await asked([{ kind: 'look', look: [{ about: 'reports', from: '2026-11-01', to: '2026-11-30', by: 'customer' }] }, wrong, wrong])
  expect(got).toMatchObject({ said: { kind: 'page', poor: true, shown: { page: { views: [{ table: 5 }] } } } })
  expect(pageOf(got)!.page.say).not.toContain('9:47')
  // A page that is right is no poor one.
  expect((await asked([{ kind: 'page', say: 'Yes.' }])).got).not.toMatchObject({ said: { poor: true } })
})

test('the app says what is read when the engine does not', async () => {
  const words = async (step: object) => (await asked([{ kind: 'look', ...step }, { kind: 'page', say: 'Yes.' }], 'What is new?', { source: { ...worldOf({ manager: true }), findings: async () => [] } })).doing
  for (const [about, text] of [['meetings', 'Reading the calendar…'], ['mail', 'Reading the tasks from the mail…'], ['caps', 'Reading the hour budgets…'], ['team', 'Reading the team…'], ['findings', 'Looking for what stands out…']]) expect(await words({ look: [{ about }] }), about).toEqual([text])
  expect(await words({ look: [{ about: 'mail' }, { about: 'reports', from: '2026-11-01', to: '2026-11-30' }] })).toEqual(['Reading November…'])
  expect(await words({ sort: [{ table: 1, name: 'Size', groups: [{ name: 'All', rows: [1] }] }] })).toEqual(['Sorting…'])
})

// ---------- a conversation after something has changed ----------
/** The same months, with more hours for Acme in one of them. */
const later = (month: string, hours: number): DigSource => ({ ...source, month: async at => {
  const data = monthOf(at)
  return at === month ? { ...data, rows: [...data.rows, { ...data.rows.find(({ customer }) => customer === 'Acme')!, date: `${month}-15`, minutes: hours * 60 }] } : data
} })
const NOVEMBER = { kind: 'look', look: [{ about: 'reports', from: '2026-11-01', to: '2026-11-30', by: 'customer' }] }
const totals = (text: string, title: string) => text.split('\n').flatMap(row => row.startsWith('{"table":') && row.includes(title) ? [JSON.parse(row).total.at(row.includes('"No."') ? 2 : 1) as string] : [])

test('after a change nobody finds an old number: old tables are gone, and the first ones are made again in their places', async () => {
  const before = await asked([NOVEMBER, { kind: 'page', say: 'Here.', views: [{ ...view, table: 5 }] }]), last = talkOf(before.got)
  const [december] = totals(read(before.calls[0]), 'Hours by customer, 1–17 Dec'), [november] = totals(read(before.calls[1]), 'Hours by customer, 1–30 Nov')
  expect([december, november]).toEqual([expect.stringMatching(/^\d+:\d\d$/), expect.stringMatching(/^\d+:\d\d$/)])
  const old = { kind: 'page', say: `November had ${november}.`, views: [{ ...view, table: 5 }] }
  const after = await asked([old, NOVEMBER, { kind: 'page', say: 'Now.', views: [{ ...view, table: 6 }] }], 'And now?', { last, changed: 'all', source: later('2026-11', 9) })
  const first = read(after.calls[0])
  expect(first).toContain('The data has changed since this conversation began.')
  expect(first).toContain('These tables are gone.')
  expect(first).not.toContain(november)
  // December has not changed, and stands there once.
  expect(totals(first, 'Hours by customer, 1–17 Dec')).toEqual([december])
  expect(after.calls[1].turns.at(-2)!.text).toMatch(/^View 1: Table 5 is gone, because the data has changed\. Look it up again\.\nNot in the tables: /)
  // The next table goes on with the numbers, and has the hours of now.
  const [now] = totals(read(after.calls[2]), 'Hours by customer, 1–30 Nov'), minutes = (text: string) => { const [hours, rest] = text.split(':').map(Number); return hours * 60 + rest }
  expect(minutes(now) - minutes(november)).toBe(540)
  expect(read(after.calls[2])).toContain('{"table":6,')
  expect(pageOf(after.got)!.tables[5].total).toContain(now)
  // Without a change the conversation goes on as it is.
  expect(read((await asked([{ kind: 'page', say: 'Yes.' }], 'And now?', { last })).calls[0])).toContain(november)
})

test('when only the mail has changed, only its tables are gone', async () => {
  const world = worldOf(), first = await asked([NOVEMBER, { kind: 'look', look: [{ about: 'mail' }] }, { kind: 'page', say: 'Here.', views: [{ ...view, table: 6 }] }], 'What do people want?', { source: world }), last = talkOf(first.got)
  const { todo } = MAIL.tasks[0], done = { ...world, mail: async () => ({ ...MAIL, tasks: [] }) }
  expect(read(first.calls[2])).toContain(todo)
  const after = read((await asked([{ kind: 'page', say: 'Yes.' }], 'And now?', { last, changed: 'mail', source: done })).calls[0])
  expect(after).not.toContain(todo)
  expect(after).toContain('The tasks of the mail have changed.')
  expect(totals(after, 'Hours by customer, 1–30 Nov')).toHaveLength(1)
  expect(after).not.toContain('The data has changed')
  // A conversation without the mail hears nothing about it.
  const other = talkOf((await asked([NOVEMBER, { kind: 'page', say: 'Here.' }], 'And November?', { source: world })).got)
  expect(read((await asked([{ kind: 'page', say: 'Yes.' }], 'And now?', { last: other, changed: 'mail', source: done })).calls[0])).not.toContain('changed')
})
