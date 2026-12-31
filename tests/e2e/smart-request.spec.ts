// Pure unit test: npx playwright test tests/e2e/smart-request.spec.ts
// The lists behind one click on the Log screen. All names are invented.
import { expect, test } from '@playwright/test'
import { missingHours } from '../../src/missingHours'
import { change, checked, chooseTask, len, newBatch, pickers, pickTask, review } from '../../src/smartBatch'
import type { Route } from '../../src/smartLog'
import { fillRows, freeSlot, meetingRows, type ListRow } from '../../src/smartRequest'
import type { SmartDay } from '../../src/smartSlots'
import { buildSmartContext } from '../../src/smartV2Context'
import type { VMeeting } from '../../src/smartV2Types'

const month = '2026-12', today = '2026-12-23'
// HRS as it answers for December: nine hours from Sunday to Thursday.
const calendar = Array.from({ length: 31 }, (_, i) => {
  const date = `${month}-${String(i + 1).padStart(2, '0')}`
  return { date, minWorkLog: new Date(date).getUTCDay() > 4 ? 0 : 9, isHoliday: date === '2026-12-06' }
})
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme Labs', 'Website revamp', 'Design sync'), route(102, 'Northwind', 'Core platform', 'Triage'), route(103, 'Northwind', 'Core platform', 'Support')]
const at = (from: string, to: string, taskId = 900) => ({ taskId, from, to })

test('Fill lists exactly the missing days and hours of the month', () => {
  const logged = new Map(calendar.filter(d => d.minWorkLog).map(d => [d.date, 540]))
  logged.delete('2026-12-06') // a holiday
  logged.delete('2026-12-13')
  logged.delete('2026-12-17')
  logged.delete(today)
  for (const later of ['2026-12-24', '2026-12-27', '2026-12-28']) logged.delete(later)
  logged.set('2026-12-10', 360)
  logged.set('2026-12-22', 355)
  const found = missingHours(month, today, calendar, [], logged), rows = fillRows(found)
  expect(rows.map(r => [r.date, r.durationMinutes])).toEqual([['2026-12-10', 180], ['2026-12-13', 540], ['2026-12-17', 540], ['2026-12-22', 185]])
  // Nothing is chosen silently, and the usual note is there to be changed.
  expect(rows.every(r => !r.routeId && !r.from && !r.to && r.comment === 'שוטף')).toBe(true)

  const days: Record<string, SmartDay> = {
    '2026-12-10': { occupied: [at('09:00', '15:00')] }, '2026-12-13': 'free', '2026-12-17': 'free', '2026-12-22': { occupied: [at('08:00', '13:55')] }
  }
  const batch = checked(newBatch(rows, 'fill'), days, routes)
  expect(batch.items.map(it => [it.date, it.from, it.to, it.on])).toEqual([
    ['2026-12-10', '15:00', '18:00', true], ['2026-12-13', '09:00', '18:00', true], ['2026-12-17', '09:00', '18:00', true], ['2026-12-22', '13:55', '17:00', true]
  ])
  // The total on the button's side is the number the Log screen showed.
  expect(review(batch, routes).minutes).toBe(found.minutes)
  expect(batch.open).toBe(-1)
})

test('several reports of a missing day stand one behind the other, and random hours are drawn', () => {
  const days: Record<string, SmartDay> = { '2026-12-01': 'free', '2026-12-02': { occupied: [at('09:00', '12:00')] } }
  const half = (date: string, minutes: number, more: Partial<ListRow> = {}): ListRow => ({ date, from: '', to: '', comment: 'x', routeId: '', defaultHours: false, durationMinutes: minutes, ...more })
  const times = (rows: ListRow[], random?: () => number) => checked({ ...newBatch(rows, 'fill'), touched: true }, days, routes, random).items.map(it => `${it.date.slice(8)} ${it.from}-${it.to}`)
  const rows = [half('2026-12-01', 270), half('2026-12-01', 270), half('2026-12-02', 180), half('2026-12-02', 180)]
  expect(times(rows)).toEqual(['01 09:00-13:30', '01 13:30-18:00', '02 12:00-15:00', '02 15:00-18:00'])
  // One of them has its hours. The other one goes around it.
  expect(times([half('2026-12-01', 270), { ...half('2026-12-01', 0), from: '09:00', to: '11:00' }])).toEqual(['01 11:00-15:30', '01 09:00-11:00'])
  // Random hours are drawn, inside the day.
  const drawn = [half('2026-12-01', 120), half('2026-12-01', 60), half('2026-12-02', 120)].map(row => ({ ...row, turn: undefined }))
  const [one, two, three] = times(drawn, () => 0.6)
  expect(new Set([one, two, three]).size).toBe(3)
  for (const time of [one, two, three]) {
    expect(time.slice(3) >= '09:00' && time.slice(9) <= '18:00', time).toBe(true)
    expect(Number(time.slice(6, 8)) % 15, time).toBe(0)
  }
  expect(one).not.toBe('01 09:00-11:00')
  expect(one.slice(3) >= two.slice(9) || two.slice(3) >= one.slice(9)).toBe(true)
  // What does not fit beside the reports of the day lies over them, as little as possible. It never goes on after six.
  expect(times([half('2026-12-02', 480, { turn: undefined })])).toEqual(['02 10:00-18:00'])
  expect(times([half('2026-12-02', 480)])).toEqual(['02 10:00-18:00'])
  days['2026-12-03'] = { occupied: [at('10:00', '14:00', 101)] }
  for (const turn of [{ turn: undefined }, {}]) expect(times([half('2026-12-03', 300, { ...turn, routeId: 'r103' })])).toEqual(['03 13:00-18:00'])
  // Rather over another task than over its own.
  days['2026-12-06'] = { occupied: [at('09:00', '13:00', 101), at('13:00', '17:00', 103)] }
  expect(times([half('2026-12-06', 240, { routeId: 'r101' })])).toEqual(['06 14:00-18:00'])
  expect(times([half('2026-12-06', 240, { routeId: 'r103' })])).toEqual(['06 09:00-13:00'])
})

test('one answer gives every missing day its task, and a row can still differ', () => {
  const found = missingHours(month, '2026-12-04', calendar, [], new Map()), days = Object.fromEntries(found.empty.map(d => [d.date, 'free' as SmartDay]))
  let batch = checked(newBatch(fillRows(found), 'fill'), days, routes)
  const ask = pickers(batch, routes)
  expect(ask).toHaveLength(1)
  expect(ask[0]).toMatchObject({ key: '', name: '', count: 3, value: '' })
  // The tasks are offered in the order they came in, most used first.
  expect(ask[0].options.map(r => r.id)).toEqual(['r101', 'r102', 'r103'])
  expect(review(batch, routes).hint).toBe('Choose the task above.')

  batch = pickTask(batch, '', 'r102', routes)
  expect(review(batch, routes)).toMatchObject({ hint: '', minutes: found.minutes })
  batch = chooseTask(batch, 1, 'r101', routes)
  expect(batch.items.map(it => it.routeId)).toEqual(['r102', 'r101', 'r102'])
  // A later common answer leaves the row alone that was set by hand.
  expect(pickTask(batch, '', 'r103', routes).items.map(it => it.routeId)).toEqual(['r103', 'r101', 'r103'])
  batch = change(batch, (it, i) => (i === 0 ? { ...it, on: false } : it))
  expect(review(batch, routes).minutes).toBe(found.minutes - 540)
})

test('missing hours go after the reports of the day, and over them when the day has no other place', () => {
  const day = (...occupied: { taskId: number; from: string; to: string }[]): SmartDay => ({ occupied })
  expect(freeSlot('free', 540)).toEqual({ from: '09:00', to: '18:00' })
  expect(freeSlot(day(at('09:00', '15:00')), 180)).toEqual({ from: '15:00', to: '18:00' })
  expect(freeSlot(day(at('06:00', '08:30')), 390)).toEqual({ from: '09:00', to: '15:30' })
  // The first gap that is long enough, in whatever order HRS lists the reports.
  expect(freeSlot(day(at('12:00', '16:00'), at('09:00', '11:00')), 60)).toEqual({ from: '11:00', to: '12:00' })
  // Three hours fit nowhere in one piece: two of them are free, and one is over the report before them.
  expect(freeSlot(day(at('12:00', '16:00'), at('09:00', '11:00')), 180)).toEqual({ from: '15:00', to: '18:00' })
  // Never in the evening and never at night, also when the whole day is taken.
  expect(freeSlot(day(at('09:00', '22:30')), 120)).toEqual({ from: '09:00', to: '11:00' })
  expect(freeSlot(day(at('05:00', '20:00')), 540)).toEqual({ from: '09:00', to: '18:00' })
  expect(freeSlot(day(at('10:00', '15:00')), 600)).toEqual({ from: '08:00', to: '18:00' })
  // Over another task and not over its own.
  expect(freeSlot(day(at('09:00', '13:00', 101), at('13:00', '18:00', 102)), 120, 101)).toEqual({ from: '13:00', to: '15:00' })
  expect(freeSlot(day(at('09:00', '18:00', 101)), 540, 101)).toBeNull()
  // On a quarter of an hour, but rather beside the reports than on the quarter.
  expect(freeSlot(day(at('09:00', '16:07')), 60)).toEqual({ from: '16:15', to: '17:15' })
  expect(freeSlot(day(at('09:00', '16:07')), 113)).toEqual({ from: '16:07', to: '18:00' })
  expect(freeSlot(day(at('09:00', '17:07')), 120)).toEqual({ from: '16:00', to: '18:00' })
  for (const unclear of [undefined, 'occupied', 'unknown', 'holiday', 'pendingCheck'] as const) expect(freeSlot(unclear, 60)).toBeNull()
  expect(freeSlot(day(at('', '10:00')), 60)).toBeNull()
  expect(freeSlot('free', 0)).toBeNull()
  // A report without a clock takes no time slot.
  expect(freeSlot({ occupied: [{ taskId: 900, from: '', to: '', minutes: 240 }] }, 300)).toEqual({ from: '09:00', to: '14:00' })
})

test('a day that HRS did not confirm is listed but cannot be logged', () => {
  const rows = fillRows(missingHours(month, '2026-12-03', calendar, [], new Map()))
  const batch = pickTask(checked(newBatch(rows, 'fill'), { '2026-12-01': 'pendingCheck', '2026-12-02': 'free' }, routes), '', 'r101', routes)
  const seen = review(batch, routes)
  expect(seen.view.map(v => [v.it.date, v.day, v.blocked])).toEqual([['2026-12-01', 'pendingCheck', true], ['2026-12-02', 'free', false]])
  expect(seen.chosen.map(v => v.it.date)).toEqual(['2026-12-02'])
  // HRS did not answer at all: nothing can be logged by mistake.
  const none = checked(newBatch(rows, 'fill'), null, routes)
  expect(review(none, routes)).toMatchObject({ chosen: [], hint: 'Nothing here can be logged: these days are holidays, or HRS did not confirm them. Go back and try again.' })
})

test('meetings that are over and not reported become one row each', () => {
  const meeting = (date: string, from: string, to: string, subject: string, more: Partial<VMeeting> = {}): VMeeting =>
    ({ date, from, to, subject, logged: false, key: subject, ...more })
  const all = [
    meeting(today, '15:00', '16:00', 'Later today'),
    meeting(today, '09:00', '09:30', 'This morning'),
    meeting('2026-12-14', '13:00', '14:00', 'Planning', { customer: 'northwind' }),
    meeting('2026-12-14', '10:00', '11:00', 'Weekly review', { customer: 'Acme Labs' }),
    meeting('2026-12-10', '10:00', '11:00', 'Reported already', { logged: true }),
    meeting('2026-12-09', '10:00', '10:45', 'Call with Acme Labs'),
    meeting('2026-12-28', '10:00', '11:00', 'Next week'),
    meeting('2026-11-30', '10:00', '11:00', 'Last month'),
    meeting('2026-12-08', '10:00', '11:00', 'ab')
  ]
  const rows = meetingRows(month, { today, time: '12:00' }, all, routes)
  expect(rows.map(r => [r.date, r.from, r.to, r.comment, r.meeting])).toEqual([
    ['2026-12-08', '10:00', '11:00', 'Meeting ab', 'ab'],
    ['2026-12-09', '10:00', '10:45', 'Call with Acme Labs', 'Call with Acme Labs'],
    ['2026-12-14', '10:00', '11:00', 'Weekly review', 'Weekly review'],
    ['2026-12-14', '13:00', '14:00', 'Planning', 'Planning'],
    ['2026-12-23', '09:00', '09:30', 'This morning', 'This morning']
  ])
  // Known customer and its only task: filled in. Several tasks, or a name that only appears in the subject: offered.
  expect(rows.map(r => [r.routeId, r.customerName ?? '', r.candidateIds ?? []])).toEqual([
    ['', '', []], ['', 'Acme Labs', ['r101']], ['r101', 'Acme Labs', ['r101']], ['', 'Northwind', ['r102', 'r103']], ['', '', []]
  ])
  const batch = checked(newBatch(rows, 'meetings'), Object.fromEntries(rows.map(r => [r.date, 'free' as SmartDay])), routes)
  expect(batch.items.map(it => [it.from, it.to])).toEqual(rows.map(r => [r.from, r.to]))
  expect(batch.items.every(it => it.on)).toBe(true)
  expect(batch.items.reduce((sum, it) => sum + len(it), 0)).toBe(60 + 45 + 60 + 60 + 30)
  // One question for the two that name nobody, and one per customer.
  expect(pickers(batch, routes).map(g => [g.name, g.count])).toEqual([['', 2], ['Acme Labs', 2], ['Northwind', 1]])
})

test('a list is made from a fresh month, and an unclear month lists nothing', async () => {
  type Day = { date: string; minWorkLog: number; isHoliday: boolean; reports: { taskId: number; hours_HHMM: string }[] }
  const days: Day[] = calendar.map(d => ({ ...d, reports: d.minWorkLog && !d.isHoliday && d.date < '2026-12-22' ? [{ taskId: 101, hours_HHMM: '09:00' }] : [] }))
  const late = (reports: Day['reports']) => days.map(d => (d.date === '2026-12-21' ? { ...d, reports } : d))
  const context = (read: () => Promise<{ days?: Day[] } | null>, more: { live?: boolean; holidays?: () => Promise<Set<string>>; closed?: () => Set<string> | null } = {}) =>
    buildSmartContext({
      today, selected: today, routes, own: days, closed: more.closed ?? (() => new Set(['2026-12-20'])),
      open: () => ({ live: async () => more.live ?? true, timed: async () => [] }), holidays: more.holidays ?? (async () => new Set(['2026-12-22'])),
      read, dateKey: d => d.date, target: d => d.minWorkLog * 60, mission: () => null, clean: () => '', range: () => null, meetings: () => []
    })
  // The screen still shows 21 December as full; HRS knows that it is not. The 22nd is a holiday of the company calendar.
  const found = await context(async () => ({ days: late([{ taskId: 101, hours_HHMM: '03:30' }]) })).missing!(month)
  expect(found).toEqual({ empty: [], short: [{ date: '2026-12-21', target: 540, minutes: 210, missing: 330 }], minutes: 330 })
  const why = (read: Parameters<typeof context>[0], more?: Parameters<typeof context>[1]) => context(read, more).missing!(month).then(() => '', e => e.message)
  expect(await why(async () => ({ days: days.filter(d => d.date !== '2026-12-14') }))).toBe('HRS did not return 2026-12-14, so nothing was listed.')
  expect(await why(async () => ({ days: [...late([]), ...late([])] }))).toBe('HRS did not return 2026-12-21, so nothing was listed.')
  expect(await why(async () => null)).toContain('could not be read')
  expect(await why(async () => ({ days }), { holidays: () => Promise.reject(Error('offline')) })).toContain('holiday calendar')
  expect(await why(async () => ({ days }), { live: false })).toContain('HRS changed')

  // What a day will have is told only from a loaded month with a known holiday calendar.
  const { reported } = context(async () => null)
  expect(reported!('2026-12-21')).toEqual({ minutes: 540, target: 540 })
  expect(reported!('2026-12-20')).toEqual({ minutes: 540, target: 0 })
  expect(reported!('2026-11-20')).toBeNull()
  expect(context(async () => null, { closed: () => null }).reported!('2026-12-21')).toBeNull()
})
