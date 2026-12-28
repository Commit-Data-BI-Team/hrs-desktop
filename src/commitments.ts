import { getSharedProjectKey } from './sharedProjects'

// Dated project commitments (public.employee_commitments) and the monthly goals
// derived from them. Pure calculations: no React, no clock and no time zones.
// Every date is an inclusive YYYY-MM-DD string compared as text, a month is
// YYYY-MM, and "today" is supplied by the caller (the Israel local day).

export type Commitment = {
  id: string
  profileId: string
  customer: string
  project: string
  percent: number
  start: string
  end: string | null
}
export type CommitmentScope = { profileId: string; url: string; session: string }
export type CommitmentInput = Omit<Commitment, 'id'>
/** employeeId is the HRS employee number of the account. Only with it can an account be matched with a person for certain. */
export type CommitmentCatalog = { rows: Commitment[]; people: { id: string; name: string; employeeId?: string }[] }
export type CommitmentChange =
  | { kind: 'add'; value: CommitmentInput }
  | { kind: 'end'; id: string; end: string }
  | { kind: 'replace'; id: string; start: string; percent: number }
  | { kind: 'cancel'; id: string }

/** One HRS calendar day. minWorkLog is in hours, exactly as HRS reports it. */
export type WorkDay = { date: string; minWorkLog?: number; isHoliday?: boolean }
export type OwnTime = { date: string; customer: string; project: string; minutes: number }
/** One project's goal for a month. All time values are minutes. */
export type Goal = {
  key: string
  customer: string
  project: string
  percent: number
  target: number
  expected: number
  actual: number
  future: number
  daysLeft: number
  status: 'On track' | 'Ahead' | 'Behind' | 'Starts later' | 'Complete'
}

type Span = { id: string; customer: string; project: string; percent: number; start: string; end: string }

const FULL_DAY = 9 * 60
const OPEN = '9999-12-31'
const day = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '')
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** UTC weekday of a YYYY-MM-DD string, 0 Sunday to 6 Saturday; NaN when it is not a real date. */
export function weekday(date: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return NaN
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return at.toISOString().slice(0, 10) === date ? at.getUTCDay() : NaN
}

function monthDates(month: string) {
  const dates: string[] = []
  for (let n = 1; n <= 31; n++) {
    const date = `${month}-${String(n).padStart(2, '0')}`
    if (!Number.isNaN(weekday(date))) dates.push(date)
  }
  return dates
}

/**
 * Eligible working days of a month with their full-time target in minutes:
 * Sunday to Thursday, minus HRS holidays and the given no-work (yom tov) dates.
 * A non-negative HRS minimum overrides the nine-hour fallback, and a zero
 * minimum is a legitimate day off, so that day is not listed.
 */
export function workDays(month: string, days: WorkDay[], holidays: string[]) {
  const calendar = new Map(days.map(d => [day(d.date), d]))
  const closed = new Set(holidays.map(date => day(date)))
  const out: { date: string; minutes: number }[] = []
  for (const date of monthDates(month)) {
    const info = calendar.get(date)
    if (weekday(date) > 4 || closed.has(date) || info?.isHoliday) continue
    const hours = info?.minWorkLog
    const minutes =
      typeof hours === 'number' && Number.isFinite(hours) && hours >= 0
        ? Math.round(hours * 60)
        : FULL_DAY
    if (minutes > 0) out.push({ date, minutes })
  }
  return out
}

/**
 * One goal per committed project for the month, for a single profile.
 *
 * - target: the share of every eligible working day the commitment covers, at
 *   the percentage in force that day, summed and rounded once.
 * - expected: the same share through today.
 * - actual / future: own time reported through today / dated after today, on
 *   covered dates of the month, weekends included. future is real reports
 *   only, never the unreported rest of the target.
 * - daysLeft: the remaining target in full working days (the month's average
 *   working day, nine hours when the month has none).
 * - percent: the rate in force today, else the most recent one, else the first
 *   upcoming one.
 * - Pace tolerance is 5% of the month target (about one committed day), at
 *   least an hour, and today's unfinished share never counts as behind.
 * - Once the committed part of the month has ended there is no tolerance:
 *   Complete only when the target was met, otherwise Behind.
 *
 * Overlapping rows for one project never count a day twice: the row with the
 * latest start decides that day. Percentages are not capped across projects.
 */
export function monthGoals(
  month: string,
  today: string,
  commitments: Commitment[],
  days: WorkDay[],
  holidays: string[],
  rows: OwnTime[]
): Goal[] {
  const dates = monthDates(month)
  if (!dates.length) return []
  const first = dates[0]
  const last = dates[dates.length - 1]
  const now = day(today)
  const work = workDays(month, days, holidays)
  const fullDay = work.length ? work.reduce((sum, d) => sum + d.minutes, 0) / work.length : FULL_DAY

  const projects = new Map<string, { spans: Span[]; time: [string, number][] }>()
  for (const c of commitments) {
    const start = day(c.start)
    const end = c.end == null ? OPEN : day(c.end)
    const percent = Number(c.percent)
    if (Number.isNaN(weekday(start)) || Number.isNaN(weekday(end)) || end < start) continue
    if (start > last || end < first || !Number.isFinite(percent) || percent < 0) continue
    const customer = text(c.customer) || 'No customer'
    const project = text(c.project) || customer
    const key = getSharedProjectKey(customer, project)
    const entry = projects.get(key) ?? { spans: [], time: [] }
    entry.spans.push({ id: String(c.id), customer, project, percent, start, end })
    projects.set(key, entry)
  }
  for (const row of rows) {
    const date = day(row.date)
    const minutes = Number(row.minutes)
    if (date < first || date > last || !Number.isFinite(minutes) || minutes <= 0) continue
    projects.get(getSharedProjectKey(text(row.customer), text(row.project)))?.time.push([date, minutes])
  }

  const goals: Goal[] = []
  for (const [key, { spans, time }] of projects) {
    spans.sort((a, b) => order(a.start, b.start) || order(a.id, b.id))
    const cover = (date: string) => {
      for (let i = spans.length - 1; i >= 0; i--) {
        if (spans[i].start <= date && date <= spans[i].end) return spans[i]
      }
      return null
    }
    // Whole minutes x whole centi-percent: exact sums, rounded once at the end.
    let whole = 0
    let due = 0
    let settled = 0
    for (const d of work) {
      const span = cover(d.date)
      if (!span) continue
      const share = d.minutes * Math.round(span.percent * 100)
      whole += share
      if (d.date <= now) due += share
      if (d.date < now) settled += share
    }
    const target = Math.round(whole / 10000)
    const expected = Math.round(due / 10000)
    let logged = 0
    let booked = 0
    for (const [date, minutes] of time) {
      if (!cover(date)) continue
      if (date > now) booked += minutes
      else logged += minutes
    }
    const actual = Math.round(logged)
    const future = Math.round(booked)
    const slack = Math.max(60, Math.round(target * 0.05))
    const opens = spans[0].start > first ? spans[0].start : first
    const ends = spans.reduce((max, s) => (s.end > max ? s.end : max), '')
    const closes = ends < last ? ends : last
    const at = now < last ? now : last
    const current = cover(at) ?? [...spans].reverse().find(s => s.start <= at) ?? spans[0]

    let status: Goal['status'] = 'On track'
    if (now < opens) status = 'Starts later'
    else if (target > 0 && actual >= target) status = 'Complete'
    else if (now > closes) status = actual >= target ? 'Complete' : 'Behind'
    else if (actual < Math.round(settled / 10000) - slack) status = 'Behind'
    else if (actual > expected + slack) status = 'Ahead'

    goals.push({
      key,
      customer: current.customer,
      project: current.project,
      percent: current.percent,
      target,
      expected,
      actual,
      future,
      daysLeft: Math.round((Math.max(0, target - actual) / fullDay) * 10) / 10,
      status
    })
  }
  return goals.sort(
    (a, b) => a.customer.localeCompare(b.customer) || a.project.localeCompare(b.project)
  )
}
