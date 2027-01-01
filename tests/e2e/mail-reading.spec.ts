import { expect, test } from '@playwright/test'
import type { EngineId } from '../../src/ai/contract'
import type { MailAnswer, MailApi, MailMark, MailState, MailStep, MailTask } from '../../src/mail/contract'
import { readingOf } from '../../src/mail/reading'
import { sayOf } from '../../src/mail/view'

// What the window keeps of the mail while the person looks at something else. No window and no mail: the program behind it is invented here.

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const task = (id: string): MailTask => ({ id, todo: 'Send the offer', quote: '', subject: 'Offer', who: 'Dana Levi', people: [], domains: [], asked: '2026-12-20T08:00:00Z', due: '', kind: 'do', state: 'open', answered: '', moves: [], mark: '' })
const stateOf = (account: string, ...ids: string[]): MailState => ({ read: minutesAgo(60), from: '2026-12-10', threads: 9, left: 0, account, tasks: ids.map(task) })

const NEVER: MailState = { read: '', from: '', threads: 0, left: 0, account: '', tasks: [] }
/** What the window keeps when it is closed. */
let kept = new Map<string, string>()
test.beforeEach(() => { kept = new Map() })
// The next spec file can run in the same process and bring its own.
test.afterEach(() => { for (const name of ['localStorage', 'window']) Reflect.deleteProperty(globalThis, name) })

/** The program: `end` finishes the reading that runs, `step`, `duo` and `line` are what it says meanwhile. */
function program(state: MailState) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) }, removeItem: (key: string) => { kept.delete(key) } } })
  const at = { state, asked: [] as unknown[], marks: [] as [string, MailMark][], stopped: 0, listening: 0, broken: false, end: (_: MailAnswer) => {}, fail: (_: Error) => {}, step: (_: MailStep) => {}, duo: () => {}, line: (_: string) => {}, chosen: [] as unknown[][] }
  const hear = <T>(take: (handler: T) => void) => (handler: T) => { take(handler); at.listening++; return () => { at.listening-- } }
  const mail: MailApi = {
    state: async () => { if (at.broken) throw new Error('No answer'); return at.state },
    read: how => { at.asked.push(how); return new Promise((done, failed) => { at.end = done; at.fail = failed }) },
    stop: async () => { at.stopped++; at.end({ stopped: true }) },
    mark: async (id, mark) => { if (at.broken) throw new Error('The disk is full'); at.marks.push([id, mark]) },
    open: async () => { if (at.broken) throw new Error('No browser') },
    onStep: hear(handler => { at.step = handler })
  }
  Object.assign(globalThis, { window: { hrs: {
    onMeetingsDuoActionRequired: hear<() => void>(handler => { at.duo = handler }), onMeetingsProgress: hear<(line: string) => void>(handler => { at.line = handler }),
    selectMeetingsDuoAction: async (...how: unknown[]) => { at.chosen.push(how) }
  } } })
  const reading = readingOf(mail)
  /** The reading that runs has ended, and everything that comes of it is there. */
  const ends = async (answer: MailAnswer) => { if ('state' in answer) at.state = answer.state; at.end(answer); await settled() }
  return { at, reading, mail, ends }
}
const settled = () => new Promise(done => setTimeout(done))
/** What a promise gave, or that it still waits. */
const has = async <T>(promise: Promise<T>) => { await settled(); return Promise.race([promise, Promise.resolve('waits' as const)]) }

test('there is one reading of a mail, and it asks for nothing by itself', async () => {
  const { at, reading, mail } = program(stateOf('dana@example.com', 'a'))
  expect(readingOf(mail)).toBe(reading)
  await reading.load()
  expect(reading.get().state?.tasks).toHaveLength(1)
  expect(at.asked).toEqual([])
})

test('a reading tells its steps, takes no second one, and shows what it found', async () => {
  const { at, reading } = program(stateOf('dana@example.com', 'a')), said: string[] = []
  reading.subscribe(() => said.push(reading.get().step?.at ?? 'nothing'))
  await reading.load()
  const done = reading.read('claude')
  void reading.read('claude')
  at.step({ at: 'engine', done: 12, of: 30 })
  expect(reading.get()).toMatchObject({ step: { at: 'engine', done: 12 }, problem: null })
  expect(at.asked).toEqual([undefined])
  at.state = stateOf('dana@example.com', 'a', 'b')
  at.end({ state: at.state })
  await done
  expect(reading.get()).toMatchObject({ step: null, stopping: false, problem: null })
  expect(reading.get().state?.tasks).toHaveLength(2)
  expect(said).toEqual(['nothing', 'mail', 'engine', 'nothing'])
  expect(at.listening).toBe(0)
})

test('what was found stays when a reading fails, together with the reason', async () => {
  const { at, reading } = program(stateOf('dana@example.com', 'a'))
  const ends = async (end: () => void) => { const done = reading.read('claude'); end(); await done; return reading.get() }
  expect(await ends(() => at.end({ microsoft: 'late' }))).toMatchObject({ step: null, problem: { microsoft: 'late', why: '' }, state: { tasks: [{ id: 'a' }] } })
  expect((await ends(() => at.end({ ai: 'limit', state: at.state }))).problem).toEqual({ ai: 'limit', engine: 'claude' })
  expect((await ends(() => at.fail(new Error("Error invoking remote method 'mail': Error: The mailbox is full")))).problem).toEqual({ microsoft: 'other', why: 'The mailbox is full' })
  // Somebody who stopped it needs no reason.
  expect((await ends(() => at.end({ ai: 'stopped', state: at.state }))).problem).toBeNull()
  expect((await ends(() => reading.stop())).problem).toBeNull()
  expect(at.stopped).toBe(1)
})

test('the permission is asked for only when the person pressed for it', async () => {
  const { at, reading } = program(stateOf('dana@example.com'))
  const done = reading.read('claude', true)
  at.end({ microsoft: 'declined' })
  await done
  expect(at.asked).toEqual([{ ask: true }])
})

test('beside a list that is locked nothing is read by itself, and whoever presses gets the two weeks once more', async () => {
  const { at, reading, ends } = program({ ...NEVER, locked: true })
  await reading.refresh('claude')
  const answer = reading.ready('claude')
  await settled()
  expect([at.asked, sayOf(reading.get(), 'claude')]).toMatchObject([[], { as: 'why', what: 'The tasks from your mail are locked', press: 'Read my mail again' }])
  void reading.read('claude')
  expect(at.asked).toEqual([{ ask: false, again: true }])
  // The same after a try that did not work.
  await ends({ microsoft: 'late' })
  void reading.read('claude', true)
  expect(at.asked[1]).toEqual({ ask: true, again: true })
  await ends({ state: { ...stateOf('dana@example.com', 'a'), read: minutesAgo(0) } })
  expect((await answer)?.tasks).toHaveLength(1)
  void reading.read('claude')
  expect(at.asked[2]).toBeUndefined()
})

test('Duo asks how, hears it once, and is gone when the sign-in goes on', async () => {
  const { at, reading } = program(stateOf('dana@example.com'))
  const done = reading.read('claude')
  at.duo()
  expect(reading.get().duo).toBe('choose')
  void reading.approve('push')
  void reading.approve('call')
  expect(at.chosen).toEqual([['push', null]])
  at.line('DUO push request confirmed.')
  expect(reading.get()).toMatchObject({ duo: 'push', chosen: null })
  at.line('Waiting for Graph access token after DUO approval…')
  expect(reading.get().duo).toBeNull()
  at.end({ stopped: true })
  await done
})

test('a tick counts at once, stays at its place until the next one, and goes back when it was not saved', async () => {
  const { at, reading } = program(stateOf('dana@example.com', 'a', 'b'))
  await reading.load()
  await reading.mark('a', 'done')
  expect(reading.get()).toMatchObject({ marks: { a: 'done' }, kept: 'a', state: { tasks: [{ id: 'a', mark: 'done' }, { id: 'b', mark: '' }] } })
  await reading.mark('b', 'hidden')
  expect(reading.get()).toMatchObject({ marks: { a: 'done', b: 'hidden' }, kept: 'b' })
  await reading.mark('b', '')
  expect(reading.get()).toMatchObject({ marks: { a: 'done', b: '' }, kept: '' })
  expect(at.marks).toEqual([['a', 'done'], ['b', 'hidden'], ['b', '']])
  at.broken = true
  const saving = reading.mark('b', 'done')
  expect(reading.get().marks.b).toBe('done')
  expect(await saving).toBe(false)
  expect(reading.get()).toMatchObject({ marks: { a: 'done', b: '' }, kept: '', wrong: { id: 'b', text: 'This was not saved. The disk is full.' }, state: { tasks: [{ mark: 'done' }, { mark: '' }] } })
  // The way back fails as well: the line with "Undo" stays, and says why.
  at.broken = false
  await reading.mark('b', 'done')
  at.broken = true
  await reading.mark('b', '')
  expect(reading.get()).toMatchObject({ marks: { b: 'done' }, kept: 'b', wrong: { id: 'b' } })
  await reading.open('a')
  expect(reading.get().wrong).toEqual({ id: 'a', text: 'Outlook did not open. No browser.' })
})

test('what the program says counts before what was ticked here earlier, but not before what is ticked right now', async () => {
  const { at, reading } = program(stateOf('dana@example.com', 'a', 'b', 'c'))
  await reading.load()
  expect(await reading.mark('a', 'done')).toBe(true)
  // Meanwhile somebody took it back in another place, and hid the second one.
  at.state = { ...at.state, tasks: [task('a'), { ...task('b'), mark: 'hidden' }, task('c')] }
  const loading = reading.load()
  void reading.mark('c', 'done')
  await loading
  expect(reading.get().marks).toEqual({ a: '', b: 'hidden', c: 'done' })
})

test('nothing of the person before arrives after another one signed in', async () => {
  const { at, reading } = program(stateOf('dana@example.com', 'a'))
  await reading.load()
  await reading.mark('a', 'done')
  const done = reading.read('claude'), late = reading.load(), answer = reading.ready('claude')
  reading.forget()
  await Promise.all([done, late])
  expect(await answer).toBeNull()
  expect(reading.get()).toMatchObject({ state: null, step: null, problem: null, asked: false, marks: {}, kept: '' })
  expect(at.stopped).toBe(1)
  expect(at.listening).toBe(0)
  at.state = stateOf('omer@example.com')
  await reading.load()
  expect(reading.get().state?.account).toBe('omer@example.com')
})

test('a question gets the mail at once when it was read a moment ago', async () => {
  const { at, reading } = program({ ...stateOf('dana@example.com', 'a'), read: minutesAgo(9) }), asked: boolean[] = []
  reading.subscribe(() => asked.push(reading.get().asked))
  expect((await reading.ready('claude'))?.tasks).toHaveLength(1)
  expect(at.asked).toEqual([])
  expect(asked).not.toContain(true)
})

test('for a question what is new is read by itself, and it is seen', async () => {
  const { at, reading, ends } = program({ ...stateOf('dana@example.com', 'a'), read: minutesAgo(11) })
  const answer = reading.ready('claude'), other = reading.ready('claude')
  expect(await has(answer)).toBe('waits')
  expect(reading.get()).toMatchObject({ step: { at: 'mail' }, quiet: false, asked: true })
  await ends({ state: { ...stateOf('dana@example.com', 'a', 'b'), read: minutesAgo(0) } })
  expect((await answer)?.tasks).toHaveLength(2)
  expect(await other).toBe(await answer)
  expect(at.asked).toEqual([undefined])
  expect(reading.get()).toMatchObject({ step: null, asked: false })
})

test('the first time a question waits for the press that allows it', async () => {
  const { at, reading, ends } = program(NEVER), answer = reading.ready('claude')
  expect(await has(answer)).toBe('waits')
  expect(reading.get()).toMatchObject({ asked: true, step: null })
  expect(at.asked).toEqual([])
  void reading.read('claude')
  // It did not work, so the question goes on waiting: for the next press.
  await ends({ microsoft: 'permission' })
  expect(await has(answer)).toBe('waits')
  expect(reading.get()).toMatchObject({ asked: true, step: null, problem: { microsoft: 'permission' } })
  void reading.read('claude', true)
  await ends({ state: stateOf('dana@example.com', 'a') })
  expect((await answer)?.tasks).toHaveLength(1)
  expect(at.asked).toEqual([undefined, { ask: true }])
})

test('a question goes on without the mail: with what is there, or with nothing', async () => {
  for (const [state, there] of [[NEVER, null], [stateOf('dana@example.com', 'a'), { tasks: [{ id: 'a' }] }]] as const) {
    const { at, reading, ends } = program(state), answer = async (end: () => unknown) => {
      const answer = reading.ready('claude')
      await settled()
      if (!state.read) void reading.read('claude')
      await end()
      await settled()
      expect(reading.get()).toMatchObject({ asked: false, step: null })
      return answer
    }
    const expected = there ? expect.objectContaining({ tasks: [expect.objectContaining({ id: 'a' })] }) : null
    // The person stopped the reading.
    expect(await answer(() => reading.stop())).toEqual(expected)
    // It failed, and the person does not want to wait for it.
    expect(await answer(async () => { await ends({ microsoft: 'network' }); reading.leave() })).toEqual(expected)
    // The question itself was cancelled.
    expect(await answer(() => reading.leave())).toEqual(expected)
    expect(at.stopped).toBe(2)
  }
})

test('when the reading of a question has ended, nothing else shows up for a moment', async () => {
  const { reading, ends } = program(NEVER), seen = ['nothing']
  reading.subscribe(() => { const as = sayOf(reading.get(), 'claude')?.as ?? 'nothing'; if (as !== seen[seen.length - 1]) seen.push(as) })
  void reading.ready('claude')
  await settled()
  void reading.read('claude')
  reading.stop()
  await settled()
  expect(seen.splice(0, 3)).toEqual(['nothing', 'before', 'doing'])
  void reading.ready('claude')
  await settled()
  void reading.read('claude')
  await ends({ microsoft: 'late' })
  void reading.read('claude')
  await ends({ state: stateOf('dana@example.com', 'a') })
  expect(seen).toEqual(['nothing', 'before', 'doing', 'why', 'doing', 'nothing'])
})

test('a question that is gone takes only the reading with it that began for it', async () => {
  const { at, reading, ends } = program(NEVER), goesOn = () => {
    expect(reading.get()).toMatchObject({ step: { at: 'mail' }, stopping: false, asked: false })
    expect(at.stopped).toBe(0)
  }
  // The person had pressed for this one before.
  void reading.read('claude')
  reading.leave()
  goesOn()
  const answer = reading.ready('claude')
  expect(reading.get().asked).toBe(true)
  reading.leave()
  expect(await answer).toBeNull()
  goesOn()
  await ends({ state: { ...stateOf('dana@example.com', 'a'), read: minutesAgo(11) } })
  void reading.ready('claude')
  await settled()
  reading.leave()
  expect(reading.get()).toMatchObject({ stopping: true, asked: false })
  expect(at.stopped).toBe(1)
})

/** The person stops a reading when some of the mail is read. */
const halfway = async ({ at, reading }: Pick<ReturnType<typeof program>, 'at' | 'reading'>, of: string) => {
  at.state = { ...stateOf(`${of}@example.com`, 'a'), of, left: 7 }
  void reading.read('claude')
  reading.stop()
  await settled()
}
test('that somebody stopped it is remembered until that person reads the mail after all', async () => {
  const first = program(NEVER)
  await halfway(first, 'dana')
  expect(first.reading.get().later).toBe(true)
  // The app was closed meanwhile.
  const { at, reading, ends } = program(first.at.state)
  await reading.refresh('claude')
  expect([reading.get().later, at.asked]).toEqual([true, []])
  void reading.read('claude')
  await ends({ state: { ...stateOf('dana@example.com'), of: 'dana' } })
  expect([reading.get().later, program(NEVER).reading.get().later]).toEqual([false, false])
})

test('what one person stopped stays so when the next one stops it, too, or reads the mail', async () => {
  const it = program(NEVER), { at, reading, ends } = it
  const as = async (of: string) => { at.state = { ...NEVER, of }; reading.forget(); await reading.load(); return reading.get().later }
  await halfway(it, 'dana')
  expect(await as('omer')).toBe(false)
  await halfway(it, 'omer')
  expect([await as('dana'), await as('omer')]).toEqual([true, true])
  void reading.read('claude')
  await ends({ state: { ...stateOf('omer@example.com'), of: 'omer' } })
  expect([reading.get().later, await as('dana'), await as('omer')]).toEqual([false, true, false])
})

test('a mark from before it had a name belongs to the first person who is known', async () => {
  kept.set('hrs-mail-later', '1')
  const { at, reading } = program({ ...NEVER, of: 'dana' })
  await reading.load()
  expect(reading.get().later).toBe(true)
  at.state = { ...NEVER, of: 'omer' }; await reading.load()
  expect(reading.get().later).toBe(false)
})

test('when Botti opens, what is new is read without a word, but only when it was allowed before and is a while ago', async () => {
  for (const read of ['', minutesAgo(14)]) {
    const { at, reading } = program({ ...stateOf('dana@example.com', 'a'), read })
    await reading.refresh('claude')
    expect(at.asked).toEqual([])
    expect(reading.get().state?.read).toBe(read)
  }
  const { at, reading, ends } = program({ ...stateOf('dana@example.com', 'a'), read: minutesAgo(16) }), opened = reading.refresh('claude')
  void reading.refresh('claude')
  await settled()
  expect(reading.get()).toMatchObject({ step: { at: 'mail' }, quiet: true, asked: false })
  await ends({ state: { ...stateOf('dana@example.com', 'a', 'b'), read: minutesAgo(0) } })
  await opened
  expect(reading.get()).toMatchObject({ step: null, problem: null, state: { tasks: [{ id: 'a' }, { id: 'b' }] } })
  expect(at.asked).toEqual([{ quiet: true }])
})

test('by itself it is tried once in a while, and not at all when only the person can help', async () => {
  const now = Date.now
  const { at, reading, ends } = program(stateOf('dana@example.com', 'a')), opens = async (engine: EngineId = 'claude') => { const before = at.asked.length; void reading.refresh(engine); await settled(); return at.asked.length - before }
  try {
    expect(await opens()).toBe(1)
    await ends({ microsoft: 'network' })
    expect(reading.get()).toMatchObject({ problem: { microsoft: 'network' }, quiet: true })
    expect(await opens()).toBe(0)
    Date.now = () => now() + 16 * 60_000
    expect(await opens()).toBe(1)
    await ends({ microsoft: 'password' })
    Date.now = () => now() + 60 * 60_000
    expect(await opens()).toBe(0)
    // The person was in Settings, and asks.
    void reading.read('claude')
    await ends({ ai: 'key', state: at.state })
    Date.now = () => now() + 120 * 60_000
    expect(await opens()).toBe(0)
    expect(await opens('gemini')).toBe(1)
  } finally {
    Date.now = now
  }
})

/** A reading that began by itself runs. */
async function byItself() {
  const it = program(stateOf('dana@example.com', 'a'))
  void it.reading.refresh('claude')
  await settled()
  expect(it.at.asked).toEqual([{ quiet: true }])
  return it
}

test('where the sign-in needs the person, a reading that began by itself ends without a word and waits for the press', async () => {
  const { at, reading, ends } = await byItself()
  await ends({ microsoft: 'duo' })
  expect(reading.get()).toMatchObject({ step: null, quiet: true, asked: false, problem: { microsoft: 'duo' } })
  await reading.refresh('claude')
  expect(at.asked).toHaveLength(1)
  // The person presses, and is asked.
  void reading.read('claude')
  at.duo()
  expect(reading.get()).toMatchObject({ duo: 'choose', quiet: false, problem: null })
  expect(at.asked).toEqual([{ quiet: true }, undefined])
})

test('where only the sign-in was missing it is tried again after a while, and nothing is said about it before a question', async () => {
  const now = Date.now
  try {
    const { at, reading, ends } = await byItself(), opens = async () => { void reading.refresh('claude'); await settled() }
    await ends({ microsoft: 'duo' })
    expect(sayOf(reading.get(), 'claude')).toBeNull()
    Date.now = () => now() + 16 * 60_000
    await opens()
    expect([at.asked, reading.get().quiet, sayOf(reading.get(), 'claude')]).toEqual([[{ quiet: true }, { quiet: true }], true, null])
    await ends({ microsoft: 'duo' })
    // Meanwhile the calendar was synced, with its own sign-in.
    Date.now = () => now() + 32 * 60_000
    await opens()
    await ends({ state: { ...stateOf('dana@example.com', 'a', 'b'), read: minutesAgo(0) } })
    expect([reading.get().problem, sayOf(reading.get(), 'claude'), reading.get().state?.tasks.length]).toEqual([null, null, 2])
    // A sign-in that the person did not approve is not tried by itself.
    Date.now = now
    const other = program(stateOf('dana@example.com', 'a'))
    void other.reading.read('claude')
    await other.ends({ microsoft: 'duo' })
    Date.now = () => now() + 60 * 60_000
    await other.reading.refresh('claude')
    expect(other.at.asked).toEqual([undefined])
  } finally {
    Date.now = now
  }
})
test('a press during a reading that began by itself goes on with it, and asks when that one cannot', async () => {
  const now = Date.now
  try {
    for (const ask of [false, true]) {
      const { at, reading, ends } = await byItself()
      await ends({ microsoft: 'duo' })
      Date.now = () => now() + 16 * 60_000
      void reading.refresh('claude')
      await settled()
      const pressed = reading.read('claude', ask)
      expect(reading.get()).toMatchObject({ quiet: false, problem: null })
      expect(sayOf(reading.get(), 'claude')).toEqual({ as: 'doing' })
      await ends({ microsoft: 'duo' })
      expect(at.asked).toEqual([{ quiet: true }, { quiet: true }, ask ? { ask } : undefined])
      expect(reading.get()).toMatchObject({ step: { at: 'mail' }, quiet: false, asked: false })
      await ends({ state: stateOf('dana@example.com', 'a', 'b') })
      await pressed
      expect(reading.get()).toMatchObject({ step: null, problem: null })
      Date.now = now
    }
    // When it found the mail by itself after all, that is the end.
    const { at, reading, ends } = await byItself()
    void reading.read('claude')
    await ends({ state: stateOf('dana@example.com', 'a', 'b') })
    expect([at.asked.length, reading.get().step]).toEqual([1, null])
  } finally {
    Date.now = now
  }
})

test('what the calendar says about Duo meanwhile is not about a reading that began by itself', async () => {
  const { at, reading, ends } = await byItself()
  expect(at.listening).toBe(1)
  // The person syncs the calendar now. That one asks, and hears the answer.
  at.duo()
  at.line('DUO push request confirmed.')
  await settled()
  expect(reading.get()).toMatchObject({ step: { at: 'mail' }, quiet: true, stopping: false, duo: null })
  await ends({ state: stateOf('dana@example.com', 'a', 'b') })
  expect(reading.get()).toMatchObject({ step: null, problem: null, state: { tasks: [{ id: 'a' }, { id: 'b' }] } })
  expect([at.stopped, at.listening]).toEqual([0, 0])
})

test('a question takes over the reading that began by itself', async () => {
  const { at, reading, ends } = await byItself(), answer = reading.ready('claude')
  expect(reading.get()).toMatchObject({ quiet: false, asked: true })
  await ends({ state: stateOf('dana@example.com', 'a', 'b') })
  expect((await answer)?.tasks).toHaveLength(2)
  expect(at.asked).toHaveLength(1)
})

test('when that one ends where the person is needed, the question begins one that may ask, and nothing else shows up between them', async () => {
  const { at, reading, ends } = await byItself(), answer = reading.ready('claude'), seen = new Set<string>()
  reading.subscribe(() => seen.add(sayOf(reading.get(), 'claude')?.as ?? 'nothing'))
  await ends({ microsoft: 'duo' })
  expect(await has(answer)).toBe('waits')
  expect(reading.get()).toMatchObject({ step: { at: 'mail' }, quiet: false, asked: true, problem: null })
  expect(at.asked).toEqual([{ quiet: true }, undefined])
  at.duo()
  expect(reading.get().duo).toBe('choose')
  expect([...seen]).toEqual(['doing'])
  // Not approved this time: that is said as always, and there is no third one by itself.
  await ends({ microsoft: 'duo' })
  expect(reading.get()).toMatchObject({ step: null, quiet: false, asked: true, problem: { microsoft: 'duo' } })
  void reading.read('claude')
  await ends({ state: stateOf('dana@example.com', 'a', 'b') })
  expect((await answer)?.tasks).toHaveLength(2)
  expect(at.asked).toHaveLength(3)
  // It began for the question, so it goes with it.
  const gone = await byItself(), waits = gone.reading.ready('claude')
  await gone.ends({ microsoft: 'duo' })
  gone.reading.leave()
  await waits
  expect(gone.at.stopped).toBe(1)
})

test('nobody is asked when the question is gone before that, or the person stopped it in the same moment', async () => {
  for (const goes of ['leave', 'stop'] as const) {
    const { at, reading } = await byItself()
    void reading.ready('claude')
    at.end({ microsoft: 'duo' })
    reading[goes]()
    await settled()
    expect(reading.get()).toMatchObject({ step: null, quiet: true, asked: goes === 'stop', problem: { microsoft: 'duo' } })
    expect(at.asked).toHaveLength(1)
  }
})

test('new mail goes to another service only after a press for that one', async () => {
  const { at, reading, ends } = program({ ...stateOf('dana@example.com', 'a'), engine: 'claude' }), asks = { as: 'before', was: 'claude' }
  // Nothing is read by itself, and a question waits for the press.
  await reading.refresh('gemini')
  expect([at.asked, sayOf(reading.get(), 'gemini')]).toEqual([[], null])
  const answer = reading.ready('gemini')
  expect(await has(answer)).toBe('waits')
  expect([at.asked, sayOf(reading.get(), 'gemini')]).toEqual([[], asks])
  // It goes on without the new mail, and asks again the next time.
  reading.leave()
  expect((await answer)?.tasks).toHaveLength(1)
  const next = reading.ready('gemini')
  await settled()
  void reading.read('gemini')
  expect(at.asked).toEqual([undefined])
  // It did not work, which is said, and not asked for once more.
  await ends({ microsoft: 'network' })
  expect(sayOf(reading.get(), 'gemini')).toMatchObject({ as: 'why' })
  void reading.read('gemini')
  await ends({ state: { ...stateOf('dana@example.com', 'a', 'b'), engine: 'gemini', read: minutesAgo(0) } })
  expect((await next)?.tasks).toHaveLength(2)
  expect(sayOf(reading.get(), 'gemini')).toBeNull()
  // The one before has to be asked for again as well.
  at.state = { ...at.state, read: minutesAgo(60) }
  await reading.refresh('claude')
  void reading.ready('claude')
  await settled()
  expect([at.asked.length, sayOf(reading.get(), 'claude')]).toEqual([2, { as: 'before', was: 'gemini' }])
  // Also when it was read a moment ago: what was found goes along with a question.
  const fresh = program({ ...stateOf('dana@example.com', 'a'), engine: 'claude', read: minutesAgo(1) }), soon = fresh.reading.ready('gemini')
  expect(await has(soon)).toBe('waits')
  expect([fresh.at.asked, sayOf(fresh.reading.get(), 'gemini')]).toEqual([[], asks])
  fresh.reading.leave()
  expect((await soon)?.tasks).toHaveLength(1)
  // Whoever goes back to the service before has no card any more, so the question goes on.
  const back = fresh.reading.ready('gemini')
  expect(await has(back)).toBe('waits')
  await fresh.reading.refresh('gemini')
  expect(await has(back)).toBe('waits')
  await fresh.reading.refresh('claude')
  expect((await back)?.tasks).toHaveLength(1)
  expect(fresh.at.asked).toEqual([])
})
test('what the person stopped halfway does not go on by itself, only for a question', async () => {
  const { at, reading, ends } = program(NEVER)
  void reading.read('claude')
  at.state = { ...stateOf('dana@example.com', 'a'), left: 18 }
  reading.stop()
  await settled()
  expect(reading.get()).toMatchObject({ later: true, state: { left: 18 } })
  await reading.refresh('claude')
  expect(at.asked).toHaveLength(1)
  const answer = reading.ready('claude')
  await settled()
  expect(at.asked).toHaveLength(2)
  await ends({ state: stateOf('dana@example.com', 'a', 'b') })
  expect((await answer)?.tasks).toHaveLength(2)
  expect(reading.get().later).toBe(false)
  // A first reading that was stopped before anything was read is offered again.
  const early = program(NEVER)
  void early.reading.read('claude')
  early.reading.stop()
  await settled()
  expect(early.reading.get()).toMatchObject({ later: false, step: null })
})
