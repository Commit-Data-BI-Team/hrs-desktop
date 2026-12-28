import { expect, test } from '@playwright/test'
import { assertDurationChanges, resolveDayRows } from '../../src/dayIntegrity'
import { checkEdit, formOf } from '../../src/reportEditRow'
import { hrsServer, page200, type Held } from './hrs-server'

// A day that cannot be saved as it stands (a report twice, an overlap, a long comment from the website) must still be repairable here,
// and none of that opens a way for a new overlap or for lost hours.
const date = '2026-11-08'
const row = (taskId: number, from: string, to: string, comment = 'plan'): Held => ({ taskId, from, to, comment })
const [nine, ten, half, noon] = [row(101, '09:00', '10:00'), row(101, '10:00', '11:00'), row(101, '09:30', '10:30', 'review'), row(102, '12:00', '13:00', 'call')]

for (const [name, first] of Object.entries({ 'the same report twice': [nine, nine], 'two overlapping reports': [nine, half], 'one time with two comments': [nine, { ...nine, comment: 'review' }] }))
  test('a day that holds ' + name + ' can be logged on, corrected and emptied', async () => {
    const { server, save } = await hrsServer({ [date]: [...first, noon] })
    const other = row(103, '14:00', '15:00'), late = { ...first[1], from: '16:00', to: '17:00' }
    expect(await save(date, [...first, noon, other])).toBe(true)
    expect(await save(date, [...first, { ...noon, comment: 'another call' }, other])).toBe(true)
    // A new overlap stays refused: one more report at that time, one beside another task's report, or a report that is moved there.
    for (const rows of [[...first, noon, other, nine], [...first, noon, other, row(103, '14:30', '15:30')], [first[0], { ...first[1], from: '08:30', to: '09:30' }, noon, other]])
      await expect(save(date, rows)).rejects.toThrow(/overlaps another report/)
    expect(server.posts).toHaveLength(2)
    expect(await save(date, [first[0], late, { ...noon, comment: 'another call' }, other])).toBe(true)
    expect(await save(date, [late, { ...noon, comment: 'another call' }])).toBe(true)
    expect(server.days[date]).toEqual([late, { ...noon, comment: 'another call' }])
  })

test('a report that differs from another one only in its place of work is confirmed, and the day stays usable', async () => {
  const blank = { ...nine, place: '' }, late = { ...nine, from: '14:00', to: '15:00' }
  const { server, read, save } = await hrsServer({ [date]: [blank, noon] })
  expect(await save(date, [blank, noon, late])).toBe(true)
  const seen = await read(date)
  // Somebody exchanges the two places on the website: that is another day, and it is not written over.
  server.days[date] = [{ ...late, place: '' }, noon, nine]
  await expect(save(date, [blank, noon], seen)).rejects.toThrow(/HRS_DAY_CHANGED/)
  expect(server.posts).toHaveLength(1)
  server.days[date] = [blank, noon, late]
  expect(await save(date, [blank, { ...noon, comment: 'another call' }, late], seen)).toBe(true)
  expect(await save(date, [blank, late])).toBe(true)
  expect(server.days[date]).toEqual([blank, late])
})

test('a report until midnight goes back to HRS as it is, and the rest of its day can be logged, changed and deleted', async () => {
  const night = row(101, '22:00', '00:00', 'maintenance'), other = row(103, '14:00', '15:00')
  const { server, save } = await hrsServer({ [date]: [nine, night, noon] })
  for (const rows of [[nine, night, noon, other], [nine, night, { ...noon, comment: 'another call' }, other], [night, other], [other]]) {
    expect(await save(date, rows)).toBe(true)
    expect(server.days[date]).toEqual(rows)
  }
  expect(server.posts[0][1]).toMatchObject({ from: '22:00', to: '00:00', hours_HHMM: '02:00', hours: 2 })
  // Its time is taken until the end of the day.
  server.days[date] = [night]
  await expect(save(date, [night, row(101, '23:30', '23:45')])).rejects.toThrow(/overlaps another report/)
  expect(server.posts).toHaveLength(4)
  // A report over midnight, or one whose length does not fit, is still not taken.
  for (const [from, to, hours_HHMM] of [['23:00', '01:00', '02:00'], ['22:00', '00:00', '01:00'], ['22:00', '24:00', '02:00'], ['09:00', '09:00', '00:00']])
    expect(() => resolveDayRows([{ taskId: 101, hours_HHMM, from, to }], [])).toThrow(/did not send the times of this report/)
})

test('an error page instead of the answer of HRS is neither a refusal nor the end of the sign-in', async () => {
  const { server, save } = await hrsServer({ [date]: [nine, noon] })
  const page = () => new Response('<html><body>Gateway time-out</body></html>', { status: 504, headers: { 'content-type': 'text/html' } })
  // HRS did it before the answer got lost: the day is read back.
  server.instead = () => { server.days[date] = [noon]; return page() }
  expect(await save(date, [noon])).toBe(true)
  server.instead = page
  await expect(save(date, [])).rejects.toThrow('HRS_NOT_SAVED: HRS answered with error 504. The day is as it was. Try again.')
  expect(server.posts).toHaveLength(2)
  expect(server.days[date]).toEqual([noon])
})

test('a page as the answer to a save says nothing by itself, so the day is asked what is true', async () => {
  const { server, read, save } = await hrsServer({ [date]: [nine, noon] }), NO = 'HRS did not accept the report. Nothing was saved. Try again.'
  const behind = (rows: Held[], type?: string) => () => { server.days[date] = rows; return page200(type) }
  // HRS carried it out: a report more, another comment, an empty day.
  for (const [rows, type] of [[[nine, noon, ten]], [[nine, { ...noon, comment: 'another call' }], 'application/json'], [[]]] as [Held[], string?][]) {
    server.instead = behind(rows, type)
    expect(await save(date, rows)).toBe(true)
  }
  // It did not, or it does not take the key of the app any more. Nobody waits for a new key then, the next press gets one.
  for (const closed of ['', '/api/getReports/']) {
    const now = await read(date), keys = server.keys
    server.instead = () => { server.closed = closed; return page200() }
    await expect(save(date, [nine], now)).rejects.toThrow(NO)
    expect(server.keys).toBe(keys)
    server.closed = ''
    await read(date)
    expect(server.keys).toBe(keys + 1)
  }
  // The sign-in is over. That is known after one question, as before.
  server.instead = () => { server.closed = '/api/'; server.asked = 0; return page200() }
  await expect(save(date, [nine])).rejects.toThrow('AUTH_REQUIRED')
  expect(server.asked).toBe(1)
  server.closed = ''
  expect(server.days[date]).toEqual([])
  // HRS holds other hours now.
  server.instead = behind([noon])
  await expect(save(date, [nine])).rejects.toThrow(/^HRS_DIFFERENT: /)
  expect(server.posts).toHaveLength(7)
})

test('the form of a report offers Save on such a day, and names a new overlap', () => {
  const rows = [nine, half, noon].map((r, i) => ({ ...r, id: i, hours_HHMM: '01:00', reporting_from: 'OFFICE', projectInstance: 'Website revamp', taskName: 'Design sync' }))
  const check = (index: number, change: object) => checkEdit(date, rows, index, { ...formOf(rows[index], ''), ...change }, null)
  expect(check(2, { comment: 'another call' })).toMatchObject({ problem: '', change: { comment: 'another call' } })
  expect(check(1, { comment: 'reviewed' }).problem).toBe('')
  expect(check(1, { from: '10:00', to: '11:00' }).problem).toBe('')
  expect(check(1, { from: '09:15', to: '10:15' })).toMatchObject({ change: null, problem: 'This time overlaps another report of the same HRS task (09:00–10:00).' })
  expect(check(2, { comment: 'z'.repeat(2001) })).toMatchObject({ change: null, field: 'comment', problem: 'Shorten the comment to 2,000 characters.' })
  rows[2].comment = 'z'.repeat(2100)
  expect(check(2, { from: '12:30' }).problem).toBe('')
})

test('hours without times that are there twice stay as they are; a third one is refused', () => {
  const hours = (taskId: number, comment = 'plan') => ({ taskId, from: '', to: '', hours_HHMM: '01:00', comment, reporting_from: 'OFFICE', reporting_mode: 'HOURLY' })
  const before = [hours(101), hours(101), hours(102)]
  expect(() => assertDurationChanges(before, [hours(101), hours(101), hours(102, 'call')])).not.toThrow()
  expect(() => assertDurationChanges(before, [hours(101), hours(102)])).not.toThrow()
  expect(() => assertDurationChanges(before, [hours(101), hours(101), { ...hours(101), from: '09:00', to: '10:00' }, hours(102)])).toThrow(/already reported/)
  expect(() => assertDurationChanges([hours(101), hours(101, 'review')], [hours(101), hours(101)])).toThrow(/already reported/)
})

test('a comment that is longer than the app lets anybody write stays in its day as it is', async () => {
  const long = { ...ten, comment: 'הכנת הסדנה\r\n' + 'x '.repeat(1100) }, other = row(103, '14:00', '15:00')
  const { server, save } = await hrsServer({ [date]: [nine, long, noon] })
  const moved = { ...long, from: '15:00', to: '16:00' }
  for (const rows of [[nine, long, noon, other], [{ ...nine, comment: 'plan and review' }, long, other], [long, other], [moved, other]]) {
    expect(await save(date, rows)).toBe(true)
    expect(server.days[date]).toEqual(rows)
  }
  // The limit holds for whatever is written here.
  for (const rows of [[{ ...moved, comment: long.comment + 'y' }, other], [moved, { ...other, comment: 'z'.repeat(2001) }]])
    await expect(save(date, rows)).rejects.toThrow('Shorten the comment to 2,000 characters.')
  expect(server.posts).toHaveLength(4)
  // HRS does not say why it refuses a day.
  const no = () => new Response('{}', { status: 400, headers: { 'content-type': 'application/json' } })
  server.instead = no
  await expect(save(date, [moved])).rejects.toThrow('HRS rejected the save (400). The comment of the report 15:00–16:00 has more than 2,000 characters. If that is the reason, shorten it first.')
  expect(await save(date, [{ ...moved, comment: 'workshop' }])).toBe(true)
  server.instead = no
  await expect(save(date, [])).rejects.toThrow(/HRS rejected the save \(400\)\.$/)
})
