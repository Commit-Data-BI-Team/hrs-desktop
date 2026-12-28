import { expect, test } from '@playwright/test'
import { dayWords, rangeWords } from '../../src/allocationDates'
import { SIGN_IN_AGAIN } from '../../src/hrsErrors'
import { plainMessage } from '../../src/plainWords'

const TODAY = '2026-12-23'

test('the days of an allocation are words, with a year only where it helps', () => {
  expect(dayWords(TODAY, TODAY)).toBe('Wed 23 Dec')
  expect(dayWords('2027-01-01', TODAY)).toBe('Fri 1 Jan 2027')
  expect(rangeWords('2026-11-01', null, TODAY)).toBe('since 1 Nov')
  expect(rangeWords('2027-01-01', null, TODAY)).toBe('from 1 Jan 2027')
  expect(rangeWords('2026-12-13', '2026-12-31', TODAY)).toBe('13–31 Dec')
  expect(rangeWords('2026-11-13', '2026-12-31', TODAY)).toBe('13 Nov – 31 Dec')
  expect(rangeWords('2027-01-03', '2027-03-31', TODAY)).toBe('3 Jan – 31 Mar 2027')
  expect(rangeWords('2025-09-01', '2025-09-30', TODAY)).toBe('1–30 Sep 2025')
  expect(rangeWords('2026-11-13', '2027-01-31', TODAY)).toBe('13 Nov 2026 – 31 Jan 2027')
  expect(rangeWords('2026-12-31', '2026-12-31', TODAY)).toBe('31 Dec')
})

test('only a sentence that was written for people is shown, never the text of a service', () => {
  const instead = 'The hours could not be loaded.'
  for (const raw of [
    '', 'Supabase is away', 'employee hours 503', 'TypeError: Failed to fetch.', '{"message":"Not found."}', '<html><body>Bad gateway.</body></html>',
    "Error invoking remote method 'hrs:getReports': Error: socket hang up.", 'Request to https://hrs.invalid/api failed.'
  ]) expect(plainMessage(raw, instead), raw).toBe(instead)
  // What happened comes first, then a reason that a person can read, then what helps. The reason stands alone where the screen says the rest itself.
  expect(plainMessage('TypeError: fetch failed', instead)).toBe(`${instead} There is no connection.`)
  expect(plainMessage('TypeError: fetch failed', 'It was not saved. Try again.')).toBe('It was not saved. There is no connection. Try again.')
  for (const raw of ['HRS returned 503.', 'HRS_TEMPORARY_UNAVAILABLE: HRS returned 503']) {
    expect(plainMessage(raw, instead), raw).toBe(`${instead} HRS is not available at the moment.`)
    expect(plainMessage(raw, ''), raw).toBe('HRS is not available at the moment.')
  }
  const written = 'This allocation changed in the meantime. Check it and try again.'
  expect(plainMessage(written, instead)).toBe(written)
  expect(plainMessage(`Error invoking remote method 'supabase:changeCommitment': Error: ${written}`, instead)).toBe(written)
  expect(plainMessage("Error invoking remote method 'hrs:getReports': Error: AUTH_REQUIRED", instead)).toBe(SIGN_IN_AGAIN)
})
