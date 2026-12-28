import type { MissingHours } from './missingHours'
import type { PlanRow } from './smartPlan'
import type { Route } from './smartLog'

/** One calendar day as verified by the app. Whole minutes; target is 0 on a day off, weekend or company holiday. */
export type VDay = { date: string; target: number; logged: number; holiday: boolean; entries: PlanRow[] }

/** A report as its month lists it: at = its place in the day, taskId = its HRS task, name = the words for a task that the app does not offer any more. */
export type VReport = PlanRow & { at: number; taskId: number; name?: string }
/** A day to read and to talk about, never to decide what may be saved. A report whose times HRS did not say has only its length. */
export type VMonthDay = { date: string; target: number; holiday: boolean; reports: VReport[] }

/** customer = the client this meeting is mapped to in the app. key names the calendar event, so a saved row can mark it reported. */
export type VMeeting = { date: string; from: string; to: string; subject: string; customer?: string; logged: boolean; key?: string }

export type VContext = {
  today: string
  selected: string
  routes: Route[]
  days: (dates: string[]) => Promise<Record<string, VDay>>
  meetings: VMeeting[]
  history: PlanRow[]
  /** Changes together with `history`, so that a ranking made from it can be cached. */
  own?: unknown
  /** Reported minutes and HRS minimum of a day of the month on screen, without a new read. null = not loaded. */
  reported?: (date: string) => { minutes: number; target: number } | null
  /** The meetings the Log screen counts as "to report" in a month (YYYY-MM), in the same order. */
  toReport?: (month: string) => VMeeting[]
  /** A fresh read of one whole month: exactly what missingHours() finds in it. */
  missing?: (month: string) => Promise<MissingHours>
  /** A fresh read of one whole month to talk about. HRS is asked for the exact times of `near` only: that is a question for every single day. */
  month?: (month: string, near: string[]) => Promise<VMonthDay[]>
  /** Tests only: a fixed source for suggested start times. */
  random?: () => number
}

/** Either reviewable draft rows, or a clarifying question whose chosen answer is appended to the request. */
export type VResult =
  | { rows: PlanRow[]; message?: string }
  | { question: string; choices?: { label: string; answer: string }[] }
