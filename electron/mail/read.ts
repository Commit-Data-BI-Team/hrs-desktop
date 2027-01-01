import type { AiProblem, EngineId } from '../../src/ai/contract'
import { stays } from '../../src/ai/engines'
import { facts, type Found, type Thread } from '../../src/ai/mail'
import type { MailStep } from '../../src/mail/contract'
import { readMail } from '../ai/account'
import { MicrosoftError } from '../microsoft/token'
import { conversations, newest, type Access } from './graph'
import * as kept from './kept'
import { SHARE, chosen, shares, sizeOf, threadOf } from './threads'

// One reading of the mailbox. What is found is kept at once, so whatever ends it early, the next one goes on from there.

const WINDOW = 14 * 24 * 3_600_000
/** So many requests to the engine are on their way at the same time. It is left alone after so many that failed, or so many single threads that it refused without reading any. */
const AT_ONCE = 3, FAILS = 3, REFUSALS = 10
/** How many seconds an engine rests before the next request, by how often in a row it was at its limit. After all of them its minute is long over, so it is the limit of a day. */
const PAUSES = [0, 0, 5, 10, 20, 40, 60]
/** So long, or until the reading is stopped. */
const rest = (seconds: number, signal: AbortSignal) => new Promise<void>(go => {
  const end = () => { clearTimeout(timer); signal.removeEventListener('abort', end); go() }, timer = setTimeout(end, seconds * 1000)
  signal.addEventListener('abort', end)
})

/** Gives what the engine met, and null when it has seen all there was. What Microsoft met is thrown. engine: the one in use when the person pressed. stop: ends the reading. It is ended from here when the person takes another engine meanwhile. */
export async function readMailbox(access: Access, engine: EngineId, stop: AbortController, again: boolean, step: (step: MailStep) => void): Promise<AiProblem | null> {
  const now = Date.now(), start = new Date(now - WINDOW).toISOString(), go = () => { if (stop.signal.aborted) throw new MicrosoftError('stopped') }
  step({ at: 'mail', done: 0, of: 0 })
  // The list of all the two weeks every time: a mail that comes out of another folder into the inbox can have its old time.
  const { me: found, mail } = await newest(access, start, now)
  go()
  const me = kept.person(found), about = facts(me.name, new Date(now)), ids = kept.plan(chosen(mail, me, kept.known()), start, engine, again)

  // The engine begins with the first threads while the others are still read.
  const ready: Thread[] = [], alone: Thread[] = [], last: Thread[] = [], refused: string[] = [], silent = new Set<string>(), large = new Set<string>(), running = new Set<Promise<void>>()
  let read = 0, asked = 0, done = 0, whole = false, closed = false, failed = 0, problem: AiProblem | null = null, unwilling: AiProblem | null = null, broken: unknown
  // slow: it was at its limit, and gets one request at a time from then on. most: the letters for the next one. took: the most that it answered so far. answered: when it did so last. limits: how often in a row it was at its limit since then.
  let slow = false, most = SHARE.letters, took = 0, answered = -Infinity, limits = 0
  const tell = () => step({ ...(whole ? { at: 'engine', done, of: asked } : { at: 'mail', done: read, of: ids.length }), ...(slow ? { slow } : {}) })
  /** The first time this thread goes to the end, where it is asked once more. false: that was tried. */
  const later = (seen: Set<string>, thread: Thread) => !seen.has(thread.id) && !!seen.add(thread.id) && !!last.push(thread)
  /** The threads of the next request, or none for now. */
  function next(): Thread[] {
    const [first, second] = shares(ready, most)
    if (first && (second || whole)) return ready.splice(0, first.length)
    return !whole ? [] : alone.length ? alone.splice(0, 1) : last.splice(0, shares(last, most)[0]?.length ?? 0)
  }
  async function ask(share: Thread[]) {
    // A thread that was too much even alone gets a whole minute for itself at the end.
    const size = sizeOf(share), pause = size > took && large.has(share[0].id) ? 60 - (performance.now() - answered) / 1000 : PAUSES[limits]
    if (pause > 0) await rest(pause, stop.signal)
    if (stop.signal.aborted) return
    const answer = await readMail(share, about, engine, stop.signal)
    if (stop.signal.aborted) return
    if ('got' in answer || answer.problem === 'refused' || answer.problem === 'form') {
      // A limit before the first answer can have been the minute of something else, so after it a whole share is tried again.
      most = took ? Math.max(most, size) : SHARE.letters; took = Math.max(took, size); answered = performance.now(); limits = 0
    }
    if ('got' in answer) {
      const all: Array<{ thread: Thread; found: Found[] }> = []
      share.forEach((thread, i) => {
        const nothing = answer.got.silent.includes(i)
        // It did not speak of this thread at all. It is asked once more, and after that what the list has from it stays.
        if (!nothing || !later(silent, thread)) all.push({ thread: nothing ? kept.told(thread, false) : thread, found: answer.got.found.filter(one => one.thread === i) })
      })
      kept.heard(all); done += all.length
      return
    }
    if (answer.problem === 'stopped') return stop.abort()
    if (answer.problem === 'refused' || answer.problem === 'form') {
      // One mail that an engine does not want to read, or that confuses it, is no reason to lose the nine others.
      if (share.length > 1) { alone.push(...share); return }
      unwilling ??= answer.problem; refused.push(share[0].id)
      closed ||= !done && refused.length >= REFUSALS
      return
    }
    if (answer.problem === 'limit') {
      // With a small plan that is too much in one request, in a minute or in a day, and the services say the same of all three.
      slow = true
      if (size > took && share.length > 1) { most = Math.min(most, Math.max(took, size / 2)); ready.unshift(...share); return }
      // What it took before it takes again. A single thread that is larger can be too large for it: the others go first, and after a second time it stays for the next reading.
      if (size <= took) ready.unshift(...share)
      else if (!later(large, share[0])) { problem ??= 'limit'; return }
      if (++limits >= (took ? PAUSES.length : FAILS)) { problem ??= 'limit'; closed = true }
      return
    }
    problem ??= answer.problem; failed += 1
    // Without a key or credit every further request would meet the same.
    closed ||= failed >= FAILS || stays(answer.problem)
  }
  function work() {
    while (running.size < (slow ? 1 : AT_ONCE) && !closed && !stop.signal.aborted) {
      const share = next()
      if (!share.length) return
      const one: Promise<void> = ask(share).catch(error => { broken ??= error; closed = true }).finally(() => { running.delete(one); if (whole) tell(); work() })
      running.add(one)
    }
  }

  if (ids.length) tell()
  try {
    await conversations(access, ids, some => {
      go()
      const threads = some.map(({ id, mail }) => ({ id, thread: threadOf(mail, me) }))
      kept.passed(threads.filter(({ thread }) => !thread).map(({ id }) => id))
      for (const { thread } of threads) if (thread) { ready.push(kept.told(thread, again)); asked += 1 }
      read += some.length
      tell(); work()
    })
    // When Microsoft fails in the middle, the threads that are here already go to the engine all the same.
  } catch (error) { broken = error }
  whole = true
  if (asked) tell()
  work()
  while (running.size) await Promise.race(running)
  go()
  // It reads mails, but not these. It would say the same every time, so they are asked for again only when something new is in them.
  if (done) kept.passed(refused)
  if (broken) throw broken
  return problem ?? unwilling
}
