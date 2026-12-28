import { expect, test } from '@playwright/test'
import { resizeReport, type DayRow } from '../../src/dayIntegrity'
import { hrsServer, type Held } from './hrs-server'

// A report, a change of hours and a deletion simply go through: HRS may write the day in its own way, answer late or fail once.
// And when HRS really did not take one, that is said with its reason, and the day stays free.
const date = '2026-12-21'
const row = (taskId: number, from: string, to: string, comment = 'plan'): Held => ({ taskId, from, to, comment })
const home = row(101, '08:30', '17:30', 'from home'), pipeline = row(102, '00:00', '09:00', 'pipeline')
const call = { taskId: 103, from: '18:00', to: '19:00', hours_HHMM: '01:00', comment: 'call', reporting_from: 'OFFICE' }
const hours = (r: DayRow) => Number(r.hours_HHMM.slice(0, 2)) + Math.round(Number(r.hours_HHMM.slice(3)) / 0.6) / 100
const item = (r: DayRow, i: number) => ({ id: i + 1, from: r.from, to: r.to, hours_HHMM: r.hours_HHMM, hours: hours(r), comment: r.comment ?? '', notSaved: true, reporting_from: r.reporting_from || 'OFFICE', taskId: r.taskId })
type Hrs = Awaited<ReturnType<typeof hrsServer>>
/** As the app does it: the day is read, changed and sent back whole. */
async function change({ read, call }: Hrs, edit: (rows: DayRow[]) => DayRow[]): Promise<boolean> {
  const seen = await read(date), rows = edit(seen.before)
  return rows.length ? call('hrs:logWork', { date, workLogs: rows.map(item) }, seen) : call('hrs:deleteLog', date, seen)
}
const add = (rows: DayRow[]) => [...rows, call]
const ok = () => new Response('{"status":"ok"}', { headers: { 'content-type': 'application/json' } })
const broken = (status: number) => new Response('<h1>Server Error</h1>', { status, headers: { 'content-type': 'text/html' } })
const late = () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }) }

for (const shown of ['blank', 'midnight'] as const) for (const flips of [false, true])
  test(`a day with a task of hours only takes a report, a change and a deletion (${shown}${flips ? ', written in another way after every save' : ''})`, async () => {
    const hrs = await hrsServer({ [date]: [home, pipeline] }), { server } = hrs
    Object.assign(server, { hours: { 102: shown }, flips })
    expect(await change(hrs, add)).toBe(true)
    expect(await change(hrs, rows => rows.map(r => (r.taskId === 101 ? { ...r, comment: 'from the office' } : r)))).toBe(true)
    expect(await change(hrs, rows => rows.map(r => (r.taskId === 102 ? resizeReport(r, '08:00', 'pipeline') : r)))).toBe(true)
    expect(server.days[date]).toEqual([{ ...home, comment: 'from the office' }, { ...pipeline, to: '08:00' }, row(103, '18:00', '19:00', 'call')])
    // One more report of the same task, with the times of the form: HRS keeps its hours.
    expect(await change(hrs, rows => [...rows, { ...call, taskId: 102, from: '19:00', to: '21:00', hours_HHMM: '02:00' }])).toBe(true)
    expect(await change(hrs, rows => rows.filter(r => r.taskId !== 102))).toBe(true)
    expect(await change(hrs, rows => rows.filter(r => r.taskId !== 101))).toBe(true)
    expect(await change(hrs, () => [])).toBe(true)
    expect(server.days[date]).toEqual([])
    expect(server.posts).toHaveLength(7)
  })

test('HRS shows the day as it was for a moment after it took the save', async () => {
  const hrs = await hrsServer({ [date]: [home] }), { server } = hrs
  server.behind = 3
  for (const edit of [add, (rows: DayRow[]) => rows.map(r => ({ ...r, comment: r.comment + ' again' })), () => []]) expect(await change(hrs, edit)).toBe(true)
  expect(server.posts).toHaveLength(3)
  expect(server.days[date]).toEqual([])
})

test('an answer that got lost: the day says what became of it, and nothing is sent twice while the first try may still run', async () => {
  const hrs = await hrsServer({ [date]: [home] }), { server } = hrs, both = [home, row(103, '18:00', '19:00', 'call')]
  server.instead = () => { setTimeout(() => { server.days[date] = both }, 25); return late() }
  expect(await change(hrs, add)).toBe(true)
  server.instead = late
  await expect(change(hrs, () => [])).rejects.toThrow('HRS_NOT_SAVED: HRS did not answer in time. The day is as it was. Try again.')
  expect(server.posts).toHaveLength(2)
  // The day is not locked: the next try goes through.
  expect(await change(hrs, () => [])).toBe(true)
  expect(server.days[date]).toEqual([])
})

test('HRS fails once: the same day is sent once more. When it fails again, its answer is told and the day stays free', async () => {
  const hrs = await hrsServer({ [date]: [home] }), { server } = hrs
  server.instead = () => broken(500)
  expect(await change(hrs, add)).toBe(true)
  expect(server.posts).toHaveLength(2)
  expect(server.posts[0]).toEqual(server.posts[1])
  server.instead = () => { server.instead = () => broken(500); return broken(500) }
  await expect(change(hrs, () => [])).rejects.toThrow('HRS_NOT_SAVED: HRS answered with error 500. The day is as it was. Try again.')
  expect(server.posts).toHaveLength(4)
  expect(await change(hrs, () => [])).toBe(true)
  // A gateway gives up while HRS can still be at it.
  server.instead = () => broken(504)
  await expect(change(hrs, add)).rejects.toThrow('HRS_NOT_SAVED: HRS answered with error 504.')
  expect(server.posts).toHaveLength(6)
  // A connection that never stood carried nothing.
  server.instead = () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }) }
  expect(await change(hrs, add)).toBe(true)
})

test('HRS says yes: only a day that is as before or holds other hours says otherwise', async () => {
  const hrs = await hrsServer({ [date]: [home] }), { server } = hrs
  server.instead = ok
  await expect(change(hrs, add)).rejects.toThrow('HRS_NOT_SAVED: HRS did not carry it out. The day is as it was. Try again.')
  server.instead = () => { server.days[date] = [{ ...home, to: '16:30' }]; return ok() }
  await expect(change(hrs, add)).rejects.toThrow(/^HRS_DIFFERENT: This day was not saved as you sent it\./)
  // Words instead of data, a comment that HRS shortens, and a day that cannot be read right now.
  server.instead = () => { server.days[date] = [{ ...home, to: '16:30' }, row(103, '18:00', '19:00', 'c')]; return new Response('saved') }
  expect(await change(hrs, add)).toBe(true)
  server.instead = () => { server.closed = '/api/getReports/'; server.days[date] = []; return ok() }
  expect(await change(hrs, () => [])).toBe(true)
})

test('a refusal is told with the reason that HRS gives', async () => {
  const hrs = await hrsServer({ [date]: [home] })
  hrs.server.instead = () => new Response('{"error":"The month is closed"}', { status: 400, headers: { 'content-type': 'application/json' } })
  await expect(change(hrs, add)).rejects.toThrow('HRS rejected the save (400). HRS says: The month is closed.')
  hrs.server.instead = () => new Response('{"success":false,"message":"Overlap"}', { headers: { 'content-type': 'application/json' } })
  await expect(change(hrs, add)).rejects.toThrow('HRS rejected the save. HRS says: Overlap.')
  expect(hrs.server.posts).toHaveLength(2)
})

test('whoever reads a day that is being saved sees what became of it', async () => {
  const hrs = await hrsServer({ [date]: [home] }), seen = await hrs.read(date)
  const saving = hrs.call('hrs:logWork', { date, workLogs: add(seen.before).map(item) }, seen)
  expect((await hrs.read(date)).before).toHaveLength(2)
  expect(await saving).toBe(true)
})
