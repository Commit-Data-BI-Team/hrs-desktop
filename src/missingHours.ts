import { workDays, type WorkDay } from './commitments'

// What is missing in a month, decided in one place: the counters and Fill on the Log screen, "days missing" in
// My month and the red squares in Team. Pure: minutes over YYYY-MM-DD strings, and the caller supplies "today".
export type MissingDay = { date: string; target: number; minutes: number; missing: number }
export type MissingHours = {
  /** Finished workdays without any report. */
  empty: MissingDay[]
  /** Finished workdays reported below the HRS minimum. */
  short: MissingDay[]
  /** All minutes missing in both. */
  minutes: number
}

/** The workdays of a month that are over, with the minutes HRS expects. Today is still open, so it is never missing. */
export function dueDays(month: string, today: string, days: WorkDay[], holidays: string[]) {
  return workDays(month, days, holidays).filter(day => day.date < today)
}

/** `logged` maps a date to its reported minutes. A date that is present has a report, even a zero-minute one. */
export function missingHours(
  month: string,
  today: string,
  days: WorkDay[],
  holidays: string[],
  logged: ReadonlyMap<string, number>
): MissingHours {
  const out: MissingHours = { empty: [], short: [], minutes: 0 }
  for (const { date, minutes: target } of dueDays(month, today, days, holidays)) {
    const minutes = logged.get(date)
    const missing = target - (minutes ?? 0)
    if (minutes !== undefined && missing <= 0) continue
    ;(minutes === undefined ? out.empty : out.short).push({ date, target, minutes: minutes ?? 0, missing })
    out.minutes += missing
  }
  return out
}
