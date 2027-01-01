import { expect, test } from '@playwright/test'
import { colorOf, slotsOf } from '../../src/botti/colors'
import { plainQuestion } from '../../src/ai/plain'
import { customersOf, pastRoutes, rowsOf, weekOf } from '../../src/botti/reports'
import { ROUTES } from '../ai/botti-world'
import { summarize } from '../../src/personalInsights'
import { entriesOf, monthOf, MONTHS, TODAY } from './botti-data'

// What everything on the screen of Botti is made from: the reports of the months, and the colour of each customer.

const entries = entriesOf(), all = rowsOf(entries, MONTHS, TODAY), sum = (list: { minutes: number }[]) => list.reduce((total, { minutes }) => total + minutes, 0)

test('the reports are those that My month counts, oldest first', () => {
  expect(sum(all)).toBe(MONTHS.reduce((total, month) => total + summarize(monthOf(month), TODAY).total, 0))
  expect(all.map(({ date }) => date)).toEqual(all.map(({ date }) => date).sort())
  expect(all.every(({ date }) => date <= TODAY)).toBe(true)
  // A month that is not there gives nothing, and the others stay.
  const { '2026-11': november, ...rest } = entries
  expect(sum(rowsOf(rest, MONTHS, TODAY))).toBe(sum(all) - sum(rowsOf({ '2026-11': november }, MONTHS, TODAY)))
  // A report without a customer has a name all the same.
  const one = { ...entries['2026-12'], data: { ...(entries['2026-12'] as { data: { rows: object[] } }).data, rows: [{ ...all[0], date: '2026-12-01', customer: ' ' }] } } as never
  expect(rowsOf({ '2026-12': one }, ['2026-12'], TODAY).map(({ customer }) => customer)).toEqual(['No customer'])
})
test('customers stand by their hours, and a week begins on its Sunday', () => {
  const hours = (name: string) => sum(all.filter(({ customer }) => customer === name)), names = customersOf(all)
  expect(new Set(names)).toEqual(new Set(all.map(({ customer }) => customer)))
  expect(names.map(hours)).toEqual(names.map(hours).sort((a, b) => b - a))
  expect(['2026-12-19', '2026-12-20', '2026-12-26', '2026-01-01'].map(weekOf)).toEqual(['2026-12-13', '2026-12-20', '2026-12-20', '2025-12-28'])
})
test('a task that HRS does not offer any more can still be named in a question', () => {
  const offered = ROUTES.filter(({ customerName }) => customerName !== 'Orchid'), past = pastRoutes(all, offered, name => (name === 'Orchid' ? 'Orchid Ltd' : name))
  expect(past.filter(({ customerName }) => customerName === 'Orchid').map(({ alias }) => alias)).toContain('Orchid Ltd')
  // What is offered stands once, and nothing without a customer is a name.
  expect(pastRoutes(all, [...offered, ...past], name => name)).toEqual([])
  expect(pastRoutes([{ ...all[0], customer: 'No customer' }], [], name => name)).toEqual([])
  const ask = (routes: typeof ROUTES) => plainQuestion('Show Orchid by week since October', TODAY, routes)
  expect(ask(offered)).toBeNull()
  expect(ask([...offered, ...past])).toMatchObject({ look: { customers: ['Orchid'], by: 'week' } })
})
test('a customer keeps its colour, and only five have one', () => {
  const slots = slotsOf(all), first = Object.entries(slots).filter(([, slot]) => slot).sort((a, b) => a[1] - b[1]).map(([customer]) => customer)
  expect(first).toEqual(customersOf(all.filter(({ category }) => category === 'client')).slice(0, 5))
  // The time inside the own company has none.
  expect(colorOf(slots, 'Office')).toBe('var(--bo-rest)')
  // An older month arrives in which somebody else was ahead.
  const later = slotsOf([...all, { customer: 'Bygone', minutes: 99_999, category: 'client' } as never], slots)
  expect(first.map(customer => later[customer])).toEqual([1, 2, 3, 4, 5])
  expect(colorOf(later, 'Bygone')).toBe('var(--bo-rest)')
})
