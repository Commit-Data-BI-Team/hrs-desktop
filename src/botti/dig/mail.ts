import { knownAs, placesOf, routesOf } from '../../ai/look/choose'
import { findName, hasEither, hasWords, type Known } from '../../ai/names'
import { given, NONE, realDay, several } from '../../ai/tables'
import { dayWords } from '../../allocationDates'
import type { MailState, MailTask } from '../../mail/contract'
import { plural } from '../../monthModel'
import { dayInIsrael } from '../../sharedProjects'
import { fold } from '../../teamView'
import type { Dig } from '../page'
import { isNotSorted, notSorted } from './by'
import { draft, none, titleOf, type Asked, type Draft } from './draft'
import { plainName } from './own'
import { CUSTOMER } from './reports'
import { listed, type Col } from './sheet'

// What the mail asks the person to do: a row for each task, those that are open first. Finding them is not done here.

const STATES = ['open', 'waiting', 'done', 'hidden'], KINDS: Record<MailTask['kind'], string> = { reply: 'Answer', do: 'Do', promise: 'Promise' }
/** What the person ticked off counts more than what the thread says. */
const stateOf = ({ mark, state }: MailTask) => mark || state
const isLeft = (task: MailTask) => stateOf(task) === 'open' || stateOf(task) === 'waiting'
const isLate = (task: MailTask, today: string) => stateOf(task) === 'open' && Boolean(task.due) && task.due < today
const ONLY: Partial<Record<Dig['only'], (task: MailTask, today: string) => boolean>> = { missing: task => isLeft(task) && !task.answered, over: isLate, off: task => !isLeft(task) }

/** The tasks that have to do with these names: of whoever writes, of a customer, or in the words. */
function named(q: Dig, tasks: MailTask[], { source }: Asked) {
  const { routes, customerOf } = source, places = placesOf([], routes), people = given(tasks.flatMap(({ who, people }) => [who, ...people])).map((name): Known => ({ key: name, label: name, ways: [name] }))
  const customers = knownAs('customer', places, source), notes: string[] = [], names: string[] = [], textOf = ({ todo, quote, subject, who, people, domains }: MailTask) => [todo, quote, subject, who, ...people, customerOf?.(domains) ?? '', ...domains.map(domain => domain.replace(/[.-]/g, ' '))].join('\n')
  const narrow = (left: MailTask[], asked: string[]) => {
    const tests = given(asked).flatMap(name => {
      const who = findName(name, people), whose = findName(name, customers, routesOf(places, source)), keys = new Set(who.hits.map(({ key }) => key))
      const titles = given([name, ...whose.hits.flatMap(({ ways }) => ways)]).map(hasWords), test = (task: MailTask) => [task.who, ...task.people].some(person => keys.has(person)) || titles.some(has => has(textOf(task)))
      const hits = [...who.hits, ...whose.hits], close = hits.length ? [] : given([...who.close, ...whose.close].map(({ label }) => label))
      if (left.some(test)) names.push(hits.length ? several(given(hits.map(({ label }) => label))) : name)
      else notes.push(`"${name}" is in none of these mails.${close.length ? ` Closest: ${several(close)}.` : ''}`)
      return left.some(test) ? [test] : []
    })
    return given(asked).length ? left.filter(task => tests.some(test => test(task))) : left
  }
  const left = [q.customers, [...q.projects, ...q.tasks], q.people].reduce(narrow, tasks)
  return { left, notes, names: names.join(' · ') }
}

export async function mailOf(q: Dig, asked: Asked): Promise<Draft> {
  const { source } = asked, { today, customerOf } = source, state = await asked.mail()
  if (!state?.read) return none('Tasks from the mail', [state === undefined ? 'No mail is connected here.' : state ? 'The mail was not read.' : 'The mail did not load.'])
  const read = dayInIsrael(state.read), [from, to] = [realDay(q.from), realDay(q.to)].sort((a, b) => (a && b ? a.localeCompare(b) : 0)), words = q.words.trim(), said = hasEither(words)
  // What is still open belongs to today, too, whenever somebody asked for it.
  const inTime = (date: string) => Boolean(date) && (!from || from <= date) && (!to || date <= to), isIn = (task: MailTask) => (!from && !to) || inTime(dayInIsrael(task.asked)) || inTime(task.due) || (isLeft(task) && inTime(today))
  const { left, names, notes } = named(q, state.tasks.filter(isIn), asked), about = left.filter(({ todo, quote, subject }) => said([todo, quote, subject].join('\n'))), only = ONLY[q.only]
  // The categories that an engine made for these tasks.
  const sorted = asked.sorted?.of === 'mail' ? asked.sorted : null, groupOf = ({ id }: MailTask) => sorted?.groupOf.get(id) ?? '', groups = sorted ? given(q.groups) : []
  if (!sorted && (q.groups.length || q.by === 'group' || q.split === 'group')) notes.push('These tasks are in no categories yet.')
  // What is settled is there for whoever asks for it.
  const isAsked = Boolean(words || (q.where ?? []).some(({ field }) => plainName(field) === 'state')), tasks = about.filter(task => (only ? only(task, today) : isAsked || isLeft(task)) && (!groups.length || groups.some(name => fold(groupOf(task)) === (isNotSorted(name) ? '' : fold(name)))))
  const late = (task: MailTask) => task.due || '9', order = (a: MailTask, b: MailTask) => STATES.indexOf(stateOf(a)) - STATES.indexOf(stateOf(b)) || late(a).localeCompare(late(b)) || a.asked.localeCompare(b.asked), settled = about.filter(task => !isLeft(task)).length
  const cols: Col<MailTask>[] = [
    { name: 'To do', kind: 'text', cell: ({ todo }) => todo }, { name: 'Who', kind: 'name', of: 'person', cell: ({ who }) => who }, ...(customerOf ? [{ ...CUSTOMER, cell: ({ domains }: MailTask) => customerOf(domains) || null }] : []), { name: 'Until', kind: 'day', cell: ({ due }) => due || null },
    { name: 'State', kind: 'name', cell: stateOf }, { name: 'Answered', kind: 'name', cell: ({ answered }) => (answered ? 'yes' : 'no') }, { name: 'Asked', kind: 'day', cell: ({ asked }) => dayInIsrael(asked) || null }, { name: 'Kind', kind: 'name', cell: ({ kind }) => KINDS[kind] },
    ...(sorted ? [{ name: sorted.name, kind: 'name', of: 'group', cell: (task: MailTask) => groupOf(task) || notSorted(sorted.groupOf) } satisfies Col<MailTask>] : []),
    { name: 'Subject', kind: 'text', quiet: true, cell: ({ subject }) => subject }
  ]
  const time = { from: from || state.from || read, to: to || read, until: '', notes: [] }
  notes.push(readText(state, read, today), ...(state.left ? [`${plural(state.left, 'thread')} ${state.left > 1 ? 'were' : 'was'} not read.`] : []), ...(settled && !isAsked && !only ? [`Besides, ${plural(settled, 'task')} ${settled > 1 ? 'are' : 'is'} done or hidden.`] : []))
  const { rows, ...made } = listed(tasks.sort(order), cols)
  return draft({
    title: titleOf('Tasks from the mail', [time], [], null, { names, words }), notes, first: rows => plural(rows.length, 'task'), extra: rows => ({ mail: rows.flatMap(({ items }) => items) }),
    ...made, by: ['mail'], rows: rows.map(row => ({ ...row, keys: row.items.map(({ id }) => id) }))
  }, q, today)
}
const readText = ({ from }: MailState, read: string, today: string) => `The mail ${from ? `since ${dayWords(from, today)} ` : ''}was read on ${read ? dayWords(read, today) : NONE}.`
