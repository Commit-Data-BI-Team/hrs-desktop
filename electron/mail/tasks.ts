import { createHash } from 'node:crypto'
import { alike, lettersOf, type Found, type Noted, type Thread } from '../../src/ai/mail'
import type { MailTask } from '../../src/mail/contract'
import type { Me } from './graph'
import { answered, counted, type ReadLetter } from './threads'

// What becomes of the tasks of a thread when it is read again. Pure rules: a tick stays, nothing is lost because an engine did not
// speak of it, and an engine never says who answered.

/** A task as it is kept. thread and message: where it is asked for. web: its address in Outlook. marked: when the person ticked it off or put it away. */
export type KeptTask = MailTask & { thread: string; message: string; web: string; marked: string }

const DAY = 24 * 3_600_000
/** How long a task that was ticked off is still shown, and how long its record is kept: its thread can go on after months. */
const TICKED = 30 * DAY, KEPT = 365 * DAY

/** Of the thread and the message that asks, and not of the words that an engine finds for it. One message can ask for several things, so they are counted. */
function newId(thread: string, message: string, taken: (id: string) => boolean): string {
  for (let n = 0; ; n++) { const id = createHash('sha256').update(JSON.stringify([thread, message, n])).digest('hex').slice(0, 24); if (!taken(id)) return id }
}

/** What an engine has to know of the list before it reads this thread. again: it is read from the beginning, so only what the person decided counts. */
export const notedOf = ({ id: thread, letters }: Thread, tasks: KeptTask[], again: boolean): Noted[] => tasks.filter(one => one.thread === thread && (!again || one.mark)).map(({ id, message, asked, todo, state, mark, marked }) => {
  // The message that asked can be deleted by now. Then it is the last one before that time.
  const at = letters.findIndex(one => one.key === message)
  return { id, message: at >= 0 ? at : Math.max(0, letters.filter(one => one.at <= asked).length - 1), todo, state, mark, marked }
})

const wordsOf = (said: string) => new Set(said.toLowerCase().match(/[\p{L}\p{N}]+/gu))
/** How many of their words two sentences share, from 0 to 1. */
const common = (a: string, b: string) => { const [x, y] = [wordsOf(a), wordsOf(b)]; return [...x].filter(word => y.has(word)).length / Math.max(x.size, y.size) }
/** Whether two quotes are from the same place of a message. An engine can begin or end a little further on the next time. */
function meet(text: string, a: string, b: string): boolean {
  const all = lettersOf(text), [x, y] = [lettersOf(a), lettersOf(b)], [i, j] = [all.indexOf(x), all.indexOf(y)]
  return x.includes(y) || y.includes(x) || i >= 0 && j >= 0 && Math.min(i + x.length, j + y.length) - Math.max(i, j) >= Math.min(x.length, y.length) / 2
}
/** Whether what a message asks for went away with it: it was deleted or is junk, and so is all that came after it. */
const isAway = (letters: ReadLetter[], message: number) => letters.slice(message).every(({ away }) => away)
/** The tasks of a thread after an engine has read it. before: all that the list has from it now. What the engine was not told about was read anew, and stays only when it was found again or was ticked off meanwhile. */
export function after(thread: Thread, found: Found[], before: KeptTask[], me: Me): KeptTask[] {
  const { letters } = thread, told = thread.noted.map(({ id }) => id), all = new Map(before.filter(one => one.mark || told.includes(one.id)).map(one => [one.id, one])), met = new Set<string>()
  for (const { message, noted, todo, quote, kind, due, state } of found) {
    const { key, at, text } = letters[message]
    // It can give one again without its number. Of several that could be meant it is the one with the most words in common, and rather one that is still open.
    const same = before.filter(one => !met.has(one.id) && (alike(one.todo, todo) || one.message === key && (one.quote && quote ? meet(text, one.quote, quote) : common(one.todo, todo) >= .5)))
    const was = before.find(one => one.id === told[noted - 1]) ?? same.sort((a, b) => common(b.todo, todo) - common(a.todo, todo) || a.mark.length - b.mark.length)[0]
    // What was ticked off and asked for once more after that is a task of its own.
    const old = was && !(was.mark && at > was.marked && key !== was.message) ? was : undefined
    if (!old && (state === 'done' || isAway(letters, message))) continue
    const id = old?.id ?? newId(thread.id, key, id => all.has(id) || before.some(one => one.id === id))
    met.add(id)
    all.set(id, { mark: '', marked: '', ...old, ...counted(thread, message, me), id, thread: thread.id, message: key, todo, kind, state, quote: quote || (old?.quote ?? ''), due: due || (old?.due ?? '') })
  }
  return [...all.values()].map(one => {
    // The engine did not speak of it. It stays, with the thread as it is now. A question that was answered since is settled.
    const at = met.has(one.id) ? -1 : letters.findIndex(letter => letter.key === one.message)
    return at < 0 ? one : { ...one, ...counted(thread, at, me), state: one.kind === 'reply' && one.state === 'open' && answered(thread, at) ? 'done' : one.state }
  })
}

/** Whether a task is still kept. here: its thread is one of the last two weeks. Without its record a task that was ticked off would come back with the next message of its thread. */
export const stays = ({ mark, marked, state }: KeptTask, here: boolean, now: number) => here || (mark ? Date.parse(marked) > now - KEPT : state !== 'done')
/** Whether the person still sees it. */
export const shows = ({ mark, marked }: KeptTask, now: number) => !mark || Date.parse(marked) > now - TICKED
