import type { ThreadItem, WorkRow } from '../botti/contract'
import { keysIn, reader, type Subject } from '../botti/subject'
import { line } from '../smartNote'

// What an engine gets to find out which comments are about the same matter. The rules and the form of its answer are in matters.ts, which the page does not load.

/** So much goes into one request, and a longer comment is cut. */
export const MOST = { items: 400, letters: 60_000, text: 300 }

type Item = Omit<ThreadItem, 'n'>
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const cut = (text: string) => (text.length > MOST.text ? text.slice(0, MOST.text - 1).trimEnd() + '…' : text)
/** A report as it is sent: no hours, no times, no mail addresses. */
export function asItem({ date, customer, project, task = '', comment = '', issueKey }: WorkRow): Item {
  const text = line(comment), issue = issueKey?.trim().toUpperCase() || keysIn(text).keys[0]
  return { days: [date], customer, project, task, text: cut(text), ...(issue ? { issue } : {}) }
}
/** The same for all reports with the same comment on the same task. */
export const sameComment = ({ customer, project, task, text, issue = '' }: Pick<Item, 'customer' | 'project' | 'task' | 'text' | 'issue'>) => [customer, project, task, issue, text].join('\n')

const kindOf = ({ terms, rite, keys }: Subject) => rite || terms.every(({ kind }) => kind === 'weak') ? 'none' : keys.length || terms.some(({ kind }) => kind === 'matter' || kind === 'thing') ? 'subject' : 'step'
/**
 * Every different comment with a subject. "המשך" and "שוטף" stay here: what they mean depends on the day, and regular meetings need no engine.
 * "תיקון שאילתה" is a step of one matter today and of another one next week, so it goes once for every day.
 */
function different(rows: WorkRow[]): Item[] {
  const read = reader(), found = new Map<string, Item>(), kinds = new Map<string, ReturnType<typeof kindOf>>()
  for (const row of [...rows].sort((a, b) => compare(a.date, b.date) || compare(a.comment ?? '', b.comment ?? ''))) {
    const item = asItem(row), comment = sameComment(item), kind = kinds.get(comment) ?? kindOf(read(row))
    kinds.set(comment, kind)
    if (kind === 'none') continue
    const place = kind === 'step' && !item.issue ? `${row.date}\n${comment}` : comment, old = found.get(place)
    if (!old) found.set(place, item)
    else if (!old.days.includes(row.date)) old.days.push(row.date)
  }
  return [...found.values()]
}
/** The comments for the engine, oldest first. When there are too many, the newest ones, and `unsent` says how many stayed here. */
export function threadItems(rows: WorkRow[]): ThreadItem[] {
  let letters = 0
  return different(rows).sort((a, b) => compare(b.days[b.days.length - 1], a.days[a.days.length - 1]) || compare(sameComment(a), sameComment(b))).slice(0, MOST.items)
    .filter(item => (letters += sameComment(item).length) <= MOST.letters)
    .sort((a, b) => compare(a.days[0], b.days[0]) || compare(sameComment(a), sameComment(b))).map((item, i) => ({ n: i + 1, ...item }))
}
/** How many different comments were too many for one request. The app puts them together by its own rules. */
export const unsent = (rows: WorkRow[], items: ThreadItem[]) => different(rows).length - items.length
