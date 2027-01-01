import { dayWords, rangeWords } from '../allocationDates'
import { capForecast, paceOf, paceWindow, shiftDay } from '../capForecast'
import { clock } from '../clock'
import { weekday } from '../commitments'
import { decimal, goalsFor, monthEnd, plural, weekdayName } from '../monthModel'
import { recentMonths, type InsightRow } from '../personalInsights'
import { labelWords } from '../smartNames'
import { plainText } from '../smartNote'
import { fold } from '../teamView'
import { weekOf } from './reports'
import type { Finding } from './page'
import {
  customerKey, customerName, groupBy, inLine, inMonth, isLeave, isPart, monthName, NOBODY, projectAsked, projectKey, projectName, see, sum, taskAsked, taskKey, taskName, type Known, type NameOf, type Pair, type Place, type Seen, type SeenDay
} from './seen'

// What stands out in the reports of one person, as a colleague would say it: one short sentence with its number, and no advice. Each rule
// looks for one thing and is silent below the size that makes it worth a sentence, or when something it needs did not load. A change has to
// be there against as many workdays of the month before, and still be there without today.

export type What =
  | 'missing' | 'short' | 'over' | 'complete' | 'total' // the month against its workdays
  | 'share' | 'change' | 'new' | 'back' | 'quiet' | 'internal' | 'nobody' // whom the hours went to
  | 'matter' | 'shift' | 'fresh' | 'idle' | 'block' | 'passed' | 'same' | 'ritual' | 'blank' | 'twice' // the work itself
  | 'weekday' | 'long' | 'record' | 'off' | 'switching' // the days
  | 'meetings' | 'open' | 'goals' | 'cap' | 'ahead'
/** A finding together with what it is made of, so that a page can show it. */
export type Found = Finding & {
  what: What
  /** The customer, the project or the task that it is about. What is smaller than that is ''. */
  who: Place | null
  /** The days that it is about, first one first. */
  days: string[]
}
/** says: what it tells. When a stronger one has told any of it, it is left out. settles: what needs no word any more once this is told. */
type Candidate = Found & { says: string[]; settles?: string[] }
type Rule = (seen: Seen, known: Known & { shown: NameOf }) => Candidate[]

/** Minutes. A share of less than ENOUGH is chance, and a change of less than a day of work is noise, whatever its percent. */
const ENOUGH = 20 * 60, DAY = 8 * 60
/** Workdays with reports after which somebody who was always there counts as gone, the days before that are looked at, and after how many days it is no news any more. */
const SILENT = 10, REGULAR = 8 * 7, SETTLED = 45
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part * 100) / whole) : 0)
const distinct = (items: string[]) => [...new Set(items)]
const datesOf = (items: { date: string }[]) => distinct(items.map(({ date }) => date))
const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
const mean = (values: number[]) => values.reduce((all, value) => all + value, 0) / values.length
const middle = (values: number[]) => { const all = [...values].sort((a, b) => a - b), at = all.length >> 1; return all.length % 2 ? all[at] : (all[at - 1] + all[at]) / 2 }
const steps = (dates: string[]) => dates.slice(1).map((date, i) => between(dates[i], date))
const ranked = <T extends { minutes: number }>(items: T[], key: (item: T) => string) =>
  [...groupBy(items, key)].map(([key, items]) => ({ key, items, minutes: sum(items) })).sort((a, b) => b.minutes - a.minutes || a.key.localeCompare(b.key))
/** What is there most often, and how often. */
const usual = (names: string[]): [string, number] => [...groupBy(names, name => name)].map(([name, { length }]): [string, number] => [name, length]).sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
/** "8, 9 and 15 Dec", "30 Nov and 1 Dec". */
function datesText(dates: string[], today: string) {
  const last = dates.length - 1, parts = dates.map((date, i) => (dates[i + 1]?.startsWith(date.slice(0, 7)) ? String(Number(date.slice(8))) : rangeWords(date, date, i < last ? date : today)))
  return last ? `${parts.slice(0, last).join(', ')} and ${parts[last]}` : parts[0]
}
const quoted = (text: string) => `“${inLine(text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text)}”`

const tell = (what: What, about: string, weight: number, text: string, says: string[], rest: Partial<Candidate>): Candidate => ({
  id: `${what} ${about}`.trim(), what, text, says, weight: Math.round(Math.min(100, weight)), value: null, before: null, kind: 'count', tone: '', question: '', day: '', who: null, days: [], ...rest
})
const theCustomer = ({ customer }: Place): Place => ({ customer, project: '', task: '' })
const theProject = ({ customer, project }: Place): Place => ({ customer, project, task: '' })
const theTask = ({ customer, project, task = '' }: Place): Place => ({ customer, project, task })
/** It is true in every comparison: through today, and through yesterday while today is not over. */
const held = ({ pairs }: Seen, test: (pair: Pair) => boolean) => pairs.length > 0 && pairs.every(test)
/** More or less by a day of work and by this part, also when the two stretches do not have the same number of workdays. */
const moved = (seen: Seen, hoursOf: (rows: InsightRow[]) => number, part: number) => held(seen, ({ now, then, workdays: [days, before] }) => {
  const is = hoursOf(now), was = hoursOf(then), by = is - was, fair = before > 0 ? is - (was * days) / before : 0
  return Math.sign(by) === Math.sign(fair) && Math.min(Math.abs(by), Math.abs(fair)) >= DAY && Math.abs(by) >= was * part
})
/** "Acme went from 28:30 in October to 12:00 in November", or that one of them has nothing. */
const went = (name: string, is: number, was: number, { soFar, then }: Seen, nothing = 'for') =>
  !is ? `Nothing ${nothing} ${name} in ${soFar}, ${clock(was)} in ${then}` : !was ? `${name} took ${clock(is)} in ${soFar}, nothing in ${then}` : `${name} went from ${clock(was)} in ${then} to ${clock(is)} in ${soFar}`
/** ", 45% of November". */
const shareBefore = (is: number, was: number | null, then: string) => (was === null ? '' : was === is ? `, as in ${then}` : was ? `, ${was}% of ${then}` : `, nothing in ${then}`)
/** Both stretches in a question, for the customers beside each other or for one of them. */
const compared = ({ open, asked: [now, then] }: Seen, who = '') => `Compare ${who && `${who} ${open ? '' : 'in '}`}${now} with ${then}`
const byCustomer = ({ open, name, asked: [now, then] }: Seen) =>
  !then ? `Hours by customer in ${name}` : open ? `Hours by customer ${now} compared with ${then}` : `Hours by customer in ${now} compared to ${then}`

/** HRS did not say the customers of all tasks of this month, so some of its hours stand with a project as if that were one. */
export const isNameless = ({ dataOf }: Seen, month: string) => dataOf(month)?.namesKnown === false
/**
 * What there is for a word about who somebody is: the months after the last one without all names, as if that one had not loaded. null: the
 * told month itself is one. Without the names of a later one nobody knows what is true right now.
 */
export function namedOf(seen: Seen): Seen | null {
  const { months, month } = seen, gone = months.filter(name => isNameless(seen, name))
  if (!gone.length) return seen
  if (gone.includes(month)) return null
  const own = months.filter(name => gone.every(one => one > month || name > one)), live = seen.live && gone.every(one => one < month), first = `${own[0]}-01`, inside = <T extends { date: string }>(items: T[]) => items.filter(({ date }) => date >= first)
  return { ...seen, live, months: own, rows: inside(seen.rows), days: inside(seen.days), ...(own[0] < month ? {} : { pairs: [], then: '', asked: [seen.asked[0], ''], against: null }) }
}
const byName = (rule: Rule): Rule => (seen, known) => { const own = namedOf(seen); return own ? rule(own, known) : [] }

// ---------- the month against its workdays ----------
/** The first day that can miss a report. Somebody new was not there before the first one, which only a month before without any report can tell. */
export const beginOf = ({ months, month, rows }: Seen) => (months[0] < month ? rows[0]?.date ?? `${month}-01` : '')
/** The workdays of a month that are over, from that day on. since: " since Mon 16 Nov" when there were others before it. */
export function dueIn(seen: Seen, month: string) {
  const all = inMonth(seen.days, month).filter(({ target, date }) => target > 0 && date < seen.today), begin = beginOf(seen), due = all.filter(({ date }) => date >= begin)
  return { due, since: due.length && due.length < all.length ? ` since ${dayWords(begin, seen.today)}` : '' }
}
/** "in December", or the days since the first report. */
const daysAsked = (seen: Seen, month: string) => (dueIn(seen, month).since ? rangeWords(beginOf(seen), monthEnd(month) < seen.today ? monthEnd(month) : seen.today, seen.today) : `in ${monthName(month, seen.today)}`)
/** Workdays that are over and have no report, and whether they stand together. While the present month is shown the one before counts, too. */
const missing: Rule = seen => (seen.live ? seen.months.slice(-2) : [seen.month]).flatMap(month => {
  const { today, live, month: told, days, rows, sure } = seen, lacking = dueIn(seen, month).due, gaps = datesOf(lacking.filter(({ state }) => state === 'missing')), n = gaps.length
  if (!n || !sure(month)) return []
  const name = monthName(month, today), due = datesOf(lacking), first = due.indexOf(gaps[0])
  const together = gaps.every((date, i) => due[first + i] === date), last = rows[rows.length - 1]?.date ?? '', [day, often] = usual(gaps.map(date => String(weekday(date))))
  const text = n === 1 ? `${dayWords(gaps[0], today)} has no report`
    : n < 4 ? `${datesText(gaps, today)} have no report`
      : !inMonth(rows, month).length ? `Nothing is reported in ${name}${today.startsWith(month) ? ' yet' : ''}, ${plural(n, 'workday')}`
        : !together ? `${n} workdays of ${name} have no report${often >= n * 0.6 ? `, ${often} of them ${weekdayName(Number(day))}s` : ''}`
          // That is a word about today, so the days up to today belong to it.
          : live && last < gaps[0] && !days.some(({ state, date }) => state === 'missing' && date > gaps[n - 1]) ? `Nothing is reported since ${dayWords(last, today)}, ${plural(n, 'workday')}`
            : `${n} workdays in a row have no report, ${rangeWords(gaps[0], gaps[n - 1], today)}`
  return [tell('missing', month, 86 + Math.min(8, n) + (month === told ? 2 : 0), text, [`missing ${month}`], {
    value: n, tone: 'bad', days: gaps, settles: month === told ? ['total'] : [], ...(n > 1 ? { question: `Which days are missing ${daysAsked(seen, month)}?` } : { day: gaps[0] })
  })]
})

/** What is reported against what the workdays so far ask for. Today is not over, and a day without any report is another matter. */
const target: Rule = seen => {
  const { today, month, name, open, days, sure } = seen, past = inMonth(days, month).filter(({ date }) => date < today), { due, since } = dueIn(seen, month)
  const gaps = due.filter(({ state }) => state === 'missing'), short = due.filter(({ state }) => state === 'short'), asked = (list: typeof due) => list.reduce((all, { target }) => all + target, 0)
  if (!sure(month) || due.length === gaps.length) return []
  const by = sum(past) - asked(due), rest = by + asked(gaps), far = open ? ' so far' : '', out: Candidate[] = []
  if (rest <= -120 && short.length) {
    const lacks = short.map(({ date, target, minutes }) => ({ date, minutes: target - minutes })).sort((a, b) => b.minutes - a.minutes || a.date.localeCompare(b.date))
    // Three can be named. Of more only those that make most of it, when they are fewer than the rest.
    const few = short.length < 4 ? short.length : [1, 2, 3].find(count => count * 2 <= short.length && sum(lacks.slice(0, count)) >= sum(lacks) * 0.6), [day, often] = usual(short.map(({ date }) => String(weekday(date)))), weekly = often >= 3 && often >= short.length * 0.75
    const where = weekly ? `mostly on ${weekdayName(Number(day))}s` : !few ? `spread over ${short.length} days`
      : `${few < short.length ? 'most of it on' : 'because of'} ${datesText(datesOf(lacks.slice(0, few)).sort(), today)}`
    // Another day can make up for some of it. Then what is missing on these days is not what the month is behind, and both need a word.
    const lost = sum(lacks), made = lost + rest, days = weekly || short.length > 3 ? `${short.length} days of ${name}${weekly ? `, mostly ${weekdayName(Number(day))}s,` : ''}` : datesText(datesOf(short), today)
    const [only] = short, weight = 66 + Math.min(14, -rest / 120), same = { kind: 'hours' as const, tone: 'warn' as const, days: datesOf(short), settles: ['over', 'total', ...(weekly ? [`weekday ${day}`] : [])] }
    out.push(short.length === 1
      ? tell('short', month, weight, `${dayWords(only.date, today)} has only ${clock(only.minutes)}, ${clock(lacks[0].minutes)} below the target`, ['short'], { ...same, value: lacks[0].minutes, day: only.date })
      : tell('short', month, weight, `${gaps.length ? `Besides the missing ${gaps.length > 1 ? 'days' : 'day'}, ` : ''}${made > 0 ? `${days} miss ${clock(lost)}, other days make up ${clock(made)} of it` : `${name} is ${clock(lost)} below the target${far}, ${where}`}`, ['short'], {
        ...same, value: lost, question: `Which days are too short ${daysAsked(seen, month)}?`
      }))
  }
  if (by >= Math.max(240, asked(due) * 0.05)) {
    const off = sum(past.filter(({ target }) => !target)), why = off >= by ? `, because of ${clock(off)} on days off` : off >= by / 2 ? `, ${clock(off)} of it on days off` : ''
    out.push(tell('over', month, 44 + Math.min(14, by / 120), `${name} is ${clock(by)} above the target${far}${why}`, ['over', 'total'], {
      value: by, kind: 'hours', settles: why ? ['off'] : [], question: `Which days had overtime in ${name}?`, days: datesOf(past.filter(({ minutes, target }) => minutes > target))
    }))
  }
  if (!gaps.length && !open && rest > -120)
    out.push(tell('complete', month, 26, `All ${due.length} workdays${since || ` of ${name}`} have a report`, [`missing ${month}`], { value: due.length, tone: 'good', question: `Hours by day in ${name}` }))
  return out
}

const total: Rule = seen => {
  const [pair] = seen.pairs, is = pair ? sum(pair.now) : 0, was = pair ? sum(pair.then) : 0, by = is - was
  return !is || !was || !moved(seen, sum, 0.1) ? [] : [tell('total', '', 44 + Math.min(16, percent(Math.abs(by), was) / 2), `${clock(is)} in ${seen.soFar}, ${clock(Math.abs(by))} ${by < 0 ? 'less' : 'more'} than in ${seen.then}`, ['total'], {
    value: is, before: was, kind: 'hours', question: compared(seen)
  })]
}

// ---------- whom the hours went to ----------
const outside = (rows: InsightRow[]) => rows.filter(row => row.category !== 'internal' && row.customer !== NOBODY && !isLeave(row))
const own = (rows: InsightRow[]) => rows.filter(row => row.category === 'internal' && !isLeave(row))

/** The three months up to this one, when each is a clear step further than the one before. An open month cannot say that yet. */
function course({ open, months, month, days, rows, today }: Seen, hoursOf: (rows: InsightRow[]) => number) {
  const three = months.slice(0, months.indexOf(month) + 1).slice(-3)
  if (open || three.length < 3) return ''
  const hours = three.map(name => hoursOf(inMonth(rows, name))), perDay = three.map((name, i) => hours[i] / Math.max(1, inMonth(days, name).filter(({ target }) => target > 0).length))
  const climbs = ([a, b, c]: number[]) => a > 0 && b >= a * 1.15 && c >= b * 1.15, every = (test: typeof climbs) => test(hours) && test(perDay)
  const way = every(climbs) ? 'grew' : every(list => climbs([...list].reverse())) ? 'fell' : ''
  return way && `${way} from ${clock(hours[0])} in ${monthName(three[0], today)} to ${clock(hours[1])} in ${monthName(three[1], today)} and ${clock(hours[2])} in ${monthName(three[2], today)}`
}

/** The biggest customer and how its part moved, and the two that changed the most in hours. */
const customers: Rule = (seen, { shown }) => {
  const { pairs: [pair], now, then, soFar, months, month } = seen, [top, next] = ranked(outside(now), customerKey), out: Candidate[] = []
  const of = (key: string) => (rows: InsightRow[]) => sum(rows.filter(row => customerKey(row) === key)), part = (key: string) => (rows: InsightRow[]) => percent(of(key)(rows), sum(rows))
  if (top && sum(now) >= ENOUGH && groupBy(now, customerKey).size > 1) {
    const { key, items: [who] } = top, is = part(key)(now), was = pair && sum(pair.then) >= ENOUGH ? part(key)(pair.then) : null
    const jumped = was !== null && held(seen, ({ now, then }) => Math.abs(part(key)(now) - part(key)(then)) >= 10)
    if (is >= 40 || jumped || (is >= 30 && top.minutes >= (next?.minutes ?? 0) * 1.5)) out.push(tell('share', key, 40 + (is - 40) / 2 + (jumped ? Math.abs(is - was!) / 2 : 0),
      `${customerName(who, shown)} took ${is}% of ${soFar}${shareBefore(is, was, then)}`, [`customer ${key}`], {
        value: is, before: was, kind: 'percent', who: theCustomer(who), settles: moved(seen, of(key), 0.3) ? [`moved ${key}`] : [], question: byCustomer(seen)
      }))
  }
  // Somebody who has gone quiet is told with the day of the last report instead.
  const gone = (key: string) => seen.live && silence(seen, seen.rows.filter(row => customerKey(row) === key)) !== null
  const changes = !pair ? [] : ranked(outside([...pair.now, ...pair.then]), customerKey).filter(({ key }) => moved(seen, of(key), 0.3)).map(({ key, items: [who] }) => ({ key, who, is: of(key)(pair.now), was: of(key)(pair.then) })).filter(({ key, is }) => is > 0 || !gone(key))
  for (const { key, who, is, was } of changes.sort((a, b) => Math.abs(b.is - b.was) - Math.abs(a.is - a.was)).slice(0, 2)) {
    const name = customerName(who, shown), way = course(seen, of(key)), three = months.slice(0, months.indexOf(month) + 1).slice(-3)
    out.push(tell('change', key, 44 + Math.min(22, Math.abs(is - was) / 75), way ? `${name} ${way}` : went(name, is, was, seen), [`customer ${key}`, `moved ${key}`], {
      value: is, before: was, kind: 'hours', who: theCustomer(who), question: way ? `Show ${shown(who.customer)} by month since ${monthName(three[0], seen.today)}` : compared(seen, shown(who.customer))
    }))
  }
  return out
}

/** "nothing from July to November": the months before the told one, as far as they are known. Nobody here knows what was before them. */
const nothingFrom = ({ months, month, today }: Seen) => `nothing from ${monthName(months[0], today)} to ${monthName(months[months.indexOf(month) - 1], today)}`
/** Customers without a report in all the known months before, and those that come back after a gap that is long for them. */
const arrivals: Rule = (seen, { shown }) => ranked(outside(seen.now), customerKey).flatMap(({ key, items, minutes }) => {
  const { today, open, month, name, soFar, months, rows } = seen, [who] = items, first = who.date, earlier = rows.filter(row => row.date < `${month}-01` && customerKey(row) === key), before = datesOf(earlier), last = before[before.length - 1], far = open ? ' so far' : ''
  const rest = { value: minutes, kind: 'hours' as const, who: theCustomer(who), days: datesOf(items), question: `What did I do for ${shown(who.customer)} in ${name}?` }
  if (!last) return minutes < 240 || months.indexOf(month) < 3 ? [] : [tell('new', key, 58 + Math.min(12, minutes / 120), `${customerName(who, shown)} took ${clock(minutes)} in ${soFar}, ${nothingFrom(seen)}`, [`customer ${key}`], { ...rest, before: 0 })]
  const gap = between(last, first), worked = datesOf(rows.filter(row => row.date > last && row.date < first && !isLeave(row))).length
  return gap < 28 || worked < SILENT || gap < 2 * Math.max(0, ...steps(before)) || minutes < 120 || sum(earlier) < 240 ? [] : [
    tell('back', key, 54 + Math.min(13, minutes / 120), `${customerName(who, shown)} came back on ${dayWords(first, today)} after ${Math.floor(gap / 7)} weeks, ${clock(minutes)}${far}`, [`customer ${key}`], rest)
  ]
})

/** Somebody or something that was there week after week and has had nothing for two weeks of work. The silence is long for them, too. */
function silence({ today, months, rows, now }: Seen, items: InsightRow[]) {
  // As long as nothing at all is reported in a month, everything lies still in it.
  if (!now.length) return null
  const dates = datesOf(items), last = dates[dates.length - 1], from = shiftDay(last, 1 - REGULAR), recent = items.filter(({ date }) => date >= from)
  const since = datesOf(rows.filter(row => row.date > last && !isLeave(row))).length, regular = distinct(recent.map(({ date }) => weekOf(date))).length >= 5 && sum(recent) >= 720
  const quiet = between(last, today), long = since >= SILENT && quiet >= 2 * Math.max(...steps(datesOf(recent))) && quiet <= SETTLED
  return long && regular && from >= `${months[0]}-01` ? { last, from, minutes: sum(recent) } : null
}
const quiet: Rule = (seen, { shown }) => (!seen.live ? [] : ranked(outside(seen.rows), customerKey).flatMap(({ key, items }) => {
  const [who] = items, found = silence(seen, items)
  return found ? [tell('quiet', key, 50 + Math.min(14, found.minutes / 300), `Nothing for ${customerName(who, shown)} since ${dayWords(found.last, seen.today)}, ${clock(found.minutes)} in the eight weeks before`, [`customer ${key}`], {
    settles: distinct(items.map(taskKey)).map(key => `task ${key}`), value: 0, before: found.minutes, kind: 'hours', who: theCustomer(who), days: [found.last], question: `Show ${shown(who.customer)} by week since ${monthName(found.from.slice(0, 7), seen.today)}`
  })] : []
}))
const work = (rows: InsightRow[]) => rows.filter(row => row.task?.trim() && !row.meeting && !isLeave(row))
const idle: Rule = (seen, { shown }) => (!seen.live ? [] : ranked(work(outside(seen.rows)), taskKey).flatMap(({ key, items }) => {
  const [who] = items, found = silence(seen, items)
  if (!found) return []
  const whole = sum(seen.rows.filter(row => customerKey(row) === customerKey(who) && row.date >= found.from && row.date <= found.last))
  return [tell('idle', key, 42 + Math.min(14, found.minutes / 300), `Nothing on ${taskName(who, shown, seen.twins)} since ${dayWords(found.last, seen.today)}, ${clock(found.minutes)} in the eight weeks before`, [`task ${key}`, ...(found.minutes >= whole * 0.8 ? [`customer ${customerKey(who)}`] : [])], {
    value: 0, before: found.minutes, kind: 'hours', who: theTask(who), days: [found.last], question: `Show ${taskAsked(who, shown, seen.twins)} by week since ${monthName(found.from.slice(0, 7), seen.today)}`
  })]
}))

const internal: Rule = seen => {
  const { pairs: [pair], now, soFar, then } = seen, part = (rows: InsightRow[]) => percent(sum(own(rows)), sum(rows)), is = part(now), was = pair && sum(pair.then) >= ENOUGH ? part(pair.then) : null
  const jumped = was !== null && held(seen, ({ now, then }) => Math.abs(part(now) - part(then)) >= 10)
  if (sum(now) < ENOUGH || Math.max(sum(own(now)), pair ? sum(own(pair.then)) : 0) < DAY || !(is >= 20 || jumped)) return []
  return [tell('internal', '', 42 + is / 5 + (jumped ? Math.abs(is - was!) / 3 : 0), `${sum(own(now)) ? `Internal work took ${is}% of` : 'No internal work in'} ${soFar}${shareBefore(is, was, then)}`, ['internal'], { value: is, before: was, kind: 'percent', question: byCustomer(seen) })]
}
/** Hours that belong to no customer although they are not internal: their task is not known. */
const nobody: Rule = ({ now, name, soFar }) => {
  const rows = now.filter(row => row.category === 'unknown' && !isLeave(row)), minutes = sum(rows), part = percent(minutes, sum(now))
  return minutes < 120 || part < 5 ? [] : [tell('nobody', '', 60 + Math.min(14, part / 2), `${clock(minutes)} of ${soFar} belong to no customer`, ['nobody'], { value: minutes, kind: 'hours', tone: 'warn', days: datesOf(rows), question: `Hours by customer in ${name}` })]
}

// ---------- the work itself ----------
/** The task that took the most, when it clearly did. */
const matter: Rule = ({ now, open, soFar, months, month, today, twins }, { shown }) => {
  const [top, next] = ranked(work(outside(now)), taskKey), all = sum(now), is = top ? percent(top.minutes, all) : 0
  if (!next || top.minutes < 2 * DAY || is < 25 || top.minutes < next.minutes * 1.5) return []
  const { key, items, minutes } = top, [who] = items, customer = sum(now.filter(row => customerKey(row) === customerKey(who))), days = datesOf(items), half = is >= 50, name = taskName(who, shown, twins)
  return [tell('matter', key, 30 + is * 0.3, half ? `${name} took ${is}% of ${soFar}, ${clock(minutes)}` : `${name} ${open ? 'is' : 'was'} the biggest task of ${soFar}, ${clock(minutes)} on ${plural(days.length, 'day')}`, [`task ${key}`, ...(minutes >= customer * 0.85 ? [`customer ${customerKey(who)}`] : [])], {
    value: half ? is : minutes, kind: half ? 'percent' : 'hours', who: theTask(who), days, question: `Show ${taskAsked(who, shown, twins)} by week since ${monthName(months[Math.max(0, months.indexOf(month) - 2)], today)}`
  })]
}
/** A task with much more or less than before, when its customer as a whole is not: the work moved inside it. */
const shift: Rule = (seen, { shown }) => {
  const { pairs: [pair], live, rows } = seen, of = (key: string) => (rows: InsightRow[]) => sum(work(rows).filter(row => taskKey(row) === key))
  const changes = !pair ? [] : ranked(work(outside([...pair.now, ...pair.then])), taskKey).filter(({ key }) => moved(seen, of(key), 0.5)).map(({ key, items: [who] }) => ({ key, who, is: of(key)(pair.now), was: of(key)(pair.then) }))
  const [top] = changes.filter(({ key, is }) => is > 0 || !live || !silence(seen, work(rows).filter(row => taskKey(row) === key))).sort((a, b) => Math.abs(b.is - b.was) - Math.abs(a.is - a.was))
  if (!top) return []
  const { key, who, is, was } = top
  return [tell('shift', key, 40 + Math.min(20, Math.abs(is - was) / 90), went(taskName(who, shown, seen.twins), is, was, seen, 'on'), [`task ${key}`, `moved ${customerKey(who)}`], {
    value: is, before: was, kind: 'hours', who: theTask(who), question: compared(seen, `${taskAsked(who, shown, seen.twins)}${isPart(who, seen.twins) ? ' by task' : ''}`)
  })]
}
/** Work that was not there in all the known months before, for a customer who was. */
const fresh: Rule = (seen, { shown }) => (seen.months.indexOf(seen.month) < 3 ? [] : ranked(work(outside(seen.now)), taskKey).flatMap(({ key, items, minutes }) => {
  const { rows, name, soFar, month, twins } = seen, [who] = items, before = rows.filter(row => row.date < `${month}-01`)
  if (minutes < DAY || before.some(row => taskKey(row) === key) || !before.some(row => customerKey(row) === customerKey(who))) return []
  return [tell('fresh', key, 46 + Math.min(18, minutes / 100), `${taskName(who, shown, twins)} took ${clock(minutes)} in ${soFar}, ${nothingFrom(seen)}`, [`task ${key}`], {
    value: minutes, before: 0, kind: 'hours', who: theTask(who), days: datesOf(items), question: `Show reports for ${taskAsked(who, shown, twins)} in ${name}`
  })]
}))
/** A project reaches its next hundred hours. Four weeks without it before speak for a new one, but older hours can be there, so the month is named from which they count. */
const passed: Rule = ({ now, rows, months, month, today }, { shown }) => ranked(outside(now), projectKey).flatMap(({ key, items, minutes }) => {
  const [who] = items, earlier = rows.filter(row => row.date < `${month}-01` && projectKey(row) === key), before = sum(earlier), mark = Math.floor((before + minutes) / 6000) * 6000, first = (earlier[0] ?? who).date
  if (!mark || before >= mark || between(`${months[0]}-01`, first) < 28) return []
  let left = mark - before
  const { date } = items.find(row => (left -= row.minutes) <= 0)!
  return [tell('passed', key, 36 + Math.min(8, mark / 6000), `${projectName(who, shown)} passed ${clock(mark)} on ${dayWords(date, today)}, counted since ${monthName(months[0], today)}`, [`passed ${key}`], {
    value: mark, kind: 'hours', who: theProject(who), days: [date], question: `Show ${projectAsked(who, shown)} by month since ${monthName(months[0], today)}`
  })]
})
/** The longest run of workdays on which most of the day went to one task. A day without a report ends it. */
const block: Rule = ({ days, rows, month, today, twins }, { shown }) => {
  const byDay = groupBy(work(rows), ({ date }) => date), runs: { key: string; who: Place; dates: string[] }[] = []
  for (const { date, minutes } of days.filter(({ target, minutes, date }) => target > 0 && (minutes > 0 || date < today))) {
    const [main] = ranked(byDay.get(date) ?? [], taskKey), key = main && main.minutes * 2 >= minutes ? main.key : '', last = runs[runs.length - 1]
    if (last?.key === key) last.dates.push(date)
    else runs.push({ key, who: main?.items[0] ?? { customer: '', project: '' }, dates: [date] })
  }
  const [best] = runs.filter(({ key, dates }) => key && dates[dates.length - 1].startsWith(month)).sort((a, b) => b.dates.length - a.dates.length), n = best?.dates.length ?? 0
  return n < 5 ? [] : [tell('block', best.key, 38 + Math.min(16, n), `${n} workdays in a row went mostly to ${taskName(best.who, shown, twins)}, ${rangeWords(best.dates[0], best.dates[n - 1], today)}`, [`task ${best.key}`], {
    value: n, who: theTask(best.who), days: best.dates, question: `Hours by day ${rangeWords(best.dates[0], best.dates[n - 1], today)}`
  })]
}
const said = ({ comment }: InsightRow) => plainText(comment ?? '').replace(/\s+/g, ' ').trim()
/** Words that stand in for a comment. */
const HOLLOW = new Set(labelWords('שוטף שוטפת כללי כללית שונות עבודה המשך ongoing routine misc general various work continue continued cont'))
const isHollow = (text: string) => { const words = labelWords(text); return words.length > 0 && words.every(word => HOLLOW.has(word)) }
/** A meeting has the same name every week. */
const MEETING = /(?<!\p{L})(?:meetings?|sync|stand-?up|daily|weekly|status|פגיש(?:ה|ת|ות)|ישיב(?:ה|ת|ות)|סטטוס|דיילי|סינק)(?!\p{L})/iu
/** Reports that do not say what was done. Where the comments are not known nothing is said. */
const blank: Rule = ({ now, name }) => {
  const known = now.filter(row => row.comment !== undefined && !isLeave(row)), empty = known.filter(row => !said(row)), hollow = known.filter(row => isHollow(said(row))), n = empty.length + hollow.length
  if (n < 4 || n < known.length * 0.1) return []
  const words = ranked(hollow, row => fold(said(row))).sort((a, b) => b.items.length - a.items.length).map(({ items: [row] }) => quoted(said(row)))
  const text = !hollow.length ? 'have no comment' : empty.length ? 'do not say what was done' : words.length > 2 ? `say only ${words[0]}, ${words[1]} or the like` : `say only ${words.join(' or ')}`
  return [tell('blank', '', 50 + Math.min(16, percent(n, known.length) / 4), `${n} of ${known.length} reports in ${name} ${text}`, ['blank'], {
    value: n, tone: 'warn', days: datesOf([...empty, ...hollow]).sort(), question: hollow.length && !empty.length && words.length === 1 ? `Show reports with "${said(hollow[0])}" in ${name}` : `Show the reports of ${name}`
  })]
}
/** Up to six words of a comment, for a question that finds it again. Words in quotes would end the question early. */
const findable = (text: string) => { const few = text.split(' ').slice(0, 6).join(' '); return /["“”״]/.test(few) ? '' : few }
const byWords = (rows: InsightRow[]) => ranked(rows.filter(row => said(row) && !isLeave(row)), row => fold(said(row)))
const isMeeting = ({ items }: { items: InsightRow[] }) => items.filter(row => row.meeting || MEETING.test(said(row))).length * 2 > items.length
/** The same words on report after report. */
const same: Rule = ({ now, name }) => {
  const [top] = byWords(now).filter(group => !isMeeting(group) && !isHollow(said(group.items[0])) && datesOf(group.items).length >= 5 && group.minutes >= DAY)
  if (!top) return []
  const { key, items, minutes } = top, text = said(items[0]), words = findable(text)
  return [tell('same', key, 42 + Math.min(14, items.length), `${quoted(text)} stands on ${items.length} reports in ${name}, ${clock(minutes)} in all`, [`words ${key}`], {
    value: items.length, days: datesOf(items), question: words ? `Show reports with "${words}" in ${name}` : `Show the reports of ${name}`
  })]
}
/** What a meeting that comes again and again has taken in all the known months. */
const ritual: Rule = ({ rows, months, month, today }) => {
  const [top] = byWords(rows.filter(row => row.date.slice(0, 7) <= month)).filter(group => isMeeting(group) && datesOf(group.items).length >= 8 && group.minutes >= 12 * 60 && inMonth(group.items, month).length > 0 && findable(said(group.items[0])))
  if (!top || months.indexOf(month) < 2) return []
  const { key, items, minutes } = top, text = said(items[0]), since = monthName(months[0], today)
  return [tell('ritual', key, 34 + Math.min(10, minutes / 300), `${quoted(text)} has taken ${clock(minutes)} since ${since}, on ${plural(datesOf(items).length, 'day')}`, [`words ${key}`], {
    value: minutes, kind: 'hours', days: datesOf(items), question: `Show reports with "${findable(text)}" since ${since}`
  })]
}
/** The same task, length and words twice on one day. That can be true, and it is what a report looks like that was sent twice. */
const twice: Rule = ({ now, name, today, twins }, { shown }) => {
  const same = ranked(now.filter(row => row.minutes >= 60 && said(row) && !isHollow(said(row))), row => [row.date, taskKey(row), row.minutes, fold(said(row)), row.from ?? '', row.to ?? ''].join('\u0000')).filter(({ items }) => items.length > 1)
  const [first] = same, more = sum(same.flatMap(({ items }) => items.slice(1))), days = datesOf(same.map(({ items: [row] }) => row)).sort()
  return !first ? [] : [tell('twice', '', 62 + Math.min(10, more / 120), same.length > 1 ? `${same.length} reports in ${name} are there twice, ${clock(more)} in all` : `The same report is there ${first.items.length > 2 ? `${first.items.length} times` : 'twice'} on ${dayWords(days[0], today)}: ${taskName(first.items[0], shown, twins)}, ${clock(first.items[0].minutes)}`, ['twice'], {
    value: same.length > 1 ? same.length : first.items[0].minutes, kind: same.length > 1 ? 'count' : 'hours', tone: 'warn', days, who: same.length > 1 ? null : theTask(first.items[0]), ...(days.length > 1 ? { question: `Show the reports of ${name}` } : { day: days[0] })
  })]
}

// ---------- the days ----------
/** One weekday that is always shorter or longer than the others, against what each of them asks for. */
const weekdays: Rule = ({ days, months, today, sure }) => {
  const all = days.filter(({ target, minutes, date }) => target > 0 && minutes > 0 && date < today && sure(date.slice(0, 7))), over = ({ minutes, target }: (typeof all)[number]) => minutes - target
  const [best] = [0, 1, 2, 3, 4].flatMap(day => {
    const mine = all.filter(({ date }) => weekday(date) === day), others = all.filter(({ date }) => weekday(date) !== day)
    if (mine.length < 8 || others.length < 20) return []
    const base = mean(others.map(over)), by = mean(mine.map(over)) - base, alike = mine.filter(one => Math.sign(by) * (over(one) - base) >= 30).length
    return Math.abs(by) >= 60 && alike >= mine.length * 0.75 ? [{ day, by, is: mean(mine.map(({ minutes }) => minutes)), rest: mean(others.map(({ minutes }) => minutes)) }] : []
  }).sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
  if (!best) return []
  const { day, by, is, rest } = best, since = monthName(months[0], today)
  return [tell('weekday', String(day), 48 + Math.min(16, Math.abs(by) / 10), `${weekdayName(day)}s have ${clock(is)} on average since ${since}, the other days ${clock(rest)}`, [`weekday ${day}`], { value: Math.round(is), kind: 'hours', question: `Hours by weekday since ${since}` })]
}
/** Days far longer than a usual one, and how many of them in a row. A workday without a report ends it. */
const long: Rule = ({ days, month, name, today }) => {
  const worked = days.filter(({ target, minutes, state }) => target > 0 && minutes > 0 && state !== 'today'), typical = worked.length >= 20 ? middle(worked.map(({ minutes }) => minutes)) : Infinity
  const mine = inMonth(worked, month), isLong = ({ minutes }: { minutes: number }) => minutes >= Math.max(600, typical + 90), all = mine.filter(isLong), runs: SeenDay[][] = [[]]
  for (const day of inMonth(days, month).filter(({ target, state }) => target > 0 && state !== 'today')) if (isLong(day)) runs[runs.length - 1].push(day); else runs.push([])
  const run = runs.sort((a, b) => b.length - a.length)[0], row = run.length >= 3
  if (!row && (all.length < 4 || all.length < mine.length / 4)) return []
  const list = row ? run : all, n = list.length, least = clock(Math.min(...list.map(({ minutes }) => minutes))), when = rangeWords(list[0].date, list[n - 1].date, today)
  return [tell('long', month, 52 + Math.min(18, n * 2), row ? `${n} days in a row had ${least} or more, ${when}` : `${n} days of ${name} had ${least} or more, ${clock(typical)} is usual`, ['long'], {
    value: n, days: datesOf(list), question: row ? `Hours by day ${when}` : `Hours by day in ${name}`
  })]
}
/** The longest month, week or day of the known months. Three earlier ones make it a record. */
const record: Rule = ({ days, months, month, name, open, today }) => {
  const at = months.indexOf(month), since = monthName(months[0], today), start = `${month}-01`, out: Candidate[] = []
  if (at < 3) return out
  const top = (list: number[]) => Math.max(0, ...list), hours = (month: string) => sum(inMonth(days, month)), perDay = (month: string) => hours(month) / Math.max(1, inMonth(days, month).filter(({ target }) => target > 0).length)
  const earlier = months.slice(0, at), whole = hours(month)
  if (!open && whole >= top(earlier.map(hours)) * 1.05 && perDay(month) >= top(earlier.map(perDay)) * 1.03 && whole >= 140 * 60)
    out.push(tell('record', month, 52, `${name} is the longest month since ${since}, ${clock(whole)}`, ['record', 'over', 'total'], { value: whole, before: top(earlier.map(hours)), kind: 'hours', question: `Hours by month since ${since}` }))
  const weeks = ranked(days.filter(({ date }) => weekOf(date) >= months[0]), ({ date }) => weekOf(date)), inside = weeks.filter(({ items }) => items[items.length - 1].date >= start && items[0].date.startsWith(month)), [week] = inside
  const others = top(weeks.filter(({ items }) => items[items.length - 1].date < start).map(({ minutes }) => minutes))
  if (week && week.minutes >= 50 * 60 && week.minutes >= others * 1.1) {
    const span = rangeWords(week.key, shiftDay(week.key, 6), today)
    out.push(tell('record', week.key, 50, `${span} was the longest week since ${since}, ${clock(week.minutes)}`, ['record', 'long'], { value: week.minutes, before: others, kind: 'hours', days: datesOf(week.items), question: `Hours by day ${span}` }))
  }
  const day = [...inMonth(days, month)].sort((a, b) => b.minutes - a.minutes)[0], longest = top(days.filter(({ date }) => date < start).map(({ minutes }) => minutes))
  if (day && day.minutes >= 660 && day.minutes >= longest + 60) out.push(tell('record', day.date, 48, `${dayWords(day.date, today)} was the longest day since ${since}, ${clock(day.minutes)}`, ['record', 'long'], { value: day.minutes, before: longest, kind: 'hours', day: day.date, days: [day.date] }))
  return out
}
const off: Rule = ({ days, month, name, today, sure }) => {
  const list = inMonth(days, month).filter(({ date, target, minutes }) => !target && minutes > 0 && (weekday(date) > 4 || sure(month))), n = list.length, minutes = sum(list)
  return minutes < 240 ? [] : [tell('off', month, 38 + Math.min(14, n * 2), n > 1 ? `${n} days off in ${name} have reports, ${clock(minutes)} in all` : `${dayWords(list[0].date, today)} was a day off and has ${clock(minutes)}`, ['off'], {
    value: n > 1 ? n : minutes, kind: n > 1 ? 'count' : 'hours', days: datesOf(list), ...(n > 1 ? { question: `Which days had overtime in ${name}?` } : { day: list[0].date })
  })]
}
/** Many customers on one day. */
const switching: Rule = seen => {
  const { now, then, soFar, name, pairs: [pair], today } = seen
  const perDay = (rows: InsightRow[]) => [...groupBy(outside(rows), ({ date }) => date)].map(([date, rows]) => ({ date, count: new Set(rows.map(customerKey)).size })), often = (rows: InsightRow[]) => Math.round(mean(perDay(rows).map(({ count }) => count)) * 10) / 10
  const days = perDay(now), is = days.length >= 8 ? often(now) : 0, was = pair && perDay(pair.then).length >= 8 ? often(pair.then) : null, jumped = was !== null && held(seen, ({ now, then }) => often(now) - often(then) >= 1)
  if (is >= 3 || (is >= 2.5 && jumped)) return [tell('switching', '', 42 + is * 3 + (jumped ? 6 : 0), `${decimal(is)} customers a day in ${soFar}${was === null ? '' : `, ${decimal(was)} in ${then}`}`, ['switching'], { value: is, before: was, kind: 'number', question: `Hours by day in ${name}` })]
  const [most] = [...days].sort((a, b) => b.count - a.count)
  return !most || most.count < 5 ? [] : [tell('switching', '', 40 + most.count, `${dayWords(most.date, today)} had ${most.count} customers`, ['switching'], { value: most.count, day: most.date, days: [most.date] })]
}

// ---------- what else is known ----------
/** How much of the time went to meetings. Without the calendar of a month nobody knows it. */
const meetings: Rule = seen => {
  const { now, then, soFar, pairs: [pair], months, month, rows, dataOf, today } = seen, met = (rows: InsightRow[]) => rows.filter(({ meeting }) => meeting), part = (rows: InsightRow[]) => percent(sum(met(rows)), sum(rows))
  if (!dataOf(month)!.calendar || sum(now) < ENOUGH) return []
  const three = months.slice(0, months.indexOf(month) + 1).slice(-3), parts = three.map(name => part(inMonth(rows, name))), known = three.length === 3 && three.every(name => dataOf(name)!.calendar && sum(inMonth(rows, name)) >= ENOUGH)
  const grew = known && [1, 2].every(i => parts[i] >= parts[i - 1] + 4), was = pair && dataOf(recentMonths(month, 2)[1])!.calendar && sum(pair.then) >= ENOUGH ? part(pair.then) : null, is = part(now)
  const jumped = was !== null && held(seen, ({ now, then }) => Math.abs(part(now) - part(then)) >= 8)
  if (Math.max(sum(met(now)), pair ? sum(met(pair.then)) : 0) < 180 || !(is >= 25 || grew || jumped)) return []
  const text = grew ? `grew from ${parts[0]}% in ${monthName(three[0], today)} to ${parts[1]}% in ${monthName(three[1], today)} and ${is}% in ${soFar}` : `${sum(met(now)) ? `took ${is}% of` : 'in'} ${soFar}${shareBefore(is, was, then)}`
  return [tell('meetings', '', 44 + Math.max(0, is - 25) / 2 + (jumped ? Math.abs(is - was!) / 2 : 0) + (grew ? 4 : 0), `${sum(met(now)) ? 'Meetings' : 'No meetings'} ${text}`, ['meetings'], { value: is, before: grew ? parts[1] : was, kind: 'percent', question: `How many hours in meetings by month since ${monthName(months[0], today)}?` })]
}
const unreported: Rule = ({ today, live, month }, { open }) => {
  const list = (open ?? []).filter(({ date, minutes }) => minutes > 0 && date <= today && (live ? date >= month : date.startsWith(month))).sort((a, b) => a.date.localeCompare(b.date)), n = list.length, minutes = sum(list)
  if (minutes < 60) return []
  const [{ date, subject }] = list, first = date.slice(0, 7), within = inMonth(list, first).length === n
  return [tell('open', '', 66 + Math.min(12, minutes / 60), n > 1 ? `${n} meetings are not reported, ${clock(minutes)} in all` : `${subject.trim() ? quoted(subject.trim()) : 'A meeting'} on ${dayWords(date, today)} is not reported, ${clock(minutes)}`, ['open'], {
    value: n > 1 ? n : minutes, kind: n > 1 ? 'count' : 'hours', tone: 'warn', days: datesOf(list), ...(n > 1 ? { question: `Which meetings are not reported ${within ? 'in' : 'since'} ${monthName(first, today)}?` } : { day: date })
  })]
}
/** The goals of the month that fall behind, are far over, or ask for more hours than there are. */
const goals: Rule = (seen, { goals, shown }) => {
  const { today, data, month, open, name } = seen, list = (goals && goalsFor(data, today, goals)) || [], sure = isNameless(seen, month) ? [] : list, out: Candidate[] = [], gap = (goal: (typeof list)[number]) => (open ? goal.expected : goal.target) - goal.actual, question = open ? 'How are my goals?' : `How are my goals in ${name}?`
  const behind = sure.filter(goal => goal.status === 'Behind' && gap(goal) >= Math.max(120, goal.target * 0.05)).sort((a, b) => gap(b) - gap(a)), [first, second] = behind
  if (first) {
    const who = projectName(first, shown), less = clock(gap(first)), text = behind.length > 2 ? `${behind.length} goals ${open ? 'are' : 'were'} behind, ${who} the most with ${less}`
      : `${behind.length < 2 && !first.actual ? `Nothing for ${who} ${open ? `yet, ${less} of its goal are due` : `in ${name}, its goal was ${less}`}` : `${who} is ${less} ${open ? 'behind' : 'below'} its goal${open ? '' : ` of ${name}`}`}${second ? `, ${projectName(second, shown)} ${clock(gap(second))}` : ''}`
    out.push(tell('goals', 'behind', 74 + Math.min(12, gap(first) / 90), text, ['goals behind'], { value: gap(first), kind: 'hours', tone: 'warn', who: theProject(first), question }))
  }
  const [far] = sure.filter(({ actual, target }) => target > 0 && actual - target >= Math.max(240, target * 0.1)).sort((a, b) => b.actual - b.target - (a.actual - a.target))
  if (far) out.push(tell('goals', 'over', 42 + Math.min(10, (far.actual - far.target) / 120), `${projectName(far, shown)} is ${clock(far.actual - far.target)} over its goal of ${clock(far.target)}`, ['goals over'], { value: far.actual - far.target, kind: 'hours', who: theProject(far), question }))
  const all = Math.round(list.filter(({ status }) => status !== 'Starts later').reduce((all, goal) => all + goal.percent, 0))
  if (all > 100) out.push(tell('goals', 'sum', 46, `The goals of ${name} add up to ${all}% of the hours`, ['goals sum'], { value: all, kind: 'percent', question }))
  return out
}
/** Caps that are used up, or will be soon at the present pace. A full one that nobody works on any more is no news. */
const caps: Rule = (seen, { caps, closed = [], shown }) => (!seen.live || !caps ? [] : caps.flatMap(cap => {
  const { today, months, rows, twins, dataOf } = seen, { customer, project, task, id, minutes: limit, used, recent, created = '' } = cap
  if (used === null || !(limit > 0)) return []
  const holidays = new Set([...closed, ...months.flatMap(month => [...dataOf(month)!.holidays, ...dataOf(month)!.days.filter(day => day.isHoliday).map(day => day.date.slice(0, 10))])])
  const mine = rows.filter(row => (id ? row.missionId === id : task ? taskKey(row) === taskKey(cap) : projectKey(row) === projectKey(cap))), days = recent ?? paceWindow(today, holidays), start = created > days.from ? created : days.from
  // The own pace is known only as far back as the months are, with all of their names.
  const lately = recent ? recent.minutes : days.from >= `${months[0]}-01` && !months.some(month => month >= days.from.slice(0, 7) && isNameless(seen, month)) ? sum(mine.filter(({ date }) => date >= start && date <= days.to)) : 0, pace = paceOf(lately, days, holidays, start)
  const end = capForecast({ cap: limit, used, today, closed: holidays, doneToday: sum(mine.filter(({ date }) => date === today)), pace: pace?.minutes ?? 0 })
  const key = task ? `${taskKey(cap)}` : projectKey(cap), name = task ? taskName(cap, shown, twins) : projectName(cap, shown), asked = task ? taskAsked(cap, shown, twins) : projectAsked(cap, shown)
  const say = (weight: number, text: string, value: number, tone: Found['tone'], days: string[] = []) => [tell('cap', key, weight, `${name} ${text}`, [`cap ${key}`], { value, kind: 'hours', tone, settles: task ? [] : [`passed ${key}`], who: theTask({ customer, project, task }), days, question: `How much of the cap is left for ${asked}?` })]
  if (end.kind === 'used') return !pace ? [] : end.over ? say(90 + Math.min(6, end.over / 600), `is ${clock(end.over)} over its cap of ${clock(limit)}`, end.over, 'bad') : say(88, `has used up its cap of ${clock(limit)}`, 0, 'bad')
  const away = end.kind === 'until' ? between(today, end.date) : Infinity
  return end.kind !== 'until' || away > 45 ? [] : say(86 - away / 2, `reaches its cap of ${clock(limit)} around ${rangeWords(end.date, end.date, today)} at ${recent ? 'this' : 'your'} pace, ${clock(end.left)} are left`, end.left, 'warn', [end.date])
}))
/** Hours on days that are still to come: a plan, or a slip of the pen. */
const ahead: Rule = ({ live, today, dataOf }, { entries }) => {
  const later = !live ? [] : Object.keys(entries).flatMap(month => dataOf(month)?.rows ?? []).filter(row => row.date > today && row.minutes > 0 && !isLeave(row)), dates = datesOf(later).sort(), minutes = sum(later)
  return minutes < 120 ? [] : [tell('ahead', '', 46 + Math.min(6, dates.length), `${clock(minutes)} are already reported for ${dates.length > 1 ? `later days, the first is ${dayWords(dates[0], today)}` : dayWords(dates[0], today)}`, ['ahead'], { value: minutes, kind: 'hours', day: dates[0], days: dates })]
}

const RULES: Rule[] = [
  missing, target, total, matter, block, blank, same, ritual, twice, weekdays, long, record, off, meetings, unreported, goals, caps, ahead,
  ...[customers, arrivals, quiet, internal, nobody, shift, fresh, idle, passed, switching].map(byName)
]
/** So many of one kind: a list of six caps tells less than the two that matter. */
const ALIKE = 2

const strongest = (a: Found, b: Found) => b.weight - a.weight || a.id.localeCompare(b.id)
const ask = (rule: Rule, known: Known, seen: Seen) => rule(seen, { ...known, shown: known.shown ?? (name => name) })
/** What stands out in the shown month, strongest first. While it has hardly begun that is the month before, and what is true right now. Nothing is said twice. */
export function findings(known: Known): Found[] {
  const seen = see(known)
  if (!seen) return []
  const all = RULES.flatMap(rule => ask(rule, known, seen)).sort(strongest), told = new Set<string>(), out: Found[] = []
  for (const { says, settles = [], ...found } of all) {
    if (says.some(one => told.has(one)) || out.filter(({ what }) => what === found.what).length >= ALIKE) continue
    for (const one of [...says, ...settles]) told.add(one)
    out.push(found)
  }
  return out
}
