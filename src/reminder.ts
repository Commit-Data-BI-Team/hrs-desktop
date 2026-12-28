import dayjs from 'dayjs'

// When the reminder about missing hours is due, and what it says. Pure, so every day and hour can be tested.

export type ReminderKind = 'idle' | 'midday' | 'end'

export type ReminderFacts = {
  now: Date
  /** The hours from which each of them may come, and how many minutes nobody used the window before the first one. */
  start: number
  midday: number
  end: number
  idleAfter: number
  /** Minutes since somebody used the window. */
  idle: number
  /** The days off of every week, 0 is Sunday. */
  weekend: number[]
  /** The stored holidays of this month: undefined until they were read, null when that failed. */
  holidays: { date: string; yomTov: boolean }[] | null | undefined
  /** The day on which each of them came last, YYYY-MM-DD. */
  last: Record<ReminderKind, string | null>
  /** Nobody is signed in to HRS, so nobody can say how many hours are missing. */
  signedOut: boolean
}

/** The reminder that is due now, or null. Whether hours are missing is asked afterwards. */
export function dueReminder({ now, start, midday, end, idleAfter, idle, weekend, holidays, last, signedOut }: ReminderFacts): ReminderKind | null {
  const today = dayjs(now).format('YYYY-MM-DD'), hour = now.getHours()
  if (hour < start || weekend.includes(now.getDay())) return null
  // HRS does not know every holiday of the list. Until the list has answered, the reminder waits.
  if (holidays === undefined || holidays?.some(holiday => holiday.yomTov && holiday.date === today)) return null
  const kind = hour >= end ? 'end' : hour >= midday ? 'midday' : 'idle'
  // HRS ends the sign-in every night. That alone is no reason to call somebody in the morning.
  if (kind === 'idle' && (signedOut || idle < idleAfter)) return null
  return last[kind] === today ? null : kind
}

const TITLES: Record<ReminderKind, string> = { idle: 'Idle reminder', midday: 'Mid-day reminder', end: 'End of day reminder' }

/** `missing`: how much of the day is not reported yet, or null while nobody is signed in to HRS. */
export const reminderWords = (kind: ReminderKind, missing: string | null) => missing === null
  ? { title: 'Sign in to HRS', body: 'You are signed out, so your hours of today cannot be checked.' }
  : { title: TITLES[kind], body: `Missing ${missing} today.` }
