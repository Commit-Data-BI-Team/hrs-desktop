import { expect, test } from '@playwright/test'
import type { Plan, PlanAnswer } from '../../src/ai/contract'
import { createTaskLists, listWaits, readingFor } from '../../src/taskLists'
import { changeRow, placeOf, triedKey, type MadeTask, type TaskPlace } from '../../src/taskPlan'

// The lists of tasks out of documents, as they live beside the screen: each one belongs to a customer and keeps its place, and an
// answer that comes late changes nothing. The window that chooses files and the engine are invented and answer when a test says so.

const A = 'Acme Labs', B = 'Northwind'
const found = (...names: string[]): PlanAnswer => ({ plan: { tasks: names.map(name => ({ name, description: '', hours: 8, days: 0 })), total: 60, day: 0, note: '' } })

function start() {
  const calls: string[] = [], waits: ((answer: unknown) => void)[] = []
  const later = (call: string) => {
    calls.push(call)
    return new Promise((done, fail) => { waits.push(answer => answer instanceof Error ? fail(answer) : done(answer)) })
  }
  Object.assign(globalThis, { window: { hrs: {
    selectIntegrationAttachments: () => later('files'),
    ai: { plan: (ids: string[]) => later('read ' + ids.join(' ')), stopPlan: async () => { calls.push('stop') } }
  } } })
  const lists = createTaskLists()
  /** What was asked first gets this answer. An Error lets it fail. */
  const answer = async (value: unknown) => {
    waits.shift()!(value)
    await new Promise(done => setImmediate(done))
  }
  const files = (...names: string[]) => answer(names.map(name => ({ id: name, name })))
  const read = async (place: TaskPlace, ...tasks: string[]) => {
    void lists.choose('claude', place)
    await files('plan.docx')
    await answer(found(...tasks))
  }
  return { calls, lists, answer, files, read, names: (customer: string) => lists.get()[customer]?.plan?.rows.map(row => row.name) }
}
test.afterEach(() => { delete (globalThis as { window?: unknown }).window })

test('a list comes back by itself only for its own customer and project', async () => {
  const { lists, read, names } = start()
  await read({ ...placeOf(A, '101'), epic: 'DEMO-2' }, 'Launch page', 'Sign-up form')
  // Another customer, and another project of the same one, start with one task.
  expect(lists.open(placeOf(B, '102'), ['102'])).toBe(false)
  expect(lists.open(placeOf(A, '104'), ['104'])).toBe(false)
  // Where its task in HRS is on offer it is there as it was left, also when another one is chosen on Log.
  expect(lists.open(placeOf(A, '104'), ['101', '104'])).toBe(true)
  expect(lists.get()[A].place).toEqual({ customer: A, task: '101', epic: 'DEMO-2', cap: null })
  expect(names(A)).toEqual(['Launch page', 'Sign-up form'])
  expect(Object.keys(lists.get())).toEqual([A])
})

test('a list that has no task in HRS yet takes the one that is chosen on Log', async () => {
  const { lists, read } = start(), task = () => lists.get()[A].place.task
  await read(placeOf(A, null), 'Launch page')
  expect([lists.open(placeOf(A, null), ['101', '104']), task()]).toEqual([true, null])
  // One that is closed in HRS is not on offer.
  expect([lists.open(placeOf(A, '99'), ['101', '104']), task()]).toEqual([true, null])
  expect([lists.open(placeOf(A, '101'), ['101', '104']), task()]).toEqual([true, '101'])
  expect([lists.open(placeOf(A, '104'), ['101', '104']), task()]).toEqual([true, '101'])
})

test('every customer has a list of its own, and documents are read for one at a time', async () => {
  const { lists, calls, files, answer, read, names } = start()
  void lists.choose('claude', placeOf(A, '101'))
  // From the press on there is something to see. On a phone the documents are on their way for a while.
  expect([lists.get()[A].reading, readingFor(lists.get())]).toEqual([[], A])
  void lists.choose('claude', placeOf(A, '101'))
  await files('plan.docx')
  expect(lists.get()[A].reading).toEqual(['plan.docx'])
  void lists.choose('claude', placeOf(A, '101'))
  void lists.choose('claude', placeOf(B, '102'))
  expect(calls).toEqual(['files', 'read plan.docx'])
  expect(Object.keys(lists.get())).toEqual([A])
  await answer(found('Launch page'))
  expect(readingFor(lists.get())).toBe('')
  await read(placeOf(B, '102'), 'Data model')
  expect([names(A), names(B)]).toEqual([['Launch page'], ['Data model']])
  lists.discard(A)
  expect([names(A), names(B)]).toEqual([undefined, ['Data model']])
})

test('a list stays until other tasks were found, and what was said about documents does not stay with it', async () => {
  const { lists, files, answer, read, names } = start()
  const other = () => void lists.choose('claude', placeOf(A, '101')), seen = () => [names(A), lists.get()[A].problem, lists.get()[A].reading]
  await read(placeOf(A, '101'), 'Launch page')
  // The window that chooses files is closed again.
  other()
  expect(seen()).toEqual([['Launch page'], '', []])
  await files()
  expect(seen()).toEqual([['Launch page'], '', null])
  for (const [say, words] of [
    [found(), /^No tasks found in these documents\.$/], [{ plan: { ...(found() as { plan: Plan }).plan, note: 'Pictures in plan.docx were not read.' } }, /^No tasks found in these documents\. Pictures in plan\.docx were not read\.$/], [{ paper: 'old.doc', why: 'old' }, /has an old format/], [{ problem: 'limit' }, /^Claude is at its limit\.$/], [Error('fetch failed'), /^The documents could not be read\./]
  ] as const) {
    other()
    expect(seen()).toEqual([['Launch page'], '', []])
    await files('old.doc')
    await answer(say)
    expect(seen()).toEqual([['Launch page'], expect.stringMatching(words), null])
  }
  lists.leave(A)
  expect([lists.open(placeOf(A, '101'), ['101']), ...seen()]).toEqual([true, ['Launch page'], '', null])
  await read(placeOf(A, '101'), 'Newsletter')
  expect(seen()).toEqual([['Newsletter'], '', null])
})

test('why nothing was found is said once, also when nobody looked at that moment', async () => {
  const { lists, files, answer, read, names } = start(), here = placeOf(A, '101')
  const fail = async () => { void lists.choose('claude', here); await files('scan.pdf'); await answer({ problem: 'limit' }) }
  const opens = () => [lists.open(here, ['101']), names(A), lists.get()[A]?.problem]
  await fail()
  // It waits like a list: for its own customer and project.
  expect(lists.open(placeOf(B, '102'), ['102'])).toBe(false)
  lists.leave(B)
  expect(lists.open(placeOf(A, '104'), ['104'])).toBe(false)
  expect(opens()).toEqual([true, undefined, 'Claude is at its limit.'])
  // After it was on the screen it is old, and without tasks there is no list.
  lists.leave(A)
  expect([...opens(), lists.get()]).toEqual([false, undefined, undefined, {}])
  // The tasks of the documents before stay, and it is said beside them.
  await read(here, 'Launch page')
  await fail()
  expect(opens()).toEqual([true, ['Launch page'], 'Claude is at its limit.'])
  lists.leave(A)
  expect(opens()).toEqual([true, ['Launch page'], ''])
})

test('what was stopped does not come back', async () => {
  const { lists, calls, files, answer } = start()
  void lists.choose('claude', placeOf(A, '101'))
  await files('plan.docx')
  lists.stop(A)
  expect(calls.at(-1)).toBe('stop')
  await answer(found('Launch page'))
  expect(lists.get()[A]).toEqual({ place: placeOf(A, '101'), plan: null, reading: null, problem: '' })
  // Stopped before the documents were there: nobody reads them.
  void lists.choose('claude', placeOf(A, '101'))
  lists.stop(A)
  await files('plan.docx')
  expect(calls).toEqual(['files', 'read plan.docx', 'stop', 'files', 'stop'])
})

test('a discarded list leaves only its place on the screen, and the typed cap of one task is not the one of a list', async () => {
  const { lists, read } = start()
  await read({ customer: A, task: '101', epic: 'DEMO-2', cap: '99' }, 'Launch page')
  expect(lists.get()[A].place.cap).toBeNull()
  lists.put(A, ({ place }) => ({ place: { ...place, cap: '44' } }))
  lists.discard(A)
  expect(lists.get()[A]).toEqual({ place: { customer: A, task: '101', epic: 'DEMO-2', cap: null }, plan: null, reading: null, problem: '' })
  expect(Object.values(lists.get()).some(listWaits)).toBe(false)
  expect([lists.open(placeOf(A, '101'), ['101']), lists.get()]).toEqual([false, {}])
})

test('nothing is left for the next person', async () => {
  const { lists, calls, files, answer, read } = start()
  await read(placeOf(A, '101'), 'Launch page')
  void lists.choose('claude', placeOf(B, '102'))
  await files('offer.docx')
  const seen: number[] = [], leave = lists.subscribe(() => seen.push(Object.keys(lists.get()).length))
  lists.forget()
  expect([lists.get(), calls.at(-1), seen.at(-1)]).toEqual([{}, 'stop', 0])
  await answer(found('Data model'))
  lists.put(B, () => ({ problem: 'Too late.' }))
  expect(lists.get()).toEqual({})
  // The next one starts from the beginning.
  await read(placeOf(B, '102'), 'Reports')
  expect(Object.keys(lists.get())).toEqual([B])
  // Nothing is stopped when nothing is being read.
  leave()
  const count = [calls.length, seen.length]
  lists.forget()
  expect([calls.length, seen.length]).toEqual(count)
})

test('when a phone throws the page away the lists come back as they were left, and documents that were not read are chosen again', async () => {
  const before = start(), tries = new Map<string, MadeTask>([[triedKey(A, 'Portal', 'DEMO-1', 'Launch page'), { tried: true, issueKey: 'DEMO-90' }]])
  expect(before.lists.putAside(new Map())).toBe('')
  await before.read({ ...placeOf(A, '101'), epic: 'DEMO-2' }, 'Launch page', 'Sign-up form')
  before.lists.put(A, ({ plan }) => ({ plan: { ...changeRow(changeRow(plan!, 0, { hours: '12:30', notes: 'Two languages' }), 1, { added: true, on: true }), changed: true } }))
  const left = before.lists.get()[A]
  void before.lists.choose('claude', placeOf(B, '102'))
  await before.files('offer.docx')
  const kept = before.lists.putAside(tries)

  // The page is loaded again. Nobody waits for the engine any more, so it stops.
  const { calls, lists, read, names } = start(), again = new Map<string, MadeTask>()
  lists.takeBack(kept, again)
  expect([lists.get()[A], [...again]]).toEqual([left, [...tries]])
  expect(lists.get()[B]).toEqual({ place: placeOf(B, '102'), plan: null, reading: null, problem: 'The documents were not read to the end. Choose them again.' })
  expect(calls).toEqual(['stop'])
  expect([lists.open(placeOf(B, '102'), ['102']), lists.open(placeOf(A, '101'), ['101'])]).toEqual([true, true])
  await read(placeOf(B, '102'), 'Data model')
  expect([names(A), names(B)]).toEqual([['Launch page', 'Sign-up form'], ['Data model']])

  // Nothing is put aside after a sign-out, and only the tries when the lists are done.
  lists.forget()
  expect(lists.putAside(new Map())).toBe('')
  const next = start(), more = new Map<string, MadeTask>()
  next.lists.takeBack(lists.putAside(tries), more)
  expect([next.lists.get(), [...more], next.calls]).toEqual([{}, [...tries], []])
  // What another version of the page has written is left alone.
  for (const text of ['', 'null', '{}', '{"lists":{}}']) next.lists.takeBack(text, more)
  expect([next.lists.get(), more.size]).toEqual([{}, 1])
})
