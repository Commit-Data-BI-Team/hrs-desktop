import type { EngineId } from '../ai/contract'
import { messageOf } from '../loads'
import type { DuoMethod, DuoState } from '../logOverview'
import { failed } from '../plainWords'
import type { MailApi, MailMark, MailState, MailStep } from './contract'
import { duoAfter, passes, problemFor, readBefore, sayOf, type MailProblem } from './view'

// What this window knows of the mail, and when it is read. It lives beside the screen: a reading goes on, a question waits and a tick stays a tick
// while the person looks at something else.

export type Reading = {
  /** null until it was asked for. */
  state: MailState | null
  /** What a reading does right now. null: none runs. */
  step: MailStep | null
  /** The last reading began by itself. It shows nothing and asks for nothing. */
  quiet: boolean
  stopping: boolean
  duo: DuoState
  /** How the person wants to approve in Duo, until the sign-in says that it got it. */
  chosen: DuoMethod | null
  problem: MailProblem | null
  /** The engine for which the person pressed last. */
  agreed: EngineId | null
  /** A question waits for the reading, or for the press that allows it. */
  asked: boolean
  /** A reading was stopped halfway, so what is left of it does not go on by itself. */
  later: boolean
  /** What is ticked or hidden, by the id of the task. It counts before the mark in a list, which may be older. */
  marks: Record<string, MailMark | undefined>
  /** The task that was ticked or hidden last. It stays at its place until the next one, so that it can be taken back there. */
  kept: string
  /** A press that did not work, with the id of its task. '': it was about the mail itself. */
  wrong: { id: string; text: string } | null
}
const NOTHING: Reading = { state: null, step: null, quiet: false, stopping: false, duo: null, chosen: null, problem: null, agreed: null, asked: false, later: false, marks: {}, kept: '', wrong: null }
/** A reading begins with this, because nobody knows yet whether a sign-in is needed. */
const FIRST: MailStep = { at: 'mail', done: 0, of: 0 }

/** For a question the mail may be this old. When Botti opens it is read again after somewhat longer, and never more often. */
const FOR_A_QUESTION = 10 * 60_000, BY_ITSELF = 15 * 60_000
/** Who stopped it: the mark of the person, or SOMEBODY as long as HRS has not said who it is. */
const LATER = 'hrs-mail-later', SOMEBODY = '1'
/** Everybody who did on this computer, one in a line. */
const remembered = () => { try { return (localStorage.getItem(LATER) ?? '').split('\n').filter(Boolean) } catch { return [] } }

const isDuo = (problem: MailProblem | null) => !!problem && 'microsoft' in problem && problem.microsoft === 'duo'

type ReadingStore = ReturnType<typeof createReading>
function createReading(mail: MailApi) {
  let whose = remembered(), now: Reading = { ...NOTHING, later: whose.length > 0 }, turn = 0
  let running: Promise<void> = Promise.resolve(), tried = 0
  /** The questions that wait, and what lets them go on. forThem: the last reading began while they did. */
  let waiting: Promise<void> | null = null, goOn: (() => void) | null = null, forThem = false
  /** The person pressed while a reading ran that began by itself. When it cannot go on without them, one begins that may ask. */
  let pressed: { ask: boolean } | null = null
  const listeners = new Set<() => void>()
  const set = (patch: Partial<Reading>) => {
    now = { ...now, ...patch }
    listeners.forEach(tell => tell())
  }
  const keep = (who: string[]) => {
    whose = [...new Set(who)].slice(-20)
    try { if (whose.length) localStorage.setItem(LATER, whose.join('\n')); else localStorage.removeItem(LATER) } catch { /* It counts for this run. */ }
  }
  const remember = (later: boolean) => {
    const me = now.state?.of ?? SOMEBODY, others = whose.filter(one => one !== me && one !== SOMEBODY)
    keep(later ? [...others, me] : others)
    if (later !== now.later) set({ later })
  }
  const marked = (id: string, mark: MailMark | undefined): Partial<Reading> => ({
    marks: { ...now.marks, [id]: mark },
    state: now.state && { ...now.state, tasks: now.state.tasks.map(task => task.id === id && mark !== undefined ? { ...task, mark } : task) }
  })
  /** What the program knows. It is asked every time: it knows whose mail this is, also when another person signed in meanwhile. */
  const known = async (patch: Partial<Reading> = {}) => {
    const mine = turn, { marks } = now
    try {
      const state = await mail.state()
      if (mine !== turn) return false
      // What was ticked while it was asked is newer than its answer.
      const tasks = state.tasks.map(task => now.marks[task.id] === marks[task.id] ? task : { ...task, mark: now.marks[task.id] ?? task.mark })
      if (state.of && whose.includes(SOMEBODY)) keep([...whose.filter(one => one !== SOMEBODY), state.of])
      set({ ...patch, ...(state.of ? { later: whose.includes(state.of) } : {}), state: { ...state, tasks }, marks: { ...now.marks, ...Object.fromEntries(tasks.map(({ id, mark }) => [id, mark])) } })
      return true
    } catch (error) {
      if (mine === turn) set({ ...patch, wrong: { id: '', text: failed('Your mail could not be opened.', error) } })
      return false
    }
  }
  const halt = () => {
    if (!now.step || now.stopping) return
    set({ stopping: true })
    mail.stop().catch(() => set({ stopping: false }))
  }
  /** ask: Microsoft may open its window, in which the person gives the permission. quiet: nobody pressed for it and nobody waits for it, so it ends where the sign-in would need the person. */
  const run = async (engine: EngineId, ask = false, quiet = false): Promise<void> => {
    const mine = turn, current = () => mine === turn
    let problem: MailProblem | null = null, stopped = false
    const duo = (duo: DuoState) => { if (current()) set({ duo, chosen: null }) }
    remember(false)
    set({ step: FIRST, quiet, agreed: quiet ? now.agreed : engine, stopping: false, duo: null, chosen: null, problem: quiet ? now.problem : null, wrong: null })
    const off = [mail.onStep(step => { if (current()) set({ step }) })]
    // The sign-in is the one of the calendar, and so is what it says about Duo. A quiet one says nothing: what is heard meanwhile is about a sync that the person began.
    if (!quiet) off.push(
      window.hrs.onMeetingsDuoActionRequired?.(() => duo('choose')),
      window.hrs.onMeetingsProgress?.(line => { const next = duoAfter(line, now.duo); if (next !== now.duo) duo(next) })
    )
    try {
      // Beside a list that is locked, whoever presses wants the two weeks once more.
      const again = now.state?.locked, got = await mail.read(quiet ? { quiet } : ask || again ? { ask, again } : undefined)
      if ('microsoft' in got) problem = { microsoft: got.microsoft, why: got.why ?? '' }
      else if ('stopped' in got || ('ai' in got && got.ai === 'stopped')) stopped = true
      else if ('ai' in got) problem = { ai: got.ai, engine }
    } catch (error) {
      problem = { microsoft: 'other', why: messageOf(error) }
    } finally {
      off.forEach(stop => stop?.())
    }
    if (!current()) return
    const needsPerson = quiet && isDuo(problem)
    // A question waits by now, or the person pressed, so somebody is there and can be asked.
    if (needsPerson && (goOn || pressed) && !now.stopping) { forThem = !pressed; return run(engine, pressed?.ask) }
    // What was found before it stopped or failed is there all the same. With a problem a question waits on: for "Try again", or for the press that
    // goes on without the mail.
    await known({ step: null, quiet: now.quiet || needsPerson, stopping: false, duo: null, chosen: null, problem, asked: now.asked && !!problem, wrong: now.wrong?.id ? now.wrong : null })
    if (!current()) return
    if (stopped && !now.quiet && now.state?.read) remember(true)
    if (!problem) goOn?.()
  }
  const start = (...how: Parameters<typeof run>) => {
    if (!now.step) { forThem = !!waiting; pressed = null; running = run(...how) }
    return running
  }
  const age = () => Date.now() - (Date.parse(now.state?.read ?? '') || 0)
  /** What a question needs: nothing, what is new since the last time, or the press that allows it. */
  const look = async (engine: EngineId) => {
    // A reading that runs is for the question as well, and so it is seen from now on.
    if (now.step && !now.stopping) return set({ asked: true, quiet: false })
    await running
    const sure = await known()
    if (!goOn || now.step) return
    // Another service does not get what was found in the mail either before the person pressed for it.
    const was = readBefore(now, engine)
    if (!sure || (age() < FOR_A_QUESTION && !was)) return goOn()
    if (now.state?.read && !was) void start(engine)
    set({ asked: true, problem: null })
  }

  return {
    get: () => now,
    subscribe(tell: () => void) {
      listeners.add(tell)
      return () => { listeners.delete(tell) }
    },
    async load() { if (now.wrong) set({ wrong: null }); await known() },
    /** The person pressed for it. */
    read(engine: EngineId, ask = false) {
      if (now.step && now.quiet && !now.stopping) {
        pressed = { ask }
        set({ quiet: false, problem: null })
      }
      return start(engine, ask)
    },
    /** Botti opens: what is new is read without a word, when it was allowed before and that was a while ago. */
    async refresh(engine: EngineId) {
      // The service was changed back while a question waited at the card that asks for the new one. That card is gone, so it goes on.
      if (waiting && now.asked && !now.step && now.state && !sayOf(now, engine)) return look(engine)
      if (now.step || waiting) return
      set({ kept: '', wrong: null })
      await known()
      // Where only the sign-in was missing, a sync of the calendar can have opened it meanwhile.
      const { state, later, quiet } = now, problem = problemFor(now.problem, engine)
      if (waiting || !state?.read || readBefore(now, engine) || (later && state.left) || (problem && !passes(problem) && !(quiet && isDuo(problem)))) return
      if (Math.min(age(), Date.now() - tried) < BY_ITSELF || now.step) return
      tried = Date.now()
      await start(engine, false, true)
    },
    /** The mail for a question, as new as it has to be. It waits for the person when that takes a press. null: the question goes on without the mail. */
    async ready(engine: EngineId): Promise<MailState | null> {
      if (!waiting) {
        waiting = new Promise(done => { goOn = () => { waiting = goOn = null; set({ asked: false }); done() } })
        void look(engine)
      }
      await waiting
      return now.state?.read ? now.state : null
    },
    /** The question goes on without what is missing, or is gone itself. What began for it ends, what the person began before goes on. */
    leave() {
      if (!goOn) return
      goOn()
      if (forThem) halt()
    },
    stop: halt,
    async approve(method: DuoMethod, passcode?: string) {
      if (now.duo !== 'choose' || now.chosen) return
      set({ chosen: method, wrong: null })
      try {
        await window.hrs.selectMeetingsDuoAction(method, passcode ?? null)
      } catch (error) {
        set({ chosen: null, wrong: { id: '', text: failed('Duo did not get this.', error) } })
      }
    },
    /** Says whether it was saved. */
    async mark(id: string, mark: MailMark) {
      const { marks: { [id]: before }, kept } = now, keeps = mark && id
      set({ ...marked(id, mark), kept: keeps, wrong: null })
      try {
        await mail.mark(id, mark)
        return true
      } catch (error) {
        // Everything stands as it did before the press.
        set({ ...marked(id, before), kept: now.kept === keeps ? kept : now.kept, wrong: { id, text: failed('This was not saved.', error) } })
        return false
      }
    },
    async open(id: string) {
      set({ wrong: null })
      try {
        await mail.open(id)
      } catch (error) {
        set({ wrong: { id, text: failed('Outlook did not open.', error) } })
      }
    },
    /** Another person signed in, or nobody is. */
    forget() {
      turn++
      if (now.step) void mail.stop().catch(() => {})
      goOn?.()
      tried = 0
      // It was the one before who stopped it. That counts again when that person comes back.
      if (whose.includes(SOMEBODY)) keep(whose.filter(one => one !== SOMEBODY))
      set(NOTHING)
    }
  }
}

const readings = new WeakMap<MailApi, ReadingStore>()
/** The one reading of this mail, for every place that shows something of it. */
export function readingOf(mail: MailApi): ReadingStore {
  const reading = readings.get(mail) ?? createReading(mail)
  readings.set(mail, reading)
  return reading
}
