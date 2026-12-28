import { clock } from '../clock'
import { isCancelled } from '../meetingsToReport'
import { aliasKey, type AliasBook } from '../smartCustomerAliases'
import { len } from '../smartBatch'
import type { Route } from '../smartLog'
import { plainText } from '../smartNote'
import { dow, shift } from '../smartPlan'
import type { ListRow } from '../smartRequest'
import type { VContext, VMeeting, VMonthDay, VReport } from '../smartV2Types'

// What an engine has to know before it can read a message: the tasks, the last months in HRS, the meetings and the draft on
// the screen. All of it is sent with every message, so it is written as short as it can be, and what an engine has no use
// for stays here: the numbers of HRS, e-mail addresses and the marks of shared tasks.

/** What t1, r1 and m1 stand for. A number keeps its meaning as long as the conversation lasts. */
export type Numbers = { t: string[]; r: string[]; m: string[] }
export const NO_NUMBERS: Numbers = { t: [], r: [], m: [] }

export type Facts = {
  text: string
  numbers: Numbers
  today: string
  chosen: string
  tasks: Map<string, Route>
  /** Every task, also one that the text leaves out. */
  routes: Route[]
  reports: Map<string, VReport>
  meetings: Map<string, VMeeting>
  /** Every name of a customer in the text (as an aliasKey), and the customer. */
  customers: Map<string, string>
  draft: ListRow[]
  /** A comment or a title as the text has it, and as it was written: it can be cut there. */
  whole: Map<string, string>
}

/** "t12", also when it was written as "T12" or "12". */
export const byNumber = <T>(list: Map<string, T>, kind: string, id: string) => list.get(id.trim().toLowerCase().replace(/^(?=\d)/, kind))

/** null: HRS did not answer for this month. */
export type Months = Record<string, VMonthDay[] | null>
const monthBefore = (day: string) => shift(`${day.slice(0, 7)}-01`, -1).slice(0, 7)
/** The days that are told with their comments and exact times: today, the seven before it and the chosen one. */
const nearDays = (today: string, chosen: string) => [...new Set([chosen, ...Array.from({ length: 8 }, (_, i) => shift(today, -i))])]
/** The month of the chosen day, the one before it, and the one of today. */
export async function readMonths({ today, selected, month }: Pick<VContext, 'today' | 'selected' | 'month'>): Promise<Months> {
  const names = [...new Set([monthBefore(selected), selected.slice(0, 7), today.slice(0, 7)])].sort()
  return Object.fromEntries(await Promise.all(names.map(async name =>
    [name, await month?.(name, nearDays(today, selected)).catch(() => null) ?? null] as const)))
}

/** So many are listed. Of what is left out the text says how much it is. */
const MOST = { tasks: 300, customers: 200, meetings: 60 }
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const named = (day: string) => `${day} ${WEEK[dow(day)]}`
export const line = (text: string) => plainText(text).replace(/\[HRS-PM:[^\]]*\]?/gi, ' ').replace(/[^\s<>()"',;]+@[^\s<>()"',;]+/g, ' ').replace(/\s+/g, ' ').trim()
const cut = (text: string, most: number) => text.length > most ? text.slice(0, most - 1).trimEnd() + '…' : text
const label = (name: string) => cut(line(name).replace(/\s*\|\s*/g, '/'), 80)

export const lengthOf = (rows: ListRow[]) => clock(rows.reduce((sum, row) => sum + len(row), 0))

type Source = {
  ctx: Pick<VContext, 'today' | 'selected' | 'meetings' | 'toReport'>
  /** HH:MM */
  time: string
  /** Most used first. */
  routes: Route[]
  nicknames: AliasBook['items']
  months: Months
  draft: ListRow[]
}
export function writeFacts({ ctx, time, routes, nicknames, months, draft }: Source, known: Numbers = NO_NUMBERS): Facts {
  const { today, selected: chosen } = ctx, numbers: Numbers = { t: [...known.t], r: [...known.r], m: [...known.m] }
  const number = (kind: keyof Numbers, key: string) => {
    const at = numbers[kind].indexOf(key)
    return kind + (at < 0 ? numbers[kind].push(key) : at + 1)
  }
  const tasks: Facts['tasks'] = new Map(), reports: Facts['reports'] = new Map(), meetings: Facts['meetings'] = new Map(), customers: Facts['customers'] = new Map(), whole: Facts['whole'] = new Map()
  const quote = (text: string, most = 120) => {
    const short = cut(line(text), most)
    if (short !== text) whole.set(short, text.trim())
    return short && `"${short}"`
  }

  // A task that is needed below is listed too, however rarely it is used.
  const needed = new Set([...draft, ...Object.values(months).flatMap(days => days ?? []).flatMap(day => day.reports)].map(row => row.routeId))
  const listed = [...routes.slice(0, MOST.tasks), ...routes.slice(MOST.tasks).filter(route => needed.has(route.id))], numberOf = new Map<string, string>()
  const taskLines = listed.map(route => {
    const id = number('t', route.id)
    tasks.set(id, route)
    numberOf.set(route.id, id)
    return `${id} ${[route.customerName, route.projectName, route.name, route.issue].filter(Boolean).map(label).join(' | ')}`
  })
  const all = [...new Set(routes.map(route => route.customerName))], nicks = new Map<string, string[]>()
  for (const name of all) for (const key of [name, label(name)]) customers.set(aliasKey(key), name)
  for (const { alias, customer } of [...routes.map(route => ({ alias: route.alias, customer: route.customerName })), ...nicknames]) {
    if (!alias || !all.includes(customer) || customers.has(aliasKey(alias))) continue
    customers.set(aliasKey(alias), customer)
    nicks.set(customer, [...(nicks.get(customer) ?? []), alias])
  }
  const unlisted = all.filter(name => !listed.some(route => route.customerName === name)).map(label)

  const over = (meeting: VMeeting) => meeting.date < today || (meeting.date === today && meeting.to <= time)
  const open = [...Object.keys(months).flatMap(month => ctx.toReport?.(month) ?? []),
    ...ctx.meetings.filter(meeting => !meeting.logged && !over(meeting) && [today, chosen].includes(meeting.date) && !isCancelled(meeting.subject))]
  const keyOf = (meeting: VMeeting) => meeting.key ?? [meeting.date, meeting.from, meeting.to, meeting.subject].join()
  const single = [...new Map(open.map(meeting => [keyOf(meeting), meeting])).values()].sort((a, b) => `${a.date} ${a.from}`.localeCompare(`${b.date} ${b.from}`))
  const meetingLines = single.slice(-MOST.meetings).map(meeting => {
    const id = number('m', keyOf(meeting))
    meetings.set(id, meeting)
    return `${id} ${named(meeting.date)} ${meeting.from}-${meeting.to} ${quote(meeting.subject, 100)}${meeting.customer ? ` | ${label(meeting.customer)}` : ''}${over(meeting) ? '' : ' (not over yet)'}`
  })

  const near = nearDays(today, chosen)
  const dayLines = Object.entries(months).flatMap(([month, days]) => !days ? [`${month}: HRS did not answer. Nothing is known about its days.`] : days.flatMap(({ date, target, holiday, reports: held }) => {
    const logged = held.reduce((sum, report) => sum + (report.durationMinutes ?? 0), 0), twins = new Map<string, number>()
    if (!target && !holiday && !held.length && dow(date) > 4) return []
    const missing = date < today && target > logged ? ` missing ${clock(target - logged)}` : ''
    return [`${named(date)} ${holiday ? 'holiday' : target ? `${clock(logged)}/${clock(target)}${missing}` : 'off'}${date === today ? ' today' : ''}${held.length ? ': ' : ''}${held.map(report => {
      // Equal reports of one day are told apart by their order.
      const same = JSON.stringify([date, report.taskId, report.durationMinutes, report.comment]), twin = (twins.get(same) ?? 0) + 1, id = number('r', `${same}${twin}`)
      twins.set(same, twin)
      reports.set(id, report)
      const task = numberOf.get(report.routeId) ?? (report.candidateIds?.map(route => numberOf.get(route)).filter(Boolean).join('/') || `another task${report.name ? `: ${label(report.name)}` : ''}`)
      return [id, report.from ? `${report.from}-${report.to}` : clock(report.durationMinutes ?? 0), task, near.includes(date) && quote(report.comment)].filter(Boolean).join(' ')
    }).join('; ')}`]
  }))
  const targets = new Map<number, number>()
  for (const { target } of Object.values(months).flatMap(days => days ?? [])) if (target) targets.set(target, (targets.get(target) ?? 0) + 1)
  const [usual] = [...targets].sort((a, b) => b[1] - a[1])[0] ?? []

  const draftLines = draft.map((row, i) => {
    const task = numberOf.get(row.routeId), meeting = [...meetings].find(([, { key }]) => key && key === row.meeting)?.[0]
    return `${i + 1}. ${named(row.date)} ${row.from && row.to ? `${row.from}-${row.to}` : `${clock(row.durationMinutes ?? 0)} without times`} ${
      [task ?? `task open${row.customerName ? `, customer ${label(row.customerName)}` : ''}`, meeting, quote(row.comment), row.guessed?.length && `(guessed: ${row.guessed.join(', ')})`, row.moved && `(moves here from ${row.moved.date})`].filter(Boolean).join(' ')}`
  })

  const rest = (n: number, what: string) => n > 0 ? `(${n} more ${what})` : ''
  const part = (title: string, lines: string[], none = 'none') => lines.length ? `${title}\n${lines.join('\n')}` : `${title}: ${none}`
  const text = [
    part('TASKS: number, customer | project | task. Most used first.', [...taskLines, rest(routes.length - listed.length, 'tasks are not listed'),
      unlisted.length ? `Customers without a listed task: ${unlisted.slice(0, MOST.customers).join(', ')} ${rest(unlisted.length - MOST.customers, 'customers')}`.trim() : ''].filter(Boolean)),
    nicks.size ? `OTHER NAMES OF CUSTOMERS\n${[...nicks].map(([customer, other]) => `${label(customer)} = ${other.map(label).join(', ')}`).join('\n')}` : '',
    part('DAYS IN HRS: reported/expected hours, what is missing, then the reports: number, times or length, task, "comment". Comments and times are only given for the last days. Fridays and Saturdays that are not listed are off.', dayLines),
    part('MEETINGS THAT ARE NOT REPORTED', [rest(single.length - MOST.meetings, 'older meetings'), ...meetingLines].filter(Boolean)),
    `NOW\nToday is ${named(today)}, ${time}. Chosen in the calendar: ${named(chosen)}.${usual ? ` A usual workday has ${clock(usual)}.` : ''}`,
    part(`DRAFT ON THE SCREEN, not saved yet${draft.length ? `, ${lengthOf(draft)} in total` : ''}`, draftLines)
  ].filter(Boolean).join('\n\n')
  return { text, numbers, today, chosen, tasks, routes, reports, meetings, customers, draft, whole }
}
