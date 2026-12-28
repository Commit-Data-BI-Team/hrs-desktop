// Sentences and names of an ordinary day at work, read without a window. All names are invented or are public institutions.
// Today is Thursday 24 December 2026.
import { expect, test } from '@playwright/test'
import { aliasProposal } from '../../src/smartCustomerAliases'
import type { Route } from '../../src/smartLog'
import { newBatch } from '../../src/smartBatch'
import { readSentence, reviseRows } from '../../src/smartRead'
import { meetingRows } from '../../src/smartRequest'
import { buildSmartContext } from '../../src/smartV2Context'

const today = '2026-12-24'
const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [
  route(101, 'בנק לביא', 'הגירה', 'בדיקות'), route(102, 'בנק האורנים', 'ליבה', 'אפיון'),
  route(103, 'שירותי בריאות שונות', 'BI', 'דוחות'), route(104, 'מורן שירותי בריאות', 'אתר', 'תמיכה'),
  route(105, 'מרגנית', 'פורטל', 'פיתוח'), route(106, 'Orchid Bank', 'Payments', 'Review'), route(107, 'Orchid Labs', 'Prototype', 'Prototype')
]
const calendar = Array.from({ length: 31 }, (_, i) => {
  const date = `2026-12-${String(i + 1).padStart(2, '0')}`
  return { date, reports: [], isHoliday: false, minWorkLog: new Date(date).getUTCDay() > 4 ? 0 : 9 }
})
const ctx = () => buildSmartContext({
  today, selected: today, routes, open: () => ({ live: async () => true, timed: async () => [] }), holidays: async () => new Set<string>(),
  read: async (a: string, b: string) => ({ days: calendar.filter(d => d.date >= a && d.date <= b) }), dateKey: (d: { date: string }) => d.date,
  target: (d: { minWorkLog: number }) => d.minWorkLog * 60, mission: () => null, clean: () => '', range: () => null, own: calendar, closed: () => new Set<string>(),
  meetings: () => []
} as never)
const reader = (hints?: object) => ({ ctx: ctx(), routes, ranked: routes, hear: async () => hints as never, ai: !!hints })
const read = async (text: string, hints?: object) => (await readSentence(text, reader(hints), () => true))!
const customer = (r: { kind: string; draft?: { routeId: string; customerName?: string } }) =>
  routes.find(x => x.id === r.draft?.routeId)?.customerName ?? r.draft?.customerName ?? ''

test('a meeting keeps the customer of its own title, whatever an attendee was mapped to', () => {
  const meeting = (subject: string, customer?: string) => ({ date: '2026-12-15', from: '10:00', to: '11:00', key: subject, subject, customer, logged: false })
  const rows = meetingRows('2026-12', { today, time: '12:00' }, [meeting('Orchid Labs design review', 'מרגנית'), meeting('בנק לביא סקירה', 'מרגנית'), meeting('1:1', 'מרגנית')] as never, routes)
  expect(rows.map(r => r.customerName)).toEqual(['Orchid Labs', 'בנק לביא', 'מרגנית'])
})
test('a full customer name in a meeting title is found, also when it shares a word', () => {
  const rows = meetingRows('2026-12', { today, time: '12:00' }, [{ date: '2026-12-15', from: '10:00', to: '11:00', key: 'k', subject: 'שירותי בריאות שונות סטטוס', logged: false }] as never, routes)
  expect(rows[0].customerName).toBe('שירותי בריאות שונות')
})
for (const word of ['דוח שעות', 'מצגת', 'המשך עבודה', 'הדרכה', 'daily', 'מיילים'])
  test(`"${word}" is never learned as the name of a customer`, () => { expect(aliasProposal(word)).toBe('') })
for (const [text, name] of [['קופת חולים שונות אתמול 9-11', 'שירותי בריאות שונות'], ['קופת חולים מורן אתמול 9-11', 'מורן שירותי בריאות']])
  test(`"${text}" finds ${name}`, async () => { expect(customer(await read(text) as never)).toBe(name) })
for (const text of ['Sun–Thu Orchid Labs 9–17', 'Orchid Labs ימים א-ה 9-17', 'Orchid Labs ראשון עד חמישי 9-17'])
  test(`"${text}" gives the five days of this week`, async () => {
    const got = await read(text) as { kind: string; rows?: { date: string }[] }
    expect(got.rows?.map(r => r.date)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'])
  })
test('both parts of the example in "Refine draft" are applied', async () => {
  const plan = await read('Orchid Labs from 06/12/2026 to 10/12/2026 9-17') as unknown as { rows: Parameters<typeof newBatch>[0] }
  const got = await reviseRows('6 hours in total, skip Tuesday', plan.rows as never, reader(), () => true) as unknown as { rows: { date: string; from: string; to: string; durationMinutes?: number }[] }
  const minutes = (r: { from: string; to: string; durationMinutes?: number }) => r.from && r.to ? (+r.to.slice(0, 2) - +r.from.slice(0, 2)) * 60 + (+r.to.slice(3) - +r.from.slice(3)) : r.durationMinutes ?? 0
  expect([got.rows.length, got.rows.reduce((n, r) => n + minutes(r), 0)]).toEqual([4, 360])
})
test('a clear new report stays a new report when the local model says "edit"', async () => {
  const got = await read('בנק לביא אתמול 9-11 הערה: סקירת נתונים', { customer: 'בנק לביא', project: '', task: '', note: 'סקירת נתונים', intent: 'edit' })
  expect(got.kind).toBe('draft')
})
test('after a stopped save the text does not forbid the rows that were never sent, and shows no internal code', async () => {
  const { createSmartStore } = await import('../../src/smartStore'), { checkDays, saveBatch } = await import('../../src/smartRun')
  const dates = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'], sent: string[] = []
  const api = { account: () => 'one', settle: async () => {}, inspect: async (d: string[]) => Object.fromEntries(d.map(x => [x, 'free'])),
    save: async (fill: { date: string }) => { sent.push(fill.date); return sent.length === 2 ? { saved: true, warning: 'Hours saved in HRS. Do not log them again. Not in the team data yet. HRS_DAY_CHANGED: This day changed. Refresh it.' }
      : sent.length === 3 ? { saved: false, warning: 'The day is closed.' } : { saved: true } } } as never
  const store = createSmartStore()
  store.set({ batch: newBatch(dates.map(date => ({ date, from: '19:00', to: '20:00', comment: 'דוח', routeId: 'r103', defaultHours: false }))) })
  await checkDays(store, api, routes)
  await saveBatch(store, api, routes)
  const note = store.get().batch!.note
  expect(sent).toHaveLength(3)
  expect(note).toContain('the later reports were not sent')
  expect(note).not.toMatch(/HRS_[A-Z_]+:/)
  expect(note).not.toMatch(/not sent\. Do not log them again/)
})
test('a nickname that was wrong is corrected by the next pick', async () => {
  const { unlearn } = await import('../../src/smartBatch') as unknown as { unlearn?: (...a: unknown[]) => boolean }
  expect(unlearn).toBeTruthy()
  let items = [{ alias: 'דנה', customer: 'בנק לביא' }]
  const book = { ready: true, items, remember: () => '', forget: (a: string) => { items = items.filter(x => x.alias !== a); return '' } }
  expect(unlearn!(book, 'דנה', 'בנק לביא', routes)).toBe(false)
  expect(items).toHaveLength(1)
  expect(unlearn!(book, 'דנה', 'מרגנית', routes)).toBe(true)
  expect(items).toHaveLength(0)
})
