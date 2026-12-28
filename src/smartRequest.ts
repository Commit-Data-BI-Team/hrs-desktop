import type { Guess } from './ai/contract'
import type { MissingHours } from './missingHours'
import { customerRoutes, type Route } from './smartLog'
import type { ExactEdit } from './reportEditDraft'
import { DEFAULT_WORK_NOTE, plainText } from './smartNote'
import type { PlanRow } from './smartPlan'
import { CLOSE, OPEN, STEP, type SmartDay } from './smartSlots'
import type { VMeeting } from './smartV2Types'

// The lists that one click on the Log screen opens for review: the missing hours of a month, or its unreported
// meetings. Pure: nothing is read or saved here, and a task is filled in only when the app already knows it.

/**
 * meeting = the calendar event behind a row; it is marked as reported once the row is saved.
 * suggested = the app drew these times by itself, so the same task, length and note on that day is a repeat.
 * guessed = what an engine added to the words of the person.
 * moved = the report that HRS has on another day. This row takes its place, so it is removed there once the row is saved.
 */
export type ListRow = PlanRow & { meeting?: string; suggested?: boolean; guessed?: Guess[]; moved?: { date: string; was: ExactEdit['was'] } }

export const LIST_MAX = 124

const mins = (clock: unknown) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(clock ?? ''))
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`

/**
 * Where the missing minutes of a day go: from nine o'clock on, after the reports that are already there, else before
 * them. They begin or end on a quarter of an hour, unless only the exact place lies before six.
 * null when they fit nowhere in one piece or the reported times are not verified. Rows without a clock take no slot.
 */
export function freeSlot(day: SmartDay | undefined, minutes: number): { from: string; to: string } | null {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1439) return null
  const busy: [number, number][] = []
  if (day && typeof day === 'object' && Array.isArray(day.occupied)) {
    for (const { from, to } of day.occupied) {
      if (from === '' && to === '') continue
      const a = mins(from), b = mins(to)
      if (!(a < b)) return null
      busy.push([a, b])
    }
  } else if (day !== 'free') return null
  const fits = (start: number) => start >= 0 && start + minutes < 1440 && busy.every(([a, b]) => start >= b || start + minutes <= a)
  const even = (start: number, round: (n: number) => number) => start % STEP && (start + minutes) % STEP ? round(start / STEP) * STEP : start
  const later = [OPEN, ...busy.map(([, b]) => b).filter(b => b > OPEN)].sort((a, b) => a - b), behind = [...later.map(start => even(start, Math.ceil)), ...later]
  const early = busy.map(([a]) => a - minutes).filter(start => start < OPEN).sort((a, b) => b - a)
  const start = [...behind.filter(start => start + minutes <= CLOSE), ...behind, ...early.map(start => even(start, Math.floor)), ...early].find(fits)
  return start === undefined ? null : { from: hhmm(start), to: hhmm(start + minutes) }
}

/** One row per missing day with exactly its missing minutes. The times follow once the day itself was checked. */
export function fillRows(found: MissingHours): ListRow[] {
  return [...found.empty, ...found.short]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(gap => ({
      date: gap.date, from: '', to: '', comment: DEFAULT_WORK_NOTE, routeId: '', defaultHours: false, durationMinutes: gap.missing
    }))
}

const same = (a: string, b: string) => a.normalize('NFKC').trim().toLowerCase() === b.normalize('NFKC').trim().toLowerCase()

/**
 * The meetings of a month that are over and not reported, one row each with the subject as comment. A meeting the user
 * mapped to a customer gets that customer's only task; several tasks stay a choice. A customer that is merely named in
 * the subject is offered, never filled in. `routes` come most used first.
 */
export function meetingRows(month: string, now: { today: string; time: string }, meetings: VMeeting[], routes: Route[]): ListRow[] {
  const over = (m: VMeeting) => m.date < now.today || (m.date === now.today && m.to <= now.time)
  const customers = Array.from(new Set(routes.map(r => r.customerName)))
  return meetings
    .filter(m => !m.logged && m.date.startsWith(month + '-') && mins(m.from) < mins(m.to) && over(m))
    .sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    .map(m => {
      const subject = plainText(m.subject).replace(/\[HRS-PM:[^\]]*\]?/gi, ' ').replace(/\s+/g, ' ').trim()
      const row: ListRow = {
        date: m.date, from: m.from, to: m.to, comment: subject.length > 2 ? subject : subject ? `Meeting ${subject}` : DEFAULT_WORK_NOTE,
        routeId: '', defaultHours: false, ...(m.key ? { meeting: m.key } : {})
      }
      const mapped = m.customer ? customers.find(name => same(name, m.customer ?? '')) : undefined
      // The customer in the subject wins over the one an attendee was mapped to.
      const named = Array.from(new Set(customerRoutes(subject, routes).map(r => r.customerName)))
      const owner = named.length ? (named.length === 1 ? named[0] : undefined) : mapped
      if (!owner) return row
      const own = routes.filter(r => r.customerName === owner).map(r => r.id)
      return { ...row, customerName: owner, candidateIds: own, routeId: owner === mapped && own.length === 1 ? own[0] : '' }
    })
}
