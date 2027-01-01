// Pure unit test: npx playwright test tests/e2e/smart-day.spec.ts
// A text waits in Smart Log while the day changes. All names are invented.
import { expect, test } from '@playwright/test'
import { whichDay, type Moment } from '../../src/smartDay'
import type { Route } from '../../src/smartLog'
import { createSmartStore } from '../../src/smartStore'
import { niceDate } from '../../src/niceDates'
import { yearless } from './sentences'

const route = (taskId: number, customerName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName: 'Website revamp', customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme Labs', 'Design sync'), route(102, 'Orchid Bank', 'Triage'), route(103, 'גלים', 'פיתוח')]
const on = (today: string, day = today): Moment => ({ today, day })
const SUN = on('2026-12-27'), MON = on('2026-12-28')
const asked = (text: string, then = SUN, now = MON) => { const day = whichDay(text, then, now, routes); return day ? yearless(day.question) : undefined }

test('a text is asked about only when it means another day now than when it was written', () => {
  for (const text of ['Acme 16-17, call with Ron', 'today Acme 9-10', 'גלים 9-10', 'Acme 3 hours', 'Acme 9-12, Orchid 13-15', 'vacation',
    // A date in the note, or on another line, is not the day of this report.
    'Acme 9-10, note: call from 24.12', 'גלים 9-10 הערה: שיחה מיום 24.12', '24.12 Acme 9-10\nOrchid 10-11'])
    expect(asked(text), text).toBe('Is this for Sun 27 Dec or Mon 28 Dec?')
  for (const text of ['yesterday Acme 9-11, prepared slides', 'אתמול גלים 9-11 הכנת מצגת', 'vacation yesterday'])
    expect(asked(text), text).toBe('Is this for Sat 26 Dec or Sun 27 Dec?')
  for (const text of ['24.12 Acme 9-10', '2026-12-24 Acme 9-10', 'Acme 9-10 on 24 December', 'Sunday Acme 9-10', 'ביום ראשון גלים 9-10', 'last week Acme 9-17'])
    expect(asked(text), text).toBeUndefined()
})

test('the days of the question are those that differ', () => {
  expect(asked('Acme 9-10', on('2026-12-27', '2026-12-24'))).toBe('Is this for Thu 24 Dec or Mon 28 Dec?')
  expect(asked('Acme 9-10', on('2026-12-27', '2026-12-24'), on('2026-12-28', '2026-12-24'))).toBeUndefined()
  expect(asked('Acme 9-10', on('2027-01-31'), on('2027-02-01'))).toMatch(/^Is this for Sun 31 Jan( 2027)? or Mon 1 Feb( 2027)?\?$/)
  expect(asked('this week Acme 9-17', on('2026-12-24'), SUN)).toBe('Is this for 20–24 Dec or 27–31 Dec?')
  // One run is a part of the other: only the whole runs tell them apart.
  for (const text of ['from 24.12 until today Acme 9-17', 'since Dec 24 Acme 9-17', 'גלים 9-17 מ-24.12'])
    expect(asked(text), text).toBe('Is this for 24–27 Dec or 24–28 Dec?')
  expect(asked('Acme 2 hours every 2 days from 22.12')).toBe('Is this for 22–26 Dec or 22–28 Dec?')
  for (const text of ['Acme 2 hours every 2 days from 21.12', 'Acme 9-17 from 20.12 to 24.12']) expect(asked(text), text).toBeUndefined()
  expect(whichDay('Acme 9-10', SUN, MON, routes)?.choices).toEqual([{ label: niceDate('2026-12-27'), answer: 'then' }, { label: niceDate('2026-12-28'), answer: 'now' }])
})

test('the days are read as Smart Log reads them: an end without a first day, days of a month, a numbered list', () => {
  for (const text of ['Acme 9-17 until the end of the month', 'גלים 9-17 עד סוף החודש']) expect(asked(text), text).toBe('Is this for 27–31 Dec or 28–31 Dec?')
  for (const text of ['גלים 9-17 1-3 לחודש', 'גלים 9-17 ב-20 וב-22', '6.12, 10.12, 13.12 גלים 9-17', '1. 24.12 Acme 9-10\n2. 24.12 Orchid 10-11']) expect(asked(text), text).toBeUndefined()
})

test('the same text stays the text of its day, a changed one does not', () => {
  const real = Date.now, store = createSmartStore(), later = (minutes: number) => { const at = real() + minutes * 60_000; Date.now = () => at }
  try {
    store.clear({ sentence: 'Acme 16-17, call with Ron' })
    expect(store.get().written).toBeNull()
    later(14 * 60)
    store.leave(SUN)
    expect(store.get().written).toMatchObject(SUN)
    // Another night: it is still the text of the first day. Back from a list, or handed to the editor: the same text.
    store.leave(MON)
    store.clear({ sentence: 'Acme 16-17, call with Ron' })
    store.clear({ sentence: 'Acme 16-17, call with Ron', used: true })
    expect(store.get().written).toMatchObject(SUN)
    // Changed in the morning, also by one letter: it is about the new day.
    store.clear({ sentence: 'Acme 16-17, call with Ron.' })
    expect(store.get().written).toBeNull()

    // Midnight passes while a sentence is being written. It is asked about, until it is replaced or an hour has passed.
    store.leave(MON)
    later(14 * 60 + 2)
    store.clear({ sentence: 'Acme 16-17, call with Ron. Notes' })
    expect(store.get().written).toMatchObject(MON)
    store.set({ written: { ...store.get().written!, sure: true } })
    store.clear({ sentence: 'Acme 16-17, call with Dana. Notes' })
    expect(store.get().written).toMatchObject({ ...MON, sure: false })
    const text = store.get()
    store.clear({ sentence: 'Orchid 9-10' })
    expect(store.get().written).toBeNull()
    store.set(text)
    later(16 * 60)
    store.clear({ sentence: 'Acme 16-17, call with Dana. Notes 2' })
    expect(store.get().written).toBeNull()
    // Emptied and written again within the minute.
    store.leave(MON)
    store.clear({ sentence: '' })
    store.clear({ sentence: 'A' })
    expect(store.get().written).toBeNull()
  } finally { Date.now = real }
})

test('a click in the calendar says what a waiting text is for, and a question keeps its own day', () => {
  const store = createSmartStore()
  store.pick('2026-12-24')
  expect(store.get().written).toBeNull()
  store.leave(SUN)
  expect(store.get().written).toBeNull() // nothing waits
  store.clear({ sentence: 'yesterday Acme 9-10' })
  store.leave(SUN)
  store.set({ ask: { mode: 'day', base: '', question: 'Is this for Sat 26 Dec or Sun 27 Dec?' } })
  store.pick('2026-12-23')
  // "Yesterday" is still open: the click changed only what no date means.
  expect(store.get()).toMatchObject({ ask: null, written: { today: '2026-12-27', day: '2026-12-23' } })
  store.clear({ sentence: 'Acme 9-10' })
  store.set({ day: '2026-12-22', ask: { mode: 'plan', base: 'Acme 9-10', question: 'Which task do you mean?' } })
  store.set({ written: null })
  store.leave(SUN)
  expect(store.get().written).toMatchObject({ today: '2026-12-27', day: '2026-12-22' })
})
