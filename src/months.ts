import { cleanMonth, createMonthLoader, isFresh, type Lane, type MonthEntries, type MonthEntry, type MonthLoader } from './monthLoader'

// The months of My month outside its screen: they are read before it is opened, and when it is opened again they are
// there at once. They belong to one person at a time, and nobody else gets them.

/** `scope`: the sign-in at HRS, then the team and the account. Right after the start only the sign-in is known. */
type Mine = { scope: string[]; entries: MonthEntries }
const NOBODY: Mine = { scope: [], entries: {} }
/** As many as the screen shows. */
const PUT_ASIDE = 6

/** The same sign-in, and nothing else is known to be different. */
const same = (one: string[], other: string[]) =>
  Boolean(one[0]) && one[0] === other[0] && one.every((part, index) => !part || !other[index] || part === other[index])

export function createMonths(load: (month: string) => Promise<unknown>) {
  const lane: Lane = { busy: 0, pump: () => {} }
  const listeners = new Set<() => void>()
  let mine = NOBODY
  /** What the page before this one had. It waits until somebody is signed in. */
  let aside = NOBODY
  let loader: MonthLoader | null = null

  const show = (entries: MonthEntries) => {
    mine = { ...mine, entries }
    for (const listener of [...listeners]) listener()
  }
  const of = (scope: string[]) => (same(scope, mine.scope) ? mine : same(scope, aside.scope) ? aside : NOBODY).entries
  return {
    of: (scopeKey: string) => of(JSON.parse(scopeKey)),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    want(scopeKey: string, ...months: Parameters<MonthLoader['want']>) {
      const scope: string[] = JSON.parse(scopeKey), other = !same(scope, mine.scope)
      mine = { scope, entries: of(scope) }
      aside = NOBODY
      if (other) {
        loader?.stop()
        loader = createMonthLoader(load, show, lane, mine.entries)
        loader.renew()
      }
      loader?.want(...months)
    },
    /** A month that needs no reading, null otherwise. `made` and `token`: what want() would get for it now. */
    fresh(scopeKey: string, month: string, made: string | null, token: string | null) {
      const entry = of(JSON.parse(scopeKey))[month]
      return entry?.state === 'ready' && isFresh(entry, made, token) ? entry.data : null
    },
    pause: () => loader?.pause(),
    retry: () => loader?.retry(),
    renew: () => loader?.renew(),
    changed: (month: string) => loader?.changed(month),
    /** The sign-in has ended. */
    forget() {
      loader?.stop()
      mine = aside = NOBODY
      show({})
    },
    /** For the page of a phone, which is thrown away often (keepText). */
    putAside() {
      const { scope, entries } = mine.scope.length ? mine : aside
      const known = Object.entries(entries).filter(([, entry]) => entry.state === 'ready').sort().slice(-PUT_ASIDE)
      return known.length ? JSON.stringify({ scope, entries: Object.fromEntries(known) }) : ''
    },
    takeBack(text: string) {
      try {
        const kept = JSON.parse(text) as Mine, entries: Record<string, MonthEntry> = {}
        for (const [month, entry] of Object.entries(kept.entries)) {
          const data = entry.state === 'ready' && cleanMonth(entry.data, month)
          if (data) entries[month] = { ...entry, data }
        }
        if (Array.isArray(kept.scope)) aside = { scope: kept.scope, entries }
      } catch {
        // Another version of the page has written it. The months are read then.
      }
    }
  }
}
export type Months = ReturnType<typeof createMonths>
