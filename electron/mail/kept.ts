import { createHash } from 'node:crypto'
import type { EngineId } from '../../src/ai/contract'
import type { MailMark, MailState } from '../../src/mail/contract'
import { dayOf, type Found, type Thread } from '../../src/ai/mail'
import { offline } from '../utils/secretVault'
import { seal, unseal } from '../utils/secureStorage'
import { settingsStore } from '../utils/settingsFile'
import type { Me } from './graph'
import { after, notedOf, shows, stays, type KeptTask } from './tasks'

// What stays of the mail between two starts: the tasks, what the person ticked off, and the ids and times that are needed to read only
// what is new. It is one text that the system encrypts for this user. Where the system cannot do that, it is gone when the app closes,
// and so it is in a test (`offline`), which must not ask the real Keychain of whoever runs it.
// Of a mail it has the subject, the names and the quote of a task, and never its text.

/** at: the newest message of the thread when it was read. n: how many of its mails were there then, without those that were deleted. left: the engine has not seen it yet. */
type KeptThread = { id: string; at: string; n: number; left?: true }
type Kept = { account: string; engine?: EngineId; me: Me; read: string; from: string; threads: KeptThread[]; tasks: KeptTask[] }

/** of: a mark of the person at HRS whose list it is. It stands beside the seal, because it counts before anybody opens that. */
const file = settingsStore<{ sealed?: string; of?: string }>('mail', 'tasks from the mail')
const nothing = (): Kept => ({ account: '', me: { name: '', first: '', addresses: [], sent: '', away: [] }, read: '', from: '', threads: [], tasks: [] })
let now = nothing(), owner = file.get('of') ?? '', opened = false, opening: Promise<void> | undefined, writing = Promise.resolve()
async function unlock() {
  const sealed = file.get('sealed'), text = sealed && !offline ? await unseal(sealed) : '{}'
  // The system gives no key at all, for example after "Deny" at the Keychain, and asks again only at the next start. Until then the list is locked.
  if (text === null && !await seal('key')) return
  // It can have been emptied while the system asked the person for the key.
  if (opened) return
  opened = true
  try { now = { ...nothing(), ...JSON.parse(text ?? '') as Partial<Kept> } } catch { /* It is damaged, or its key is gone for good, and it begins anew. */ }
}
/** Comes before everything else here. Without the key it stays as it is, and the next call tries again. */
export const open = (): Promise<void> => opened ? Promise.resolve() : opening ??= unlock().finally(() => { opening = undefined })
/** A change counts at once. Of several in a row only the last one is written. When nothing can be sealed, what is there from before stays: the next start may have the key. */
function keep(next: Partial<Kept>) {
  const mine = now = { ...now, ...next }
  opened = true
  writing = writing.catch(() => {}).then(async () => {
    const sealed = mine === now && !offline && await seal(JSON.stringify(mine))
    if (sealed && mine === now) file.set({ sealed, of: owner })
  })
  writing.catch(() => {}) // Whoever needs to know asks `saved`.
}
/** Until the last change is written. It fails when that does not work. */
export const saved = () => writing

/** Somebody else uses this computer from now on, or nobody. */
export function empty() {
  now = nothing(); opened = true
  for (const key of ['sealed', 'of'] as const) if (file.has(key)) file.delete(key)
}
/** HRS says who is signed in. false: the list is of somebody else. HRS greets with an address, a user name or only a first name in any language, so it is compared with how it greeted
    the last time and with nothing else. A list from before it greeted anybody belongs to the first. */
export function isFor(login: string): boolean {
  const mark = createHash('sha256').update(login.trim().toLowerCase()).digest('hex').slice(0, 16), theirs = !owner || owner === mark
  owner = mark
  if (theirs && file.has('sealed') && file.get('of') !== mark) file.set('of', mark)
  return theirs
}

/** What the page may know, with what was asked last at the top. */
export function state(): MailState {
  const { account, engine, read, from, threads, tasks } = now, left = threads.filter(one => one.left).length, time = Date.now()
  const shown = tasks.filter(one => shows(one, time)).sort((a, b) => b.asked.localeCompare(a.asked))
  return { of: owner || undefined, account, engine, read, from, threads: threads.length - left, left, locked: !opened || undefined, tasks: shown.map(({ thread: _thread, message: _message, web: _web, marked: _marked, ...task }) => task) }
}
export const webOf = (id: string) => now.tasks.find(one => one.id === id)?.web ?? ''
export function mark(id: string, mark: MailMark) {
  if (!now.tasks.some(one => one.id === id)) throw new Error('Unknown task')
  keep({ tasks: now.tasks.map(one => one.id === id ? { ...one, mark, marked: mark && new Date().toISOString() } : one) })
}

/** The mailbox that is read now. What is here from another one goes away first. */
export function begin(account: string) {
  if (now.account && now.account.toLowerCase() !== account.toLowerCase()) empty()
  if (now.account !== account) keep({ account })
}
/** Who the person is. What one reading did not see, such as a name that the token may not read, is known from the one before. */
export function person(me: Me): Me {
  const old = now.me, known = { name: me.name || old.name, first: me.first || old.first, addresses: [...new Set([...me.addresses, ...old.addresses])], sent: me.sent || old.sent, away: me.away }
  keep({ me: known })
  return known
}
/** The threads of which the list has something already, so that every new message in them is read. */
export const known = () => new Set([...now.threads, ...now.tasks.map(({ thread }) => ({ id: thread }))].map(({ id }) => id))
/** Notes which threads have something new, before any of them is read. When it ends now, the page says how many are missing, and the next reading goes on with them. Gives all that have to be read, the newest first. */
export function plan(threads: Array<{ id: string; at: string; n: number }>, start: string, engine: EngineId, again: boolean): string[] {
  const all = new Map(now.threads.filter(one => one.at >= start).map(one => [one.id, one])), time = Date.now()
  // One more without a newer time is an old one that came back, for example out of the junk.
  for (const { id, at, n } of threads) { const was = all.get(id); if (again || !was || was.at < at || was.n < n) all.set(id, { id, at, n, left: true }) }
  const next = [...all.values()].sort((a, b) => b.at.localeCompare(a.at))
  keep({ threads: next, engine, read: new Date(time).toISOString(), from: dayOf(start), tasks: now.tasks.filter(one => stays(one, all.has(one.thread), time)) })
  return next.filter(one => one.left).map(({ id }) => id)
}
/** The thread with what an engine has to know of the list. */
export const told = (thread: Thread, again: boolean): Thread => ({ ...thread, noted: notedOf(thread, now.tasks, again) })
const seen = (ids: string[]) => now.threads.map(({ left, ...one }) => left && !ids.includes(one.id) ? { ...one, left } : one)
/** What an engine found in these threads, which are as they were `told`. */
export function heard(all: Array<{ thread: Thread; found: Found[] }>) {
  const { tasks, me } = now, ids = all.map(({ thread }) => thread.id)
  keep({ threads: seen(ids), tasks: [...tasks.filter(one => !ids.includes(one.thread)), ...all.flatMap(({ thread, found }) => after(thread, found, tasks.filter(one => one.thread === thread.id), me))] })
}
/** Threads that no engine has to see: nobody wrote anything to the person in them, or it does not want to. */
export const passed = (ids: string[]) => { if (ids.length) keep({ threads: seen(ids) }) }
