import type { Guess } from './ai/contract'
import type { MissingHours } from './missingHours'
import { customerRoutes, type Route } from './smartLog'
import type { ExactEdit } from './reportEditDraft'
import { DEFAULT_WORK_NOTE, plainText } from './smartNote'
import type { PlanRow } from './smartPlan'
import { CLOSE, OPEN, overOthers, STEP, type SmartDay, type Span } from './smartSlots'
import type { VMeeting } from './smartV2Types'

// The lists that one click on the Log screen opens for review: the missing hours of a month, or its unreported
// meetings. Pure: nothing is read or saved here, and a task is filled in only when the app already knows it.

/**
 * meeting = the calendar event behind a row; it is marked as reported once the row is saved.
 * suggested = the app or an engine chose these times, so the same task, length and note on that day is a repeat.
 * loose = nobody named the hours of this report. On a day without a free place they may lie over another one of the same task.
 * fixed = somebody typed other hours into such a row. They stay where they are.
 * more = the words ask for one more, so it is no repeat.
 * guessed = what an engine added to the words of the person.
 * moved = the report that HRS has on another day. This row takes its place, so it is removed there once the row is saved.
 */
export type ListRow = PlanRow & { meeting?: string; suggested?: boolean; loose?: boolean; fixed?: boolean; more?: boolean; guessed?: Guess[]; moved?: { date: string; was: ExactEdit['was'] } }
const HE_COUNT = String.raw`(?:\d+(?:[.,:]\d+)?|שתי|שלוש|ארבע|חמש|שש|שבע|שמונה)\s+`, EN_COUNT = String.raw`(?:\d+(?:[.,:]\d+)?|an?|half(?:\s+an?)?|one|two|three|four|five|six|seven|eight)\s+`, SPAN = String.raw`(?:h(?:ou)?rs?|h|min(?:ute)?s?|reports?)\b`
const ONE_MORE = new RegExp(String.raw`(?<!\p{L})ו?עוד\s+(?:${HE_COUNT}(?:שעות|דקות|דיווחים)|(?:(?:חצי|רבע)\s+)?שעה|שעתיים|דיווח|פעם)(?!\p{L})|(?<!\p{L})(?:${HE_COUNT}(?:שעות|דקות)|שעה|שעתיים)\s+נוספ(?:ת|ות)(?!\p{L})|(?<!\p{L})דיווח\s+נוסף(?!\p{L})|` +
  String.raw`\b${EN_COUNT}(?:more|extra|additional)\s+${SPAN}|\b(?:h(?:ou)?rs?|h|minutes?|mins?)\s+(?:more|extra)\b|\banother\s+(?:${EN_COUNT})?${SPAN}`, 'giu')
/** "3 more hours of Acme", "עוד שעתיים": a second report on purpose, also when it is the same as one that HRS has. "Checked the dashboard once more" stands in its comment. */
export const oneMore = (said: string, comment: string) => [...said.matchAll(ONE_MORE)].some(([words]) => !comment.toLowerCase().includes(words.toLowerCase()))

export const LIST_MAX = 124

const mins = (clock: unknown) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(clock ?? ''))
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`

/**
 * Where the missing minutes of a day go: from nine o'clock on, after the reports that are already there. They begin or end
 * on a quarter of an hour, unless only the exact place is free. When the day has no free place that is long enough, they lie
 * over other reports, and never behind them after six. task: the HRS task of the row, which is left alone if possible.
 * null when the reported times are not verified. Rows without a clock take no slot.
 */
export function freeSlot(day: SmartDay | undefined, minutes: number, task?: number): { from: string; to: string } | null {
  if (!Number.isInteger(minutes) || minutes < 1) return null
  const busy: Span[] = []
  if (day && typeof day === 'object' && Array.isArray(day.occupied)) {
    for (const { from, to, taskId } of day.occupied) {
      if (from === '' && to === '') continue
      const a = mins(from), b = mins(to)
      if (!(a < b)) return null
      busy.push([a, b, taskId])
    }
  } else if (day !== 'free') return null
  const fits = (start: number) => start + minutes <= CLOSE && busy.every(([a, b]) => start >= b || start + minutes <= a)
  const even = (start: number) => start % STEP && (start + minutes) % STEP ? Math.ceil(start / STEP) * STEP : start
  const later = [OPEN, ...busy.map(([, b]) => b).filter(b => b > OPEN)].sort((a, b) => a - b)
  const start = [...later.map(even), ...later].find(fits) ?? overOthers(minutes, busy, task)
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
