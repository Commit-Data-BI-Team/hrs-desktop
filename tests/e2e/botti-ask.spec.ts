import { expect, test } from '@playwright/test'
import { ROUTES, TODAY, worldOf } from '../ai/botti-world'
import type { AiCall } from '../../src/ai/contract'
import { createAsk, type AskSource } from '../../src/botti/ask'
import { findings } from '../../src/botti/findings'
import type { Shown, ThoughtAnswer } from '../../src/botti/page'
import { readThought } from '../../src/botti/rules'
import { aliasedRoutes, ownNames } from '../../src/smartCustomerAliases'
import { suggestDraft } from '../../src/smartLog'
import { entriesOf } from './botti-data'

// The questions on the screen of Botti, without the screen: what goes to an engine, which page stands in front, and what the app does
// by itself. No window and no real engine.

/** One step of an engine, as short as it writes it. */
const gives = (step: object): ThoughtAnswer => ({ thought: readThought(step)! })
const says = (say: string) => gives({ kind: 'page', say })
const NOVEMBER = { kind: 'look', look: [{ about: 'reports', from: '2026-11-01', to: '2026-11-30', by: 'week' }] }
const CHANGED = 'The data has changed since this conversation began.', MAIL_CHANGED = 'The tasks of the mail have changed.'

type Given = ThoughtAnswer | Promise<ThoughtAnswer> | Error
/** The page with an engine that answers what the test says. */
function screen(...answers: Given[]) {
  const told: AiCall[] = [], page = Object.assign(new EventTarget(), { hidden: false })
  let stops = 0
  const think = async (call: AiCall) => {
    told.push(call)
    const answer = answers.shift() ?? { problem: 'busy' as const }
    if (answer instanceof Error) throw answer
    return answer
  }
  Object.assign(globalThis, { window: { hrs: { ai: { think, stop: async () => { stops++ } } } }, document: page })
  return {
    told, stops: () => stops, sleep: (hidden: boolean) => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')) },
    /** All that the engine reads in one call, without the last word about the language. */
    read: (call: number) => told[call].turns.slice(0, -1).map(({ text }) => text).join('\n'),
    source: ({ engine = 'claude', ...more }: Partial<AskSource> = {}): AskSource => ({
      engine, routes: ROUTES, look: () => worldOf(), month: '2026-12', customers: ['Contoso', 'Acme'], seen: () => ({}), ...more
    })
  }
}
const questions = (store: ReturnType<typeof createAsk>) => [store.get().shown?.question ?? null, ...store.get().before.map(({ question }) => question)]

// The tests after these have no page.
test.afterEach(() => { for (const name of ['window', 'document']) Reflect.deleteProperty(globalThis, name) })

test('a question goes to the engine with the facts and the first tables, and becomes a page of the tables of the app', async () => {
  const { told, read, source } = screen(gives({ ...NOVEMBER, doing: 'Counting the weeks' }), gives({ kind: 'page', say: 'Here it is.', views: [{ as: 'table', table: 5 }], next: ['And October?'] })), store = createAsk()
  store.write('How was November, week by week?')
  await store.ask(store.get().text, source())
  expect(store.get()).toMatchObject({ busy: false, steps: [], text: '', without: '', report: '', ask: null, before: [], shown: { question: 'How was November, week by week?', page: { say: 'Here it is.', next: ['And October?'] } } })
  expect(store.get().shown!.tables).toHaveLength(5)
  expect(store.get().shown!.tables[4].rows.length).toBeGreaterThan(3)
  expect(told).toHaveLength(2)
  expect(told[0].facts).toMatch(/Today is Thu 17 Dec 2026 \(2026-12-17\), \d\d:\d[05]\. The person looks at 2026-12\./)
  expect(told[0].facts).toMatch(/Most hours first\.\nContoso: Reports\nAcme: Web shop\n/)
  expect(told[1].facts).toBe(told[0].facts)
  expect(read(0)).toContain('"table":1')
  expect(read(0).endsWith('How was November, week by week?')).toBe(true)
  expect(read(1)).toContain('"table":5')
})

/** Every list of steps that the person saw, one after the other. */
const watch = (store: ReturnType<typeof createAsk>) => {
  const seen: string[][] = []
  store.subscribe(() => { const { steps } = store.get(); if (steps !== seen[seen.length - 1]) seen.push(steps) })
  return seen
}
test('the steps of a question grow, and the first one takes the place of the reading', async () => {
  const { source } = screen(gives({ ...NOVEMBER, doing: 'Reading November' }), gives({ ...NOVEMBER, doing: 'Reading November' }), gives({ ...NOVEMBER, doing: 'Sorting it by kind of work' }), gives(NOVEMBER), says('Done.')), store = createAsk(), seen = watch(store)
  await store.ask('What did I do in November?', source())
  expect(store.get().shown!.page.say).toBe('Done.')
  // Without words of the engine the app says what it reads.
  expect(seen).toEqual([['Claude is reading…'], ['Reading November'], ['Reading November', 'Sorting it by kind of work'], ['Reading November', 'Sorting it by kind of work', 'Reading November…'], []])
  // The engine is busy, and the app looks itself. Without an engine nobody reads before that.
  for (const engine of ['claude', null] as const) {
    seen.length = 0
    await store.ask('Hours by customer in December', source({ engine }))
    expect(seen).toEqual([engine ? ['Claude is reading…'] : [], ['Reading December…'], []])
  }
})

test('the next question is about the page that stands in front', async () => {
  const { read, source } = screen(says('One.'), says('Two.'), says('Three.'), says('Four.')), store = createAsk()
  await store.ask('First?', source())
  await store.ask('Second?', source())
  expect(questions(store)).toEqual(['Second?', 'First?'])
  expect(read(1)).toContain('First?')
  store.reopen(store.get().before[0])
  expect(questions(store)).toEqual(['First?', 'Second?'])
  await store.ask('Third?', source())
  expect([read(2).includes('First?'), read(2).includes('Second?')]).toEqual([true, false])
  expect(questions(store)).toEqual(['Third?', 'First?', 'Second?'])
  // The same question again takes the place of its old page.
  await store.ask('First?', source())
  expect(questions(store)).toEqual(['First?', 'Third?', 'Second?'])
  expect(store.get().shown!.page.say).toBe('Four.')
  // A closed page ends the conversation, and can be opened again.
  store.close()
  expect(store.get()).toMatchObject({ shown: null, talk: null })
  expect(questions(store)).toEqual([null, 'First?', 'Third?', 'Second?'])
  store.reopen(store.get().before[0])
  expect(store.get().talk!.turns.at(-1)!.text).toContain('Four.')
  store.forget()
  expect(store.get()).toMatchObject({ shown: null, before: [], talk: null, text: '' })
})
test('eight earlier pages are kept', async () => {
  const all = Array.from({ length: 12 }, (_, i) => `Question ${i}?`), { source } = screen(...all.map(() => says('Yes.'))), store = createAsk()
  for (const question of all) await store.ask(question, source())
  expect(questions(store)).toEqual(all.reverse().slice(0, 9))
})

/** What the app has: the months as they were read, how often something was saved, and the tasks of the mail. */
const has = (more: object = {}) => ({ '2026-11': [{ date: '2026-11-03', minutes: 60 }], '2026-12': [{ date: '2026-12-16', minutes: 180 }], saves: 0, mail: [{ id: 'a', mark: null }], ...more })
test('whatever changed since the last question makes its tables new, wherever it changed', async () => {
  const { read, source } = screen(...Array.from({ length: 12 }, () => says('Yes.'))), store = createAsk()
  let at = -1
  /** Whether the first tables were made for this question, and what the engine was told. */
  const told = async (text: string, now: object, more: Partial<AskSource> = {}) => {
    let made = false
    at += 1
    await store.ask(text, source({ look: () => { const world = worldOf(); return { ...world, month: async month => { made = true; return world.month(month) } } }, ...more, seen: () => now as never }))
    return [made, read(at).split(CHANGED).length - 1, read(at).split(MAIL_CHANGED).length - 1]
  }
  expect(await told('How many hours do I have?', has())).toEqual([true, 0, 0])
  // The same months, read again, and another month in the header.
  expect(await told('And last week?', has())).toEqual([false, 0, 0])
  expect(await told('And before?', has(), { month: '2026-11' })).toEqual([false, 0, 0])
  // A save in a month that nobody looks at. The engine hears of it, and of the next one, only once.
  const november = (minutes: number) => ({ '2026-11': [{ date: '2026-11-03', minutes }] })
  expect(await told('And now?', has({ ...november(600), saves: 1 }))).toEqual([true, 1, 0])
  expect(await told('And today?', has({ ...november(600), saves: 1 }))).toEqual([false, 1, 0])
  // A month that is just being read again says nothing, and what it was before is not forgotten.
  expect(await told('And in November?', has({ '2026-11': undefined, saves: 1 }))).toEqual([false, 1, 0])
  expect(await told('And there?', has({ ...november(600), saves: 1 }))).toEqual([false, 1, 0])
  expect(await told('And then?', has({ '2026-11': undefined, saves: 1 }))).toEqual([false, 1, 0])
  expect(await told('And so?', has({ ...november(660), saves: 1 }))).toEqual([true, 1, 0])
  // The words of the conversation stay.
  expect(read(at)).toContain('How many hours do I have?')
})
test('an earlier page is held against its own time, and one from before a change says so', async () => {
  const { read, source } = screen(...Array.from({ length: 6 }, () => says('Yes.'))), store = createAsk(), ask = (text: string, now: object) => store.ask(text, source({ seen: () => now as never }))
  expect(store.isOld(has())).toBe(false)
  await ask('First?', has())
  expect([store.isOld(has()), store.isOld(has({ saves: 1 })), store.isOld(has({ '2026-12': undefined })), store.isOld(has({ mail: [] }))]).toEqual([false, true, false, false])
  await ask('Second?', has({ saves: 1 }))
  expect([store.isOld(has({ saves: 1 })), store.isOld(has({ saves: 2 }))]).toEqual([false, true])
  store.reopen(store.get().before[0])
  expect([store.get().shown!.question, store.isOld(has({ saves: 1 }))]).toEqual(['First?', true])
  await ask('Third?', has({ saves: 1 }))
  expect(read(2)).toContain(CHANGED)
  expect(store.isOld(has({ saves: 1 }))).toBe(false)
  store.close()
  expect(store.isOld(has({ saves: 5 }))).toBe(false)
  // What is saved while an engine thinks is newer than its tables.
  let saves = 1
  const slow = source({ seen: () => has({ saves }) as never, look: () => { saves = 2; return worldOf() } })
  await store.ask('Fourth?', { ...slow, look: () => { const world = worldOf(); return { ...world, month: async month => { saves = 2; return world.month(month) } } } })
  expect(store.isOld(has({ saves: 2 }))).toBe(true)
})
test('new mail that a question has read itself is no change, and ticked tasks make only its tables new', async () => {
  const mail = (of: string) => [{ id: of, mark: null }], look = { kind: 'look', look: [{ about: 'mail' }] }
  const { told, read, source } = screen(gives(look), says('Three.'), says('Three.'), says('Two.')), store = createAsk()
  let tasks = mail('a')
  const ask = (text: string) => store.ask(text, source({ seen: () => has({ mail: tasks }) as never, look: () => ({ ...worldOf(), mail: async () => { tasks = mail('b'); return worldOf().mail!() } }) }))
  await ask('What do people want?')
  await ask('And who waits?')
  expect(read(2)).not.toContain(MAIL_CHANGED)
  tasks = mail('c')
  expect(store.isOld(has({ mail: tasks }))).toBe(false)
  await ask('And now?')
  expect([read(3).includes(MAIL_CHANGED), read(3).includes(CHANGED), told.length]).toEqual([true, false, 4])
})
test('a conversation of yesterday is over, also when something was saved since', async () => {
  const { read, source } = screen(says('One.'), says('Two.')), store = createAsk()
  await store.ask('First?', source({ seen: () => has() as never }))
  const tomorrow = source({ seen: () => has({ saves: 1 }) as never, look: () => ({ ...worldOf(), today: '2026-12-18' }) })
  await store.ask('Second?', { ...tomorrow, look: () => ({ ...worldOf(), today: '2026-12-18' }) })
  expect([read(1).includes('First?'), read(1).includes(CHANGED)]).toEqual([false, false])
})
test('an answer of which nothing can be used is a page of the app that says so', async () => {
  const wrong = gives({ kind: 'page', say: 'You need 9:47 hours a day.' }), { source } = screen(gives(NOVEMBER), wrong, wrong), store = createAsk()
  await store.ask('How was November?', source())
  expect(store.get()).toMatchObject({ without: 'Claude gave no clear answer', shown: { question: 'How was November?', page: { views: [{ table: 5 }] } } })
  expect((store.get().shown as Shown).page.say).not.toContain('9:47')
})
test('the facts follow what arrives later, and the month in the header', async () => {
  const { told, source } = screen(says('Yes.'), says('Yes.')), store = createAsk()
  await store.ask('What is next?', source({ look: () => worldOf({ bare: true }) }))
  await store.ask('And now?', source({ month: '2026-11' }))
  expect(told.map(({ facts }) => [/calendar \(meetings\): (\w+)/.exec(facts)![1], /looks at (\S+)\./.exec(facts)![1]])).toEqual([['no', '2026-12'], ['yes', '2026-11']])
})

test('an engine that does not answer leaves the question to the app', async () => {
  const { source } = screen(says('Before.')), store = createAsk()
  await store.ask('First?', source())
  await store.ask('Hours by customer in December', source())
  const { shown, without } = store.get()
  expect(without).toBe('Answered without AI: Claude is busy')
  expect(shown).toMatchObject({ question: 'Hours by customer in December', page: { views: [{ table: 1 }] } })
  expect(shown!.tables).toHaveLength(1)
  expect(shown!.tables[0].rows.length).toBeGreaterThan(1)
  await store.ask('Why is the sky blue?', source())
  expect(store.get()).toMatchObject({ busy: false, steps: [], text: 'Why is the sky blue?', without: 'No answer: Claude is busy', shown })
  // Why there was no engine belongs to one page only.
  store.reopen(store.get().before[0])
  expect(store.get().without).toBe('')
})
test('nothing is asked without the facts, for the day stands in them', async () => {
  const { told, source } = screen(says('Yes.')), store = createAsk(), look = { ...worldOf(), meetings: () => { throw new Error('Not today') } }
  await store.ask('Hours by customer in December', source({ look: () => look }))
  expect([told.length, store.get().without, store.get().shown!.tables.length]).toEqual([0, 'Answered without AI: Claude gave no clear answer', 1])
})
test('a phone that slept asks again, and one that was awake says that nobody was reached', async () => {
  const { told, source, sleep } = screen(new Error('gone'), says('Good morning.'), new Error('gone')), store = createAsk()
  sleep(true)
  const asked = store.ask('First?', source())
  await expect.poll(() => told.length).toBe(1)
  sleep(false)
  await asked
  expect([told.length, store.get().shown?.page.say]).toEqual([2, 'Good morning.'])
  await store.ask('Why?', source())
  expect([told.length, store.get().without]).toEqual([3, 'No answer: Claude was not reached'])
})

test('a page after a question of the engine is about what was asked and what was answered', async () => {
  const back = (text: string, ...choices: string[]) => gives({ kind: 'ask', text, choices })
  const { source, read } = screen(back('Which project?', 'Reports', 'Both'), back('Since when?'), says('Here.'), back('Which project?', 'Reports', 'Both'), says('There.'), back('To log it?', 'Log it'), gives({ kind: 'log' })), store = createAsk()
  await store.ask('How much did Contoso take?', source())
  expect(store.get().ask).toEqual({ of: ['How much did Contoso take?'], question: 'Which project?', choices: ['Reports', 'Both'] })
  await store.ask('Both', source())
  expect(store.get().ask).toEqual({ of: ['How much did Contoso take?', 'Both'], question: 'Since when?', choices: [] })
  await store.ask('since October', source())
  expect(store.get()).toMatchObject({ ask: null, shown: { question: 'How much did Contoso take? · Both · since October', page: { say: 'Here.' } } })
  // The engine has the words as they were said.
  expect(read(2).split('\n').slice(-1)).toEqual(['since October'])
  // Another question in place of an answer is not one.
  await store.ask('And Acme?', source())
  await store.ask('כמה שעות עבדתי השבוע', source())
  expect(store.get().shown).toMatchObject({ question: 'כמה שעות עבדתי השבוע', page: { say: 'There.' } })
  // A report is handed on in the words that tell of the work.
  await store.ask('Acme 3 hours', source())
  await store.ask('Log it', source())
  expect(store.get()).toMatchObject({ ask: null, report: 'Acme 3 hours' })
})
test('a report goes on to Smart Log with everything that was said about it', async () => {
  const back = (text: string) => gives({ kind: 'ask', text, choices: [] }), log = gives({ kind: 'log' })
  for (const [said, report] of [
    [['I worked on Acme yesterday', '3 hours'], 'I worked on Acme yesterday 3 hours'], [['רשום לי 4 שעות על Acme', 'אתמול'], 'רשום לי 4 שעות על Acme אתמול'],
    [['Acme', 'the refunds', '2 hours', 'yes, log it'], 'Acme the refunds 2 hours'], [['Acme 3 שעות', 'כן, תרשום את זה'], 'Acme 3 שעות'], [['Acme 3 hours', 'log 2 hours of Contoso, too'], 'Acme 3 hours log 2 hours of Contoso, too'], [['Log it'], 'Log it']
  ] as [string[], string][]) {
    const { source } = screen(...said.slice(1).map(() => back('And?')), log), store = createAsk()
    for (const text of said) await store.ask(text, source())
    expect(store.get(), said.join(' / ')).toMatchObject({ ask: null, report })
  }
})
test('a question of the engine can be left, and what stood there is there again', async () => {
  const { source } = screen(says('One.'), gives({ kind: 'ask', text: 'Which one?', choices: ['A', 'B'] }), gives({ kind: 'ask', text: 'Which one?', choices: ['A', 'B'] })), store = createAsk()
  await store.ask('First?', source())
  const { shown } = store.get()
  await store.ask('Second?', source())
  expect(store.get()).toMatchObject({ ask: { of: ['Second?'] }, shown })
  store.leave()
  expect(store.get()).toMatchObject({ ask: null, shown, busy: false })
  // An earlier page in front is an answer to nothing.
  await store.ask('Third?', source())
  store.reopen(shown!)
  expect(store.get()).toMatchObject({ ask: null, shown })
})

test('work that was done is handed on, a question of the engine is asked, and Cancel ends it', async () => {
  let late = (_: ThoughtAnswer) => {}
  const wait = () => new Promise<ThoughtAnswer>(done => { late = done })
  const { stops, read, source } = screen(gives({ kind: 'log' }), gives({ kind: 'ask', text: 'Which one?', choices: ['A', 'B'] }), wait(), says('B it is.')), store = createAsk()
  await store.ask('Acme 3 hours today', source())
  expect(store.get()).toMatchObject({ busy: false, report: 'Acme 3 hours today', shown: null, talk: null })
  await store.ask('How much was it?', source())
  expect(store.get()).toMatchObject({ busy: false, ask: { question: 'Which one?', choices: ['A', 'B'] }, text: '', report: '', shown: null })
  expect(read(1)).not.toContain('Acme 3 hours today')
  const asked = store.ask('A', source())
  await expect.poll(() => read(2)).toContain('Which one?')
  expect(store.get().busy).toBe(true)
  store.stop()
  expect([store.get().busy, store.get().steps, stops()]).toEqual([false, [], 1])
  late(says('Too late.'))
  await asked
  // The question of the engine still stands, for "Cancel" can mean that another answer is right.
  expect(store.get()).toMatchObject({ shown: null, busy: false, ask: { question: 'Which one?' } })
  await store.ask('B', source())
  expect(store.get()).toMatchObject({ ask: null, shown: { question: 'How much was it? · B', page: { say: 'B it is.' } } })
})
test('a second question ends the first one, and so does another account', async () => {
  const late: ((answer: ThoughtAnswer) => void)[] = [], wait = () => new Promise<ThoughtAnswer>(done => { late.push(done) })
  const { told, stops, source } = screen(wait(), says('Two.'), wait()), store = createAsk()
  const first = store.ask('First?', source())
  await expect.poll(() => told.length).toBe(1)
  await store.ask('Second?', source())
  late[0](says('One.'))
  await first
  expect([stops(), ...questions(store)]).toEqual([1, 'Second?'])
  const third = store.ask('Third?', source())
  await expect.poll(() => told.length).toBe(3)
  store.forget()
  late[1](says('Three.'))
  await third
  expect([stops(), store.get().shown, store.get().busy, store.get().text]).toEqual([2, null, false, ''])
})

test('a question that ends too early leaves the mail it was waiting for, and one that is answered does not', async () => {
  const left: string[] = [], { told, source } = screen(says('Done.'), new Promise(() => {}), new Promise(() => {}), new Promise(() => {})), store = createAsk()
  const ask = (text: string) => store.ask(text, source({ leave: () => { left.push(text) } }))
  await ask('Answered?')
  store.close()
  expect(left).toEqual([])
  void ask('Cancelled?')
  await expect.poll(() => told.length).toBe(2)
  store.stop()
  expect(left).toEqual(['Cancelled?'])
  void ask('Replaced?')
  await expect.poll(() => told.length).toBe(3)
  void ask('Forgotten?')
  expect(left).toEqual(['Cancelled?', 'Replaced?'])
  await expect.poll(() => told.length).toBe(4)
  store.forget()
  expect(left).toEqual(['Cancelled?', 'Replaced?', 'Forgotten?'])
})

test('without an engine the app answers what it understands', async () => {
  const { told, source } = screen(), store = createAsk()
  await store.ask('Hours by customer in December', source({ engine: null }))
  expect(store.get()).toMatchObject({ without: '', busy: false, text: '', shown: { page: { views: [{ table: 1 }] } } })
  expect(store.get().shown!.tables[0].rows.length).toBeGreaterThan(1)
  // Every row has its reports behind it, for whoever presses it.
  const { rows, behind } = store.get().shown!.tables[0].data!
  expect(behind!.map(reports => reports.length > 0)).toEqual(rows.map(() => true))
  await store.ask('Acme 3 hours today', source({ engine: null }))
  expect(store.get()).toMatchObject({ report: 'Acme 3 hours today', without: '' })
  store.write('Blue')
  expect(store.get().report).toBe('')
  await store.ask('Blue', source({ engine: null }))
  expect(store.get()).toMatchObject({ report: '', without: 'Not understood without AI', text: 'Blue' })
  await store.ask('  ', source({ engine: null }))
  expect(told).toEqual([])
})

test('a customer that was renamed on this computer is understood by its new name, here and in Smart Log', async () => {
  const { source } = screen(), store = createAsk(), renamed = (names: Record<string, string>) => aliasedRoutes(ROUTES, ownNames(ROUTES, customer => names[customer]))
  const names: Record<string, string> = { Acme: 'Blue Harbor', Orchid: 'Silver Lake' }, shown = (name: string) => names[name] ?? name, routes = renamed(names)
  const offered = findings({ entries: entriesOf(), today: TODAY, month: '2026-12', shown }).flatMap(({ question }) => question || [])
  expect(offered.join()).toContain('Blue Harbor')
  for (const question of ['Excel of Blue Harbor this month', 'What did I do for Blue Harbor in December?', 'Show Silver Lake by week since October', 'Show Orchid by week since October', ...offered]) {
    await store.ask(question, source({ engine: null, routes, look: () => ({ ...worldOf(), shown }) }))
    const { without, report, shown: page } = store.get()
    expect([without, report, page?.question, page?.tables[0].rows.length !== 0], question).toEqual(['', '', question, true])
  }
  const draft = (text: string, given = routes) => suggestDraft(text, TODAY, given), customers = (text: string, given = routes) => [...new Set(draft(text, given).choices.map(route => route.customerName))].sort()
  expect([customers('Blue Harbor 2h'), draft('Silver Lake 2h').match?.customerName, customers('Acme 2h')]).toEqual([['Acme'], 'Orchid', ['Acme']])
  // Two customers with one name stay two, and a name that somebody else has already keeps its meaning.
  const twice = renamed({ Acme: 'Blue Harbor', Globex: 'Blue Harbor', Northwind: 'Contoso' })
  expect(customers('Blue Harbor 2h', twice)).toEqual(['Acme', 'Globex'])
  expect([draft('Blue Harbor 2h', twice).match, customers('Contoso 2h', twice)]).toEqual([null, ['Contoso']])
  // A name that says the same as in HRS is no new one.
  expect(ownNames(ROUTES, customer => (customer === 'Acme' ? ' Acme ' : ''))).toEqual([])
})

test('an answer without AI belongs to the conversation, too', async () => {
  const { told, read, source } = screen({ problem: 'busy' }, says('As a pie.'), { problem: 'busy' }, says('And as a table.')), store = createAsk()
  await store.ask('Hours by customer in November', source())
  const alone = store.get()
  expect(alone.without).toMatch(/^Answered without AI/)
  await store.ask('as a pie', source())
  // The first tables come before it, and its own table has the number behind them.
  const [first] = told[1].turns
  expect(first.text).toMatch(/^These tables are here already\./)
  expect(read(1)).toContain('Hours by customer in November')
  expect(read(1)).toMatch(/"table":5,"title":"[^"]*Nov/)
  expect(read(1)).not.toContain('The data has changed')
  expect(store.get().shown!.tables).toHaveLength(5)
  // In the middle of a conversation it is the next table.
  await store.ask('Hours by project in October', source())
  await store.ask('as a table', source())
  expect(read(3)).toContain('as a pie')
  expect(read(3)).toMatch(/"table":6,"title":"[^"]*Oct/)
  // Its page still counts from its own table.
  expect(store.get().before[0].tables).toHaveLength(1)
})
test('tables from before a change stay known as old behind an answer without AI', async () => {
  const { read, source } = screen(says('One.'), { problem: 'busy' }, says('Three.')), store = createAsk(), was = { seen: () => ({ saves: 0 }) }, now = { seen: () => ({ saves: 1 }) }
  await store.ask('How many hours do I have?', source(was))
  await store.ask('Hours by customer in November', source(now))
  expect(store.isOld({ saves: 1 })).toBe(false)
  await store.ask('as a pie', source(now))
  expect(read(2)).toContain(CHANGED)
})
test('leaving a question of the engine leads back to the page in front, with its conversation', async () => {
  const asks = gives({ kind: 'ask', text: 'Which project of Contoso?', choices: ['Reports', 'Portal'] }), { read, source } = screen(says('One.'), asks, says('Three.')), store = createAsk()
  await store.ask('How was Acme?', source())
  await store.ask('And Contoso?', source())
  store.leave()
  await store.ask('as a table', source())
  expect([read(2).includes('How was Acme?'), read(2).includes('Contoso?')]).toEqual([true, false])
})
test('a long answer to the engine keeps what was said before it', async () => {
  const asks = () => gives({ kind: 'ask', text: 'How many hours?', choices: ['2 hours', '3 hours'] }), long = '3 hours in the morning and two more in the evening from home'
  const { source } = screen(asks(), gives({ kind: 'log' }), asks(), says('Five.'), asks(), gives({ kind: 'log' })), store = createAsk()
  await store.ask('I worked on Acme yesterday', source())
  await store.ask(long, source())
  expect(store.get().report).toBe(`I worked on Acme yesterday ${long}`)
  await store.ask('Tell me about Acme', source())
  await store.ask(long, source())
  expect(store.get().shown!.question).toBe(`Tell me about Acme · ${long}`)
  // Even words that look like a question belong to the report when the engine takes them for one.
  await store.ask('I worked on Acme yesterday', source())
  await store.ask('what I said, 3 hours', source())
  expect(store.get().report).toBe('I worked on Acme yesterday what I said, 3 hours')
})
test('the conversation belongs to the day of the data, whatever day this computer has', async () => {
  const { told, source } = screen(says('One.'), says('Two.')), store = createAsk()
  await store.ask('First?', source())
  expect(store.get().talk!.day).toBe(TODAY)
  await store.ask('Second?', source())
  expect(told[1].turns.some(({ text }) => text === 'First?')).toBe(true)
})
