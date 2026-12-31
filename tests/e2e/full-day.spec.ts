// Pure unit test: npx playwright test tests/e2e/full-day.spec.ts
// "3 hours" on a day that has no room for them. Whoever the day belongs to, the app never goes beyond six, and what it
// proposes can be saved. Hours that somebody names stay as they are. All names are invented.
import { expect, test } from '@playwright/test'
import { assertValidDay } from '../../src/dayIntegrity'
import { apart, checkEdit, exactForm, formOf, retimed } from '../../src/reportEditRow'
import { chooseTask, checked, draftRows, endAt, hhmm, mins, newBatch, pickTask, restOf, review, startAt, ticked, type Batch } from '../../src/smartBatch'
import type { Route } from '../../src/smartLog'
import type { ListRow } from '../../src/smartRequest'
import { checkDays, saveBatch, type SmartApi, type SmartRowFill } from '../../src/smartRun'
import type { SmartDay } from '../../src/smartSlots'
import { createSmartStore } from '../../src/smartStore'
import { hrsServer, type Held } from './hrs-server'

const DAY = '2026-12-14'
const route = (id: string, taskId: number, customerName: string, name: string, taskValue = String(taskId)): Route =>
  ({ id, taskId, taskValue, name, projectName: 'Portal', customerName, issue: '', alias: '', label: name })
// Two shared tasks stand on the HRS task of Acme.
const routes = [route('acme', 101, 'Acme', 'Support'), route('globex', 102, 'Globex', 'Review'), route('launch', 101, 'Acme', 'Launch page', 'pm-mission:launch'),
  route('intake', 101, 'Acme', 'Intake', 'pm-mission:intake')]
type Entry = { taskId?: number; from: string; to: string; minutes?: number; comment?: string; mission?: string }
const busy = (...entries: [taskId: number, from: string, to: string, more?: Partial<Entry>][]): SmartDay =>
  ({ occupied: entries.map(([taskId, from, to, more]) => ({ taskId, from, to, minutes: mins(to) - mins(from), comment: 'earlier', ...more })) })
const want = (routeId: string, hours: number, more: Partial<ListRow> = {}): ListRow =>
  ({ date: DAY, from: '', to: '', comment: 'שוטף', routeId, defaultHours: false, durationMinutes: hours * 60, ...more })
const list = (day: SmartDay, rows: ListRow[], random = () => 0) => checked(newBatch(rows), { [DAY]: day }, routes, random)
/** What a person sees of each row, and whether it can be logged. */
const seen = (batch: Batch) => review(batch, routes).view.map(({ it, bad, off, twice, over }) =>
  `${it.from}-${it.to}${it.on ? '' : ' off'} ${bad || off || (!over ? '' : twice ? 'twice' : 'over')}`.trim())
/** What is sent for it. */
async function sent(day: SmartDay, rows: ListRow[], change = (batch: Batch) => batch) {
  const store = createSmartStore(), fills: SmartRowFill[] = []
  const api: SmartApi = { inspect: async () => ({ [DAY]: day }), save: async fill => { fills.push(fill); return { saved: true } }, settle: async () => {}, account: () => 1, why: () => '' }
  store.set({ batch: newBatch(rows) })
  await checkDays(store, api, routes)
  store.set({ batch: change(store.get().batch!) })
  await saveBatch(store, api, routes)
  return fills.map(({ route: { id }, from, to, overlap, suggestedTime }) => [id, `${from}-${to}`, overlap ? 'over its task' : '', suggestedTime ? 'chosen' : ''].filter(Boolean).join(' '))
}

test('three hours on a full day stay before six and can be saved, for the same customer and for another one', async () => {
  for (const [name, day, ...results] of [
    ['another customer', busy([102, '09:00', '18:00']), '09:00-12:00 over'],
    ['the same customer', busy([101, '09:00', '18:00']), '09:00-12:00 twice'],
    ['both', busy([101, '09:00', '13:00'], [102, '13:00', '18:00']), '13:00-16:00 over'],
    ['only two hours are free', busy([101, '09:00', '16:00']), '15:00-18:00 twice'],
    ['one is free, the rest is of the other one', busy([101, '09:00', '14:00'], [102, '14:00', '17:00']), '15:00-18:00 over'],
    // The same hours of one task can only be a mistake.
    ['the same length', busy([101, '09:00', '12:00', { comment: 'שוטף, morning' }], [101, '12:00', '18:00']), '09:15-12:15 twice'],
    ['a task that HRS keeps without times', busy([101, '', '', { minutes: 540 }]), '09:00-12:00']
  ] as const) expect(seen(list(day, [want('acme', 3)])), name).toEqual(results)
  expect(await sent(busy([101, '09:00', '18:00']), [want('acme', 9)])).toEqual([])
  expect(await sent(busy([101, '09:00', '18:00']), [want('globex', 9)])).toEqual(['globex 09:00-18:00 chosen'])
  for (const day of [busy([101, '09:00', '18:00']), busy([101, '', '', { minutes: 540 }])]) {
    const [own] = await sent(day, [want('acme', 3)]), [from, to] = own.split(' ')[1].split('-')
    expect(own).toMatch(/^acme \S+ over its task chosen$/)
    expect(from >= '09:00' && to <= '18:00' && mins(to) - mins(from) === 180).toBe(true)
  }
})

test('several reports of a full day all stay before six', async () => {
  const day = busy([101, '09:00', '18:00'])
  expect(seen(list(day, [want('acme', 3), want('globex', 3), want('acme', 3, { comment: 'mail' })]))).toEqual(['09:00-12:00 twice', '12:00-15:00 over', '15:00-18:00 twice'])
  // Together they are longer than the day.
  for (const text of seen(list(day, [want('acme', 5), want('globex', 5), want('acme', 4)]))) {
    const [, from, to] = /^(\d\d:\d\d)-(\d\d:\d\d) /.exec(text) ?? []
    expect(from >= '09:00' && to <= '18:00', text).toBe(true)
    expect(text).not.toContain('off')
  }
})

test('a task that is chosen later moves its report away from its own hours when the day has room', () => {
  const day = busy([101, '09:00', '12:00'], [102, '13:00', '18:00']), open = want('', 3)
  const first = list(day, [open, { ...open, date: '2026-12-15' }])
  expect(seen({ ...first, days: { [DAY]: day, '2026-12-15': 'free' } })[0]).toMatch(/off/)
  const [text] = seen({ ...pickTask({ ...first, days: { [DAY]: day, '2026-12-15': 'free' } }, '', 'acme', routes) })
  expect(text).toBe('12:00-15:00 over')
  // By hand it is the same.
  const single = list(day, [open])
  expect(seen(chooseTask(single, 0, 'globex', routes))[0]).toBe('10:00-13:00 over')
  // What somebody set by hand stays where it is, and lies over its own task only when the day has no other place.
  const at = (day: SmartDay, routeId = 'acme') => { const [it] = list(day, [open]).items; return seen(chooseTask({ ...list(day, [open]), items: [endAt(startAt(it, '09:30'), '12:30')] }, 0, routeId, routes))[0] }
  expect(at(day)).toBe('09:30-12:30 off overlaps same task in HRS')
  expect(at(day, 'globex')).toBe('09:30-12:30 over')
  expect(at(busy([101, '09:00', '12:00'], [101, '12:00', '18:00']))).toBe('09:30-12:30 twice')
  expect(at(busy([101, '09:00', '16:00'], [102, '16:00', '18:00']))).toBe('09:30-12:30 twice')
})

test('the missing hours look for another place when their task turns out to be the one that is there, also after a change in words', () => {
  const day = busy([102, '09:00', '13:30'], [101, '13:30', '16:00']), row = want('', 3, { date: DAY })
  // From 13:30 on there is no free place for three hours, so they lie over the others as little as possible.
  const first = checked(newBatch([row], 'fill'), { [DAY]: day }, routes), again = checked(newBatch(draftRows(first)!, 'fill'), { [DAY]: day }, routes)
  for (const batch of [first, again]) {
    expect(seen(batch)).toEqual(['15:00-18:00 choose task'])
    expect(seen(pickTask(batch, '', 'globex', routes))).toEqual(['15:00-18:00 over'])
    expect(seen(pickTask(batch, '', 'acme', routes))).toEqual(['09:00-12:00 over'])
  }
})

test('after a stop the rest of a list can still be logged, because named hours are saved first', async () => {
  const rows = [want('acme', 8), want('acme', 3, { from: '09:00', to: '12:00', durationMinutes: undefined, comment: 'review' }), want('globex', 1, { date: '2026-12-15' })]
  const store = createSmartStore(), held: Record<string, SmartDay> = { [DAY]: 'free', '2026-12-15': 'free' }, tried: string[] = []
  let works = false
  const api: SmartApi = { inspect: async () => held, settle: async () => {}, account: () => 1, why: () => '', save: async ({ route: { id, taskId }, date, from, to }) => {
    tried.push(`${id} ${from}-${to}`)
    if (tried.length === 2 && !works) return { saved: false, warning: 'HRS did not accept it.' }
    const was = held[date]
    held[date] = { occupied: [...typeof was === 'object' ? was.occupied : [], { taskId, from, to, minutes: mins(to) - mins(from), comment: 'saved' }] }
    return { saved: true }
  } }
  store.set({ batch: newBatch(rows) })
  await checkDays(store, api, routes)
  expect(seen(store.get().batch!).slice(0, 2)).toEqual(['10:00-18:00 twice', '09:00-12:00 twice'])
  await saveBatch(store, api, routes)
  expect(tried).toEqual(['acme 09:00-12:00', 'acme 10:00-18:00'])
  works = true
  store.set({ batch: restOf(store.get().batch!) })
  await checkDays(store, api, routes)
  expect(seen(store.get().batch!)[0]).toBe('10:00-18:00 twice')
  await saveBatch(store, api, routes)
  expect(tried.slice(2)[0]).toBe('acme 10:00-18:00')
  expect(store.get().batch?.note).toContain('saved.')
})

test('hours that somebody names stay as they are, and never lie over the same task', async () => {
  const named = { from: '10:00', to: '13:00', durationMinutes: undefined }
  expect(seen(list(busy([101, '09:00', '18:00']), [want('acme', 3, named)]))).toEqual(['10:00-13:00 off overlaps same task in HRS'])
  expect(seen(list(busy([102, '09:00', '18:00']), [want('acme', 3, named)]))).toEqual(['10:00-13:00 over'])
  expect(seen(list(busy([102, '09:00', '18:00']), [want('acme', 3, { ...named, from: '18:00', to: '21:00' })]))).toEqual(['18:00-21:00'])
  expect(seen(list('free', [want('acme', 3, named), want('acme', 3, { ...named, from: '12:00', to: '15:00' })]))).toEqual(['10:00-13:00 overlaps same task', '12:00-15:00 overlaps same task'])
  expect(await sent(busy([102, '09:00', '18:00']), [want('acme', 3, named)])).toEqual(['acme 10:00-13:00'])
})

test('hours that are typed into a row are taken also beside a report that HRS keeps without times', () => {
  const typed = (day: SmartDay, from: string) => { const batch = list(day, [want('acme', 3)]); return seen({ ...batch, items: [startAt(batch.items[0], from)] }) }
  expect(typed(busy([101, '', '', { minutes: 120 }]), '10:00')).toEqual(['10:00-13:00'])
  expect(typed(busy([101, '', '', { minutes: 120 }], [101, '09:00', '11:00']), '10:00')).toEqual(['10:00-13:00 overlaps same task in HRS'])
  expect(typed(busy([101, '', '', { minutes: 120 }], [101, '09:00', '11:00']), '11:00')).toEqual(['11:00-14:00'])
})

test('two shared tasks of one HRS task are no repeat, and an equal report is logged once more only after a tick', async () => {
  expect(await sent('free', [want('launch', 3), want('intake', 3)])).toEqual(['launch 09:00-12:00 chosen', 'intake 12:00-15:00 chosen'])
  const day = (more: Partial<Entry>) => busy([101, '09:00', '12:00', { comment: 'שוטף', ...more }])
  expect(seen(list(day({ mission: 'intake' }), [want('launch', 3)]))).toEqual(['12:00-15:00'])
  expect(seen(list(day({ mission: 'intake' }), [want('acme', 3)]))).toEqual(['12:00-15:00'])
  // Of the same shared task, or of one that is not known, it is looked at first.
  for (const more of [{ mission: 'launch' }, {}]) {
    const batch = list(day(more), [want('launch', 3)])
    expect(seen(batch)).toEqual(['12:00-15:00 off already in HRS'])
    expect(review(batch, routes).hint).toContain('already in HRS')
  }
  const again = (batch: Batch) => ({ ...batch, items: [ticked(review(batch, routes).view[0], true)] })
  expect(await sent(day({}), [want('launch', 3)])).toEqual([])
  const [once] = await sent(day({}), [want('launch', 3)], again)
  expect(once).toMatch(/^launch 1[2-5]:\d\d-1[5-8]:\d\d$/)
})

test('on any day a report shorter than the day is placed between nine and six and nothing keeps it from being saved', () => {
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = (n: number) => Math.floor(random() * n)
  for (let n = 0; n < 4000; n++) {
    const day = busy(...Array.from({ length: pick(5) }, (_, i): [number, string, string, Partial<Entry>] => {
      const from = 420 + 15 * pick(48), to = Math.min(1425, from + 15 * (1 + pick(30)))
      return [101 + pick(3), hhmm(from), hhmm(to), { comment: 'earlier ' + i }]
    }))
    const rows = Array.from({ length: 1 + pick(3) }, (_, i) => want(['acme', 'globex', 'launch'][pick(3)], (1 + pick(35)) / 4, { comment: 'work ' + i }))
    const batch = list(day, rows, random), text = JSON.stringify({ day, rows: batch.items })
    for (const { it, bad, off } of review(batch, routes).view) {
      expect(it.from >= '09:00' && it.to <= '18:00', text).toBe(true)
      expect(it.on && !bad && !off, text).toBe(true)
    }
  }
})

const held = (taskId: number, from: string, to: string, comment = 'plan'): Held => ({ taskId, from, to, comment })
test('HRS gets a report over its own task only with the mark that nobody named its hours', async () => {
  const all = held(101, '09:00', '18:00'), more = held(101, '09:00', '12:00', 'mail')
  const { server, read, save } = await hrsServer({ [DAY]: [all] })
  await expect(save(DAY, [all, more])).rejects.toThrow(/overlaps another report/)
  const guard = { ...await read(DAY), overlap: true }
  // The very same hours are never sent twice, and nothing else gets into the snapshot.
  await expect(save(DAY, [all, { ...all, comment: 'mail' }], guard)).rejects.toThrow(/overlaps another report/)
  await expect(save(DAY, [all, more], { ...guard, other: true } as never)).rejects.toThrow()
  expect(server.posts).toHaveLength(0)
  expect(await save(DAY, [all, more], guard)).toBe(true)
  expect(server.days[DAY]).toEqual([all, more])
  // What lies over its own task can be made shorter where it is, and nothing else about its hours.
  for (const [from, to] of [['08:30', '12:00'], ['09:00', '12:30'], ['14:00', '15:00'], ['09:00', '18:00']])
    await expect(save(DAY, [all, { ...more, from, to }]), `${from}-${to}`).rejects.toThrow(/overlaps another report/)
  expect(await save(DAY, [all, { ...more, to: '11:00' }])).toBe(true)
  expect(await save(DAY, [{ ...all, to: '17:00' }, { ...more, to: '11:00' }])).toBe(true)
  // It never ends at the very hours of the other one.
  await expect(save(DAY, [{ ...all, to: '11:00' }, { ...more, to: '11:00' }])).rejects.toThrow(/overlaps another report/)
  expect(server.posts).toHaveLength(3)
})

test('a saved report that becomes longer ends at six and begins earlier', () => {
  const row = (taskId: number, from: string, to: string, comment = 'design') => ({ taskId, taskName: 'Task ' + taskId, projectInstance: 'Portal', comment, reporting_from: 'HOME',
    hours_HHMM: hhmm(mins(to) - mins(from)), from, to })
  const at = (from: string, to: string) => ({ from, to })
  for (const [was, now, named, result] of [
    [at('15:00', '18:00'), at('15:00', '19:00'), false, { ...at('14:00', '18:00'), chosen: true }],
    [at('09:00', '12:00'), at('09:00', '13:00'), false, { ...at('09:00', '13:00'), chosen: true }],
    [at('16:00', '20:00'), at('16:00', '21:00'), false, { ...at('16:00', '21:00'), chosen: true }],
    [at('15:00', '18:00'), at('15:00', '19:00'), true, { ...at('15:00', '19:00'), chosen: false }],
    [at('15:00', '18:00'), at('15:00', '18:00'), false, { ...at('15:00', '18:00'), chosen: false }],
    [at('20:00', '00:00'), at('20:00', '23:00'), false, { ...at('20:00', '23:00'), chosen: true }],
    [at('', ''), at('', ''), false, { ...at('', ''), chosen: false }]
  ] as const) expect(retimed(was, now, named)).toEqual(result)

  // Over another report of its task it is saved when the app chose the hours, and refused when somebody typed them.
  const rows = [row(101, '12:00', '15:00', 'call'), row(101, '15:00', '18:00'), row(102, '09:00', '12:00')]
  const exact = { was: { at: 1, of: 3, taskId: 101, minutes: 180, comment: 'design' }, from: '', to: '', minutes: 240, comment: '', option: '' }
  const form = { ...exactForm(rows[1], exact), option: 'hrs:101' }
  expect(form).toMatchObject(at('14:00', '18:00'))
  // Until midnight is the evening, too.
  const night = { ...row(101, '20:00', '23:00'), to: '00:00', hours_HHMM: '04:00' }
  expect(exactForm(night, { ...exact, minutes: 180 })).toMatchObject(at('20:00', '23:00'))
  expect(checkEdit(DAY, rows, 1, form, null)).toMatchObject({ change: null, problem: 'This time overlaps another report of the same HRS task (12:00–15:00).' })
  expect(checkEdit(DAY, rows, 1, form, null, true)).toMatchObject({ problem: '', change: { from: '14:00', hours: '04:00', overlap: true } })
  expect(checkEdit(DAY, rows, 1, { ...form, from: '12:00', to: '15:00' }, null, true).change).toBeNull()
  // As long as the day has a place for it, it leaves its own task alone: the nearest one, never a report over another.
  const free = [row(101, '09:00', '11:00'), row(101, '11:00', '13:00', 'call')], longer = exactForm(free[0], { ...exact, was: { ...exact.was, at: 0, of: 2, minutes: 120 }, minutes: 180 })
  expect(longer).toMatchObject(at('09:00', '12:00'))
  expect(checkEdit(DAY, free, 0, { ...longer, option: 'hrs:101' }, null, true)).toMatchObject({ change: null, problem: 'This time overlaps another report of the same HRS task (11:00–13:00).' })
  const moved = apart(longer, free, 0, 101)
  expect(moved).toMatchObject(at('13:00', '16:00'))
  expect(checkEdit(DAY, free, 0, { ...moved, option: 'hrs:101' }, null, true).change).toMatchObject({ from: '13:00', hours: '03:00' })
  expect(checkEdit(DAY, free, 0, { ...moved, option: 'hrs:101' }, null, true).change).not.toHaveProperty('overlap')
  expect(apart(at('14:00', '17:00'), [row(101, '14:00', '16:00'), row(101, '16:00', '18:00', 'call'), row(102, '09:00', '11:00')], 0, 101)).toEqual(at('13:00', '16:00'))
  // Beside another customer, on a day without another place, and in the evening nothing moves.
  expect(apart(at('09:00', '12:00'), free, 0, 102)).toEqual(at('09:00', '12:00'))
  expect(apart(at('14:00', '18:00'), rows, 1, 101)).toEqual(at('14:00', '18:00'))
  expect(apart(at('19:00', '22:00'), [row(101, '19:00', '21:00'), row(101, '21:00', '22:00', 'call')], 0, 101)).toEqual(at('19:00', '22:00'))
  // Without an overlap nothing is marked.
  expect(checkEdit(DAY, rows.slice(1), 0, form, null, true).change).toEqual({ hours: '04:00', comment: 'design', from: '14:00' })
  // Two reports that lie over each other can be made shorter.
  const over = [row(101, '09:00', '13:00', 'call'), row(101, '10:00', '14:00')]
  expect(checkEdit(DAY, over, 1, { ...formOf(over[1], 'hrs:101'), to: '12:00' }, null)).toMatchObject({ problem: '' })
  expect(checkEdit(DAY, over, 1, { ...formOf(over[1], 'hrs:101'), to: '15:00' }, null).change).toBeNull()
  expect(() => assertValidDay([over[0], { ...over[1], from: '09:00', to: '13:00' }], over)).toThrow(/overlaps/)
})
