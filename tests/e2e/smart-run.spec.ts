// Pure unit test: npx playwright test tests/e2e/smart-run.spec.ts
// Saving one report after another, without a window. All names are invented.
import { expect, test } from '@playwright/test'
import { changedSince } from '../../src/dayIntegrity'
import { checked, chooseTask, newBatch, pickTask, restOf, review, unsent } from '../../src/smartBatch'
import type { AliasBook } from '../../src/smartCustomerAliases'
import type { Route } from '../../src/smartLog'
import type { ListRow } from '../../src/smartRequest'
import { checkDays, saveBatch, saveDraft, settleDay, type SaveAnswer, type SmartApi, type SmartRowFill } from '../../src/smartRun'
import { barText, createSmartStore, ownerAfter, progress, unsaved, working, type Preview } from '../../src/smartStore'

const route = (taskId: number, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName: 'Website revamp', customerName: 'Acme Labs', issue: '', alias: '', label: name })
const routes = [route(101, 'Design sync'), route(102, 'Triage')]
const dates = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']
const row = (date: string): ListRow => ({ date, from: '09:00', to: '12:00', comment: 'שוטף', routeId: 'r101', defaultHours: false })
const saved: SaveAnswer = { saved: true }

// In another year the app writes the year behind a date. "Now" is a day in the year of the dates above.
const RealDate = Date
test.beforeAll(() => {
  globalThis.Date = class extends RealDate { constructor(...at: unknown[]) { super(...(at.length ? at : ['2026-12-23T12:00:00']) as [string]) } } as DateConstructor
})
test.afterAll(() => { globalThis.Date = RealDate })

/** The app as the loop sees it. `answer` decides what happens to each report. */
function fake(answer: (fill: SmartRowFill, n: number) => SaveAnswer | Promise<SaveAnswer> = () => saved) {
  const it = { account: 1, sent: [] as SmartRowFill[], settled: 0 }
  const api: SmartApi = {
    inspect: async days => Object.fromEntries(days.map(d => [d, 'free' as const])),
    async save(fill, account) {
      expect(account).toBe(1)
      it.sent.push(fill)
      return answer(fill, it.sent.length)
    },
    async settle() { it.settled++ },
    account: () => it.account,
    why: () => 'The HRS account changed.'
  }
  return { it, api }
}
async function list(api: SmartApi, rows = dates.map(row)) {
  const store = createSmartStore()
  store.set({ sentence: 'Acme 9-12 all week', batch: newBatch(rows) })
  await checkDays(store, api, routes)
  return store
}
const stats = (store: ReturnType<typeof createSmartStore>) => Object.values(store.get().batch?.stat ?? {})

test('five of five are saved in order, with the tasks that were reviewed', async () => {
  const shown: string[] = [], known = [...routes]
  const { it, api } = fake(async () => { known.length = 0; return saved })
  const store = await list(api)
  store.subscribe(() => shown.push(progress(store.get())))
  expect(unsaved(store.get())).toBe(true)
  // The task list of the app is emptied while the loop runs, as when Smart Log is not on screen.
  const run = saveBatch(store, api, known)
  expect(working(store.get())).toBe(true)
  await run
  expect(it.sent.map(f => [f.date, f.route.taskId, f.from, f.to, f.comment])).toEqual(dates.map(d => [d, 101, '09:00', '12:00', 'שוטף']))
  // The app may take over the result of each report before the next one.
  expect(it.settled).toBe(5)
  expect(stats(store)).toEqual(Array(5).fill('saved'))
  expect(store.get()).toMatchObject({ busy: '', sentence: '', error: '', batch: { phase: 'done', note: 'All 5 reports saved.' } })
  expect(unsaved(store.get())).toBe(false)
  expect(barText(store.get())).toEqual({ text: '5 reports saved', tone: 'ok' })
  expect([...new Set(shown)].slice(0, 5)).toEqual([1, 2, 3, 4, 5].map(n => `Saving ${n} of 5…`))
})

test('a report is sent once, however often the button is pressed', async () => {
  const { it, api } = fake(() => new Promise(done => setTimeout(done, 5, saved))), store = await list(api)
  await Promise.all([saveBatch(store, api, routes), saveBatch(store, api, routes), saveBatch(store, api, routes)])
  await saveBatch(store, api, routes) // the finished list
  expect(it.sent.map(f => f.date)).toEqual(dates)

  const one = fake(() => new Promise(done => setTimeout(done, 5, saved))), draft = createSmartStore()
  draft.set({ sentence: 'Acme 9-12', draft: { comment: '' } as Preview })
  const fill = { route: routes[0], date: dates[0], from: '09:00', to: '12:00', comment: ' ' }
  await Promise.all([saveDraft(draft, one.api, fill), saveDraft(draft, one.api, fill)])
  await saveDraft(draft, one.api, fill)
  expect(one.it.sent).toEqual([{ ...fill, comment: 'שוטף' }])
  expect(draft.get()).toMatchObject({ saved: 'Report saved.', sentence: '', draft: null, busy: '' })
})

for (const [name, reply] of [
  ['says so', () => ({ saved: false, warning: 'HRS_PENDING_VERIFICATION: No answer.' })],
  ['is lost', () => { throw Error('Connection closed') }]
] as [string, () => SaveAnswer][]) {
  test(`an unclear answer that ${name} stops the list and is never offered again`, async () => {
    const { it, api } = fake((_fill, n) => (n === 3 ? reply() : saved)), store = await list(api)
    await saveBatch(store, api, routes)
    expect(it.sent).toHaveLength(3)
    expect(stats(store)).toEqual(['saved', 'saved', 'check HRS', 'not sent', 'not sent'])
    const batch = store.get().batch!
    expect(batch.note).toContain('This is checked by itself')
    expect(batch.note).toContain('Saved 2 of 5')
    expect(batch.note).not.toMatch(/All|HRS_PENDING/)
    expect(barText(store.get())).toEqual({ text: '2 of 5 saved, open for details', tone: 'warn' })
    // Neither the saved days nor the unclear one come back, and the sentence stays because it is not done.
    expect(unsent(batch).map(r => r.date)).toEqual(dates.slice(3))
    expect(store.get().sentence).toBe('Acme 9-12 all week')
    expect(unsaved(store.get())).toBe(true)

    const draft = createSmartStore(), one = fake(reply)
    draft.set({ sentence: 'Acme 9-12', draft: { comment: 'x' } as Preview })
    const fill = { route: routes[0], date: dates[0], from: '09:00', to: '12:00', comment: 'slides' }
    await saveDraft(draft, one.api, fill)
    await saveDraft(draft, one.api, fill)
    expect(one.it.sent).toHaveLength(1)
    expect(draft.get()).toMatchObject({ unsure: true, saved: '', busy: '' })
    expect(draft.get().error).toContain('not clear yet whether this report')
  })
}

const pending = (): SaveAnswer => ({ saved: false, warning: 'HRS_PENDING_VERIFICATION: No answer.' })
const NOT_THERE = { committed: false, other: false }, THERE = { committed: true, other: false }, OTHER = { committed: false, other: true }

test('after its day was checked, a report that HRS did not confirm is saved, or can be logged', async () => {
  const report = async () => {
    const store = createSmartStore(), one = fake((_fill, n) => (n === 1 ? pending() : saved)), fill = { route: routes[0], date: dates[1], from: '09:00', to: '12:00', comment: 'slides' }
    store.set({ sentence: 'Acme 9-12', draft: { comment: 'slides', dateField: dates[1] } as Preview })
    await saveDraft(store, one.api, fill)
    // Another day says nothing about this one.
    settleDay(store, dates[0], THERE)
    expect(store.get()).toMatchObject({ unsure: true, error: expect.stringContaining('checked by itself') })
    return { store, one, again: () => saveDraft(store, one.api, fill) }
  }
  const missing = await report()
  settleDay(missing.store, dates[1], NOT_THERE)
  expect(missing.store.get()).toMatchObject({ unsure: false, error: 'HRS did not save this report. You can log it now.', sentence: 'Acme 9-12' })
  await missing.again()
  expect(missing.one.it.sent).toHaveLength(2)
  expect(missing.store.get()).toMatchObject({ saved: 'Report saved.', draft: null })
  const there = await report()
  settleDay(there.store, dates[1], THERE)
  expect(there.store.get()).toMatchObject({ unsure: false, saved: 'Report saved.', sentence: '', draft: null, error: '' })
  // Somebody changed the day in HRS as well. This report may be in it, so it is not sent once more.
  const changed = await report()
  settleDay(changed.store, dates[1], OTHER)
  expect(changed.store.get()).toMatchObject({ unsure: true, error: 'HRS has something else for Mon 14 Dec. If this report is missing there, write it again.' })
  await changed.again()
  expect(changed.one.it.sent).toHaveLength(1)
})

test('after its day was checked, a list that stopped there goes on with exactly the days that HRS does not have', async () => {
  const stopped = async (at: number, rows = dates.map(row)) => {
    const { api } = fake((_fill, n) => (n === at ? pending() : saved)), store = await list(api, rows)
    await saveBatch(store, api, routes)
    return store
  }
  const missing = await stopped(3)
  settleDay(missing, dates[2], NOT_THERE)
  expect(stats(missing)).toEqual(['saved', 'saved', 'not saved', 'not sent', 'not sent'])
  expect(missing.get().batch!.note).toBe('HRS did not save the report of Tue 15 Dec. Saved 2 of 5. The later ones were not sent.')
  expect(unsent(missing.get().batch!).map(r => r.date)).toEqual(dates.slice(2))
  const there = await stopped(3)
  settleDay(there, dates[2], THERE)
  expect(there.get().batch!.note).toBe('HRS saved the report of Tue 15 Dec. Saved 3 of 5. The later ones were not sent.')
  expect(unsent(there.get().batch!).map(r => r.date)).toEqual(dates.slice(3))
  const last = await stopped(5), lost = await stopped(5)
  // The last one was sent, and nobody knows yet whether it is there.
  expect(last.get().batch!.note).toBe('Stopped at Thu 17 Dec. HRS did not answer, so it is not clear yet whether this report was saved. This is checked by itself. Saved 4 of 5.')
  settleDay(lost, dates[4], NOT_THERE)
  expect(lost.get().batch!.note).toBe('HRS did not save the report of Thu 17 Dec. Saved 4 of 5.')
  settleDay(last, dates[4], THERE)
  expect(last.get()).toMatchObject({ sentence: '', batch: { note: 'All 5 reports saved.' } })
  expect(unsaved(last.get())).toBe(false)
  const changed = await stopped(3)
  settleDay(changed, dates[2], OTHER)
  expect(changed.get().batch!.note).toBe('HRS has something else for Tue 15 Dec. If this report is missing there, write it again. Saved 2 of 5. The later ones were not sent.')
  expect(unsent(changed.get().batch!).map(r => r.date)).toEqual(dates.slice(3))
  // Of two reports of one day only the one without an answer is meant.
  const twice = await stopped(2, [row(dates[0]), { ...row(dates[0]), from: '13:00', to: '14:00' }])
  settleDay(twice, dates[0], NOT_THERE)
  expect(stats(twice)).toEqual(['saved', 'not saved'])
})

test('a report that moves is only to be removed on its old day once its row is in HRS', async () => {
  const was = (at: number) => ({ at, of: 5, taskId: 101, minutes: 180, comment: 'שוטף' }), rows = dates.map((date, at) => ({ ...row(date), moved: { date: '2026-12-06', was: was(at) } }))
  const due = (store: ReturnType<typeof createSmartStore>) => store.get().later.map(({ date, exact }) => `${date} ${exact!.map(edit => edit.was.at)}`)
  // The third one is not clear, so the two behind it were not sent.
  const { api } = fake((_fill, n) => (n === 3 ? pending() : saved)), store = await list(api, rows)
  store.set({ batch: { ...store.get().batch!, after: [{ date: '2026-12-07', instruction: '', selector: '', exact: [{ was: was(4), from: '', to: '14:00', minutes: 0, comment: '', option: '' }] }] } })
  await saveBatch(store, api, routes)
  expect(stats(store)).toEqual(['saved', 'saved', 'check HRS', 'not sent', 'not sent'])
  expect(due(store)).toEqual(['2026-12-07 4', '2026-12-06 0,1'])
  settleDay(store, dates[2], THERE)
  expect(due(store)).toEqual(['2026-12-07 4', '2026-12-06 0,1', '2026-12-06 2'])
  // "Continue" brings only the old places of its own rows, and the rest of the text was due already.
  store.set({ batch: restOf(store.get().batch!) })
  await checkDays(store, api, routes)
  await saveBatch(store, api, routes)
  expect(due(store)).toEqual(['2026-12-07 4', '2026-12-06 0,1', '2026-12-06 2', '2026-12-06 3,4'])
  expect(barText(store.get())).toEqual({ text: '2 reports saved. Next: Mon 7 Dec', tone: 'warn' })
  // The days wait while something else is typed. The × takes them away, and brings them back.
  store.clear({ sentence: 'Acme 9-12' })
  expect(due(store)).toHaveLength(4)
  expect(unsaved(store.get())).toBe(true)
  store.drop({ today: dates[0], day: dates[0] })
  expect(due(store)).toEqual([])
  store.restore(dates[0])
  expect(due(store)).toHaveLength(4)
})

test('a refused day stops the list, and only it and the later days can be tried again', async () => {
  const { it, api } = fake((_fill, n) => (n === 2 ? { saved: false, warning: 'The day is closed.' } : saved)), store = await list(api)
  await saveBatch(store, api, routes)
  expect(stats(store)).toEqual(['saved', 'not saved', 'not sent', 'not sent', 'not sent'])
  expect(store.get().batch!.note).toBe('Stopped at Mon 14 Dec 09:00: The day is closed. Saved 1 of 5. The later ones were not sent.')
  store.set({ batch: newBatch(unsent(store.get().batch!)) })
  await checkDays(store, api, routes)
  await saveBatch(store, api, routes)
  expect(it.sent.map(f => f.date)).toEqual([dates[0], dates[1], ...dates.slice(1)])
  expect(store.get().batch!.note).toBe('All 4 reports saved.')
})

test('a report that HRS refuses with a code is explained without it', async () => {
  const { api } = fake(() => ({ saved: false, warning: 'HRS rejected the save (400). Nothing was saved.' })), store = await list(api)
  await saveBatch(store, api, routes)
  expect(store.get().batch!.note).toMatch(/^Stopped at Sun 13 Dec 09:00: HRS rejected the save\. Nothing was saved\./)
})

test('every report of a list knows what its day has to hold just before it', async () => {
  const own = { occupied: [{ taskId: 102, from: '08:00', to: '08:30', minutes: 30, comment: 'mail' }, { taskId: 102, from: '', to: '', minutes: 60, comment: '' }] }
  const { it, api } = fake((_fill, n) => (n === 4 ? { saved: false, warning: 'The day is closed.' } : saved))
  const held = { ...api, inspect: async () => ({ [dates[0]]: own, [dates[1]]: 'free' as const, [dates[2]]: 'occupied' as const }) }
  const list = [row(dates[0]), { ...row(dates[0]), from: '13:00', to: '14:30' }, { ...row(dates[0]), from: '15:00', to: '15:20' }, row(dates[1]), row(dates[2])]
  const store = createSmartStore()
  store.set({ batch: { ...newBatch(list), kind: 'meetings' } })
  await checkDays(store, held, routes)
  await saveBatch(store, held, routes)
  // What the list saved itself is no change. The days that are left are read again when it goes on.
  expect(it.sent.map(f => f.due)).toEqual([[30, 60], [30, 60, 180], [30, 60, 180, 90], []])
  store.set({ batch: restOf(store.get().batch!) })
  await checkDays(store, held, routes)
  await saveBatch(store, held, routes)
  // HRS did not say how long the reports of the last day are: that is no reason to refuse it.
  expect(it.sent.slice(4).map(f => f.due)).toEqual([[], undefined])
  expect(changedSince(undefined, [30])).toBe(false)
  for (const now of [[30, 60], [60, 30]]) expect(changedSince([30, 60], now)).toBe(false)
  for (const now of [[], [30], [90], [30, 60, 60], [30, 120]]) expect(changedSince([30, 60], now)).toBe(true)
  expect(changedSince([], [60])).toBe(true)
})

test('a report that only waits its turn is asked again, and a warning does not stop the list', async () => {
  const { it, api } = fake((_fill, n) => (n === 2 ? { saved: false, warning: 'Another report is being saved.', wait: true }
    : n === 4 ? { saved: true, warning: 'Saved in HRS. Jira DEMO-7 stays as it is.' } : saved))
  const store = await list(api, dates.slice(0, 3).map(row))
  await saveBatch(store, api, routes)
  expect(it.sent.map(f => f.date)).toEqual([dates[0], dates[1], dates[1], dates[2]])
  expect(stats(store)).toEqual(['saved', 'saved', 'saved, warning'])
  expect(store.get().batch!.note).toBe('All 3 reports saved in HRS. Do not log them again. Needs attention: Tue 15 Dec 09:00: Jira DEMO-7 stays as it is.')
})

test('what comes by itself is part of the good news of one report, and a list says nothing of it', async () => {
  const later = 'Saved in HRS. Supabase gets it later.'
  const { api } = fake(() => ({ saved: true, later })), store = await list(api, dates.slice(0, 2).map(row))
  await saveBatch(store, api, routes)
  expect(stats(store)).toEqual(['saved', 'saved'])
  expect(store.get().batch!.note).toBe('All 2 reports saved.')
})

test('what waits for the person is said once for the whole list, and it stays when a day is settled later', async () => {
  const settings = 'Supabase gets it once it is connected in Settings.', jira = 'Jira gets it once it is connected again in Settings.', ask = 'Supabase does not take it yet. Ask an administrator.'
  for (const [later, says] of [
    [`Saved in HRS. ${settings}`, settings], [`Saved in HRS. ${ask}`, ask], [`Saved in HRS. Jira gets it later. ${ask}`, ask], [`Saved in HRS. ${jira} Supabase gets it later.`, jira], [`Saved in HRS. ${jira} ${settings}`, `${jira} ${settings}`]
  ]) {
    const { api } = fake(() => ({ saved: true, later })), store = await list(api, dates.slice(0, 2).map(row))
    await saveBatch(store, api, routes)
    expect(store.get().batch!.note).toBe(`All 2 reports saved. ${says}`)
  }
  const { api } = fake((_fill, n) => (n === 1 ? { saved: true, warning: 'Saved in HRS. Jira DEMO-7 stays as it is.' } : n === 2 ? { saved: true, later: `Saved in HRS. ${settings}` } : { saved: false, warning: 'HRS_PENDING_VERIFICATION' })), store = await list(api, dates.slice(0, 3).map(row))
  await saveBatch(store, api, routes)
  expect(store.get().batch!.note).toBe('Stopped at Tue 15 Dec. HRS did not answer, so it is not clear yet whether this report was saved. This is checked by itself. Saved 2 of 3. ' +
    `${settings} Already in HRS: Sun 13 Dec – Mon 14 Dec. Do not log them again. Needs attention: Sun 13 Dec 09:00: Jira DEMO-7 stays as it is.`)
  settleDay(store, dates[2], { committed: true, other: false })
  expect(store.get().batch!.note).toMatch(/^All 3 reports saved\. Supabase gets it once it is connected in Settings\. Already in HRS/)
})

test('another account stops the list before its next report and keeps no text', async () => {
  const { it, api } = fake((_fill, n) => { if (n === 2) it.account = 2; return saved }), store = await list(api)
  // What the app does at the moment it notices the other account.
  const clear = store.clear
  await saveBatch(store, { ...api, account: () => { if (it.account === 2 && store.get().batch) clear(); return it.account } }, routes)
  expect(it.sent.map(f => f.date)).toEqual(dates.slice(0, 2))
  expect(store.get()).toMatchObject({ sentence: '', batch: null, draft: null, busy: '' })
  expect(store.get().error).toBe('The HRS account changed. Saved before: Sun 13 Dec, Mon 14 Dec. ' +
    'Not saved: Tue 15 Dec, Wed 16 Dec, Thu 17 Dec.')
})

test('a new sign-in is the same person only when the app signed in again by itself', () => {
  const start = ownerAfter({ session: '', user: null, turn: 0 }, 'a1', null)
  expect(start.turn).toBe(0)
  // The saved user becomes known a moment later; signed out and back with the same session decides nothing.
  const known = ownerAfter(ownerAfter(start, 'a1', 'dana'), '', 'dana')
  expect(known).toEqual({ session: 'a1', user: 'dana', turn: 0 })
  expect(ownerAfter(known, 'a2', 'dana').turn).toBe(0)
  expect(ownerAfter(known, 'b1', 'noam').turn).toBe(1)
  expect(ownerAfter(known, 'b1', '').turn).toBe(1)
  expect(ownerAfter(ownerAfter(start, 'a1', ''), 'a2', '').turn).toBe(1)
  // Saving other credentials does not turn the signed-in person into someone else, nor someone else into them.
  const other = ownerAfter(known, 'a1', 'noam')
  expect(ownerAfter(other, 'b1', 'noam').turn).toBe(1)
})

test('a one-click request is handled once, and only real work counts as unsaved', async () => {
  const store = createSmartStore(), { api } = fake()
  expect([store.take(1), store.take(1), store.take(2), store.take(2)]).toEqual([true, false, true, false])
  // Clearing does not bring the last one back, and the numbers may start again for another account.
  store.clear()
  expect([store.take(2), store.take(1)]).toEqual([false, true])
  expect(unsaved(store.get())).toBe(false)
  // An untouched one-click list can be asked for again; one that was changed cannot be lost.
  store.set({ batch: newBatch(dates.map(d => ({ ...row(d), routeId: '' })), 'fill') })
  await checkDays(store, api, routes)
  expect(unsaved(store.get())).toBe(false)
  expect(review(store.get().batch!, routes).hint).toBe('Choose the task above.')
  await saveBatch(store, api, routes)
  expect(store.get().batch!.phase).toBe('edit')
  store.set({ batch: pickTask(store.get().batch!, '', 'r102', routes) })
  expect(unsaved(store.get())).toBe(true)
  store.clear()
  for (const work of [{ sentence: 'Acme' }, { refine: 'skip Monday' }, { draft: {} as Preview }]) {
    store.set(work)
    expect(unsaved(store.get())).toBe(true)
    store.clear()
  }
  // A sentence that was handed to the report editor is not unsaved work.
  store.set({ sentence: 'change Monday to 9-12', used: true })
  expect(unsaved(store.get())).toBe(false)
})

test('the answer about older days never changes a newer list', async () => {
  const store = createSmartStore()
  let answer = (_: Record<string, 'free'>) => {}
  const slow: SmartApi = { ...fake().api, inspect: () => new Promise(done => { answer = done }) }
  store.set({ batch: newBatch([row(dates[0])]) })
  const first = checkDays(store, slow, routes)
  const next = checked(newBatch([row(dates[1])]), { [dates[1]]: 'free' }, routes)
  store.set({ batch: next })
  answer({ [dates[0]]: 'free' })
  await first
  expect(store.get().batch).toBe(next)
})

test('one choice is enough for all days with the same unknown name', () => {
  const other: Route = { ...route(201, 'Support'), customerName: 'Northwind' }, all = [...routes, other]
  const unknown = (date: string, aliasSource: string): ListRow => ({ ...row(date), routeId: '', aliasSource })
  const days = Object.fromEntries(dates.map(d => [d, 'free' as const]))
  const rows = [...dates.slice(0, 3).map(d => unknown(d, 'Zephyr')), unknown(dates[3], 'Zephyr planning'), unknown(dates[4], 'Borealis')]
  const tasks = (batch: ReturnType<typeof newBatch>) => batch.items.map(it => it.routeId)
  const start = checked(newBatch(rows), days, all)
  expect(review(start, all).hint).toBe('Sun 13 Dec: choose task')
  // Nothing can be learned, for example without Supabase: rows with the same words follow, also when it is corrected.
  let batch = chooseTask(start, 0, 'r101', all)
  expect(tasks(batch)).toEqual(['r101', 'r101', 'r101', '', ''])
  batch = chooseTask(chooseTask(batch, 2, 'r201', all), 0, 'r102', all)
  expect(tasks(batch)).toEqual(['r102', 'r102', 'r201', '', ''])

  // With a name that is learned, a row with more words learns the customer and keeps its own choice of task.
  const learned: string[] = []
  const book = { ready: true, items: [], remember: (alias: string, customer: string) => { learned.push(alias + ' = ' + customer); return null }, forget: () => null } as unknown as AliasBook
  batch = chooseTask(start, 0, 'r102', all, book)
  expect(learned).toHaveLength(1)
  expect(tasks(batch).slice(0, 3)).toEqual(['r102', 'r102', 'r102'])
  expect(batch.items[4]).toMatchObject({ routeId: '', aliasSource: 'Borealis' })
  expect(batch.items[4].customerName).toBeUndefined()
})

// Words that come from another screen, such as "Log" beside a missing day in Botti.
const AT = () => ({ today: dates[4], day: dates[4] })
test('words from another screen take the place of what is written, which can be brought back', () => {
  const store = createSmartStore(), taken: string[] = []
  store.set({ sentence: 'Acme 9-12' })
  store.hand('Contoso 3 hours today', AT, () => taken.push('yes'))
  expect(store.get()).toMatchObject({ sentence: 'Contoso 3 hours today', cleared: { sentence: 'Acme 9-12' } })
  expect(taken).toEqual(['yes'])
})
test('while a report is saved, words from another screen wait for its end and stand beside its answer', async () => {
  let answer = (_: SaveAnswer) => {}
  const { api } = fake(() => new Promise(done => { answer = done })), taken: string[] = [], fill = { route: routes[0], date: dates[0], from: '09:00', to: '12:00', comment: 'slides' }
  const begin = () => {
    const store = createSmartStore()
    store.set({ sentence: 'Acme 9-12', draft: { comment: 'slides' } as Preview })
    const run = saveDraft(store, api, fill)
    store.hand('Contoso first', AT, () => taken.push('first'))
    store.hand('Contoso 3 hours', AT, () => taken.push('second'))
    return { store, run }
  }
  const good = begin()
  await expect.poll(() => String(answer)).not.toBe('(_) => {}')
  expect(good.store.get()).toMatchObject({ sentence: 'Acme 9-12', busy: 'save' })
  answer(saved); await good.run
  expect(good.store.get()).toMatchObject({ sentence: 'Contoso 3 hours', saved: 'Report saved.', draft: null, busy: '' })
  expect(taken).toEqual(['second'])
  // Only once: whatever is saved after that has nothing to do with these words.
  good.store.clear({ sentence: '' }); good.store.set({ busy: '' })
  expect(good.store.get().sentence).toBe('')

  // HRS refused it. The report and the reason stay, and nobody took the words.
  taken.length = 0
  const bad = begin()
  await new Promise(done => setTimeout(done)); answer({ saved: false, warning: 'HRS does not allow this day.' }); await bad.run
  expect(bad.store.get()).toMatchObject({ sentence: 'Acme 9-12', draft: { comment: 'slides' }, error: expect.stringContaining('not allow') })
  expect(taken).toEqual([])

  // Somebody else signed in meanwhile.
  const other = begin()
  other.store.unhand(); other.store.clear()
  expect([other.store.get().sentence, taken]).toEqual(['', []])
})
test('a list that is saved keeps its last word beside the words that waited', async () => {
  const { api } = fake(async () => saved), store = await list(api), run = saveBatch(store, api, routes)
  store.hand('Contoso 3 hours', AT)
  await run
  expect(store.get()).toMatchObject({ sentence: 'Contoso 3 hours', saved: 'All 5 reports saved.', batch: null, error: '' })
  const half = fake(async (_fill, n) => (n > 1 ? { saved: false, warning: 'No.' } : saved)), stopped = await list(half.api), going = saveBatch(stopped, half.api, routes)
  stopped.hand('Contoso 3 hours', AT)
  await going
  expect(stopped.get()).toMatchObject({ sentence: 'Acme 9-12 all week', batch: { phase: 'done' } })
})
