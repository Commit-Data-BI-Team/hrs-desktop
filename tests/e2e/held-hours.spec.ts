import { expect, test } from '@playwright/test'
import { forgetHeld, heldHours, noteHeld } from '../../src/heldHours'

// What a save holds on the team server, as this computer notes it to give it back.
const store = (seed: Record<string, string> = {}) => {
  const all = new Map(Object.entries(seed))
  return { all, getItem: (key: string) => all.get(key) ?? null, setItem: (key: string, value: string) => { all.set(key, value) }, removeItem: (key: string) => { all.delete(key) } } as unknown as Storage & { all: Map<string, string> }
}
const MINUTE = 60_000, start = Date.parse('2026-01-04T10:00:00Z')

test('hours are noted for the account that holds them, until they are given back', () => {
  const kept = store()
  noteHeld(kept, 'me', 'one', '2026-01-04')
  noteHeld(kept, 'me', 'two', '2026-01-05')
  noteHeld(kept, 'you', 'three', '2026-01-04')
  expect([heldHours(kept, 'me').map(({ id, date }) => [id, date]), heldHours(kept, 'you').map(({ id }) => id), heldHours(kept, '')]).toEqual([[['one', '2026-01-04'], ['two', '2026-01-05']], ['three'], []])
  forgetHeld(kept, 'me', 'one')
  expect(heldHours(kept, 'me').map(({ id }) => id)).toEqual(['two'])
  forgetHeld(kept, 'me', 'two')
  forgetHeld(kept, 'you', 'three')
  expect([...kept.all]).toEqual([])
})

test('a note is over when the server lets the hours go by itself', () => {
  const kept = store()
  noteHeld(kept, 'me', 'old', '2026-01-04', start)
  noteHeld(kept, 'me', 'new', '2026-01-04', start + 10 * MINUTE)
  expect([14, 16, 26].map(minutes => heldHours(kept, 'me', start + minutes * MINUTE).map(({ id }) => id))).toEqual([['old', 'new'], ['new'], []])
})

test('a note that cannot be read or written stops no save', () => {
  for (const broken of ['{', 'null', '7', '[null, 3, {"id": 5}]']) expect(heldHours(store({ 'hrs-held-hours:v1:me': broken }), 'me')).toEqual([])
  const full = Object.assign(store(), { setItem: () => { throw Error('QuotaExceededError') } })
  expect(() => noteHeld(full, 'me', 'one', '2026-01-04')).not.toThrow()
})
