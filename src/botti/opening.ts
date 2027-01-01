import { clock } from '../clock'
import { monthTitle, plural } from '../monthModel'
import { dueIn, findings, type Found, type What } from './findings'
import { inMonth, monthName, see, sum, type Known, type Seen } from './seen'

// What stands below the field before a question: how the month is, in a sentence or two. Everything else comes only when somebody asks for it.

/** These tell how the month stands, which the first sentence does. */
const STATE: What[] = ['short', 'over', 'complete', 'total']
/** How the month stands, in one sentence. */
function stateOf(seen: Seen, found: Found[]): string {
  const { now, days, month, today, open, name, soFar, then, sure } = seen, all = sum(now), missing = found.find(({ what, days }) => what === 'missing' && days[0]?.startsWith(month)), gaps = missing?.days.length ?? 0, before = found.find(({ what }) => what === 'total')?.before
  if (!all) return missing?.text ?? `Nothing is reported in ${name}${open ? ' yet' : ''}`
  const past = inMonth(days, month).filter(({ date }) => date < today), { due, since } = dueIn(seen, month), short = found.find(({ what }) => what === 'short'), by = sum(past) - due.reduce((all, { target }) => all + target, 0)
  const against = !sure(month) || !due.length ? '' : gaps === 1 ? `, and ${missing!.text}` : gaps ? `, and ${plural(gaps, 'workday')} have no report` : by <= -120 ? (short && short.value !== -by ? `, and ${short.text}` : `, ${clock(-by)} below the target`) : by >= 240 ? `, ${clock(by)} above the target`
    : open ? ', on target' : before ? `, ${clock(Math.abs(all - before))} ${all < before ? 'less' : 'more'} than in ${then}` : `, on all ${due.length} workdays${since}`
  return `${clock(all)} reported in ${soFar}${against}`
}
/** known: the months, and the caps and the goals as soon as they are there. '': nothing is known yet. */
export function opening(known: Known): string {
  const seen = see(known)
  if (!seen) return known.entries[known.month]?.state === 'error' ? `${monthTitle(known.month)} did not load.` : ''
  const { month, today, live, rows } = seen, found = findings(known), present = today.slice(0, 7), begun = live && month < present ? sum(inMonth(rows, present)) : 0
  // The strongest thing besides. Meetings without a report are a list, and that is there for whoever asks.
  const next = found.find(({ what, days }) => !STATE.includes(what) && what !== 'open' && !(what === 'missing' && days[0]?.startsWith(month)))
  // While a month has hardly begun the one before is told, so what it has until now is said, too.
  return [stateOf(seen, found), ...(next ? [next.text] : []), ...(begun ? [`${monthName(present, today)} has ${clock(begun)} so far`] : [])].map(text => `${text}.`).join(' ')
}
