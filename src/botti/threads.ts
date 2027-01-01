import { asItem, sameComment } from '../ai/threads'
import type { Lineage, ThreadItem, ThreadPlan, Why, WorkRow, WorkStep, WorkThread } from './contract'
import { compare, dayOf, isMatter, linesOf, placed, sayingOf, sharedWith, typedIn, withNames, type Names, type Open } from './placing'
import { nameOf, namesOf } from './threadName'

// From the reports of some months to threads of work: one matter from its first report to its last one, why each step belongs to it, and what came out of what.
// How a report finds its thread is in placing.ts, and what a comment is about in subject.ts.

/** After so many days of work a thread is long enough to ask whether it is one matter. */
const LONG = 8
/**
 * "Orion invoices", "Orion suppliers", "Orion budget": a word on every second day of a long thread is the name of a system, when the comments fall into several matters without it.
 * "Payments screen", "payments report" and "payments API" do not: there the common word is the only matter. Looked at after 8 days of work, after 16 and so on, so that a newer
 * report hardly ever changes what was found.
 */
function systemIn(t: Open): string[] {
  if (t.rite || t.plan >= 0 || t.own.size || t.missions.size || t.told < LONG) return []
  const lines = t.lines.map(({ line }) => line), told = [...new Set(lines.flatMap(({ tell, day }) => (tell.length ? [day] : [])))]
  for (let days = LONG; days <= t.told; days *= 2) {
    const some = lines.filter(({ day }) => day <= told[days - 1]), on = new Map<string, Set<number>>()
    for (const { day, tell } of some) for (const { id } of tell) on.set(id, (on.get(id) ?? new Set()).add(day))
    const usual = new Set([...on].filter(([, all]) => all.size >= days / 2).map(([id]) => id)), parts = placed(withNames(some, new Map([[t.customer, usual]]))).all.filter(({ told }) => told > 2)
    if (parts.filter(({ words }) => [...words.values()].some(isMatter)).length > 1 && parts.reduce((sum, { told }) => sum + told, 0) >= days * .6) return [...usual]
  }
  return []
}

/** plan: what an engine said about the items, which are those of threadItems (src/ai/threads.ts). Where it says nothing the rules of the app count. */
export function lineage(rows: WorkRow[], { plan, items = [] }: { plan?: ThreadPlan | null; items?: ThreadItem[] } = {}): Lineage {
  const planned = placesOf(plan, items), lines = linesOf(rows), names: Names = new Map()
  let { all, of } = placed(lines, planned)
  // What is left after one name can show another one.
  for (let again = 0; again < 2; again++) {
    const found = all.flatMap(t => systemIn(t).map((id): [string, string] => [t.customer, id]))
    if (!found.length) break
    for (const [customer, id] of found) names.set(customer, (names.get(customer) ?? new Set()).add(id));
    ({ all, of } = placed(withNames(lines, names), planned))
  }

  if (plan) {
    const byPlan = new Map(all.map(t => [t.plan, t]))
    for (const t of all) if (t.plan >= 0) t.after = plan.threads[t.plan].after.flatMap(at => {
      const from = byPlan.get(at), child = t.lines.find(({ line }) => line.tell.length)?.line
      return from && from !== t && from.lines[0].line.day <= t.lines[0].line.day ? [{ from, words: child ? typedIn(child, sharedWith(child, from)) : [] }] : []
    })
  }
  // An engine can put two customers together that the app keeps apart. Its name for them would show the work of the one to the other.
  const customerOf = new Map(items.map(({ n, customer }) => [n, customer]))
  const given = (t: Open) => { const own = plan?.threads[t.plan], here = new Set(t.lines.map(({ line }) => line.row.customer)); return own?.items.every(n => here.has(customerOf.get(n) ?? t.customer)) ? own.name.trim() : '' }
  const ids = new Map<Open, string>(), taken = new Set<string>(), at = new Map(all.map((t, i) => [t, i]))
  for (const t of all) { const base = idOf(t.lines[0].line.row); let id = base; for (let n = 2; taken.has(id); n++) id = `${base}-${n}`; taken.add(id); ids.set(t, id) }
  const called = namesOf(all, t => { const name = given(t); return name.length <= LONGEST ? name : '' })
  return { threads: all.map(t => closed(t, ids, called.get(t)!)), of: rows.map((_, i) => at.get(of[i]!) ?? -1) }
}

/** The place in the plan of the comment of a row, or -1. */
function placesOf(plan: ThreadPlan | null | undefined, items: ThreadItem[]) {
  if (!plan) return () => -1
  const at = new Map(plan.threads.flatMap(({ items: numbers }, i) => numbers.map((n): [number, number] => [n, i])))
  const sent = new Map(items.flatMap(item => item.days.map((day): [string, number] => [`${day}\n${sameComment(item)}`, at.get(item.n) ?? -1])))
  return (row: WorkRow) => sent.get(`${row.date}\n${sameComment(asItem(row))}`) ?? -1
}

/** Made of the first report only, so it stays the same while the thread goes on. */
const idOf = (row: WorkRow) => {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (const letter of [row.customer, row.project, row.missionId ?? row.taskId ?? row.task ?? '', row.comment ?? '', row.issueKey ?? ''].join('\n')) { const code = letter.charCodeAt(0); a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677) }
  return `${row.date}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

const STRONGEST: Why[] = ['first', 'key', 'ai', 'words', 'task', 'goes-on'], LONGEST = 60
function closed(t: Open, ids: Map<Open, string>, given: string): WorkThread {
  const steps: WorkStep[] = [], texts: string[][] = []
  for (const { line, why, shared } of t.lines) {
    if (steps[steps.length - 1]?.date !== line.row.date) { steps.push({ date: line.row.date, minutes: 0, text: '', rows: [], why, shared: [] }); texts.push([]) }
    const step = steps[steps.length - 1]
    step.minutes += line.row.minutes
    step.rows.push(line.i)
    if (STRONGEST.indexOf(why) < STRONGEST.indexOf(step.why)) step.why = why
    step.shared.push(...shared.filter(word => !step.shared.includes(word)))
    texts[texts.length - 1].push(line.said.text)
  }
  steps.forEach((step, i) => { step.text = together(texts[i]) })
  steps[0].shared = []
  const hours = new Map<string, Map<string, number>>(), all = (own: Map<string, number>) => [...own.values()].reduce((a, b) => a + b, 0)
  for (const { line: { row: { customer, project, minutes } } } of t.lines) { const own = hours.get(customer) ?? new Map<string, number>(); hours.set(customer, own.set(project, (own.get(project) ?? 0) + minutes)) }
  /** The customer with the most hours first, and of each one the project with the most. */
  const places = [...hours].sort(([, a], [, b]) => all(b) - all(a)).flatMap(([customer, own]) => [...own].sort(([, a], [, b]) => b - a).map(([project]) => ({ customer, project })))
  return {
    id: ids.get(t)!, name: given && given.length <= LONGEST ? given : nameOf(t), ...places[0], ...(places.length > 1 ? { places } : {}),
    tasks: [...new Set(t.lines.flatMap(({ line }) => line.row.task?.trim() || []))], issueKeys: [...new Set([...t.own, ...t.issues])],
    first: steps[0].date, last: steps[steps.length - 1].date, days: steps.length, minutes: steps.reduce((sum, { minutes }) => sum + minutes, 0), steps, series: isSeries(t, steps), after: t.after.map(({ from, words }) => ({ id: ids.get(from)!, words }))
  }
}
/** What was written on one day, without saying it twice. */
export function together(texts: string[]) {
  const plain = (text: string) => text.toLowerCase().replace(/[\s.,;:!?]+/g, ' ').trim()
  return texts.filter((text, i) => text && !texts.some((other, j) => i !== j && plain(other).includes(plain(text)) && (plain(other) !== plain(text) || j < i))).join(' · ')
}
/** Something that comes again and again: a regular meeting, or the same short thing at a steady distance. */
function isSeries(t: Open, steps: WorkStep[]) {
  if (t.rite) return true
  const said = t.lines.map(({ line }) => sayingOf(line)), usual = said.filter(one => one === said[0]).length / said.length
  if (usual < .75) return false
  if (steps.length > 2 && t.lines.every(({ line }) => line.row.meeting)) return true
  const average = steps.reduce((sum, { minutes }) => sum + minutes, 0) / steps.length, isShort = average <= 180, days = steps.map(({ date }) => dayOf(date)), gaps = days.slice(1).map((day, i) => day - days[i])
  const middle = [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0, slack = middle > 25 ? 4 : 1
  // One that was left out in between is still the same distance.
  const steady = gaps.filter(gap => Math.abs(gap - Math.max(1, Math.round(gap / middle)) * middle) <= slack).length / gaps.length
  // Some hours on every day are the main work, also when the comment is always the same.
  return isShort && steps.length > 3 && (middle >= 5 ? steady >= .75 : average <= 60 && steps.length > 5 && days[days.length - 1] - days[0] >= 14)
}

/** The thread, everything that it came out of and everything that came out of it, in time order. */
export function threadPath({ threads }: Lineage, id: string): string[] {
  const from = new Map(threads.map(thread => [thread.id, thread.after.map(({ id }) => id)])), to = new Map<string, string[]>()
  for (const { id: child, after } of threads) for (const { id: parent } of after) to.set(parent, [...(to.get(parent) ?? []), child])
  const walk = (next: Map<string, string[]>) => { const seen = new Set([id]); for (const one of seen) next.get(one)?.forEach(other => seen.add(other)); return seen }
  const path = new Set([...walk(from), ...walk(to)])
  return threads.filter(thread => path.has(thread.id)).sort((a, b) => compare(a.first, b.first)).map(thread => thread.id)
}
