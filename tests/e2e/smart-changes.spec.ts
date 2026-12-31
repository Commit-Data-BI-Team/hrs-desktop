// Changing a draft and a report with words: time that goes from one customer to another, more and less, days, breaks, and what the local model
// may decide. Read without a window; the model is a stand-in whose answer goes through the app's own checks. All names are invented.
// Today is Sunday 27 December 2026.
import { expect, test } from '@playwright/test'
import { groundV2 } from '../../electron/ai/smartV2'
import { readEdit } from '../../src/reportEditDraft'
import type { Route } from '../../src/smartLog'
import { readSentence, reviseRows } from '../../src/smartRead'
import type { ListRow } from '../../src/smartRequest'
import type { SmartDay } from '../../src/smartSlots'
import { buildSmartContext } from '../../src/smartV2Context'

const today = '2026-12-27'
const route = (taskId: number, customerName: string, projectName: string, name: string, alias = ''): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias, label: name })
const routes = [route(101, 'בנק גלים', 'הגירה', 'בדיקות'), route(102, 'שירותי בריאות אורנים', 'מחסן', 'דוחות'), route(103, 'Acme', 'Website', 'Support'),
  route(104, 'Orchid Labs', 'Prototype', 'Review', 'OL'), route(105, 'Studio 54', 'Shop', 'Build')]
const calendar = Array.from({ length: 62 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)
  return { date, reports: [], isHoliday: false, minWorkLog: new Date(date).getUTCDay() > 4 ? 0 : 9 }
})
type Answer = Record<string, unknown> | null
/** null = the model is on and gives no answer; undefined = it is off. */
const world = { today, selected: today, routes, open: () => ({ live: async () => true, timed: async (_day: unknown, reports: unknown) => reports }), holidays: async () => new Set<string>(),
  read: async (a: string, b: string) => ({ days: calendar.filter(d => d.date >= a && d.date <= b) }), dateKey: (d: { date: string }) => d.date, target: (d: { minWorkLog: number }) => d.minWorkLog * 60,
  mission: () => null, clean: (r: { comment: string }) => r.comment, range: (r: { from?: string; to?: string }) => r.from ? { from: r.from, to: r.to } : null, own: calendar, closed: () => new Set<string>(), meetings: () => [] }
const reader = (answer?: Answer, known = routes) => ({ routes: known, ranked: known, ai: answer !== undefined, hear: async (text: string) => answer ? groundV2(answer, text) : undefined, ctx: buildSmartContext({ ...world, routes: known } as never) }) as never
type Row = { date: string; from: string; to: string; comment: string; routeId: string; durationMinutes?: number }
type Got = { kind: string; rows?: Row[]; draft?: Row & { dateField: string; warnings: string[]; fallback?: boolean }; ask?: { question: string; base: string; choices?: { label: string; answer: string }[] }; notice?: string }
const who = (row: { routeId?: string }) => ({ r101: 'גלים', r102: 'אורנים', r103: 'Acme', r104: 'Orchid', r105: 'Studio', r106: 'רימון', r107: 'Bank', r108: 'Release' })[row.routeId ?? ''] ?? '?'
const clock = (time: string) => Number(time.slice(0, 2)) + (time.slice(2) === ':00' ? '' : time.slice(2))
/** "24 9-12 גלים": the day, the hours, the customer, and the comment when it is not the usual one. */
const show = (rows: Row[]) => rows.map(row => [Number(row.date.slice(8)), row.from ? clock(row.from) + '-' + clock(row.to) : (row.durationMinutes ?? 0) + 'm', who(row), ...(row.comment === 'שוטף' ? [] : [row.comment])].join(' '))
const read = async (text: string, answer?: Answer) => await readSentence(text, reader(answer), () => true) as never as Got
async function draft(text: string, answer?: Answer): Promise<Row[]> {
  const got = await read(text, answer)
  if (got.rows) return got.rows
  if (!got.draft) throw Error(`"${text}" is no draft`)
  const { dateField, from, to, comment, routeId, durationMinutes } = got.draft
  return [{ date: dateField, from: from || '', to: to || '', comment, routeId, ...(from ? {} : { durationMinutes }) }]
}
/** The changed list, or the question that changes nothing. */
const change = async (first: string, text: string, answer?: Answer) => {
  const got = await reviseRows(text, await draft(first) as never, reader(answer), () => true) as never as Got
  return got.rows ? show(got.rows) : got.ask?.question ?? got.kind
}
const minutes = (rows: string[]) => rows.reduce((sum, line) => {
  const [, a, b = '0', c, d = '0'] = /^\d+ (\d+)(?::(\d+))?-(\d+)(?::(\d+))? /.exec(line) ?? [], m = /^\d+ (\d+)m /.exec(line)
  return sum + (m ? Number(m[1]) : (Number(c) - Number(a)) * 60 + Number(d) - Number(b))
}, 0)

// The day is over at six. Only an hour that is named, the evening and a report that is moved go beyond it.
test('what a change makes longer ends at six and begins earlier', async () => {
  for (const [first, text, ...want] of [
    ['24.12 Acme 15-18', 'add an hour', '24 14-18 Acme'], ['24.12 Acme 15-18', 'תוסיף שעה', '24 14-18 Acme'], ['24.12 Acme 15-18', 'make it 4 hours', '24 14-18 Acme'], ['24.12 Acme 15-18', '4 שעות', '24 14-18 Acme'],
    ['24.12 Acme 15-17:30', 'an hour more', '24 14:30-18 Acme'], ['24.12 Acme 9-17', 'add 2 hours', '24 8-18 Acme'], ['24.12 Acme 9-12', 'add an hour', '24 9-13 Acme'],
    ['24.12 Acme 9-12, Orchid Labs 13-17', 'add 2 hours to Orchid', '24 9-12 Acme', '24 12-18 Orchid'], ['24.12 Acme 9-12, Orchid Labs 13-18', 'Orchid 7 hours', '24 9-12 Acme', '24 11-18 Orchid'],
    ['Acme 15-18 from 21.12 to 23.12', 'add an hour to each day', '21 14-18 Acme', '22 14-18 Acme', '23 14-18 Acme'],
    // One that was in the evening before, and what the words say.
    ['24.12 Acme 16-20', 'add an hour', '24 16-21 Acme'], ['24.12 Acme 15-18', 'finish at 19:00', '24 15-19 Acme'], ['24.12 Acme 15-18', 'סיימתי ב-19', '24 15-19 Acme'], ['24.12 Acme 15-18', 'until 20:00', '24 15-20 Acme'],
    ['24.12 Acme 15-18', 'an hour later', '24 16-19 Acme'], ['24.12 Acme 15-18', 'תזיז שעה קדימה', '24 16-19 Acme'], ['24.12 Acme 9-12', 'start at 16', '24 16-19 Acme'], ['24.12 Acme 9-12', 'move it to 17:00', '24 17-20 Acme'], ['24.12 Acme 15-18', 'an hour and a half later', '24 16:30-19:30 Acme'], ['24.12 Acme 9-12', 'תזיז ל-17:00', '24 17-20 Acme'], ['24.12 Acme 15-18', '16-19', '24 16-19 Acme'],
    // The hours of one customer say nothing about another one.
    ['24.12 Acme 9-12, Orchid Labs 15-18', 'Acme until 20:00, Orchid 4 hours', '24 9-20 Acme', '24 14-18 Orchid'],
    // Neither does an evening report of another customer that ends at the same time.
    ['24.12 Acme 17-20, Orchid Labs 15-17', 'Orchid 5 hours', '24 13-18 Orchid', '24 17-20 Acme']
  ]) expect(await change(first, text), `${first} · ${text}`).toEqual(want)
})

test('a change looks at what HRS has on that day, and leaves the hours alone that somebody named', async () => {
  const D = '2026-12-24', busy = (...all: [number, string, string][]) => ({ [D]: { occupied: all.map(([taskId, from, to]) => ({ taskId, from, to })) } }), free = { [D]: 'free' as const }
  type Days = Record<string, SmartDay>
  const seen = (rows: ListRow[]) => rows.map(row => `${Number(row.date.slice(8))} ${row.from ? `${clock(row.from)}-${clock(row.to)}` : `${row.durationMinutes}m`}${row.suggested ? ' suggested' : ''}${row.loose ? ' loose' : ''}`)
  const on = async (days: Days | undefined, first: Partial<ListRow>, text: string, meetings: object[] = []) => {
    const base = { date: D, from: '15:00', to: '18:00', comment: 'שוטף', routeId: 'r103', defaultHours: false, ...first } as ListRow
    const got = await reviseRows(text, [base], { ...(reader() as object), ctx: buildSmartContext({ ...world, meetings: () => meetings } as never), days } as never, () => true)
    return got?.kind === 'rows' ? seen(got.rows) : got?.kind
  }
  const drawn = { from: '12:00', to: '14:00', suggested: true, loose: true }
  for (const [days, first, text, ...want] of [
    [free, {}, 'add an hour', '24 14-18 loose'], [undefined, {}, '4 hours', '24 14-18 loose'],
    // Somebody typed these hours, so the report stays as near to them as it can: over another customer, and beside its own task.
    [busy([104, '14:00', '15:00']), {}, 'add an hour', '24 14-18 loose'], [busy([103, '09:00', '15:00']), {}, 'תוסיף שעה', '24 240m'], [{ [D]: 'occupied' as const }, {}, '4 hours', '24 14-18 loose'],
    // The app chose these, so it looks for a better place.
    [busy([104, '15:00', '18:00']), drawn, 'make it 4 hours', '24 240m'], [busy([104, '16:00', '18:00']), drawn, 'make it 4 hours', '24 12-16 suggested loose'],
    [busy([104, '12:00', '18:00']), drawn, 'note: with Dana', '24 12-14 suggested loose'], [busy([104, '15:00', '18:00']), drawn, '9-12', '24 9-12'],
    [free, {}, 'then Orchid 2 hours', '24 15-18', '24 120m'], [free, { from: '16:00', to: '20:00' }, 'then Orchid 2 hours', '24 16-20', '24 120m'], [free, {}, 'and Orchid Labs 18-20', '24 15-18', '24 18-20'],
    // Named hours, also when only their distance is said.
    [free, {}, 'until 19', '24 15-19'], [free, {}, 'two hours later', '24 17-20'], [free, {}, 'שעה מאוחר יותר', '24 16-19'], [free, {}, 'סיימתי שעה באיחור', '24 15-19'], [free, {}, 'finished an hour after', '24 15-19'], [free, {}, 'שעתיים קדימה', '24 17-20'],
    // Inside the day the hours stay typed, and typed hours never lie over their own task. On another day the app chooses anew.
    [busy([103, '12:00', '14:00']), { from: '09:00', to: '12:00' }, 'add an hour', '24 9-13'],
    [free, drawn, 'change the date to 23.12', '23 120m'], [{ ...free, '2026-12-23': 'free' }, drawn, 'change the date to 23.12', '23 12-14 suggested loose'], [free, {}, 'change the date to 23.12', '23 15-18'],
    // The work is no hour of the evening.
    [free, {}, '4 hours, note: push to production', '24 14-18 loose']
  ] as [Days | undefined, Partial<ListRow>, string, ...string[]][]) expect(await on(days, first, text), `${JSON.stringify(first)} · ${text} · ${JSON.stringify(days)}`).toEqual(want)
  // A report of a meeting keeps the start of the meeting.
  expect(await on(free, { from: '17:00', to: '18:00', meeting: 'k1' }, 'it took 2 hours')).toEqual(['24 17-19'])
  // Two reports of one day that begin or end at the same time never take the marks of each other.
  const pair = [{ date: D, from: '12:00', to: '14:00', comment: 'שוטף', routeId: 'r104', defaultHours: false, suggested: true, loose: true }, { date: D, from: '12:00', to: '15:00', comment: 'שוטף', routeId: 'r103', defaultHours: false }] as ListRow[]
  const both = await reviseRows('Acme an hour more', pair, { ...(reader() as object), days: free } as never, () => true)
  expect(both?.kind === 'rows' && both.rows.map(row => [row.routeId, row.from, row.to, !!row.suggested])).toEqual([['r104', '12:00', '14:00', true], ['r103', '12:00', '16:00', false]])
})

const TWO = '24.12 גלים 9-12, אורנים 13-17', EN = '24.12 Acme 9-12, Orchid Labs 13-17'
const HOUR = ['24 9-12 גלים', '24 13-16 אורנים', '24 16-17 גלים'], ENGLISH = ['24 9-12 Acme', '24 13-16 Orchid', '24 16-17 Acme']
test.describe('time moves from one customer to another and the total stays', () => {
  for (const [first, text, ...want] of [
    // The short names people use, both ways, with the amount in front, behind and between.
    [TWO, 'תעביר שעה מאורנים לגלים', ...HOUR], [TWO, 'להעביר שעה מאורנים לגלים', ...HOUR], [TWO, 'שעה מאורנים לגלים', ...HOUR], [TWO, 'תעביר מאורנים לגלים שעה', ...HOUR], [TWO, 'תעביר מאורנים שעה לגלים', ...HOUR],
    [TWO, 'תעביר לגלים שעה מאורנים', ...HOUR], [TWO, 'תעביר את אורנים לגלים שעה', ...HOUR], [TWO, 'תעביר מאורנים לגלים, שעה', ...HOUR], [TWO, 'ביום חמישי תעביר שעה מאורנים לגלים', ...HOUR],
    [TWO, 'תעביר שעה מגלים לאורנים', '24 9-11 גלים', '24 11-12 אורנים', '24 13-17 אורנים'], [TWO, 'תעביר חצי שעה מאורנים לגלים', '24 9-12 גלים', '24 13-16:30 אורנים', '24 16:30-17 גלים'],
    [TWO, 'תעביר מאורנים לגלים שעה וחצי', '24 9-12 גלים', '24 13-15:30 אורנים', '24 15:30-17 גלים'], [TWO, 'תעביר מאורנים לגלים 50%', '24 9-12 גלים', '24 13-15 אורנים', '24 15-17 גלים'],
    [TWO, 'תעביר מאורנים לגלים', '24 9-12 גלים', '24 13-17 גלים'], [TWO, 'תעביר מאורנים ל-Acme שעה', '24 9-12 גלים', '24 13-16 אורנים', '24 16-17 Acme'],
    [EN, 'move an hour from Orchid to Acme', ...ENGLISH], [EN, 'move from Orchid to Acme an hour', ...ENGLISH], [EN, 'move from OL to Acme 1 hour', ...ENGLISH], [EN, 'move from Orchid to Acme for one hour', ...ENGLISH], [EN, 'move Orchid to Acme 1 hour', ...ENGLISH],
    [EN, 'move from Orchid to Acme an hour and a half', '24 9-12 Acme', '24 13-15:30 Orchid', '24 15:30-17 Acme'], [EN, 'move half from Orchid to Acme', '24 9-12 Acme', '24 13-15 Orchid', '24 15-17 Acme'],
    // One report on screen: the time can only come from it.
    ['24.12 אורנים 13-17', 'תעביר שעה מאורנים לגלים', '24 13-16 אורנים', '24 16-17 גלים'], ['24.12 אורנים 13-17', 'תעביר שעה לגלים', '24 13-16 אורנים', '24 16-17 גלים'], ['24.12 אורנים 13-17', 'תעביר מאורנים לגלים, שעה', '24 13-16 אורנים', '24 16-17 גלים'],
    ['24.12 גלים 3 שעות, אורנים 4 שעות', 'תעביר שעה מאורנים לגלים', '24 240m גלים', '24 180m אורנים']
  ]) test(`"${first}", then "${text}"`, async () => {
    const got = await change(first, text)
    expect(got).toEqual(want)
    expect(minutes(got as string[])).toBe(minutes(show(await draft(first))))
  })
  test('several days: each day or in total is asked, and both answers keep the total', async () => {
    const days = '23.12 גלים 9-12, אורנים 13-17\n24.12 גלים 9-12, אורנים 13-17'
    expect(await change(days, 'תעביר שעה מאורנים לגלים')).toBe('Is 1:00 for each of the 2 days, or in total?')
    for (const [answer, size] of [['(each day)', 60], ['(in total)', 30]] as const) {
      const got = await change(days, 'תעביר שעה מאורנים לגלים ' + answer) as string[]
      expect([minutes(got), minutes(got.filter(line => line.includes('אורנים')))]).toEqual([14 * 60, 8 * 60 - 2 * size])
    }
    expect(await change(days, 'תעביר שעה מאורנים לגלים כל יום')).toHaveLength(6)
  })
  test('an amount that was not understood never moves all of it, and a number in a name is no amount', async () => {
    for (const text of ['תעביר מאורנים לגלים 2', 'תעביר מאורנים לגלים 13:00', 'תעביר מאורנים לגלים 13-14', 'move from אורנים to גלים 2']) expect(await change(TWO, text), text).toContain('Move time by amount')
    expect(await change(TWO, 'תעביר מאורנים לגלים 5 שעות')).toContain('so 5:00 cannot move')
    expect(await change(EN, 'move from Orchid to Studio 54')).toEqual(['24 9-12 Acme', '24 13-17 Studio'])
    expect(await change(EN, 'move from Orchid to Studio 54 1 hour')).toEqual(['24 9-12 Acme', '24 13-16 Orchid', '24 16-17 Studio'])
  })
  test('taking time off one and adding it to another asks, it never removes a report', async () => {
    expect(await change(TWO, 'תוריד שעה מאורנים ותוסיף שעה לגלים')).toContain('time to add or take off?')
    expect(await change(TWO, 'תוריד שעה מאורנים ותוסיף שעה לגלים (שירותי בריאות אורנים)')).toContain('time to add or take off?')
  })
})

const op = (action: string, fields: Record<string, string>) => ({ intent: 'create', ops: [{ action, ...fields }] })
test.describe('a move that was understood only in part moves nothing', () => {
  const PART = 'Move time by amount', ONE = 'Move time between two customers at a time', WAY = 'Earlier or later?'
  test('which hours, a part of them, a second destination, a direction that was not said', async () => {
    for (const [first, asks, ...texts] of [
      [TWO, PART, 'תעביר את השעה האחרונה מאורנים לגלים', 'תעביר את השעה הראשונה מאורנים לגלים', 'תעביר רבע מאורנים לגלים', 'תעביר שליש מאורנים לגלים', 'תעביר חלק מאורנים לגלים', 'תעביר קצת מאורנים לגלים', 'תעביר כמה שעות מאורנים לגלים', 'תעביר אחת מהשעות מאורנים לגלים', 'תעביר 13-14 מאורנים לגלים', 'תעביר את השעתיים הראשונות מאורנים לגלים'],
      [EN, PART, 'move the last hour from Orchid to Acme', 'move the first hour from Orchid to Acme', 'move one of the hours from Orchid to Acme', 'move a quarter of Orchid to Acme', 'move a third of Orchid to Acme', 'move some time from Orchid to Acme', 'move part of Orchid to Acme', 'move a couple of hours from Orchid to Acme', 'move 13-14 from Orchid to Acme', 'move the first two hours from Orchid to Acme'], [EN, 'Say what changes, not what stays', 'move everything but Orchid to Acme'],
      [TWO, ONE, 'תעביר שעה מאורנים לגלים ושעה ל-Acme', 'תעביר שעה מאורנים לגלים ול-Acme'], [EN, ONE, 'move an hour from Orchid to Acme and an hour to Studio 54', 'move an hour from Orchid to Acme and to Studio 54', 'move Orchid to Acme and Studio 54', 'move an hour from Orchid and Acme to Studio 54'],
      [EN, WAY, 'move Orchid by an hour', 'move Orchid an hour', 'shift Orchid by 30 minutes', 'move Orchid forward an hour']
    ]) for (const text of texts) expect(await change(first, text), text).toContain(asks)
    // One name missing: the time is never taken from another customer.
    expect(await change(TWO, 'תעביר לי שעה מאורנים')).toBe('Say which customer the time moves from and which one gets it.')
    expect((await change(TWO, 'תעביר להם שעה מאורנים') as string[]).slice(0, 2)).toEqual(HOUR.slice(0, 2))
  })
  test('also when the model answers with the two names, or with the first of two moves', async () => {
    const names = { customer: 'Orchid', toCustomer: 'Acme' }, two = '13-15'
    for (const [text, answer] of [['move the last hour from Orchid to Acme', names], ['move a quarter of Orchid to Acme', names], ['a quarter of Orchid was for Acme', names], ['13:00-14:00 of Orchid was for Acme', names], ['move everything but Orchid to Acme', names],
      ['move 13-15 from Orchid to Acme', { ...names, amount: two }], ['move the first two hours of Orchid to Acme', { ...names, amount: 'two hours' }], ['an hour of Orchid was for Acme and an hour for Studio 54', { ...names, amount: 'an hour' }]] as const)
      expect(typeof await change(EN, text, op('transfer', answer)), text).toBe('string')
    for (const action of ['change', 'add']) expect(await change(EN, 'move Orchid by an hour', op(action, { [action === 'add' ? 'customer' : 'target']: 'Orchid', amount: 'an hour' }))).toContain(WAY)
    // The answer still counts where nothing is left open.
    for (const text of ['Orchid belongs to Acme', 'give what I did for Orchid to Acme']) expect(await change(EN, text, op('transfer', names)), text).toEqual(['24 9-12 Acme', '24 13-17 Acme'])
    expect(await change(EN, 'an hour of Orchid was for Acme', op('transfer', { ...names, amount: 'an hour' }))).toEqual(ENGLISH)
  })
  test('all of it, the last two hours, a polite word and a clock still work', async () => {
    for (const text of ['move all of Orchid to Acme', 'move the Orchid report to Acme', 'move everything from Orchid to Acme', 'move the hours from Orchid to Acme']) expect(await change(EN, text), text).toEqual(['24 9-12 Acme', '24 13-17 Acme'])
    for (const text of ['תעביר לי שעה מאורנים לגלים', 'תעבירי לי בבקשה שעה מאורנים לגלים']) expect(await change(TWO, text), text).toEqual(HOUR)
    expect(await change(EN, 'move the last two hours from Orchid to Acme')).toEqual(['24 9-12 Acme', '24 13-15 Orchid', '24 15-17 Acme'])
    expect(await change(EN, 'move Orchid an hour later')).toEqual(['24 9-12 Acme', '24 14-18 Orchid'])
    expect(await change(EN, 'move Orchid to 3 hours')).toEqual(['24 9-12 Acme', '24 13-16 Orchid'])
  })
  test('everything of one customer leaves the others alone, and a report that is there keeps its task', async () => {
    const three = '24.12 Acme 9-12, Orchid Labs 13-17, Studio 54 17-18', more = [...routes, route(106, 'Acme', 'Mobile', 'Release')]
    for (const text of ['move everything from Studio 54 to Orchid Labs', 'move all hours from Studio 54 to Orchid Labs']) expect(await change(three, text), text).toEqual(['24 9-12 Acme', '24 13-18 Orchid'])
    const got = await reviseRows('move everything to Acme', await draft(EN) as never, { ...(reader() as object), routes: more, ranked: more, ctx: buildSmartContext({ ...world, routes: more } as never) } as never, () => true) as never as Got
    expect(got.rows![0]).toMatchObject({ from: '09:00', to: '12:00', routeId: 'r103' })
  })
})
test.describe('more and less of a report is never its new length', () => {
  // The local model can only answer with the amount. With and without it the report grows or shrinks by that much.
  for (const [first, text, name, amount, ...want] of [
    [TWO, 'עשיתי באורנים שעה יותר', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'], [TWO, 'באורנים היו שעתיים יותר', 'אורנים', 'שעתיים', '24 9-12 גלים', '24 12-18 אורנים'], [TWO, 'עבדתי באורנים עוד שעה', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'],
    [TWO, 'חסרה שעה באורנים', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'], [TWO, 'שכחתי שעה באורנים', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'], [TWO, 'תגדיל את אורנים בשעה', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'],
    [TWO, 'אורנים ארוך יותר בחצי שעה', 'אורנים', 'חצי שעה', '24 9-12 גלים', '24 13-17:30 אורנים'], [TWO, 'ביום חמישי עשיתי באורנים שעה יותר', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'],
    [TWO, 'באורנים הייתי שעה פחות', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-16 אורנים'], [TWO, 'פחות שעה באורנים', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-16 אורנים'], [TWO, 'אורנים קצר יותר בשעה', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-16 אורנים'],
    [TWO, 'תקטין את אורנים בחצי שעה', 'אורנים', 'חצי שעה', '24 9-12 גלים', '24 13-16:30 אורנים'], [TWO, 'תן לאורנים שעה נוספת', 'אורנים', 'שעה', '24 9-12 גלים', '24 13-18 אורנים'],
    [EN, 'Orchid took half an hour longer', 'Orchid', 'half an hour', '24 9-12 Acme', '24 13-17:30 Orchid'], [EN, 'I worked one more hour on Orchid', 'Orchid', 'one more hour', '24 9-12 Acme', '24 13-18 Orchid'], [EN, 'one hour less on Orchid', 'Orchid', 'one hour', '24 9-12 Acme', '24 13-16 Orchid'],
    [EN, 'Orchid needs another 30 minutes', 'Orchid', '30 minutes', '24 9-12 Acme', '24 13-17:30 Orchid'], [EN, 'I forgot one hour on Orchid', 'Orchid', 'one hour', '24 9-12 Acme', '24 13-18 Orchid'],
    ['24.12 אורנים 13-17', 'עשיתי באורנים שעה יותר', 'אורנים', 'שעה', '24 13-18 אורנים'], ['24.12 אורנים 13-17', 'עשיתי שעה יותר', 'אורנים', 'שעה', '24 13-18 אורנים']
  ]) test(`"${first}", then "${text}"`, async () => {
    for (const answer of [undefined, op('change', { target: name, amount }), op('remove', { target: name, amount })]) expect(await change(first, text, answer as Answer | undefined)).toEqual(want)
  })
  test('what the rules cannot read is asked, whatever the model answers', async () => {
    for (const [first, text, name, amount] of [[TWO, 'אורנים לקח לי שעה יותר ממה שחשבתי', 'אורנים', 'שעה'], [TWO, 'בסוף היה באורנים שעה פחות בגלל התקלה', 'אורנים', 'שעה'], [TWO, 'אורנים הסתיים שעתיים מוקדם מהרגיל', 'אורנים', 'שעתיים'], [EN, 'in the end Orchid needed an hour less because of the outage', 'Orchid', 'an hour']])
      for (const action of ['change', 'remove']) expect(await change(first, text, op(action, { target: name, amount })), text).toContain('Is that the new length')
    // For less there is no right answer with "add" either.
    expect(await change(TWO, 'בסוף היה באורנים שעה פחות בגלל התקלה', op('add', { customer: 'אורנים', amount: 'שעה' }))).toContain('Is that the new length')
  })
  test('what happened to a report is not its length, and no second report either', async () => {
    for (const [first, text, name, amount] of [[TWO, 'אורנים נגמר שעה אחרי', 'אורנים', 'שעה'], [TWO, 'אורנים התחיל באיחור של שעה', 'אורנים', 'שעה'], [TWO, 'תגרע שעה מאורנים', 'אורנים', 'שעה'], [TWO, 'תקח שעה מאורנים', 'אורנים', 'שעה'], [TWO, 'לא כתבתי שעה באורנים', 'אורנים', 'שעה'], [TWO, 'שעה מאורנים הייתה הפסקה', 'אורנים', 'שעה'],
      [EN, 'drop an hour from Orchid', 'Orchid', 'an hour'], [EN, 'I left Orchid an hour early', 'Orchid', 'an hour'], [EN, 'Orchid was an hour too long', 'Orchid', 'an hour'], [EN, 'an hour of Orchid was a break', 'Orchid', 'an hour'], [EN, 'an hour of Orchid was for Acme', 'Orchid', 'an hour']])
      for (const action of ['change', 'remove']) expect(typeof await change(first, text, op(action, { target: name, amount })), text).toBe('string')
    // "Orchid 3 hours" is the length of the report that is there, also when the model calls it a new one.
    for (const [first, text, name, amount] of [[EN, 'Orchid 3 hours', 'Orchid', '3 hours'], [EN, 'Orchid was only 3 hours', 'Orchid', '3 hours']]) expect(await change(first, text, op('add', { customer: name, amount })), text).toEqual(['24 9-12 Acme', '24 13-16 Orchid'])
    expect(await change(TWO, 'באורנים 3 שעות', op('add', { customer: 'אורנים', amount: '3 שעות' }))).toEqual(['24 9-12 גלים', '24 13-16 אורנים'])
    // The same with a day, when the report is there on that day; on another day it is a new one.
    const days = '23.12 Orchid Labs 9-12\n24.12 Acme 9-12, Orchid Labs 13-17'
    expect(await change(days, 'on Thursday at Orchid 3 hours', op('add', { customer: 'Orchid', day: 'Thursday', amount: '3 hours' }))).toEqual(['23 9-12 Orchid', '24 9-12 Acme', '24 13-16 Orchid'])
    expect(await change(days, '23/12 Acme 3 hours too', op('add', { customer: 'Acme', day: '23/12', amount: '3 hours' }))).toEqual(['23 9-12 Orchid', '23 180m Acme', '24 9-12 Acme', '24 13-17 Orchid'])
    // The model's answer still counts where only it can read the sentence.
    for (const [first, text, name, amount] of [[EN, 'Orchid took me 3 hours in the end', 'Orchid', '3 hours'], [EN, 'round Orchid up to 3 hours', 'Orchid', '3 hours'], [TWO, 'אורנים היה בסוף שלוש שעות', 'אורנים', 'שלוש שעות'], [TWO, 'אחרי הצהריים הייתי באורנים 3 שעות', 'אורנים', '3 שעות']])
      expect((await change(first, text, op('change', { target: name, amount })) as string[])[1], text).toMatch(/^24 13-16 /)
    for (const text of ['in the evening I did 2 hours for Orchid again', 'also 2 hours Orchid in the evening']) expect(minutes(await change(EN, text, op('add', { customer: 'Orchid', amount: '2 hours' })) as string[]), text).toBe(9 * 60)
  })
  test('an hour that moves is read by the rules when the model forgets the amount or turns the direction round', async () => {
    for (const answer of [op('transfer', { target: 'אורנים', toCustomer: 'גלים' }), op('change', { target: 'אורנים', amount: 'שעה' }), op('transfer', { target: 'גלים', toCustomer: 'אורנים', amount: 'שעה' })])
      expect(await change(TWO, 'תעביר מאורנים לגלים שעה', answer)).toEqual(HOUR)
  })
  test('a new length and a new report of the model still count', async () => {
    expect(await change(TWO, 'בעצם באורנים היו רק 3 שעות ולא 4', op('change', { target: 'אורנים', amount: '3 שעות' }))).toEqual(['24 9-12 גלים', '24 13-16 אורנים'])
    expect(await change(TWO, 'also 2 hours Acme on Thursday for deployment', op('add', { customer: 'Acme', note: 'deployment', day: 'Thursday', amount: '2 hours' }))).toEqual(['24 9-12 גלים', '24 13-17 אורנים', '24 120m Acme deployment'])
  })
})
test('a new length is no longer asked about: "increase to", "cut down to", and an amount that comes off a customer', async () => {
  for (const [first, text, name, amount, want] of [[EN, 'increase Orchid to 5 hours', 'Orchid', '5 hours', '24 13-18 Orchid'], [EN, 'raise Orchid to 5 hours', 'Orchid', '5 hours', '24 13-18 Orchid'], [EN, 'cut Orchid down to 3 hours', 'Orchid', '3 hours', '24 13-16 Orchid'], [EN, 'lower Orchid to 3 hours', 'Orchid', '3 hours', '24 13-16 Orchid'],
    [TWO, 'תגדיל את אורנים ל-5 שעות', 'אורנים', '5 שעות', '24 13-18 אורנים'], [TWO, 'תקטין את אורנים ל-3 שעות', 'אורנים', '3 שעות', '24 13-16 אורנים'], [TWO, 'תעלה את אורנים ל-5 שעות', 'אורנים', '5 שעות', '24 13-18 אורנים'], [TWO, 'תוריד את אורנים ל-3 שעות', 'אורנים', '3 שעות', '24 13-16 אורנים'],
    [EN, 'raise Orchid by an hour', 'Orchid', 'an hour', '24 13-18 Orchid'], [EN, 'bump Orchid up an hour', 'Orchid', 'an hour', '24 13-18 Orchid'], [EN, 'cut Orchid down an hour', 'Orchid', 'an hour', '24 13-16 Orchid'], [TWO, 'תוריד מאורנים שעה', 'אורנים', 'שעה', '24 13-16 אורנים'], [TWO, 'תגדיל לאורנים חצי שעה', 'אורנים', 'חצי שעה', '24 13-17:30 אורנים']])
    for (const answer of [undefined, op('change', { target: name, amount })]) expect((await change(first, text, answer as Answer | undefined) as string[])[1], text).toBe(want)
  // Behind "to" the model's amount is the new length also where the rules cannot read the sentence.
  expect(await change(EN, 'lower the Orchid hours to 3 hours', op('change', { target: 'Orchid', amount: '3 hours' }))).toEqual(['24 9-12 Acme', '24 13-16 Orchid'])
  for (const [first, text, name] of [[EN, 'stretch Orchid an hour', 'Orchid'], [TWO, 'תמשוך את אורנים שעה', 'אורנים'], [EN, 'Orchid an hour down', 'Orchid']]) expect(typeof await change(first, text, op('change', { target: name, amount: text.includes('hour') ? 'an hour' : 'שעה' })), text).toBe('string')
})
test('a word that may mean more or less is asked about, and the words around a length are not', async () => {
  // The model gives the amount and nothing else. No list has all these words, so a word the app does not know counts as one of them.
  for (const [first, name, amount, ...texts] of [
    [EN, 'Orchid', 'an hour', 'pad Orchid an hour', 'expand Orchid an hour', 'dock Orchid an hour', 'slash Orchid an hour', 'top up Orchid an hour', 'scale down Orchid an hour', 'Orchid gained an hour', 'Orchid jumped an hour', 'Orchid fell an hour', 'Orchid was cut an hour'],
    [TWO, 'אורנים', 'שעה', 'תקצץ את אורנים שעה', 'תנפח את אורנים שעה', 'תזכה את אורנים שעה', 'אורנים קיבל שעה', 'אורנים איבד שעה', 'אורנים גדל שעה', 'אורנים קטן שעה']
  ]) for (const text of texts) for (const action of ['change', 'add', 'remove']) expect(typeof await change(first, text, op(action, { [action === 'add' ? 'customer' : 'target']: name, amount })), text + ' ' + action).toBe('string')
  // So may a sign. With one report on the list, the plus was lost beside the name.
  const ONE = '24.12 Orchid Labs 13-17'
  for (const text of ['Orchid Labs +1h', 'Orchid Labs + 1 hour', '+1h Orchid', '+1h']) expect(await change(ONE, text, op('change', { target: text.includes('Orchid') ? 'Orchid' : '', amount: /1.*?h(?:our)?/.exec(text)![0] })), text).toEqual(['24 13-18 Orchid'])
  expect(await change('24.12 אורנים 13-17', 'אורנים +שעה')).toEqual(['24 13-18 אורנים'])
  for (const text of ['take an hour off Orchid', 'extend Orchid 2 hours', 'cut Orchid Labs 3 hours']) expect(typeof await change(ONE, text), text).toBe('string')
  expect(await change(ONE, 'extend Orchid to 5 hours')).toEqual(['24 13-18 Orchid'])
  expect(typeof await change(ONE, 'Orchid Labs -1h', op('change', { target: 'Orchid Labs', amount: '1h' }))).toBe('string')
  expect(await change(ONE, 'Orchid Labs - 1h')).toEqual(['24 13-14 Orchid'])
  expect(() => edit('Orchid Labs +1h')).toThrow('That is not clear.')
  // "Needs an hour" and "give it an hour": the new length, or an hour more. Beside a word for more there is no doubt.
  for (const [first, ...texts] of [[EN, 'Orchid needs an hour', 'give an hour to Orchid', 'give Orchid 3 hours'], [TWO, 'תן שעה לאורנים', 'תן לאורנים שעה'], [ONE, 'needs an hour', 'give it an hour']]) for (const text of texts) expect(await change(first, text), text).toContain('Is that the new length')
  expect(await change(EN, 'give Orchid another hour')).toEqual(['24 9-12 Acme', '24 13-18 Orchid'])
  for (const text of ['needs an hour', 'it needs 3 hours', 'give it an hour', 'תן שעה']) expect(() => edit(text), text).toThrow('That is not clear.')
  expect(edit('needs another hour')).toMatchObject({ from: '09:00', to: '13:30', comment: 'slides' })
  for (const text of ['the Orchid meeting was 3 hours', 'it turns out Orchid took about 3 hours', 'make the Orchid one 3 hours', 'Orchid ended up being 3 hours', 'in the evening I was at Orchid for 3 hours']) expect(await change(EN, text, op('change', { target: 'Orchid', amount: '3 hours' })), text).toEqual(['24 9-12 Acme', '24 13-16 Orchid'])
  for (const text of ['הזמן באורנים היה 3 שעות', 'נראה לי שאורנים היה 3 שעות', 'בסופו של דבר אורנים לקח 3 שעות']) expect(await change(TWO, text, op('change', { target: 'אורנים', amount: '3 שעות' })), text).toEqual(['24 9-12 גלים', '24 13-16 אורנים'])
  for (const text of ['I helped Studio 54 for 2 hours', 'missing: Studio 54 2 hours']) expect(await change(EN, text, op('add', { customer: 'Studio 54', amount: '2 hours' })), text).toEqual(['24 9-12 Acme', '24 13-17 Orchid', '24 120m Studio'])
})
test('what is removed with hours is the report that has them, a part of one is asked about', async () => {
  const three = '24.12 גלים 9-12, גלים 14-16, אורנים 17-18', gone = (target: string, more: Record<string, string> = {}) => op('remove', { target, ...more })
  for (const [text, name, want] of [['תמחק את גלים 14-16', 'גלים', ['24 9-12 גלים', '24 17-18 אורנים']], ['תמחק את גלים 9-12', 'גלים', ['24 14-16 גלים', '24 17-18 אורנים']], ['תמחק את גלים', 'גלים', ['24 17-18 אורנים']], ['תמחק את 14-16', '', ['24 9-12 גלים', '24 17-18 אורנים']]] as const)
    for (const answer of [undefined, ...(name ? [gone(name)] : [])]) expect(await change(three, text, answer), text).toEqual(want)
  for (const text of ['remove Orchid 13-17', 'remove Orchid 1-5', 'delete Orchid at 13:00', 'delete the hours of Orchid', 'remove Orchid']) for (const answer of [undefined, gone('Orchid')]) expect(await change(EN, text, answer), text).toEqual(['24 9-12 Acme'])
  for (const [first, name, ...texts] of [[EN, 'Orchid', 'remove Orchid 14-15', 'remove 14-15 from Orchid', 'remove Orchid after 15:00', 'remove Orchid until 14:00', 'remove the last hour of Orchid', 'remove the last two hours of Orchid', 'remove half of Orchid'],
    [TWO, 'אורנים', 'תמחק את אורנים 14-15', 'תוריד מאורנים 14-15', 'תוריד מאורנים ב-14:00', 'תמחק את אורנים אחרי 15:00', 'תוריד מאורנים את השעה האחרונה', 'תמחק חצי מאורנים']]) for (const text of texts) for (const answer of [undefined, gone(name)]) expect(typeof await change(first, text, answer), text).toBe('string')
  // Two customers in one removal: the rules took the wrong one. A right answer of the model counts.
  for (const text of ['remove Acme and set Orchid to 14-16', 'remove Acme 9-12 and set Orchid to 14-16']) {
    expect(await change(EN, text), text).toBe('Remove one customer at a time, for example "remove Acme".')
    expect(await change(EN, text, { intent: 'create', ops: [{ action: 'remove', target: 'Acme' }, { action: 'change', target: 'Orchid', start: '14', end: '16' }] }), text).toEqual(['24 14-16 Orchid'])
  }
})
test('an answer that names only the day, or only the customer, never removes more than the words say', async () => {
  const tue = '22.12 Acme 9-12\n22.12 Acme 14-16\n22.12 Orchid Labs 17-18\n23.12 Acme 9-12', am = '22 9-12 Acme', pm = '22 14-16 Acme', eve = '22 17-18 Orchid', wed = '23 9-12 Acme'
  const heb = '22.12 גלים 9-12\n22.12 גלים 14-16\n22.12 אורנים 17-18\n23.12 גלים 9-12', day = (d: string) => op('remove', { day: d }), both = (target: string, d: string) => op('remove', { target, day: d })
  for (const [text, ...want] of [['remove 9-12 on Tuesday', pm, eve, wed], ['remove Tuesday 9-12', pm, eve, wed], ['remove Acme 9-12 on Tuesday', pm, eve, wed], ['remove Orchid on Tuesday', am, pm, wed], ['remove Acme on Tuesday', eve, wed], ['remove both Acme reports on Tuesday', eve, wed], ['remove Tuesday', wed], ['remove all reports on Tuesday', wed]])
    for (const answer of [day('Tuesday'), ...(text.includes('Acme') ? [both('Acme', 'Tuesday')] : [])]) expect(await change(tue, text, answer), text).toEqual(want)
  for (const [text, ...want] of [['תמחק 9-12 ביום שלישי', '22 14-16 גלים', '22 17-18 אורנים', '23 9-12 גלים'], ['תמחק את אורנים ביום שלישי', '22 9-12 גלים', '22 14-16 גלים', '23 9-12 גלים'], ['תמחק את שני הדיווחים של גלים ביום שלישי', '22 17-18 אורנים', '23 9-12 גלים'], ['תמחק את יום שלישי', '23 9-12 גלים']])
    expect(await change(heb, text, day('יום שלישי')), text).toEqual(want)
  // A part of a day, another day, or one of several reports.
  for (const text of ['take 2 hours off Tuesday', 'remove half of Tuesday', 'remove the last hour of Tuesday', 'remove Tuesday after 13:00', 'remove Tuesday 9-12 and 14-16', 'remove the last report on Tuesday', 'remove the last Tuesday report', 'remove the morning report on Tuesday', 'remove one report on Tuesday']) expect(typeof await change(tue, text, day('Tuesday')), text).toBe('string')
  for (const text of ['remove everything before Wednesday', 'remove everything until Wednesday']) expect(typeof await change(tue, text, day('Wednesday')), text).toBe('string')
  for (const text of ['תוריד שעתיים מיום שלישי', 'תמחק חצי מיום שלישי', 'תמחק את הדיווח האחרון ביום שלישי']) expect(typeof await change(heb, text, day('יום שלישי')), text).toBe('string')
  // The same with the name of the customer. The words of a comment name one report as well.
  const which = 'More than one report matches. Say the hours of the one that goes, for example "remove Acme 9-12". For all of them, say "remove Acme".'
  for (const text of ['remove the last Acme report', 'remove the first Acme report', 'remove the other Acme report', 'remove the Acme report in the morning', 'remove the Acme call with Ron', 'remove one Acme report', 'remove two Acme reports', 'remove Acme 9-12 and 14-16']) for (const answer of [undefined, op('remove', { target: 'Acme' })]) expect(await change(tue, text, answer), text).toBe(which)
  for (const text of ['תמחק את הדיווח האחרון של גלים', 'תמחק את הדיווח השני של גלים', 'תמחק את גלים של הבוקר']) for (const answer of [undefined, op('remove', { target: 'גלים' })]) expect(await change(heb, text, answer), text).toBe(which)
  // All of them, in ordinary words, and one that is the only one.
  for (const text of ['remove Acme', 'please remove all the Acme reports from the draft', 'remove all 3 Acme reports', 'remove Acme as well', 'remove Acme because I was sick', 'Acme should be removed', 'I do not need Acme', 'I did not work on Acme']) expect(await change(tue, text, op('remove', { target: 'Acme' })), text).toEqual([eve])
  for (const text of ['תמחק את כל הדיווחים של גלים מהטיוטה', 'לא עבדתי על גלים', 'תוציא את גלים']) expect(await change(heb, text, op('remove', { target: 'גלים' })), text).toEqual(['22 17-18 אורנים'])
  for (const answer of [undefined, op('remove', { target: 'Orchid' })]) expect(await change(tue, 'remove the last Orchid report', answer)).toEqual([am, pm, wed])
  // The question takes its own examples.
  for (const [reply, ...want] of [['remove Acme 14-16', am, eve, wed], ['remove Acme', eve]]) expect(await change(tue, reply), reply).toEqual(want)
})
test('new hours, another customer and a note go to one of several reports only when it is clear which one', async () => {
  const days = '22.12 Acme 9-13 plan\n23.12 Orchid Labs 9-12\n23.12 Acme 14-16 design\n24.12 Acme 9-13 demo', heb = '22.12 גלים 9-13\n23.12 אורנים 9-12\n23.12 גלים 14-16\n24.12 גלים 9-13'
  const to = (target: string, more: Record<string, string> = { start: '10', end: '12' }) => op('change', { target, ...more }), which = 'More than one report matches. Name its day, for example "Acme on Monday", or open it in the list and change it there.'
  // The model gives the customer and leaves out the word that says which report: all three got these hours.
  for (const text of ['change the last Acme report to 10-12', 'the second Acme report was 10-12', 'the first Acme report was 10-12', 'the other Acme report was 10-12', 'change one Acme report to 10-12']) expect(await change(days, text, to('Acme')), text).toBe(which)
  for (const text of ['the Acme design was 10-12', 'the Acme meeting with Ron was 10-12', 'change the Acme 14-16 to 10-12']) expect(typeof await change(days, text, to('Acme')), text).toBe('string')
  for (const text of ['הדיווח האחרון של גלים היה 10-12', 'תשנה את הדיווח השני של גלים ל-10-12']) expect(await change(heb, text, to('גלים')), text).toBe(which)
  expect(await change(days, 'the last Acme report started at 10', to('Acme', { start: '10' }))).toBe(which)
  for (const text of ['the last Acme report note: call', 'the first Acme report note: call']) for (const answer of [undefined, to('Acme', { note: 'call' })]) expect(await change(days, text, answer), text).toBe(which)
  // Two forms of the same answer: a move, and a customer in place of another.
  const moves = (a: string, b: string) => [op('transfer', { customer: a, toCustomer: b }), op('change', { target: a, customer: b })]
  for (const text of ['move the second Acme report to Orchid', 'move the other Acme report to Orchid', 'move the Acme design to Orchid', 'move one Acme report to Orchid']) for (const answer of [undefined, ...moves('Acme', 'Orchid')]) expect(await change(days, text, answer), text).toBe(which)
  for (const text of ['move the last Acme report to Orchid', 'move Acme 9-13 to Orchid']) for (const answer of [undefined, ...moves('Acme', 'Orchid')]) expect(typeof await change(days, text, answer), text).toBe('string')
  for (const text of ['תעביר את הדיווח השני של גלים לאורנים', 'תעביר דיווח אחד של גלים לאורנים']) for (const answer of [undefined, ...moves('גלים', 'אורנים')]) expect(await change(heb, text, answer), text).toBe(which)
  // All of them, in ordinary words, or the one of that day.
  const all = ['22 10-12 Acme plan', '23 9-12 Orchid', '23 10-12 Acme design', '24 10-12 Acme demo'], gone = ['22 9-13 Orchid plan', '23 9-12 Orchid', '23 14-16 Orchid design', '24 9-13 Orchid demo']
  for (const text of ['Acme 10-12', 'change all the Acme reports to 10-12', 'I think Acme was 10-12 every day', 'sorry, Acme was actually 10-12', 'Acme should have been 10-12 please']) expect(await change(days, text, to('Acme')), text).toEqual(all)
  for (const text of ['move Acme to Orchid', 'please move all the Acme reports to Orchid', 'Acme should be Orchid', 'the Acme hours belong to Orchid']) for (const answer of moves('Acme', 'Orchid')) expect(await change(days, text, answer), text).toEqual(gone)
  expect(await change(days, 'the last Acme report on Thursday was 10-12', to('Acme', { day: 'Thursday', start: '10', end: '12' }))).toEqual(['22 9-13 Acme plan', '23 9-12 Orchid', '23 14-16 Acme design', '24 10-12 Acme demo'])
  // Without a customer, every row of the draft got the hours.
  const three = '22.12 Acme 9-13\n23.12 Orchid Labs 14-16\n24.12 Acme 9-13', hours = op('change', { start: '10', end: '12' })
  for (const text of ['the last report was 10-12', 'change the second report to 10-12', 'change one report to 10-12', 'the report with Ron was 10-12', 'change the 14-16 to 10-12', 'הדיווח האחרון היה 10-12']) expect(typeof await change(three, text, hours), text).toBe('string')
  for (const text of ['all 10-12', 'I worked 10-12 every day', 'all reports should be 10-12', 'תשנה את הכול ל-10-12']) expect(await change(three, text, hours), text).toEqual(['22 10-12 Acme', '23 10-12 Orchid', '24 10-12 Acme'])
  // No row without a customer for "the last report".
  for (const text of ['add an hour to the last report', 'add an hour to both']) expect(await change('24.12 Acme 9-13\n24.12 Orchid Labs 14-16', text, op('change', { amount: 'an hour' })), text).toBe('Which customer is the new row for?')
})
test('a report that goes to another customer keeps its comment, and a note behind "note:" is never lost', async () => {
  const move = op('transfer', { customer: 'Acme', toCustomer: 'Orchid' })
  // The moved report got the comment of another one, or none.
  for (const answer of [undefined, move]) {
    expect(await change('22.12 Acme 9-13 plan\n23.12 Orchid Labs 9-12 call\n24.12 Acme 9-13 demo', 'move Acme to Orchid', answer)).toEqual(['22 9-13 Orchid plan', '23 9-12 Orchid call', '24 9-13 Orchid demo'])
    expect(await change('24.12 Acme 9-13 plan\n24.12 Orchid Labs 13-14 call', 'move Acme to Orchid', answer)).toEqual(['24 9-13 Orchid plan', '24 13-14 Orchid call'])
    expect(await change('24.12 Acme 9-13\n24.12 Orchid Labs 13-14 call', 'move Acme to Orchid', answer)).toEqual(['24 9-14 Orchid call'])
    // "half" is half of every day, also when the model leaves it out: it moved all.
    expect(await change('22.12 Acme 9-13 plan\n24.12 Acme 9-13 demo', 'move half of Acme to Orchid', answer)).toEqual(['22 9-11 Acme plan', '22 11-13 Orchid', '24 9-11 Acme demo', '24 11-13 Orchid'])
  }
  const draft = '23.12 Acme 9-13 plan\n24.12 Orchid Labs 14-16 call'
  expect(await change(draft, 'Acme on Wednesday 10-12, note: demo', op('change', { target: 'Acme', day: 'Wednesday', start: '10', end: '12' }))).toEqual(['23 10-12 Acme demo', '24 14-16 Orchid call'])
  expect(await change(draft, 'add Studio 54 on Thursday 9-12 note: demo', op('add', { customer: 'Studio 54', day: 'Thursday', start: '9', end: '12' }))).toEqual(['23 9-13 Acme plan', '24 14-16 Orchid call', '24 9-12 Studio demo'])
  expect(await change(draft, 'move Acme to Orchid, note: demo', op('transfer', { customer: 'Acme', toCustomer: 'Orchid', note: 'demo' }))).toEqual(['23 9-13 Orchid demo', '24 14-16 Orchid call'])
})
test('"after Tuesday" and "until Wednesday" are not that day, and a range of days is read also with the model on', async () => {
  const days = '22.12 Acme 9-13\n23.12 Acme 14-16\n24.12 Acme 9-13', heb = '22.12 גלים 9-13\n23.12 גלים 14-16\n24.12 גלים 9-13', hours = { start: '10', end: '12' }
  const which = 'Say it again with the days themselves, for example "Acme 9-12 Tuesday to Thursday".'
  // The model gives the day that is named: that one was changed or removed, or got the new report.
  for (const [text, answer] of [['everything before Wednesday was 10-12', op('change', { day: 'Wednesday', ...hours })], ['Acme until Wednesday was 10-12', op('change', { target: 'Acme', day: 'Wednesday', ...hours })], ['Acme until 23.12 was 10-12', op('change', { target: 'Acme', day: '23/12', ...hours })],
    ['Acme from Wednesday on 10-12', op('change', { target: 'Acme', day: 'Wednesday', ...hours })], ['remove everything after Tuesday', op('remove', { day: 'Tuesday' })], ['remove everything from Wednesday on', op('remove', { day: 'Wednesday' })],
    ['add Studio 54 9-12 after Tuesday', op('add', { customer: 'Studio 54', day: 'Tuesday', start: '9', end: '12' })], ['add Studio 54 9-12 every day until Thursday', op('add', { customer: 'Studio 54', day: 'Thursday', start: '9', end: '12' })]] as const) {
    for (const said of [undefined, answer]) expect(await change(days, text, said), text).toBe(which)
  }
  for (const [text, answer] of [['תמחק הכל לפני יום רביעי', op('remove', { day: 'יום רביעי' })], ['תוסיף שעה לגלים אחרי יום שלישי', op('add', { customer: 'גלים', day: 'יום שלישי', amount: 'שעה' })]] as const) for (const said of [undefined, answer]) expect(await change(heb, text, said), text).toBe(which)
  expect(await change(heb, 'גלים מיום רביעי והלאה 10-12', op('change', { target: 'גלים', day: 'יום רביעי', ...hours }))).toBe(which)
  // Every day between two is named. "Tuesday" of the draft was no "valid calendar date" as soon as the model was on.
  const two = ['22 10-12 Acme', '23 10-12 Acme', '24 9-13 Acme']
  for (const text of ['Acme 10-12 Tuesday to Wednesday', 'Acme 10-12 from Tuesday until Wednesday', 'Acme on Tuesday and Wednesday 10-12']) for (const said of [undefined, op('change', { target: 'Acme', day: 'Tuesday', until: 'Wednesday', ...hours }), op('change', { target: 'Acme', day: 'Tuesday', until: 'Wednesday', period: 'workdays', ...hours })]) expect(await change(days, text, said), text).toEqual(two)
  for (const said of [undefined, op('remove', { day: 'Tuesday', until: 'Wednesday' })]) expect(await change(days, 'remove Tuesday to Wednesday', said)).toEqual(['24 9-13 Acme'])
  for (const text of ['גלים 10-12 יום שלישי עד יום רביעי', 'גלים 10-12 מיום שלישי עד יום רביעי']) for (const said of [undefined, op('change', { target: 'גלים', day: 'יום שלישי', until: 'יום רביעי', ...hours })]) expect(await change(heb, text, said), text).toEqual(two.map(r => r.replace('Acme', 'גלים')))
  expect(await change(heb, 'גלים 10-12 מ-22.12 עד 23.12')).toEqual(two.map(r => r.replace('Acme', 'גלים')))
  // "not 22/12" is left out, also when the model gives it as the day of the change.
  for (const text of ['Acme 10-12, not on 22/12', 'all 10-12 except 22/12']) expect(await change(days, text, op('change', { target: /Acme/.test(text) ? 'Acme' : '', day: '22/12', ...hours })), text).toEqual(['22 9-13 Acme', '23 10-12 Acme', '24 10-12 Acme'])
  expect(await change(days, 'remove 23/12, not 22/12', op('remove', { day: '22/12' }))).toEqual(['22 9-13 Acme', '24 9-13 Acme'])
  // The day itself, a clock behind it and the words of a comment stay.
  expect(await change(days, 'Acme on Tuesday until 12', op('change', { target: 'Acme', day: 'Tuesday', end: '12' }))).toEqual(['22 9-12 Acme', '23 14-16 Acme', '24 9-13 Acme'])
  for (const said of [undefined, op('change', { target: 'Acme', day: 'Wednesday', ...hours, note: 'ready before Thursday' })]) expect(await change(days, 'Acme on Wednesday 10-12 note: ready before Thursday', said)).toEqual(['22 9-13 Acme', '23 10-12 Acme ready before Thursday', '24 9-13 Acme'])
})
const LIST = '22.12 Acme 9-12\n22.12 Orchid Labs 13-17\n23.12 Acme 9-13\n24.12 Studio 54 9-17', TUE = '22 9-12 Acme', TUE2 = '22 13-17 Orchid', WED = '23 9-13 Acme', THU = '24 9-17 Studio'
test('what is named behind "except" stays, and everything else that was named goes', async () => {
  // The rules removed exactly what should stay, and so does a model that gives it as the row to remove.
  const gone = (target: string) => op('remove', { target }), on = (day: string, more: Record<string, string> = {}) => op('remove', { day, ...more })
  for (const [text, answer, ...want] of [
    ['remove everything except Acme', gone('Acme'), TUE, WED], ['remove everything, except Acme', gone('Acme'), TUE, WED], ['remove all but Acme', op('remove', { exclude: 'Acme' }), TUE, WED], ['delete everything that is not Acme', gone('Acme'), TUE, WED], ['please remove everything other than the Acme reports', gone('Acme'), TUE, WED],
    ['keep only Acme', op('change', { target: 'Acme' }), TUE, WED], ['remove everything except Acme and Studio 54', gone('Studio 54'), TUE, WED, THU], ['remove Acme but not Orchid', gone('Orchid'), TUE2, THU], ['on Tuesday remove everything except Acme', gone('Acme'), TUE, WED, THU],
    ['remove everything except Wednesday', on('Wednesday'), WED], ['keep only Wednesday', on('Wednesday'), WED], ['remove all but 23.12', on('23.12'), WED], ['remove everything except Tuesday and Wednesday', on('Tuesday'), TUE, TUE2, WED],
    ['remove Acme except Wednesday', on('Wednesday', { target: 'Acme' }), TUE2, WED, THU], ['remove Acme, except on Tuesday', gone('Acme'), TUE, TUE2, THU], ['remove Acme, not Tuesday', gone('Acme'), TUE, TUE2, THU], ['remove Acme but not on Tuesday', on('Tuesday', { target: 'Acme' }), TUE, TUE2, THU]
  ] as [string, Answer, ...string[]][]) for (const model of [undefined, answer]) expect(await change(LIST, text, model), text).toEqual(want)
  for (const [text, name, want] of [['תמחק הכל חוץ מגלים', 'גלים', '24 9-12 גלים'], ['תמחק הכל, חוץ מגלים', 'גלים', '24 9-12 גלים'], ['תמחק את כולם מלבד אורנים', 'אורנים', '24 13-17 אורנים'], ['תמחק את כל מה שלא גלים', 'גלים', '24 9-12 גלים'], ['תשאיר רק את אורנים', 'אורנים', '24 13-17 אורנים']])
    for (const model of [undefined, gone(name)]) expect(await change(TWO, text, model), text).toEqual([want])
  // "Keep" beside the name of the row, and beside another one.
  expect(typeof await change(LIST, 'keep Acme', gone('Acme'))).toBe('string')
  for (const model of [undefined, gone('Orchid'), gone('Acme')]) expect(await change(LIST, 'remove Orchid but keep Acme', model)).toEqual([TUE, WED, THU])
  expect(await change(LIST, 'keep Acme, remove Orchid', gone('Orchid'))).toEqual([TUE, WED, THU])
  for (const model of [undefined, op('change', { target: 'Orchid', note: 'set' })]) expect(await change(LIST, 'keep the note but set Orchid to 3 hours', model), 'the note').not.toContain('22 13-17 Orchid but set Orchid to 3 hours')
  // A reason leaves nothing out.
  for (const model of [undefined, gone('Acme')]) expect(await change(LIST, 'remove Acme because it was not mine', model)).toEqual([TUE2, THU])
  // Two meanings, a part of a report, or nobody in this list.
  for (const text of ['remove everything except Acme on Tuesday', 'keep only Acme 9-12', 'remove everything except Acme 9-12', 'remove everything except the last hour of Acme', 'remove everything except Northwind', 'remove everything except Monday', 'remove Wednesday except Orchid'])
    for (const model of [undefined, gone(/Acme|Northwind|Orchid/.exec(text)?.[0] ?? 'Monday')]) expect(typeof await change(LIST, text, model), text).toBe('string')
})
test('a change passes over the day behind "except", and never over to it', async () => {
  const week = '22.12 Acme 9-12\n23.12 Acme 9-13\n24.12 Acme 9-17', more = ['22 9-12 Acme', '23 9-14 Acme', '24 9-18 Acme'], hours = (day: string) => op('change', { day, start: '9', end: '12' })
  for (const [text, answer, ...want] of [
    ['add an hour to all except Tuesday', op('change', { day: 'Tuesday', amount: 'an hour' }), ...more], ['תוסיף שעה לכולם חוץ מיום שלישי', op('change', { day: 'יום שלישי', amount: 'שעה' }), ...more], ['תוסיף שעה לכל הימים, חוץ מיום שלישי', null, ...more],
    ['all 9-12 except Wednesday', hours('Wednesday'), '22 9-12 Acme', '23 9-13 Acme', '24 9-12 Acme'], ['set all to 9-12, except Wednesday', op('change', { start: '9', end: '12' }), '22 9-12 Acme', '23 9-13 Acme', '24 9-12 Acme'], ['all except Wednesday 9-12', hours('Wednesday'), '22 9-12 Acme', '23 9-13 Acme', '24 9-12 Acme'],
    // Nothing but the day is still a day that goes, and "but" can begin the next change.
    ['except Tuesday', null, '23 9-13 Acme', '24 9-17 Acme'], ['9-12, but Tuesday 9-14', null, '22 9-14 Acme', '23 9-12 Acme', '24 9-12 Acme']
  ] as [string, Answer, ...string[]][]) for (const model of [undefined, answer]) expect(await change(week, text, model), text).toEqual(want)
  for (const [text, answer, ...want] of [
    ['Acme 2 hours except Tuesday', op('change', { target: 'Acme', amount: '2 hours', day: 'Tuesday' }), TUE, TUE2, '23 9-11 Acme', THU], ['add an hour to Acme except Tuesday', op('add', { customer: 'Acme', amount: 'an hour', day: 'Tuesday' }), TUE, TUE2, '23 9-14 Acme', THU],
    ['move Acme to Orchid except Tuesday', op('transfer', { customer: 'Acme', toCustomer: 'Orchid', day: 'Tuesday' }), TUE, TUE2, '23 9-13 Orchid', THU]
  ] as [string, Answer, ...string[]][]) for (const model of [undefined, answer]) expect(await change(LIST, text, model), text).toEqual(want)
  const asks = 'Say what changes, not what stays, for example "Wednesday 9-12" or "Acme 1 hour".'
  for (const [text, answer] of [['add an hour to everything except Acme', op('add', { customer: 'Acme', amount: 'an hour' })], ['move everything except Acme to Orchid', op('transfer', { customer: 'Acme', toCustomer: 'Orchid' })], ['all 9-12 except Tuesday 9-14', hours('Tuesday')], ['except Tuesday, all 9-12', null]] as [string, Answer][])
    for (const model of [undefined, answer]) expect(await change(LIST, text, model), text).toBe(asks)
  // The words for "to all of them", and what is kept of a report.
  expect(await change(week, 'תוסיף שעה לכולם')).toEqual(['22 9-13 Acme', '23 9-14 Acme', '24 9-18 Acme'])
  for (const [first, text, answer, want] of [[EN, 'keep only 3 hours of Orchid', op('change', { target: 'Orchid', amount: '3 hours' }), '24 13-16 Orchid'], [TWO, 'תשאיר 3 שעות באורנים', op('change', { target: 'אורנים', amount: '3 שעות' }), '24 13-16 אורנים']] as [string, string, Answer, string][])
    for (const model of [undefined, answer]) expect((await change(first, text, model) as string[])[1], text).toBe(want)
})
test('"not Wednesday" beside another day only says which day is meant, and costs no report', async () => {
  const on = (action: string, day: string, more: Record<string, string> = {}) => op(action, { day, ...more }), nine = { start: '9', end: '12' }, FOUR = [TUE, TUE2, WED]
  for (const [text, right, wrong, ...want] of [
    ['Studio 54 9-12 on Thursday, not on Wednesday', on('change', 'Thursday', { target: 'Studio 54', ...nine }), on('change', 'Wednesday', { target: 'Studio 54', ...nine }), ...FOUR, '24 9-12 Studio'],
    ['Thursday 9-12, not Wednesday', on('change', 'Thursday', nine), on('change', 'Wednesday', nine), ...FOUR, '24 9-12 Studio'], ['24.12 9-12, not 23.12', on('change', '24.12', nine), on('change', '23.12', nine), ...FOUR, '24 9-12 Studio'],
    ['add an hour on Thursday, not on Wednesday', on('change', 'Thursday', { amount: 'an hour' }), on('change', 'Wednesday', { amount: 'an hour' }), ...FOUR, '24 9-18 Studio'],
    ['add Acme 2 hours on Thursday, not Wednesday', on('add', 'Thursday', { customer: 'Acme', amount: '2 hours' }), on('add', 'Wednesday', { customer: 'Acme', amount: '2 hours' }), ...FOUR, THU, '24 120m Acme'],
    ['remove Wednesday, not Tuesday', on('remove', 'Wednesday'), on('remove', 'Tuesday'), TUE, TUE2, THU], ['remove 23.12, not 22.12', on('remove', '23.12'), on('remove', '22.12'), TUE, TUE2, THU],
    ['remove Acme on Wednesday, not on Tuesday', on('remove', 'Wednesday', { target: 'Acme' }), on('remove', 'Tuesday', { target: 'Acme' }), TUE, TUE2, THU],
    ['all 9-12, not Tuesday, not Wednesday', on('change', '', { ...nine, exclude: 'Tuesday, not Wednesday' }), on('change', '', nine), ...FOUR, '24 9-12 Studio']
  ] as [string, Answer, Answer, ...string[]][]) for (const model of [undefined, right, wrong]) expect(await change(LIST, text, model), text).toEqual(want)
  const week = '21.12 גלים 9-17\n22.12 גלים 9-12\n23.12 אורנים 9-13', [mon, tue, wed] = ['21 9-17 גלים', '22 9-12 גלים', '23 9-13 אורנים']
  for (const [text, ...want] of [['ביום רביעי 9-12, לא ביום שני', mon, tue, '23 9-12 אורנים'], ['תמחק את יום רביעי, לא ביום שלישי', mon, tue], ['Monday to Wednesday 9-11, not Tuesday', '21 9-11 גלים', tue, '23 9-11 אורנים'], ['Monday to Wednesday, except Tuesday, 9-11', '21 9-11 גלים', tue, '23 9-11 אורנים']])
    expect(await change(week, text), text).toEqual(want)
  // The date of a report is no reason to give it the hours of another customer. One report that is not on that day has nothing to correct.
  for (const model of [undefined, on('change', 'Wednesday', { target: 'Orchid' })]) expect(await change(LIST, 'Orchid was on Wednesday, not Tuesday', model)).toContain('Say what to change in the draft')
  expect(await change('27.12 Acme 9-12', 'Add 30 minutes, not yesterday')).toEqual(['27 9-12:30 Acme'])
})
test('hours that are added or left out are never the new hours of a report', async () => {
  const more = ['24 9-12 Acme', '24 13-17 Orchid', '24 17-18 Orchid'], hours = (target: string, start = '17', end = '18') => op('change', { target, start, end })
  for (const text of ['add 17-18 to Orchid', 'another 17-18 for Orchid']) for (const answer of [undefined, hours('Orchid')]) expect(await change(EN, text, answer), text).toEqual(more)
  expect(await change(TWO, 'תוסיף לאורנים 17-18', hours('אורנים'))).toEqual(['24 9-12 גלים', '24 13-17 אורנים', '24 17-18 אורנים'])
  for (const [first, text, name, start, end] of [[EN, 'Orchid 17-18 too', 'Orchid', '17', '18'], [TWO, 'אורנים גם 17-18', 'אורנים', '17', '18'], [EN, 'Orchid without 14-15', 'Orchid', '14', '15'], [TWO, 'אורנים בלי 14-15', 'אורנים', '14', '15'], [EN, 'cut Orchid at 15:00', 'Orchid', '15:00', '']]) expect(typeof await change(first, text, hours(name, start, end)), text).toBe('string')
  for (const text of ['Orchid was 13-16, not 13-17', 'Orchid not 13-17 but 13-16', 'cut Orchid to 13-16']) expect(await change(EN, text, hours('Orchid', '13', '16')), text).toEqual(['24 9-12 Acme', '24 13-16 Orchid'])
})
// Two banks, two customers called "Orchid", and two tasks of Acme.
const more = [...routes, route(106, 'בנק רימון', 'אתר', 'אפיון'), route(107, 'Orchid Bank', 'Core', 'Design'), route(108, 'Acme', 'Mobile', 'Release')]
test('the customer that a report has already is no other customer or task of that name', async () => {
  const among = async (first: string, text: string) => { const got = await reviseRows(text, await draft(first) as never, reader(undefined, more), () => true) as never as Got; return got.rows ? show(got.rows) : ['asks'] }
  const days = '21.12 Acme 9-17\n22.12 Orchid Labs 9-17\n23.12 Acme 9-17', LAST = '24.12 אורנים 9-12, גלים 13-17'
  for (const [first, text, ...want] of [
    [EN, 'Thursday Orchid Labs note: call', '24 9-12 Acme', '24 13-17 Orchid call'], [EN, 'Orchid Labs on Thursday, comment: call', '24 9-12 Acme', '24 13-17 Orchid call'], [EN, '24.12 Orchid Labs, note: call', '24 9-12 Acme', '24 13-17 Orchid call'],
    [LAST, 'בנק גלים הערה: שיחה', '24 9-12 אורנים', '24 13-17 גלים שיחה'], [LAST, 'ביום חמישי בנק גלים הערה: שיחה', '24 9-12 אורנים', '24 13-17 גלים שיחה'], [LAST, 'ביום חמישי בבנק גלים הערה: שיחה', '24 9-12 אורנים', '24 13-17 גלים שיחה'],
    // One report keeps its task: "Acme" is no other task of Acme, "Orchid" no other customer.
    ['24.12 Acme 9-12', 'Acme 4 hours', '24 9-13 Acme'], ['24.12 Acme 9-12', 'Acme 9-13', '24 9-13 Acme'], ['24.12 Acme 9-12', 'Acme note: call', '24 9-12 Acme call'], ['23.12 Acme 9-12\n24.12 Acme 9-12', 'Thursday Acme note: call', '23 9-12 Acme', '24 9-12 Acme call'],
    ['24.12 Orchid Labs 13-17', 'Orchid note: call', '24 13-17 Orchid call'], ['24.12 Orchid Labs 13-17', 'Orchid 3 hours', '24 13-16 Orchid'],
    [days, 'Acme 8.5 hours every day', '21 9-17:30 Acme', '22 9-17 Orchid', '23 9-17:30 Acme'],
    // The name with a day and nothing else says no change.
    [EN, 'Thursday Orchid Labs', 'asks'], [LAST, 'ביום חמישי בנק גלים', 'asks'],
    // Another customer or task is still found.
    ['24.12 Orchid Labs 13-17', 'change to Orchid Bank', '24 13-17 Bank'], ['24.12 Orchid Labs 13-17', 'Orchid Bank 13-16', '24 13-16 Bank'], ['24.12 Acme 9-12', 'Acme Release 9-13', '24 9-13 Release'], [days, 'everything Orchid Labs', '21 9-17 Orchid', '22 9-17 Orchid', '23 9-17 Orchid']
  ]) expect(await among(first, text), text).toEqual(want)
  // "רימון" is called "בנק רימון" as well, and only another customer has "בנק" in its name.
  const short = [...routes.filter(r => r.id !== 'r106'), route(106, 'רימון', 'אתר', 'אפיון')], at = [{ date: '2026-12-24', from: '09:00', to: '12:00', comment: 'שוטף', routeId: 'r102' }, { date: '2026-12-24', from: '13:00', to: '17:00', comment: 'שוטף', routeId: 'r106' }]
  expect(show((await reviseRows('ביום חמישי בנק רימון הערה: שיחה', at as never, reader(undefined, short), () => true) as never as Got).rows!)).toEqual(['24 9-12 אורנים', '24 13-17 רימון שיחה'])
})
test('every question about a change takes the answer that it gives as an example', async () => {
  // As on screen: the answer goes behind the sentence that the question keeps.
  const answered = async (first: string, text: string, reply: string) => {
    const rows = await draft(first), got = await reviseRows(text, rows as never, reader(), () => true) as never as Got
    if (!got.ask) throw Error(`"${text}" asks nothing`)
    const then = await reviseRows(`${got.ask.base} ${reply}`.trim(), rows as never, reader(), () => true) as never as Got
    return then.rows ? show(then.rows) : then.ask?.question ?? then.kind
  }
  for (const [first, text, reply, ...want] of [
    [EN, 'remove Orchid 14-15', 'Orchid 13-14', '24 9-12 Acme', '24 13-14 Orchid'], [TWO, 'תמחק את אורנים 14-15', 'אורנים 13-14', '24 9-12 גלים', '24 13-14 אורנים'], [EN, 'Orchid without 14-15', 'Orchid 13-14', '24 9-12 Acme', '24 13-14 Orchid'], [EN, 'cut Orchid at 15:00', 'Orchid 13-15', '24 9-12 Acme', '24 13-15 Orchid'],
    [EN, 'Orchid also 17-18', 'add 17-18 to Orchid', '24 9-12 Acme', '24 13-17 Orchid', '24 17-18 Orchid'], [TWO, 'אורנים גם 17-18', 'תוסיף לאורנים 17-18', '24 9-12 גלים', '24 13-17 אורנים', '24 17-18 אורנים'],
    [EN, 'drop an hour from Orchid', 'Orchid 1 hour less', '24 9-12 Acme', '24 13-16 Orchid'], [EN, 'remove the last hour of Orchid', 'Orchid 3 hours', '24 9-12 Acme', '24 13-16 Orchid'], [TWO, 'אורנים לקח לי שעה יותר ממה שחשבתי', 'אורנים שעה יותר', '24 9-12 גלים', '24 13-18 אורנים'],
    ['24.12 Acme 9-12', 'also 13-15', '(Acme)', '24 9-12 Acme', '24 13-15 Acme'], ['24.12 גלים 9-12', 'וגם 13-15', '(בנק גלים)', '24 9-12 גלים', '24 13-15 גלים'], [EN, 'on Thursday also 17-18', '(Orchid Labs)', '24 9-12 Acme', '24 13-17 Orchid', '24 17-18 Orchid'],
    [EN, 'also Orchid 1 hour', 'Orchid 1 hour more', '24 9-12 Acme', '24 13-18 Orchid'], [EN, 'also Orchid 16-19', 'add 17-19 to Orchid', '24 9-12 Acme', '24 13-17 Orchid', '24 17-19 Orchid'],
    [EN, 'remove Acme and Orchid', 'remove Acme', '24 13-17 Orchid'], [EN, 'Acme and Orchid 2 hours', 'Acme 2 hours', '24 9-11 Acme', '24 13-17 Orchid'], [EN + ', Studio 54 17-18', 'move an hour from Orchid and Studio 54 to Acme', 'move 1 hour from Orchid to Acme', '24 9-12 Acme', '24 13-16 Orchid', '24 16-17 Acme', '24 17-18 Studio'],
    [EN, 'make it better', 'Acme 2 hours', '24 9-11 Acme', '24 13-17 Orchid'],
    [EN, 'add to the comment of Studio 54: call', 'add to the comment of Acme: call', '24 9-12 Acme call', '24 13-17 Orchid'],
    // A short answer still completes the first sentence.
    [EN, 'shift Orchid an hour', 'later', '24 9-12 Acme', '24 14-18 Orchid'], [EN, 'move the last hour from Orchid to Acme', '1 hour', ...ENGLISH], [EN, 'Acme', '2 hours', '24 9-11 Acme', '24 13-17 Orchid'], [EN, 'Orchid 3 hours slides', 'note: slides', '24 9-12 Acme', '24 13-16 Orchid slides']
  ]) expect(await answered(first, text, reply), `${text} > ${reply}`).toEqual(want)
})
test('a day alone never changes the reports of two customers', async () => {
  const days = '23.12 Acme 9-12, Orchid Labs 13-17\n24.12 Acme 9-12, Orchid Labs 13-17'
  for (const text of ['make Thursday a full day', 'Thursday note: call', 'Thursday until 15:00']) expect(await change(days, text), text).toBe('Which customer should change?')
  expect(await change(days, 'Thursday until 15:00 (Orchid Labs)')).toEqual(['23 9-12 Acme', '23 13-17 Orchid', '24 9-12 Acme', '24 13-15 Orchid'])
})

// The model gives eight reports at most, and may leave one out of a shorter list.
const DAYS = [6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 20, 21], NAMES = ['גלים', 'אורנים', 'Acme', 'Orchid']
const line = (i: number, hours = '9-17') => `${DAYS[i]}.12 ${NAMES[i % 4]} ${hours}`
const lines = (n: number, hours?: string) => Array.from({ length: n }, (_, i) => line(i, hours))
const rows = (n: number, hours = '9-17') => Array.from({ length: n }, (_, i) => `${DAYS[i]} ${hours} ${NAMES[i % 4]}`)
const add = (i: number, more: Record<string, string> = {}) => ({ action: 'add', customer: NAMES[i % 4], day: `${DAYS[i]}.12`, start: '9', end: '17', ...more })
const adds = (...at: number[]) => ({ intent: 'create', ops: at.map(i => add(i)) })
const first8 = [0, 1, 2, 3, 4, 5, 6, 7]
const list = async (text: string, answer?: Answer) => { const got = await read(text, answer); return got.rows ? show(got.rows) : got.ask?.question ?? got.kind }
test.describe('a list keeps every report with the model on', () => {
  for (const n of [9, 10, 12]) test(`${n} lines, the model gives 8`, async () => {
    expect(await list(lines(n).join('\n'), adds(...first8))).toEqual(rows(n))
    expect(await list(lines(n).join(', '), adds(...first8))).toEqual(rows(n))
    expect(await list(lines(n, '8 שעות').join('\n'), { intent: 'create', ops: first8.map(i => add(i, { start: '', end: '', amount: '8 שעות' })) })).toEqual(rows(n, '480m'))
  })
  test('one left out of a shorter list, a wrong day, a wrong customer, a question', async () => {
    for (const [n, answer] of [[3, adds(0, 2)], [5, adds(0, 2, 3, 4)], [8, adds(0, 1, 2, 3, 4, 6, 7)], [10, { intent: 'create', ops: [add(0, { day: '7.12', end: '17' }), ...first8.slice(1).map(i => add(i))] }],
      [10, { intent: 'create', ops: [add(0, { customer: 'אורנים' }), add(1, { customer: 'גלים' }), ...first8.slice(2).map(i => add(i))] }], [5, { intent: 'create', ops: [...adds(0, 1, 2, 3).ops, { action: 'clarify' }] }]] as [number, Answer][])
      expect(await list(lines(n).join('\n'), answer)).toEqual(rows(n))
    expect(await list('20.12 גלים 9-12 ואורנים 13-17\n21.12 Acme 9-17', { intent: 'create', ops: [add(0, { day: '20.12', end: '12' }), add(2, { day: '21.12' })] })).toEqual(['20 9-12 גלים', '20 13-17 אורנים', '21 9-17 Acme'])
  })
  test('a customer nobody knows stays in the list as an open choice, and nothing after it is lost', async () => {
    const text = lines(12).map((l, i) => i === 4 ? '10.12 Unknown Co 9-17' : l).join('\n')
    const got = await list(text, { intent: 'create', ops: first8.map(i => add(i, i === 4 ? { customer: 'Unknown Co' } : {})) })
    expect(got).toHaveLength(12)
    expect(got[4]).toMatch(/^10 9-17 \?/)
    expect(await list(lines(5).map((l, i) => i === 4 ? '10.12 Unknown Co 9-17' : l).join('\n'), { intent: 'create', ops: [add(0), add(2), add(3), add(4, { customer: 'Unknown Co' })] })).toHaveLength(5)
  })
  test('a heading or a sum does not cost the reports, and the list says that it was not read', async () => {
    for (const text of ['שעות דצמבר\n' + lines(10).join('\n'), lines(10).join('\n') + '\nסה"כ 80 שעות', lines(10).join('\n') + '\nTotal 80 hours']) {
      const got = await read(text, adds(...first8))
      expect(show(got.rows!), text).toEqual(rows(10))
      expect(got.notice).toContain('Part of your text may be missing')
    }
  })
  test('what the model leaves out on purpose does not come back, and the list says that something is missing', async () => {
    for (const [text, ...want] of [['6.12 גלים 9-17\n7.12 אורנים 9-17 בוטל\n8.12 Acme 9-17', '6 9-17 גלים', '8 9-17 Acme'], ['6.12 גלים 9-12, סליחה 9-17\n8.12 Acme 9-17', '6 9-17 גלים', '8 9-17 Acme'], ['6.12 גלים 9-17\n6.12 גלים 9-17\n8.12 Acme 9-17', '6 9-17 גלים', '8 9-17 Acme']]) {
      const got = await read(text, adds(0, 2))
      expect(show(got.rows!), text).toEqual(want)
      expect(got.notice, text).toContain('Part of your text may be missing')
    }
    // Nothing is missing here: no word about it.
    expect((await read('6.12 גלים 9-17\n7.12 לא עבדתי\n8.12 Acme 9-17', adds(0, 2))).notice).toBeUndefined()
  })
})

test('a run of days in one line of a list is not the day of the other lines, and an excluded day never comes back', async () => {
  const run = { action: 'add', customer: 'גלים', day: '06/12/2026', until: '10/12/2026', exclude: 'יום שלישי', period: 'workdays', start: '9', end: '17' }, week = ['6 9-17 גלים', '7 9-17 גלים', '9 9-17 גלים', '10 9-17 גלים']
  const text = '6.12-10.12 גלים 9-17 חוץ מיום שלישי\n13.12 אורנים 9-17\n14.12 Acme 9-17', other = { action: 'add', customer: 'אורנים', day: '13.12', start: '9', end: '17' }
  expect(await list(text, { intent: 'create', ops: [run, other, { ...other, customer: 'Acme', day: '14.12' }] })).toEqual([...week, '13 9-17 אורנים', '14 9-17 Acme'])
  const got = await read(text, { intent: 'create', ops: [run, other] })
  expect(show(got.rows!)).toEqual([...week, '13 9-17 אורנים'])
  expect(got.notice).toContain('Part of your text may be missing')
})

test.describe('a complete report without a day is never refused or replaced because of the model', () => {
  const WRONG: [string, (text: string) => Answer][] = [
    ['asks', () => ({ intent: 'clarify', ops: [{ action: 'clarify' }] })], ['asks beside a report', text => ({ intent: 'clarify', ops: [{ action: 'add', customer: text.split(' ')[0] }] })],
    ['fails', () => ({ broken: true })], ['invents a name', () => ({ intent: 'create', ops: [{ action: 'add', customer: 'Nobody' }] })],
    ['sees new hours for an old report', text => ({ intent: 'edit', field: 'range', change: /\d+-\d+/.exec(text)?.[0] ?? 'x', ops: [] })], ['sees a new comment', text => ({ intent: 'edit', field: 'comment', change: text.split(' ').pop(), ops: [] })],
    ['says the same', () => ({ intent: 'create', ops: [{ action: 'same' }] })], ['wants to copy', () => ({ intent: 'create', ops: [{ action: 'copy' }] })], ['wants the meetings', () => ({ intent: 'create', ops: [{ action: 'meetings' }] })],
    ['sees a week', text => ({ intent: 'create', ops: [{ action: 'add', customer: text.split(' ')[0], period: 'week' }] })], ['sees a month', text => ({ intent: 'create', ops: [{ action: 'add', customer: text.split(' ')[0], period: 'month' }] })]]
  for (const [says, answer] of WRONG) test(`the model ${says}`, async () => {
    for (const [text, date, hours, comment] of [['גלים 9-12 אפיון', '2026-12-27', '09:00-12:00', 'אפיון'], ['Acme 9-12 design review', '2026-12-27', '09:00-12:00', 'design review'], ['אורנים 9-12 פגישת צוות', '2026-12-27', '09:00-12:00', 'פגישת צוות'],
      ['Acme 9-10 daily standup', '2026-12-27', '09:00-10:00', 'daily standup'], ['גלים 24.12 9-12 אפיון', '2026-12-24', '09:00-12:00', 'אפיון'],
      // Words of the work that could be a period or an order, and an own comment.
      ['גלים 9-12 סיכום חודש', today, '09:00-12:00', 'סיכום חודש'], ['גלים 9-12 תכנון שבועי', today, '09:00-12:00', 'תכנון שבועי'], ['גלים 9-12 שיחה על שינוי מסך', today, '09:00-12:00', 'שיחה על שינוי מסך'], ['גלים 9-12 שחזור נתונים', today, '09:00-12:00', 'שחזור נתונים'],
      ['Acme 9-12 update docs', today, '09:00-12:00', 'update docs'], ['Acme 9-12 delete old files', today, '09:00-12:00', 'delete old files'], ['Acme 9-12 month end report', today, '09:00-12:00', 'month end report'], ['Acme status update 9-12', today, '09:00-12:00', 'status update'],
      ['Acme 9-12 note: only the tests, not the docs', today, '09:00-12:00', 'only the tests, not the docs'], ['גלים 9-12 הערה: לא הושלם', today, '09:00-12:00', 'לא הושלם']]) {
      const got = await read(text, answer(text))
      expect(got.kind, text).toBe('draft')
      expect([got.draft!.dateField, got.draft!.from + '-' + got.draft!.to, got.draft!.comment, got.draft!.fallback], text).toEqual([date, hours, comment, false])
    }
    expect(await list('אורנים 3 שעות פגישת צוות', answer('אורנים 3 שעות פגישת צוות'))).toEqual(['27 180m אורנים פגישת צוות'])
  })
  test('an order, a period and what was cancelled are no words of the work', async () => {
    const asks: Answer = { intent: 'clarify', ops: [{ action: 'clarify' }] }, edits: Answer = { intent: 'edit', field: 'range', change: '9-12', ops: [] }
    for (const text of ['Acme 9-12 delete', 'Acme 9-12 delete the report', 'Acme 9-12 change it', 'Acme 9-12 change the text to demo', 'Acme 9-12 update the hours', 'Acme 9-12 copy to tomorrow', 'Acme 9-12 fill missing days', 'update Acme 9-12', 'Acme update 9-12', 'move review Acme 9-12']) expect((await read(text, edits)).kind, text).toMatch(/^(?:edit|error)$/)
    for (const text of ['Acme 9-12 all week', 'Acme 9-12 until the end of the month', 'Acme 9-12 on a daily basis', 'Acme 9-12 cancelled', 'גלים 9-12 יומי', 'גלים 9-12 כל השבוע', 'גלים 9-12 על בסיס שבועי', 'גלים 9-12 אותו דבר', 'גלים 9-12 כמו אתמול', 'גלים 9-12 בוטל', 'גלים 9-12 לחזור על אתמול'])
      for (const answer of [asks, edits]) expect((await read(text, answer)).kind, text).not.toBe('draft')
  })
  test('a list with such words stays a list', async () => {
    const text = 'Acme 9-12 update docs\nאורנים 13-17 סיכום חודש', want = ['27 9-12 Acme update docs', '27 13-17 אורנים סיכום חודש']
    for (const [says, answer] of WRONG) expect(await list(text, answer(text)), says).toEqual(want)
    expect((await read('Acme 9-12 delete it\nאורנים 13-17', { broken: true })).kind).toBe('error')
  })
  test('a week that only the model saw fills no day', async () => {
    for (const text of ['גלים 9', 'גלים 9-', 'גלים אפיון']) for (const period of ['week', 'month', 'workdays']) expect((await read(text, { intent: 'create', ops: [{ action: 'add', customer: 'גלים', period }] })).draft, text + ' ' + period).toMatchObject({ dateField: today, from: null, to: null })
    expect(minutes(await list('גלים כל השבוע', { intent: 'create', ops: [{ action: 'add', customer: 'גלים', period: 'week' }] }) as string[])).toBe(45 * 60)
  })
  test('the summary of the month is one report, the model on or off', async () => {
    for (const answer of [undefined, null, ...['single', 'week', 'month'].map(period => ({ intent: 'create', ops: [{ action: 'add', customer: 'גלים', amount: '3 שעות', period }] }))])
      for (const comment of ['סיכום החודש', 'תכנון השבוע', 'סגירת חודש']) expect(await list('גלים 3 שעות ' + comment, answer)).toEqual(['27 180m גלים ' + comment])
    expect(await list('Acme 3h month end tests')).toEqual(['27 180m Acme month end tests'])
    // The week itself, a heading in front, "each day", and the report that is to be completed still name days.
    const week = (customer: string) => ({ intent: 'create', ops: [{ action: 'add', customer, start: '9', end: '12', period: 'week' }] })
    for (const text of ['גלים 9-12 השבוע', 'דוח השבוע גלים 9-12']) expect(minutes(await list(text, week('גלים')) as string[]), text).toBe(15 * 60)
    expect(minutes(await list('week report: Acme 9-12 every day', week('Acme')) as string[])).toBe(15 * 60)
    expect(minutes(await list('גלים שעתיים ביום סיכום החודש') as string[])).toBe(46 * 60)
    for (const answer of [undefined, { intent: 'create', ops: [{ action: 'fill', customer: 'גלים', period: 'week' }] }]) expect((await read('תשלים את דוח השבוע עם גלים', answer)).ask?.question).toBe('Those days have not passed yet. Which past days should I complete?')
  })
  test('the rest of the day is a share, permits and a REST API are work', async () => {
    for (const answer of [undefined, null, { intent: 'clarify', ops: [{ action: 'clarify' }] }, { broken: true }]) {
      expect(await list('גלים 3 שעות בדיקת היתרים', answer)).toEqual(['27 180m גלים בדיקת היתרים'])
      expect(await list('גלים 3 שעות השארת הודעה', answer)).toEqual(['27 180m גלים השארת הודעה'])
      expect(await list('Acme 3h fix the rest endpoint', answer)).toEqual(['27 180m Acme fix the rest endpoint'])
      for (const text of ['גלים 3 שעות והשאר אורנים', 'גלים 3 שעות ובשאר היום אורנים', 'Acme 3h and the rest Orchid Labs']) expect(minutes(await list(text, answer) as string[]), text).toBe(9 * 60)
    }
  })
  test('two reports in one sentence stay two', async () => {
    for (const text of ['גלים 9-12, אורנים 13-17', 'גלים 9-12\nאורנים 13-17']) for (const [says, answer] of WRONG) expect(await list(text, answer(text)), says).toEqual(['27 9-12 גלים', '27 13-17 אורנים'])
  })
  test('what is incomplete still asks, and a change that is asked for stays a change', async () => {
    const asks: Answer = { intent: 'clarify', ops: [{ action: 'clarify' }] }
    for (const text of ['Acme קצת עבודה', 'גלים', 'Nobody Knows 9-12', 'Acme 9-12 not sure', 'כמה שעות גלים 9-12', 'לא עבדתי על גלים 9-12']) expect((await read(text, asks)).kind, text).not.toBe('draft')
    expect((await read('change yesterday to 10-14', { intent: 'edit', field: 'range', change: '10-14', ops: [] })).kind).toBe('edit')
    expect((await read('Acme קצת עבודה', { intent: 'create', ops: [{ action: 'same' }] })).draft).toMatchObject({ dateField: today, from: null, comment: 'קצת עבודה' })
  })
  test('the same as an older day copies that day, and only where the text has a word for it', async () => {
    const worked = { ...calendar.find(d => d.date === '2026-12-21')!, reports: [{ taskId: 101, hours_HHMM: '03:00', from: '09:00', to: '12:00', comment: 'plan' }] }, other = { ...calendar.find(d => d.date === '2026-12-20')!, reports: [{ taskId: 103, hours_HHMM: '02:00', from: '14:00', to: '16:00', comment: 'other' }] }
    const own = calendar.map(d => d.date === worked.date ? worked : d.date === other.date ? other : d)
    const copied = async (text: string, op: Record<string, string>) => {
      const got = await readSentence(text, { ...(reader({ intent: 'create', ops: [{ action: 'same', ...op }] }) as object), ctx: buildSmartContext({ ...world, own, read: async (a: string, b: string) => ({ days: own.filter(d => d.date >= a && d.date <= b) }) } as never) } as never, () => true) as never as Got
      return got.rows ? show(got.rows) : got.ask?.question ?? got.kind
    }
    expect(await copied('today like last Monday', { day: 'today', target: 'last Monday' })).toEqual(['27 9-12 גלים plan'])
    for (const target of ['', 'report']) expect(await copied('same report today', { day: 'today', target })).toEqual(['27 9-12 גלים plan'])
  })
})

// The Edit form. The report is Wednesday 23 December, 09:00–12:30, customer Acme.
const choices = routes.map(r => ({ value: r.id, customer: r.customerName, project: r.projectName, task: r.name, customerNames: [r.customerName] }))
const edit = (text: string) => readEdit(text, { date: '2026-12-23', today, base: { from: '09:00', to: '12:30', comment: 'slides' }, choices, current: 'r103' })
test('Edit: a part of a report for another customer is refused, the report never shrinks to that part', () => {
  for (const text of ['תעביר שעה לגלים', 'תעביר שעה מ-Acme לגלים', 'תעביר מ-Acme לגלים שעה', 'move from Acme to Orchid, 2 hours', 'transfer an hour to Orchid', 'move half to Orchid']) expect(() => edit(text), text).toThrow(/one report only/)
  for (const text of ['one hour of it was Orchid', '2 hours of it for Orchid', 'the last hour of it was Orchid', 'half of the report was Orchid', 'שעה מזה לגלים', 'שעתיים מתוך זה לגלים', 'שעה מהדיווח לגלים']) expect(() => edit(text), text).toThrow(/one report only/)
  for (const text of ['2 hours', '2 hours of it', 'שעתיים']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '11:00', comment: 'slides' })
  expect(edit('move to Orchid 2 hours')).toMatchObject({ option: 'r104', from: '09:00', to: '11:00' })
  expect(edit('move from Acme to Orchid 10-12')).toMatchObject({ option: 'r104', from: '10:00', to: '12:00', comment: 'slides' })
})

test('a break is never the length, the hours or the comment of a report', async () => {
  const breaks = ['הייתה הפסקה של חצי שעה', 'הפסקת צהריים חצי שעה', 'עם הפסקה של 30 דקות', 'כולל הפסקה של שעה', 'הפסקנו ב-12:30 לחצי שעה', 'הפסקה 12:00-12:30', '30 min break', 'with a 30-minute break',
    'half-hour break', 'lunch 30 min', 'we paused for 20 minutes', 'break 12:00-12:30', '9-12, 30 min break', 'an hour break', 'I took an hour break', 'an hour for lunch', 'one hour lunch break']
  for (const text of [...breaks, 'עשיתי הפסקה, חצי שעה', 'move to Orchid, 30 min break']) expect(() => edit(text), text).toThrow('It is not clear what this break changes. To take it off, write “30 minutes less”')
  // What the message says works, and so do hours beside the word and a comment about a break.
  for (const text of ['30 minutes less', 'חצי שעה פחות', 'take 30 minutes off', 'תקזז חצי שעה', 'הפסקתי ב-12:00', 'stopped at 12']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:00', comment: 'slides' })
  expect(edit('10-12 after the break')).toMatchObject({ from: '10:00', to: '12:00', comment: 'after the break' })
  expect(edit('10-12, comment: 30 min break')).toMatchObject({ from: '10:00', to: '12:00', comment: '30 min break' })
  expect(edit('2h lunch with the customer')).toMatchObject({ from: '09:00', to: '11:00', comment: 'lunch with the customer' })
  // The same in a list, also when the model takes it for the new length, the new hours or a new report.
  for (const text of breaks) expect(await change('24.12 אורנים 9-12:30', text), text).toContain('time to add or take off?')
  for (const answer of [undefined, ...['change', 'remove', 'add'].map(action => op(action, { [action === 'add' ? 'customer' : 'target']: 'אורנים', amount: 'חצי שעה' }))])
    expect(await change(TWO, 'באורנים הייתה הפסקה של חצי שעה', answer as Answer | undefined)).toContain('time to add or take off?')
  expect(await change('24.12 אורנים 9-12:30', 'break 12:00-12:30', op('change', { start: '12:00', end: '12:30' }))).toContain('time to add or take off?')
  // "Add a break" adds no work to a customer. A report about a lunch does.
  for (const [first, text, customer, amount] of [[TWO, 'תוסיף הפסקה של חצי שעה לאורנים', 'אורנים', 'חצי שעה'], [TWO, 'הייתה גם הפסקה של חצי שעה באורנים', 'אורנים', 'חצי שעה'], [EN, 'add a 30 min break to Orchid', 'Orchid', '30 min'], [EN, 'also a break of 30 minutes at Orchid', 'Orchid', '30 minutes']])
    for (const answer of [undefined, op('add', { customer, amount })]) expect(await change(first, text, answer), text).toContain('time to add or take off?')
  expect(await change(EN, 'add Acme 17-18 lunch')).toEqual(['24 9-12 Acme', '24 13-17 Orchid', '24 17-18 Acme lunch'])
  expect(await change(TWO, 'add Acme 1h lunch workshop', op('add', { customer: 'Acme', amount: '1h', note: 'lunch workshop' }))).toEqual(['24 9-12 גלים', '24 13-17 אורנים', '24 60m Acme lunch workshop'])
})

test('a report keeps its date: another day is refused with what to do instead, its own day is only left out', async () => {
  // The report of Wednesday 23 December, today is the Sunday after it.
  for (const text of ['תשנה תאריך ל-24.12', 'תשנה את התאריך ל-24.12', 'תשנה יום לחמישי', 'תעביר ל-24.12', 'תעביר ליום חמישי', 'תעביר לאתמול', 'תעביר ליום אחר', 'זה היה ב-24.12', 'התאריך לא נכון', '24.12', '24.12 10-12', '24/12 10-12', 'ביום חמישי 10-12',
    '24.12, comment: design', 'change date to 24.12', 'change the date to 24/12', 'move to 24.12', 'move to Thursday', 'move to 24 December', 'the 24th 10-12', '23 November 10-12', 'wrong date', 'change the date', '10-12, move to 24.12', 'change the comment to demo and move to 24.12', 'Thu 10-12', 'change date to Thu', 'on Thursday 2 hours at Acme'])
    expect(() => edit(text), text).toThrow('This edit is for 2026-12-23. Select the report on the intended day. A report keeps its date: to move it, log it again on the right day and then delete this one.')
  for (const text of ['23.12 10-12', '23/12 10-12', 'ב-23.12 10-12', '23.12, 10-12', 'תשנה תאריך ל-23.12 ושעות 10-12', 'date 23.12 10-12', '23 December 10-12', 'Wednesday 10-12', 'ביום רביעי 10-12']) expect(edit(text), text).toMatchObject({ from: '10:00', to: '12:00', comment: 'slides' })
  for (const text of ['23.12', 'תשנה תאריך ל-23.12', 'change date to 23.12']) expect(() => edit(text), text).toThrow('No changes detected.')
  // The small word before the day goes with it. "start at 8 on Wednesday" gave the report the comment "start on".
  for (const [text, from, to] of [['start at 8 on Wednesday', '08:00', '12:30'], ['on Wednesday start at 8', '08:00', '12:30'], ['start at 8 on 23/12', '08:00', '12:30'], ['until 14:00 on Wednesday', '09:00', '14:00'], ['finish on Wednesday at 14:00', '09:00', '14:00'], ['total 2 hours on Wednesday', '09:00', '11:00'],
    ['it was 2 hours on Wednesday', '09:00', '11:00'], ['on Wednesday it was 2 hours', '09:00', '11:00'], ['2 hours of Wednesday', '09:00', '11:00'], ['the report on Wednesday was 2 hours', '09:00', '11:00'], ['the hours on Wednesday were 10-12', '10:00', '12:00'], ['keep only 2 hours on Wednesday', '09:00', '11:00'],
    ['I started at 8 on Wednesday', '08:00', '12:30'], ['התחלתי ב-8 ביום רביעי', '08:00', '12:30'], ['סה"כ שעתיים ביום רביעי', '09:00', '11:00']]) expect(edit(text), text).toMatchObject({ from, to, comment: 'slides' })
  // A number with a dot that is no day of these weeks, "extend", and a day among the words of the work.
  expect(edit('move to 10.30')).toMatchObject({ from: '10:30', to: '14:00', comment: 'slides' })
  expect(edit('תאריך עד 14:00')).toMatchObject({ from: '09:00', to: '14:00', comment: 'slides' })
  for (const text of ['release for 24.12', 'version 2.10', '10 decisions', 'fix the date field']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: text })
  expect(edit('comment: move to 24.12')).toMatchObject({ from: '09:00', to: '12:30', comment: 'move to 24.12' })
})

test('Edit: the customer that the report has already is no other customer or task, and no new comment', () => {
  const all = more.map(r => ({ value: r.id, customer: r.customerName, project: r.projectName, task: r.name, customerNames: [r.customerName] }))
  const on = (current: string, text: string) => readEdit(text, { date: '2026-12-23', today, base: { from: '09:00', to: '12:30', comment: 'slides' }, choices: all, current })
  for (const [current, text, from, to] of [['r103', 'Acme 4 hours', '09:00', '13:00'], ['r103', '4 hours for Acme', '09:00', '13:00'], ['r103', 'Acme, until 14:00', '09:00', '14:00'], ['r103', 'Acme 10-12', '10:00', '12:00'], ['r104', 'Orchid 4 hours', '09:00', '13:00'], ['r104', 'Orchid Labs: 4 hours', '09:00', '13:00'], ['r107', 'Orchid until 14:00', '09:00', '14:00'],
    ['r101', 'בנק 4 שעות', '09:00', '13:00'], ['r101', '4 שעות לבנק גלים', '09:00', '13:00'], ['r101', 'בגלים 9-13', '09:00', '13:00']]) expect(on(current, text), text).toMatchObject({ from, to, comment: 'slides', option: null, search: '' })
  for (const [text, comment] of [['Acme, note: call', 'call'], ['Acme 9-12, kickoff', 'kickoff'], ['Acme, kickoff', 'Acme, kickoff'], ['kickoff with Acme', 'kickoff with Acme']]) expect(on('r103', text), text).toMatchObject({ comment, option: null, search: '' })
  expect(() => on('r103', 'Acme 25 hours')).toThrow('Check the duration')
  // Another one is still found, and the name alone asks for a change.
  for (const [current, text, option] of [['r103', 'move to Acme 4 hours', 'r108'], ['r103', 'Acme Release 4 hours', 'r108'], ['r103', 'Acme', 'r108'], ['r104', 'change to Orchid', 'r107'], ['r104', 'Orchid', 'r107'], ['r104', 'Orchid Bank 4 hours', 'r107'], ['r101', 'בנק רימון 4 שעות', 'r106']]) expect(on(current, text).option, text).toBe(option)
})
test('Edit: a piece of the report is never its new hours', () => {
  for (const text of ['remove 10-11', 'take off 10:00-11:00', 'without 10-11', 'add 13-14', 'another 13-14', 'cut at 12:00', 'remove from 12:00', 'תוריד 10-11', 'תוריד את 10-11', 'תוריד מ-12:00', 'בלי 10-11', 'תמחק את 10-11', 'תוסיף 13-14', 'גם 13-14', 'תקצר ב-12:00']) expect(() => edit(text), text).toThrow('That is not clear.')
  for (const [text, from, to] of [['shorten to 9-11', '09:00', '11:00'], ['shorten 9-11', '09:00', '11:00'], ['cut to 9-11', '09:00', '11:00'], ['extend 9-14', '09:00', '14:00'], ['add until 14:00', '09:00', '14:00'], ['raise to 5 hours', '09:00', '14:00'], ['cut down to 3 hours', '09:00', '12:00'], ['תקצר ל-9-11', '09:00', '11:00'], ['תאריך עד 14:00', '09:00', '14:00'], ['תעלה ל-5 שעות', '09:00', '14:00'], ['10-12', '10:00', '12:00']]) expect(edit(text), text).toMatchObject({ from, to, comment: 'slides' })
})
test('Edit: "keep" and "the hours were" are never the new comment', () => {
  for (const text of ['keep only 2 hours', 'keep it at 2 hours', 'leave 2 hours', 'keep 9-11', 'תשאיר רק שעתיים', 'תשאיר 9-11', 'the hours were 9-11', 'the correct hours are 9-11', 'hours: 9-11', 'new hours: 9-11', 'length: 2 hours', 'השעות היו 9-11', 'השעות: 9-11', 'משך: שעתיים', '2 hours in total', 'השעות הנכונות הן 9-11']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '11:00', comment: 'slides' })
  for (const text of ['keep the comment and make it 2 hours', 'keep the first 2 hours', 'keep the note', 'everything except the last hour', 'without the last hour', 'only the first hour', 'רק השעה הראשונה']) expect(() => edit(text), text).toThrow('That is not clear.')
  for (const text of ['keep-alive fix', 'keep customer data in sync', 'leave request form', 'first draft', 'only bugs', 'note taking', 'רק באגים', 'the team was in sync', 'new release', 'right to left', 'real time', 'זמן תגובה']) expect(edit('9-11 ' + text), text).toMatchObject({ from: '09:00', to: '11:00', comment: text })
})
test('Edit: the small words around a time, the own customer and "an hour" are never the new comment', () => {
  for (const text of ['I was there 2 hours', 'please 2 hours', 'around 2 hours', 'in fact it was 2 hours', 'it should have been 2 hours', 'I think it was 2 hours', 'it was 2 hours at Acme', '2 hours with Acme', 'change to 2 hours Acme', 'Acme 2 hours on Wed', 'the 23rd at Acme, 2 hours', 'shorten Acme to 2 hours',
    'הייתי שם שעתיים', 'בסוף היה שעתיים', 'נראה לי שהיה שעתיים', 'צריך להיות שעתיים ב-Acme']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '11:00', comment: 'slides', option: null, search: '' })
  for (const text of ['make it an hour', 'set it to an hour', 'change it to an hour', 'I was there an hour', 'an hour at Acme', 'an hour on Wednesday']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '10:00', comment: 'slides' })
  // More or less of the report is never its new length, also beside the name. In a draft it is asked about.
  for (const text of ['take an hour off Acme', 'cut Acme 2 hours', 'extend Acme 2 hours', 'cut Acme 10-11']) expect(() => edit(text), text).toThrow('That is not clear.')
  expect(() => edit('add Acme 2 hours on Wednesday')).toThrow()
  // Words about the work are the comment, and another customer with a small word in its name is not the own one.
  for (const [text, comment] of [['2 hours with Dana', 'with Dana'], ['2 hours day planning', 'day planning'], ['2 hours of planning', 'of planning'], ['planning for an hour', 'planning for an hour'], ['start an hour', 'start an hour']]) expect(edit(text).comment, text).toBe(comment)
  const labs = [...choices, { value: 'r109', customer: 'Think Labs', project: 'Pilot', task: 'Build', customerNames: ['Think Labs'] }]
  for (const text of ['it was 2 hours at Think Labs', '2 hours at Think Labs']) expect(readEdit(text, { date: '2026-12-23', today, base: { from: '09:00', to: '12:30', comment: 'slides' }, choices: labs, current: 'r104' }).comment, text).toContain('Think Labs')
})
test('Edit: hours with a dot that could be days are never the new comment', () => {
  for (const text of ['9.10-17.00', '8.10-12.30', '9.10 עד 17.00', 'from 9.10 to 17.00', 'עד 17.10', 'change hours to 9.10-17.00', 'תשנה את השעות ל-9.10-17.00', '8.30-17.10', '9.10-17.00 פיתוח']) expect(() => edit(text), text).toThrow('That is not clear.')
  for (const text of ['9.30-12.45', '9:30-12:45']) expect(edit(text), text).toMatchObject({ from: '09:30', to: '12:45', comment: 'slides' })
  for (const text of ['start at 9.10', 'התחלתי ב-9.10']) expect(edit(text), text).toMatchObject({ from: '09:10', to: '12:30', comment: 'slides' })
  for (const text of ['גרסה 2.10-2.12', 'release 9.10-9.12', '1.2-1.4 migration', 'פגישה עד 17.10']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: text })
  for (const text of ['comment: 9.10-17.00', 'הערה: 9.10-17.00', 'change the comment to 9.10-17.00']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: '9.10-17.00' })
})

test('a day with a dot finds its rows in the list, and other numbers with a dot stay what they are', async () => {
  const list = '21.12 גלים 9-17\n22.12 אורנים 9-17\n23.12 גלים 9-17', [a, b, c] = ['21 9-17 גלים', '22 9-17 אורנים', '23 9-17 גלים']
  for (const text of ['בלי 22.12', 'תמחק את 22.12', 'חוץ מ-22.12', 'בלי ה-22.12', 'remove 22.12', 'skip 22.12.', 'בלי 22.12.26']) expect(await change(list, text), text).toEqual([a, c])
  for (const text of ['ב-22.12 רק 4 שעות', 'ב22.12 4 שעות', '22.12 - 4 שעות', '22.12 9-13', '22.12: 9-13', '22.12 עד 13:00', '22.12 make it 4h']) expect(await change(list, text), text).toEqual([a, '22 9-13 אורנים', c])
  for (const text of ['בלי 21.12 ו-22.12', 'בלי 21.12 ו22.12', 'בלי 21.12, 22.12', 'רק 23.12']) expect(await change(list, text), text).toEqual([c])
  expect(await change(list, 'רק 21.12-22.12')).toEqual([a, b])
  expect(await change(list, 'ב-22.12 עוד שעה')).toEqual([a, '22 9-18 אורנים', c])
  expect(await change(list, 'תעביר שעה מגלים לאורנים ב-21.12')).toEqual(['21 9-16 גלים', '21 16-17 אורנים', b, c])
  // The words of a comment stay as they were typed, and the model is asked with the day it can find.
  expect(await change(list, '22.12 הערה: גרסה 22.12')).toEqual([a, b + ' גרסה 22.12', c])
  expect(await change(list, 'בלי 22.12', op('remove', { day: '22/12' }))).toEqual([a, c])
  // No day of this list, a length, a share, two clocks: never a day.
  for (const text of ['בלי 25.12', '22.12 שעות', '10.12-14.30']) expect(typeof await change(list, text), text).toBe('string')
  expect(await change(list, '21.12 9.30-12.45')).toEqual(['21 9:30-12:45 גלים', b, c])
  expect(await change('9.12 גלים 9-17\n10.12 אורנים 9-17', 'אורנים 10.12-14.30')).toEqual('Say what to change in the draft: a day or customer, then the new hours or note, a row to remove, or time to move.')
  expect(await change('22.12 אורנים 9-17', 'תאריך עד 18.30')).toEqual(['22 9-18:30 אורנים'])
  for (const text of ['תשנה תאריך ל-24.12', 'change the date to 24.12']) expect(await change('22.12 אורנים 9-17', text), text).toEqual(['24 9-17 אורנים'])
})
test('time that is added to a day or taken off it is never the new length of that day', async () => {
  const list = '21.12 גלים 9-13\n22.12 גלים 9-13', then = (hours: string) => ['21 ' + hours, '22 9-13 גלים']
  for (const [want, ...texts] of [
    ['9-13:30 גלים', 'add to 21.12 half an hour', 'add to Monday half an hour', 'add to 21.12 another half an hour', 'increase to 21.12 half an hour', 'תוסיף ל-21.12 חצי שעה', 'תוסיף חצי שעה ל-21.12', 'עוד חצי שעה ל-21.12', 'תגדיל ל-21.12 חצי שעה'],
    ['9-12:30 גלים', 'subtract on 21.12 half an hour', 'תוריד ל-21.12 חצי שעה', 'תוריד חצי שעה ל-21.12', 'תפחית ל-21.12 חצי שעה', 'תקצר ל-21.12 חצי שעה'],
    ['9-15 גלים', 'add to 21.12 2 hours', 'add to Monday two hours'], ['9-13:30 גלים call', 'add to 21.12 half an hour, note: call'], ['9-13 גלים call', 'add to 21.12 note: call'],
    // Without a word for more or less it is the new length, and "to" before the length says so too.
    ['9-9:30 גלים', '21.12 half an hour', 'to 21.12 half an hour', 'set 21.12 to half an hour', 'ל-21.12 חצי שעה', 'תשנה ל-21.12 חצי שעה'], ['9-14 גלים', 'extend 21.12 to 5 hours', 'extend on Monday to 5 hours', 'תגדיל את 21.12 ל-5 שעות']
  ]) for (const text of texts) expect(await change(list, text), text).toEqual(then(want))
  expect(await change('24.12 Acme 9-12', 'add to Thursday half an hour')).toEqual(['24 9-12:30 Acme'])
  expect(await change('21.12 Acme 9-12, Orchid Labs 13-17\n22.12 Acme 9-12', 'add to 21.12 half an hour for Acme')).toEqual(['21 9-12:30 Acme', '21 13-17 Orchid', '22 9-12 Acme'])
})
test('time that is added on a day without a report is one more report, and the one that is there keeps its day and its hours', async () => {
  const one = '24.12 Acme 9-12', two = '21.12 Acme 9-12\n22.12 Orchid Labs 13-17'
  for (const text of ['add 2 hours yesterday', 'add yesterday half an hour', 'add 2.5 hours to 23/12', 'log 2 hours yesterday', 'then 2 hours yesterday', 'I forgot to add 2 hours yesterday', 'also yesterday 13-15', 'log yesterday 13-15',
    'תוסיף שעתיים אתמול', 'תוסיף אתמול חצי שעה', 'רשום אתמול שעתיים', 'שכחתי שעתיים אתמול']) expect(await change(one, text), text).toBe('Which customer is the new row for?')
  for (const text of ['log 2 hours on 23/12', 'also 23/12 13-15']) expect(await change(two, text), text).toBe('Which customer is the new row for?')
  for (const text of ['add 2 hours yesterday Acme', 'add 2 hours to Acme yesterday', 'also Acme 2 hours yesterday']) expect(await change(one, text), text).toEqual(['24 9-12 Acme', '26 120m Acme'])
  // Less time, or a later end, is said about a report that is not here.
  for (const text of ['take an hour off yesterday', 'yesterday I finished an hour later', 'extend yesterday by an hour']) expect(await change(one, text), text).toContain('Is that the new length, or time to add')
  // A day that is said about the report itself still moves it.
  for (const [row, ...texts] of [['26 9-13 Acme', 'it was yesterday, add an hour', 'add an hour and move it to yesterday', 'yesterday, add an hour', 'אתמול, תוסיף שעה'], ['26 9-11 Acme', 'yesterday 2 hours', 'yesterday, one hour less', 'אתמול שעתיים']])
    for (const text of texts) expect(await change(one, text), text).toEqual([row])
})
test('a report that is added goes to the days that are said, and a day in its comment moves nothing', async () => {
  const one = '24.12 Acme 9-12', two = '21.12 Acme 9-12\n22.12 Orchid Labs 13-17', there = '24 9-12 Acme', whose = 'Which customer is the new row for?'
  for (const text of ['add on 23.12 Orchid 13-15', 'add Orchid 13-15 on December 23', 'add a report for Orchid on 23.12 13-15', 'please log Orchid 13-15 on 23.12', 'add to 23.12 Orchid 13-15']) expect(await change(one, text), text).toEqual(['23 13-15 Orchid', there])
  for (const text of ['תוסיף ב-23 בדצמבר גלים 13-15', 'תוסיף גם ב-23.12 גלים 13-15', 'תוסיף דיווח חדש לגלים ב-23.12 13-15']) expect(await change(one, text), text).toEqual(['23 13-15 גלים', there])
  expect(await change(one, 'add half an hour to Acme on 23.12')).toEqual(['23 30m Acme', there])
  expect(await change(one, 'add on 22.12 and 23.12 Orchid 13-15')).toEqual(['22 13-15 Orchid', '23 13-15 Orchid', there])
  expect(await change(one, 'add Orchid 13-15 every day last week')).toEqual(['20 13-15 Orchid', '21 13-15 Orchid', '22 13-15 Orchid', '23 13-15 Orchid', there, '24 13-15 Orchid'])
  expect(await change(two, 'add on 23.12 Orchid 13-15')).toEqual(['21 9-12 Acme', '22 13-17 Orchid', '23 13-15 Orchid'])
  expect(await change(one, 'add Orchid 13-15 prep for tomorrow')).toEqual([there, '24 13-15 Orchid prep for tomorrow'])
  for (const text of ['add 2 hours on 23.12', 'תוסיף שעתיים ב-23.12']) { expect(await change(one, text), text).toBe(whose); expect(await change(one, `${text} (Acme)`), text).toEqual(['23 120m Acme', there]) }
  // The day of the draft itself, a list that needs its day, and words for the comment stay as they were.
  expect(await change(one, 'add on 24.12 an hour')).toEqual(['24 9-13 Acme'])
  expect(await change(one, 'add on 24.12 Orchid 13-15')).toEqual([there, '24 13-15 Orchid'])
  expect(await change(two, 'add Acme 17-18')).toBe('Which day gets the new row?')
  // A run that is said is no question about the days.
  for (const text of ['add Orchid Labs 13-15 from 20.12 to 22.12', 'תוסיף אורנים מ-20.12 עד 22.12 13-15']) expect(await change(one, text), text).toEqual([20, 21, 22].map(day => `${day} 13-15 ${text.includes('Orchid') ? 'Orchid' : 'אורנים'}`).concat('24 9-12 Acme'))
  expect(await change(one, 'add to the comment: call on 23.12')).toEqual(['24 9-12 Acme call on 23.12'])
})
test('a run of days that is written with the year is all of its days', async () => {
  const week = '21.12 Acme 9-17\n22.12 Acme 9-17\n23.12 Acme 9-17\n24.12 Acme 9-17', last = '24 9-17 Acme'
  for (const text of ['21/12/2026 - 23/12/2026 9-12', '21/12/2026-23/12/2026: 9-12', '21.12.2026 to 23.12.2026 9-12', 'Acme 2026-12-21 - 2026-12-23 9-12', '21/12 - 23/12 9-12'])
    expect(await change(week, text), text).toEqual(['21 9-12 Acme', '22 9-12 Acme', '23 9-12 Acme', last])
  for (const text of ['remove 21/12/2026 - 23/12/2026', 'תמחק 21/12/2026 - 23/12/2026']) expect(await change(week, text), text).toEqual([last])
  expect(await change(week, 'remove 21/12/2026 - 24/12/2026')).toBe('That would remove every row. Discard the draft instead.')
  // Two days that are named are only these two.
  expect(await change(week, '21/12/2026, 23/12/2026 9-12')).toEqual(['21 9-12 Acme', '22 9-17 Acme', '23 9-12 Acme', last])
  expect(await change(week, 'remove 21/12/2026')).toEqual(['22 9-17 Acme', '23 9-17 Acme', last])
})
test('a length that is still open is asked about in a change and in the Edit form too', async () => {
  const one = '24.12 Acme 10-14 design', three = '22.12 Acme 9-17\n23.12 Acme 9-17\n24.12 Acme 9-17'
  for (const [first, ...texts] of [
    [one, '3-4 hours', 'make it 3-4 hours', 'Acme 3-4 hours', 'two or three hours', '10-15 minutes less', 'תשנה ל-3-4 שעות', '3-4 שעות', 'שעתיים-שלוש', '3-4 hours, note: planning'],
    [three, '3-4 hours', 'each day 7-8 hours', 'Tuesday 3-4 hours', 'כל יום 7-8 שעות']
  ]) for (const text of texts) expect(await change(first, text), text).toBe('error')
  for (const text of ['3-4 hours', 'make it 3-4 hours', '10-15 minutes less', 'תשנה ל-3-4 שעות']) expect(() => edit(text), text).toThrow('is not one length')
  // The times, one length, and the words of a comment.
  for (const [text, want] of [
    ['9-12 hours', '24 9-12 Acme design'], ['9-11 hours', '24 9-11 Acme design'], ['3 hours', '24 10-13 Acme design'], ['3-4', '24 15-16 Acme design'], ['note: 3-4 hours', '24 10-14 Acme 3-4 hours'], ['change the comment to 3-4 hours', '24 10-14 Acme 3-4 hours'],
    ['11-14, note: plan for 3-4 hours', '24 11-14 Acme plan for 3-4 hours'], ['add to the comment: 3-4 hours', '24 10-14 Acme design, 3-4 hours'], ['הערה: עוד 3-4 שעות', '24 10-14 Acme עוד 3-4 שעות']
  ]) expect(await change(one, text), text).toEqual([want])
  expect(edit('comment: 3-4 hours')).toMatchObject({ from: '09:00', to: '12:30', comment: '3-4 hours' })
  expect(edit('write: 3-4 hours of planning')).toMatchObject({ from: '09:00', to: '12:30', comment: '3-4 hours of planning' })
})
test('"from 9 to 12 hours" in a change are the times, and a length only when the report can have it', async () => {
  const one = '24.12 Acme 10-14', day = '24.12 Acme 9-18'
  for (const text of ['from 9 to 12 hours', '9 to 12 hours', 'make it from 9 to 12 hours', 'make it 9 to 12 hours', 'from 9 to 12h', 'Acme 9 to 12 hours', 'each day from 9 to 12 hours', 'מ-9 ל-12 שעות', 'תשנה מ-9 ל-12 שעות', 'משעה 9 ל-12 שעות']) expect(await change(one, text), text).toEqual(['24 9-12 Acme'])
  for (const text of ['from 9 to 12 hours', 'make it 9 to 12 hours', 'from 9 to 12h', 'מ-9 ל-12 שעות']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:00', comment: 'slides' })
  // What stands before "to" is the report and no start.
  for (const text of ['to 3 hours', 'Acme to 3 hours', 'change 24.12 to 3 hours', '24/12 to 3 hours', 'change the 24th to 3 hours', 'change Thursday to 3 hours', 'תשנה ל-3 שעות', 'את 24.12 ל-3 שעות']) expect(await change(one, text), text).toEqual(['24 10-13 Acme'])
  expect(await change('24.12 Acme 9-12, Studio 54 13-17', 'Studio 54 to 3 hours')).toEqual(['24 9-12 Acme', '24 13-16 Studio'])
  // A report of nine hours can become one of ten, and "9 to 5 hours" is a day or a length: asked, never guessed.
  for (const text of ['from 9 to 10 hours', 'change from 9 to 12 hours', 'מ-9 ל-10 שעות']) expect(await change(day, text), text).toBe('error')
  for (const [first, text] of [[one, 'from 9 to 5 hours'], [one, 'מ-9 ל-5 שעות'], [day, 'from 9 to 5 hours']]) expect(await change(first, text), text).toBe('error')
  expect(() => readEdit('from 9 to 10 hours', { date: '2026-12-23', today, base: { from: '09:00', to: '18:00', comment: 'slides' }, choices, current: 'r103' })).toThrow('is not one length')
  for (const text of ['9-10 hours', 'from 9 until 10 hours', 'from 9 to 10']) expect(await change(day, text), text).toEqual(['24 9-10 Acme'])
})
test('"started and finished 30 minutes later" moves both ends, so the length stays', async () => {
  const one = '24.12 Acme 10-14'
  for (const text of ['started and finished 30 minutes later', 'it started and ended 30 minutes later', 'both start and end 30 minutes later', 'finished and started 30 minutes later', 'Acme started and finished 30 minutes later', 'התחלתי וסיימתי חצי שעה מאוחר יותר', 'התחיל ונגמר חצי שעה מאוחר יותר']) expect(await change(one, text), text).toEqual(['24 10:30-14:30 Acme'])
  for (const text of ['started and finished an hour early', 'started and finished an hour earlier', 'התחלתי וסיימתי שעה קודם']) expect(await change(one, text), text).toEqual(['24 9-13 Acme'])
  expect(await change(EN, 'Acme started and finished 30 minutes later')).toEqual(['24 9:30-12:30 Acme', '24 13-17 Orchid'])
  expect(await change(TWO, 'גלים התחיל ונגמר חצי שעה מוקדם יותר')).toEqual(['24 8:30-11:30 גלים', '24 13-17 אורנים'])
  for (const text of ['started and finished an hour late', 'started and finished an hour later', 'התחלתי וסיימתי שעה באיחור']) expect(edit(text), text).toMatchObject({ from: '10:00', to: '13:30', comment: 'slides' })
  // One end alone moves alone, and each can have its own amount.
  expect([await change(one, 'started 30 minutes later'), await change(one, 'finished 30 minutes later'), await change(one, 'started 30 minutes later and finished an hour later')]).toEqual([['24 10:30-14 Acme'], ['24 10-14:30 Acme'], ['24 10:30-15 Acme']])
})
test('"also", "then", "log" and "new report" with hours are one more report, and the hours that are there stay', async () => {
  const days = '20.12 Acme 9-13\n21.12 Acme 9-13', more = ['24 9-12 Acme', '24 13-17 Orchid', '24 17-18 Orchid']
  for (const text of ['also Orchid 17-18', 'and then Orchid 17-18', 'log Orchid 17-18', 'new report Orchid 17-18', 'also on Thursday Orchid 17-18']) for (const answer of [undefined, op('change', { customer: 'Orchid', start: '17', end: '18' })]) expect(await change(EN, text, answer), text).toEqual(more)
  for (const text of ['גם אורנים 17-18', 'דווח אורנים 17-18', 'רשום אורנים 17-18', 'דיווח חדש אורנים 17-18']) expect(await change(TWO, text), text).toEqual(['24 9-12 גלים', '24 13-17 אורנים', '24 17-18 אורנים'])
  expect(await change(EN, 'Acme 9-11 and then Orchid 17-18')).toEqual(['24 9-11 Acme', ...more.slice(1)])
  // The day has reports of one customer, so nothing is left to ask.
  for (const text of ['on Sunday also 14-16', '20.12 also 14-16', 'also 14-16 on Sunday', 'ביום ראשון גם 14-16', 'ב-20.12 גם 14-16']) expect(await change(days, text), text).toEqual(['20 9-13 Acme', '20 14-16 Acme', '21 9-13 Acme'])
  // Hours inside those of the report, a word for a change, and the same change for one more day.
  for (const text of ['also Orchid 13-16', 'also change Orchid to 13-16', 'and Orchid 13-16']) expect(await change(EN, text), text).toEqual(['24 9-12 Acme', '24 13-16 Orchid'])
  for (const text of ['also change Orchid to 17-18', 'put Orchid 17-18']) expect(await change(EN, text), text).toEqual(['24 9-12 Acme', '24 17-18 Orchid'])
  for (const text of ['also Monday 14-16', 'גם ב-21.12 14-16']) expect(await change(days, text), text).toEqual(['20 9-13 Acme', '21 14-16 Acme'])
  // Hours that end later than the report, or a length alone, can be meant either way.
  for (const [text, asks] of [['also Orchid 16-19', 'Say the hours as they should be'], ['also Orchid 1 hour', 'Is that the new length, or time to add'], ['log 1 hour Orchid', 'Is that the new length, or time to add']]) expect(await change(EN, text), text).toContain(asks)
})
test('every range of hours in a change is a report, and a day counts for what stands behind it', async () => {
  const one = '24.12 Acme 9-12', days = '20.12 Acme 9-13\n21.12 Acme 9-13\n22.12 Acme 9-13', both = ['24 9-12 Acme', '24 13-15 Acme'], sunday = ['20 9-12 Acme', '20 13-15 Acme', '21 9-13 Acme', '22 9-13 Acme']
  for (const text of ['9-12, 13-15', '9-12 and also 13-15', '9-12, then 13-15', 'Acme 9-12, Acme 13-15', '9-12 וגם 13-15']) for (const answer of [undefined, { intent: 'create', ops: [{ action: 'change', start: '9', end: '12' }, { action: 'change', start: '13', end: '15' }] }]) expect(await change(one, text, answer), text).toEqual(both)
  expect(await change(one, '9-10, 11-12, 14-15')).toEqual(['24 9-10 Acme', '24 11-12 Acme', '24 14-15 Acme'])
  expect(await change(EN, 'Acme 9-12, Orchid 13-17, Acme 18-19')).toEqual(['24 9-12 Acme', '24 13-17 Orchid', '24 18-19 Acme'])
  expect(await change(EN, 'add Studio 54 17-18, 19-20')).toEqual(['24 9-12 Acme', '24 13-17 Orchid', '24 17-18 Studio', '24 19-20 Studio'])
  // A correction takes the first hours back, and hours that overlap can be meant either way.
  for (const text of ['9-12, actually 9-13', '9-12, sorry, 9-13', '9-12, change it to 9-13', '9-12, בעצם 9-13']) expect(await change(one, text), text).toEqual(['24 9-13 Acme'])
  for (const text of ['from 9-12, to 13-15', '9-12, actually 13-15']) expect(await change(one, text), text).toEqual(['24 13-15 Acme'])
  for (const text of ['9-12, 11-13', '9-12, 2 hours']) expect(await change(one, text), text).toContain('Say the hours as they should be')
  // The other days keep their hours.
  for (const text of ['Sunday 9-12, 13-15', '20.12 9-12, 13-15', '9-12, 13-15 on Sunday', '9-12, 13-15, Sunday', 'ביום ראשון 9-12, 13-15']) expect(await change(days, text), text).toEqual(sunday)
  expect(await change(days, 'Sunday 9-12, actually 9-14')).toEqual(['20 9-14 Acme', '21 9-13 Acme', '22 9-13 Acme'])
  expect(await change(days, 'remove Sunday, 9-12, 13-15')).toEqual(['21 9-12 Acme', '21 13-15 Acme', '22 9-12 Acme', '22 13-15 Acme'])
  expect(await change(days, '9-12, Sunday 13-15')).toEqual(['20 13-15 Acme', '21 9-12 Acme', '22 9-12 Acme'])
  const two = '20.12 Acme 9-12, Orchid Labs 13-17\n21.12 Acme 9-12, Orchid Labs 13-17', then = ['20 9-11 Acme', '20 13-16 Orchid', '21 9-12 Acme', '21 13-17 Orchid']
  for (const text of ['Sunday Acme 9-11, Orchid 13-16', 'Acme 9-11, Orchid 13-16 on Sunday', 'Sunday Acme 2 hours, Orchid 3 hours']) expect(await change(two, text), text).toEqual(then)
  expect(await change(two, 'Sunday Acme 9-11, Orchid 13-16', { intent: 'create', ops: [{ action: 'change', day: 'Sunday', customer: 'Acme', start: '9', end: '11' }, { action: 'change', customer: 'Orchid', start: '13', end: '16' }] })).toEqual(then)
  expect(await change(two, 'Sunday Acme 9-11, remove Orchid')).toEqual(['20 9-11 Acme', '21 9-12 Acme', '21 13-17 Orchid'])
  expect(await change(two, 'Sunday Acme 9-11, Orchid 13-16 each day')).toEqual(['20 9-11 Acme', '20 13-16 Orchid', '21 9-12 Acme', '21 13-16 Orchid'])
})
test('"only until 12.30" shortens the report, and "only" with other words never gives the whole day to one customer', async () => {
  const until = ['24 9-12:30 Acme', '24 13-17 Orchid'], first = '24.12 Acme 9-13, Orchid Labs 13-17', he = '24.12 גלים 9-13, אורנים 13-17', all = (who: string) => [`24 9-17 ${who}`]
  for (const text of ['Acme only until 12.30', 'only Acme until 12.30', 'Acme until 12.30', 'Acme only until 12:30', 'I was at Acme only until 12.30']) expect(await change(first, text), text).toEqual(until)
  expect(await change(first, 'Acme only until 12.30', op('change', { target: 'Acme' }))).toEqual(until)
  for (const text of ['גלים רק עד 12.30', 'רק גלים עד 12.30', 'גלים עד 12.30', 'עבדתי בגלים רק עד 12.30']) expect(await change(he, text), text).toEqual(['24 9-12:30 גלים', '24 13-17 אורנים'])
  expect(await change(he, 'גלים רק מ-10.30')).toEqual(['24 10:30-13 גלים', '24 13-17 אורנים'])
  for (const text of ['only until 12.30', 'until 12.30', 'רק עד 12.30']) expect(await change('24.12 Acme 9-13', text), text).toEqual(['24 9-12:30 Acme'])
  expect(await change('20.12 Acme 9-13\n21.12 Acme 9-13', 'Sunday until 12.30')).toEqual(['20 9-12:30 Acme', '21 9-13 Acme'])
  // Part of a day, or something about the work, is no "only Acme".
  for (const text of ['Acme only half a day', 'Acme only in the morning', 'Acme was only a meeting', 'only Acme needs a note', 'only the Acme meeting']) for (const answer of [undefined, op('change', { target: 'Acme' })]) expect(await change(first, text, answer), text).toContain('Say what to change')
  for (const text of ['גלים רק חצי יום', 'גלים רק בבוקר', 'גלים היה רק פגישה']) expect(await change(he, text), text).toContain('Say what to change')
  for (const text of ['only Acme', 'Acme only', 'only Acme please', 'only Acme that day', 'Thursday only Acme', 'it was only Acme', 'I worked only at Acme', 'only the customer Acme', 'only Acme Website']) expect(await change(first, text), text).toEqual(all('Acme'))
  for (const text of ['רק גלים', 'גלים בלבד', 'רק גלים בבקשה', 'רק גלים באותו יום', 'הייתי רק בגלים', 'רק הלקוח גלים']) expect(await change(he, text), text).toEqual(all('גלים'))
  // The same number about the work stays a word of the comment.
  expect(await change('24.12 Acme 9-13', 'note upgrade from 2.30')).toEqual(['24 9-13 Acme upgrade from 2.30'])
  for (const text of ['until 11.30', 'only until 11.30', 'it was until 11.30', 'רק עד 11.30']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '11:30', comment: 'slides' })
  for (const text of ['upgrade from 2.30', 'meeting until 17.30', 'שדרוג מ-2.30']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: text })
})
test('"only Acme 9-17" asks about the hours of another customer in that time, and one button removes them', async () => {
  const pressed = async (first: string, text: string, answer?: Answer) => {
    const rows = await draft(first), got = await reviseRows(text, rows as never, reader(answer), () => true) as never as Got, [button, more] = got.ask?.choices ?? []
    if (!button || more || !got.ask!.question.includes('in that time too')) throw Error(`"${text}" does not ask: ${got.rows ? show(got.rows).join(' | ') : got.ask?.question}`)
    const then = await reviseRows(`${got.ask!.base} ${button.answer}`, rows as never, reader(), () => true) as never as Got
    return [button.label, ...(then.rows ? show(then.rows) : [then.ask?.question ?? then.kind])]
  }
  for (const text of ['only Acme 9-17', 'Acme only 9-17', 'only Acme 8 hours', 'only Acme until 17:00']) for (const answer of [undefined, op('change', text.includes('8 h') ? { target: 'Acme', amount: '8 hours' } : text.includes('until') ? { target: 'Acme', end: '17:00' } : { target: 'Acme', start: '9', end: '17' })]) expect(await pressed(EN, text, answer), text).toEqual(['Remove Orchid Labs', '24 9-17 Acme'])
  for (const text of ['רק גלים 9-17', 'גלים בלבד 9-17']) expect(await pressed(TWO, text), text).toEqual(['Remove שירותי בריאות אורנים', '24 9-17 גלים'])
  // Only the reports of that day and that time go.
  const days = '20.12 Acme 9-12, Orchid Labs 13-17\n21.12 Acme 9-12, Orchid Labs 13-17'
  expect(await pressed(days, 'Sunday only Acme 9-17')).toEqual(['Remove Orchid Labs', '20 9-17 Acme', '21 9-12 Acme', '21 13-17 Orchid'])
  expect(await pressed('20.12 Acme 9-12, Orchid Labs 13-17\n21.12 Orchid Labs 13-17', 'only Acme 9-17')).toEqual(['Remove Orchid Labs', '20 9-17 Acme', '21 13-17 Orchid'])
  // A full day has no room for anybody else.
  for (const text of ['only Acme all day', 'only Acme, all day', 'all day only Acme']) expect(await change(EN, text), text).toEqual(['24 9-18 Acme'])
  for (const text of ['רק גלים כל היום', 'רק גלים, כל היום']) expect(await change(TWO, text), text).toEqual(['24 9-18 גלים'])
  for (const text of ['Sunday only Acme all day', 'Sunday only Acme, all day']) expect(await change(days, text), text).toEqual(['20 9-18 Acme', '21 9-12 Acme', '21 13-17 Orchid'])
  // Nothing new shares the time, or it is said without "only".
  expect(await change(EN, 'only Acme 9-11')).toEqual(['24 9-11 Acme', '24 13-17 Orchid'])
  expect(await change(EN, 'Acme 9-17')).toEqual(['24 9-17 Acme', '24 13-17 Orchid'])
  expect(await change(EN, 'only Acme 9-17, remove Orchid')).toEqual(['24 9-17 Acme'])
  expect(await change('24.12 Acme 9-18, Orchid Labs 13-15', 'Acme only 9-17')).toEqual(['24 9-17 Acme', '24 13-15 Orchid'])
})
test('"add" for two customers adds both or asks, and neither half is lost', async () => {
  const both = (...more: string[]) => ['24 9-12 Acme', '24 13-17 Orchid', ...more]
  for (const text of ['add an hour to Acme and take an hour from Orchid', 'add an hour to Acme and Orchid', 'add an hour each to Acme and Orchid']) for (const answer of [undefined, op('add', { customer: 'Acme', amount: 'an hour' })]) expect(await change(EN, text, answer), text).toContain('Change one customer at a time')
  for (const text of ['add 18-19 to Acme and Orchid', 'add Acme and Orchid 18-19', 'also Acme and Orchid 18-19']) for (const answer of [undefined, op('add', { customer: 'Acme', start: '18', end: '19' })]) expect(await change(EN, text, answer), text).toContain('Change one customer at a time')
  for (const text of ['תוסיף שעה לגלים ולאורנים', 'תוסיף 18-19 לגלים ולאורנים']) expect(await change(TWO, text), text).toContain('Change one customer at a time')
  for (const [text, action, field] of [['remove Acme and Orchid', 'remove', {}], ['Acme and Orchid 2 hours', 'change', { amount: '2 hours' }]] as const) expect(await change(EN, text, op(action, { customer: 'Acme', ...field })), text).toContain('one customer at a time')
  // The second report keeps the hours that it has.
  for (const text of ['add an hour to Acme, an hour to Orchid', 'add 1h to Acme, and 1h to Orchid']) expect(await change(EN, text), text).toEqual(both('24 60m Acme', '24 60m Orchid'))
  for (const second of ['add', 'change']) expect(await change(EN, 'add 18-19 to Acme, 19-20 to Orchid', { intent: 'create', ops: [{ action: 'add', customer: 'Acme', start: '18', end: '19' }, { action: second, customer: 'Orchid', start: '19', end: '20' }] }), second).toEqual(both('24 18-19 Acme', '24 19-20 Orchid'))
  for (const text of ['add 18-19 to Acme, 19-20 to Orchid', 'add Acme 18-19 and also Orchid 19-20']) expect(await change(EN, text), text).toEqual(both('24 18-19 Acme', '24 19-20 Orchid'))
  expect(await change(EN, 'add Acme 18-19, Orchid 19-20, Studio 54 20-21')).toEqual(both('24 18-19 Acme', '24 19-20 Orchid', '24 20-21 Studio'))
  expect(await change(TWO, 'תוסיף שעה לגלים, שעתיים לאורנים')).toEqual(['24 9-12 גלים', '24 13-17 אורנים', '24 60m גלים', '24 120m אורנים'])
  // A new time or a new length is said for the report that is there.
  for (const [text, hours] of [['add Studio 54 17-18, Orchid 14-17', '14-17'], ['add Studio 54 17-18, change Orchid to 18-19', '18-19'], ['add Studio 54 17-18, Orchid 3 hours', '13-16'], ['add Studio 54 17-18, change Orchid to 5 hours', '13-18']]) expect(await change(EN, text), text).toEqual(['24 9-12 Acme', `24 ${hours} Orchid`, '24 17-18 Studio'])
  // The second name can belong to the work.
  expect(await change(EN, 'add Acme 18-19 meeting with Dana and Orchid')).toEqual(both('24 18-19 Acme meeting with Dana and Orchid'))
})
test('the model removes a day, or makes a report that short, only when the words say so', async () => {
  const days = '20.12 Acme 9-13\n20.12 Orchid Labs 14-17\n21.12 Acme 9-13', he = '20.12 גלים 9-13\n21.12 גלים 9-13\n22.12 אורנים 9-13'
  const sunday = op('remove', { day: 'Sunday' }), first = op('remove', { day: 'יום ראשון' }), asked = async (draft: string, text: string, answer: Answer) => expect(typeof await change(draft, text, answer), text).toBe('string')
  for (const text of ['take an hour off Sunday', 'delete an hour from Sunday', 'on Sunday an hour was a break', 'no lunch on Sunday', 'no comment on Sunday', 'delete the comment of Sunday', 'Sunday was shorter', 'Sunday is fine, Monday not', 'remove the last hour of Sunday', 'remove 9-10 on Sunday', 'remove Sunday 9-13 and 14-17']) await asked(days, text, sunday)
  for (const text of ['תמחק שעה מיום ראשון', 'ביום ראשון שעה היו הפסקה', 'ביום ראשון בלי הערה', 'תמחק את ההערה של יום ראשון', 'יום ראשון היה קצר יותר', 'יום ראשון בסדר, יום שני לא']) await asked(he, text, first)
  await asked(days, 'remove Acme 9-10 on Sunday', op('remove', { target: 'Acme', day: 'Sunday' }))
  for (const text of ['remove Sunday', 'skip Sunday', 'no Sunday', 'Sunday off', 'delete both reports of Sunday', 'I was on vacation on Sunday', 'no work on Sunday']) expect(await change(days, text, sunday), text).toEqual(['21 9-13 Acme'])
  for (const text of ['תמחק את יום ראשון', 'בלי יום ראשון', 'תמחק את הדיווח של יום ראשון', 'ביום ראשון הייתי בחופש']) expect(await change(he, text, first), text).toEqual(['21 9-13 גלים', '22 9-13 אורנים'])
  // The hours say which report of the day.
  for (const text of ['remove Sunday 14-17', 'remove 14-17 on Sunday']) expect(await change(days, text, sunday), text).toEqual(['20 9-13 Acme', '21 9-13 Acme'])
  const one = '24.12 Acme 10-14', half = { amount: '30 minutes' }
  for (const text of ['not 30 minutes', '30 minutes on top']) await asked(one, text, op('change', half))
  for (const text of ['לא חצי שעה', 'תעגל חצי שעה למעלה']) await asked('24.12 גלים 10-14', text, op('change', { amount: 'חצי שעה' }))
  for (const text of ['Acme -30 minutes', 'Acme was 30 minutes later', 'shorten Acme to 30 minutes']) expect(await change(one, text, op('add', { customer: 'Acme', ...half })), text).toEqual(await change(one, text))
  expect(await change('24.12 גלים 10-14, אורנים 15-17', 'תשנה את גלים לשעה וחצי', op('remove', { target: 'גלים' }))).toEqual(['24 10-11:30 גלים', '24 15-17 אורנים'])
})
test('a number in an answer of the model is a time only when the words say so, and hours of the text are never lost', async () => {
  const one = '24.12 Acme 9-12', he = '24.12 גלים 9-12', asked = async (draft: string, text: string, fields: Record<string, string>) => expect(typeof await change(draft, text, op('change', fields)), text).toBe('string')
  for (const [text, fields] of [
    ['the meeting was in room 5', { end: '5' }], ['with 4 people', { amount: '4' }], ['with 4 people', { start: '4' }], ['presented to 4 people', { end: '4' }], ['Acme release 4', { target: 'Acme', end: '4' }], ['2 tickets', { amount: '2' }], ['we were 2', { amount: '2' }],
    ['30 minutes travel', { amount: '30 minutes' }], ['Acme 9-11 slides', { target: 'Acme', note: 'slides' }], ['Acme 2 hours slides', { target: 'Acme', note: 'slides' }]
  ] as [string, Record<string, string>][]) await asked(one, text, fields)
  for (const [text, fields] of [['הפגישה הייתה בחדר 5', { end: '5' }], ['היינו 4 אנשים', { amount: '4' }], ['ל-4 אנשים', { end: '4' }], ['ספרינט 14', { end: '14' }], ['גלים שעתיים אפיון', { target: 'גלים', note: 'אפיון' }]] as [string, Record<string, string>][]) await asked(he, text, fields)
  for (const [text, fields, to] of [
    ['until 5', { end: '5' }, '9-17'], ['I left around 5', { end: '5' }, '9-17'], ['the end was 5', { end: '5' }, '9-17'], ['5 was the end', { end: '5' }, '9-17'], ['we finished late, 6', { end: '6' }, '9-18'], ['until 5 because of a call', { end: '5' }, '9-17'], ['start: 10', { start: '10' }, '10-12'],
    ['make it 2', { amount: '2' }, '9-11'], ['2.5', { amount: '2.5' }, '9-11:30'], ['it took 2 hours with Dana', { amount: '2 hours' }, '9-11']
  ] as [string, Record<string, string>, string][]) expect(await change(one, text, op('change', fields)), text).toEqual([`24 ${to} Acme`])
  for (const [text, fields, to] of [['עד 5', { end: '5' }, '9-17'], ['ב-10 התחלתי', { start: '10' }, '10-12'], ['הסוף היה 5', { end: '5' }, '9-17'], ['תשנה ל-4', { amount: '4' }, '9-13']] as [string, Record<string, string>, string][]) expect(await change(he, text, op('change', fields)), text).toEqual([`24 ${to} גלים`])
  // The hours of a report only say which one.
  expect(await change('24.12 Acme 9-12, Orchid Labs 13-17', 'Acme 9-12 was Studio 54', op('change', { target: 'Acme', customer: 'Studio 54' }))).toEqual(['24 9-12 Studio', '24 13-17 Orchid'])
  expect(typeof await change('20.12 Acme 9-13\n20.12 Acme 14-17', 'Sunday 14-17 was Studio 54', op('change', { day: 'Sunday', customer: 'Studio 54' }))).toBe('string')
})
test('a report that goes to another customer as a whole keeps its own comment', async () => {
  const two = '24.12 Acme 9-12 design, Orchid Labs 13-17 tests', kept = '24 13-17 Orchid tests'
  for (const text of ['switch Acme to Orchid', 'move Acme to Orchid', 'תחליף את Acme ל-Orchid']) expect(await change(two, text), text).toEqual(['24 9-12 Orchid design', kept])
  for (const text of ['move Acme to גלים', 'תעביר מ-Acme לגלים']) expect(await change(two, text), text).toEqual(['24 9-12 גלים design', kept])
  // A part of it is work for the other one, and so are words that come with the order.
  expect(await change(two, 'move an hour from Acme to Orchid')).toEqual(['24 9-11 Acme design', '24 11-12 Orchid tests', kept])
  expect(await change(two, 'move Acme to גלים note: call', op('transfer', { customer: 'Acme', toCustomer: 'גלים', note: 'call' }))).toEqual(['24 9-12 גלים call', kept])
})
test('two customers that swap places never both become the same one', async () => {
  const he = '24.12 גלים 9-12, אורנים 13-17', en = '24.12 Acme 9-12, Orchid Labs 13-17', two = (a: string, b: string) => ({ intent: 'create', ops: [{ action: 'change', target: a, customer: b }, { action: 'change', target: b, customer: a }] })
  for (const text of ['תחליף בין גלים לאורנים', 'להחליף בין גלים לבין אורנים']) for (const answer of [undefined, op('change', { target: 'גלים', customer: 'אורנים' }), two('גלים', 'אורנים')]) expect(typeof await change(he, text, answer), text).toBe('string')
  for (const text of ['swap Acme and Orchid', 'switch Acme with Orchid']) for (const answer of [undefined, op('change', { target: 'Acme', customer: 'Orchid' }), two('Acme', 'Orchid')]) expect(typeof await change(en, text, answer), text).toBe('string')
  // One of them takes over all of the other, and a customer that is not in the draft takes its place.
  expect(await change(he, 'תחליף את גלים לאורנים')).toEqual(['24 9-12 אורנים', '24 13-17 אורנים'])
  expect(await change(he, 'תחליף בין גלים ל-Acme')).toEqual(['24 9-12 Acme', '24 13-17 אורנים'])
  for (const answer of [undefined, op('transfer', { target: 'Acme', toCustomer: 'Orchid' })]) expect(await change(en, 'switch Acme to Orchid', answer)).toEqual(['24 9-12 Orchid', '24 13-17 Orchid'])
})
test('"add to the comment of Acme" changes only the comment of that customer', async () => {
  const en = '24.12 Acme 9-12 design, Orchid Labs 13-17 tests', he = '24.12 גלים 9-12 אפיון, אורנים 13-17 בדיקות', days = '20.12 Acme 9-12 design\n21.12 Acme 9-12 tests\n22.12 Orchid Labs 9-12 call'
  for (const text of ['add to the comment of Acme: with Dana', 'add to the comment of Acme with Dana', "append to the note of Acme's report, with Dana"]) expect(await change(en, text), text).toEqual(['24 9-12 Acme design, with Dana', '24 13-17 Orchid tests'])
  expect(await change(en, 'Acme until 11 and add to the comment of Orchid: with Dana')).toEqual(['24 9-11 Acme design', '24 13-17 Orchid tests, with Dana'])
  expect(await change(en, 'Acme 9-11, Orchid 13-16 and add to the comment of Orchid: with Dana')).toEqual(['24 9-11 Acme design', '24 13-16 Orchid tests, with Dana'])
  for (const text of ['תוסיף להערה של גלים: עם דנה', 'תוסיף להערה של גלים עם דנה', 'תוסיפי לתיאור של בנק גלים - עם דנה']) expect(await change(he, text), text).toEqual(['24 9-12 גלים אפיון, עם דנה', '24 13-17 אורנים בדיקות'])
  expect(await change(he, 'גלים עד 11 ותוסיף להערה של אורנים: עם דנה')).toEqual(['24 9-11 גלים אפיון', '24 13-17 אורנים בדיקות, עם דנה'])
  for (const text of ['add to the comment of Monday: with Dana', 'add to the comment of 21.12: with Dana', 'add to the comment of Acme on Monday: with Dana']) expect(await change(days, text), text).toEqual(['20 9-12 Acme design', '21 9-12 Acme tests, with Dana', '22 9-12 Orchid call'])
  // Everybody, when nobody is named.
  for (const [text, words] of [['add to the comment: with Dana', 'with Dana'], ['add to the comment of both: with Dana', 'with Dana'], ['add to the comment call with Orchid', 'call with Orchid'], ['add to the comment for next week: plan', 'for next week: plan']])
    expect(await change(en, text), text).toEqual([`24 9-12 Acme design, ${words}`, `24 13-17 Orchid tests, ${words}`])
  for (const text of ['add to the comment of Studio 54: with Dana', 'add to the comment of Orchid Bank: with Dana', 'add to the comment of the meeting: with Dana', 'add to the comment of Tuesday: with Dana']) expect(await change(en, text), text).toMatch(/^Whose comment is that\?/)
  // The Edit form is about one report: of Acme, on Wednesday.
  for (const text of ['add to the comment: with Dana', 'add to the comment of Acme: with Dana', 'תוסיף להערה של Acme: with Dana', 'add to the comment of Wednesday: with Dana', 'add to the comment of my report: with Dana']) expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: 'slides, with Dana' })
  expect(edit('add to the comment of the release')).toMatchObject({ comment: 'slides, of the release' })
  for (const text of ['add to the comment of Orchid: with Dana', 'תוסיף להערה של אורנים: עם דנה', 'add to the comment of Thursday: with Dana']) expect(() => edit(text), text).toThrow(/only the comment of this report|edit is for/)
})
// Nobody said how long: a day must never be filled with nine hours beside the hours that were typed.
test('one more report of the model without hours is a piece of the comment, or its hours are asked for', async () => {
  const plan = (...list: Record<string, string>[]) => ({ intent: 'create', ops: list.map(o => ({ action: 'add', ...o })) })
  const acme = { customer: 'Acme', start: '9', end: '12' }, waves = { customer: 'גלים', start: '9', end: '12' }, week = { customer: 'Acme', period: 'lastWeek', start: '9', end: '17' }
  for (const [text, answer, ...want] of [
    ['Acme 9-12 design, call with Ron', plan({ ...acme, note: 'design' }, { customer: 'Acme', note: 'call with Ron' }), '27 9-12 Acme design, call with Ron'],
    ['Acme 9-12 call with Orchid', plan(acme, { customer: 'Orchid' }), '27 9-12 Acme call with Orchid'],
    ['Acme 9-12 call with Orchid and Studio', plan(acme, { customer: 'Orchid' }, { customer: 'Studio' }), '27 9-12 Acme call with Orchid and Studio'],
    ['גלים 9-12 אפיון, שיחה עם רון', plan({ ...waves, note: 'אפיון' }, { customer: 'גלים', note: 'שיחה עם רון' }), '27 9-12 גלים אפיון, שיחה עם רון'],
    ['24.12 Acme 9-12 design, Orchid 13-17 tests', plan({ ...acme, day: '24.12' }, { customer: 'Orchid', start: '13', end: '17', day: '24.12' }, { customer: 'Acme', day: '24.12', note: 'tests' }), '24 9-12 Acme design', '24 13-17 Orchid tests'],
    ['last week Acme 9-17 design, standup', plan({ ...week, note: 'design' }, { customer: 'Acme', note: 'standup' }), ...[20, 21, 22, 23, 24].map(day => `${day} 9-17 Acme design, standup`)],
    // A line of a list keeps its row, a day off is a whole day, and a week without any hours is filled as before.
    ['20.12 Acme 9-17\n21.12 Orchid', plan({ ...acme, end: '17', day: '20.12' }, { customer: 'Orchid', day: '21.12' }), '20 9-17 Acme', '21 0m Orchid'],
    ['20.12 Acme 9-17, 21.12 vacation', plan({ ...acme, end: '17', day: '20.12' }, { customer: 'vacation', day: '21.12' }), '20 9-17 Acme', '21 540m ?'],
    ['last week Acme', plan({ customer: 'Acme', period: 'lastWeek' }), ...[20, 21, 22, 23, 24].map(day => `${day} 540m Acme`)]
  ] as [string, Answer, ...string[]][]) expect(show(await draft(text, answer)), text).toEqual(want)
  for (const [text, words, answer] of [
    ['Acme 9-12, Orchid', 'Orchid', plan(acme, { customer: 'Orchid' })], ['Acme 9-12 and also Orchid design', 'Orchid', plan(acme, { customer: 'Orchid', note: 'design' })],
    ['20.12 Acme 9-17, 21.12 Orchid', '21.12 Orchid', plan({ ...acme, end: '17', day: '20.12' }, { customer: 'Orchid', day: '21.12' })],
    ['20.12 Acme 9-17, 21.12 Acme', '21.12 Acme', plan({ ...acme, end: '17', day: '20.12' }, { customer: 'Acme', day: '21.12' })], ['גלים 9-12 ואורנים', 'אורנים', plan(waves, { customer: 'אורנים' })]
  ] as [string, string, Answer][]) {
    const { kind, error } = await read(text, answer) as Got & { error?: string }
    expect([kind, error?.replace(/[\u2066-\u2069]/g, '')], text).toEqual(['error', expect.stringContaining(`"${words}" has no hours. Write them beside it`)])
  }
  // Typed hours that are missing in the answer.
  expect((await read('Acme 2 hours, planned 6 hours for last week', plan({ customer: 'Acme', period: 'lastWeek' }))).ask?.question).toMatch(/which hours go to which days/)
})
test('"the rest" of a day is what the typed hours leave free', async () => {
  const plan = (...list: Record<string, string>[]) => ({ intent: 'create', ops: list.map(o => ({ action: 'add', ...o })) }), rest = (customer: string, amount: string) => ({ customer, amount })
  const acme = { customer: 'Acme', start: '9', end: '12' }
  for (const [text, answer, ...want] of [
    ['24.12 Acme 9-12 and the rest Orchid', plan({ ...acme, day: '24.12' }, { ...rest('Orchid', 'the rest'), day: '24.12' }), '24 360m Orchid', '24 9-12 Acme'],
    ['24.12 the rest Orchid, Acme 9-12 and 13-15', plan({ ...rest('Orchid', 'the rest'), day: '24.12' }, { ...acme, day: '24.12' }, { ...acme, day: '24.12', start: '13', end: '15' }), '24 240m Orchid', '24 9-12 Acme', '24 13-15 Acme'],
    ['24.12 גלים 9-12 והשאר אורנים', plan({ ...acme, customer: 'גלים', day: '24.12' }, { ...rest('אורנים', 'השאר'), day: '24.12' }), '24 360m אורנים', '24 9-12 גלים'],
    ['24.12 Acme 2 hours, the rest of the day Orchid', plan({ customer: 'Acme', amount: '2 hours', day: '24.12' }, { ...rest('Orchid', 'the rest of the day'), day: '24.12' }), '24 120m Acme', '24 420m Orchid']
  ] as [string, Answer, ...string[]][]) expect((await list(text, answer) as string[]).slice().sort(), text).toEqual(want.sort())
  expect(await list('24.12 Acme 9-18 and the rest Orchid', plan({ ...acme, end: '18', day: '24.12' }, { ...rest('Orchid', 'the rest'), day: '24.12' }))).toMatch(/no time left/)
})

test('Edit: a command that a button does, a vague time or a lone number is never the new comment', () => {
  for (const text of ['delete this report', 'delete', 'remove it', 'remove Acme', 'delete the report of Acme', 'please cancel', 'undo', 'undo the last change', 'מחק', 'תמחק את הדיווח', 'למחוק את הדיווח של Acme', 'בטל', 'תבטל את זה', 'ביטול']) {
    expect(() => edit(text), text).toThrow('This text only changes the report. To leave it as it is, press Cancel. To delete it, press Cancel and then Delete.')
  }
  for (const text of ['ok', 'כן', 'save', '9 12', '9, 12', '9 and 12', '0917-1232', '2025-2026', 'make it 150', 'until lunch', 'until midnight', 'half a day', 'only half a day', 'half of it', 'חצי יום', 'in the morning', 'רק בבוקר', 'אחר הצהריים', 'never mind', 'cancel an hour', 'delete 10-11']) {
    expect(() => edit(text), text).toThrow('That is not clear. Say for example')
  }
  // Words of the work with the same beginning stay the comment, also without "comment:".
  for (const text of ['delete old files', 'remove duplicates', 'cancel the meeting with Dana', 'undo button', 'ok from Dana', 'meeting cancelled', 'ביטול פגישה', 'מחק קבצים ישנים', 'morning standup', 'half day workshop', 'day 1', 'until further notice', 'משמרת לילה', 'חצי יום עיון', '3 calls', 'ticket 1234-1240', 'lunch at noon with Dana']) {
    expect(edit(text), text).toMatchObject({ from: '09:00', to: '12:30', comment: text, option: null })
  }
})

test('Edit: "until noon" and "1000-1130" are hours, and "replace one word with another" changes only that word', async () => {
  for (const [text, from, to] of [['until noon', '09:00', '12:00'], ['Acme until 12 noon', '09:00', '12:00'], ['9 to noon', '09:00', '12:00'], ['from noon to 14', '12:00', '14:00'], ['noon to 2', '12:00', '14:00'], ['עד הצהריים', '09:00', '12:00'], ['מהצהריים עד 14', '12:00', '14:00'],
    ['1000-1130', '10:00', '11:30'], ['from 930 until 1200', '09:30', '12:00'], ['finish at 1130', '09:00', '11:30'], ['replace the hours with 10-12', '10:00', '12:00']]) expect(edit(text), text).toMatchObject({ from, to, comment: 'slides', option: null })
  const said = (text: string, comment = 'kickoff and design with Dana') => readEdit(text, { date: '2026-12-23', today, base: { from: '09:00', to: '12:30', comment }, choices, current: 'r103' })
  for (const [text, comment] of [['replace design with review', 'kickoff and review with Dana'], ['change "design" to "code review".', 'kickoff and code review with Dana'], ['replace the words kickoff and design by review', 'review with Dana'], ['תחליף design ב-review', 'kickoff and review with Dana'],
    ['replace the server with a new one', 'replace the server with a new one'], ['move design to the archive', 'move design to the archive']]) expect(said(text), text).toMatchObject({ from: '09:00', to: '12:30', comment, option: null })
  expect(said('תחליף עיצוב לוגו בבדיקה', 'עיצוב לוגו לאתר').comment).toBe('בדיקה לאתר')
  expect(said('replace slides with "a, b-c"', 'slides (1.2)').comment).toBe('a, b-c (1.2)')
  for (const text of ['לשנות עיצוב לוגו', 'change slides for Dana', 'swap servers with Dana']) expect(said(text, 'עיצוב, slides').comment, text).toBe(text.replace(/^(?:לשנות|change) /, ''))
  // The customer of the report is another matter: it moves, and hours are never lost in the comment.
  for (const text of ['replace Acme with Orchid', 'switch Acme to Orchid', 'move Acme to Orchid', 'תחליף את Acme ב-Orchid', 'replace the customer with Orchid']) expect(edit(text), text).toMatchObject({ option: 'r104', from: '09:00', to: '12:30', comment: 'slides' })
  expect(edit('change Acme to Orchid 10-12')).toMatchObject({ option: 'r104', from: '10:00', to: '12:00', comment: 'slides' })
  expect(() => said('replace design with review, 10-12')).toThrow('That is not clear.')
  expect(() => said('replace Acme with Orchid', 'Acme slides')).toThrow('That is not clear.')
  for (const text of ['change from Acme to Orchid', 'move Acme to Orchid', 'change the client to Orchid']) expect(said(text, 'files from Acme for the client'), text).toMatchObject({ option: 'r104', comment: 'files from Acme for the client' })
  // The same in the draft, for one customer when it is named.
  expect(await change('24.12 Acme 9-14', 'until noon')).toEqual(['24 9-12 Acme'])
  expect(await change('24.12 Acme 9-12 design, Orchid Labs 13-17 design', 'replace design with review in Acme')).toEqual(['24 9-12 Acme review', '24 13-17 Orchid design'])
})
