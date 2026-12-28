import { webcrypto } from 'node:crypto'
import { expect, test } from '@playwright/test'
import {
  MEETING_EVIDENCE_LIMIT,
  meetingFlags,
  rememberMeetings,
  type EvidenceStore,
  type MeetingSlot
} from '../../src/meetingEvidence'

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

function memoryStore() {
  const data = new Map<string, string>()
  const store: EvidenceStore = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
  return { data, store }
}

const slot = (over: Partial<MeetingSlot> = {}): MeetingSlot => ({
  date: '2026-11-03',
  taskId: 101,
  from: '09:00',
  to: '10:00',
  minutes: 60,
  comment: 'Design sync',
  ...over
})

const review = slot({ date: '2026-11-05', from: '14:00', to: '15:30', minutes: 90, comment: 'Weekly review' })
const events = [
  { subject: 'Weekly review', startTime: '2026-11-05 14:00', endTime: '2026-11-05 15:30' },
  { subject: 'Weekly review', startTime: '2026-11-05 14:00', endTime: '2026-11-05 15:30' },
  { subject: '', startTime: '2026-11-05 16:00', endTime: '2026-11-05 17:00' },
  { subject: 'Overnight', startTime: '2026-11-05 23:00', endTime: '2026-11-06 01:00' }
]

test('a saved meeting is linked only to its exact current HRS row and owner', async () => {
  const { data, store } = memoryStore()
  await rememberMeetings('owner-a', [slot()], store)

  const rows = [
    slot(),
    slot({ from: '09:30', to: '10:30' }),
    slot({ taskId: 102 }),
    slot({ comment: 'Design sync 2' }),
    slot({ date: '2026-11-04' }),
    slot({ minutes: 45 })
  ]
  expect(await meetingFlags('owner-a', rows, null, store)).toEqual([true, false, false, false, false, false])
  expect(await meetingFlags('owner-a', [slot({ from: '9:00', to: '10:00:00', comment: '  Design   sync ' })], null, store)).toEqual([true])
  expect(await meetingFlags('owner-b', [slot()], null, store)).toEqual([false])
  expect(await meetingFlags('', [slot()], null, store)).toEqual([false])

  expect(data.size).toBe(1)
  const stored = JSON.stringify(Array.from(data))
  for (const plain of ['Design', 'sync', '2026-11-03', 'owner-a', '09:00', '101']) {
    expect(stored, plain).not.toContain(plain)
  }
  const prints = JSON.parse(Array.from(data.values())[0]) as string[]
  expect(prints).toHaveLength(2)
  for (const print of prints) expect(print).toMatch(/^[0-9a-f]{32}$/)
})

test('a row without times is linked only when it is the single matching row', async () => {
  const { store } = memoryStore()
  await rememberMeetings('owner', [slot()], store)
  const hourly = slot({ from: null, to: null })
  expect(await meetingFlags('owner', [hourly], null, store)).toEqual([true])
  expect(await meetingFlags('owner', [hourly, { ...hourly }], null, store)).toEqual([false, false])
  expect(await meetingFlags('owner', [slot({ from: null, to: null, minutes: 30 })], null, store)).toEqual([false])
})

test('older rows are supplemented only by one exact, unambiguous cached calendar event', async () => {
  const { store } = memoryStore()
  expect(await meetingFlags('owner', [review], events, store)).toEqual([true])
  expect(await meetingFlags('owner', [review], null, store)).toEqual([false])
  expect(await meetingFlags('owner', [review], [], store)).toEqual([false])
  expect(await meetingFlags('owner', [{ ...review, minutes: 60 }], events, store)).toEqual([false])
  expect(await meetingFlags('owner', [{ ...review, comment: 'weekly review' }], events, store)).toEqual([false])
  expect(await meetingFlags('owner', [{ ...review, from: null, to: null }], events, store)).toEqual([false])
  expect(await meetingFlags('owner', [{ ...review, from: '14:30', to: '16:00' }], events, store)).toEqual([false])
  // The same slot reported twice cannot both be this one event.
  expect(await meetingFlags('owner', [review, { ...review, taskId: 102 }], events, store)).toEqual([false, false])
  // Events without a subject and events that cross midnight are never used.
  expect(await meetingFlags('owner', [slot({ date: '2026-11-05', from: '16:00', to: '17:00', comment: '' })], events, store)).toEqual([false])
  expect(await meetingFlags('owner', [slot({ date: '2026-11-05', from: '23:00', to: '23:59', minutes: 59, comment: 'Overnight' })], events, store)).toEqual([false])
})

test('an event already explained by a saved meeting is not credited to a second row', async () => {
  const { store } = memoryStore()
  await rememberMeetings('owner', [review], store)
  expect(await meetingFlags('owner', [review, { ...review, taskId: 102 }], events, store)).toEqual([true, false])
})

test('the history is finite and a broken store never rejects or links anything', async () => {
  const { data, store } = memoryStore()
  await rememberMeetings('owner', Array.from({ length: 2100 }, (_, index) => slot({ taskId: index })), store)
  expect((JSON.parse(Array.from(data.values())[0]) as string[]).length).toBe(MEETING_EVIDENCE_LIMIT)
  expect(await meetingFlags('owner', [slot({ taskId: 2099 }), slot({ taskId: 100 }), slot({ taskId: 0 })], null, store))
    .toEqual([true, true, false])

  const broken: EvidenceStore = {
    getItem: () => {
      throw Error('denied')
    },
    setItem: () => {
      throw Error('full')
    }
  }
  await expect(rememberMeetings('owner', [slot()], broken)).resolves.toBeUndefined()
  expect(await meetingFlags('owner', [slot()], null, broken)).toEqual([false])

  const empty = memoryStore()
  await rememberMeetings('', [slot()], empty.store)
  await rememberMeetings('owner', [slot({ from: null, to: null }), slot({ minutes: 0 })], empty.store)
  expect(empty.data.size).toBe(0)
})
