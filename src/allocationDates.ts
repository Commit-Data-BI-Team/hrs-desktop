import { weekday } from './commitments'

// The dates of an allocation in words. Days are YYYY-MM-DD, and the caller supplies "today".

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const yearOf = (day: string) => day.slice(0, 4)
const short = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''}`
const full = (day: string) => `${short(day)} ${yearOf(day)}`

/** Wed 23 Dec, and Fri 1 Jan 2027 when that is another year. */
export const dayWords = (day: string, today: string) =>
  `${WEEKDAYS[weekday(day)] ?? ''} ${yearOf(day) === yearOf(today) ? short(day) : full(day)}`

/** since 1 Nov · from 1 Jan 2027 · 13–31 Dec · 13 Nov – 31 Dec · 13 Nov 2026 – 31 Jan 2027 */
export function rangeWords(start: string, end: string | null, today: string) {
  if (end === null) return `${start > today ? 'from' : 'since'} ${yearOf(start) === yearOf(today) ? short(start) : full(start)}`
  const year = yearOf(end) === yearOf(today) ? '' : ` ${yearOf(end)}`
  if (start === end) return `${short(end)}${year}`
  if (yearOf(start) !== yearOf(end)) return `${full(start)} – ${full(end)}`
  if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8, 10))}–${short(end)}${year}`
  return `${short(start)} – ${short(end)}${year}`
}
