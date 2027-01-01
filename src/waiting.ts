// What one service has and another one does not have yet: a day that HRS did not confirm, a deletion on its way, a worklog in
// Jira, a day that Supabase lacks. The app brings all of it by itself, and nobody has to press anything.

/** file: the one of this computer in which the days that wait are noted. */
export type Service = 'HRS' | 'Jira' | 'Supabase' | 'file'
export type Waiting = {
  id: string
  /** Who has to answer for it, and first of all the one that it waits for. */
  needs: [Service, ...Service[]]
  /** Looks first and then writes. It throws as long as the thing waits. HRS is never written. */
  bring: () => Promise<unknown>
}

const SOON = 500, MINUTE = 60_000
/** How long nothing is asked after so many tries. HRS is asked sooner: its answer shows whether the hours are there. The file is only in use for a moment. */
export const pauseAfter = (service: Service, tries: number) =>
  service === 'HRS' || service === 'file' ? Math.min(SOON * 2 ** tries, 15 * MINUTE) : Math.min(MINUTE * 2 ** Math.max(0, tries - 1), 60 * MINUTE)

/** What Jira does not do for this account, today or later: it is not allowed, the work item is gone, or a person has to look at it. No connection, an ended
    sign-in, a busy or broken server and a network that the company does not let in are none of that, so the change waits. */
export const refused = (error: unknown) => {
  const text = String(error)
  return /\bJIRA_(?:\w+_PERMISSION_REQUIRED|REPORT_CHANGED|HAS_HOURS)\b|\bwas changed by hand in the meantime\b/.test(text) ||
    (/\bJIRA 4(?!01|07|08|09|25|29)\d\d\b/.test(text) && !/allow-?list|IP address/i.test(text))
}

/** `turn`: when it was tried last, as a place in the row. */
type Try = { tries: number; last: number; next: number; turn: number }
type Clock = { now: () => number; wait: (then: () => void, ms: number) => number; stop: (timer: number) => void }
// Not the time of day: somebody can set that back, and then nothing would be due for hours.
const CLOCK: Clock = { now: () => performance.now(), wait: (then, ms) => window.setTimeout(then, ms), stop: timer => window.clearTimeout(timer) }

/** `list`: what waits right now. Whatever is not in it any more is done. `busy`: somebody is saving, and that goes first.
    `away`: the service that cannot help at all with this answer, so nothing else that needs it is tried either. `asked`: whose
    answer it is when it names nobody. */
export function createBringer(list: () => Waiting[], busy: () => boolean, away: (error: unknown, asked: Service) => Service | null, clock = CLOCK) {
  const known = new Map<string, Try>()
  /** Back since the last plan. */
  const back = new Set<Service>()
  let timer = 0, running = false, turn = 0

  function plan() {
    clock.stop(timer)
    if (running) return
    const waiting = list(), now = clock.now()
    for (const id of known.keys()) if (!waiting.some(item => item.id === id)) known.delete(id)
    for (const { id, needs: [first] } of waiting) {
      // What Jira did not answer a moment ago can still arrive there, and then it would be written twice.
      if (!known.has(id)) known.set(id, { tries: 0, last: now, next: now + (first === 'Jira' && !back.has(first) ? MINUTE : SOON), turn: 0 })
    }
    back.clear()
    if (known.size) timer = clock.wait(() => void run(), Math.max(0, Math.min(...[...known.values()].map(one => one.next)) - now))
  }

  async function run() {
    if (running) return
    running = true
    try {
      for (;;) {
        const now = clock.now(), due = list().filter(({ id }) => (known.get(id)?.next ?? Infinity) <= now)
        if (!due.length) break
        // The one that was not tried for the longest time, so that nothing which never gets through keeps the others back.
        const item = due.reduce((a, b) => (known.get(b.id)!.turn < known.get(a.id)!.turn ? b : a)), [first] = item.needs, own = known.get(item.id)!
        if (busy()) {
          own.next = now + 2_000
          break
        }
        own.turn = ++turn
        let failed: unknown
        try { await item.bring() } catch (error) { failed = error ?? 'no answer' }
        const at = clock.now(), gone = failed ? away(failed, first) : null, next = at + pauseAfter(first, own.tries + 1)
        for (const { id, needs } of list()) {
          const one = known.get(id)
          if (!one || (id !== item.id && !(gone && needs.includes(gone)))) continue
          one.last = at
          // HRS is asked in quicker steps. They are not counted for what waits for another service.
          if (needs[0] === first) one.next = at + pauseAfter(first, one.tries += 1)
          else one.next = Math.max(one.next, next)
        }
      }
    } finally { running = false }
    plan()
  }

  return {
    /** Something began to wait, or waits no longer. */
    plan,
    /** The start, a new sign-in, or a service that is back: what waits for it goes at once. */
    anew(service: Service) {
      for (const { id, needs } of list()) {
        const one = known.get(id)
        if (needs[0] === service) known.delete(id)
        else if (one && needs.includes(service)) one.next = Math.min(one.next, Math.max(one.last + MINUTE, clock.now() + SOON))
      }
      back.add(service)
      plan()
    },
    /** The window or the network is back. Nothing waits longer than a minute after its last try, and nothing goes sooner. */
    opened() {
      for (const one of known.values()) one.next = Math.min(one.next, Math.max(one.last + MINUTE, clock.now()))
      plan()
    },
    stop: () => clock.stop(timer)
  }
}
