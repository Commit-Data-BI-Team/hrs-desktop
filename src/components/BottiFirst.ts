import { useEffect, useRef, useState } from 'react'
import type { LookSource } from '../ai/look'
import type { Kept } from '../botti/kept'
import { extrasOf, type Extras } from '../botti/known'
import { opening } from '../botti/opening'
import type { MonthEntries } from '../monthLoader'
import { recentMonths } from '../personalInsights'

/** So long the sentence waits for the months before the shown one, and then for the caps. After that it begins without them. */
const WAIT = 1200

/**
 * The sentence before any question: how the month stands. When everything has arrived it is made once more, and until then the one from before
 * stays. Along the way the caps, the goals and the meetings are read, which an answer needs as well (extras). around: what tells that one of
 * them has changed. undefined: it is on its way. null: none could be made.
 */
export function useFirst({ kept, scope, month, today, entries, around, source, extras, customerName }: {
  kept: Kept; scope: string; month: string; today: string; entries: MonthEntries; around: readonly unknown[]; source: () => LookSource; extras: { current: Extras }; customerName: (customer: string) => string
}): string | null | undefined {
  const [first, setFirst] = useState(kept.place.first), now = useRef(source), about = useRef(month)
  const all = recentMonths(month).every(key => entries[key]), there = entries[month]?.state === 'ready', here = first?.scope === scope && first.month === month
  now.current = source
  useEffect(() => {
    if (!there || (here && !all)) return
    let live = true
    // The meetings without a report are the ones of another month.
    if (about.current !== month) extras.current = {}
    about.current = month
    const draw = () => {
      const shown = opening({ entries, month, today, shown: customerName, ...extras.current })
      if (live) setFirst(kept.place.first = { scope, month, shown })
    }
    const make = async () => {
      if (all) {
        // What is read elsewhere comes last, when no month is on its way any more. The team's data can take long, or not answer at all.
        const got = extrasOf(entries, month, now.current(), kept.place).then(found => { if (live) extras.current = found })
        const slow = await Promise.race([got, new Promise<true>(done => setTimeout(done, WAIT, true))])
        if (slow && live) draw()
        await got
      }
      if (live) draw()
    }
    // Whatever goes wrong here, a question can still be asked.
    const timer = setTimeout(() => void make().catch(() => { if (live && !here) setFirst({ scope, month, shown: null }) }), all ? 0 : WAIT)
    return () => { live = false; clearTimeout(timer) }
  }, [entries, scope, month, today, all, there, ...around])
  return here ? first.shown : undefined
}
