import { expect, test } from '@playwright/test'
import { dueDays, missingHours } from '../../src/missingHours'
import { buildSmartContext } from '../../src/smartV2Context'

const month = '2026-12'
const calendar = Array.from({ length: 31 }, (_, i) => {
  const date = `${month}-${String(i + 1).padStart(2, '0')}`
  const day = new Date(date + 'T00:00:00Z').getUTCDay()
  return { date, minWorkLog: day > 4 ? 0 : 9, isHoliday: false }
})

test('today and later days are never missing', () => {
  const due = dueDays(month, '2026-12-23', calendar, [])
  expect(due).toHaveLength(16)
  expect(due.at(-1)).toEqual({ date: '2026-12-22', minutes: 540 })
  expect(dueDays(month, '2026-12-01', calendar, [])).toEqual([])
  expect(dueDays('2027-01', '2026-12-23', [], [])).toEqual([])
})

test('short and empty days are separate and add up to the hours to fill', () => {
  const logged = new Map(dueDays(month, '2026-12-23', calendar, []).map(day => [day.date, 540]))
  logged.delete('2026-12-13')
  logged.delete('2026-12-17')
  for (const date of ['2026-12-10', '2026-12-14', '2026-12-22']) logged.set(date, 360)
  const missing = missingHours(month, '2026-12-23', calendar, [], logged)
  expect(missing.empty.map(day => day.date)).toEqual(['2026-12-13', '2026-12-17'])
  expect(missing.short.map(day => [day.date, day.missing])).toEqual([['2026-12-10', 180], ['2026-12-14', 180], ['2026-12-22', 180]])
  expect(missing.minutes).toBe(27 * 60)
})

test('holidays, HRS days off and weekends are not missing, and a zero-minute report counts as a report', () => {
  const days = calendar.map(day => (day.date === '2026-12-02' ? { ...day, isHoliday: true } : day.date === '2026-12-03' ? { ...day, minWorkLog: 0 } : day))
  const missing = missingHours(month, '2026-12-07', days, ['2026-12-06'], new Map([['2026-12-01', 0]]))
  expect(missing.empty).toEqual([])
  expect(missing.short).toEqual([{ date: '2026-12-01', target: 540, minutes: 0, missing: 540 }])
})

test('Fill plans the hours that the button counts, also when HRS sends the length of a day as text', async () => {
  const fill = (length: unknown) => buildSmartContext({
    today: '2026-12-03', routes: [], open: () => ({ live: async () => true }), holidays: async () => new Set<string>(), dateKey: (day: { date: string }) => day.date,
    read: async () => ({ days: calendar.map(day => ({ ...day, minWorkLog: day.minWorkLog && length, reports: day.date === '2026-12-01' ? [{ hours_HHMM: '03:45' }] : [] })) })
  } as never).missing!(month)
  const at = async (length: unknown) => { const { empty, short } = await fill(length); return [...short, ...empty].map(day => day.missing) }
  expect(await at(8.4)).toEqual([279, 504])
  expect(await at('8.4')).toEqual([279, 504])
  // Not said: nine hours, as everywhere.
  for (const unknown of [undefined, null, '']) expect(await at(unknown)).toEqual([315, 540])
})
