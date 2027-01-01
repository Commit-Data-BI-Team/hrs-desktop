import { patient } from '../ai/say'
import { sameComment, threadItems } from '../ai/threads'
import { createAsk } from './ask'
import type { ThreadItem, ThreadPlan, WorkRow } from './contract'
import type { CapSeen } from './seen'

// What Botti keeps while another tab is open or the window is hidden: the conversation, what an engine said about the comments, and the
// sentence that was there before a question. All of it belongs to one account.

/** Which comments are about the same matter, as an engine sees it. items: what it was asked about. */
export type Grouping = { plan: ThreadPlan | null; items: ThreadItem[] }
const NOTHING: Grouping = { plan: null, items: [] }
/** So many comments can come after the engine has read them before it is worth reading them again. The app puts new ones in by its own rules. */
const NEW = 5
/** Whether the engine has read these comments, all of them or nearly. */
export function isRead(rows: WorkRow[], { plan, items }: Grouping): boolean {
  const known = new Set(items.map(sameComment)), fresh = threadItems(rows).filter(item => !known.has(sameComment(item))).length
  return fresh === 0 || (!!plan && fresh < NEW)
}

export function createGrouping() {
  let state = NOTHING, turn = 0, busy = false
  const listeners = new Set<() => void>()
  const store = {
    get: () => state,
    subscribe(tell: () => void) {
      listeners.add(tell)
      return () => { listeners.delete(tell) }
    },
    /** What the engine says about these comments. When it does not answer, what was known stays, and the app has its own rules for the rest. */
    async read(rows: WorkRow[]): Promise<Grouping> {
      store.stop()
      const now = turn, current = () => now === turn, items = threadItems(rows)
      busy = true
      const got = await patient((comments: ThreadItem[]) => window.hrs.ai!.threads(comments), current)(items)
      if (current()) {
        busy = false
        if ('plan' in got) {
          state = { plan: got.plan, items }
          listeners.forEach(tell => tell())
        }
      }
      return state
    },
    stop() {
      turn++
      if (busy) void window.hrs?.ai?.stopThreads().catch(() => {})
      busy = false
    },
    forget() {
      store.stop()
      state = NOTHING
      listeners.forEach(tell => tell())
    }
  }
  return store
}

/** first: the sentence before a question, whose it is and the month that it is about, shown: null when none could be made. caps: what was used of them when it was read last. */
export type Place = { first: { scope: string; month: string; shown: string | null } | null; caps: { mark: string; at: number; found: CapSeen[] } | null }
const start = (): Place => ({ first: null, caps: null })

export type Kept = ReturnType<typeof createBotti>
export function createBotti() {
  const ask = createAsk(), grouping = createGrouping()
  // The comments are read for a question. Without the question nobody waits for that.
  ask.subscribe(() => { if (!ask.get().busy) grouping.stop() })
  const kept = {
    ask, grouping, place: start(),
    /** Another person signed in, or nobody is. */
    forget() { ask.forget(); grouping.forget(); kept.place = start() }
  }
  return kept
}
