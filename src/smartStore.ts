import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Answer } from './ai/contract'
import type { Conversation } from './ai/say'
import { moveUnconfirmed } from './dayRecovery'
import { samePerson, whyGone, type Person } from './people'
import type { EditRequest } from './reportEditDraft'
import { niceDate, savedCount, type Batch } from './smartBatch'
import { sameSitting, type Moment } from './smartDay'
import type { suggestDraft } from './smartLog'
import type { SmartRequest } from './smartLogContract'
import { reached, type SmartApi } from './smartRun'
import { keepText } from './shell'

// What the user typed, reviewed and saved in Smart Log. It lives next to the app and not inside the panel, so another
// tab, a hidden window or a panel that is built again (Jira or Supabase reconnects, HRS reloads) cannot lose it.
// It stays in memory only and is emptied by the ×, after a full save, or when another HRS account signs in.

// learned: the customer this draft's hand-picked task taught for its unknown name.
// flex: the end follows the start by the length in the text.
export type Preview = ReturnType<typeof suggestDraft> & {
  dateField: string; dateUnread?: boolean; routeId: string; fallback: boolean; edited: boolean; noteHint?: string; learned?: string; flex?: boolean
}
/**
 * A pending question: the answer is added to `base` and the same step is tried again, for the same calendar day. "day" asks for that day itself.
 * talk = an engine asks: the answer is the next message of the conversation.
 */
export type SmartQuestion = {
  mode: 'plan' | 'revise' | 'day'; base: string; question: string; choices?: { label: string; answer: string }[]; reply?: string; talk?: true
}

export type SmartState = {
  sentence: string
  /** The sentence was handed to the report editor. It stays to be corrected, but it is no unsaved work any more. */
  used: boolean
  /** The text was written on an earlier day, and until `at`. sure = the user said that it is for that day. */
  written: (Moment & { at: number; sure?: boolean }) | null
  /** The calendar day that a sentence without a date was read with. Later clicks in the calendar do not move a draft. */
  day: string
  draft: Preview | null
  batch: Batch | null
  ask: SmartQuestion | null
  /** Text in "Refine draft" that was not applied yet. Nothing can be logged while it waits. */
  refine: string
  /** The day on which that change was typed. Its "yesterday" stays the one of that day, also when it is applied or answered after midnight. */
  refineOn: string
  undo: { draft: Preview | null; batch: Batch | null; notice: string; talk: Conversation | null } | null
  /** A one-click list that waits for an answer, because it would replace unsaved work. */
  waiting: SmartRequest | null
  notice: string
  error: string
  /** The error of a save, word for word: it is red, like on every other form. A sentence that was not understood is only a warning. */
  refused: string
  saved: string
  /** Why the work of the one before was removed. It stays until it was read. */
  gone: string
  /** What the × took away. For a minute it can be brought back. */
  cleared: SmartState | null
  /** The report of the draft may be in HRS already: it stays visible and can never be sent again. */
  unsure: boolean
  /** The conversation with the engine. It goes on when the text is changed or a report was saved, until the × or another account. */
  talk: Conversation | null
  /** The answer to the last question. */
  answer: Answer | null
  /** Why an engine did not read this, although one is connected. */
  without: string
  /** Both stand beside the field of the draft, when that is where the person wrote. */
  below: boolean
  /** What the engine does now, in words. */
  doing: string
  /** Days in HRS that are due to be changed. Each waits until it was opened or skipped, whatever is typed meanwhile. */
  later: EditRequest[]
  busy: '' | 'read' | 'refine' | 'list' | 'save'
}

const NOTHING: SmartState = {
  sentence: '', used: false, written: null, day: '', draft: null, batch: null, ask: null, refine: '', refineOn: '', undo: null, waiting: null,
  notice: '', error: '', refused: '', saved: '', gone: '', cleared: null, unsure: false, talk: null, answer: null, without: '', below: false, doing: '', later: [], busy: ''
}

/** What the text was written for. A draft, a list and a question have the day that it was read with. */
const writtenFor = (s: SmartState, { today, day }: Moment, at: number) =>
  s.written ?? { today, day: ((s.draft || s.batch || s.ask) && s.day) || day, at }

export type SmartStore = ReturnType<typeof createSmartStore>
const UNDO_FOR = 60_000
export function createSmartStore() {
  let state = NOTHING, turn = 0, handled = 0, typed = 0, changed = 0, unwait = () => {}
  const listeners = new Set<() => void>()
  const set = (patch: Partial<SmartState>) => {
    state = { ...state, ...patch }
    listeners.forEach(tell => tell())
  }
  const store = {
    get: () => state,
    set,
    subscribe(tell: () => void) {
      listeners.add(tell)
      return () => { listeners.delete(tell) }
    },
    /** Everything goes but the conversation and the days that wait; `keep` says what stays. */
    clear(keep: Partial<SmartState> = {}) {
      const { sentence: was, written } = state, now = keep.sentence ?? ''
      turn++
      // The same text stays the text of its day. A changed one belongs to the day on which it is changed.
      const stays = !written || !now.trim() ? null : now === was ? written : sameSitting(was, now, written.at) ? { ...written, sure: false } : null
      if (now !== was) typed = Date.now()
      set({ ...NOTHING, written: stays, gone: state.gone, talk: state.talk, later: state.later, ...keep })
    },
    /** The text of a change. Words that are only finished after midnight belong to the day on which they were begun. */
    change(text: string, today: string) {
      const same = sameSitting(state.refine, text, changed)
      changed = Date.now()
      set({ refine: text, refineOn: (same && state.refineOn) || today })
    },
    /** The ×. What was written keeps what it was written for, also when it is brought back on another day. */
    drop(then: Moment) {
      if (!state.sentence.trim() && !unsaved(state)) return store.clear({ cleared: state.cleared, talk: null })
      const cleared: SmartState = { ...state, written: writtenFor(state, then, typed), waiting: null, busy: '', cleared: null }
      store.clear({ cleared, talk: null, later: [] })
      setTimeout(() => { if (state.cleared === cleared) set({ cleared: null }) }, UNDO_FOR)
    },
    /**
     * Words from another screen. What stands here can be brought back for a minute. A save that runs ends first, and the words come in only
     * when nothing of it is left to look at. taken: they are in the field.
     */
    hand(text: string, then: () => Moment, taken = () => {}) {
      unwait()
      if (state.busy !== 'save') {
        store.drop(then())
        set({ sentence: text })
        return taken()
      }
      const end = store.subscribe(() => {
        if (state.busy === 'save') return
        unwait()
        if (unsaved(state)) return
        // What was saved, and what somebody still has to do about it, is read beside the new words.
        const { batch, saved, error, waiting } = state, warns = !!batch && Object.values(batch.stat).includes('saved, warning')
        store.clear({ sentence: text, talk: null, waiting, ...(!batch ? { saved, error } : warns ? { error: batch.note } : { saved: batch.note }) })
        taken()
      })
      unwait = () => { end(); unwait = () => {} }
    },
    /** Another account: words that wait for the end of a save are not for them. */
    unhand: () => unwait(),
    /** Takes the × back. On the same day the calendar says what a text without a date is for, as before. */
    restore(today: string) {
      const { cleared, gone } = state
      if (cleared) set({ ...cleared, gone, written: cleared.written?.today === today ? null : cleared.written })
    },
    /** The calendar moved on from this day while a text was waiting. */
    leave(then: Moment) {
      if (state.sentence.trim()) set({ written: writtenFor(state, then, typed) })
    },
    /** The calendar stays where it is after midnight. A text from before it keeps what "yesterday" meant. */
    mark(then: Moment) {
      if (typed < new Date().setHours(0, 0, 0, 0)) store.leave(then)
    },
    /** A day was chosen in the calendar. That says also what a waiting text without a date is for. */
    pick(day: string) {
      const { written, ask } = state
      if (written) set({ written: { ...written, day }, ask: ask?.mode === 'day' ? null : ask })
    },
    /** One reading at a time: a newer one, a clear or a cancel makes an older answer worthless. */
    begin: () => ++turn,
    current: (n: number) => n === turn,
    /** True once per request, also when the panel is built again. */
    take(id: number) {
      const fresh = id !== handled
      handled = id
      return fresh
    }
  }
  return store
}

/** Something the user would miss: text, a draft, an open question, or rows that HRS did not confirm. */
export function unsaved(s: SmartState) {
  const rows = s.batch && (s.batch.phase === 'done' ? savedCount(s.batch) < Object.keys(s.batch.stat).length : !s.batch.kind || !!s.batch.touched)
  return s.busy === 'save' || (!!s.sentence.trim() && !s.used) || !!s.draft || !!rows || !!s.ask || !!s.refine.trim() || !!s.later.length
}
/** The task list is needed: something is read, checked or saved, whether or not the panel is on screen. */
export const working = (s: SmartState) => !!s.busy || (!!s.batch && s.batch.phase === 'edit' && !s.batch.days)

export const CLEARED = 'Text cleared.'
const reports = (n: number) => `${n} report${n === 1 ? '' : 's'}`
/** "Saving 2 of 5…" */
export function progress(s: SmartState) {
  const all = s.batch ? Object.keys(s.batch.stat).length : 0
  return s.batch && all > 1 ? `Saving ${Math.min(savedCount(s.batch) + 1, all)} of ${all}…` : 'Saving…'
}
/** What the closed Smart Log says about the work inside it. free = the user's own words. */
export function barText(s: SmartState): { text: string; tone: '' | 'ok' | 'warn'; free?: boolean } {
  const rows = s.batch
  if (s.busy === 'save') return { text: progress(s), tone: '' }
  if (rows?.phase === 'done') {
    const stats = Object.values(rows.stat), saved = savedCount(rows), [next] = s.later
    return stats.some(stat => stat !== 'saved') ? { text: `${saved} of ${stats.length} saved, open for details`, tone: 'warn' }
      : next ? { text: `${reports(saved)} saved. Next: ${niceDate(next.date)}`, tone: 'warn' } : { text: `${reports(saved)} saved`, tone: 'ok' }
  }
  if (s.unsure) return { text: 'Check HRS, open for details', tone: 'warn' }
  if (s.sentence.trim() && !s.used) return { text: s.sentence.trim(), tone: '', free: true }
  if (rows) return { text: `${reports(rows.items.length)} to review`, tone: '' }
  if (s.error) return { text: s.saved ? `${s.saved} Open for details` : 'Open for details', tone: 'warn' }
  if (s.cleared) return { text: CLEARED, tone: '' }
  return s.saved ? { text: s.saved, tone: 'ok' } : { text: 'What did you do?', tone: '' }
}

export const useSmartState = (store: SmartStore) => useSyncExternalStore(store.subscribe, store.get)
/** The day (YYYY-MM-DD) of the one report under review, '' without one. */
export const useDraftDay = (store: SmartStore) => useSyncExternalStore(store.subscribe, () => store.get().draft?.dateField ?? '')

export const useGone = (store: SmartStore) => useSyncExternalStore(store.subscribe, () => store.get().gone)

/** A costly list: built while `on`, left as it is while only `keep`, and dropped (always the same `none`) otherwise. */
export function useWhile<T>(on: boolean, keep: boolean, none: T, build: () => T, inputs: unknown[]): T {
  const empty = useRef(none), last = useRef(none)
  const fresh = useMemo(() => (on ? { value: build() } : null), [on, ...inputs])
  if (fresh) last.current = fresh.value
  else if (!keep) last.current = empty.current
  return last.current
}

type Host = Pick<SmartApi, 'inspect' | 'save'> & {
  /** The HRS session key in use now, '' while it is unknown or signed out. */
  session: () => string
  /** The saved user the app signs in by itself, '' without one. null = not known yet. */
  user: string | null
  person?: Person
  /** Another HRS account signed in: Smart Log was emptied. */
  onNewAccount: () => void
  /** What a text without a date means now. */
  moment?: () => Moment
}

/** Whose work this is. turn grows when another account takes over. */
export type Owner = { session: string; user: string | null; turn: number }
const nobody: Person = () => ''
/**
 * A session key belongs to one sign-in, not to one person. No key means signed out or HRS not answering, which decides
 * nothing. A new key is another account, unless it is known to be the same person.
 */
export function ownerAfter(was: Owner, session: string, user: string | null, person = nobody): Owner {
  if (!session) return was
  // Only the first user seen with a session counts: saving other credentials does not rename its owner.
  if (session === was.session) return was.user === null && user !== null ? { ...was, user } : was
  return { session, user, turn: was.turn + (!was.session || samePerson(was, { session, user }, person) ? 0 : 1) }
}

/** Keeps Smart Log's work and its save alive in the app window. `api` always reaches the newest functions of the app. */
export function useSmartKeep(host: Host) {
  const [store] = useState(createSmartStore)
  const [turn, setTurn] = useState(0)
  const live = useRef(host)
  // The page of a phone can come back on another day, and always with today chosen: the text keeps what it was written for.
  useEffect(() => keepText('smart-log', () => {
    const now = store.get(), then = live.current.moment?.(), { sentence, later, draft, batch, ask } = now
    if (!sentence && !later.length && !draft && !batch && !ask) return ''
    const written = then ? writtenFor(now, then, Date.now()) : null
    const all = JSON.stringify({ ...now, written, undo: null, waiting: null, cleared: null, busy: '', doing: '' })
    // How far a save came is told by its days: only the text comes back then, and the days that wait.
    return now.busy === 'save' || batch?.phase === 'run' || all.length > 2_000_000 ? JSON.stringify({ sentence, written, later }) : all
  }, kept => { try { store.set(JSON.parse(kept)) } catch { store.set({ sentence: kept }) } }), [store])
  const waiting = useRef<(() => void)[]>([])
  const owner = useRef<Owner>({ session: '', user: null, turn: 0 }), why = useRef('')
  const [api] = useState<SmartApi>(() => ({
    inspect: dates => live.current.inspect(dates),
    save: (fill, account) => live.current.save(fill, account),
    settle: () => new Promise<void>(done => { waiting.current.push(done); setTurn(n => n + 1) }),
    account() {
      const { session, user, person = nobody, onNewAccount } = live.current, was = owner.current
      owner.current = ownerAfter(was, session(), user, person)
      if (was.session && was.session !== owner.current.session && was.turn === owner.current.turn) moveUnconfirmed(localStorage, was.session, owner.current.session)
      if (owner.current.turn !== was.turn) {
        // A list that had stopped is gone too, but which days it had reached is still told, and which day HRS may have saved.
        const now = store.get(), { batch, draft } = now
        why.current = whyGone(was, owner.current, person)
        store.unhand()
        const days = batch?.phase === 'done' && savedCount(batch) < Object.keys(batch.stat).length
          ? Object.entries(batch.stat).map(([i, stat]) => [batch.items[Number(i)].date, stat] as const)
          : now.unsure && draft ? [[draft.dateField, 'check HRS'] as const] : null
        store.clear({ talk: null, later: [], ...(days ? { error: reached(days, why.current) }
          // A save that still runs tells it itself, with its days.
          : unsaved(now) && now.busy !== 'save' ? { gone: why.current } : {}) })
        onNewAccount()
      }
      return owner.current.turn
    },
    why: () => why.current
  }))
  // Every render of the app hands over its newest functions, then a waiting save goes on with them.
  useEffect(() => { live.current = host; api.account() })
  useEffect(() => {
    const done = waiting.current
    waiting.current = []
    done.forEach(go => go())
  }, [turn])
  const busy = useSyncExternalStore(store.subscribe, () => working(store.get()))
  return { store, api, working: busy }
}
