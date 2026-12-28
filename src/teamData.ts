import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { readAgain } from './hrsErrors'
import { createLoads, type Loaded } from './loads'
import { loadProjectUsage } from './projectUsage'
import { getSharedProjectKey } from './sharedProjects'
import type { HoursEntry, ProjectCap, TeamPerson } from './teamView'

// What the Team screen reads: each person's hours in HRS, the use of the project caps and the holidays. Everything is
// kept outside the screen, so opening the tab again shows it at once and asks only for what is older than five minutes.

const useLoads = (loads: { subscribe: (listener: () => void) => () => void; version: () => number }) => useSyncExternalStore(loads.subscribe, loads.version)
const sameList = (list: string[]) => list.join('\n')

export type PersonHours = { entries: HoursEntry[]; fetchedAt: string }
// The scope is part of the key: hours read as one manager can never be shown to another account.
const hoursKey = (scope: string, id: string, from: string, to: string) => JSON.stringify([scope, id, from, to])
const hours = createLoads<PersonHours>(
  async key => {
    const [, employeeId, fromDate, toDate] = JSON.parse(key) as string[]
    const report = await readAgain(() => window.hrs.getEmployeeHoursReport({ employeeId, fromDate, toDate, customerId: '' }))
    if (!Array.isArray(report?.entries) || String(report.employeeId) !== employeeId) throw new Error('HRS sent an unexpected answer.')
    return { entries: report.entries, fetchedAt: report.fetchedAt ?? '' }
  },
  { fatal: message => message.includes('AUTH_REQUIRED') }
)

/** The same hours for somebody who waits for them, with the scope of the Team screen. */
export const personHours = async (scope: string, id: string, from: string, to: string) => (await hours.ask(hoursKey(scope, id, from, to))).entries

/** The first and last day to ask for: the whole month, but not beyond today in the current one. */
export function monthRange(month: string, today: string) {
  const [year, number] = month.split('-').map(Number)
  const end = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10)
  return { from: `${month}-01`, to: today.startsWith(month) ? today : end }
}

/**
 * The hours of every person in a month, a few requests at a time, each shown as soon as it arrives. Without a scope
 * (not a verified manager) nothing is asked for and everything is forgotten.
 */
export function useTeamHours(options: {
  scope: string | null
  people: TeamPerson[]
  month: string
  today: string
  active: boolean
  onFailure: (message: string) => void
}) {
  const { scope, people, month, today, active, onFailure } = options
  const version = useLoads(hours)
  const { from, to } = monthRange(month, today)
  const list = sameList(scope ? people.map(person => hoursKey(scope, person.id, from, to)) : [])
  const live = useRef({ scope, list, active, onFailure })
  live.current = { scope, list, active, onFailure }

  useEffect(() => hours.owner(scope), [scope])
  const actions = useMemo(() => {
    const refresh = () => {
      if (live.current.active && live.current.list) hours.want(live.current.list.split('\n'))
    }
    return {
      refresh,
      retry: (id: string) => {
        const key = live.current.list.split('\n').find(item => (JSON.parse(item) as string[])[1] === id)
        if (key) hours.retry(key)
      },
      /** A report of this person was saved, changed or deleted on this day; without a person it can be anybody's. */
      changed: (id: string | null, date: string) => {
        hours.expire(key => {
          const [, owner, start, end] = JSON.parse(key) as string[]
          return (!id || owner === id) && start <= date && date <= end
        })
        refresh()
      }
    }
  }, [])
  useEffect(() => {
    if (active) actions.refresh()
  }, [active, actions, list, scope])

  const byPerson = useMemo(() => {
    const found = new Map<string, Loaded<PersonHours>>()
    for (const key of list ? list.split('\n') : []) found.set((JSON.parse(key) as string[])[1], hours.get(key))
    return found
    // version: the values behind the same keys changed.
  }, [list, version])
  const failure = Array.from(byPerson.values(), item => item.error).find(Boolean) ?? ''
  useEffect(() => {
    if (failure) live.current.onFailure(failure)
  }, [failure])
  return useMemo(() => ({ ...actions, byPerson }), [actions, byPerson])
}

export type CapUsage = {
  /** Minutes everybody reported since the cap was created. */
  used: number
  /** Minutes in the days that make the pace; null when they could not be read. */
  recent: number | null
}
const usage = createLoads<CapUsage>(
  async key => {
    const [, customer, project, start, end] = JSON.parse(key) as string[]
    const used = await loadProjectUsage(customer, project)
    if (used === null) throw new Error('The usage is not available.')
    return { used, recent: start <= end ? await loadProjectUsage(customer, project, { start, end }) : 0 }
  },
  { timeoutMs: 30_000 }
)
// What everybody already reported today, for all projects at once, so an evening does not look like a second workday.
const today = createLoads<Record<string, number>>(async key => {
  const [, day] = JSON.parse(key) as string[]
  const totals: Record<string, number> = {}
  for (const row of await window.hrs.getSupabaseWorkReports(day, day)) {
    const project = getSharedProjectKey(row.customer, row.project)
    totals[project] = (totals[project] ?? 0) + row.seconds / 60
  }
  return totals
})
/** A saved report changes how much of a cap is used. */
export function expireCapUsage() {
  usage.expire()
  today.expire()
}

/** The use of these caps, in their order. `span` are the days that make the pace, or null while their holidays are not known yet. */
export function useCapUsage(scope: string, caps: ProjectCap[], day: string, span: { from: string; to: string } | null) {
  const version = useLoads(usage)
  const todayVersion = useLoads(today)
  const keyOf = (cap: ProjectCap) =>
    span ? JSON.stringify([scope, cap.customer, cap.project, cap.created > span.from ? cap.created : span.from, span.to]) : ''
  const list = sameList(caps.map(keyOf).filter(Boolean))
  const todayKey = JSON.stringify([scope, day])
  useEffect(() => {
    usage.owner(scope)
    today.owner(scope)
    const refresh = () => {
      if (!list) return
      usage.want(list.split('\n'))
      today.want([todayKey])
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
    // New rows give new caps: what a finished sync made too old is then read again while Team is open.
  }, [scope, list, todayKey, caps])
  return useMemo(
    () => ({
      get: (cap: ProjectCap) => usage.get(keyOf(cap)),
      doneToday: (cap: ProjectCap) => today.get(todayKey).value?.[cap.key] ?? 0,
      retry: (cap: ProjectCap) => usage.retry(keyOf(cap))
    }),
    [version, todayVersion, list, todayKey]
  )
}

type Holiday = { date: string; name: string; yomTov: boolean }
const holidays = createLoads<Holiday[]>(async month => {
  const list = await window.hrs.getIsraeliHolidays(month)
  if (!Array.isArray(list)) throw new Error('No holiday list.')
  return list
}, { maxAgeMs: 24 * 60 * 60_000 })
holidays.owner('public')
// The people, the caps and What if need different months: each adds its own, and none drops those of another.
const wantedMonths = new Set<string>()

/** The holidays of these months. A month that could not be read has none, and `failed` says so. */
export function useHolidays(months: string[]) {
  const version = useLoads(holidays)
  const list = sameList(months)
  useEffect(() => {
    for (const month of list ? list.split('\n') : []) wantedMonths.add(month)
    holidays.want([...wantedMonths])
  }, [list])
  return useMemo(() => {
    const names = new Map<string, string[]>()
    const closed = new Set<string>()
    const wanted = list ? list.split('\n') : []
    for (const month of wanted) {
      for (const holiday of holidays.get(month).value ?? []) {
        names.set(holiday.date, [...(names.get(holiday.date) ?? []), holiday.name])
        // Only a yom tov is a day off; Hanukkah and the like are ordinary workdays.
        if (holiday.yomTov) closed.add(holiday.date)
      }
    }
    const known = (month: string) => holidays.get(month).value !== undefined
    return {
      names,
      closed,
      settled: (month: string) => known(month) || Boolean(holidays.get(month).error),
      failed: wanted.some(month => !known(month) && Boolean(holidays.get(month).error)),
      retry: () => wanted.filter(month => !known(month)).forEach(month => holidays.retry(month))
    }
  }, [version, list])
}
