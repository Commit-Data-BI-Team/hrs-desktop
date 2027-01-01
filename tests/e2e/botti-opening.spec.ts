import { expect, test } from '@playwright/test'
import { world } from './botti-chance'
import { monthOf, MONTHS, TODAY } from './botti-data'
import { clock } from '../../src/clock'
import { findings } from '../../src/botti/findings'
import { opening } from '../../src/botti/opening'
import type { CapSeen, Known } from '../../src/botti/seen'
import type { InsightMonth, InsightRow } from '../../src/personalInsights'

// What stands on the screen before any question: how the month is, in a sentence or two, and nothing else.

type More = { /** The month in the header, and those that are there. */ month?: string; months?: string[]; /** Other reports than those of the invented consultant. */ change?: (rows: InsightRow[]) => InsightRow[]; patch?: (data: InsightMonth) => InsightMonth; known?: Partial<Known> }
const DAY = '2026-12-', plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '')
const cap = (used: number): CapSeen => ({ customer: 'Globex', project: 'Cloud move', minutes: 200 * 60, used: used * 60 })
function knownOf(today = TODAY, { month = today.slice(0, 7), months = MONTHS, change = rows => rows, patch = data => data, known }: More = {}): Known {
  const dataOf = (key: string) => { const data = monthOf(key, today), rows = change(data.rows); return patch({ ...data, rows, reported: [...new Set(rows.map(({ date }) => date))] }) }
  return { month, today, entries: Object.fromEntries(months.filter(key => key <= today.slice(0, 7)).map(key => [key, { state: 'ready' as const, data: dataOf(key), seen: null, made: null, at: 0 }])), ...known }
}
const said = (today?: string, more?: More) => plain(opening(knownOf(today, more)))

test('the month and the strongest thing besides, in two sentences', () => {
  expect(said()).toBe('106:30 reported in December so far, and 5 days of December miss 12:30, other days make up 2:00 of it. Acme · task Web shop went from 46:00 in 1–17 Nov to 11:00 in December so far.')
  // The task has the name of its project, which has 43:00. So it is asked for among the tasks.
  expect(findings(knownOf()).find(({ what }) => what === 'shift')?.question).toMatch(/^Compare Acme Web shop by task /)
  // A cap that is used up is more than that.
  expect(said(TODAY, { known: { caps: [cap(214)] } })).toBe('106:30 reported in December so far, and 5 days of December miss 12:30, other days make up 2:00 of it. Globex / Cloud move is 14:00 over its cap of 200:00.')
})

test('meetings without a report are for whoever asks', () => {
  const open = [{ date: '2026-12-15', minutes: 60, subject: 'Acme demo' }, { date: '2026-12-16', minutes: 90, subject: 'Backup test' }], known = knownOf(TODAY, { known: { open } })
  expect(findings(known).map(({ what }) => what)).toContain('open')
  expect(opening(known)).toBe(opening(knownOf()))
})

test('a month that has hardly begun leaves the word to the one before', () => {
  expect(said(`${DAY}01`)).toMatch(/^197:30 reported in November, 26:00 more than in October\. .+ December has 9:30 so far\.$/)
  expect(new Set(['01', '08', '09', '17'].map(day => said(DAY + day))).size).toBe(4)
})

test('a day without any report is said', () => {
  const change = (rows: InsightRow[]) => rows.filter(({ date }) => date !== '2026-12-01' && date !== '2026-11-30')
  expect(said(`${DAY}03`, { change })).toMatch(/^188:30 reported in November, and Mon 30 Nov has no report\. /)
  expect(said(TODAY, { month: '2026-10' })).toMatch(/^171:30 reported in October, and Wed 28 Oct has no report\. /)
})

test('somebody new misses only days after the first report', () => {
  const from = (rows: InsightRow[]) => rows.filter(({ date }) => date >= '2026-11-16'), full = (rows: InsightRow[]) => from(rows).map(row => ({ ...row, minutes: 9 * 60 / rows.filter(({ date }) => date === row.date).length }))
  expect(said(`${DAY}03`, { change: rows => from(rows).filter(({ date }) => date !== '2026-11-25') })).toMatch(/ reported in November, and Wed 25 Nov has no report\. /)
  expect(said(`${DAY}03`, { change: full })).toMatch(/^99:00 reported in November, on all 11 workdays since Mon 16 Nov\. /)
})

test('without a longer day what is missing is one number', () => {
  const change = (rows: InsightRow[]) => rows.map(row => ({ ...row, minutes: Math.min(row.minutes, 9 * 60 / rows.filter(({ date }) => date === row.date).length) }))
  expect(said(TODAY, { change })).toMatch(/^\d+:\d\d reported in December so far, \d+:\d\d below the target\. /)
})

test('nothing is said that rests on customers that did not load', () => {
  for (const gone of ['2026-12', '2026-11']) {
    const words = said(TODAY, { patch: data => (data.month === gone ? { ...data, namesKnown: false } : data) })
    expect(words).toMatch(/^106:30 reported in December so far/)
    expect(words, gone).not.toMatch(/went from|nothing (?:in|from)|belong to no/i)
  }
})

test('little or nothing is there', () => {
  const none = () => [] as InsightRow[]
  expect(said(`${DAY}01`, { change: none, months: ['2026-12'] })).toBe('Nothing is reported in December yet.')
  expect(said(TODAY, { change: none })).toBe('Nothing is reported in December yet, 12 workdays.')
  expect(said(TODAY, { change: rows => rows.filter(({ date }) => date < '2026-12-01') })).toMatch(/^Nothing is reported in December yet, 12 workdays\./)
  expect(said(TODAY, { months: ['2026-12'] })).toMatch(/^106:30 reported in December so far/)
  expect(opening({ month: '2026-12', today: TODAY, entries: { '2026-12': { state: 'error' } } })).toBe('December 2026 did not load.')
  // Not there yet: nothing is said until it is.
  expect(opening({ month: '2026-12', today: TODAY, entries: {} })).toBe('')
})

test('for people by chance it is always short, whole and right', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { known, rows } = world(seed), text = opening(known), about = `seed ${seed}, ${known.today}: ${text}`
    expect(text, about).not.toMatch(/NaN|undefined|null|Infinity|\s\s|\.\./)
    expect(text.split(/\. (?=\S)/).length, about).toBeLessThanOrEqual(3)
    expect(text, about).not.toMatch(/meetings? .*not reported/)
    // The number is the sum of the reports, added up here again.
    const [, sum = '', name = ''] = /^(\d+:\d\d) reported in (\p{L}+)/u.exec(text) ?? [], own = rows.filter(({ date }) => date <= known.today && new Date(`${date}T12:00:00Z`).toLocaleString('en', { month: 'long', timeZone: 'UTC' }) === name)
    if (sum) expect(sum, about).toBe(clock(own.reduce((all, { minutes }) => all + minutes, 0)))
    else expect(text, about).toMatch(/^Nothing is reported/)
  }
})
