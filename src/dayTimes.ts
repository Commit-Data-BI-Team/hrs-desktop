import { withTimes, type DayRow } from './dayIntegrity'

// HRS sends a month without times, only its answer for a single day has them. A meeting that was reported in other words
// is known by its times alone, so the days on which a meeting looks open are asked for theirs: two at a time, and each
// once as long as the month shows the same reports for it. What such an answer contains never leads to another question.

/** rows: the day with its times. failed: when HRS did not answer. Then the rows are the last ones that are known. */
export type KnownDay<T> = { session: string; look: string; rows: T[]; failed?: number }
export type AskedDay<T> = { date: string; look: string; rows: T[] }

const TOGETHER = 2
const PAUSE = 5 * 60_000

/** What the month shows of a day. In which order says nothing. */
export const dayLook = (rows: DayRow[]) =>
  JSON.stringify(rows.map(row => JSON.stringify([row.taskId, row.hours_HHMM, row.comment ?? '', row.from ?? '', row.to ?? ''])).sort())

/** This day needs no question now. One that HRS did not answer is asked again after a while. */
export const isKnown = (day: KnownDay<unknown> | undefined, session: string, look: string) =>
  day?.session === session && day.look === look && !(day.failed && Date.now() - day.failed > PAUSE)

export function createDayTimes<T extends DayRow>(
  read: (date: string) => Promise<unknown>,
  /** epoch: another number after every change of a report in this app. */
  now: () => { session: string; epoch: number },
  show: (days: Record<string, KnownDay<T>>) => void
) {
  let known: Record<string, KnownDay<T>> = {}, queue: AskedDay<T>[] = [], running = 0
  const asking = new Map<string, string>()

  async function work() {
    running++
    for (let day = queue.shift(); day; day = queue.shift()) {
      const { date, look, rows } = day, { session, epoch } = now()
      asking.set(date, look)
      const details = await read(date).then(answer => Array.isArray(answer) ? answer as unknown[] : null, () => null)
      asking.delete(date)
      // A report was saved meanwhile, or somebody else signed in: this answer says nothing, and the day is asked again.
      if (now().session !== session || now().epoch !== epoch) continue
      const last = known[date]?.session === session ? known[date].rows : []
      known = { ...known, [date]: { session, look, ...(details ? { rows: withTimes(rows, details) } : { rows: last, failed: Date.now() }) } }
    }
    // All answers are shown together, so the screen changes once.
    if (!--running) show({ ...known })
  }

  /** The days that are wanted now. Those of a month that was left are not asked any more. */
  return (days: AskedDay<T>[]) => {
    queue = days.filter(({ date, look }) => asking.get(date) !== look && !isKnown(known[date], now().session, look))
    while (running < TOGETHER && queue.length) void work()
  }
}
