import type { InsightMonth } from './personalInsights'

// Loads the months of My month for one reporter. No React, so the rules can be tested on their own: the visible month
// comes first, two requests at most are open at a time, and a month that is loaded or on its way is asked for again
// only when it is old or something about it changed. What is known stays until then, also when that fails. A loader
// that was stopped delivers nothing any more.

export type MonthEntry = (
  /** `failed`: the last try did not work, so this is from before it. */
  | { state: 'ready'; data: InsightMonth; failed?: boolean }
  | { state: 'error' }
) & {
  /** Fingerprint the tray had for the visible month when this one was asked for. */
  seen: string | null
  /** What `made` said when this one was asked for, null when it has to be read again. */
  made: string | null
  at: number
}
export type MonthEntries = Readonly<Record<string, MonthEntry>>
/** The open requests of the app. It outlives a restart of the loader, so a restart never doubles them. */
export type Lane = { busy: number; pump: () => void }
/** Fingerprint of what a month is made from besides its reports in HRS, null while that is still loading. */
export type Made = (month: string) => string | null
export type MonthLoader = {
  /**
   * The months to have, the visible one first, and the tray's fingerprint of that one (null while it is loading).
   * While nobody looks at them (`open` is false) one request at a time is enough.
   */
  want: (months: string[], token: string | null, made?: Made, open?: boolean) => void
  /** Nothing more is asked for until the next want(). */
  pause: () => void
  /** Asks again for every month that failed, or has no holidays or not all customers. */
  retry: () => void
  /** Somebody opened the screen or came back to it: what failed or is old has to be read again. */
  renew: () => void
  /** A report of this month was saved, changed or deleted. */
  changed: (month: string) => void
  stop: () => void
}

const MAX_PARALLEL = 2
const MAX_AGE_MS = 5 * 60_000
/** So many months are kept beside those on screen, the latest ones: somebody can go back for years. */
const KEPT = 12
const LOAD_ATTEMPTS = 2
const RETRY_DELAY_MS = 800
const LOAD_TIMEOUT_MS = 45_000

export function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    task.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

// Anything that is not the requested month in the agreed shape is a failed load, never an empty month.
export function cleanMonth(value: unknown, month: string): InsightMonth | null {
  const data = value as Partial<InsightMonth> | null
  if (!data || typeof data !== 'object' || data.month !== month || !Array.isArray(data.rows)) return null
  return {
    month,
    days: Array.isArray(data.days) ? data.days : [],
    holidays: Array.isArray(data.holidays) ? data.holidays : [],
    holidaysKnown: data.holidaysKnown !== false && Array.isArray(data.holidays),
    ...(data.namesKnown === false ? { namesKnown: false } : {}),
    rows: data.rows.filter(row => row && typeof row.date === 'string' && row.date.startsWith(`${month}-`) && Number.isFinite(row.minutes) && row.minutes > 0),
    calendar: data.calendar === true,
    reported: Array.isArray(data.reported) ? data.reported : undefined,
    token: typeof data.token === 'string' ? data.token : undefined
  }
}

// Never rejects. One automatic retry; a sustained failure becomes the unavailable state with a manual retry.
async function fetchMonth(load: (month: string) => Promise<unknown>, month: string, isLive: () => boolean): Promise<{ state: 'ready'; data: InsightMonth } | { state: 'error' }> {
  for (let attempt = 0; attempt < LOAD_ATTEMPTS && isLive(); attempt += 1) {
    if (attempt) await new Promise<void>(resolve => setTimeout(resolve, RETRY_DELAY_MS))
    if (!isLive()) break
    try {
      const data = cleanMonth(await withTimeout(load(month), LOAD_TIMEOUT_MS), month)
      if (data) return { state: 'ready', data }
    } catch {
      // Retried by the loop.
    }
  }
  return { state: 'error' }
}

/** Nothing about this month has changed since it was read, and that is not long ago. */
export const isFresh = (entry: MonthEntry, made: string | null, token: string | null) =>
  entry.state === 'ready' && !entry.failed && entry.data.holidaysKnown && entry.data.namesKnown !== false && made !== null && entry.made === made &&
  (token === null || entry.data.token === token) && Date.now() - entry.at < MAX_AGE_MS

export function createMonthLoader(
  load: (month: string) => Promise<unknown>,
  onChange: (entries: MonthEntries) => void,
  lane: Lane,
  known: MonthEntries = {}
): MonthLoader {
  let live = true
  const entries = new Map(Object.entries(known))
  let wanted: string[] = []
  let token: string | null = null
  let made: Made = () => ''
  let open = true
  /** `old`: a report was changed after the month was asked for, so the answer may be from before. */
  const flying = new Map<string, { old: boolean }>()

  const show = () => {
    if (live) onChange(Object.fromEntries(entries))
  }
  const outdated = (month: string, was: string | null) => {
    const now = made(month)
    return now !== null && now !== was
  }
  // The tray keeps the visible month up to date, so another fingerprint than the loaded one means that it was
  // edited, and the old numbers stay until the new ones are here. A month that failed gets one more try with every
  // new fingerprint. `seen` ends it when the two sources can never agree.
  const settled = (month: string) => {
    const entry = entries.get(month)
    if (!entry || outdated(month, entry.made)) return false
    if (token === null || entry.seen === token) return true
    return entry.state === 'ready' && !entry.failed && (month !== wanted[0] || entry.data.token === undefined || entry.data.token === token)
  }
  const pump = () => {
    while (live && lane.busy < (open ? MAX_PARALLEL : 1)) {
      const month = wanted.find(item => !flying.has(item) && !settled(item))
      if (!month) return
      const from = { seen: token, made: made(month) }
      const trip = { old: false }
      flying.set(month, trip)
      lane.busy += 1
      void fetchMonth(load, month, () => live).then(result => {
        lane.busy -= 1
        flying.delete(month)
        // An answer from before the report was saved is not shown. The month is asked for once more.
        if (!trip.old) {
          const before = entries.get(month)
          const next = result.state === 'error' && before?.state === 'ready' ? { ...before, failed: true } : result
          entries.set(month, { ...next, ...from, at: Date.now() })
          show()
        }
        lane.pump()
      })
    }
  }
  /**
   * These have to be read again. A month that has numbers keeps them until then, one without is loading again.
   * `asked`: by somebody who saw that they failed, so it is not said any more.
   */
  const again = (which: (entry: MonthEntry, month: string) => unknown, asked = false) => {
    const those = [...entries].filter(([month, entry]) => which(entry, month))
    for (const [month, entry] of those) {
      if (entry.state === 'error') entries.delete(month)
      else entries.set(month, { ...entry, made: null, failed: entry.failed && !asked })
    }
    if (those.length) show()
  }
  /** Without anything, with numbers from before the last try, or without its holidays or some of its customers. */
  const incomplete = (entry: MonthEntry) => entry.state === 'error' || entry.failed || entry.data.holidaysKnown === false || entry.data.namesKnown === false
  return {
    want(months, nextToken, nextMade = made, nextOpen = true) {
      if (!live) return
      wanted = months
      token = nextToken
      made = nextMade
      open = nextOpen
      for (const month of [...entries.keys()].filter(item => !months.includes(item)).sort().slice(0, -KEPT)) entries.delete(month)
      lane.pump = pump
      pump()
    },
    pause() {
      wanted = []
    },
    retry() {
      again(incomplete, true)
      pump()
    },
    renew() {
      again(entry => incomplete(entry) || Date.now() - entry.at >= MAX_AGE_MS)
      if (open) pump()
    },
    changed(month) {
      const trip = flying.get(month)
      if (trip) trip.old = true
      again((_entry, item) => item === month)
    },
    stop() {
      live = false
    }
  }
}
