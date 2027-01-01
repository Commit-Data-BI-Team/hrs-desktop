import { hasWords } from '../ai/names'
import { clock } from '../clock'
import { dayText, monthShort, plural, projectNames } from '../monthModel'
import { entryDirection, line as inOneLine } from '../smartNote'
import type { Lineage, WorkLine, WorkRow, WorkStep, WorkThread } from './contract'
import { threadPath, together } from './threads'

// What the parts of a page say about work: the lines of the days, the time axis of the matters, and the story of one matter in words.

type NameOf = (customer: string) => string
/** A line of the days with its matter, whose id is '' when the comments say nothing. */
export type Entry = { id: string; line: WorkLine }
export type Day<T extends Entry = Entry> = { date: string; minutes: number; lines: T[] }

/** The comment only says that the work goes on, in one of the words that people have for it, or nothing at all. */
const goesOn = ({ why, text }: WorkStep) => why === 'goes-on' || /^(?:המשך|continued|cont\.?|ongoing)?$/i.test(text.trim())
/** What was done, or the name of the matter when the comment does not say it. */
export const stepText = (step: WorkStep, thread: WorkThread) => (goesOn(step) ? thread.name : step.text)

/**
 * One line for each matter on each day, the newest first, and when an issue is on the tasks of two customers one for each of them. What says nothing
 * stays among them, one line for each customer, so that the hours of a day add up. places: the reports that are asked for. rows of a line: those that it is made of.
 */
export function timeline(rows: WorkRow[], { threads, of }: Lineage, places: number[]): (Entry & { rows: number[] })[] {
  const isAsked = new Set(places), silent = new Map<string, number[]>()
  const lineOf = (id: string, own: number[], text: string) => ({
    id, rows: own, line: { date: rows[own[0]].date, start: own.flatMap(i => rows[i].from || []).sort()[0] ?? '', text, customer: rows[own[0]].customer, minutes: own.reduce((sum, i) => sum + rows[i].minutes, 0) }
  })
  /** A step as far as it lies in these reports. */
  const within = (step: WorkStep, own: number[]) => (own.length === step.rows.length ? step : { ...step, text: together(own.map(i => inOneLine(rows[i].comment ?? ''))) })
  const lines = threads.flatMap(thread => thread.steps.flatMap(step => {
    const asked = step.rows.filter(i => isAsked.has(i)), customers = [...new Set(asked.map(i => rows[i].customer))]
    return customers.map(customer => { const own = asked.filter(i => rows[i].customer === customer); return lineOf(thread.id, own, stepText(within(step, own), thread)) })
  }))
  for (const i of places) if ((of[i] ?? -1) < 0) { const key = `${rows[i].date} ${rows[i].customer}`; silent.set(key, [...(silent.get(key) ?? []), i]) }
  silent.forEach(own => lines.push(lineOf('', own, [...new Set(own.map(i => rows[i].comment?.trim() || rows[i].task || rows[i].project || 'No comment'))].join(', '))))
  return daysOf(lines, threads).flatMap(day => day.lines)
}

/** The lines day by day, in whatever order they come: the newest day first, and in each day what began last first. */
export function daysOf<T extends Entry>(lines: T[], threads: WorkThread[]): Day<T>[] {
  const days = new Map<string, T[]>(), byId = new Map(threads.map(thread => [thread.id, thread]))
  for (const entry of lines) { const { date } = entry.line; if (days.has(date)) days.get(date)!.push(entry); else days.set(date, [entry]) }
  return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([date, lines]) => ({ date, minutes: lines.reduce((sum, { line }) => sum + line.minutes, 0), lines: inOrder(lines, byId) }))
}
/** What came out of a matter on the same day is newer than it, so it stands above it. */
function inOrder<T extends Entry>(lines: T[], byId: Map<string, WorkThread>) {
  const list = lines.sort(({ line: a }, { line: b }) => b.start.localeCompare(a.start) || b.minutes - a.minutes || a.text.localeCompare(b.text)), out: T[] = [], seen = new Set<T>()
  const put = (entry: T) => {
    if (seen.has(entry)) return
    seen.add(entry)
    list.filter(({ id, line }) => { const thread = byId.get(id); return thread?.first === line.date && thread.after.some(origin => origin.id === entry.id) }).forEach(put)
    out.push(entry)
  }
  list.forEach(put)
  return out
}

/** A matter as far as it lies in these days. isWhole: that is all of it. */
export function during({ steps, first, last }: WorkThread, from: string, to: string) {
  const own = steps.filter(({ date }) => from <= date && date <= to), isWhole = own.length === steps.length
  return { steps: own, isWhole, first: own[0]?.date ?? first, last: own[own.length - 1]?.date ?? last, minutes: own.reduce((sum, { minutes }) => sum + minutes, 0), days: new Set(own.map(({ date }) => date)).size }
}

/** The work around a matter in time order: all that it came out of, also over several matters, and all that came out of it. */
export function around(all: Lineage, id: string): { before: WorkThread[]; after: WorkThread[] } {
  const byId = new Map(all.threads.map(thread => [thread.id, thread])), before = new Set<string>()
  const back = (at: string) => byId.get(at)?.after.forEach(({ id: origin }) => { if (!before.has(origin)) { before.add(origin); back(origin) } })
  back(id)
  const path = threadPath(all, id).filter(other => other !== id).flatMap(other => byId.get(other) ?? [])
  return { before: path.filter(thread => before.has(thread.id)), after: path.filter(thread => !before.has(thread.id)) }
}

/** Why a day belongs to its matter, in a word or two. '' for the first one. */
export function whyText({ why, shared }: WorkStep) {
  if (why === 'goes-on') return 'goes on'
  if (why === 'task') return 'same task'
  return why === 'first' ? '' : shared.slice(0, 3).join(', ') || (why === 'ai' ? 'by AI' : '')
}

/** A day in the story. known: words that connect it to its matter, which step back where others are left to read. why: what still has to be said below the text. */
export function told(step: WorkStep, { steps }: WorkThread): { parts: { text: string; known: boolean }[]; why: string } {
  if (goesOn(step)) return { parts: [], why: 'goes on' }
  const words = step.why === 'task' ? [] : step.shared.map(word => ({ word, has: hasWords(word) })), seen = new Set<string>(), isWord = (text: string) => /[\p{L}\p{N}]/u.test(text)
  const parts = (step.text.match(/[\p{L}\p{N}](?:[\p{L}\p{N}'"׳״-]*[\p{L}\p{N}])?|[^\p{L}\p{N}]+/gu) ?? []).map(text => {
    const same = words.filter(({ word, has }) => text.toLowerCase() === word.toLowerCase() || (/\p{L}/u.test(text) && has(text)))
    same.forEach(({ word }) => seen.add(word))
    return { text, known: same.length > 0 }
  })
  // The same issue or the same task for all of its days stands above them once, and is not said again at each of them.
  const always = step.why !== 'words' && steps.every(other => other.why === 'first' || whyText(other) === whyText(step))
  return {
    parts: parts.some(({ text, known }) => !known && isWord(text)) ? parts : [{ text: step.text, known: false }],
    why: always || (seen.size > 0 && step.shared.every(word => seen.has(word))) ? '' : whyText(step)
  }
}

/** "13–31 Dec", "12 Oct – 8 Dec", and one day with its weekday. The year stands there only when it is not this one. */
export function rangeText(first: string, last: string, today: string) {
  const year = (date: string) => (date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`), short = (date: string) => `${Number(date.slice(8))} ${monthShort(date)}`
  if (first === last) return dayText(first) + year(first)
  if (first.slice(0, 7) === last.slice(0, 7)) return `${Number(first.slice(8))}–${short(last)}${year(last)}`
  return `${short(first)}${first.slice(0, 4) === last.slice(0, 4) ? '' : year(first)} – ${short(last)}${year(last)}`
}
/** "38:30 on 9 days, 12 Oct – 8 Dec". */
export const spanText = ({ minutes, days, first, last }: WorkThread, today: string) =>
  `${clock(minutes)} on ${first === last ? '' : `${plural(days, 'day')}, `}${rangeText(first, last, today)}`

const placesOf = ({ customer, project, places = [{ customer, project }] }: WorkThread) => places
/** Its customers, the one with the most hours first. */
export const customersOf = (thread: WorkThread) => [...new Set(placesOf(thread).map(({ customer }) => customer))]
/** Where a matter belongs: each customer with the project, and its tasks and Jira issues when they say something new. */
export function placeText(thread: WorkThread, nameOf: NameOf) {
  const places = placesOf(thread), said = [thread.name, ...places.flatMap(({ customer, project }) => [customer, nameOf(customer), project])].map(text => text.trim().toLowerCase())
  return { places: places.map(({ customer, project }) => projectNames(customer, project, nameOf)), tasks: thread.tasks.filter(task => !said.includes(task.trim().toLowerCase())), keys: thread.issueKeys }
}

const isHebrew = (text: string) => entryDirection(text) === 'rtl'
/** The matter with its customer in front, unless its name already says whose it is. */
const fullName = (name: string, customer: string) => (name.toLowerCase().includes(customer.toLowerCase()) ? name : `${customer} ${name}`)
/** Words for Smart Log. A report is for one customer: that of the line that was pressed, else the one with the most hours. */
export const logText = ({ name, customer }: WorkThread, nameOf: NameOf, whose = customer) => `${fullName(name, nameOf(whose))} ${isHebrew(name) ? 'היום' : 'today'}`
/** A question for Botti. The days lead it to the right months. Of several customers it names none, or it would ask for the hours of one. */
export const askText = (thread: WorkThread, nameOf: NameOf, today: string) =>
  `Summarize ${customersOf(thread).length > 1 ? thread.name : fullName(thread.name, nameOf(thread.customer))}, ${rangeText(thread.first, thread.last, today)}`

/** The story of a matter as plain text for a mail or a status report, in time order with its hours. Days that only go on are told together. */
export function storyText(all: Lineage, thread: WorkThread, nameOf: NameOf, today: string) {
  const { before, after } = around(all, thread.id), { places, tasks, keys } = placeText(thread, nameOf), parts: { first: string; last: string; minutes: number; text: string }[] = []
  for (const step of thread.steps) {
    const text = stepText(step, thread), last = parts[parts.length - 1]
    if (last && (goesOn(step) || text === last.text)) Object.assign(last, { last: step.date, minutes: last.minutes + step.minutes })
    else parts.push({ first: step.date, last: step.date, minutes: step.minutes, text })
  }
  const others = (list: WorkThread[]) => list.map(({ name, first, last }) => `${name} (${rangeText(first, last, today)})`).join(', ')
  return [
    thread.name, [...places.map(names => names.join(' / ')), ...tasks, ...keys].join(', '), spanText(thread, today), ...(before.length ? [`Came out of: ${others(before)}`] : []), '',
    ...parts.map(({ first, last, minutes, text }) => `${rangeText(first, last, today)} · ${clock(minutes)} · ${text}`), ...(after.length ? ['', `Led to: ${others(after)}`] : [])
  ].join('\n')
}

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000), dateOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10)
export type Axis = { days: number; /** Where a day begins, in percent. */ at: (date: string) => number; ticks: { date: string; text: string }[] }
/**
 * The same time axis for all matters, with a line for each month, or in a short time for the first day and the Sundays after it. A name stands there as far as it has room.
 * letter: how much of the axis a letter takes, in percent.
 */
export function axisOf(from: string, to: string, letter = 2.3): Axis {
  const first = dayNumber(from), days = Math.max(1, dayNumber(to) - first + 1), at = (date: string) => (dayNumber(date) - first) * 100 / days, isLong = days > 45
  const dates = Array.from({ length: days }, (_, i) => dateOf(first + i)).filter((date, i) => !i || (isLong ? date.endsWith('-01') : new Date(`${date}T00:00:00Z`).getUTCDay() === 0))
  let month = '', free = 0
  const ticks = dates.map((date, i) => {
    const day = String(Number(date.slice(8))), text = isLong ? monthShort(date) : date.slice(0, 7) === month ? day : `${day} ${monthShort(date)}`, end = at(date) + text.length * letter
    // The rest of a month at the beginning gives its place to the next one.
    if (at(date) < free || end > 100 || (isLong && !i && at(dates[1]) < end + letter)) return { date, text: '' }
    month = date.slice(0, 7)
    free = end + letter
    return { date, text }
  })
  return { days, at, ticks }
}

/**
 * Which matters stand there before "Show all", of a list with everything recurring at its end.
 * One recurring with more hours than something that is shown is not hidden there. "Show all 13" would take the place of the one that it hides.
 */
export function shownFirst(sorted: WorkThread[], first: number, minutes: (thread: WorkThread) => number) {
  if (sorted.length <= first + 1) return sorted
  const top = sorted.slice(0, first), least = Math.min(...top.map(minutes)), rest = sorted.slice(first).filter(thread => thread.series && minutes(thread) > least)
  return top.length + rest.length + 1 >= sorted.length ? sorted : [...top, ...rest]
}
