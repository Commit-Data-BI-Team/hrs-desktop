import type { Known } from '../../src/botti/seen'
import type { InsightMonth, InsightRow } from '../../src/personalInsights'

// Months by chance: customers that come, go and come back, days without a report, long weeks, meetings, caps and goals. The same seed always
// makes the same person.

export const WHO: Record<string, Pick<InsightRow, 'customer' | 'project' | 'task' | 'category'>> = {
  A: { customer: 'Acme', project: 'Web shop', task: 'Search', category: 'client' }, B: { customer: 'Contoso', project: 'Reports', task: 'Sales dashboard', category: 'client' },
  C: { customer: 'Globex', project: 'Cloud move', task: 'Migration', category: 'client' }, D: { customer: 'Northwind', project: 'Support', task: 'Export', category: 'client' },
  E: { customer: 'Fabrikam', project: 'Audit', task: 'Audit', category: 'client' }, G: { customer: 'גלים', project: 'ממשקים', task: 'ממשק הזמנות', category: 'client' },
  O: { customer: 'Orchid', project: 'Orchid', task: 'Course', category: 'client' }, I: { customer: 'Office', project: 'Internal', task: 'Planning', category: 'internal' },
  L: { customer: 'Office', project: 'Internal', task: 'חופשה', category: 'internal' }, U: { customer: '', project: '', task: '', category: 'unknown' }
}
export const two = (value: number) => String(value).padStart(2, '0')
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const datesOf = (month: string) => Array.from({ length: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
export const monthsFrom = (from: string, to: string) => { const all: string[] = []; for (let at = from; at <= to; ) { all.push(at); const [y, m] = at.split('-').map(Number); at = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` } return all }
export const earlier = (month: string, by: number) => { const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 - by; return `${Math.floor(at / 12)}-${two((at % 12) + 1)}` }

/** The same numbers for the same seed. */
export const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const WORK = ['Search', 'Checkout', 'Migration', 'Export', 'Dashboard', 'ממשק הזמנות', 'אפיון']
export const CLIENTS = ['Acme', 'Contoso', 'Globex', 'Northwind', 'Fabrikam', 'Orchid', 'גלים', 'אורנים']
const SAID = ['', '', 'שוטף', 'Tests', 'Tests', 'Fixed the import', 'תיקון באגים', 'New columns', 'Team sync', 'Team sync', 'Weekly status', 'Planning of the next version with the whole team', 'ישיבת צוות']
/** targetOf: the minutes that a day asks for. first is left to whoever needs the first known day. */
export type World = { known: Known; rows: InsightRow[]; today: string; first: string; targetOf: (date: string) => number }

export function world(seed: number): World {
  const random = dice(seed), chance = (part: number) => random() < part, upTo = (n: number) => Math.floor(random() * n), pick = <T,>(list: T[]) => list[upTo(list.length)]
  const present = pick(['2026-12', '2026-12', '2027-01', '2026-03', '2026-08']), today = pick(datesOf(present)), last = chance(0.7) ? present : pick(monthsFrom(earlier(present, 3), present)), months = monthsFrom(earlier(last, 2 + upTo(4)), present)
  const end = datesOf(present).at(-1)!, whole = datesOf(months[0])[0], spread = months.length * 30, day = (at: number) => new Date(Date.parse(whole) + at * 86_400_000).toISOString().slice(0, 10)
  // Somebody is there all the time, somebody comes, goes or comes back.
  const clients = CLIENTS.filter(() => chance(0.6)).slice(0, 6).map((customer, i) => {
    const from = chance(0.6) ? 0 : upTo(spread), to = chance(0.6) ? spread + 31 : upTo(spread), pause = chance(0.3) ? upTo(spread) : 999, projects = Array.from({ length: 1 + upTo(2) }, (_, at) => (at || chance(0.7) ? pick(['Web shop', 'Reports', 'ממשקים', 'Support']) : customer))
    return { customer, weight: 1 + upTo(6), lately: chance(0.3) ? 6 : 1, on: (at: number) => at >= from && at <= to && !(at >= pause && at < pause + 45), projects: [...new Set(projects)], tasks: WORK.filter(() => chance(0.35)).concat(WORK[i]) }
  })
  const habit = chance(0.3) ? upTo(5) : 9, hours = pick([9, 8.5, 8]), closed = Array.from({ length: 4 }, () => day(upTo(spread))), long = chance(0.4) ? upTo(spread) : 999, met = pick([0.05, 0.15, 0.35]), split = pick([1, 2, 4, 6]), hollow = pick([0.1, 0.4])
  const rows: InsightRow[] = [], data = months.map((month): InsightMonth => {
    const own: InsightRow[] = []
    for (const date of datesOf(month)) {
      const at = Math.round((Date.parse(date) - Date.parse(whole)) / 86_400_000), work = weekday(date) < 5 && !closed.includes(date)
      if (date > today ? !chance(0.05) : work ? chance(0.05) : !chance(0.05)) continue
      if (work && chance(0.03)) { own.push({ date, ...WHO.L, minutes: hours * 60, meeting: false, comment: '' }); continue }
      let left = Math.max(30, Math.round((work ? hours - (weekday(date) === habit ? 2 : 0) + (at >= long && at < long + 6 ? 3 : 0) + (chance(0.3) ? random() * 3 - 1.5 : 0) : 1 + random() * 4) * 12) * 5)
      const there = clients.filter(({ on }) => on(at)).flatMap(client => Array<typeof client>(Math.max(1, client.weight * (month === last ? client.lately : 1))).fill(client))
      while (left > 0) {
        const minutes = split === 1 || left < 60 ? left : Math.min(left, Math.max(15, Math.round((left * (0.3 + random())) / split / 5) * 5)), client = there.length && !chance(0.08) ? pick(there) : null, meeting = chance(met)
        own.push({ date, minutes, meeting, comment: chance(hollow) ? pick(SAID) : `Part ${at}.${own.length}`, ...(client ? { customer: client.customer, project: pick(client.projects), task: pick(client.tasks), category: 'client' as const } : chance(0.7) ? WHO.I : WHO.U) })
        left -= minutes
      }
    }
    rows.push(...own)
    return { month, rows: own, holidays: closed.filter(date => date.startsWith(month)), holidaysKnown: chance(0.95), calendar: chance(0.9), reported: [...new Set(own.map(({ date }) => date))], days: datesOf(month).map(date => ({ date, minWorkLog: weekday(date) < 5 ? hours : 0 })) }
  })
  const some = clients.filter(() => chance(0.4)).map(({ customer, projects: [project] }) => ({ customer, project })), from = day(Math.round((Date.parse(today) - Date.parse(whole)) / 86_400_000) - 28)
  return {
    rows, today, first: '', targetOf: date => (weekday(date) < 5 && !closed.includes(date) ? hours * 60 : 0),
    known: {
      today, month: last, entries: Object.fromEntries(data.map(data => [data.month, { state: 'ready' as const, data }])),
      ...(chance(0.6) ? { goals: some.map((place, i) => ({ id: String(i), profileId: 'me', ...place, percent: 10 + upTo(50), start: whole, end: null })) } : {}),
      ...(chance(0.6) ? { caps: some.map(place => ({ ...place, minutes: 60 * (50 + upTo(300)), used: 60 * upTo(330), recent: chance(0.7) ? { minutes: 60 * upTo(90), from: from < whole ? whole : from, to: day(Math.round((Date.parse(today) - Date.parse(whole)) / 86_400_000) - 1) } : null })) } : {}),
      ...(chance(0.6) ? { open: Array.from({ length: upTo(4) }, () => ({ date: day(upTo(spread + 30)), minutes: 15 * (1 + upTo(8)), subject: pick(['Review', 'סטטוס', '']) })).filter(({ date }) => date <= end) } : {})
    }
  }
}
